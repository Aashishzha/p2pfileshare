const ALGORITHM = 'AES-GCM';
const KEY_LENGTH = 256;
const IV_LENGTH = 12;
const TAG_LENGTH = 128;

export async function generateEncryptionKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: ALGORITHM, length: KEY_LENGTH },
    true,
    ['encrypt', 'decrypt']
  );
}

// Derive the AES-GCM encryption key from a single secret code (the room code).
// Both sender and receiver derive the same key from the same code, so the
// receiver only needs ONE code — no separate encryption key to share.
export async function deriveKeyFromCode(code: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(code.trim().toUpperCase()),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  // Fixed salt is fine here: the code itself is the secret and is single-use.
  const salt = enc.encode('swiftsend-p2p-v1');
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: ALGORITHM, length: KEY_LENGTH },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function exportKeyToBase64(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', key);
  return arrayBufferToBase64(raw);
}

export async function importKeyFromBase64(base64: string): Promise<CryptoKey> {
  let raw: ArrayBuffer;
  try {
    raw = base64ToArrayBuffer(base64);
  } catch {
    throw new Error('Invalid encryption key format. Please copy and paste the full key from the sender.');
  }
  if (raw.byteLength !== KEY_LENGTH / 8) {
    throw new Error(
      `Invalid encryption key length. Expected ${KEY_LENGTH / 8} bytes but got ${raw.byteLength}. Make sure you copied the whole key.`
    );
  }
  return crypto.subtle.importKey(
    'raw',
    raw,
    { name: ALGORITHM, length: KEY_LENGTH },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptChunk(
  key: CryptoKey,
  data: ArrayBuffer
): Promise<{ iv: Uint8Array; ciphertext: ArrayBuffer }> {
  const iv = new Uint8Array(crypto.getRandomValues(new Uint8Array(IV_LENGTH)));
  const ciphertext = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv: iv as BufferSource, tagLength: TAG_LENGTH },
    key,
    data
  );
  return { iv, ciphertext };
}

export async function decryptChunk(
  key: CryptoKey,
  iv: Uint8Array,
  ciphertext: ArrayBuffer
): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt(
    { name: ALGORITHM, iv: iv as BufferSource, tagLength: TAG_LENGTH },
    key,
    ciphertext
  );
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(normalizeBase64(base64));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// Cleans up a base64 string that may have been corrupted by copy/paste:
// removes whitespace/newlines, converts base64url chars, and fixes padding.
export function normalizeBase64(input: string): string {
  let str = input
    .trim()
    .replace(/\s+/g, '') // remove all whitespace/newlines
    .replace(/-/g, '+') // base64url -> base64
    .replace(/_/g, '/');
  // Restore padding to a multiple of 4
  const remainder = str.length % 4;
  if (remainder === 2) str += '==';
  else if (remainder === 3) str += '=';
  return str;
}

export function generateRoomCode(): string {
  // 10 characters from a 32-symbol alphabet ≈ 50 bits of entropy. This single
  // code is used both as the signaling room AND to derive the encryption key,
  // so the receiver only needs this one code (no separate key).
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  let code = '';
  for (let i = 0; i < 10; i++) {
    code += chars.charAt(bytes[i] % chars.length);
  }
  return code;
}
