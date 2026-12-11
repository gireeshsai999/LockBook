import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, ArrowLeft, KeyRound, Lock, Upload, X } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { SecretInput } from '../components/SecretInput';
import { QUESTION_MAP } from '../crypto/constants';
import { normalizeAnswer } from '../crypto/utils';
import { parseAndValidateBackup } from '../crypto/validation';
import {
  formatLockDuration,
  loginStep1,
  loginStep2,
  offlineUnlockStep1,
  offlineUnlockStep2,
  preloginCheck,
  restoreBackupToAccount,
  type Step1Challenge,
} from '../services/authService';
import { useRouter } from '../context/RouterContext';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';

export const SigninPage: React.FC = () => {
  const { navigate } = useRouter();
  const { startSession, lockNotice, setLockNotice } = useSession();
  const { showToast } = useToast();

  const [step, setStep] = useState<'creds' | 'qs'>('creds');
  const [username, setUsername] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('u') ?? '';
  });
  const [password, setPassword] = useState('');
  const [userErr, setUserErr] = useState('');
  const [passErr, setPassErr] = useState('');
  const [bannerErr, setBannerErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [challenge, setChallenge] = useState<Step1Challenge | null>(null);
  const [isOfflineFlow, setIsOfflineFlow] = useState(false);
  const [ans0, setAns0] = useState('');
  const [ans1, setAns1] = useState('');

  // Restore modal state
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

  const handleStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserErr('');
    setPassErr('');
    setBannerErr('');
    setLockNotice('');

    const u = username.trim();
    if (!u) {
      setUserErr('Enter your username.');
      return;
    }
    if (!password) {
      setPassErr('Enter your master password.');
      return;
    }

    setBusy(true);
    try {
      let offlineMode = !navigator.onLine;
      let res;

      if (!offlineMode) {
        try {
          const pre = await preloginCheck(u);
          if (!pre.exists) {
            setUserErr(`No account named "${u}" was found.`);
            return;
          }
          res = await loginStep1(u, password, pre);
        } catch (netErr) {
          const msg = netErr instanceof Error ? netErr.message : '';
          if (msg === 'SUPABASE_NOT_CONFIGURED' || msg.includes('Failed to fetch') || !navigator.onLine) {
            offlineMode = true;
          } else {
            throw netErr;
          }
        }
      }

      if (offlineMode) {
        res = await offlineUnlockStep1(u, password);
        if (res.reason === 'NOT_FOUND') {
          setUserErr('Offline mode: no cached vault found on this device for that username.');
          return;
        }
      }

      if (!res || !res.ok || !res.challenge) {
        if (res?.reason === 'LOCKED' && res.retry_after_seconds) {
          setBannerErr(`Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds)}.`);
        } else if (res?.reason === 'BAD_PASSWORD') {
          const left = res.attempts_left ?? 0;
          setPassErr(
            `Incorrect password. ${left} attempt${left === 1 ? '' : 's'} remaining before temporary lock.`,
          );
        } else {
          setBannerErr('Unable to verify credentials. Please try again.');
        }
        return;
      }

      setIsOfflineFlow(offlineMode);
      setChallenge(res.challenge);
      setAns0('');
      setAns1('');
      setStep('qs');
    } catch (err) {
      setBannerErr(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setBannerErr('');

    const a0 = normalizeAnswer(ans0);
    const a1 = normalizeAnswer(ans1);
    if (!a0 || !a1) {
      setBannerErr('Please answer both security questions.');
      return;
    }

    setBusy(true);
    try {
      const res = isOfflineFlow
        ? await offlineUnlockStep2(challenge, password, a0, a1)
        : await loginStep2(challenge, password, a0, a1);

      if (res.ok && res.session) {
        startSession(res.session);
        navigate('/vault', { replace: true });
        return;
      }

      if (res.reason === 'LOCKED' && res.retry_after_seconds) {
        setStep('creds');
        setChallenge(null);
        setBannerErr(`Too many wrong attempts. Try again in ${formatLockDuration(res.retry_after_seconds)}.`);
        return;
      }

      if (res.next_challenge) {
        setChallenge({
          ...challenge,
          ...res.next_challenge,
        });
        setAns0('');
        setAns1('');
        setBannerErr(
          'One or both answers did not match. Try again with these new questions.',
        );
        return;
      }

      setStep('creds');
      setChallenge(null);
      setBannerErr('Session challenge expired. Please sign in again.');
    } catch (err) {
      setBannerErr(err instanceof Error ? err.message : 'Could not unlock vault.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setRestoreErr('');
    if (!parsedBackupQ) {
      setRestoreErr('Paste a valid Lockbook encrypted backup.');
      return;
    }
    if (!restorePw || restoreAns.some((a) => normalizeAnswer(a).length < 3)) {
      setRestoreErr('Enter your master password and all three security answers.');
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
      setUsername(restoredUser);
      setLockNotice('Backup restored. Sign in with your master password and security answers.');
      showToast('Backup restored');
    } catch (err) {
      setRestoreErr(err instanceof Error ? err.message : 'Could not restore backup.');
    } finally {
      setRestoreBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-md w-full mx-auto px-4 sm:px-6 py-10 sm:py-16">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="vault-card rounded-2xl p-6 sm:p-8 space-y-6"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              {step === 'creds' ? 'Step 1 of 2' : 'Step 2 of 2'}
            </div>
            <h1 className="font-display text-2xl font-bold">
              {step === 'creds' ? 'Unlock your vault' : 'Verify your identity'}
            </h1>
            <p className="text-xs text-[var(--muted)]">
              {step === 'creds'
                ? 'Enter your username and master password to continue.'
                : 'Answer two security questions to unlock your encrypted vault.'}
            </p>
          </div>

          {lockNotice && (
            <div
              role="status"
              className="rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] p-3 text-sm font-medium"
            >
              {lockNotice}
            </div>
          )}

          {isOfflineFlow && step === 'qs' && (
            <div
              role="status"
              className="rounded-xl bg-[var(--brass-soft)] text-[var(--brass)] p-3 text-xs flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Offline read-only mode: unlocking cached vault with device-only security limits.
              </span>
            </div>
          )}

          {bannerErr && (
            <div
              role="alert"
              className="rounded-xl bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-sm font-medium"
            >
              {bannerErr}
            </div>
          )}

          {step === 'creds' ? (
            <form onSubmit={handleStep1} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="in-user" className="block text-sm font-semibold">
                  Username
                </label>
                <input
                  id="in-user"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-invalid={Boolean(userErr)}
                  aria-describedby={userErr ? 'in-user-err' : undefined}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setUserErr('');
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus-glow)] transition-all ${
                    userErr ? 'border-[var(--bad)]' : 'border-[var(--line)]'
                  }`}
                />
                {userErr && (
                  <p id="in-user-err" role="alert" className="text-xs font-medium text-[var(--bad)]">
                    {userErr}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="in-pass" className="block text-sm font-semibold">
                  Master password
                </label>
                <SecretInput
                  id="in-pass"
                  label="master password"
                  autoComplete="current-password"
                  error={passErr}
                  aria-invalid={Boolean(passErr)}
                  aria-describedby={passErr ? 'in-pass-err' : undefined}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setPassErr('');
                  }}
                />
                {passErr && (
                  <p id="in-pass-err" role="alert" className="text-xs font-medium text-[var(--bad)]">
                    {passErr}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={busy}
                className="btn-glow w-full min-h-[48px] rounded-xl font-semibold text-sm disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Checking…' : 'Continue'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleStep2} className="space-y-4" noValidate autoComplete="off">
              {challenge?.question_ids.map((qId, idx) => (
                <div key={qId} className="space-y-1.5">
                  <label htmlFor={`qa-${idx}`} className="block text-sm font-medium">
                    {QUESTION_MAP[qId]}
                  </label>
                  <SecretInput
                    id={`qa-${idx}`}
                    label={`security answer ${idx + 1}`}
                    mono={false}
                    autoCapitalize="off"
                    spellCheck={false}
                    value={idx === 0 ? ans0 : ans1}
                    onChange={(e) => (idx === 0 ? setAns0(e.target.value) : setAns1(e.target.value))}
                    placeholder="Hidden answer"
                  />
                </div>
              ))}

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setStep('creds');
                    setChallenge(null);
                    setBannerErr('');
                  }}
                  className="px-4 min-h-[46px] rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="btn-glow flex-1 min-h-[46px] rounded-xl font-semibold text-sm disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Unlocking…' : 'Unlock vault'}
                </button>
              </div>
            </form>
          )}

          <div className="pt-4 border-t border-[var(--line)] space-y-2 text-xs text-[var(--muted)]">
            <button
              type="button"
              onClick={() => navigate('/recover')}
              className="inline-flex items-center gap-1.5 text-[var(--accent)] hover:underline cursor-pointer min-h-[36px]"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Forgot username or password?
            </button>
            <div>
              Have an encrypted backup?{' '}
              <button
                type="button"
                onClick={() => setRestoreOpen(true)}
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Restore it here
              </button>
            </div>
          </div>
        </motion.div>
      </main>

      <Dialog.Root open={restoreOpen} onOpenChange={setRestoreOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
          <Dialog.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(560px,calc(100vw-24px))] max-h-[90vh] overflow-y-auto rounded-2xl vault-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <Dialog.Title className="font-display text-xl font-bold">
                Restore from encrypted backup
              </Dialog.Title>
              <Dialog.Close
                aria-label="Close restore dialog"
                className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </Dialog.Close>
            </div>
            <Dialog.Description className="text-xs text-[var(--muted)]">
              Paste your encrypted backup text, then enter your master password and security answers to verify and restore it.
            </Dialog.Description>
            <form onSubmit={handleRestore} className="space-y-3.5">
              <textarea
                value={backupText}
                onChange={(e) => setBackupText(e.target.value)}
                rows={4}
                spellCheck={false}
                placeholder="Paste backup text here…"
                className="w-full p-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-xs focus:outline-none focus:border-[var(--accent)]"
              />
              {parsedBackupQ && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Master password</label>
                    <SecretInput
                      label="master password"
                      value={restorePw}
                      onChange={(e) => setRestorePw(e.target.value)}
                    />
                  </div>
                  {parsedBackupQ.map((qId, idx) => (
                    <div key={qId} className="space-y-1">
                      <label className="text-xs font-medium">{QUESTION_MAP[qId]}</label>
                      <SecretInput
                        label={`security answer ${idx + 1}`}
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
                  {restoreBusy ? 'Restoring…' : 'Restore vault'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};
