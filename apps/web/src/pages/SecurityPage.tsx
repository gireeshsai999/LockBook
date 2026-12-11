import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { VaultHealthRing } from '../components/VaultHealthRing';
import { VaultShell } from '../components/VaultShell';
import { computePasswordEntropy } from '../crypto/validation';
import { useRouter } from '../context/RouterContext';
import { useSession } from '../context/SessionContext';

export const SecurityPage: React.FC = () => {
  const { session } = useSession();
  const { navigate } = useRouter();

  if (session) {
    const entries = session.data.entries;
    const pwCounts = new Map<string, number>();
    for (const e of entries) {
      const pw = e.fields.find((f) => f.kind === 'password')?.value;
      if (pw) pwCounts.set(pw, (pwCounts.get(pw) ?? 0) + 1);
    }

    const sixMonthsMs = 180 * 24 * 60 * 60 * 1000;
    const weakEntries = entries.filter((e) => {
      const pw = e.fields.find((f) => f.kind === 'password')?.value;
      return pw ? computePasswordEntropy(pw) < 40 : false;
    });
    const reusedEntries = entries.filter((e) => {
      const pw = e.fields.find((f) => f.kind === 'password')?.value;
      return pw ? (pwCounts.get(pw) ?? 0) > 1 : false;
    });
    const oldEntries = entries.filter(
      (e) => Date.now() - new Date(e.updatedAt).getTime() > sixMonthsMs,
    );

    const overallStatus =
      weakEntries.length > 0
        ? { label: 'Needs Attention', tone: 'bad' as const }
        : reusedEntries.length > 0 || oldEntries.length > 0 || !session.hasRec
          ? { label: 'Fair Protection', tone: 'warn' as const }
          : { label: 'Protected', tone: 'ok' as const };

    return (
      <VaultShell>
        <div className="max-w-3xl space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold">Security Overview</h1>
              <p className="text-sm text-[var(--muted)] mt-1">
                Live check of your saved passwords and account protection.
              </p>
            </div>
            <span
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold"
              style={{
                backgroundColor:
                  overallStatus.tone === 'bad'
                    ? 'var(--bad-soft)'
                    : overallStatus.tone === 'warn'
                      ? 'var(--brass-soft)'
                      : 'var(--ok-soft)',
                color:
                  overallStatus.tone === 'bad'
                    ? 'var(--bad)'
                    : overallStatus.tone === 'warn'
                      ? 'var(--brass)'
                      : 'var(--ok)',
              }}
            >
              <ShieldCheck className="w-4 h-4" />
              {overallStatus.label}
            </span>
          </div>

          <VaultHealthRing
            total={entries.length}
            reused={reusedEntries.length}
            weak={weakEntries.length}
            old={oldEntries.length}
          />

          <div className="grid sm:grid-cols-2 gap-4">
            {/* Account Protection */}
            <div className="vault-card rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-base font-semibold">Account Protection</h2>
              <ul className="space-y-2.5 text-sm">
                <li className="flex items-center gap-2.5 text-[var(--ok)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Vault locked with master password</span>
                </li>
                <li className="flex items-center gap-2.5 text-[var(--ok)]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>3 shuffled security questions active</span>
                </li>
                <li
                  className="flex items-center gap-2.5"
                  style={{ color: session.hasRec ? 'var(--ok)' : 'var(--brass)' }}
                >
                  {session.hasRec ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {session.hasRec
                      ? 'Recovery questions configured'
                      : 'Recovery questions not set up'}
                  </span>
                </li>
              </ul>
            </div>

            {/* Password Audit */}
            <div className="vault-card rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-base font-semibold">Password Audit</h2>
              {entries.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">
                  No saved accounts yet. Add entries to audit password strength and reuse.
                </p>
              ) : (
                <ul className="space-y-2.5 text-sm">
                  <li
                    className="flex items-center justify-between"
                    style={{ color: weakEntries.length > 0 ? 'var(--bad)' : 'var(--ok)' }}
                  >
                    <span className="flex items-center gap-2">
                      {weakEntries.length > 0 ? (
                        <ShieldAlert className="w-4 h-4" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Weak passwords
                    </span>
                    <span className="font-mono-secret font-semibold">{weakEntries.length}</span>
                  </li>
                  <li
                    className="flex items-center justify-between"
                    style={{ color: reusedEntries.length > 0 ? 'var(--brass)' : 'var(--ok)' }}
                  >
                    <span className="flex items-center gap-2">
                      {reusedEntries.length > 0 ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Reused passwords
                    </span>
                    <span className="font-mono-secret font-semibold">{reusedEntries.length}</span>
                  </li>
                  <li
                    className="flex items-center justify-between"
                    style={{ color: oldEntries.length > 0 ? 'var(--brass)' : 'var(--ok)' }}
                  >
                    <span className="flex items-center gap-2">
                      {oldEntries.length > 0 ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Unchanged &gt; 6 months
                    </span>
                    <span className="font-mono-secret font-semibold">{oldEntries.length}</span>
                  </li>
                </ul>
              )}
            </div>
          </div>

          {/* Recommendations */}
          {(weakEntries.length > 0 || reusedEntries.length > 0 || !session.hasRec) && (
            <div className="vault-card rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-base font-semibold">Recommended Actions</h2>
              <div className="space-y-2 text-sm text-[var(--muted)]">
                {weakEntries.length > 0 && (
                  <p>
                    • Update weak passwords for{' '}
                    <span className="text-[var(--ink)] font-medium">
                      {weakEntries.map((e) => e.name).join(', ')}
                    </span>{' '}
                    using the password generator.
                  </p>
                )}
                {reusedEntries.length > 0 && (
                  <p>
                    • Replace reused passwords on{' '}
                    <span className="text-[var(--ink)] font-medium">
                      {reusedEntries.map((e) => e.name).join(', ')}
                    </span>{' '}
                    so each account has a unique password.
                  </p>
                )}
                {!session.hasRec && (
                  <p>
                    •{' '}
                    <button
                      type="button"
                      onClick={() => navigate('/settings')}
                      className="text-[var(--accent)] underline cursor-pointer"
                    >
                      Set up recovery questions
                    </button>{' '}
                    in Settings so you never lose access to your vault.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </VaultShell>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-12 space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent)]">
            Security Overview
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold">
            Built to keep your accounts private
          </h1>
          <p className="text-[var(--muted)]">
            Everything you save is encrypted in your browser before it ever touches our servers.
          </p>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          {[
            {
              icon: <Lock className="w-5 h-5 text-[var(--accent)]" />,
              title: 'Browser-Only Encryption',
              body: 'Your master password unlocks your vault locally. We never receive or store plaintext passwords.',
            },
            {
              icon: <KeyRound className="w-5 h-5 text-[var(--accent-2)]" />,
              title: 'Two-Step Verification',
              body: 'Sign-ins combine your master password with two shuffled security questions on every login.',
            },
            {
              icon: <ShieldCheck className="w-5 h-5 text-[var(--ok)]" />,
              title: 'Automatic Protection',
              body: 'Idle vaults lock after 3 minutes, copied passwords clear after 25 seconds, and failed logins are rate-limited.',
            },
          ].map((card) => (
            <div key={card.title} className="vault-card rounded-2xl p-5 space-y-2.5">
              {card.icon}
              <h2 className="font-display text-base font-semibold">{card.title}</h2>
              <p className="text-sm text-[var(--muted)]">{card.body}</p>
            </div>
          ))}
        </div>

        <div className="vault-card rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold">Check your own vault health</h2>
            <p className="text-sm text-[var(--muted)]">
              Sign in to see live password strength, reuse, and recovery status for your accounts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/signin')}
            className="btn-glow px-5 min-h-[44px] rounded-xl text-sm font-semibold cursor-pointer"
          >
            Sign in to check
          </button>
        </div>
      </main>
    </div>
  );
};
