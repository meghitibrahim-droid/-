const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

export const PASSCODE_HASH_PATTERN = /^[a-f0-9]{32}:[a-f0-9]{64}$/;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(passcode: string, salt: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('ميزة التشفير الآمن تتطلب اتصالاً آمناً (HTTPS).');
  }
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    HASH_BITS,
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export function validatePasscodeStrength(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length < 4) {
    throw new Error('يجب أن تتكون كلمة السر من 4 أحرف أو أرقام على الأقل.');
  }
  if (cleaned.length > 64) {
    throw new Error('كلمة السر طويلة جداً (الحد الأقصى 64 حرفاً).');
  }
  return cleaned;
}

export async function hashPasscode(passcode: string): Promise<string> {
  const cleaned = validatePasscodeStrength(passcode);
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const hashHex = await derivePbkdf2Hex(cleaned, salt);
  return `${bytesToHex(salt)}:${hashHex}`;
}

export async function verifyPasscode(
  passcode: string,
  storedHash: string | undefined,
): Promise<boolean> {
  if (!storedHash || !PASSCODE_HASH_PATTERN.test(storedHash)) {
    return false;
  }
  const [saltHex, expectedHashHex] = storedHash.split(':');
  if (!saltHex || !expectedHashHex) return false;
  const salt = hexToBytes(saltHex);
  const actualHashHex = await derivePbkdf2Hex(passcode.trim(), salt);
  return constantTimeEqualHex(actualHashHex, expectedHashHex);
}
