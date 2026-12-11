import React from 'react';
import { CheckCircle2, Download, Smartphone, X } from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall';

export const InstallAppBanner: React.FC<{ alwaysShowInSettings?: boolean }> = ({
  alwaysShowInSettings = false,
}) => {
  const { canPrompt, isInstalled, dismissed, promptInstall, dismissPrompt } = usePwaInstall();

  if (isInstalled) {
    if (!alwaysShowInSettings) return null;
    return (
      <div className="vault-card rounded-2xl p-4 flex items-center gap-3 text-sm text-[var(--ok)]">
        <CheckCircle2 className="w-5 h-5 shrink-0" />
        <div>
          <p className="font-semibold">LockBook App Installed</p>
          <p className="text-xs text-[var(--muted)]">
            Running in standalone app mode on this device.
          </p>
        </div>
      </div>
    );
  }

  if (!alwaysShowInSettings && (dismissed || !canPrompt)) {
    return null;
  }

  return (
    <div className="vault-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <Smartphone className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h3 className="font-display font-semibold text-sm">Install LockBook App</h3>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            {canPrompt
              ? 'Add LockBook to your home screen for quick standalone access.'
              : 'On Android Chrome, tap the menu (⋮) and choose “Install app” or “Add to Home screen”.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {canPrompt && (
          <button
            type="button"
            onClick={() => void promptInstall()}
            className="btn-glow inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Install
          </button>
        )}
        {!alwaysShowInSettings && (
          <button
            type="button"
            onClick={dismissPrompt}
            aria-label="Dismiss install prompt"
            className="touch-target inline-flex items-center justify-center rounded-xl text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
