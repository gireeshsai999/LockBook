import React from 'react';
import { Navbar } from '../components/Navbar';

export const PrivacyPage: React.FC = () => (
  <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
    <Navbar />
    <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-12 space-y-6">
      <div className="space-y-2">
        <p className="font-mono-secret text-xs uppercase tracking-widest text-[var(--accent)]">
          Privacy Policy
        </p>
        <h1 className="font-display text-3xl font-bold">Zero-knowledge by design</h1>
      </div>

      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 space-y-4 text-sm text-[var(--muted)] leading-relaxed">
        <p>
          <strong className="text-[var(--ink)]">1. No plaintext secrets on our servers.</strong>{' '}
          All vault entries, passwords, PINs, security answers, and recovery answers are encrypted in your browser before transmission. Our database stores only ciphertext and one-way cryptographic hashes.
        </p>
        <p>
          <strong className="text-[var(--ink)]">2. Local browser storage &amp; IndexedDB.</strong>{' '}
          To support read-only offline access, Lockbook caches your encrypted vault record in IndexedDB. Plaintext secrets are never written to localStorage, IndexedDB, or analytics.
        </p>
        <p>
          <strong className="text-[var(--ink)]">3. No third-party tracking.</strong>{' '}
          Lockbook includes no advertising pixels, behavioral analytics, or third-party session recorders.
        </p>
      </div>
    </main>
  </div>
);
