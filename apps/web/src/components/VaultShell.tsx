import React from 'react';
import { Lock, Settings, ShieldCheck, Vault, WifiOff } from 'lucide-react';
import { useRouter } from '../context/RouterContext';
import { useSession } from '../context/SessionContext';
import { LockbookLogo } from './LockbookLogo';
import { ThemeToggle } from './ThemeToggle';

export const VaultShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname, navigate } = useRouter();
  const { session, lockVault } = useSession();

  const navItems = [
    { label: 'Vault', to: '/vault', icon: <Vault className="w-4 h-4" /> },
    { label: 'Settings', to: '/settings', icon: <Settings className="w-4 h-4" /> },
    { label: 'Security', to: '/security', icon: <ShieldCheck className="w-4 h-4" /> },
  ] as const;

  return (
    <div className="min-h-screen flex text-[var(--ink)]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-[var(--line)] vault-glass p-4">
        <div className="px-2 py-2 mb-6 flex items-center justify-between">
          <LockbookLogo />
          <span className="text-[10px] font-mono-secret font-semibold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            2.0
          </span>
        </div>

        <nav className="flex-1 space-y-1.5" aria-label="Vault navigation">
          {navItems.map((item) => {
            const active = pathname === item.to;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => navigate(item.to)}
                className={`w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold shadow-[var(--focus-glow)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--raised)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-[var(--line)] space-y-3">
          <div className="px-2">
            <p className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Signed in</p>
            <p className="font-mono-secret text-sm font-medium truncate">{session?.username}</p>
          </div>
          <div className="px-2">
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={() => lockVault('Vault locked.')}
            className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm font-medium hover:border-[var(--bad)] hover:text-[var(--bad)] transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            Lock vault
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0">
        {/* Mobile Header */}
        <header className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-2 px-4 h-14 border-b border-[var(--line)] vault-glass">
          <div className="flex items-center gap-2">
            <LockbookLogo size={26} />
            <span className="text-[10px] font-mono-secret font-semibold px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
              2.0
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono-secret text-xs text-[var(--muted)] max-w-[110px] truncate">
              {session?.username}
            </span>
            <button
              type="button"
              onClick={() => lockVault('Vault locked.')}
              aria-label="Lock vault now"
              className="touch-target inline-flex items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2.5 text-xs font-medium cursor-pointer"
            >
              <Lock className="w-4 h-4" />
            </button>
          </div>
        </header>

        {session?.offline && (
          <div
            role="status"
            className="bg-[var(--brass-soft)] text-[var(--brass)] border-b border-[var(--line)] px-4 py-2.5 text-xs font-medium flex items-center gap-2"
          >
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              Offline read-only mode: showing cached vault with device-only security limits.
            </span>
          </div>
        )}

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile vault navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--line)] vault-glass safe-pb"
      >
        <div className="grid grid-cols-3 gap-1 px-2 pt-1.5">
          {navItems.map((item) => {
            const active = pathname === item.to;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => navigate(item.to)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-[var(--accent)] bg-[var(--accent-soft)]' : 'text-[var(--muted)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
