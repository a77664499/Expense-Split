import fs from 'node:fs';
import path from 'node:path';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { buildActivityReport } from '../src/core/calculator.js';
import { buildWhatsAppSummary } from '../src/core/export.js';
import { maskPaymentValue } from '../src/core/utils.js';
import {
  BACKUP_PBKDF2_ITERATIONS,
  decryptJsonBackup,
  encryptJsonBackup,
  isEncryptedBackupJson,
} from '../src/sync/crypto.js';
import {
  ENCRYPTED_INDEX_KEY,
  PIN_CONFIG_KEY,
  PIN_PBKDF2_ITERATIONS,
  disablePinLock,
  hasPinLockEnabled,
  isValidPin,
  loadPrivacyMaskPref,
  resetPinAndWipeLocalDevice,
  savePrivacyMaskPref,
  setupPinLock,
  verifyPinAndUnlock,
} from '../src/sync/devicePrivacy.js';
import {
  addOrUpdateExpense,
  addOrUpdatePerson,
  clearEncryptedIndexSession,
  cloneModelIntoNewDoc,
  createActivityDoc,
  initializeActivityMeta,
  loadActivityIndex,
  markRoomRevoked,
  readModelFromDoc,
  seedDemoActivity,
  setActivityHidden,
  setEncryptedIndexSession,
  setFxRate,
  setMultipleFxRates,
  toggleTransferSettled,
  upsertActivityIndex,
} from '../src/sync/docModel.js';
import { DEFAULT_RELAYS } from '../src/sync/syncManager.js';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('Security hardening (CSP, changelog, safe WhatsApp defaults, payment audit trail)', () => {
  it('defines a strict Content-Security-Policy meta tag in index.html pinned to DEFAULT_RELAYS', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const match = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    expect(match).not.toBeNull();
    const csp = match[1];

    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toMatch(/connect-src[^;]*\*/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");

    for (const relay of DEFAULT_RELAYS) {
      expect(relay).toMatch(/^wss:\/\//);
      expect(csp).toContain(relay);
    }
    expect(csp).toContain('https://cdn.jsdelivr.net');
  });

  it('includes a non-empty public CHANGELOG.md', () => {
    const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
    expect(changelog.trim().length).toBeGreaterThan(200);
    expect(changelog).toContain('Content-Security-Policy');
    expect(changelog).toContain('AES-256-GCM');
  });

  it('omits FPS, PayMe, and room links when WhatsApp summary is generated with safe defaults', () => {
    const model = {
      activity: {
        id: 'sec_room',
        name: 'Safe WA Test',
        date: '2026-12-27',
        baseCurrency: 'HKD',
        coordinatorPersonId: 'alice',
        settlementMode: 'coordinator',
      },
      people: [
        { id: 'alice', name: 'Alice', order: 1, fpsId: '91234567', paymeUrl: 'https://payme.hsbc/alice' },
        { id: 'bob', name: 'Bob', order: 2, fpsId: '', paymeUrl: '' },
      ],
      expenses: [
        {
          id: 'e1',
          date: '2026-12-27',
          description: 'Dinner',
          originalCurrency: 'HKD',
          originalAmountMinor: 20000,
          payerId: 'alice',
          participantIds: ['alice', 'bob'],
        },
      ],
      proxyRules: [],
      fxRates: {},
      settledTransfers: {},
    };
    const report = buildActivityReport(model);
    const safeSummary = buildWhatsAppSummary(report, model, {
      lang: 'zh-HK',
      includePaymentInfo: false,
      shareUrl: '',
    });

    expect(safeSummary).toContain('Bob → Alice');
    expect(safeSummary).not.toContain('91234567');
    expect(safeSummary).not.toContain('payme.hsbc');
    expect(safeSummary).not.toContain('http');
    expect(safeSummary).not.toContain('#r=');
    expect(safeSummary).not.toContain('&k=');
  });

  it('records masked old→new diffs for FPS/PayMe, FX rates, and settlement status without leaking raw payment info', () => {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'audit_sec',
      name: 'Audit Test',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: [{ id: 'p1', name: 'Alice' }],
    });

    addOrUpdatePerson(doc, { id: 'p1', name: 'Alice', fpsId: '99887766' }, 'Bob');
    let model = readModelFromDoc(doc);
    const alice = model.people.find((p) => p.id === 'p1');
    expect(alice.paymentUpdatedBy).toBe('Bob');
    expect(alice.paymentUpdatedAt).toBeTruthy();
    const fpsEntry = model.auditLog.find((e) => e.action === 'UPDATE_PAYMENT_INFO');
    expect(fpsEntry).toBeTruthy();
    expect(fpsEntry.detail).toContain('FPS:');
    expect(fpsEntry.detail).toContain('— → 99****66');
    expect(fpsEntry.detail).not.toContain('99887766');
    expect(fpsEntry.changes).toEqual([{ field: 'FPS', from: '—', to: '99****66' }]);

    addOrUpdatePerson(doc, { id: 'p1', name: 'Alice', paymeUrl: 'https://payme.hsbc/karina1234' }, 'Charlie');
    model = readModelFromDoc(doc);
    const alice2 = model.people.find((p) => p.id === 'p1');
    expect(alice2.paymentUpdatedBy).toBe('Charlie');
    const paymeEntry = model.auditLog.find(
      (e) => e.action === 'UPDATE_PAYMENT_INFO' && e.detail.includes('PayMe:'),
    );
    expect(paymeEntry).toBeTruthy();
    expect(paymeEntry.detail).toContain('payme.hsbc/ka****34');
    expect(paymeEntry.detail).not.toContain('karina1234');

    setFxRate(doc, 'RMB', 1.15, 'Bob');
    setMultipleFxRates(doc, { HKD: 1, RMB: 1.2, JPY: 0.055 }, 'Alice');
    toggleTransferSettled(doc, 'collect:p2->p1:10000', true, 'Bob', 'Bob → Alice: HKD 100.00');
    toggleTransferSettled(doc, 'collect:p2->p1:10000', false, 'Alice', 'Bob → Alice: HKD 100.00');
    model = readModelFromDoc(doc);

    const fxEntry = model.auditLog.find((e) => e.action === 'UPDATE_FX');
    expect(fxEntry.detail).toContain('RMB:');
    expect(fxEntry.detail).toContain('→ 1.15');
    expect(fxEntry.changes[0].field).toBe('RMB');
    expect(fxEntry.changes[0].to).toBe('1.15');

    const batchFx = model.auditLog.find((e) => e.action === 'BATCH_FX_UPDATE');
    expect(batchFx.changes.some((c) => c.field === 'RMB' && c.from === '1.15' && c.to === '1.2')).toBe(true);

    const markEntry = model.auditLog.find((e) => e.action === 'MARK_SETTLED' && e.actor === 'Bob');
    const unmarkEntry = model.auditLog.find((e) => e.action === 'UNMARK_SETTLED' && e.actor === 'Alice');
    expect(markEntry.changes).toEqual([{ field: 'status', from: 'unpaid', to: 'paid' }]);
    expect(unmarkEntry.changes).toEqual([{ field: 'status', from: 'paid', to: 'unpaid' }]);
  });

  it('uses obvious fake payment placeholders in seedDemoActivity (no HK phone numbers or payme.hsbc)', () => {
    const doc = createActivityDoc();
    seedDemoActivity(doc, 'demo_safe', 'zh-HK');
    const model = readModelFromDoc(doc);
    for (const p of model.people) {
      expect(p.fpsId || '').not.toMatch(/^[569]\d{7}$/);
      expect(p.paymeUrl || '').not.toContain('payme.hsbc');
    }
    const karina = model.people.find((p) => p.id === 'person_karina');
    expect(karina.fpsId).toBe('DEMO-FPS-0000');
    expect(karina.paymeUrl).toContain('example.com');
  });

  it('masks FPS phones, short tokens, emails, and PayMe URLs properly', () => {
    expect(maskPaymentValue('', 'fps')).toBe('');
    expect(maskPaymentValue('91234567', 'fps')).toBe('91****67');
    expect(maskPaymentValue('1234', 'fps')).toBe('1***4');
    expect(maskPaymentValue('ab', 'fps')).toBe('**');
    expect(maskPaymentValue('alice.wong@gmail.com', 'fps')).toBe('al****ng@gmail.com');
    expect(maskPaymentValue('https://payme.hsbc/karina1234', 'payme')).toBe('payme.hsbc/ka****34');
  });

  it('encrypts and decrypts JSON backups cleanly with Web Crypto PBKDF2 + AES-256-GCM', async () => {
    expect(BACKUP_PBKDF2_ITERATIONS).toBe(250000);
    const sample = JSON.stringify({
      schema: 'splitledger-backup-v1',
      activity: { name: 'Secret Japan Trip' },
      people: [{ name: 'Karina', fpsId: '98765432' }],
    });

    await expect(encryptJsonBackup(sample, 'short')).rejects.toThrow();

    const encrypted = await encryptJsonBackup(sample, 'super-secret-pass', { iterations: 10000 });
    expect(isEncryptedBackupJson(encrypted)).toBe(true);
    expect(isEncryptedBackupJson(sample)).toBe(false);
    expect(encrypted).not.toContain('Secret Japan Trip');
    expect(encrypted).not.toContain('Karina');
    expect(encrypted).not.toContain('98765432');

    const decrypted = await decryptJsonBackup(encrypted, 'super-secret-pass');
    expect(decrypted).toBe(sample);

    await expect(decryptJsonBackup(encrypted, 'wrong-password')).rejects.toThrow('DECRYPT_FAILED');

    const parsed = JSON.parse(encrypted);
    parsed.ciphertext = `${parsed.ciphertext.slice(0, -2)}AA`;
    await expect(decryptJsonBackup(JSON.stringify(parsed), 'super-secret-pass')).rejects.toThrow(
      'DECRYPT_FAILED',
    );
  });

  it('blocks zero/negative expenses in addOrUpdateExpense and quarantines them in buildActivityReport', () => {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'zero_test',
      name: 'Zero Guard',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
    });
    expect(() =>
      addOrUpdateExpense(doc, {
        description: 'Freebie',
        originalCurrency: 'HKD',
        originalAmountMinor: 0,
        payerId: 'p1',
        participantIds: ['p1', 'p2'],
      }),
    ).toThrow();
    expect(() =>
      addOrUpdateExpense(doc, {
        description: 'Negative',
        originalCurrency: 'HKD',
        originalAmountMinor: -100,
        payerId: 'p1',
        participantIds: ['p1', 'p2'],
      }),
    ).toThrow();

    const model = {
      activity: { id: 'q1', name: 'Quarantine', date: '2026-12-27', baseCurrency: 'HKD' },
      people: [
        { id: 'p1', name: 'Alice', order: 1 },
        { id: 'p2', name: 'Bob', order: 2 },
      ],
      expenses: [
        {
          id: 'valid',
          date: '2026-12-27',
          description: 'Lunch',
          originalCurrency: 'HKD',
          originalAmountMinor: 10000,
          payerId: 'p1',
          participantIds: ['p1', 'p2'],
        },
        {
          id: 'zero_exp',
          date: '2026-12-27',
          description: 'Zero Item',
          originalCurrency: 'HKD',
          originalAmountMinor: 0,
          payerId: 'p1',
          participantIds: ['p1', 'p2'],
        },
        {
          id: 'tiny_fx',
          date: '2026-12-27',
          description: 'Tiny Foreign',
          originalCurrency: 'JPY',
          originalAmountMinor: 1,
          fxRateOverride: 0.00001,
          payerId: 'p1',
          participantIds: ['p1', 'p2'],
        },
      ],
      proxyRules: [],
      fxRates: {},
      settledTransfers: {},
    };

    const report = buildActivityReport(model);
    expect(report.summary.totalBaseMinor).toBe(10000);
    expect(report.expenseRows).toHaveLength(1);
    expect(report.flaggedExpenses).toHaveLength(2);
    expect(report.flaggedExpenses.find((e) => e.id === 'zero_exp').flagReason).toBe('zero_amount');
    expect(report.flaggedExpenses.find((e) => e.id === 'tiny_fx').flagReason).toBe('converted_zero');
  });

  it('revokes old rooms via Yjs tombstone merge and clones full state into a new room without revokedAt', () => {
    const oldDoc = createActivityDoc();
    initializeActivityMeta(oldDoc, {
      id: 'room_old',
      name: 'Old Room',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: [
        { id: 'p1', name: 'Alice', fpsId: 'DEMO-FPS-0000' },
        { id: 'p2', name: 'Bob' },
      ],
    });
    addOrUpdateExpense(
      oldDoc,
      {
        id: 'e1',
        date: '2026-12-27',
        description: 'Dinner',
        originalCurrency: 'HKD',
        originalAmountMinor: 30000,
        payerId: 'p1',
        participantIds: ['p1', 'p2'],
      },
      'Alice',
    );
    const snapshotModel = readModelFromDoc(oldDoc);

    const newDoc = createActivityDoc();
    cloneModelIntoNewDoc(newDoc, snapshotModel, 'room_new', 'Alice');
    const newModel = readModelFromDoc(newDoc);
    expect(newModel.activity.id).toBe('room_new');
    expect(newModel.activity.revokedAt).toBe('');
    expect(newModel.people).toHaveLength(2);
    expect(newModel.expenses).toHaveLength(1);
    expect(newModel.auditLog.some((e) => e.action === 'ROTATE_ROOM_KEY')).toBe(true);
    expect(newModel.auditLog.some((e) => e.action === 'ADD_EXPENSE')).toBe(true);

    const peerDoc = createActivityDoc();
    Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(oldDoc));
    const tombDoc = createActivityDoc();
    const revokedAt = markRoomRevoked(oldDoc, 'Alice');
    tombDoc.getMap('meta').set('id', 'room_old');
    tombDoc.getMap('meta').set('name', 'Old Room');
    tombDoc.getMap('meta').set('revokedAt', revokedAt);
    tombDoc.getMap('meta').set('revokedBy', 'Alice');
    Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(tombDoc));

    expect(readModelFromDoc(oldDoc).activity.revokedAt).toBe(revokedAt);
    expect(readModelFromDoc(peerDoc).activity.revokedAt).toBe(revokedAt);
    expect(readModelFromDoc(peerDoc).activity.revokedBy).toBe('Alice');
    expect(readModelFromDoc(peerDoc).expenses).toHaveLength(1);
  });

  it('includes a complete public SECURITY.md covering threat model, crypto, relays, retention, and leakage risks', () => {
    const secDoc = fs.readFileSync(path.join(ROOT, 'SECURITY.md'), 'utf8');
    expect(secDoc.trim().length).toBeGreaterThan(800);
    expect(secDoc).toContain('192-bit');
    expect(secDoc).toContain('crypto.getRandomValues');
    expect(secDoc).toContain('AES-256-GCM');
    expect(secDoc).toContain('PBKDF2');
    for (const relay of DEFAULT_RELAYS) {
      expect(secDoc).toContain(relay);
    }
    expect(secDoc).toContain('Metadata');
    expect(secDoc).toContain('History');
    expect(secDoc).toContain('Screenshots');
    expect(secDoc).toContain('Chat');
    expect(secDoc).toContain('SLA');
  });

  it('encrypts localStorage activity index under device PIN lock and supports unlock/disable/reset-wipe', async () => {
    function createMockStorage() {
      const map = new Map();
      return {
        get length() {
          return map.size;
        },
        key(i) {
          return [...map.keys()][i] ?? null;
        },
        getItem(k) {
          return map.has(k) ? map.get(k) : null;
        },
        setItem(k, v) {
          map.set(String(k), String(v));
        },
        removeItem(k) {
          map.delete(String(k));
        },
      };
    }

    expect(PIN_PBKDF2_ITERATIONS).toBe(150000);
    expect(isValidPin('2468')).toBe(true);
    expect(isValidPin('123456')).toBe(true);
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('1234567')).toBe(false);
    expect(isValidPin('abcd')).toBe(false);

    const storage = createMockStorage();
    const activities = [
      {
        roomId: 'room_alpha',
        secretKey: 'SUPER_SECRET_ROOM_KEY_XYZ',
        name: 'Private Macau Trip',
        hidden: true,
      },
    ];
    storage.setItem('splitledger_index_v1', JSON.stringify(activities));
    storage.setItem('splitledger_sync_v1_room_alpha', '{"pendingSync":false}');
    storage.setItem('splitledger_me_v1_room_alpha', 'p1');

    expect(hasPinLockEnabled(storage)).toBe(false);
    await setupPinLock('2468', activities, { storage, iterations: 10000, autoLockMinutes: 5 });
    expect(hasPinLockEnabled(storage)).toBe(true);
    expect(storage.getItem('splitledger_index_v1')).toBeNull();
    expect(storage.getItem(PIN_CONFIG_KEY)).not.toContain('2468');
    const encRaw = storage.getItem(ENCRYPTED_INDEX_KEY);
    expect(encRaw).toBeTruthy();
    expect(encRaw).not.toContain('Private Macau Trip');
    expect(encRaw).not.toContain('SUPER_SECRET_ROOM_KEY_XYZ');

    const bad = await verifyPinAndUnlock('9999', { storage });
    expect(bad.ok).toBe(false);

    const good = await verifyPinAndUnlock('2468', { storage });
    expect(good.ok).toBe(true);
    expect(good.activities).toHaveLength(1);
    expect(good.activities[0].name).toBe('Private Macau Trip');
    expect(good.activities[0].hidden).toBe(true);

    const badDisable = await disablePinLock('1111', activities, { storage });
    expect(badDisable.ok).toBe(false);
    expect(hasPinLockEnabled(storage)).toBe(true);

    const goodDisable = await disablePinLock('2468', activities, { storage });
    expect(goodDisable.ok).toBe(true);
    expect(hasPinLockEnabled(storage)).toBe(false);
    expect(storage.getItem(ENCRYPTED_INDEX_KEY)).toBeNull();
    expect(JSON.parse(storage.getItem('splitledger_index_v1'))[0].roomId).toBe('room_alpha');

    savePrivacyMaskPref(true, storage);
    expect(loadPrivacyMaskPref(storage)).toBe(true);
    await setupPinLock('1357', activities, { storage, iterations: 10000 });
    resetPinAndWipeLocalDevice(storage);
    expect(hasPinLockEnabled(storage)).toBe(false);
    expect(storage.getItem(ENCRYPTED_INDEX_KEY)).toBeNull();
    expect(storage.getItem('splitledger_index_v1')).toBeNull();
    expect(storage.getItem('splitledger_sync_v1_room_alpha')).toBeNull();
    expect(storage.getItem('splitledger_me_v1_room_alpha')).toBeNull();
    expect(loadPrivacyMaskPref(storage)).toBe(false);
  });

  it('preserves hidden flag on upsertActivityIndex and toggles it with setActivityHidden', () => {
    const prevWindow = globalThis.window;
    const map = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(String(k), String(v)),
        removeItem: (k) => map.delete(String(k)),
      },
    };
    try {
      clearEncryptedIndexSession();
      upsertActivityIndex({
        roomId: 'r_hide',
        secretKey: 'k_hide',
        name: 'Hidden Test',
        baseCurrency: 'HKD',
        peopleCount: 2,
        expenseCount: 1,
      });
      expect(loadActivityIndex()[0].hidden).toBe(false);

      setActivityHidden('r_hide', true);
      expect(loadActivityIndex()[0].hidden).toBe(true);

      // Updating sync/meta info must preserve hidden: true
      upsertActivityIndex({
        roomId: 'r_hide',
        secretKey: 'k_hide',
        name: 'Hidden Test Updated',
        baseCurrency: 'HKD',
        peopleCount: 3,
        expenseCount: 2,
      });
      const updated = loadActivityIndex()[0];
      expect(updated.name).toBe('Hidden Test Updated');
      expect(updated.hidden).toBe(true);

      // When locked (PIN enabled, no active session), loadActivityIndex returns []
      map.set(
        PIN_CONFIG_KEY,
        JSON.stringify({ salt: 'abc', verifier: 'def', iterations: 10000 }),
      );
      clearEncryptedIndexSession();
      expect(loadActivityIndex()).toEqual([]);

      // Unlocked session reads from memory cache
      setEncryptedIndexSession({}, [{ roomId: 'mem1', name: 'In Memory', hidden: false }]);
      expect(loadActivityIndex()[0].roomId).toBe('mem1');
      clearEncryptedIndexSession();
    } finally {
      globalThis.window = prevWindow;
    }
  });
});
