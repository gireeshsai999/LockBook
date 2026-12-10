import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, RefreshCw } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { QUESTION_BANK, QUESTION_MAP } from '../crypto/constants';
import { normalizeAnswer, shuffleArray } from '../crypto/utils';
import {
  getPasswordStrength,
  validateMasterPassword,
  validateSecurityAnswers,
} from '../crypto/validation';
import {
  recoverListMasked,
  recoverLookup,
  recoverResetAccount,
  recoverVerifyLocally,
  type RecoverLookupResult,
} from '../services/authService';
import { useRouter } from '../context/RouterContext';
import { useSession } from '../context/SessionContext';
import type { VaultData } from '../types/vault';

function pick3(): [string, string, string] {
  const ids = shuffleArray(QUESTION_BANK.map((q) => q[0])).slice(0, 3);
  return [ids[0]!, ids[1]!, ids[2]!];
}

export const RecoverPage: React.FC = () => {
  const { navigate } = useRouter();
  const { setLockNotice } = useSession();

  const [step, setStep] = useState<'who' | 'qs' | 'reset'>('who');
  const [username, setUsername] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [maskedList, setMaskedList] = useState<Array<{ account_id: string; masked_username: string }>>([]);
  const [lookup, setLookup] = useState<RecoverLookupResult | null>(null);

  const [recAns, setRecAns] = useState<[string, string]>(['', '']);
  const [verifiedData, setVerifiedData] = useState<{
    recAuthSecret: string;
    vaultData: VaultData;
    normRecAns: [string, string];
  } | null>(null);

  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [newQIds, setNewQIds] = useState<[string, string, string]>(() => pick3());
  const [newSecAns, setNewSecAns] = useState<[string, string, string]>(['', '', '']);

  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    recoverListMasked()
      .then((list) => setMaskedList(list || []))
      .catch(() => setMaskedList([]));
  }, []);

  const handleWho = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    if (!username.trim() && !selectedId) {
      setErrors(['Enter your username, or pick your masked account from the list.']);
      return;
    }

    setBusy(true);
    try {
      const res = await recoverLookup({
        username: username.trim() || undefined,
        accountId: selectedId || undefined,
      });
      if (!res.found) {
        setErrors(['No matching account was found.']);
        return;
      }
      if (!res.has_rec) {
        setErrors(['This account has no recovery questions configured.']);
        return;
      }
      if ((res.attempts_left ?? 0) <= 0) {
        setErrors([
          `Recovery is paused after 3 wrong attempts. Try again in about ${res.retry_after_minutes ?? 480} minutes.`,
        ]);
        return;
      }
      setLookup(res);
      setRecAns(['', '']);
      setStep('qs');
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Lookup failed.']);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyQs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookup?.account_id || !lookup.rec_data || !lookup.encrypted_vault) return;
    setErrors([]);

    const normA = [normalizeAnswer(recAns[0]), normalizeAnswer(recAns[1])] as [string, string];
    if (!normA[0] || !normA[1]) {
      setErrors(['Answer both recovery questions.']);
      return;
    }

    setBusy(true);
    try {
      const opened = await recoverVerifyLocally(
        lookup.account_id,
        lookup.rec_data,
        lookup.encrypted_vault,
        normA,
      );

      if (!opened) {
        // Record failed attempt on server
        const failRes = await recoverResetAccount({
          accountId: lookup.account_id,
          recAuthSecret: 'invalid_' + crypto.randomUUID(),
          newPassword: 'Placeholder!Password123',
          newQuestionIds: newQIds,
          newAnswers: ['aaa', 'bbb', 'ccc'],
          recQuestions: lookup.rec_data.q,
          recAnswers: normA,
          vaultData: { entries: [], categories: [] },
        });
        const left = failRes.attempts_left ?? 0;
        if (left <= 0) {
          setStep('who');
          setErrors([
            `Those answers did not match. Recovery is paused for about ${failRes.retry_after_minutes ?? 480} minutes.`,
          ]);
        } else {
          setLookup((prev) => (prev ? { ...prev, attempts_left: left } : prev));
          setErrors([`Those answers did not match. ${left} attempt${left === 1 ? '' : 's'} left.`]);
        }
        return;
      }

      setVerifiedData({
        recAuthSecret: opened.recAuthSecret,
        vaultData: opened.vaultData,
        normRecAns: normA,
      });
      setNewQIds(pick3());
      setStep('reset');
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Verification failed.']);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookup?.account_id || !lookup.rec_data || !verifiedData) return;

    const normSec = newSecAns.map(normalizeAnswer) as [string, string, string];
    const errs = [
      ...validateMasterPassword(newPw, newPw2, ''),
      ...validateSecurityAnswers(normSec),
    ];
    if (normSec.some((a) => verifiedData.normRecAns.includes(a))) {
      errs.push('Security answers must be different from your recovery answers.');
    }
    if (errs.length > 0) {
      setErrors(errs);
      return;
    }

    setErrors([]);
    setBusy(true);
    try {
      const res = await recoverResetAccount({
        accountId: lookup.account_id,
        recAuthSecret: verifiedData.recAuthSecret,
        newPassword: newPw,
        newQuestionIds: newQIds,
        newAnswers: normSec,
        recQuestions: lookup.rec_data.q,
        recAnswers: verifiedData.normRecAns,
        vaultData: verifiedData.vaultData,
      });

      if (!res.ok) {
        setErrors([res.reason === 'RATE_LIMITED' ? 'Recovery rate limit reached.' : 'Could not reset account.']);
        return;
      }

      setLockNotice('Vault recovered. Sign in with your new master password and security answers.');
      navigate(`/signin?u=${encodeURIComponent(res.username ?? '')}`);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Reset failed.']);
    } finally {
      setBusy(false);
    }
  };

  const strength = getPasswordStrength(newPw);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)]">
      <Navbar />
      <main className="flex-1 max-w-lg w-full mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8 shadow-xl space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-mono-secret text-[var(--brass)]">
              <KeyRound className="w-3.5 h-3.5" />
              ACCOUNT RECOVERY · 3 TRIES PER 8 HOURS
            </div>
            <h1 className="font-display text-2xl font-bold">
              {step === 'who'
                ? 'Recover your vault'
                : step === 'qs'
                  ? 'Answer your recovery questions'
                  : 'Set new sign-in details'}
            </h1>
          </div>

          {step === 'who' && (
            <form onSubmit={handleWho} className="space-y-4">
              <p className="text-sm text-[var(--muted)]">
                Enter your username or select your masked account if you forgot it.
              </p>
              <div className="space-y-1.5">
                <label htmlFor="rc-user" className="block text-sm font-semibold">
                  Username
                </label>
                <input
                  id="rc-user"
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setSelectedId('');
                  }}
                  placeholder="Leave empty if you forgot it"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                />
              </div>

              {maskedList.length > 0 && (
                <div className="space-y-1.5">
                  <label htmlFor="rc-pick" className="block text-sm font-semibold">
                    Forgot it? Pick your masked account
                  </label>
                  <select
                    id="rc-pick"
                    value={selectedId}
                    onChange={(e) => {
                      setSelectedId(e.target.value);
                      setUsername('');
                    }}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                  >
                    <option value="">Choose an account</option>
                    {maskedList.map((item) => (
                      <option key={item.account_id} value={item.account_id}>
                        {item.masked_username}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {errors.length > 0 && (
                <div role="alert" className="rounded-lg bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-sm">
                  {errors[0]}
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/signin')}
                  className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 min-h-[44px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold cursor-pointer"
                >
                  {busy ? 'Checking…' : 'Continue'}
                </button>
              </div>
            </form>
          )}

          {step === 'qs' && lookup?.rec_data && (
            <form onSubmit={handleVerifyQs} className="space-y-4" autoComplete="off">
              <p className="text-xs text-[var(--muted)]">
                Account <span className="font-mono-secret">{lookup.masked_username}</span> ·{' '}
                {lookup.attempts_left} of 3 attempts left in this 8-hour window.
              </p>

              {lookup.rec_data.q.map((qText, idx) => (
                <div key={idx} className="space-y-1.5">
                  <label htmlFor={`rc-a${idx}`} className="block text-sm font-medium">
                    {qText}
                  </label>
                  <input
                    id={`rc-a${idx}`}
                    type="text"
                    value={recAns[idx]}
                    onChange={(e) => {
                      const next = [...recAns] as [string, string];
                      next[idx] = e.target.value;
                      setRecAns(next);
                    }}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                  />
                </div>
              ))}

              {errors.length > 0 && (
                <div role="alert" className="rounded-lg bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-sm">
                  {errors[0]}
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('who')}
                  className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 min-h-[44px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold cursor-pointer"
                >
                  {busy ? 'Verifying…' : 'Verify'}
                </button>
              </div>
            </form>
          )}

          {step === 'reset' && (
            <form onSubmit={handleReset} className="space-y-5" autoComplete="off">
              <div className="space-y-1.5">
                <label htmlFor="rc-pass" className="block text-sm font-semibold">
                  New master password
                </label>
                <input
                  id="rc-pass"
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                />
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: newPw ? `${strength.score * 100}%` : '0%',
                        backgroundColor: strength.tone === 'bad' ? 'var(--bad)' : strength.tone === 'warn' ? 'var(--brass)' : 'var(--ok)',
                      }}
                    />
                  </div>
                  <span className="text-xs text-[var(--muted)]">{newPw ? strength.label : ''}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="rc-pass2" className="block text-sm font-semibold">
                  Repeat new password
                </label>
                <input
                  id="rc-pass2"
                  type="password"
                  value={newPw2}
                  onChange={(e) => setNewPw2(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                />
              </div>

              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">New security questions</span>
                  <button
                    type="button"
                    onClick={() => setNewQIds(pick3())}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs cursor-pointer"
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

              {errors.length > 0 && (
                <div role="alert" className="rounded-lg bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-sm space-y-1">
                  {errors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-sm cursor-pointer"
              >
                {busy ? 'Re-encrypting vault…' : 'Save and return to sign in'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};
