import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { deflateSync, inflateSync } from 'fflate';
import { finalizeEvent, verifyEvent } from 'nostr-tools/pure';
import { deriveRoomCrypto, encryptBytes, decryptBytes } from './crypto.js';
import {
  applySnapshotFromHashParam,
  getOrCreateDeviceId,
  loadRoomSyncMeta,
  markRoomRevoked,
  readModelFromDoc,
  saveRoomSyncMeta,
  updateActivityIndexSyncState,
} from './docModel.js';

export const DEFAULT_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://nostr.mom',
];

export class RoomSyncManager {
  constructor({ roomId, secretKey, snapshotParam = '', onStateChange, onSyncStatusChange }) {
    this.roomId = roomId;
    this.secretKey = secretKey;
    this.snapshotParam = snapshotParam;
    this.onStateChange = onStateChange;
    this.onSyncStatusChange = onSyncStatusChange;
    this.deviceId = getOrCreateDeviceId();

    this.doc = new Y.Doc();
    this.destroyed = false;
    this.crypto = null;
    this.persistence = null;
    this.broadcastChannel = null;

    this.sockets = new Map();
    this.retryCounts = new Map();
    this.retryTimers = new Map();
    this.seenEventIds = new Set();
    this.seenDTags = new Set();
    this.publishedEventIds = new Set();
    this.publishTimer = null;
    this.hasPublishedInitial = false;

    const savedMeta = loadRoomSyncMeta(roomId);
    const isBrowserOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;

    this.status = {
      connectedRelays: 0,
      totalRelays: DEFAULT_RELAYS.length,
      phase: isBrowserOnline ? 'connecting' : 'offline',
      lastSyncedAt: savedMeta.lastSyncedAt,
      pendingSync: savedMeta.pendingSync,
      indexedDbReady: true,
      browserOnline: isBrowserOnline,
      relayDetails: DEFAULT_RELAYS.map((url) => ({
        url,
        host: url.replace(/^wss?:\/\//, ''),
        state: 'closed',
      })),
    };

    this._handleDocUpdate = this._handleDocUpdate.bind(this);
    this._handleBroadcastMessage = this._handleBroadcastMessage.bind(this);
    this._handleOnline = this._handleOnline.bind(this);
    this._handleOffline = this._handleOffline.bind(this);
    this._handleVisibilityChange = this._handleVisibilityChange.bind(this);
  }

  _buildRelayDetails() {
    return DEFAULT_RELAYS.map((url) => {
      const ws = this.sockets.get(url);
      let state = 'closed';
      if (ws) {
        if (ws.readyState === WebSocket.OPEN) state = 'open';
        else if (ws.readyState === WebSocket.CONNECTING) state = 'connecting';
      }
      return {
        url,
        host: url.replace(/^wss?:\/\//, ''),
        state,
      };
    });
  }

  _handleOnline() {
    if (this.destroyed) return;
    this._updateStatus({ browserOnline: true });
    this.syncNow();
  }

  _handleOffline() {
    if (this.destroyed) return;
    this._updateStatus({ browserOnline: false, phase: 'offline', relayDetails: this._buildRelayDetails() });
  }

  _handleVisibilityChange() {
    if (this.destroyed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.syncNow();
    }
  }

  async init() {
    this.doc.on('update', this._handleDocUpdate);

    // 1. Offline IndexedDB persistence
    let indexedDbReady = false;
    try {
      if (typeof indexedDB !== 'undefined') {
        this.persistence = new IndexeddbPersistence(`splitledger-room-${this.roomId}`, this.doc);
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 1200);
          this.persistence.once('synced', () => {
            clearTimeout(timer);
            resolve();
          });
        });
        indexedDbReady = true;
      }
    } catch {
      indexedDbReady = false;
    }

    if (this.destroyed) return;
    this._updateStatus({ indexedDbReady });

    // 2. Apply snapshot parameter immediately if present
    if (this.snapshotParam) {
      try {
        applySnapshotFromHashParam(this.doc, this.snapshotParam);
      } catch {
        // Ignore malformed snapshot hash gracefully
      }
    }

    // Emit initial state right away so UI renders without waiting for relays
    this._emitState();

    // 3. Same-device multi-tab instant sync
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.broadcastChannel = new BroadcastChannel(`splitledger-room-${this.roomId}`);
        this.broadcastChannel.addEventListener('message', this._handleBroadcastMessage);
      }
    } catch {
      // Ignore if BroadcastChannel unsupported
    }

    // 4. Lifecycle listeners to auto-check sync on reconnect / foreground return
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this._handleOnline);
      window.addEventListener('offline', this._handleOffline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._handleVisibilityChange);
    }

    // 5. Derive room-scoped E2EE & Nostr keys and connect public relays
    try {
      this.crypto = await deriveRoomCrypto(this.roomId, this.secretKey);
    } catch {
      this._updateStatus({ phase: 'offline', relayDetails: this._buildRelayDetails() });
      return;
    }

    if (this.destroyed) return;
    this._connectAllRelays();
  }

  _emitState() {
    if (this.destroyed || !this.onStateChange) return;
    this.onStateChange(readModelFromDoc(this.doc));
  }

  _updateStatus(patch) {
    if (this.destroyed) return;
    const prevPending = this.status.pendingSync;
    const prevSynced = this.status.lastSyncedAt;
    this.status = { ...this.status, ...patch };
    if (this.status.pendingSync !== prevPending || this.status.lastSyncedAt !== prevSynced) {
      const meta = {
        pendingSync: this.status.pendingSync,
        lastSyncedAt: this.status.lastSyncedAt,
      };
      saveRoomSyncMeta(this.roomId, meta);
      updateActivityIndexSyncState(this.roomId, meta);
    }
    if (this.onSyncStatusChange) {
      this.onSyncStatusChange({ ...this.status });
    }
  }

  _handleBroadcastMessage(event) {
    if (this.destroyed || !event?.data) return;
    try {
      const update = event.data instanceof Uint8Array ? event.data : new Uint8Array(event.data);
      Y.applyUpdate(this.doc, update, 'broadcast');
    } catch {
      // Ignore malformed broadcast packet
    }
  }

  _handleDocUpdate(update, origin) {
    if (this.destroyed) return;
    this._emitState();

    if (origin === 'local') {
      this._updateStatus({ pendingSync: true });
      if (this.broadcastChannel) {
        try {
          this.broadcastChannel.postMessage(update);
        } catch {
          // ignore
        }
      }
      this._scheduleRelayPublish();
    } else if (origin === 'snapshot') {
      this._updateStatus({ pendingSync: true });
      if (this.broadcastChannel) {
        try {
          this.broadcastChannel.postMessage(update);
        } catch {
          // ignore
        }
      }
      this._scheduleRelayPublish();
    }
  }

  _scheduleRelayPublish(delayMs = 600) {
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null;
      this.publishCurrentState();
    }, delayMs);
  }

  _connectAllRelays() {
    for (const url of DEFAULT_RELAYS) {
      this._connectRelay(url);
    }
  }

  _refreshConnectionCount() {
    let openCount = 0;
    for (const ws of this.sockets.values()) {
      if (ws.readyState === WebSocket.OPEN) openCount += 1;
    }
    this._updateStatus({
      connectedRelays: openCount,
      phase: openCount > 0 ? 'synced' : 'offline',
      relayDetails: this._buildRelayDetails(),
    });
  }

  _connectRelay(url) {
    if (this.destroyed || typeof WebSocket === 'undefined') return;
    const existing = this.sockets.get(url);
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
      return;
    }

    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      this._scheduleReconnect(url);
      return;
    }

    this.sockets.set(url, ws);

    ws.onopen = () => {
      if (this.destroyed) {
        ws.close();
        return;
      }
      this.retryCounts.set(url, 0);
      this._refreshConnectionCount();

      // Subscribe to NIP-78 addressable room events authored by deterministic room pubkey
      const subId = `sl-${this.crypto.roomTag.slice(0, 10)}`;
      try {
        ws.send(
          JSON.stringify([
            'REQ',
            subId,
            {
              kinds: [30078],
              authors: [this.crypto.nostrPubKey],
            },
          ]),
        );
      } catch {
        // ignore send errors
      }

      if (this.status.pendingSync || (!this.hasPublishedInitial && this._hasRoomData())) {
        this.hasPublishedInitial = true;
        this._scheduleRelayPublish(250);
      }
    };

    ws.onmessage = (event) => {
      this._handleRelayMessage(event.data);
    };

    ws.onerror = () => {
      // handled in onclose silently
    };

    ws.onclose = () => {
      if (this.sockets.get(url) === ws) {
        this.sockets.delete(url);
      }
      this._refreshConnectionCount();
      if (!this.destroyed) {
        this._scheduleReconnect(url);
      }
    };
  }

  _scheduleReconnect(url) {
    if (this.destroyed) return;
    const count = (this.retryCounts.get(url) || 0) + 1;
    this.retryCounts.set(url, count);
    const delay = Math.min(30000, 1500 * 2 ** Math.min(count, 4));
    const timer = setTimeout(() => {
      this.retryTimers.delete(url);
      this._connectRelay(url);
    }, delay);
    this.retryTimers.set(url, timer);
  }

  async _handleRelayMessage(raw) {
    if (this.destroyed || typeof raw !== 'string') return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!Array.isArray(msg)) return;

    if (msg[0] === 'EVENT' && msg[2]) {
      const ev = msg[2];
      if (!ev.id || this.seenEventIds.has(ev.id) || this.publishedEventIds.has(ev.id)) return;
      if (ev.kind !== 30078 || ev.pubkey !== this.crypto.nostrPubKey) return;

      const dTag = (ev.tags || []).find((tag) => tag[0] === 'd')?.[1] || '';
      if (!dTag.startsWith(`${this.crypto.roomTag}:`)) return;

      this.seenEventIds.add(ev.id);
      this.seenDTags.add(dTag);

      try {
        if (!verifyEvent(ev)) return;
        const compressed = await decryptBytes(this.crypto.aesKey, ev.content);
        const update = inflateSync(compressed);
        if (!this.destroyed) {
          Y.applyUpdate(this.doc, update, 'remote');
          this._updateStatus({
            phase: 'synced',
            lastSyncedAt: new Date().toISOString(),
          });
        }
      } catch {
        // Ignore undecryptable or corrupted events
      }
    }
  }

  _hasRoomData() {
    const meta = this.doc.getMap('meta');
    return Boolean(meta.get('name')) || this.doc.getMap('expenses').size > 0;
  }

  async publishCurrentState() {
    if (this.destroyed || !this.crypto || !this._hasRoomData()) return false;
    const openSockets = [...this.sockets.values()].filter((ws) => ws.readyState === WebSocket.OPEN);
    if (openSockets.length === 0) return false;

    this._updateStatus({ phase: 'syncing' });
    try {
      const rawUpdate = Y.encodeStateAsUpdate(this.doc);
      const compressed = deflateSync(rawUpdate, { level: 6 });
      const encryptedContent = await encryptBytes(this.crypto.aesKey, compressed);
      const ownDTag = `${this.crypto.roomTag}:${this.deviceId}`;
      this.seenDTags.add(ownDTag);

      const unsignedEvent = {
        kind: 30078,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['d', ownDTag],
          ['t', this.crypto.roomTag],
        ],
        content: encryptedContent,
      };
      const signedEvent = finalizeEvent(unsignedEvent, this.crypto.nostrSecretKey);
      this.publishedEventIds.add(signedEvent.id);
      this.seenEventIds.add(signedEvent.id);

      const payload = JSON.stringify(['EVENT', signedEvent]);
      for (const ws of openSockets) {
        try {
          ws.send(payload);
        } catch {
          // ignore
        }
      }

      this._updateStatus({
        phase: 'synced',
        pendingSync: false,
        lastSyncedAt: new Date().toISOString(),
      });
      return true;
    } catch {
      this._refreshConnectionCount();
      return false;
    }
  }

  async revokeAndCleanupOldRoom(actor = '') {
    const now = new Date().toISOString();
    const activityName = String(this.doc.getMap('meta').get('name') || '');
    markRoomRevoked(this.doc, actor);

    if (this.crypto) {
      const openSockets = [...this.sockets.values()].filter((ws) => ws.readyState === WebSocket.OPEN);
      if (openSockets.length > 0) {
        try {
          const tombDoc = new Y.Doc();
          const tMeta = tombDoc.getMap('meta');
          tMeta.set('id', this.roomId);
          tMeta.set('name', activityName);
          tMeta.set('revokedAt', now);
          tMeta.set('revokedBy', actor || '');
          const rawUpdate = Y.encodeStateAsUpdate(tombDoc);
          tombDoc.destroy();
          const compressed = deflateSync(rawUpdate, { level: 6 });
          const encryptedTombstone = await encryptBytes(this.crypto.aesKey, compressed);

          const eventIdsToDelete = [...this.seenEventIds].slice(-50);
          if (eventIdsToDelete.length > 0) {
            const deleteEvent = finalizeEvent(
              {
                kind: 5,
                created_at: Math.floor(Date.now() / 1000),
                tags: eventIdsToDelete.map((id) => ['e', id]),
                content: 'room key rotated',
              },
              this.crypto.nostrSecretKey,
            );
            const delPayload = JSON.stringify(['EVENT', deleteEvent]);
            for (const ws of openSockets) {
              try {
                ws.send(delPayload);
              } catch {
                // ignore
              }
            }
          }

          const dTags = new Set([...this.seenDTags, `${this.crypto.roomTag}:${this.deviceId}`]);
          const createdAt = Math.floor(Date.now() / 1000) + 1;
          for (const dTag of dTags) {
            const tombstoneEvent = finalizeEvent(
              {
                kind: 30078,
                created_at: createdAt,
                tags: [
                  ['d', dTag],
                  ['t', this.crypto.roomTag],
                ],
                content: encryptedTombstone,
              },
              this.crypto.nostrSecretKey,
            );
            const tombPayload = JSON.stringify(['EVENT', tombstoneEvent]);
            for (const ws of openSockets) {
              try {
                ws.send(tombPayload);
              } catch {
                // ignore
              }
            }
          }

          await new Promise((resolve) => setTimeout(resolve, 200));
        } catch {
          // Best-effort cleanup on relays
        }
      }
    }

    return { ok: true, revokedAt: now };
  }

  async syncNow() {
    this._updateStatus({ phase: 'connecting', relayDetails: this._buildRelayDetails() });
    this._connectAllRelays();
    if (this.crypto) {
      const subId = `sl-${this.crypto.roomTag.slice(0, 10)}`;
      const reqPayload = JSON.stringify([
        'REQ',
        subId,
        {
          kinds: [30078],
          authors: [this.crypto.nostrPubKey],
        },
      ]);
      for (const ws of this.sockets.values()) {
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(reqPayload);
          } catch {
            // ignore
          }
        }
      }
    }
    await this.publishCurrentState();
    this._refreshConnectionCount();
  }

  destroy() {
    this.destroyed = true;
    if (this.publishTimer) clearTimeout(this.publishTimer);
    for (const timer of this.retryTimers.values()) clearTimeout(timer);
    this.retryTimers.clear();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this._handleOnline);
      window.removeEventListener('offline', this._handleOffline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._handleVisibilityChange);
    }
    for (const ws of this.sockets.values()) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.sockets.clear();
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.removeEventListener('message', this._handleBroadcastMessage);
        this.broadcastChannel.close();
      } catch {
        // ignore
      }
      this.broadcastChannel = null;
    }
    if (this.persistence) {
      try {
        this.persistence.destroy();
      } catch {
        // ignore
      }
      this.persistence = null;
    }
    this.doc.off('update', this._handleDocUpdate);
    this.doc.destroy();
  }
}
