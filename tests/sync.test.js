import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  decryptBytes,
  deriveRoomCrypto,
  encryptBytes,
  generateRoomCredentials,
} from '../src/sync/crypto.js';
import { calculateBalances } from '../src/core/calculator.js';
import { detectInAppBrowser } from '../src/sync/envCheck.js';
import {
  addOrUpdateExpense,
  applySnapshotFromHashParam,
  clearRoomSyncMeta,
  createActivityDoc,
  emptyTrash,
  encodeSnapshotToHashParam,
  initializeActivityMeta,
  loadActivityIndex,
  loadRoomSyncMeta,
  purgeExpense,
  readModelFromDoc,
  removeExpense,
  removeProxyGroup,
  restoreExpense,
  saveRoomSyncMeta,
  setFxRate,
  setProxyGroup,
  setProxyRule,
  updateActivityIndexSyncState,
  upsertActivityIndex,
} from '../src/sync/docModel.js';

describe('E2EE crypto & deterministic key derivation', () => {
  it('derives deterministic keys and roundtrips AES-256-GCM encryption', async () => {
    const { roomId, secretKey } = generateRoomCredentials();
    const c1 = await deriveRoomCrypto(roomId, secretKey);
    const c2 = await deriveRoomCrypto(roomId, secretKey);

    expect(c1.nostrPubKey).toBe(c2.nostrPubKey);
    expect(c1.roomTag).toBe(c2.roomTag);

    const message = new TextEncoder().encode('深圳火鍋 RMB 1,180.00');
    const encrypted = await encryptBytes(c1.aesKey, message);
    expect(encrypted.startsWith('v1:')).toBe(true);

    const decrypted = await decryptBytes(c2.aesKey, encrypted);
    expect(new TextDecoder().decode(decrypted)).toBe('深圳火鍋 RMB 1,180.00');

    const wrongCreds = await deriveRoomCrypto(roomId, 'wrong-secret-key');
    await expect(decryptBytes(wrongCreds.aesKey, encrypted)).rejects.toThrow();
  });
});

describe('CRDT offline concurrent merge & snapshot hash roundtrip', () => {
  it('merges concurrent edits from two offline devices without losing any expense or FX update', () => {
    const docA = createActivityDoc();
    initializeActivityMeta(docA, {
      id: 'room_test',
      name: 'Osaka Trip',
      date: '2026-12-26',
      baseCurrency: 'HKD',
      initialMembers: [
        { id: 'alice', name: 'Alice' },
        { id: 'karina', name: 'Karina' },
      ],
    });

    // Clone base state to Device B
    const docB = createActivityDoc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    // Concurrent offline edits
    addOrUpdateExpense(
      docA,
      {
        id: 'exp_ramen',
        date: '2026-12-26',
        description: 'Ramen',
        originalCurrency: 'JPY',
        originalAmountMinor: 3200,
        payerId: 'alice',
        participantIds: ['alice', 'karina'],
      },
      'Alice',
    );

    addOrUpdateExpense(
      docB,
      {
        id: 'exp_taxi',
        date: '2026-12-26',
        description: 'Taxi',
        originalCurrency: 'HKD',
        originalAmountMinor: 20000,
        payerId: 'karina',
        participantIds: ['alice', 'karina'],
      },
      'Karina',
    );
    setFxRate(docB, 'JPY', 0.055, 'Karina');

    // Sync updates bidirectionally
    const updateA = Y.encodeStateAsUpdate(docA);
    const updateB = Y.encodeStateAsUpdate(docB);
    Y.applyUpdate(docA, updateB, 'remote');
    Y.applyUpdate(docB, updateA, 'remote');

    const modelA = readModelFromDoc(docA);
    const modelB = readModelFromDoc(docB);

    expect(modelA.expenses.map((e) => e.id).sort()).toEqual(['exp_ramen', 'exp_taxi']);
    expect(modelB.expenses.map((e) => e.id).sort()).toEqual(['exp_ramen', 'exp_taxi']);
    expect(modelA.fxRates.JPY).toBe(0.055);
    expect(modelB.fxRates.JPY).toBe(0.055);
  });

  it('encodes and decodes snapshot hash parameter cleanly', () => {
    const source = createActivityDoc();
    initializeActivityMeta(source, {
      id: 'room_snap',
      name: 'Snapshot Test',
      date: '2026-12-26',
      baseCurrency: 'HKD',
      initialMembers: [{ id: 'p1', name: 'Alice' }],
    });
    const hashParam = encodeSnapshotToHashParam(source);
    expect(typeof hashParam).toBe('string');
    expect(hashParam.length).toBeGreaterThan(20);

    const target = createActivityDoc();
    expect(applySnapshotFromHashParam(target, hashParam)).toBe(true);
    expect(readModelFromDoc(target).activity.name).toBe('Snapshot Test');
    expect(readModelFromDoc(target).people[0].name).toBe('Alice');
  });
});

describe('Soft-delete Trash (restore, purge, emptyTrash, CRDT convergence)', () => {
  function createSeededDoc() {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'room_trash',
      name: 'Trash Test',
      date: '2026-12-26',
      baseCurrency: 'HKD',
      initialMembers: [
        { id: 'alice', name: 'Alice' },
        { id: 'karina', name: 'Karina' },
      ],
    });
    addOrUpdateExpense(
      doc,
      {
        id: 'exp_1',
        date: '2026-12-26',
        description: 'Dim Sum',
        originalCurrency: 'HKD',
        originalAmountMinor: 30000,
        payerId: 'alice',
        participantIds: ['alice', 'karina'],
      },
      'Alice',
    );
    addOrUpdateExpense(
      doc,
      {
        id: 'exp_2',
        date: '2026-12-26',
        description: 'Taxi',
        originalCurrency: 'HKD',
        originalAmountMinor: 10000,
        payerId: 'karina',
        participantIds: ['alice', 'karina'],
      },
      'Karina',
    );
    return doc;
  }

  it('soft-deletes to deletedExpenses, excludes from balances, and restores identically', () => {
    const doc = createSeededDoc();
    expect(calculateBalances(readModelFromDoc(doc)).totalBaseMinor).toBe(40000);

    const trashed = removeExpense(doc, 'exp_1', 'Karina');
    expect(trashed.deletedAt).toBeTruthy();
    expect(trashed.deletedBy).toBe('Karina');

    const afterTrash = readModelFromDoc(doc);
    expect(afterTrash.expenses.map((e) => e.id)).toEqual(['exp_2']);
    expect(afterTrash.deletedExpenses.map((e) => e.id)).toEqual(['exp_1']);
    expect(calculateBalances(afterTrash).totalBaseMinor).toBe(10000);

    const restored = restoreExpense(doc, 'exp_1', 'Alice');
    expect(restored.deletedAt).toBeNull();
    const afterRestore = readModelFromDoc(doc);
    expect(afterRestore.expenses.map((e) => e.id).sort()).toEqual(['exp_1', 'exp_2']);
    expect(afterRestore.deletedExpenses).toHaveLength(0);
    expect(calculateBalances(afterRestore).totalBaseMinor).toBe(40000);
  });

  it('permanently removes items with purgeExpense and emptyTrash', () => {
    const doc = createSeededDoc();
    removeExpense(doc, 'exp_1', 'Alice');
    purgeExpense(doc, 'exp_1', 'Alice');
    expect(readModelFromDoc(doc).deletedExpenses).toHaveLength(0);
    expect(restoreExpense(doc, 'exp_1', 'Alice')).toBeNull();

    removeExpense(doc, 'exp_2', 'Karina');
    expect(readModelFromDoc(doc).deletedExpenses).toHaveLength(1);
    const emptied = emptyTrash(doc, 'Karina');
    expect(emptied).toBe(1);
    expect(readModelFromDoc(doc).deletedExpenses).toHaveLength(0);
  });

  it('converges soft-delete and restore cleanly across CRDT replicas', () => {
    const docA = createSeededDoc();
    const docB = createActivityDoc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    removeExpense(docA, 'exp_1', 'Alice');
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');
    expect(readModelFromDoc(docB).expenses.map((e) => e.id)).toEqual(['exp_2']);
    expect(readModelFromDoc(docB).deletedExpenses.map((e) => e.id)).toEqual(['exp_1']);

    restoreExpense(docB, 'exp_1', 'Karina');
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB), 'remote');
    expect(readModelFromDoc(docA).expenses.map((e) => e.id).sort()).toEqual(['exp_1', 'exp_2']);
    expect(readModelFromDoc(docA).deletedExpenses).toHaveLength(0);
  });
});

describe('Environment detection & persistent room sync metadata', () => {
  it('detects common Hong Kong in-app browsers accurately', () => {
    expect(detectInAppBrowser('Mozilla/5.0 WhatsApp/2.24.1')).toEqual({ isInApp: true, appName: 'WhatsApp' });
    expect(detectInAppBrowser('Mozilla/5.0 MicroMessenger/8.0.40')).toEqual({ isInApp: true, appName: 'WeChat' });
    expect(detectInAppBrowser('Mozilla/5.0 Instagram 300.0')).toEqual({ isInApp: true, appName: 'Instagram' });
    expect(detectInAppBrowser('Mozilla/5.0 [FBAN/FBIOS;FBAV/440.0]')).toEqual({ isInApp: true, appName: 'Facebook' });
    expect(detectInAppBrowser('Mozilla/5.0 Line/14.1.0')).toEqual({ isInApp: true, appName: 'LINE' });
    expect(detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1')).toEqual({ isInApp: false, appName: '' });
    expect(detectInAppBrowser('Mozilla/5.0 Chrome/130.0.0.0')).toEqual({ isInApp: false, appName: '' });
  });

  it('persists pendingSync/lastSyncedAt and keeps activity index sync badges intact', () => {
    const store = new Map();
    const prevWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    try {
      saveRoomSyncMeta('r1', { pendingSync: true, lastSyncedAt: null });
      expect(loadRoomSyncMeta('r1')).toEqual({ pendingSync: true, lastSyncedAt: null });

      upsertActivityIndex({ roomId: 'r1', secretKey: 'k1', name: 'Dinner', baseCurrency: 'HKD', peopleCount: 4, expenseCount: 2 });
      expect(loadActivityIndex()[0].pendingSync).toBe(true);

      updateActivityIndexSyncState('r1', { pendingSync: false, lastSyncedAt: '2026-12-27T05:00:00.000Z' });
      saveRoomSyncMeta('r1', { pendingSync: false, lastSyncedAt: '2026-12-27T05:00:00.000Z' });
      expect(loadActivityIndex()[0].pendingSync).toBe(false);
      expect(loadActivityIndex()[0].lastSyncedAt).toBe('2026-12-27T05:00:00.000Z');

      // Re-upserting metadata without passing sync fields must preserve existing sync state
      upsertActivityIndex({ roomId: 'r1', secretKey: 'k1', name: 'Dinner Updated', baseCurrency: 'HKD', peopleCount: 5, expenseCount: 3 });
      expect(loadActivityIndex()[0].pendingSync).toBe(false);
      expect(loadActivityIndex()[0].lastSyncedAt).toBe('2026-12-27T05:00:00.000Z');

      clearRoomSyncMeta('r1');
      expect(loadRoomSyncMeta('r1')).toEqual({ pendingSync: false, lastSyncedAt: null });
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    }
  });
});

describe('Multi-person family proxy groups (setProxyGroup / removeProxyGroup / CRDT merge)', () => {
  function createFamilyDoc() {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'room_family',
      name: 'Family Trip',
      date: '2026-12-28',
      baseCurrency: 'HKD',
      initialMembers: [
        { id: 'stephen', name: 'Stephen' },
        { id: 'helen', name: 'Helen' },
        { id: 'c1', name: 'Child 1' },
        { id: 'c2', name: 'Child 2' },
        { id: 'peter', name: 'Peter' },
      ],
    });
    return doc;
  }

  it('sets multiple covered members atomically, updates selection, reassigns from another payer, and removes group', () => {
    const doc = createFamilyDoc();
    // Initial rule where Peter covers Child 2
    setProxyRule(doc, 'c2', 'peter', 'Peter');
    // Assign Stephen to cover Helen, Child 1, and reassign Child 2 (also ignores self)
    setProxyGroup(doc, 'stephen', ['stephen', 'helen', 'c1', 'c2'], 'Stephen');
    let rules = readModelFromDoc(doc).proxyRules;
    expect(rules.filter((r) => r.proxyPayerId === 'stephen').map((r) => r.coveredPersonId).sort()).toEqual([
      'c1',
      'c2',
      'helen',
    ]);
    expect(rules.filter((r) => r.proxyPayerId === 'peter')).toHaveLength(0);

    // Update Stephen's group to drop Child 2
    setProxyGroup(doc, 'stephen', ['helen', 'c1'], 'Stephen');
    rules = readModelFromDoc(doc).proxyRules;
    expect(rules.map((r) => r.coveredPersonId).sort()).toEqual(['c1', 'helen']);

    // Remove entire group
    removeProxyGroup(doc, 'stephen', 'Stephen');
    expect(readModelFromDoc(doc).proxyRules).toHaveLength(0);
  });

  it('merges concurrent proxy additions for different children under the same payer across offline devices', () => {
    const docA = createFamilyDoc();
    const docB = createActivityDoc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    setProxyGroup(docA, 'stephen', ['helen', 'c1'], 'Stephen');
    setProxyRule(docB, 'c2', 'stephen', 'Helen');

    const updateA = Y.encodeStateAsUpdate(docA);
    const updateB = Y.encodeStateAsUpdate(docB);
    Y.applyUpdate(docA, updateB, 'remote');
    Y.applyUpdate(docB, updateA, 'remote');

    const idsA = readModelFromDoc(docA).proxyRules.map((r) => r.coveredPersonId).sort();
    const idsB = readModelFromDoc(docB).proxyRules.map((r) => r.coveredPersonId).sort();
    expect(idsA).toEqual(['c1', 'c2', 'helen']);
    expect(idsB).toEqual(['c1', 'c2', 'helen']);
  });
});
