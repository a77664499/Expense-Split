import {
  base64UrlToBytes,
  bytesToBase64Url,
  decryptBytes,
  encryptBytes,
} from './crypto.js';

export const PIN_CONFIG_KEY = 'splitledger_pin_v1';
export const ENCRYPTED_INDEX_KEY = 'splitledger_index_enc_v1';
export const PRIVACY_MASK_KEY = 'splitledger_lobby_mask_v1';
export const PIN_PBKDF2_ITERATIONS = 150000;

const PLAINTEXT_INDEX_KEY = 'splitledger_index_v1';
const SYNC_META_PREFIX = 'splitledger_sync_v1_';
const IDENTITY_KEY_PREFIX = 'splitledger_me_v1_';

function getStorage(storage) {
  if (storage) return storage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function isValidPin(pin) {
  return /^\d{4,6}$/.test(String(pin || ''));
}

function constantTimeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i += 1) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePinSecrets(pin, saltBytes, iterations) {
  const encoded = new TextEncoder().encode(String(pin));
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encoded,
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBuffer = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    512,
  );
  const bits = new Uint8Array(derivedBuffer);
  const authMaterial = bits.slice(0, 32);
  const encMaterial = bits.slice(32, 64);

  const verifierBuffer = await globalThis.crypto.subtle.digest('SHA-256', authMaterial);
  const verifierB64 = bytesToBase64Url(new Uint8Array(verifierBuffer));
  const aesKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { verifierB64, aesKey };
}

export function loadPinConfig(storage) {
  const s = getStorage(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(PIN_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.salt !== 'string' ||
      typeof parsed.verifier !== 'string' ||
      !Number.isFinite(Number(parsed.iterations))
    ) {
      return null;
    }
    return {
      v: 1,
      salt: parsed.salt,
      verifier: parsed.verifier,
      iterations: Number(parsed.iterations),
      autoLockMinutes: Number.isFinite(Number(parsed.autoLockMinutes))
        ? Number(parsed.autoLockMinutes)
        : 5,
      createdAt: String(parsed.createdAt || ''),
    };
  } catch {
    return null;
  }
}

export function hasPinLockEnabled(storage) {
  return Boolean(loadPinConfig(storage)?.verifier);
}

export async function encryptIndexPayload(aesKey, activities) {
  const trimmed = Array.isArray(activities) ? activities.slice(0, 50) : [];
  const plainBytes = new TextEncoder().encode(JSON.stringify(trimmed));
  return encryptBytes(aesKey, plainBytes);
}

export async function decryptIndexPayload(aesKey, payloadStr) {
  if (!payloadStr) return [];
  const plainBytes = await decryptBytes(aesKey, payloadStr);
  const text = new TextDecoder().decode(plainBytes);
  const parsed = text ? JSON.parse(text) : [];
  return Array.isArray(parsed) ? parsed : [];
}

export async function saveEncryptedIndex(aesKey, activities, storage) {
  const s = getStorage(storage);
  if (!s || !aesKey) return;
  const payload = await encryptIndexPayload(aesKey, activities);
  s.setItem(ENCRYPTED_INDEX_KEY, payload);
  s.removeItem(PLAINTEXT_INDEX_KEY);
}

export async function setupPinLock(pin, currentActivities, options = {}) {
  if (!isValidPin(pin)) {
    throw new Error('INVALID_PIN');
  }
  const s = getStorage(options.storage);
  if (!s) {
    throw new Error('STORAGE_UNAVAILABLE');
  }
  const iterations = Number(options.iterations) || PIN_PBKDF2_ITERATIONS;
  const autoLockMinutes = Number.isFinite(Number(options.autoLockMinutes))
    ? Number(options.autoLockMinutes)
    : 5;
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);

  const { verifierB64, aesKey } = await derivePinSecrets(pin, salt, iterations);
  const config = {
    v: 1,
    salt: bytesToBase64Url(salt),
    verifier: verifierB64,
    iterations,
    autoLockMinutes,
    createdAt: new Date().toISOString(),
  };

  await saveEncryptedIndex(aesKey, currentActivities || [], s);
  s.setItem(PIN_CONFIG_KEY, JSON.stringify(config));
  s.removeItem(PLAINTEXT_INDEX_KEY);
  return { aesKey, config };
}

export async function verifyPinAndUnlock(pin, options = {}) {
  const s = getStorage(options.storage);
  if (!s) return { ok: false };
  const config = loadPinConfig(s);
  if (!config) {
    return { ok: true, aesKey: null, activities: [], config: null };
  }
  if (!isValidPin(pin)) {
    return { ok: false };
  }

  try {
    const salt = base64UrlToBytes(config.salt);
    const { verifierB64, aesKey } = await derivePinSecrets(pin, salt, config.iterations);
    if (!constantTimeEqual(verifierB64, config.verifier)) {
      return { ok: false };
    }

    let activities = [];
    const encrypted = s.getItem(ENCRYPTED_INDEX_KEY);
    if (encrypted) {
      activities = await decryptIndexPayload(aesKey, encrypted);
    } else {
      const legacyRaw = s.getItem(PLAINTEXT_INDEX_KEY);
      if (legacyRaw) {
        try {
          const parsed = JSON.parse(legacyRaw);
          if (Array.isArray(parsed)) {
            activities = parsed;
            await saveEncryptedIndex(aesKey, activities, s);
          }
        } catch {
          activities = [];
        }
      }
    }
    return { ok: true, aesKey, activities, config };
  } catch {
    return { ok: false };
  }
}

export async function disablePinLock(pin, currentActivities, options = {}) {
  const s = getStorage(options.storage);
  if (!s) return { ok: false };
  const res = await verifyPinAndUnlock(pin, { storage: s });
  if (!res.ok) return { ok: false };

  const listToPersist = Array.isArray(currentActivities)
    ? currentActivities.slice(0, 50)
    : (res.activities || []).slice(0, 50);
  s.setItem(PLAINTEXT_INDEX_KEY, JSON.stringify(listToPersist));
  s.removeItem(PIN_CONFIG_KEY);
  s.removeItem(ENCRYPTED_INDEX_KEY);
  return { ok: true };
}

export function resetPinAndWipeLocalDevice(storage) {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.removeItem(PIN_CONFIG_KEY);
    s.removeItem(ENCRYPTED_INDEX_KEY);
    s.removeItem(PLAINTEXT_INDEX_KEY);
    s.removeItem(PRIVACY_MASK_KEY);

    const keysToRemove = [];
    if (typeof s.length === 'number' && typeof s.key === 'function') {
      for (let i = 0; i < s.length; i += 1) {
        const key = s.key(i);
        if (key && (key.startsWith(SYNC_META_PREFIX) || key.startsWith(IDENTITY_KEY_PREFIX))) {
          keysToRemove.push(key);
        }
      }
    }
    for (const key of keysToRemove) {
      s.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function loadPrivacyMaskPref(storage) {
  const s = getStorage(storage);
  if (!s) return false;
  try {
    return s.getItem(PRIVACY_MASK_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePrivacyMaskPref(enabled, storage) {
  const s = getStorage(storage);
  if (!s) return;
  try {
    if (enabled) {
      s.setItem(PRIVACY_MASK_KEY, '1');
    } else {
      s.removeItem(PRIVACY_MASK_KEY);
    }
  } catch {
    // ignore
  }
}
