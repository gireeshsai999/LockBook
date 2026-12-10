import { PBKDF2_ITERATIONS, RECOVERY_PBKDF2_ITERATIONS } from '../crypto/constants';
import { fromBase64, normalizeAnswer, shuffleArray } from '../crypto/utils';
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
  unwrapLegacyV1,
} from '../crypto/vaultCrypto';
import { parseAndValidateBackup } from '../crypto/validation';
import type {
  BackupAccountRecord,
  EncryptedVaultPayload,
  PairIndices,
  PairKey,
  RecoveryPayload,
  SessionState,
  WrapPayload,
} from '../types/vault';
import {
  cacheEncryptedAccount,
  getCachedAccount,
  recordOfflineFailure,
  removeCachedAccount,
  resetOfflineFailures,
} from './offlineCache';
import { callRpc } from './supabaseClient';

export function formatLockDuration(seconds: number): string {
  if (seconds > 90) return `${Math.ceil(seconds / 60)} minutes`;
  return `${Math.max(1, seconds)} seconds`;
}

export interface PreloginResult {
  exists: boolean;
  account_id?: string;
  username?: string;
  pv_salt?: string;
  iter?: number;
}

export interface Step1Challenge {
  challenge_id: string;
  account_id: string;
  username: string;
  pair: [0 | 1 | 2, 0 | 1 | 2];
  question_ids: [string, string];
  wrap: WrapPayload;
  iter: number;
}

export interface LoginStep1Result {
  ok: boolean;
  reason?: 'NOT_FOUND' | 'LOCKED' | 'BAD_PASSWORD';
  attempts_left?: number;
  retry_after_seconds?: number;
  challenge?: Step1Challenge;
}

export interface LoginStep2Result {
  ok: boolean;
  reason?: 'CHALLENGE_INVALID' | 'LOCKED' | 'BAD_ANSWERS';
  attempts_left?: number;
  retry_after_seconds?: number;
  next_challenge?: Omit<Step1Challenge, 'account_id' | 'username' | 'iter'>;
  session?: SessionState;
}

export async function signupAccount(params: {
  username: string;
  password: string;
  questionIds: [string, string, string];
  answers: [string, string, string];
  recoveryQuestions: [string, string];
  recoveryAnswers: [string, string];
}): Promise<{ ok: boolean; error?: string }> {
  const accountId = crypto.randomUUID();
  const dek = generateDek();
  const pv = await createPasswordVerifier(params.password, PBKDF2_ITERATIONS);
  const { wraps, authSecrets } = await createKeyWraps(
    accountId,
    params.password,
    params.answers,
    dek,
    PBKDF2_ITERATIONS,
  );
  const { rec, recAuthSecret } = await createRecoveryWrap(
    accountId,
    params.recoveryQuestions,
    params.recoveryAnswers,
    dek,
    RECOVERY_PBKDF2_ITERATIONS,
  );
  const encryptedVault = await sealVaultData(accountId, dek, { entries: [], categories: [] });

  const res = await callRpc<{ ok: boolean; error?: string }>('signup', {
    p_id: accountId,
    p_username: params.username.trim(),
    p_iter: PBKDF2_ITERATIONS,
    p_q_ids: params.questionIds,
    p_wraps: wraps,
    p_pv_salt: pv.s,
    p_pv_hash: pv.h,
    p_step2_auth_hashes: authSecrets,
    p_rec_data: rec,
    p_rec_auth_hash: recAuthSecret,
    p_encrypted_vault: encryptedVault,
  });

  if (res.ok) {
    await cacheEncryptedAccount({
      v: 2,
      id: accountId,
      username: params.username.trim(),
      iter: PBKDF2_ITERATIONS,
      q: params.questionIds,
      wraps,
      pv,
      rec,
      vault: encryptedVault,
      version: 1,
    });
  }
  return res;
}

export async function preloginCheck(username: string): Promise<PreloginResult> {
  return callRpc<PreloginResult>('prelogin', { p_username: username.trim() });
}

export async function loginStep1(
  username: string,
  password: string,
  prelogin: PreloginResult,
): Promise<LoginStep1Result> {
  if (!prelogin.exists || !prelogin.pv_salt || !prelogin.iter) {
    return { ok: false, reason: 'NOT_FOUND' };
  }
  const pvHash = await derivePasswordVerifier(password, fromBase64(prelogin.pv_salt), prelogin.iter);
  const raw = await callRpc<{
    ok: boolean;
    reason?: 'NOT_FOUND' | 'LOCKED' | 'BAD_PASSWORD';
    attempts_left?: number;
    retry_after_seconds?: number;
    challenge_id?: string;
    account_id?: string;
    username?: string;
    pair?: [0 | 1 | 2, 0 | 1 | 2];
    question_ids?: [string, string];
    wrap?: WrapPayload;
    iter?: number;
  }>('login_step1', {
    p_username: username.trim(),
    p_pv_hash: pvHash,
  });

  if (!raw.ok) {
    return {
      ok: false,
      reason: raw.reason,
      attempts_left: raw.attempts_left,
      retry_after_seconds: raw.retry_after_seconds,
    };
  }

  return {
    ok: true,
    challenge: {
      challenge_id: raw.challenge_id!,
      account_id: raw.account_id!,
      username: raw.username!,
      pair: raw.pair!,
      question_ids: raw.question_ids!,
      wrap: raw.wrap!,
      iter: raw.iter!,
    },
  };
}

export async function loginStep2(
  challenge: Step1Challenge,
  password: string,
  answerA: string,
  answerB: string,
): Promise<LoginStep2Result> {
  const [i, j] = challenge.pair;
  const [ansLow, ansHigh] = i < j ? [answerA, answerB] : [answerB, answerA];

  const unwrapped = await unwrapDekWithPair(
    challenge.account_id,
    challenge.wrap,
    password,
    ansLow,
    ansHigh,
    challenge.iter,
  );

  // If local unwrap fails, send a deterministic dummy proof so server counts the failed attempt and rotates pair
  const proofToSend = unwrapped?.authSecret ?? 'invalid_proof_' + crypto.randomUUID();

  const raw = await callRpc<{
    ok: boolean;
    reason?: 'CHALLENGE_INVALID' | 'LOCKED' | 'BAD_ANSWERS';
    attempts_left?: number;
    retry_after_seconds?: number;
    next_challenge?: Omit<Step1Challenge, 'account_id' | 'username' | 'iter'>;
    session_token?: string;
    expires_at?: string;
    account?: {
      id: string;
      username: string;
      iter: number;
      q_ids: [string, string, string];
      wraps: Record<PairKey, WrapPayload>;
      has_rec: boolean;
      rec_questions: [string, string] | null;
      rec_data: RecoveryPayload | null;
      encrypted_vault: EncryptedVaultPayload;
      vault_version: number;
    };
  }>('login_step2', {
    p_challenge_id: challenge.challenge_id,
    p_step2_auth_secret: proofToSend,
  });

  if (!raw.ok || !unwrapped || !raw.account || !raw.session_token) {
    return {
      ok: false,
      reason: raw.reason ?? 'BAD_ANSWERS',
      attempts_left: raw.attempts_left,
      retry_after_seconds: raw.retry_after_seconds,
      next_challenge: raw.next_challenge,
    };
  }

  const vaultData = await openVaultData(raw.account.id, unwrapped.dek, raw.account.encrypted_vault);

  await cacheEncryptedAccount({
    v: 2,
    id: raw.account.id,
    username: raw.account.username,
    iter: raw.account.iter,
    q: raw.account.q_ids,
    wraps: raw.account.wraps,
    rec: raw.account.rec_data,
    vault: raw.account.encrypted_vault,
    version: raw.account.vault_version,
  });

  return {
    ok: true,
    session: {
      accountId: raw.account.id,
      username: raw.account.username,
      iter: raw.account.iter,
      q: raw.account.q_ids,
      wraps: raw.account.wraps,
      recQuestions: raw.account.rec_questions,
      hasRec: raw.account.has_rec,
      dek: unwrapped.dek,
      data: vaultData,
      sealedVault: raw.account.encrypted_vault,
      vaultVersion: raw.account.vault_version,
      sessionToken: raw.session_token,
      expiresAt: raw.expires_at!,
      offline: false,
    },
  };
}

export async function offlineUnlockStep1(
  username: string,
  password: string,
): Promise<LoginStep1Result> {
  const cached = await getCachedAccount(username);
  if (!cached) return { ok: false, reason: 'NOT_FOUND' };
  if (cached.offlineLockUntil > Date.now()) {
    return {
      ok: false,
      reason: 'LOCKED',
      retry_after_seconds: Math.ceil((cached.offlineLockUntil - Date.now()) / 1000),
    };
  }

  if (cached.record.pv) {
    const pvHash = await derivePasswordVerifier(
      password,
      fromBase64(cached.record.pv.s),
      cached.record.iter,
    );
    if (pvHash !== cached.record.pv.h) {
      const { fails, lockUntil } = await recordOfflineFailure(username);
      if (lockUntil > Date.now()) {
        return {
          ok: false,
          reason: 'LOCKED',
          retry_after_seconds: Math.ceil((lockUntil - Date.now()) / 1000),
        };
      }
      return { ok: false, reason: 'BAD_PASSWORD', attempts_left: Math.max(0, 5 - fails) };
    }
  }

  const pair = shuffleArray([0, 1, 2] as const).slice(0, 2) as PairIndices;
  const key = `${pair[0] < pair[1] ? pair[0] : pair[1]}${pair[0] < pair[1] ? pair[1] : pair[0]}` as PairKey;

  return {
    ok: true,
    challenge: {
      challenge_id: 'offline-' + crypto.randomUUID(),
      account_id: cached.record.id,
      username: cached.record.username,
      pair,
      question_ids: [cached.record.q[pair[0]]!, cached.record.q[pair[1]]!],
      wrap: cached.record.wraps[key],
      iter: cached.record.iter,
    },
  };
}

export async function offlineUnlockStep2(
  challenge: Step1Challenge,
  password: string,
  answerA: string,
  answerB: string,
): Promise<LoginStep2Result> {
  const cached = await getCachedAccount(challenge.username);
  if (!cached) return { ok: false, reason: 'CHALLENGE_INVALID' };

  const [i, j] = challenge.pair;
  const [ansLow, ansHigh] = i < j ? [answerA, answerB] : [answerB, answerA];
  const unwrapped = await unwrapDekWithPair(
    cached.record.id,
    challenge.wrap,
    password,
    ansLow,
    ansHigh,
    cached.record.iter,
  );

  if (!unwrapped) {
    const { fails, lockUntil } = await recordOfflineFailure(challenge.username);
    if (lockUntil > Date.now()) {
      return {
        ok: false,
        reason: 'LOCKED',
        retry_after_seconds: Math.ceil((lockUntil - Date.now()) / 1000),
      };
    }
    const nextPair = shuffleArray([0, 1, 2] as const).slice(0, 2) as PairIndices;
    const nextKey = `${nextPair[0] < nextPair[1] ? nextPair[0] : nextPair[1]}${nextPair[0] < nextPair[1] ? nextPair[1] : nextPair[0]}` as PairKey;
    return {
      ok: false,
      reason: 'BAD_ANSWERS',
      attempts_left: Math.max(0, 5 - fails),
      next_challenge: {
        challenge_id: 'offline-' + crypto.randomUUID(),
        pair: nextPair,
        question_ids: [cached.record.q[nextPair[0]]!, cached.record.q[nextPair[1]]!],
        wrap: cached.record.wraps[nextKey],
      },
    };
  }

  await resetOfflineFailures(challenge.username);
  const vaultData = await openVaultData(cached.record.id, unwrapped.dek, cached.record.vault);
  return {
    ok: true,
    session: {
      accountId: cached.record.id,
      username: cached.record.username,
      iter: cached.record.iter,
      q: cached.record.q,
      wraps: cached.record.wraps,
      recQuestions: cached.record.rec?.q ?? null,
      hasRec: Boolean(cached.record.rec),
      dek: unwrapped.dek,
      data: vaultData,
      sealedVault: cached.record.vault,
      vaultVersion: cached.record.version ?? 1,
      sessionToken: 'offline-readonly',
      expiresAt: new Date(Date.now() + 3 * 60 * 1000).toISOString(),
      offline: true,
    },
  };
}

export async function logoutSession(sessionToken: string): Promise<void> {
  if (!sessionToken || sessionToken === 'offline-readonly') return;
  try {
    await callRpc('logout', { p_session_token: sessionToken });
  } catch {
    // best-effort revoke
  }
}

export interface ReauthChallenge {
  challenge_id: string;
  pair: [0 | 1 | 2, 0 | 1 | 2];
  question_ids: [string, string];
  wrap: WrapPayload;
}

export async function requestReauthChallenge(sessionToken: string): Promise<ReauthChallenge> {
  return callRpc<ReauthChallenge>('reauth_challenge', { p_session_token: sessionToken });
}

export async function verifyReauthLocally(
  session: SessionState,
  challenge: ReauthChallenge,
  password: string,
  answerA: string,
  answerB: string,
): Promise<{ ok: boolean; authSecret: string }> {
  const [i, j] = challenge.pair;
  const [ansLow, ansHigh] = i < j ? [answerA, answerB] : [answerB, answerA];
  const unwrapped = await unwrapDekWithPair(
    session.accountId,
    challenge.wrap,
    password,
    ansLow,
    ansHigh,
    session.iter,
  );
  if (!unwrapped) {
    return { ok: false, authSecret: 'invalid_' + crypto.randomUUID() };
  }
  return { ok: true, authSecret: unwrapped.authSecret };
}

export async function deleteAccountRpc(
  sessionToken: string,
  challengeId: string,
  authSecret: string,
  username: string,
): Promise<{ ok: boolean; reason?: string; retry_after_seconds?: number; next_challenge?: ReauthChallenge }> {
  const res = await callRpc<{
    ok: boolean;
    reason?: string;
    retry_after_seconds?: number;
    next_challenge?: ReauthChallenge;
  }>('delete_account', {
    p_session_token: sessionToken,
    p_challenge_id: challengeId,
    p_step2_auth_secret: authSecret,
  });
  if (res.ok) {
    await removeCachedAccount(username);
  }
  return res;
}

export async function recoverListMasked(): Promise<Array<{ account_id: string; masked_username: string }>> {
  return callRpc('recover_list_masked');
}

export interface RecoverLookupResult {
  found: boolean;
  has_rec?: boolean;
  account_id?: string;
  masked_username?: string;
  rec_data?: RecoveryPayload;
  encrypted_vault?: EncryptedVaultPayload;
  attempts_left?: number;
  retry_after_minutes?: number;
}

export async function recoverLookup(params: {
  username?: string;
  accountId?: string;
}): Promise<RecoverLookupResult> {
  return callRpc<RecoverLookupResult>('recover_lookup', {
    p_username: params.username?.trim() || null,
    p_account_id: params.accountId || null,
  });
}

export async function recoverVerifyLocally(
  accountId: string,
  recData: RecoveryPayload,
  encryptedVault: EncryptedVaultPayload,
  answers: [string, string],
) {
  const opened = await openRecoveryWrap(accountId, recData, answers);
  if (!opened) return null;
  const vaultData = await openVaultData(accountId, opened.dek, encryptedVault);
  return { ...opened, vaultData };
}

export async function recoverResetAccount(params: {
  accountId: string;
  recAuthSecret: string;
  newPassword: string;
  newQuestionIds: [string, string, string];
  newAnswers: [string, string, string];
  recQuestions: [string, string];
  recAnswers: [string, string];
  vaultData: SessionState['data'];
}): Promise<{ ok: boolean; username?: string; reason?: string; attempts_left?: number; retry_after_minutes?: number }> {
  const newDek = generateDek();
  const pv = await createPasswordVerifier(params.newPassword, PBKDF2_ITERATIONS);
  const { wraps, authSecrets } = await createKeyWraps(
    params.accountId,
    params.newPassword,
    params.newAnswers,
    newDek,
    PBKDF2_ITERATIONS,
  );
  const { rec, recAuthSecret: newRecAuth } = await createRecoveryWrap(
    params.accountId,
    params.recQuestions,
    params.recAnswers,
    newDek,
    RECOVERY_PBKDF2_ITERATIONS,
  );
  const sealedVault = await sealVaultData(params.accountId, newDek, params.vaultData);

  return callRpc('recover_verify_and_reset', {
    p_account_id: params.accountId,
    p_rec_auth_secret: params.recAuthSecret,
    p_new_pv_salt: pv.s,
    p_new_pv_hash: pv.h,
    p_new_q_ids: params.newQuestionIds,
    p_new_wraps: wraps,
    p_new_step2_auth_hashes: authSecrets,
    p_new_rec_data: rec,
    p_new_rec_auth_hash: newRecAuth,
    p_new_encrypted_vault: sealedVault,
  });
}

export async function restoreBackupToAccount(params: {
  backupText: string;
  password: string;
  pair: PairIndices;
  answers: [string, string];
  allThreeAnswers: [string, string, string];
  recQuestions?: [string, string];
  recAnswers?: [string, string];
}): Promise<{ username: string }> {
  const record: BackupAccountRecord = parseAndValidateBackup(params.backupText);
  const aadId = record.id || record.username.toLowerCase();
  const [i, j] = params.pair;
  const pairKey = `${i < j ? i : j}${i < j ? j : i}` as PairKey;
  const [ansLow, ansHigh] = i < j ? [params.answers[0], params.answers[1]] : [params.answers[1], params.answers[0]];

  let dek: Uint8Array<ArrayBuffer> | null = null;
  if (record.v === 1) {
    dek = await unwrapLegacyV1(aadId, record.wraps[pairKey], params.password, ansLow, ansHigh, record.iter);
  } else {
    const res = await unwrapDekWithPair(aadId, record.wraps[pairKey], params.password, ansLow, ansHigh, record.iter);
    dek = res?.dek ?? null;
  }

  if (!dek) {
    throw new Error('Could not decrypt backup with that password and those answers.');
  }

  const vaultData = await openVaultData(aadId, dek, record.vault);
  const newAccountId = crypto.randomUUID();
  const pv = await createPasswordVerifier(params.password, PBKDF2_ITERATIONS);
  const normalizedAll = params.allThreeAnswers.map(normalizeAnswer) as [string, string, string];
  const { wraps, authSecrets } = await createKeyWraps(
    newAccountId,
    params.password,
    normalizedAll,
    dek,
    PBKDF2_ITERATIONS,
  );

  let recPayload: RecoveryPayload | null = null;
  let recAuthSecret: string | null = null;
  if (params.recQuestions && params.recAnswers) {
    const r = await createRecoveryWrap(
      newAccountId,
      params.recQuestions,
      params.recAnswers,
      dek,
      RECOVERY_PBKDF2_ITERATIONS,
    );
    recPayload = r.rec;
    recAuthSecret = r.recAuthSecret;
  }

  const sealedVault = await sealVaultData(newAccountId, dek, vaultData);
  const res = await callRpc<{ ok: boolean; error?: string }>('signup', {
    p_id: newAccountId,
    p_username: record.username,
    p_iter: PBKDF2_ITERATIONS,
    p_q_ids: record.q,
    p_wraps: wraps,
    p_pv_salt: pv.s,
    p_pv_hash: pv.h,
    p_step2_auth_hashes: authSecrets,
    p_rec_data: recPayload,
    p_rec_auth_hash: recAuthSecret,
    p_encrypted_vault: sealedVault,
  });

  if (!res.ok) {
    throw new Error(res.error || 'Could not restore account.');
  }

  return { username: record.username };
}
