import { QUESTION_MAP, USERNAME_REGEX } from './constants';
import { normalizeAnswer, randomInt, shuffleArray } from './utils';
import type { BackupAccountRecord, VaultData } from '../types/vault';

export function isValidUsername(username: string): boolean {
  return USERNAME_REGEX.test(username);
}

export function computePasswordEntropy(password: string): number {
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 32;
  if (!pool) return 0;

  let entropy = password.length * Math.log2(pool);
  if (/(.)\1{2,}/.test(password)) entropy -= 8;
  if (/(0123|1234|2345|abcd|qwer|pass|word|admin|1111|0000)/i.test(password)) entropy -= 15;
  return Math.max(0, entropy);
}

export interface PasswordStrength {
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
  score: number;
  tone: 'bad' | 'warn' | 'ok';
}

export function getPasswordStrength(password: string): PasswordStrength {
  const e = computePasswordEntropy(password);
  if (e < 40) return { label: 'Weak', score: 0.25, tone: 'bad' };
  if (e < 55) return { label: 'Fair', score: 0.5, tone: 'warn' };
  if (e < 75) return { label: 'Good', score: 0.78, tone: 'ok' };
  return { label: 'Strong', score: 1, tone: 'ok' };
}

export function generateStrongPassword(length = 18): string {
  const sets = [
    'abcdefghijkmnopqrstuvwxyz',
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    '23456789',
    '!@#$%^&*-_=+?',
  ];
  const all = sets.join('');
  const chars = sets.map((set) => set[randomInt(set.length)] ?? 'a');
  while (chars.length < length) {
    chars.push(all[randomInt(all.length)] ?? 'a');
  }
  return shuffleArray(chars).join('');
}

export function validateMasterPassword(
  password: string,
  confirmPassword: string,
  username: string,
  label = 'Master password',
): string[] {
  const errs: string[] = [];
  if (password.length < 10) {
    errs.push(`${label} needs at least 10 characters.`);
  } else if (computePasswordEntropy(password) < 55) {
    errs.push(`${label} is too easy to guess. Add length, or mix capitals, numbers and symbols.`);
  }
  if (username && password.toLowerCase().includes(username.toLowerCase())) {
    errs.push(`${label} should not contain your username.`);
  }
  if (password !== confirmPassword) {
    errs.push('The two passwords do not match.');
  }
  return errs;
}

export function validateSecurityAnswers(answers: string[]): string[] {
  if (answers.length !== 3 || answers.some((a) => a.length < 3)) {
    return ['Each answer needs at least 3 letters or numbers.'];
  }
  if (new Set(answers).size < 3) {
    return ['Use a different answer for each question.'];
  }
  return [];
}

export function validateRecoveryQuestions(
  questions: [string, string],
  answers: [string, string],
  securityAnswers: string[],
): string[] {
  const errs: string[] = [];
  if (questions.some((q) => q.length < 8)) {
    errs.push('Write both recovery questions in full, at least 8 characters each.');
  } else if (normalizeAnswer(questions[0]) === normalizeAnswer(questions[1])) {
    errs.push('Write two different recovery questions.');
  }

  if (answers.some((a) => a.length < 6)) {
    errs.push('Each recovery answer needs at least 6 letters or numbers, so it is hard to guess.');
  } else if (answers[0] === answers[1]) {
    errs.push('Use a different answer for each recovery question.');
  }

  if (answers.some((a) => securityAnswers.includes(a))) {
    errs.push('Recovery answers must be different from your security answers.');
  }

  if (questions.some((q, idx) => answers[idx]!.length >= 6 && normalizeAnswer(q).includes(answers[idx]!))) {
    errs.push('A recovery question should not contain its own answer.');
  }
  return errs;
}

export function parseAndValidateBackup(raw: string): BackupAccountRecord {
  const trimmed = raw.trim();
  let prefixLen = 0;
  if (trimmed.startsWith('LOCKBOOK2:')) prefixLen = 10;
  else if (trimmed.startsWith('LOCKBOOK1:')) prefixLen = 10;
  else throw new Error('Invalid backup prefix');

  const parsed = JSON.parse(atob(trimmed.slice(prefixLen))) as BackupAccountRecord;
  const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
  const wrapOk = (w: unknown): boolean =>
    Boolean(w && typeof w === 'object' && isStr((w as { s?: unknown }).s) && isStr((w as { iv?: unknown }).iv) && isStr((w as { ct?: unknown }).ct));

  const valid =
    parsed &&
    (parsed.v === 1 || parsed.v === 2) &&
    isValidUsername(parsed.username) &&
    Number.isInteger(parsed.iter) &&
    parsed.iter >= 100_000 &&
    parsed.iter <= 1_000_000 &&
    Array.isArray(parsed.q) &&
    parsed.q.length === 3 &&
    parsed.q.every((q) => typeof q === 'string' && Boolean(QUESTION_MAP[q])) &&
    (['01', '02', '12'] as const).every((k) => parsed.wraps && wrapOk(parsed.wraps[k])) &&
    parsed.vault &&
    isStr(parsed.vault.iv) &&
    isStr(parsed.vault.ct) &&
    (parsed.id === undefined || (isStr(parsed.id) && parsed.id.length < 64));

  if (!valid) throw new Error('Invalid backup structure');

  if (parsed.pv && !(isStr(parsed.pv.s) && isStr(parsed.pv.h))) {
    throw new Error('Invalid backup verifier');
  }

  if (parsed.rec) {
    const r = parsed.rec;
    const recOk =
      Array.isArray(r.q) &&
      r.q.length === 2 &&
      r.q.every((q) => typeof q === 'string' && q.length > 0) &&
      wrapOk(r) &&
      Number.isInteger(r.iter) &&
      r.iter >= 100_000 &&
      r.iter <= 2_000_000;
    if (!recOk) throw new Error('Invalid backup recovery block');
  }

  return parsed;
}

export function validateVaultData(raw: unknown): VaultData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Decrypted vault payload is not an object');
  }
  const obj = raw as Partial<VaultData>;
  if (!Array.isArray(obj.entries)) {
    throw new Error('Decrypted vault payload missing entries array');
  }
  const categories = Array.isArray(obj.categories)
    ? obj.categories.filter((c): c is string => typeof c === 'string')
    : [];
  return {
    entries: obj.entries,
    categories,
  };
}
