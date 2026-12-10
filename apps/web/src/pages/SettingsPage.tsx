import React, { useMemo, useState } from 'react';
import { ArrowLeft, Copy, RefreshCw, ShieldAlert } from 'lucide-react';
import { QUESTION_BANK, QUESTION_MAP, PBKDF2_ITERATIONS, RECOVERY_PBKDF2_ITERATIONS } from '../crypto/constants';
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
  validateMasterPassword,
  validateRecoveryQuestions,
  validateSecurityAnswers,
} from '../crypto/validation';
import {
  deleteAccountRpc,
  formatLockDuration,
  requestReauthChallenge,
  verifyReauthLocally,
  type ReauthChallenge,
} from '../services/authService';
import { callRpc } from '../services/supabaseClient';
import { ThemeToggle } from '../components/ThemeToggle';
import { VaultShell } from '../components/VaultShell';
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
        setErrors([err instanceof Error ? err.message : 'Could not start re-authentication.']);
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
            lockVault(`Too many wrong attempts. Try again in ${formatLockDuration(rpcRes.retry_after_seconds ?? 30)}.`);
            return;
          }
          setErrors(['The current password or one of the three answers is wrong.']);
          return;
        }

        updateSession((prev) => ({ ...prev, wraps }));
        setSub(null);
        showToast('Master password changed');
      } catch (err) {
        setErrors([err instanceof Error ? err.message : 'Failed to change master password.']);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!challenge) {
      setErrors(['Re-authentication challenge is not ready.']);
      return;
    }

    const normA0 = normalizeAnswer(reauthA0);
    const normA1 = normalizeAnswer(reauthA1);
    if (!reauthPw || !normA0 || !normA1) {
      setErrors(['Enter your master password and answer both security questions.']);
      return;
    }

    // Sub-specific pre-validation
    if (sub === 'username') {
      const trimmed = newUsername.trim();
      if (!isValidUsername(trimmed)) {
        setErrors(['New username must be 3 to 24 letters, numbers, dots, dashes or underscores.']);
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
            lockVault(`Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`);
            return;
          }
          if (res.reason === 'USERNAME_TAKEN') {
            setErrors(['That username is already taken.']);
            const nextCh = await requestReauthChallenge(session.sessionToken);
            setChallenge(nextCh);
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Re-authentication failed. Try again with the new questions.']);
          return;
        }
        updateSession((prev) => ({ ...prev, username: res.username ?? newUsername.trim() }));
        setSub(null);
        showToast('Username changed');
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
            lockVault(`Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`);
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Re-authentication failed. Try again with the new questions.']);
          return;
        }
        updateSession((prev) => ({ ...prev, q: newQIds, wraps }));
        setSub(null);
        showToast('Security questions changed');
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
            lockVault(`Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`);
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Re-authentication failed. Try again with the new questions.']);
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
            lockVault(`Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds ?? 30)}.`);
            return;
          }
          if (res.next_challenge) setChallenge(res.next_challenge);
          setErrors(['Re-authentication failed. Try again with the new questions.']);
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

  const pwStrength = getPasswordStrength(newPw);

  return (
    <VaultShell>
      <div className="max-w-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono-secret text-xs text-[var(--accent)] uppercase tracking-wider">
              Account &amp; Security
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">Security Settings</h1>
          </div>
          <ThemeToggle />
        </div>

        {sub ? (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6 space-y-5">
            <button
              type="button"
              onClick={() => setSub(null)}
              className="inline-flex items-center gap-1.5 text-sm text-[var(--accent)] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to security settings
            </button>

            <form onSubmit={handleSubmitSub} className="space-y-4" autoComplete="off">
              {sub !== 'password' && challenge && (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-4 space-y-3">
                  <div>
                    <h2 className="text-sm font-semibold">First, confirm it&apos;s you</h2>
                    <p className="text-xs text-[var(--muted)]">
                      Enter your master password and answer these two shuffled questions.
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Current master password</label>
                    <input
                      type="password"
                      value={reauthPw}
                      onChange={(e) => setReauthPw(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                    />
                  </div>
                  {challenge.question_ids.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <input
                        type="text"
                        value={idx === 0 ? reauthA0 : reauthA1}
                        onChange={(e) =>
                          idx === 0 ? setReauthA0(e.target.value) : setReauthA1(e.target.value)
                        }
                        className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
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
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                  />
                </div>
              )}

              {sub === 'password' && (
                <div className="space-y-3">
                  <p className="text-xs text-[var(--muted)]">
                    Changing your master password requires your current password and all three security answers.
                  </p>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Current master password</label>
                    <input
                      type="password"
                      value={oldPw}
                      onChange={(e) => setOldPw(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                    />
                  </div>
                  {session.q.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <input
                        type="text"
                        value={allSecAns[idx]}
                        onChange={(e) => {
                          const next = [...allSecAns] as [string, string, string];
                          next[idx] = e.target.value;
                          setAllSecAns(next);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                      />
                    </div>
                  ))}
                  <div className="space-y-1.5 pt-2">
                    <label className="text-xs font-semibold">New master password</label>
                    <input
                      type="password"
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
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
                    <label className="text-xs font-semibold">Repeat new password</label>
                    <input
                      type="password"
                      value={newPw2}
                      onChange={(e) => setNewPw2(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                    />
                  </div>
                </div>
              )}

              {sub === 'secq' && (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">New security questions</span>
                    <button
                      type="button"
                      onClick={() => setNewQIds(pick3())}
                      className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg border border-[var(--line)] text-xs cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reroll
                    </button>
                  </div>
                  {newQIds.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <input
                        type="text"
                        value={newSecAns[idx]}
                        onChange={(e) => {
                          const next = [...newSecAns] as [string, string, string];
                          next[idx] = e.target.value;
                          setNewSecAns(next);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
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
                        className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                      />
                      <label className="text-xs text-[var(--muted)]">Answer</label>
                      <input
                        type="text"
                        value={newRecA[idx]}
                        onChange={(e) => {
                          const next = [...newRecA] as [string, string];
                          next[idx] = e.target.value;
                          setNewRecA(next);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                      />
                    </div>
                  ))}
                </div>
              )}

              {sub === 'delete' && (
                <div className="rounded-xl bg-[var(--brass-soft)] text-[var(--brass)] p-3.5 text-xs flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This permanently deletes your encrypted vault from the server and this browser. Copy an encrypted backup first if you might need it later.
                  </span>
                </div>
              )}

              {errors.length > 0 && (
                <div role="alert" className="rounded-lg bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-xs space-y-1">
                  {errors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className={`px-5 min-h-[44px] rounded-xl text-sm font-semibold cursor-pointer ${
                  sub === 'delete'
                    ? 'bg-[var(--bad)] text-white'
                    : 'bg-[var(--accent)] text-[var(--accent-ink)]'
                }`}
              >
                {busy
                  ? 'Working…'
                  : sub === 'delete'
                    ? 'Delete account permanently'
                    : 'Save changes'}
              </button>
            </form>
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] divide-y divide-[var(--line)] overflow-hidden">
              {[
                { id: 'username' as const, title: 'Change username', desc: `Currently ${session.username}` },
                { id: 'password' as const, title: 'Change master password', desc: 'Requires your current password and all three answers' },
                { id: 'secq' as const, title: 'Change security questions and answers', desc: 'The three questions asked at sign-in' },
                {
                  id: 'recq' as const,
                  title: `${session.hasRec ? 'Change' : 'Set up'} recovery questions and answers`,
                  desc: session.hasRec ? 'Used if you forget your username or password' : 'Not set up yet',
                },
                { id: 'delete' as const, title: 'Delete account', desc: 'Permanently remove your account and encrypted vault', danger: true },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openSub(item.id)}
                  className="w-full text-left px-5 py-4 hover:bg-[var(--raised)] transition-colors cursor-pointer min-h-[60px]"
                >
                  <div className={`font-semibold text-sm ${item.danger ? 'text-[var(--bad)]' : ''}`}>
                    {item.title}
                  </div>
                  <div className="text-xs text-[var(--muted)] mt-0.5">{item.desc}</div>
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-3">
              <h2 className="font-display text-lg font-bold">Encrypted Backup</h2>
              <p className="text-xs text-[var(--muted)]">
                This text contains your encrypted key wraps and vault metadata. Plaintext vault data is never exported.
              </p>
              <textarea
                readOnly
                aria-label="Encrypted backup text"
                value={backupString}
                rows={4}
                className="w-full p-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-xs break-all"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(backupString);
                    showToast('Encrypted backup copied');
                  } catch {
                    showToast('Copy blocked. Select and copy the backup manually.', 'warn');
                  }
                }}
                className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm font-medium hover:border-[var(--accent)] cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                Copy encrypted backup
              </button>
            </div>
          </>
        )}
      </div>
    </VaultShell>
  );
};
