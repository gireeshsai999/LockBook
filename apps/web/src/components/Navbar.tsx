import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useRouter } from '../context/RouterContext';
import { LockbookLogo } from './LockbookLogo';
import { ThemeToggle } from './ThemeToggle';

export const Navbar: React.FC = () => {
  const { pathname, navigate } = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems = [
    { label: 'Security', to: '/security' },
    { label: 'Privacy', to: '/privacy' },
    { label: 'Recover', to: '/recover' },
  ] as const;

  const go = (to: string) => {
    setMenuOpen(false);
    navigate(to);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] vault-glass">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => go('/')}
          className="touch-target inline-flex items-center rounded-lg cursor-pointer"
          aria-label="Lockbook home"
        >
          <LockbookLogo />
        </button>

        <nav className="hidden md:flex items-center gap-1" aria-label="Primary">
          {navItems.map((item) => (
            <button
              key={item.to}
              type="button"
              onClick={() => go(item.to)}
              className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer min-h-[44px] ${
                pathname === item.to
                  ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          <ThemeToggle compact />
          <button
            type="button"
            onClick={() => go('/signin')}
            className="px-4 min-h-[44px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium hover:border-[var(--muted)] transition-colors cursor-pointer"
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => go('/signup')}
            className="px-4 min-h-[44px] rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold hover:brightness-110 transition-all cursor-pointer"
          >
            Create vault
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="md:hidden touch-target inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] cursor-pointer"
        >
          {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {menuOpen && (
        <div className="md:hidden border-t border-[var(--line)] bg-[var(--surface)] px-4 py-4 space-y-2">
          {navItems.map((item) => (
            <button
              key={item.to}
              type="button"
              onClick={() => go(item.to)}
              className="w-full text-left px-3 min-h-[44px] rounded-lg text-sm font-medium text-[var(--ink)] hover:bg-[var(--accent-soft)] cursor-pointer"
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 flex items-center justify-between border-t border-[var(--line)]">
            <span className="text-xs text-[var(--muted)]">Theme</span>
            <ThemeToggle />
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              type="button"
              onClick={() => go('/signin')}
              className="min-h-[44px] rounded-lg border border-[var(--line)] text-sm font-medium cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => go('/signup')}
              className="min-h-[44px] rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold cursor-pointer"
            >
              Create vault
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
