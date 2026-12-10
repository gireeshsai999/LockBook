import React from 'react';
import { KeyRound, Lock, ShieldCheck, Server } from 'lucide-react';
import { Navbar } from '../components/Navbar';

export const SecurityPage: React.FC = () => (
  <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
    <Navbar />
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="space-y-2">
        <p className="font-mono-secret text-xs uppercase tracking-widest text-[var(--accent)]">
          Security Architecture
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold">
          How Lockbook protects your vault
        </h1>
        <p className="text-[var(--muted)]">
          Zero-knowledge client-side encryption paired with PostgreSQL-enforced rate limits.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-5">
        {[
          {
            icon: <KeyRound className="w-5 h-5 text-[var(--accent)]" />,
            title: 'PBKDF2-SHA256 + HKDF Key Separation',
            body: 'Master credentials are stretched with 300,000 PBKDF2-SHA256 iterations (600,000 for recovery). HKDF derives independent encryption and authentication keys so server proofs never reveal decryption keys.',
          },
          {
            icon: <Lock className="w-5 h-5 text-[var(--accent)]" />,
            title: 'Three-Pair Vault Key Wrapping',
            body: 'A random 32-byte vault key encrypts your entries with AES-256-GCM. Three wrapped copies (Q0+Q1, Q0+Q2, Q1+Q2) allow any two shuffled questions to unlock the vault.',
          },
          {
            icon: <Server className="w-5 h-5 text-[var(--accent-2)]" />,
            title: 'Server-Enforced Lockouts & RLS',
            body: 'Direct table access is revoked for anonymous clients. All authentication, optimistic concurrency, and exponential lockouts (5 failures → 30s, doubling up to 15 min) run inside atomic SECURITY DEFINER RPCs.',
          },
          {
            icon: <ShieldCheck className="w-5 h-5 text-[var(--brass)]" />,
            title: 'Honest Threat Model Tradeoffs',
            body: 'Security and recovery answers have lower entropy than a 20-character passphrase, and browser memory/extensions are outside our control. Offline IndexedDB unlock uses device-only limits.',
          },
        ].map((card) => (
          <div key={card.title} className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 space-y-2.5">
            {card.icon}
            <h2 className="font-display text-lg font-semibold">{card.title}</h2>
            <p className="text-sm text-[var(--muted)] leading-relaxed">{card.body}</p>
          </div>
        ))}
      </div>
    </main>
  </div>
);
