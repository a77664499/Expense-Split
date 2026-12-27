import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  buildRoomHash,
  decryptBytes,
  deriveRoomCrypto,
  encryptBytes,
  generateRoomCredentials,
  parseRoomLink,
} from '../src/sync/crypto.js';
import { calculateBalances } from '../src/core/calculator.js';
import { detectInAppBrowser } from '../src/sync/envCheck.js';
import {
  addOrUpdateExpense,
  addOrUpdateGroup,
  addOrUpdatePerson,
  applySnapshotFromHashParam,
  clearRoomSyncMeta,
  createActivityDoc,
  emptyTrash,
  encodeSnapshotToHashParam,
  getRememberedIdentity,
  initializeActivityMeta,
  loadActivityIndex,
  loadRoomSyncMeta,
  purgeExpense,
  readModelFromDoc,
  removeExpense,
  removeFromActivityIndex,
  removeGroup,
  removePerson,
  removeProxyGroup,
  restoreExpense,
  saveRoomSyncMeta,
  setFxRate,
  setProxyGroup,
  setProxyRule,
  setRememberedIdentity,
  transferProxyGroupPayer,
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

describe('Step-1 initialGroups & custom quick-select groups CRDT lifecycle', () => {
  it('initializes people, proxy rules, linked family group, and custom group from Step-1 initialGroups', () => {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'room_grp_init',
      name: 'Family Weekend',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: ['Peter'],
      initialGroups: [
        {
          name: 'Stephen 一家',
          members: ['Stephen', 'Helen', 'Child 1', 'Child 2'],
          mergeBilling: true,
        },
        {
          name: '大人組',
          members: ['Stephen', 'Helen', 'Peter'],
          mergeBilling: false,
        },
      ],
    });

    const model = readModelFromDoc(doc);
    expect(model.people.map((p) => p.name).sort()).toEqual(['Child 1', 'Child 2', 'Helen', 'Peter', 'Stephen']);
    expect(model.proxyRules).toHaveLength(3);
    const stephen = model.people.find((p) => p.name === 'Stephen');
    expect(model.proxyRules.every((r) => r.proxyPayerId === stephen.id)).toBe(true);

    expect(model.groups).toHaveLength(2);
    const familyGrp = model.groups.find((g) => g.linkedProxyPayerId === stephen.id);
    const customGrp = model.groups.find((g) => !g.linkedProxyPayerId);
    expect(familyGrp.name).toBe('Stephen 一家');
    expect(familyGrp.memberIds).toHaveLength(4);
    expect(customGrp.name).toBe('大人組');
    expect(customGrp.memberIds).toHaveLength(3);

    // Removing proxy group also cleans up linked family group while keeping custom group
    removeProxyGroup(doc, stephen.id, 'Stephen');
    const afterProxyRm = readModelFromDoc(doc);
    expect(afterProxyRm.proxyRules).toHaveLength(0);
    expect(afterProxyRm.groups.map((g) => g.name)).toEqual(['大人組']);
  });

  it('supports addOrUpdateGroup, removeGroup, removePerson cleanup, and CRDT convergence', () => {
    const docA = createActivityDoc();
    initializeActivityMeta(docA, {
      id: 'room_grp_crdt',
      name: 'CRDT Groups',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: [
        { id: 'p1', name: 'Stephen' },
        { id: 'p2', name: 'Helen' },
        { id: 'p3', name: 'Peter' },
      ],
    });

    const docB = createActivityDoc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    const g1 = addOrUpdateGroup(docA, { name: 'A車', memberIds: ['p1', 'p3'] }, 'Stephen');
    const g2 = addOrUpdateGroup(docB, { name: '大人組', memberIds: ['p1', 'p2', 'p3'] }, 'Helen');

    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB), 'remote');
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');

    expect(readModelFromDoc(docA).groups.map((g) => g.name).sort()).toEqual(['A車', '大人組']);
    expect(readModelFromDoc(docB).groups.map((g) => g.name).sort()).toEqual(['A車', '大人組']);

    // Removing p3 drops 'A車' (< 2 members) and shrinks '大人組' to ['p1', 'p2']
    removePerson(docA, 'p3', 'Stephen');
    const afterRmPerson = readModelFromDoc(docA).groups;
    expect(afterRmPerson.map((g) => g.id)).toEqual([g2]);
    expect(afterRmPerson[0].memberIds.sort()).toEqual(['p1', 'p2']);

    // Explicitly removing g2 clears groups
    removeGroup(docA, g2, 'Stephen');
    expect(readModelFromDoc(docA).groups).toHaveLength(0);
    expect(g1).toBeTruthy();
  });

  it('transfers a proxy group payer atomically (Stephen -> Helen), updates default name, preserves custom name, leaves other families untouched, and reconciles balances', () => {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'room_swap',
      name: 'Family Swap',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: ['tom'],
      initialGroups: [
        { name: 'Stephen 一家', members: ['Stephen', 'Helen', 'Cild 1'], mergeBilling: true },
        { name: 'ema 一家', members: ['ema', 'peter', 'child E'], mergeBilling: true },
      ],
    });
    const initialModel = readModelFromDoc(doc);
    const byName = Object.fromEntries(initialModel.people.map((p) => [p.name, p]));
    addOrUpdateExpense(
      doc,
      {
        id: 'exp_dinner',
        date: '2026-12-27',
        description: 'Dinner',
        originalCurrency: 'HKD',
        originalAmountMinor: 70000,
        payerId: byName.tom.id,
        participantIds: initialModel.people.map((p) => p.id),
      },
      'tom',
    );

    const ok = transferProxyGroupPayer(doc, byName.Stephen.id, byName.Helen.id, 'Stephen');
    expect(ok).toBe(true);

    const swapped = readModelFromDoc(doc);
    const helenCovered = swapped.proxyRules
      .filter((r) => r.proxyPayerId === byName.Helen.id)
      .map((r) => r.coveredPersonId)
      .sort();
    expect(helenCovered).toEqual([byName.Stephen.id, byName['Cild 1'].id].sort());
    expect(swapped.proxyRules.some((r) => r.coveredPersonId === byName.Helen.id)).toBe(false);

    // Other family group (ema) remains untouched
    const emaCovered = swapped.proxyRules
      .filter((r) => r.proxyPayerId === byName.ema.id)
      .map((r) => r.coveredPersonId)
      .sort();
    expect(emaCovered).toEqual([byName.peter.id, byName['child E'].id].sort());

    // Default family group name updates to Helen 一家
    const linkedGrp = swapped.groups.find((g) => g.linkedProxyPayerId === byName.Helen.id);
    expect(linkedGrp).toBeTruthy();
    expect(linkedGrp.name).toBe('Helen 一家');
    expect(linkedGrp.memberIds.sort()).toEqual(
      [byName.Helen.id, byName.Stephen.id, byName['Cild 1'].id].sort(),
    );

    // Accounting reconciles cleanly with Helen absorbing all 3 shares (300.00)
    const calc = calculateBalances(swapped);
    const balById = Object.fromEntries(calc.balances.map((b) => [b.personId, b]));
    expect(balById[byName.Helen.id].finalResponsibilityMinor).toBe(30000);
    expect(balById[byName.Stephen.id].netMinor).toBe(0);
    expect(balById[byName['Cild 1'].id].netMinor).toBe(0);

    // Custom linked group name is preserved when handing over to solo member tom
    addOrUpdateGroup(
      doc,
      { id: linkedGrp.id, name: '陳氏一家', memberIds: linkedGrp.memberIds, linkedProxyPayerId: byName.Helen.id },
      'Helen',
    );
    expect(transferProxyGroupPayer(doc, byName.Helen.id, byName.tom.id, 'Helen')).toBe(true);
    const handedOver = readModelFromDoc(doc);
    const tomCovered = handedOver.proxyRules
      .filter((r) => r.proxyPayerId === byName.tom.id)
      .map((r) => r.coveredPersonId)
      .sort();
    expect(tomCovered).toEqual([byName.Stephen.id, byName.Helen.id, byName['Cild 1'].id].sort());
    expect(handedOver.groups.find((g) => g.linkedProxyPayerId === byName.tom.id).name).toBe('陳氏一家');
  });
});

describe('Device-only identity persistence & URL hash purity', () => {
  it('stores identity per room in localStorage, clears on removeFromActivityIndex, and never embeds identity in room URL hash', () => {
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
      setRememberedIdentity('room_a', 'person_helen');
      setRememberedIdentity('room_b', 'person_stephen');
      expect(getRememberedIdentity('room_a')).toBe('person_helen');
      expect(getRememberedIdentity('room_b')).toBe('person_stephen');

      upsertActivityIndex({ roomId: 'room_a', secretKey: 'key_a', name: 'Trip A' });
      removeFromActivityIndex('room_a');
      expect(getRememberedIdentity('room_a')).toBe('');
      expect(getRememberedIdentity('room_b')).toBe('person_stephen');

      const hash = buildRoomHash('room_a', 'key_a', 'snap_xyz');
      const params = new URLSearchParams(hash.replace(/^#/, ''));
      expect([...params.keys()].sort()).toEqual(['k', 'r', 's']);
      expect(hash).not.toContain('helen');
      expect(hash).not.toContain('stephen');
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    }
  });
});

describe('Child role persistence & CRDT sync', () => {
  it('sets isChild from initialMembers objects and initialGroups.childMembers, promotes existing member, toggles via addOrUpdatePerson, and merges across replicas', () => {
    const docA = createActivityDoc();
    initializeActivityMeta(docA, {
      id: 'room_kids',
      name: 'Kids Trip',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: [
        { id: 'p_helen', name: 'Helen', isChild: false },
        { id: 'p_shared_kid', name: 'Shared Kid', isChild: false },
        { id: 'p_tiny', name: 'Tiny', isChild: true },
      ],
      initialGroups: [
        {
          name: 'Stephen 一家',
          members: ['Stephen', 'Helen', 'Child 1', 'Shared Kid'],
          childMembers: ['Child 1', 'Shared Kid'],
          mergeBilling: true,
        },
      ],
    });

    const byName = Object.fromEntries(readModelFromDoc(docA).people.map((p) => [p.name, p]));
    expect(byName.Helen.isChild).toBe(false);
    expect(byName.Stephen.isChild).toBe(false);
    expect(byName.Tiny.isChild).toBe(true);
    expect(byName['Child 1'].isChild).toBe(true);
    // Existing person promoted to isChild: true when marked inside a group
    expect(byName['Shared Kid'].isChild).toBe(true);

    // Clone to replica B and toggle Child 1 off on B while toggling Tiny off on A
    const docB = createActivityDoc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    addOrUpdatePerson(docB, { id: byName['Child 1'].id, name: 'Child 1', isChild: false }, 'Helen');
    addOrUpdatePerson(docA, { id: byName.Tiny.id, name: 'Tiny', isChild: false }, 'Stephen');

    const updateA = Y.encodeStateAsUpdate(docA);
    const updateB = Y.encodeStateAsUpdate(docB);
    Y.applyUpdate(docA, updateB, 'remote');
    Y.applyUpdate(docB, updateA, 'remote');

    const mergedA = Object.fromEntries(readModelFromDoc(docA).people.map((p) => [p.name, p]));
    const mergedB = Object.fromEntries(readModelFromDoc(docB).people.map((p) => [p.name, p]));
    expect(mergedA['Child 1'].isChild).toBe(false);
    expect(mergedB['Child 1'].isChild).toBe(false);
    expect(mergedA.Tiny.isChild).toBe(false);
    expect(mergedB.Tiny.isChild).toBe(false);
    expect(mergedA['Shared Kid'].isChild).toBe(true);
    expect(mergedB['Shared Kid'].isChild).toBe(true);
  });
});

describe('Member rename & PayMe URL sanitization', () => {
  it('renames a member preserving expenses, updates default linked family group name, preserves custom group name, ignores empty name, and sanitizes paymeUrl', () => {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'room_rename',
      name: 'Rename QA',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: ['Peter'],
      initialGroups: [
        { name: 'Stephen 一家', members: ['Stephen', 'Helen', 'Cild 1'], mergeBilling: true },
        { name: '特別組', members: ['Peter', 'Helen'], mergeBilling: false },
      ],
    });

    const initial = readModelFromDoc(doc);
    const byName = Object.fromEntries(initial.people.map((p) => [p.name, p]));
    addOrUpdateExpense(
      doc,
      {
        id: 'exp_r1',
        date: '2026-12-27',
        description: 'Lunch',
        originalCurrency: 'HKD',
        originalAmountMinor: 30000,
        payerId: byName.Stephen.id,
        participantIds: [byName.Stephen.id, byName.Helen.id, byName['Cild 1'].id],
      },
      'Stephen',
    );

    // Rename Stephen -> Steven (updates default linked family group name)
    addOrUpdatePerson(
      doc,
      { id: byName.Stephen.id, name: 'Steven', paymeUrl: 'payme.hsbc/steven' },
      'Stephen',
    );
    // Rename Cild 1 -> Child 1 and try unsafe PayMe URL
    addOrUpdatePerson(
      doc,
      { id: byName['Cild 1'].id, name: 'Child 1', paymeUrl: 'javascript:alert(1)' },
      'Steven',
    );
    // Empty name update must preserve existing name
    addOrUpdatePerson(doc, { id: byName.Helen.id, name: '   ' }, 'Steven');

    const after = readModelFromDoc(doc);
    const steven = after.people.find((p) => p.id === byName.Stephen.id);
    const child1 = after.people.find((p) => p.id === byName['Cild 1'].id);
    const helen = after.people.find((p) => p.id === byName.Helen.id);

    expect(steven.name).toBe('Steven');
    expect(steven.paymeUrl).toBe('https://payme.hsbc/steven');
    expect(child1.name).toBe('Child 1');
    expect(child1.paymeUrl).toBe('');
    expect(helen.name).toBe('Helen');

    expect(after.groups.find((g) => g.linkedProxyPayerId === steven.id).name).toBe('Steven 一家');
    expect(after.auditLog.some((a) => a.action === 'RENAME_PERSON' && a.detail === 'Stephen → Steven')).toBe(true);
    expect(after.auditLog.some((a) => a.action === 'RENAME_PERSON' && a.detail === 'Cild 1 → Child 1')).toBe(true);

    // Balances stay intact and reconcile to zero
    const calc = calculateBalances(after);
    expect(calc.totalBaseMinor).toBe(30000);
    expect(calc.balances.reduce((s, b) => s + b.netMinor, 0)).toBe(0);

    // Custom family group name is preserved on rename
    const linked = after.groups.find((g) => g.linkedProxyPayerId === steven.id);
    addOrUpdateGroup(
      doc,
      { id: linked.id, name: '陳氏家庭', memberIds: linked.memberIds, linkedProxyPayerId: steven.id },
      'Steven',
    );
    addOrUpdatePerson(doc, { id: steven.id, name: 'Steve' }, 'Steve');
    const afterCustom = readModelFromDoc(doc);
    expect(afterCustom.groups.find((g) => g.linkedProxyPayerId === steven.id).name).toBe('陳氏家庭');
  });
});

describe('parseRoomLink for Home Screen PWA Join-by-Link', () => {
  it('parses full URLs, snapshot links, WhatsApp invite messages, bare hashes/params, and rejects invalid inputs', () => {
    expect(
      parseRoomLink('https://a77664499.github.io/Expense-Split/#r=b81737778ad336ec&k=GAn3uemfH5nVwxCLe411ED1_EAiRNh3v'),
    ).toEqual({
      roomId: 'b81737778ad336ec',
      secretKey: 'GAn3uemfH5nVwxCLe411ED1_EAiRNh3v',
      snapshotParam: '',
    });

    expect(
      parseRoomLink('https://a77664499.github.io/Expense-Split/#r=room123&k=key_ABC-1&s=eJw123_abc='),
    ).toEqual({
      roomId: 'room123',
      secretKey: 'key_ABC-1',
      snapshotParam: 'eJw123_abc=',
    });

    const whatsappMsg = [
      '我開咗「深圳旅行」嘅夾數表，撳入去就可以一齊記數：',
      'https://a77664499.github.io/Expense-Split/#r=b81737778ad336ec&k=GAn3uemfH5nVwxCLe411ED1_EAiRNh3v&s=snap_99。',
      '唔使登入裝 App！',
    ].join('\n');
    expect(parseRoomLink(whatsappMsg)).toEqual({
      roomId: 'b81737778ad336ec',
      secretKey: 'GAn3uemfH5nVwxCLe411ED1_EAiRNh3v',
      snapshotParam: 'snap_99',
    });

    expect(parseRoomLink('#r=abc&k=xyz')).toEqual({ roomId: 'abc', secretKey: 'xyz', snapshotParam: '' });
    expect(parseRoomLink('r=abc&k=xyz')).toEqual({ roomId: 'abc', secretKey: 'xyz', snapshotParam: '' });

    expect(parseRoomLink('https://a77664499.github.io/Expense-Split/')).toBeNull();
    expect(parseRoomLink('#r=only_room')).toBeNull();
    expect(parseRoomLink('')).toBeNull();
    expect(parseRoomLink('hello world')).toBeNull();
  });
});
