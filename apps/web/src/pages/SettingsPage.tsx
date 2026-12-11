import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { SecretInput } from '../components/SecretInput';
import { InstallAppBanner } from '../components/InstallAppBanner';
import { ThemeToggle } from '../components/ThemeToggle';
import { VaultShell } from '../components/VaultShell';
import {
  PBKDF2_ITERATIONS,
  QUESTION_BANK,
  QUESTION_MAP,
  RECOVERY_PBKDF2_ITERATIONS,
} from '../crypto/constants';
import { normalizeAnswer, shuffleArray } from '../crypto/utils';
import {
  createKeyWraps,
  createPasswordVerifier,
  createRecoveryWrap,
  unwrapDekWithPair,
} from '../crypto/vaultCrypto';
import {
  getPasswordStrength,
  isValidUsername,
  parseAndValidateBackup,
  validateMasterPassword,
  validateRecoveryQuestions,
  validateSecurityAnswers,
} from '../crypto/validation';
import {
  deleteAccountRpc,
  formatLockDuration,
  requestReauthChallenge,
  restoreBackupToAccount,
  verifyReauthLocally,
  type ReauthChallenge,
} from '../services/authService';
import { callRpc } from '../services/supabaseClient';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import type { BackupAccountRecord, PairKey } from '../types/vault';

type SubView = null | 'username' | 'password' | 'secq' | 'recq' | 'delete';

function pick3(): [string, string, string] {
  const ids = shuffleArray(QUESTION_BANK.map((q) => q[0])).slice(0, 3);
  return [ids[0]!, ids[1]!, ids[2]!];
}

export const SettingsPage: React.FC = () => {
  const { session, updateSession, lockVault } = useSession();
  const { showToast } = useToast();

  const [sub, setSub] = useState<SubView>(null);
  const [challenge, setChallenge] = useState<ReauthChallenge | null>(null);
  const [reauthPw, setReauthPw] = useState('');
  const [reauthA0, setReauthA0] = useState('');
  const [reauthA1, setReauthA1] = useState('');

  // Change username
  const [newUsername, setNewUsername] = useState('');

  // Change password
  const [oldPw, setOldPw] = useState('');
  const [allSecAns, setAllSecAns] = useState<[string, string, string]>(['', '', '']);
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');

  // Change security questions
  const [newQIds, setNewQIds] = useState<[string, string, string]>(() => pick3());
  const [newSecAns, setNewSecAns] = useState<[string, string, string]>(['', '', '']);

  // Change recovery questions
  const [newRecQ, setNewRecQ] = useState<[string, string]>(['', '']);
  const [newRecA, setNewRecA] = useState<[string, string]>(['', '']);

  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Restore backup modal
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [backupText, setBackupText] = useState('');
  const [restorePw, setRestorePw] = useState('');
  const [restoreAns, setRestoreAns] = useState<[string, string, string]>(['', '', '']);
  const [restoreErr, setRestoreErr] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [parsedBackupQ, setParsedBackupQ] = useState<[string, string, string] | null>(null);

  useEffect(() => {
    if (backupText.trim().length > 20) {
      try {
        const rec = parseAndValidateBackup(backupText);
        setParsedBackupQ(rec.q);
        setRestoreErr('');
      } catch {
        setParsedBackupQ(null);
      }
    } else {
      setParsedBackupQ(null);
    }
  }, [backupText]);

  const backupString = useMemo(() => {
    if (!session) return '';
    const record: BackupAccountRecord = {
      v: 2,
      id: session.accountId,
      username: session.username,
      iter: session.iter,
      q: session.q,
      wraps: session.wraps,
      rec: null,
      vault: session.sealedVault,
    };
    return `LOCKBOOK2:${btoa(JSON.stringify(record))}`;
  }, [session]);

  if (!session) return null;

  const openSub = async (next: SubView) => {
    setErrors([]);
    setReauthPw('');
    setReauthA0('');
    setReauthA1('');
    setNewUsername('');
    setOldPw('');
    setAllSecAns(['', '', '']);
    setNewPw('');
    setNewPw2('');
    setNewQIds(pick3());
    setNewSecAns(['', '', '']);
    setNewRecQ(['', '']);
    setNewRecA(['', '']);
    setSub(next);

    if (next && next !== 'password' && !session.offline) {
      try {
        const ch = await requestReauthChallenge(session.sessionToken);
        setChallenge(ch);
      } catch (err) {
        setErrors([err instanceof Error ? err.message : 'Could not start verification.']);
      }
    }
  };

  const handleSubmitSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (session.offline) {
      setErrors(['Settings cannot be changed in offline read-only mode.']);
      return;
    }

    setErrors([]);

    if (sub === 'password') {
      const normAll = allSecAns.map(normalizeAnswer) as [string, string, string];
      const errs = [
        ...(!oldPw ? ['Enter your current master password.'] : []),
        ...(normAll.some((a) => !a) ? ['Answer all three security questions.'] : []),
        ...validateMasterPassword(newPw, newPw2, session.username, 'New password'),
      ];
      if (errs.length > 0) {
        setErrors(errs);
        return;
      }

      setBusy(true);
      try {
        const dek = session.dek as Uint8Array<ArrayBuffer>;
        const oldSecrets: Record<PairKey, string> = { '01': '', '02': '', '12': '' };
        for (const [key, i, j] of [
          ['01', 0, 1],
          ['02', 0, 2],
          ['12', 1, 2],
        ] as const) {
          const res = await unwrapDekWithPair(
            session.accountId,
            session.wraps[key],
            oldPw,
            normAll[i]!,
            normAll[j]!,
            session.iter,
          );
          oldSecrets[key] = res?.authSecret ?? 'invalid_' + crypto.randomUUID();
        }

        const pv = await createPasswordVerifier(newPw, PBKDF2_ITERATIONS);
        const { wraps, authSecrets } = await createKeyWraps(
          session.accountId,
          newPw,
          normAll,
          dek,
          PBKDF2_ITERATIONS,
        );

        const rpcRes = await callRpc<{
          ok: boolean;
          reason?: string;
          retry_after_seconds?: number;
        }>('change_master_password', {
          p_session_token: session.sessionToken,
          p_old_auth_secrets: oldSecrets,
          p_new_pv_salt: pv.s,
          p_new_pv_hash: pv.h,
          p_new_wraps: wraps,
          p_new_step2_auth_hashes: authSecrets,
        });

        if (!rpcRes.ok) {
          if (rpcRes.reason === 'LOCKED') {
            lockVault(
              `Too many wrong attempts. Try again in ${formatLockDuration(rpcRes.retry_after_seconds ?? 30)}.`,
            );
            return;
          }
          setErrors(['The current password or one of the three answers is wrong.']);
          return;
        }

        updateSession((prev) => ({ ...prev, wraps }));
        setSub(null);
        showToast('Master password updated');
      } catch (err) {
        setErrors([err instanceof Error ? err.message : 'Failed to change master password.']);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!challenge) {
      setErrors(['Verification challenge is not ready.']);
      return;
    }

    const normA0 = normalizeAnswer(reauthA0);
    const normA1 = normalizeAnswer(reauthA1);
    if (!reauthPw || !normA0 || !normA1) {
      setErrors(['Enter your master password and answer both security questions.']);
      return;
    }

    if (sub === 'username') {
      const trimmed = newUsername.trim();
      if (!isValidUsername(trimmed)) {
        setErrors(['Username must be 3 to 24 letters, numbers, dots, dashes or underscores.']);
        return;
      }
      if (trimmed === session.username) {
        setErrors(['That is already your username.']);
        return;
      }
    } else if (sub === 'secq') {
      const normSec = newSecAns.map(normalizeAnswer);
      const errs = validateSecurityAnswers(normSec);
      if (errs.length > 0) {
        setErrors(errs);
        return;
      }
    } else if (sub === 'recq') {
      const trimmedQ = [newRecQ[0].trim(), newRecQ[1].trim()] as [string, string];
      const normRA = newRecA.map(normalizeAnswer) as [string, string];
      const errs = validateRecoveryQuestions(trimmedQ, normRA, []);
      if (errs.length > 0) {
        setErrors(errs);
        return;
      }
    }

    setBusy(true);
    try {
      const verified = await verifyReauthLocally(session, challenge, reauthPw, normA0, normA1);
      const dek = session.dek as Uint8Array<ArrayBuffer>;

      if (sub === 'username') {
        const res = await callRpc<{
          ok: boolean;
          reason?: string;
          username?: string;
          retry_after_seconds?: number;
          next_challenge?: ReauthChallenge;
        }>('change_username', {
          p_session_token: session.sessionToken,
          p_challenge_id: challenge.challenge_id,
          p_step2_auth_secret: verified.authSecret,
          p_new_username: newUsername.trim(),
        });

        if (!res.ok) {
          if (res.reason === 'LOCKED') {
            lockVault(
              `Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`,
            );
            return;
          }
          if (res.reason === 'USERNAME_TAKEN') {
            setErrors(['That username is already taken.']);
            const nextCh = await requestReauthChallenge(session.sessionToken);
            setChallenge(nextCh);
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Verification failed. Try again with the new questions.']);
          return;
        }
        updateSession((prev) => ({ ...prev, username: res.username ?? newUsername.trim() }));
        setSub(null);
        showToast('Username updated');
      } else if (sub === 'secq') {
        const normSec = newSecAns.map(normalizeAnswer) as [string, string, string];
        const { wraps, authSecrets } = await createKeyWraps(
          session.accountId,
          reauthPw,
          normSec,
          dek,
          session.iter,
        );
        const res = await callRpc<{
          ok: boolean;
          reason?: string;
          retry_after_seconds?: number;
          next_challenge?: ReauthChallenge;
        }>('change_security_questions', {
          p_session_token: session.sessionToken,
          p_challenge_id: challenge.challenge_id,
          p_step2_auth_secret: verified.authSecret,
          p_new_q_ids: newQIds,
          p_new_wraps: wraps,
          p_new_step2_auth_hashes: authSecrets,
        });
        if (!res.ok) {
          if (res.reason === 'LOCKED') {
            lockVault(
              `Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`,
            );
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Verification failed. Try again with the new questions.']);
          return;
        }
        updateSession((prev) => ({ ...prev, q: newQIds, wraps }));
        setSub(null);
        showToast('Security questions updated');
      } else if (sub === 'recq') {
        const trimmedQ = [newRecQ[0].trim(), newRecQ[1].trim()] as [string, string];
        const normRA = newRecA.map(normalizeAnswer) as [string, string];
        const { rec, recAuthSecret } = await createRecoveryWrap(
          session.accountId,
          trimmedQ,
          normRA,
          dek,
          RECOVERY_PBKDF2_ITERATIONS,
        );
        const res = await callRpc<{
          ok: boolean;
          reason?: string;
          retry_after_seconds?: number;
          next_challenge?: ReauthChallenge;
        }>('change_recovery_questions', {
          p_session_token: session.sessionToken,
          p_challenge_id: challenge.challenge_id,
          p_step2_auth_secret: verified.authSecret,
          p_new_rec_data: rec,
          p_new_rec_auth_hash: recAuthSecret,
        });
        if (!res.ok) {
          if (res.reason === 'LOCKED') {
            lockVault(
              `Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`,
            );
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Verification failed. Try again with the new questions.']);
          return;
        }
        updateSession((prev) => ({ ...prev, hasRec: true, recQuestions: trimmedQ }));
        setSub(null);
        showToast('Recovery questions saved');
      } else if (sub === 'delete') {
        const res = await deleteAccountRpc(
          session.sessionToken,
          challenge.challenge_id,
          verified.authSecret,
          session.username,
        );
        if (!res.ok) {
          if (res.reason === 'LOCKED') {
            lockVault(
              `Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`,
            );
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Verification failed. Try again with the new questions.']);
          return;
        }
        lockVault('Account deleted permanently.');
      }
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Operation failed.']);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setRestoreErr('');
    if (!parsedBackupQ) {
      setRestoreErr('Paste a valid LockBook encrypted backup.');
      return;
    }
    if (!restorePw || restoreAns.some((a) => normalizeAnswer(a).length < 3)) {
      setRestoreErr('Enter the backup master password and all three security answers.');
      return;
    }
    setRestoreBusy(true);
    try {
      const { username: restoredUser } = await restoreBackupToAccount({
        backupText,
        password: restorePw,
        pair: [0, 1],
        answers: [restoreAns[0], restoreAns[1]],
        allThreeAnswers: restoreAns,
      });
      setRestoreOpen(false);
      setBackupText('');
      setRestorePw('');
      setRestoreAns(['', '', '']);
      showToast(`Backup restored for ${restoredUser}`);
    } catch (err) {
      setRestoreErr(err instanceof Error ? err.message : 'Could not restore backup.');
    } finally {
      setRestoreBusy(false);
    }
  };

  const pwStrength = getPasswordStrength(newPw);

  return (
    <VaultShell>
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">Settings</h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Manage your account, security questions, backups, and appearance.
          </p>
        </div>

        {sub ? (
          <div className="vault-card rounded-2xl p-5 sm:p-6 space-y-5">
            <button
              type="button"
              onClick={() => setSub(null)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to settings
            </button>

            <form onSubmit={handleSubmitSub} className="space-y-4" autoComplete="off">
              {sub !== 'password' && challenge && (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/50 p-4 space-y-3">
                  <div>
                    <h2 className="text-sm font-semibold">Confirm it&apos;s you</h2>
                    <p className="text-xs text-[var(--muted)]">
                      Enter your master password and answer these two security questions.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Current master password</label>
                    <SecretInput
                      label="current master password"
                      value={reauthPw}
                      onChange={(e) => setReauthPw(e.target.value)}
                    />
                  </div>
                  {challenge.question_ids.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <SecretInput
                        label={`security answer ${idx + 1}`}
                        mono={false}
                        value={idx === 0 ? reauthA0 : reauthA1}
                        onChange={(e) =>
                          idx === 0 ? setReauthA0(e.target.value) : setReauthA1(e.target.value)
                        }
                      />
                    </div>
                  ))}
                </div>
              )}

              {sub === 'username' && (
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold">New username</label>
                  <input
                    type="text"
                    maxLength={24}
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              )}

              {sub === 'password' && (
                <div className="space-y-3">
                  <p className="text-xs text-[var(--muted)]">
                    To update your master password, enter your current password and all three security answers.
                  </p>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Current master password</label>
                    <SecretInput
                      label="current master password"
                      value={oldPw}
                      onChange={(e) => setOldPw(e.target.value)}
                    />
                  </div>
                  {session.q.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <SecretInput
                        label={`security answer ${idx + 1}`}
                        mono={false}
                        value={allSecAns[idx]}
                        onChange={(e) => {
                          const next = [...allSecAns] as [string, string, string];
                          next[idx] = e.target.value;
                          setAllSecAns(next);
                        }}
                      />
                    </div>
                  ))}
                  <div className="space-y-1.5 pt-2">
                    <label className="text-xs font-semibold">New master password</label>
                    <SecretInput
                      label="new master password"
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                    />
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: newPw ? `${pwStrength.score * 100}%` : '0%',
                            backgroundColor:
                              pwStrength.tone === 'bad'
                                ? 'var(--bad)'
                                : pwStrength.tone === 'warn'
                                  ? 'var(--brass)'
                                  : 'var(--ok)',
                          }}
                        />
                      </div>
                      <span className="text-xs text-[var(--muted)]">{newPw ? pwStrength.label : ''}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Confirm new password</label>
                    <SecretInput
                      label="confirm new password"
                      value={newPw2}
                      onChange={(e) => setNewPw2(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {sub === 'secq' && (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/50 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">New security questions</span>
                    <button
                      type="button"
                      onClick={() => setNewQIds(pick3())}
                      className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg border border-[var(--line)] text-xs cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Shuffle
                    </button>
                  </div>
                  {newQIds.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <SecretInput
                        label={`new security answer ${idx + 1}`}
                        mono={false}
                        value={newSecAns[idx]}
                        onChange={(e) => {
                          const next = [...newSecAns] as [string, string, string];
                          next[idx] = e.target.value;
                          setNewSecAns(next);
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {sub === 'recq' && (
                <div className="space-y-3">
                  {[0, 1].map((idx) => (
                    <div key={idx} className="space-y-1.5">
                      <label className="text-xs font-semibold">Recovery question {idx + 1}</label>
                      <input
                        type="text"
                        value={newRecQ[idx]}
                        onChange={(e) => {
                          const next = [...newRecQ] as [string, string];
                          next[idx] = e.target.value;
                          setNewRecQ(next);
                        }}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm"
                      />
                      <label className="text-xs text-[var(--muted)]">Answer</label>
                      <SecretInput
                        label={`recovery answer ${idx + 1}`}
                        mono={false}
                        value={newRecA[idx]}
                        onChange={(e) => {
                          const next = [...newRecA] as [string, string];
                          next[idx] = e.target.value;
                          setNewRecA(next);
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {sub === 'delete' && (
                <div className="rounded-xl bg-[var(--brass-soft)] text-[var(--brass)] p-3.5 text-xs flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This permanently deletes your account and all saved entries. Export a backup first if you want to keep a copy.
                  </span>
                </div>
              )}

              {errors.length > 0 && (
                <div role="alert" className="rounded-xl bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-xs space-y-1">
                  {errors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className={`px-5 min-h-[44px] rounded-xl text-sm font-semibold cursor-pointer ${
                  sub === 'delete' ? 'bg-[var(--bad)] text-white' : 'btn-glow'
                }`}
              >
                {busy
                  ? 'Saving…'
                  : sub === 'delete'
                    ? 'Delete account permanently'
                    : 'Save changes'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Account Section */}
            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] px-1">
                Account
              </h2>
              <div className="vault-card rounded-2xl divide-y divide-[var(--line)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => openSub('username')}
                  className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--raised)] transition-colors cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-sm">Change username</div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      Signed in as <span className="font-mono-secret">{session.username}</span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--muted)]" />
                </button>
                <button
                  type="button"
                  onClick={() => openSub('password')}
                  className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--raised)] transition-colors cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-sm">Change master password</div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      Update the main password that unlocks your vault
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--muted)]" />
                </button>
              </div>
            </section>

            {/* Security Section */}
            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] px-1">
                Security
              </h2>
              <div className="vault-card rounded-2xl divide-y divide-[var(--line)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => openSub('secq')}
                  className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--raised)] transition-colors cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-sm">Change security questions</div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      Pick three new sign-in questions and answers
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--muted)]" />
                </button>
                <button
                  type="button"
                  onClick={() => openSub('recq')}
                  className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--raised)] transition-colors cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-sm">
                      {session.hasRec ? 'Change recovery questions' : 'Set up recovery questions'}
                    </div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      {session.hasRec
                        ? 'Used if you ever forget your username or password'
                        : 'Recommended in case you forget your password'}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--muted)]" />
                </button>
                <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm">Appearance &amp; Auto-lock</div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      Automatically locks after 3 minutes of inactivity
                    </div>
                  </div>
                  <ThemeToggle />
                </div>
              </div>
              <InstallAppBanner alwaysShowInSettings />
            </section>

            {/* Backup Section */}
            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] px-1">
                Backup
              </h2>
              <div className="vault-card rounded-2xl p-5 space-y-4">
                <div>
                  <div className="font-semibold text-sm">Export encrypted backup</div>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    Save a copy of your vault. It stays protected by your master password and answers.
                  </p>
                </div>
                <textarea
                  readOnly
                  aria-label="Encrypted backup text"
                  value={backupString}
                  rows={3}
                  className="w-full p-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-xs break-all"
                />
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(backupString);
                        showToast('Encrypted backup copied');
                      } catch {
                        showToast('Copy blocked. Select and copy manually.', 'warn');
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 min-h-[42px] rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm font-medium hover:border-[var(--accent)] cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    Copy backup
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoreOpen(true)}
                    className="inline-flex items-center gap-2 px-4 min-h-[42px] rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm font-medium hover:border-[var(--accent)] cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    Import / Restore backup
                  </button>
                </div>
              </div>
            </section>

            {/* Danger Zone */}
            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--bad)] px-1">
                Danger Zone
              </h2>
              <div className="vault-card rounded-2xl overflow-hidden border-[var(--bad)]/30">
                <button
                  type="button"
                  onClick={() => openSub('delete')}
                  className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--bad-soft)]/40 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-sm text-[var(--bad)]">Delete account</div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      Permanently remove your account and all saved entries
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--bad)]" />
                </button>
              </div>
            </section>
          </div>
        )}
      </div>

      <Dialog.Root open={restoreOpen} onOpenChange={setRestoreOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm" />
          <Dialog.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(540px,calc(100vw-24px))] max-h-[90vh] overflow-y-auto rounded-2xl vault-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <Dialog.Title className="font-display text-xl font-bold">
                Import / Restore Backup
              </Dialog.Title>
              <Dialog.Close
                aria-label="Close restore dialog"
                className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </Dialog.Close>
            </div>
            <form onSubmit={handleRestore} className="space-y-3.5">
              <textarea
                value={backupText}
                onChange={(e) => setBackupText(e.target.value)}
                rows={4}
                spellCheck={false}
                placeholder="Paste encrypted backup text…"
                className="w-full p-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-xs"
              />
              {parsedBackupQ && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Master password</label>
                    <SecretInput
                      label="backup master password"
                      value={restorePw}
                      onChange={(e) => setRestorePw(e.target.value)}
                    />
                  </div>
                  {parsedBackupQ.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <SecretInput
                        label={`backup security answer ${idx + 1}`}
                        mono={false}
                        value={restoreAns[idx]}
                        onChange={(e) => {
                          const next = [...restoreAns] as [string, string, string];
                          next[idx] = e.target.value;
                          setRestoreAns(next);
                        }}
                      />
                    </div>
                  ))}
                </>
              )}
              {restoreErr && (
                <p role="alert" className="text-xs text-[var(--bad)] font-medium">
                  {restoreErr}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Dialog.Close className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm cursor-pointer">
                  Cancel
                </Dialog.Close>
                <button
                  type="submit"
                  disabled={restoreBusy}
                  className="btn-glow px-5 min-h-[44px] rounded-xl text-sm font-semibold cursor-pointer"
                >
                  {restoreBusy ? 'Restoring…' : 'Restore'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </VaultShell>
  );
};
