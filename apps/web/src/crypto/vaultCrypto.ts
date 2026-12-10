import { PAIRS, PBKDF2_ITERATIONS, RECOVERY_PBKDF2_ITERATIONS } from './constants';
import { fromBase64, normalizeAnswer, randomBytes, toBase64, utf8Decode, utf8Encode } from './utils';
import { validateVaultData } from './validation';
import type {
  EncryptedVaultPayload,
  PairKey,
  PasswordVerifier,
  RecoveryPayload,
  VaultData,
  WrapPayload,
} from '../types/vault';

const SALT_BYTES = 16;
const IV_BYTES = 12;
const GCM_MIN_CT_BYTES = 16;
const DEK_BYTES = 32;

const HKDF_INFO_PV = utf8Encode('lockbook-pv-auth-v2');
const HKDF_INFO_WRAP_ENC = utf8Encode('lockbook-wrap-enc-v2');
const HKDF_INFO_WRAP_AUTH = utf8Encode('lockbook-wrap-auth-v2');
const HKDF_INFO_REC_ENC = utf8Encode('lockbook-rec-enc-v2');
const HKDF_INFO_REC_AUTH = utf8Encode('lockbook-rec-auth-v2');

export function buildAad(accountId: string): Uint8Array<ArrayBuffer> {
  if (!accountId || accountId.trim().length === 0) {
    throw new Error('Account ID is required for AAD');
  }
  return utf8Encode(`lockbook|${accountId}`);
}

function assertValidWrapInputs(wrap: WrapPayload): {
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  ct: Uint8Array<ArrayBuffer>;
} {
  const salt = fromBase64(wrap.s);
  const iv = fromBase64(wrap.iv);
  const ct = fromBase64(wrap.ct);
  if (salt.length !== SALT_BYTES) throw new Error('Invalid salt length');
  if (iv.length !== IV_BYTES) throw new Error('Invalid IV length');
  if (ct.length < GCM_MIN_CT_BYTES) throw new Error('Invalid ciphertext length');
  return { salt, iv, ct };
}

function assertValidVaultInputs(vault: EncryptedVaultPayload): {
  iv: Uint8Array<ArrayBuffer>;
  ct: Uint8Array<ArrayBuffer>;
} {
  const iv = fromBase64(vault.iv);
  const ct = fromBase64(vault.ct);
  if (iv.length !== IV_BYTES) throw new Error('Invalid vault IV length');
  if (ct.length < GCM_MIN_CT_BYTES) throw new Error('Invalid vault ciphertext length');
  return { iv, ct };
}

/**
 * Derives a 256-bit PBKDF2-SHA256 secret once and imports it as HKDF key material.
 */
async function pbkdf2ToHkdfKey(
  inputMaterial: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const rawKey = await crypto.subtle.importKey(
    'raw',
    utf8Encode(inputMaterial),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    rawKey,
    256,
  );
  return crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey', 'deriveBits']);
}

async function hkdfAesKey(
  hkdfKey: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function hkdfAuthSecret(
  hkdfKey: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    hkdfKey,
    256,
  );
  return toBase64(new Uint8Array(bits));
}

/**
 * Derives the Step-1 password verifier (PBKDF2 once -> HKDF auth key).
 */
export async function derivePasswordVerifier(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations = PBKDF2_ITERATIONS,
): Promise<string> {
  const hkdfKey = await pbkdf2ToHkdfKey(`pv\u0002${password.normalize('NFKC')}`, salt, iterations);
  return hkdfAuthSecret(hkdfKey, salt, HKDF_INFO_PV);
}

export async function createPasswordVerifier(
  password: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<PasswordVerifier> {
  const salt = randomBytes(SALT_BYTES);
  const h = await derivePasswordVerifier(password, salt, iterations);
  return { s: toBase64(salt), h };
}

/**
 * Derives both the AES-256-GCM wrap key and the Step-2 authentication secret
 * from a single PBKDF2 derivation followed by HKDF domain separation.
 */
export async function derivePairKeys(
  password: string,
  answerA: string,
  answerB: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ wrapKey: CryptoKey; authSecret: string }> {
  const material = `${password.normalize('NFKC')}\u0001${normalizeAnswer(answerA)}\u0001${normalizeAnswer(answerB)}`;
  const hkdfKey = await pbkdf2ToHkdfKey(material, salt, iterations);
  const [wrapKey, authSecret] = await Promise.all([
    hkdfAesKey(hkdfKey, salt, HKDF_INFO_WRAP_ENC),
    hkdfAuthSecret(hkdfKey, salt, HKDF_INFO_WRAP_AUTH),
  ]);
  return { wrapKey, authSecret };
}

export interface CreatedWrapsResult {
  wraps: Record<PairKey, WrapPayload>;
  authSecrets: Record<PairKey, string>;
}

/**
 * Creates 3 independently wrapped copies of the 32-byte DEK (pairs 0+1, 0+2, 1+2).
 */
export async function createKeyWraps(
  accountId: string,
  password: string,
  answers: [string, string, string],
  dek: Uint8Array<ArrayBuffer>,
  iterations = PBKDF2_ITERATIONS,
): Promise<CreatedWrapsResult> {
  if (dek.length !== DEK_BYTES) {
    throw new Error('DEK must be 32 bytes');
  }
  const aad = buildAad(accountId);
  const wraps = {} as Record<PairKey, WrapPayload>;
  const authSecrets = {} as Record<PairKey, string>;

  for (const { key, indices } of PAIRS) {
    const [i, j] = indices;
    const salt = randomBytes(SALT_BYTES);
    const iv = randomBytes(IV_BYTES);
    const { wrapKey, authSecret } = await derivePairKeys(
      password,
      answers[i]!,
      answers[j]!,
      salt,
      iterations,
    );
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      wrapKey,
      dek,
    );
    wraps[key] = {
      s: toBase64(salt),
      iv: toBase64(iv),
      ct: toBase64(new Uint8Array(ct)),
    };
    authSecrets[key] = authSecret;
  }

  return { wraps, authSecrets };
}

/**
 * Unwraps the DEK for a given pair (indices ordered low < high) and returns the DEK + Step-2 auth secret.
 */
export async function unwrapDekWithPair(
  accountId: string,
  wrap: WrapPayload,
  password: string,
  answerLow: string,
  answerHigh: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ dek: Uint8Array<ArrayBuffer>; authSecret: string } | null> {
  try {
    const { salt, iv, ct } = assertValidWrapInputs(wrap);
    const aad = buildAad(accountId);
    const { wrapKey, authSecret } = await derivePairKeys(
      password,
      answerLow,
      answerHigh,
      salt,
      iterations,
    );
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      wrapKey,
      ct,
    );
    const dek = new Uint8Array(pt);
    if (dek.length !== DEK_BYTES) return null;
    return { dek, authSecret };
  } catch {
    return null;
  }
}

/**
 * Legacy v1 unwrap (prototype compatibility for LOCKBOOK1: backups).
 */
export async function unwrapLegacyV1(
  aadId: string,
  wrap: WrapPayload,
  password: string,
  answerLow: string,
  answerHigh: string,
  iterations: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const { salt, iv, ct } = assertValidWrapInputs(wrap);
    const material = `${password.normalize('NFKC')}\u0001${normalizeAnswer(answerLow)}\u0001${normalizeAnswer(answerHigh)}`;
    const base = await crypto.subtle.importKey('raw', utf8Encode(material), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: buildAad(aadId) },
      key,
      ct,
    );
    const dek = new Uint8Array(pt);
    return dek.length === DEK_BYTES ? dek : null;
  } catch {
    return null;
  }
}

export async function deriveRecoveryKeys(
  answer0: string,
  answer1: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations = RECOVERY_PBKDF2_ITERATIONS,
): Promise<{ recKey: CryptoKey; recAuthSecret: string }> {
  const material = `recovery\u0001${normalizeAnswer(answer0)}\u0001${normalizeAnswer(answer1)}`;
  const hkdfKey = await pbkdf2ToHkdfKey(material, salt, iterations);
  const [recKey, recAuthSecret] = await Promise.all([
    hkdfAesKey(hkdfKey, salt, HKDF_INFO_REC_ENC),
    hkdfAuthSecret(hkdfKey, salt, HKDF_INFO_REC_AUTH),
  ]);
  return { recKey, recAuthSecret };
}

export async function createRecoveryWrap(
  accountId: string,
  questions: [string, string],
  answers: [string, string],
  dek: Uint8Array<ArrayBuffer>,
  iterations = RECOVERY_PBKDF2_ITERATIONS,
): Promise<{ rec: RecoveryPayload; recAuthSecret: string }> {
  if (dek.length !== DEK_BYTES) {
    throw new Error('DEK must be 32 bytes');
  }
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const aad = buildAad(accountId);
  const { recKey, recAuthSecret } = await deriveRecoveryKeys(
    answers[0],
    answers[1],
    salt,
    iterations,
  );
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    recKey,
    dek,
  );
  return {
    rec: {
      q: questions,
      s: toBase64(salt),
      iv: toBase64(iv),
      ct: toBase64(new Uint8Array(ct)),
      iter: iterations,
    },
    recAuthSecret,
  };
}

export async function openRecoveryWrap(
  accountId: string,
  rec: RecoveryPayload,
  answers: [string, string],
): Promise<{ dek: Uint8Array<ArrayBuffer>; recAuthSecret: string } | null> {
  try {
    const { salt, iv, ct } = assertValidWrapInputs(rec);
    const aad = buildAad(accountId);
    const { recKey, recAuthSecret } = await deriveRecoveryKeys(
      answers[0],
      answers[1],
      salt,
      rec.iter,
    );
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      recKey,
      ct,
    );
    const dek = new Uint8Array(pt);
    if (dek.length !== DEK_BYTES) return null;
    return { dek, recAuthSecret };
  } catch {
    return null;
  }
}

export async function sealVaultData(
  accountId: string,
  dek: Uint8Array<ArrayBuffer>,
  data: VaultData,
): Promise<EncryptedVaultPayload> {
  if (dek.length !== DEK_BYTES) {
    throw new Error('DEK must be 32 bytes');
  }
  const key = await crypto.subtle.importKey('raw', dek, 'AES-GCM', false, ['encrypt']);
  const iv = randomBytes(IV_BYTES);
  const aad = buildAad(accountId);
  const plaintext = utf8Encode(JSON.stringify(data));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    plaintext,
  );
  return {
    iv: toBase64(iv),
    ct: toBase64(new Uint8Array(ct)),
  };
}

export async function openVaultData(
  accountId: string,
  dek: Uint8Array<ArrayBuffer>,
  vault: EncryptedVaultPayload,
): Promise<VaultData> {
  if (dek.length !== DEK_BYTES) {
    throw new Error('DEK must be 32 bytes');
  }
  const { iv, ct } = assertValidVaultInputs(vault);
  const key = await crypto.subtle.importKey('raw', dek, 'AES-GCM', false, ['decrypt']);
  const aad = buildAad(accountId);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    ct,
  );
  const parsed: unknown = JSON.parse(utf8Decode(pt));
  return validateVaultData(parsed);
}

export function generateDek(): Uint8Array<ArrayBuffer> {
  return randomBytes(DEK_BYTES);
}
