import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { SecretInput } from '../components/SecretInput';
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
        'Vault created! Sign in with your username, master password, and two security questions.',
      );
      navigate(`/signin?u=${encodeURIComponent(trimmedUser)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong while creating your vault.';
      setErrors([
        msg === 'SUPABASE_NOT_CONFIGURED'
          ? 'Supabase environment variables are not configured in apps/web/.env.local.'
          : msg,
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="vault-card rounded-2xl p-6 sm:p-8 space-y-6"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              Create Your Vault
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">
              Welcome to LockBook 2.0
            </h1>
            <p className="text-sm text-[var(--muted)]">
              Set up one master password, three security questions, and two backup recovery questions.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6" noValidate autoComplete="off">
            {/* Username */}
            <div className="space-y-1.5">
              <label htmlFor="su-user" className="block text-sm font-semibold">
                Username
              </label>
              <input
                id="su-user"
                type="text"
                maxLength={24}
                autoCapitalize="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus-glow)] transition-all"
                placeholder="e.g. alex.morgan"
              />
              <p className="text-xs text-[var(--muted)]">
                3 to 24 characters (letters, numbers, dots, dashes, or underscores).
              </p>
            </div>

            {/* Master Password */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="su-pass" className="block text-sm font-semibold">
                  Master password
                </label>
                <SecretInput
                  id="su-pass"
                  label="master password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 10 characters"
                />
                <div className="flex items-center gap-2.5">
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
                  <span
                    className="text-xs font-semibold min-w-[44px] text-right"
                    style={{
                      color:
                        strength.tone === 'bad'
                          ? 'var(--bad)'
                          : strength.tone === 'warn'
                            ? 'var(--brass)'
                            : 'var(--ok)',
                    }}
                  >
                    {password ? strength.label : ''}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="su-pass2" className="block text-sm font-semibold">
                  Confirm password
                </label>
                <SecretInput
                  id="su-pass2"
                  label="confirm password"
                  autoComplete="new-password"
                  value={password2}
                  onChange={(e) => setPassword2(e.target.value)}
                  placeholder="Re-enter password"
                />
              </div>
            </div>

            {/* 3 Security Questions */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/50 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold">
                    Security questions
                  </h2>
                  <p className="text-xs text-[var(--muted)]">
                    We&apos;ll ask two of these when you sign in. Use a unique answer for each.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQIds(pickThreeQuestions());
                    setSecAnswers(['', '', '']);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs font-medium hover:border-[var(--accent)] transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Shuffle questions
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
                  <SecretInput
                    id={`su-a${idx}`}
                    label={`security answer ${idx + 1}`}
                    mono={false}
                    autoCapitalize="off"
                    spellCheck={false}
                    value={secAnswers[idx]}
                    onChange={(e) => {
                      const next = [...secAnswers] as [string, string, string];
                      next[idx] = e.target.value;
                      setSecAnswers(next);
                    }}
                    placeholder="Your secret answer"
                  />
                </div>
              ))}
            </div>

            {/* 2 Custom Recovery Questions */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/50 p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold">
                  Recovery questions
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Write two personal questions in case you ever forget your username or password.
                </p>
              </div>

              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="space-y-2.5 pt-3 border-t border-[var(--line)] first:border-t-0 first:pt-0"
                >
                  <label htmlFor={`su-rq${idx}`} className="block text-sm font-medium">
                    <span className="font-mono-secret text-xs text-[var(--accent-2)] mr-2">
                      R{idx + 1}
                    </span>
                    Custom question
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
                        ? 'e.g. What was written inside my first notebook?'
                        : 'e.g. What did I name my first online account?'
                    }
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus-glow)] transition-all"
                  />
                  <label
                    htmlFor={`su-ra${idx}`}
                    className="block text-xs font-medium text-[var(--muted)]"
                  >
                    Recovery answer (min 6 characters)
                  </label>
                  <SecretInput
                    id={`su-ra${idx}`}
                    label={`recovery answer ${idx + 1}`}
                    mono={false}
                    autoCapitalize="off"
                    spellCheck={false}
                    value={recAnswers[idx]}
                    onChange={(e) => {
                      const next = [...recAnswers] as [string, string];
                      next[idx] = e.target.value;
                      setRecAnswers(next);
                    }}
                    placeholder="Hidden answer"
                  />
                </div>
              ))}
            </div>

            {errors.length > 0 && (
              <div
                role="alert"
                className="rounded-xl bg-[var(--bad-soft)] text-[var(--bad)] p-3.5 text-sm space-y-1"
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
              className="btn-glow w-full min-h-[48px] rounded-xl font-semibold text-sm disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Creating your vault…' : 'Create my vault'}
            </button>
          </form>

          <p className="text-center text-sm text-[var(--muted)]">
            Already have a vault?{' '}
            <button
              type="button"
              onClick={() => navigate('/signin')}
              className="text-[var(--accent)] font-medium hover:underline underline-offset-4 cursor-pointer"
            >
              Sign in
            </button>
          </p>
        </motion.div>
      </main>
    </div>
  );
};
