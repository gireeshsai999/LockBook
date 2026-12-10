import React, { useState } from 'react';
import { Eye, EyeOff, RefreshCw, ShieldCheck } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { QUESTION_BANK, QUESTION_MAP } from '../crypto/constants';
import { normalizeAnswer, shuffleArray } from '../crypto/utils';
import {
  getPasswordStrength,
  isValidUsername,
  validateMasterPassword,
  validateRecoveryQuestions,
  validateSecurityAnswers,
} from '../crypto/validation';
import { signupAccount } from '../services/authService';
import { useRouter } from '../context/RouterContext';
import { useSession } from '../context/SessionContext';

function pickThreeQuestions(): [string, string, string] {
  const ids = shuffleArray(QUESTION_BANK.map((q) => q[0])).slice(0, 3);
  return [ids[0]!, ids[1]!, ids[2]!];
}

export const SignupPage: React.FC = () => {
  const { navigate } = useRouter();
  const { setLockNotice } = useSession();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [qIds, setQIds] = useState<[string, string, string]>(() => pickThreeQuestions());
  const [secAnswers, setSecAnswers] = useState<[string, string, string]>(['', '', '']);
  const [recQuestions, setRecQuestions] = useState<[string, string]>(['', '']);
  const [recAnswers, setRecAnswers] = useState<[string, string]>(['', '']);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const strength = getPasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    const normSec = secAnswers.map(normalizeAnswer) as [string, string, string];
    const trimmedRecQ = [recQuestions[0].trim(), recQuestions[1].trim()] as [string, string];
    const normRecA = recAnswers.map(normalizeAnswer) as [string, string];

    const nextErrors: string[] = [];
    if (!isValidUsername(trimmedUser)) {
      nextErrors.push('Username must be 3 to 24 letters, numbers, dots, dashes or underscores.');
    }
    nextErrors.push(...validateMasterPassword(password, password2, trimmedUser));
    nextErrors.push(...validateSecurityAnswers(normSec));
    nextErrors.push(...validateRecoveryQuestions(trimmedRecQ, normRecA, normSec));

    if (nextErrors.length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors([]);
    setBusy(true);
    try {
      const res = await signupAccount({
        username: trimmedUser,
        password,
        questionIds: qIds,
        answers: normSec,
        recoveryQuestions: trimmedRecQ,
        recoveryAnswers: normRecA,
      });

      if (!res.ok) {
        setErrors([res.error || 'Could not create account.']);
        return;
      }

      setLockNotice(
        'Account created. Sign in to open your vault. You will be asked two of your three questions.',
      );
      navigate(`/signin?u=${encodeURIComponent(trimmedUser)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong while creating the vault.';
      setErrors([
        msg === 'SUPABASE_NOT_CONFIGURED'
          ? 'Supabase environment variables are not configured. Check .env setup.'
          : msg,
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)]">
      <Navbar />
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8 shadow-xl space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-mono-secret text-[var(--accent)]">
              <ShieldCheck className="w-4 h-4" />
              NEW ZERO-KNOWLEDGE VAULT
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Create your Lockbook account</h1>
            <p className="text-sm text-[var(--muted)]">
              Your master password and answers never leave this browser.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6" noValidate autoComplete="off">
            {/* Username */}
            <div className="space-y-1.5">
              <label htmlFor="su-user" className="block text-sm font-semibold">
                Choose a username
              </label>
              <input
                id="su-user"
                type="text"
                maxLength={24}
                autoCapitalize="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                placeholder="e.g. arjun.mehta"
              />
              <p className="text-xs text-[var(--muted)]">
                3 to 24 letters, numbers, dots, dashes or underscores.
              </p>
            </div>

            {/* Master Password */}
            <div className="space-y-2">
              <label htmlFor="su-pass" className="block text-sm font-semibold">
                Master password
              </label>
              <div className="flex gap-2">
                <input
                  id="su-pass"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="flex-1 min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  className="px-3.5 min-h-[44px] rounded-lg border border-[var(--line)] bg-[var(--raised)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: password ? `${strength.score * 100}%` : '0%',
                      backgroundColor:
                        strength.tone === 'bad'
                          ? 'var(--bad)'
                          : strength.tone === 'warn'
                            ? 'var(--brass)'
                            : 'var(--ok)',
                    }}
                  />
                </div>
                <span className="text-xs font-medium text-[var(--muted)] min-w-[48px] text-right">
                  {password ? strength.label : ''}
                </span>
              </div>
              <p className="text-xs text-[var(--muted)]">
                At least 10 characters and must not contain your username.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="su-pass2" className="block text-sm font-semibold">
                Repeat master password
              </label>
              <input
                id="su-pass2"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={password2}
                onChange={(e) => setPassword2(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
              />
            </div>

            {/* 3 Security Questions */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold">
                    Your three security questions
                  </h2>
                  <p className="text-xs text-[var(--muted)]">
                    Asked two at a time on every sign-in. Use a distinct answer for each.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQIds(pickThreeQuestions());
                    setSecAnswers(['', '', '']);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Show different questions
                </button>
              </div>

              {qIds.map((qId, idx) => (
                <div key={qId} className="space-y-1.5">
                  <label htmlFor={`su-a${idx}`} className="block text-sm font-medium">
                    <span className="font-mono-secret text-xs text-[var(--accent)] mr-2">
                      Q{idx + 1}
                    </span>
                    {QUESTION_MAP[qId]}
                  </label>
                  <input
                    id={`su-a${idx}`}
                    type="text"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={secAnswers[idx]}
                    onChange={(e) => {
                      const next = [...secAnswers] as [string, string, string];
                      next[idx] = e.target.value;
                      setSecAnswers(next);
                    }}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                  />
                </div>
              ))}
            </div>

            {/* 2 Custom Recovery Questions */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold">
                  Your two custom recovery questions
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Used only if you forget your username or master password. Do not include the answer inside the question.
                </p>
              </div>

              {[0, 1].map((idx) => (
                <div key={idx} className="space-y-2 pt-2 border-t border-[var(--line)] first:border-t-0 first:pt-0">
                  <label htmlFor={`su-rq${idx}`} className="block text-sm font-medium">
                    <span className="font-mono-secret text-xs text-[var(--brass)] mr-2">
                      R{idx + 1}
                    </span>
                    Your question
                  </label>
                  <input
                    id={`su-rq${idx}`}
                    type="text"
                    maxLength={120}
                    value={recQuestions[idx]}
                    onChange={(e) => {
                      const next = [...recQuestions] as [string, string];
                      next[idx] = e.target.value;
                      setRecQuestions(next);
                    }}
                    placeholder={
                      idx === 0
                        ? 'For example: What was written on the note in my wallet?'
                        : 'For example: What did I name my first online account?'
                    }
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                  />
                  <label htmlFor={`su-ra${idx}`} className="block text-xs font-medium text-[var(--muted)]">
                    Recovery answer (min 6 characters)
                  </label>
                  <input
                    id={`su-ra${idx}`}
                    type="text"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={recAnswers[idx]}
                    onChange={(e) => {
                      const next = [...recAnswers] as [string, string];
                      next[idx] = e.target.value;
                      setRecAnswers(next);
                    }}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                  />
                </div>
              ))}
            </div>

            {errors.length > 0 && (
              <div
                role="alert"
                className="rounded-lg bg-[var(--bad-soft)] text-[var(--bad)] p-3.5 text-sm space-y-1"
              >
                <ul className="list-disc pl-5 space-y-0.5">
                  {errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-sm hover:brightness-110 disabled:opacity-60 transition-all cursor-pointer"
            >
              {busy ? 'Encrypting and creating vault…' : 'Create my vault'}
            </button>
          </form>

          <p className="text-center text-sm text-[var(--muted)]">
            Already have a vault?{' '}
            <button
              type="button"
              onClick={() => navigate('/signin')}
              className="text-[var(--accent)] underline underline-offset-4 cursor-pointer"
            >
              Sign in
            </button>
          </p>
        </div>
      </main>
    </div>
  );
};
