import { describe, expect, it } from 'vitest';
import {
  createKeyWraps,
  createPasswordVerifier,
  createRecoveryWrap,
  derivePasswordVerifier,
  generateDek,
  openRecoveryWrap,
  openVaultData,
  sealVaultData,
  unwrapDekWithPair,
} from '../vaultCrypto';
import { fromBase64, normalizeAnswer, toBase64 } from '../utils';
import {
  computePasswordEntropy,
  generateStrongPassword,
  validateMasterPassword,
  validateRecoveryQuestions,
  validateSecurityAnswers,
} from '../validation';
import type { VaultData } from '../../types/vault';

const ACCOUNT_ID = 'acc_test_12345';
const MASTER_PW = 'Midnight#Vault!92';
const ANSWERS: [string, string, string] = [
  'St. Xavier High School',
  'Maternal Town!!',
  'Golden   Retriever',
];
const REC_QS: [string, string] = [
  'What was written inside my blue notebook?',
  'Which bridge did I cross on my first trip?',
];
const REC_ANS: [string, string] = ['silver compass key', 'howrah bridge kolkata'];

describe('Lockbook Web Crypto & Validation', () => {
  it('normalizes answers with NFKC, lowercase, punctuation removal, and whitespace collapse', () => {
    expect(normalizeAnswer('  St. Xavier’s   High-School!!  ')).toBe('st xaviers highschool');
    expect(normalizeAnswer('ＦＩＲＳＴ   Ｐｅｔ...')).toBe('first pet');
  });

  it('wraps and unwraps the 32-byte DEK across all three pairs (01, 02, 12) and seals/opens vault', async () => {
    const dek = generateDek();
    expect(dek.length).toBe(32);

    const { wraps, authSecrets } = await createKeyWraps(ACCOUNT_ID, MASTER_PW, ANSWERS, dek, 10_000);
    expect(Object.keys(wraps).sort()).toEqual(['01', '02', '12']);
    expect(authSecrets['01']).not.toBe(authSecrets['02']);

    const u01 = await unwrapDekWithPair(ACCOUNT_ID, wraps['01'], MASTER_PW, 'st xavier high school', 'maternal town', 10_000);
    const u02 = await unwrapDekWithPair(ACCOUNT_ID, wraps['02'], MASTER_PW, ANSWERS[0], ANSWERS[2], 10_000);
    const u12 = await unwrapDekWithPair(ACCOUNT_ID, wraps['12'], MASTER_PW, ANSWERS[1], ANSWERS[2], 10_000);

    expect(u01?.dek).toEqual(dek);
    expect(u02?.dek).toEqual(dek);
    expect(u12?.dek).toEqual(dek);
    expect(u01?.authSecret).toBe(authSecrets['01']);
    expect(u02?.authSecret).toBe(authSecrets['02']);
    expect(u12?.authSecret).toBe(authSecrets['12']);

    const sampleVault: VaultData = {
      categories: ['Insurance'],
      entries: [
        {
          id: 'e1',
          name: 'HDFC Bank',
          category: 'Banking',
          purpose: '',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          fields: [
            { id: 'f1', label: 'Username', value: 'arjun.m', secret: false, kind: 'username' },
            { id: 'f2', label: 'Password', value: 'S3cur3!Pass', secret: true, kind: 'password' },
            { id: 'f3', label: 'UPI PIN', value: '482910', secret: true, kind: 'extra' },
          ],
        },
      ],
    };

    const sealed = await sealVaultData(ACCOUNT_ID, dek, sampleVault);
    const opened = await openVaultData(ACCOUNT_ID, dek, sealed);
    expect(opened).toEqual(sampleVault);
  });

  it('rejects incorrect master password', async () => {
    const dek = generateDek();
    const { wraps } = await createKeyWraps(ACCOUNT_ID, MASTER_PW, ANSWERS, dek, 10_000);
    const result = await unwrapDekWithPair(ACCOUNT_ID, wraps['01'], 'Wrong#Master!99', ANSWERS[0], ANSWERS[1], 10_000);
    expect(result).toBeNull();
  });

  it('rejects incorrect security answers', async () => {
    const dek = generateDek();
    const { wraps } = await createKeyWraps(ACCOUNT_ID, MASTER_PW, ANSWERS, dek, 10_000);
    const result = await unwrapDekWithPair(ACCOUNT_ID, wraps['01'], MASTER_PW, ANSWERS[0], 'wrong answer', 10_000);
    expect(result).toBeNull();
  });

  it('rejects tampered ciphertext and invalid authentication tags', async () => {
    const dek = generateDek();
    const vaultData: VaultData = { entries: [], categories: [] };
    const sealed = await sealVaultData(ACCOUNT_ID, dek, vaultData);

    const ctBytes = fromBase64(sealed.ct);
    ctBytes[0] = (ctBytes[0] ?? 0) ^ 0xff; // tamper payload
    await expect(
      openVaultData(ACCOUNT_ID, dek, { iv: sealed.iv, ct: toBase64(ctBytes) }),
    ).rejects.toThrow();

    const tagTampered = fromBase64(sealed.ct);
    tagTampered[tagTampered.length - 1] = (tagTampered[tagTampered.length - 1] ?? 0) ^ 0xff; // tamper GCM auth tag
    await expect(
      openVaultData(ACCOUNT_ID, dek, { iv: sealed.iv, ct: toBase64(tagTampered) }),
    ).rejects.toThrow();

    await expect(
      openVaultData('wrong_account_id', dek, sealed),
    ).rejects.toThrow();
  });

  it('rejects invalid IV lengths and truncated ciphertext before decryption', async () => {
    const dek = generateDek();
    const sealed = await sealVaultData(ACCOUNT_ID, dek, { entries: [], categories: [] });

    await expect(
      openVaultData(ACCOUNT_ID, dek, { iv: toBase64(new Uint8Array(8)), ct: sealed.ct }),
    ).rejects.toThrow('Invalid vault IV length');

    await expect(
      openVaultData(ACCOUNT_ID, dek, { iv: sealed.iv, ct: toBase64(new Uint8Array(10)) }),
    ).rejects.toThrow('Invalid vault ciphertext length');
  });

  it('encrypts and decrypts recovery key wrap and rejects wrong recovery answers', async () => {
    const dek = generateDek();
    const { rec, recAuthSecret } = await createRecoveryWrap(ACCOUNT_ID, REC_QS, REC_ANS, dek, 10_000);

    const opened = await openRecoveryWrap(ACCOUNT_ID, rec, ['Silver Compass Key!', 'Howrah   Bridge Kolkata']);
    expect(opened?.dek).toEqual(dek);
    expect(opened?.recAuthSecret).toBe(recAuthSecret);

    const failed = await openRecoveryWrap(ACCOUNT_ID, rec, ['wrong one', REC_ANS[1]]);
    expect(failed).toBeNull();
  });

  it('derives consistent password verifier via PBKDF2 + HKDF', async () => {
    const pv = await createPasswordVerifier(MASTER_PW, 10_000);
    const same = await derivePasswordVerifier(MASTER_PW, fromBase64(pv.s), 10_000);
    const diff = await derivePasswordVerifier('DifferentPass!99', fromBase64(pv.s), 10_000);
    expect(same).toBe(pv.h);
    expect(diff).not.toBe(pv.h);
  });

  it('validates master password, security answers, and recovery rules', () => {
    expect(validateMasterPassword('short', 'short', 'arjun')).toContain('Master password needs at least 10 characters.');
    expect(validateMasterPassword('arjunPassword!123', 'arjunPassword!123', 'arjun')).toContain(
      'Master password should not contain your username.',
    );
    expect(validateSecurityAnswers(['abc', 'abc', 'def'])).toEqual(['Use a different answer for each question.']);
    expect(validateRecoveryQuestions(REC_QS, ['silver', 'howrah'], ['silver'])).toContain(
      'Recovery answers must be different from your security answers.',
    );
    const generated = generateStrongPassword();
    expect(generated.length).toBe(18);
    expect(computePasswordEntropy(generated)).toBeGreaterThanOrEqual(75);
  });
});
