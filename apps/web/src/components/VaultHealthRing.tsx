import React from 'react';

interface VaultHealthRingProps {
  total: number;
  reused: number;
  weak: number;
  old: number;
}

export const VaultHealthRing: React.FC<VaultHealthRingProps> = ({
  total,
  reused,
  weak,
  old,
}) => {
  const issues = reused + weak + old;
  const maxIssues = Math.max(1, total * 2);
  const score = total === 0 ? 100 : Math.max(15, Math.round(100 - (issues / maxIssues) * 85));

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  const strokeColor =
    score >= 85 ? 'var(--ok)' : score >= 60 ? 'var(--brass)' : 'var(--bad)';

  return (
    <div className="flex items-center gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 84 84" className="w-20 h-20 -rotate-90" aria-hidden="true">
          <circle
            cx="42"
            cy="42"
            r={radius}
            fill="none"
            stroke="var(--line)"
            strokeWidth="7"
          />
          <circle
            cx="42"
            cy="42"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-all duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display font-bold text-lg leading-none">{score}%</span>
          <span className="text-[10px] uppercase tracking-wider text-[var(--muted)]">Health</span>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <h3 className="font-display font-semibold text-sm text-[var(--ink)]">
          Vault Health
        </h3>
        {total === 0 ? (
          <p className="text-xs text-[var(--muted)]">
            Add your first entry to begin auditing password strength and age.
          </p>
        ) : issues === 0 ? (
          <p className="text-xs text-[var(--ok)] font-medium">
            All {total} {total === 1 ? 'entry' : 'entries'} use strong, unique, recent passwords.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {reused > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--brass-soft)] text-[var(--brass)] font-medium">
                {reused} reused
              </span>
            )}
            {weak > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--bad-soft)] text-[var(--bad)] font-medium">
                {weak} weak
              </span>
            )}
            {old > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--brass-soft)] text-[var(--brass)] font-medium">
                {old} &gt; 6 months
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
