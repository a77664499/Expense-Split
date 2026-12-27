import { getPublicKey } from 'nostr-tools/pure';

const CHUNK_SIZE = 0x8000;

export function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(str) {
  const normalized = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function generateRoomCredentials() {
  const roomBytes = new Uint8Array(8);
  const keyBytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(roomBytes);
  globalThis.crypto.getRandomValues(keyBytes);
  return {
    roomId: bytesToHex(roomBytes),
    secretKey: bytesToBase64Url(keyBytes),
  };
}

async function sha256Bytes(text) {
  const encoded = new TextEncoder().encode(text);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return new Uint8Array(hashBuffer);
}

export async function deriveRoomCrypto(roomId, secretKey) {
  const aesMaterial = await sha256Bytes(`aes:${roomId}:${secretKey}`);
  const nostrSecretKey = await sha256Bytes(`nostr:${roomId}:${secretKey}`);
  const tagHash = await sha256Bytes(`tag:${roomId}:${secretKey}`);

  const aesKey = await globalThis.crypto.subtle.importKey(
    'raw',
    aesMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  return {
    aesKey,
    nostrSecretKey,
    nostrPubKey: getPublicKey(nostrSecretKey),
    roomTag: bytesToHex(tagHash).slice(0, 32),
  };
}

export async function encryptBytes(aesKey, plainBytes) {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plainBytes,
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  const combined = new Uint8Array(iv.length + cipherBytes.length);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.length);
  return `v1:${bytesToBase64Url(combined)}`;
}

export async function decryptBytes(aesKey, payloadStr) {
  if (typeof payloadStr !== 'string' || !payloadStr.startsWith('v1:')) {
    throw new Error('Unsupported encrypted payload version.');
  }
  const combined = base64UrlToBytes(payloadStr.slice(3));
  if (combined.length <= 12) {
    throw new Error('Encrypted payload is too short.');
  }
  const iv = combined.subarray(0, 12);
  const cipherBytes = combined.subarray(12);
  const plainBuffer = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    cipherBytes,
  );
  return new Uint8Array(plainBuffer);
}

export function parseRoomHash(hashString) {
  const raw = String(hashString || '').replace(/^#/, '');
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const roomId = params.get('r');
  const secretKey = params.get('k');
  if (!roomId || !secretKey) return null;
  return {
    roomId,
    secretKey,
    snapshotParam: params.get('s') || '',
  };
}

export function parseRoomLink(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;

  if (!/\s/.test(raw)) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    const hashIdx = cleaned.indexOf('#');
    if (hashIdx !== -1) {
      const parsed = parseRoomHash(cleaned.slice(hashIdx));
      if (parsed) return parsed;
    }
    const direct = parseRoomHash(cleaned);
    if (direct) return direct;
  }

  const hashMatches = raw.match(/#[^\s"'<>）)】，。；！？]+/g) || [];
  for (const match of hashMatches) {
    const parsed = parseRoomHash(match.replace(/[.,;:!?]+$/, ''));
    if (parsed) return parsed;
  }

  const paramMatches = raw.match(/(?:^|[\s?#])((?:r|k)=[^\s"'<>）)】，。；！？]+)/g) || [];
  for (const match of paramMatches) {
    const token = match.replace(/^[\s?#]+/, '').replace(/[.,;:!?]+$/, '');
    const parsed = parseRoomHash(token);
    if (parsed) return parsed;
  }

  return null;
}

export function buildRoomHash(roomId, secretKey, snapshotParam = '') {
  const params = new URLSearchParams();
  params.set('r', roomId);
  params.set('k', secretKey);
  if (snapshotParam) {
    params.set('s', snapshotParam);
  }
  return `#${params.toString()}`;
}

export const ENCRYPTED_BACKUP_SCHEMA = 'splitledger-encrypted-backup-v1';
export const BACKUP_PBKDF2_ITERATIONS = 250000;

async function deriveBackupAesKey(password, saltBytes, iterations, usages) {
  const encoded = new TextEncoder().encode(password);
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encoded,
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export async function encryptJsonBackup(plainJsonStr, password, options = {}) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Backup passphrase must be at least 8 characters.');
  }
  const iterations = Number(options.iterations) || BACKUP_PBKDF2_ITERATIONS;
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const aesKey = await deriveBackupAesKey(password, salt, iterations, ['encrypt']);
  const plainBytes = new TextEncoder().encode(String(plainJsonStr ?? ''));
  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plainBytes,
  );
  const cipherBytes = new Uint8Array(cipherBuffer);

  return JSON.stringify(
    {
      schema: ENCRYPTED_BACKUP_SCHEMA,
      kdf: 'PBKDF2-SHA256',
      iterations,
      cipher: 'AES-256-GCM',
      salt: bytesToBase64Url(salt),
      iv: bytesToBase64Url(iv),
      ciphertext: bytesToBase64Url(cipherBytes),
      exportedAt: new Date().toISOString(),
    },
    null,
    2,
  );
}

export function isEncryptedBackupJson(jsonStr) {
  try {
    const parsed = JSON.parse(jsonStr);
    return Boolean(
      parsed &&
        typeof parsed === 'object' &&
        parsed.schema === ENCRYPTED_BACKUP_SCHEMA &&
        typeof parsed.ciphertext === 'string',
    );
  } catch {
    return false;
  }
}

export async function decryptJsonBackup(encryptedJsonStr, password) {
  if (typeof password !== 'string' || !password) {
    throw new Error('DECRYPT_FAILED');
  }
  let parsed;
  try {
    parsed = JSON.parse(encryptedJsonStr);
  } catch {
    throw new Error('DECRYPT_FAILED');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    parsed.schema !== ENCRYPTED_BACKUP_SCHEMA ||
    parsed.kdf !== 'PBKDF2-SHA256' ||
    parsed.cipher !== 'AES-256-GCM' ||
    !Number.isFinite(Number(parsed.iterations)) ||
    Number(parsed.iterations) < 10000 ||
    Number(parsed.iterations) > 2000000 ||
    typeof parsed.salt !== 'string' ||
    !parsed.salt ||
    typeof parsed.iv !== 'string' ||
    !parsed.iv ||
    typeof parsed.ciphertext !== 'string' ||
    !parsed.ciphertext
  ) {
    throw new Error('DECRYPT_FAILED');
  }

  try {
    const salt = base64UrlToBytes(parsed.salt);
    const iv = base64UrlToBytes(parsed.iv);
    const cipherBytes = base64UrlToBytes(parsed.ciphertext);
    const aesKey = await deriveBackupAesKey(
      password,
      salt,
      Number(parsed.iterations),
      ['decrypt'],
    );
    const plainBuffer = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      cipherBytes,
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    throw new Error('DECRYPT_FAILED');
  }
}

