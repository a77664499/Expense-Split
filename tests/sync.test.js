import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  decryptBytes,
  deriveRoomCrypto,
  encryptBytes,
  generateRoomCredentials,
} from '../src/sync/crypto.js';
import {
  addOrUpdateExpense,
  applySnapshotFromHashParam,
  createActivityDoc,
  encodeSnapshotToHashParam,
  initializeActivityMeta,
  readModelFromDoc,
  setFxRate,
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
