import React from 'react';

export const LockbookLogo: React.FC<{ size?: number; showText?: boolean }> = ({
  size = 30,
  showText = true,
}) => (
  <span className="inline-flex items-center gap-2.5 select-none">
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="2" y="2" width="28" height="28" rx="7" fill="var(--accent)" />
      <rect x="8.5" y="14" width="15" height="10.5" rx="2.2" fill="var(--accent-ink)" />
      <path
        d="M11.5 14v-3a4.5 4.5 0 0 1 9 0v3"
        fill="none"
        stroke="var(--accent-ink)"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <circle cx="16" cy="19.2" r="1.8" fill="var(--accent)" />
    </svg>
    {showText && (
      <span className="font-display font-bold text-lg tracking-tight text-[var(--ink)]">
        Lockbook
      </span>
    )}
  </span>
);
