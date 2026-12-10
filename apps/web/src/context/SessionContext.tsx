import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { logoutSession } from '../services/authService';
import { saveVaultWithConcurrency } from '../services/vaultSync';
import type { SessionState, VaultData } from '../types/vault';
import { useRouter } from './RouterContext';

const INACTIVITY_MS = 3 * 60 * 1000; // 3 minutes

interface SessionContextValue {
  session: SessionState | null;
  lockNotice: string;
  setLockNotice: (msg: string) => void;
  startSession: (next: SessionState) => void;
  updateSession: (updater: (prev: SessionState) => SessionState) => void;
  saveVaultData: (nextData: VaultData) => Promise<void>;
  lockVault: (reason?: string) => void;
  justUnlocked: boolean;
  clearJustUnlocked: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<SessionState | null>(null);
  const [lockNotice, setLockNotice] = useState<string>('');
  const [justUnlocked, setJustUnlocked] = useState(false);
  const idleTimerRef = useRef<number | null>(null);
  const { navigate } = useRouter();

  const lockVault = useCallback(
    (reason = 'Vault locked.') => {
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      setSession((prev) => {
        if (prev?.sessionToken) {
          void logoutSession(prev.sessionToken);
        }
        return null;
      });
      setLockNotice(reason);
      navigate('/signin', { replace: true });
    },
    [navigate],
  );

  const bumpInactivity = useCallback(() => {
    if (!session) return;
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      lockVault('Locked after 3 minutes without activity.');
    }, INACTIVITY_MS);
  }, [session, lockVault]);

  useEffect(() => {
    if (!session) {
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      return;
    }
    bumpInactivity();
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    const handler = () => bumpInactivity();
    events.forEach((ev) => window.addEventListener(ev, handler, { passive: true, capture: true }));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handler, { capture: true }));
    };
  }, [session, bumpInactivity]);

  const startSession = useCallback((next: SessionState) => {
    setLockNotice('');
    setSession(next);
    setJustUnlocked(true);
  }, []);

  const updateSession = useCallback((updater: (prev: SessionState) => SessionState) => {
    setSession((prev) => (prev ? updater(prev) : null));
  }, []);

  const saveVaultData = useCallback(
    async (nextData: VaultData) => {
      if (!session) throw new Error('No active session');
      if (session.offline) {
        throw new Error('Vault is in read-only offline mode. Reconnect to save changes.');
      }
      const { version, data, vault } = await saveVaultWithConcurrency(session, nextData);
      setSession((prev) =>
        prev ? { ...prev, data, sealedVault: vault, vaultVersion: version } : null,
      );
    },
    [session],
  );

  const clearJustUnlocked = useCallback(() => setJustUnlocked(false), []);

  return (
    <SessionContext.Provider
      value={{
        session,
        lockNotice,
        setLockNotice,
        startSession,
        updateSession,
        saveVaultData,
        lockVault,
        justUnlocked,
        clearJustUnlocked,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
};

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
