# Lockbook — Midnight Password & PIN Vault

Lockbook is a production-grade, zero-knowledge password and PIN vault website built with React, TypeScript, Tailwind CSS, Radix UI, Framer Motion, Web Crypto API, and Supabase PostgreSQL (`SECURITY DEFINER` RPCs).

## Key Features

- **Browser-Only Encryption**: All vault entries (passwords, Transaction PINs, UPI PINs, ATM PINs, Net Banking PINs, and paired logins) are encrypted in the browser with **AES-256-GCM** using a random 32-byte vault key before leaving your device.
- **Four-Layer Protection**:
  1. Master password (min 10 chars, entropy ≥ 55, username exclusion).
  2. Three security questions from a 16-question bank.
  3. Two shuffled security questions per sign-in (3 independent key wraps: `01`, `02`, `12`).
  4. Two custom recovery questions (600,000 PBKDF2 iterations, 3 attempts per 8 hours).
- **Server-Enforced Lockouts & RLS**: Direct table access is revoked for `anon`/`authenticated`. All login, re-authentication, recovery, and optimistic-concurrency saves run through atomic PostgreSQL `SECURITY DEFINER` RPCs with row locking (`FOR UPDATE`).
- **Vault Health & UX**: Reused/weak/6-month-old password auditing, health ring chart, `Ctrl/Cmd + K` command palette, 25-second clipboard auto-clear, 3-minute inactivity auto-lock, and read-only IndexedDB offline access.

## Repository Structure

```text
LockBook/
├── apps/web/                 # Vite + React + TypeScript website
│   ├── src/crypto/           # PBKDF2 + HKDF + AES-256-GCM + validation + Vitest tests
│   ├── src/services/         # Supabase RPC client, optimistic sync, IndexedDB offline cache
│   ├── src/pages/            # /, /signin, /signup, /recover, /vault, /settings, /security, /privacy
│   ├── src/components/       # VaultShell, EntryWizardModal, CommandPalette, VaultHealthRing
│   └── e2e/                  # Playwright E2E & cross-device lockout tests
├── supabase/
│   ├── migrations/           # 001_initial_schema.sql (RLS + SECURITY DEFINER RPCs)
│   └── tests/                # SQL security & rate-limit tests
├── docs/
│   ├── architecture.md
│   ├── security.md
│   └── deployment.md
├── .github/workflows/ci.yml
├── .env.example
└── vercel.json
```

## Local Development

1. Copy `.env.example` to `.env` at the repository root and fill in your Supabase URL and Anon Key:
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```
2. Install dependencies and run the dev server:
   ```bash
   cd apps/web
   npm install
   npm run dev
   ```
3. Run checks:
   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

## Important Security Tradeoffs

1. **Password Fingerprint Exposure & Offline Guessing**: To support Step-1 password verification before asking security questions (`login_step1`), the server stores a SHA-256 hash of the HKDF-derived password verifier (`pv_hash`). If the PostgreSQL database were leaked, an attacker could perform offline dictionary/brute-force guessing against `pv_hash` (mitigated by 300,000 PBKDF2-SHA256 iterations).
2. **Security & Recovery Answer Entropy**: Human-memorizable security and recovery answers typically have lower entropy than a high-entropy random passphrase. Lockbook mitigates this by normalizing answers, requiring minimum lengths, rotating pairs on every sign-in, and enforcing strict server-side rate limits (5 failures → exponential lockout up to 15 min; recovery → 3 attempts per 8 hours).
3. **Browser-Based Security Limitations**: Once unlocked, the 32-byte vault key and decrypted entries reside in browser JavaScript memory until the 3-minute inactivity lock or tab close. Malicious browser extensions, compromised OS environments, or XSS vulnerabilities can inspect active memory. Lockbook mitigates XSS with strict React escaping and a strict Content Security Policy in `vercel.json`.
4. **Offline Read-Only Mode**: When offline, Lockbook unlocks the encrypted vault cached in IndexedDB. Offline failed-attempt lockouts are enforced locally in IndexedDB and are **device-only** (not synchronized across devices until online).

See [docs/security.md](docs/security.md) and [docs/deployment.md](docs/deployment.md) for full details.
