import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export interface SecretInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  error?: string;
  mono?: boolean;
  defaultVisible?: boolean;
}

/**
 * Masked credential input with an accessible Show/Hide eye toggle.
 * Always defaults to hidden (type="password") and preserves value on toggle.
 */
export const SecretInput: React.FC<SecretInputProps> = ({
  label,
  error,
  mono = true,
  defaultVisible = false,
  className = '',
  id,
  ...props
}) => {
  const [visible, setVisible] = useState(defaultVisible);
  const toggleLabel = visible
    ? `Hide ${label || 'input'}`
    : `Show ${label || 'input'}`;

  return (
    <div className="relative flex items-center">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        className={`w-full min-h-[44px] pl-3.5 pr-12 rounded-xl border bg-[var(--raised)] text-sm transition-all duration-150 focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus-glow)] ${
          mono ? 'font-mono-secret' : ''
        } ${
          error
            ? 'border-[var(--bad)] focus:border-[var(--bad)]'
            : 'border-[var(--line)]'
        } ${className}`}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={toggleLabel}
        aria-pressed={visible}
        title={toggleLabel}
        className="absolute right-1.5 inline-flex items-center justify-center w-9 h-9 rounded-lg text-[var(--muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
};
