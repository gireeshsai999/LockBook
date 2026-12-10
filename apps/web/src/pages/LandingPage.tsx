import React from 'react';
import { motion } from 'framer-motion';
import * as Accordion from '@radix-ui/react-accordion';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  CreditCard,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { VaultDoorAnimation } from '../components/VaultDoorAnimation';
import { LockbookLogo } from '../components/LockbookLogo';
import { useRouter } from '../context/RouterContext';

const LAYERS = [
  {
    num: '01',
    title: 'One master password',
    desc: 'Never stored in plaintext. Derived with 300,000 PBKDF2-SHA256 iterations and HKDF domain separation.',
  },
  {
    num: '02',
    title: 'Three security questions',
    desc: 'Chosen from a 16-question bank at signup. Three independent AES-256-GCM key wraps protect your vault key.',
  },
  {
    num: '03',
    title: 'Two shuffled questions per sign-in',
    desc: 'The server picks a fresh pair on every attempt, so observing one sign-in is never enough to unlock.',
  },
  {
    num: '04',
    title: 'Two custom recovery questions',
    desc: 'Derived at 600,000 iterations for forgotten usernames or passwords. Strictly limited to 3 tries per 8 hours.',
  },
];

const FAQS = [
  {
    q: 'Can Lockbook or Supabase ever see my passwords or PINs?',
    a: 'No. Every entry is encrypted in your browser with AES-256-GCM using a random 32-byte vault key before it ever leaves your device. The server only stores ciphertext and one-way authentication hashes.',
  },
  {
    q: 'Why does Lockbook store Transaction, UPI, ATM, and Net Banking PINs together?',
    a: 'Financial accounts rarely have just one password. Lockbook groups the primary login alongside single PINs and paired secondary credentials so you never have to scatter bank details across notes.',
  },
  {
    q: 'What happens if someone guesses my password repeatedly on another phone?',
    a: 'Failed attempts are counted atomically in PostgreSQL. Five failures trigger a 30-second lockout across all devices, doubling on every subsequent failure up to 15 minutes.',
  },
  {
    q: 'Does Lockbook work if I lose internet connectivity?',
    a: 'Yes, in read-only mode. Your encrypted vault record is cached in IndexedDB so you can unlock and read credentials offline, with a clear notice that offline limits are device-only.',
  },
];

export const LandingPage: React.FC = () => {
  const { navigate } = useRouter();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      <Navbar />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-[var(--line)]">
          <div
            className="pointer-events-none absolute -top-32 right-0 w-[480px] h-[480px] rounded-full blur-3xl opacity-40"
            style={{ background: 'radial-gradient(circle, var(--violet-glow), transparent 70%)' }}
          />
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs font-medium text-[var(--accent)]">
                <ShieldCheck className="w-3.5 h-3.5" />
                Zero-Knowledge Browser Encryption · AES-256-GCM
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-tight text-[var(--ink)]">
                Every login, PIN, and banking secret—locked in one midnight vault.
              </h1>

              <p className="text-base sm:text-lg text-[var(--muted)] max-w-2xl">
                Remember one master password. Lockbook encrypts your credentials, Transaction PINs,
                UPI PINs, ATM PINs, and paired net-banking logins inside your browser before syncing.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => navigate('/signup')}
                  className="inline-flex items-center gap-2 px-6 min-h-[48px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-sm hover:brightness-110 transition-all cursor-pointer"
                >
                  Create your vault
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/signin')}
                  className="inline-flex items-center gap-2 px-6 min-h-[48px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] font-medium text-sm hover:border-[var(--muted)] transition-colors cursor-pointer"
                >
                  Sign in to vault
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col items-center justify-center">
              <div className="p-8 rounded-2xl border border-[var(--line)] vault-glass shadow-2xl flex flex-col items-center gap-4">
                <VaultDoorAnimation size={210} />
                <div className="text-center space-y-1">
                  <p className="font-mono-secret text-xs text-[var(--accent)] uppercase tracking-widest">
                    Client-Side Sealed
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    PBKDF2-SHA256 (300k) · HKDF · AES-256-GCM
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Four Layers of Protection */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
          <div className="max-w-2xl space-y-2 mb-10">
            <p className="font-mono-secret text-xs uppercase tracking-widest text-[var(--accent)]">
              Defense in Depth
            </p>
            <h2 className="font-display text-3xl font-bold">
              Four layers protecting your vault key
            </h2>
            <p className="text-[var(--muted)]">
              Your 32-byte vault encryption key is never stored in plaintext and never leaves your browser.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {LAYERS.map((layer, idx) => (
              <motion.div
                key={layer.num}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.35, delay: idx * 0.08 }}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 flex flex-col gap-3"
              >
                <span className="font-mono-secret text-xs font-semibold text-[var(--accent)]">
                  LAYER {layer.num}
                </span>
                <h3 className="font-display text-lg font-semibold">{layer.title}</h3>
                <p className="text-sm text-[var(--muted)] leading-relaxed">{layer.desc}</p>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Feature Showcase */}
        <section className="border-y border-[var(--line)] bg-[var(--surface)]/60">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
            <div className="max-w-2xl space-y-2 mb-10">
              <p className="font-mono-secret text-xs uppercase tracking-widest text-[var(--accent)]">
                Built for Real Credentials
              </p>
              <h2 className="font-display text-3xl font-bold">
                Designed around banking, PINs, and everyday security
              </h2>
            </div>

            <div className="grid md:grid-cols-3 gap-5">
              {[
                {
                  icon: <CreditCard className="w-5 h-5 text-[var(--accent)]" />,
                  title: 'Grouped PINs & Paired Logins',
                  body: 'Attach Transaction, UPI, ATM, and Net Banking PINs alongside paired secondary username/password sets that always stay together.',
                },
                {
                  icon: <Clock className="w-5 h-5 text-[var(--brass)]" />,
                  title: '25s Clipboard Clear & 3m Auto-Lock',
                  body: 'Copied secrets are automatically cleared from your clipboard after 25 seconds, and idle vaults lock after 3 minutes.',
                },
                {
                  icon: <Layers className="w-5 h-5 text-[var(--accent-2)]" />,
                  title: 'Vault Health Auditing',
                  body: 'Instantly spot reused passwords, low-entropy weak passwords, and credentials unchanged for over six months.',
                },
                {
                  icon: <Lock className="w-5 h-5 text-[var(--accent)]" />,
                  title: 'Cross-Device Lockout Enforcement',
                  body: 'Failed login and recovery limits are enforced atomically in PostgreSQL—blocking brute-force attempts across all devices.',
                },
                {
                  icon: <RefreshCw className="w-5 h-5 text-[var(--accent-2)]" />,
                  title: 'Optimistic Concurrency Sync',
                  body: 'Version-checked vault saves detect concurrent edits, decrypt and merge entries by updatedAt, and retry safely.',
                },
                {
                  icon: <WifiOff className="w-5 h-5 text-[var(--brass)]" />,
                  title: 'Read-Only Offline Cache',
                  body: 'Access your encrypted vault offline via IndexedDB when away from signal, with transparent device-only limit notices.',
                },
              ].map((feat) => (
                <div
                  key={feat.title}
                  className="rounded-xl border border-[var(--line)] bg-[var(--raised)] p-5 space-y-2.5"
                >
                  <div className="w-10 h-10 rounded-lg bg-[var(--accent-soft)] flex items-center justify-center">
                    {feat.icon}
                  </div>
                  <h3 className="font-display text-base font-semibold">{feat.title}</h3>
                  <p className="text-sm text-[var(--muted)]">{feat.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Security & FAQ */}
        <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 space-y-10">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-mono-secret text-[var(--accent)]">
                <KeyRound className="w-4 h-4" />
                CRYPTOGRAPHIC TRANSPARENCY
              </div>
              <h2 className="font-display text-2xl font-bold">
                Inspect our full security architecture
              </h2>
              <p className="text-sm text-[var(--muted)] max-w-xl">
                Read how Lockbook separates encryption and authentication keys with HKDF, protects against replay attacks, and documents its threat model.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/security')}
              className="shrink-0 px-5 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm font-medium hover:border-[var(--accent)] transition-colors cursor-pointer"
            >
              Read Security Docs
            </button>
          </div>

          <div className="space-y-4">
            <h2 className="font-display text-2xl font-bold">Frequently asked questions</h2>
            <Accordion.Root type="single" collapsible className="space-y-2.5">
              {FAQS.map((item, idx) => (
                <Accordion.Item
                  key={idx}
                  value={`faq-${idx}`}
                  className="rounded-xl border border-[var(--line)] bg-[var(--surface)] overflow-hidden"
                >
                  <Accordion.Header>
                    <Accordion.Trigger className="group w-full flex items-center justify-between gap-4 px-5 py-4 text-left font-medium text-sm sm:text-base cursor-pointer min-h-[48px]">
                      <span>{item.q}</span>
                      <ChevronDown className="w-4 h-4 text-[var(--muted)] shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180" />
                    </Accordion.Trigger>
                  </Accordion.Header>
                  <Accordion.Content className="px-5 pb-4 text-sm text-[var(--muted)] leading-relaxed">
                    {item.a}
                  </Accordion.Content>
                </Accordion.Item>
              ))}
            </Accordion.Root>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--line)] bg-[var(--surface)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <LockbookLogo size={24} />
            <p className="text-xs text-[var(--muted)]">
              Zero-knowledge password &amp; PIN vault. Encrypted in your browser.
            </p>
          </div>
          <div className="flex flex-wrap gap-4 text-sm text-[var(--muted)]">
            <button type="button" onClick={() => navigate('/security')} className="hover:text-[var(--ink)] cursor-pointer min-h-[44px]">
              Security
            </button>
            <button type="button" onClick={() => navigate('/privacy')} className="hover:text-[var(--ink)] cursor-pointer min-h-[44px]">
              Privacy
            </button>
            <button type="button" onClick={() => navigate('/signin')} className="hover:text-[var(--ink)] cursor-pointer min-h-[44px]">
              Sign in
            </button>
            <button type="button" onClick={() => navigate('/signup')} className="hover:text-[var(--ink)] cursor-pointer min-h-[44px]">
              Create account
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
