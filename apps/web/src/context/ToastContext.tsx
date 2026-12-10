import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import * as ToastPrimitive from '@radix-ui/react-toast';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';

interface ToastItem {
  id: string;
  message: string;
  tone: 'default' | 'warn';
}

interface ToastContextValue {
  showToast: (message: string, tone?: 'default' | 'warn') => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timerMap = useRef<Map<string, number>>(new Map());

  const showToast = useCallback((message: string, tone: 'default' | 'warn' = 'default') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    const t = window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
      timerMap.current.delete(id);
    }, 3600);
    timerMap.current.set(id, t);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      <ToastPrimitive.Provider swipeDirection="down">
        {children}
        {toasts.map((t) => (
          <ToastPrimitive.Root
            key={t.id}
            open
            onOpenChange={(open) => {
              if (!open) setToasts((prev) => prev.filter((item) => item.id !== t.id));
            }}
            className="vault-glass fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 px-4 py-3 rounded-lg border border-[var(--line)] shadow-xl max-w-[calc(100vw-32px)]"
          >
            {t.tone === 'warn' ? (
              <AlertTriangle className="w-4 h-4 text-[var(--brass)] shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
            )}
            <ToastPrimitive.Description className="text-sm font-medium text-[var(--ink)]">
              {t.message}
            </ToastPrimitive.Description>
            <ToastPrimitive.Close
              aria-label="Dismiss notification"
              className="p-1 text-[var(--muted)] hover:text-[var(--ink)] rounded"
            >
              <X className="w-4 h-4" />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        ))}
        <ToastPrimitive.Viewport className="fixed bottom-0 left-0 right-0 z-[90] pointer-events-none" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
