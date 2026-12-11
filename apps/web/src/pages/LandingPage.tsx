import React from 'react';
import { motion } from 'framer-motion';
import * as Accordion from '@radix-ui/react-accordion';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  CreditCard,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { InstallAppBanner } from '../components/InstallAppBanner';
import { VaultDoorAnimation } from '../components/VaultDoorAnimation';
import { LockbookLogo } from '../components/LockbookLogo';
import { useRouter } from '../context/RouterContext';

const LAYERS = [
  {
    num: '01',
    title: 'One master password',
    desc: 'Never stored in plaintext. Only you know the key that opens your vault.',
  },
  {
    num: '02',
    title: 'Three security questions',
    desc: 'Chosen at signup to add a personal second layer of protection.',
  },
  {
    num: '03',
    title: 'Two shuffled questions per sign-in',
    desc: 'A fresh pair is selected each time you sign in, blocking replay attempts.',
  },
  {
    num: '04',
    title: 'Two custom recovery questions',
    desc: 'Recover your account safely if you ever forget your username or password.',
  },
];

const FAQS = [
  {
    q: 'Can anyone else read my saved passwords or PINs?',
    a: 'No. Everything is encrypted in your browser before it is saved. Even our database only stores locked, unreadable data.',
  },
  {
    q: 'Can I store banking PINs and multiple logins for one bank?',
    a: 'Yes. Each entry can hold your main login plus optional Transaction, UPI, ATM, and Net Banking PINs or extra paired logins.',
  },
  {
    q: 'What happens if I step away from my computer?',
    a: 'LockBook automatically locks your vault after 3 minutes of inactivity and clears copied passwords from your clipboard after 25 seconds.',
  },
];

export const LandingPage: React.FC = () => {
  const { navigate } = useRouter();

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-[var(--line)]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
            <InstallAppBanner />
          </div>
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                LockBook 2.0 · Zero-Knowledge Password &amp; PIN Vault
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-tight">
                Your passwords and PINs, effortlessly protected.
              </h1>

              <p className="text-base sm:text-lg text-[var(--muted)] max-w-xl">
                Remember one master password. LockBook keeps your website logins, banking PINs, and notes encrypted in your browser and ready whenever you need them.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => navigate('/signup')}
                  className="btn-glow inline-flex items-center gap-2 px-6 min-h-[48px] rounded-xl font-semibold text-sm cursor-pointer"
                >
                  Create your vault
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/signin')}
                  className="inline-flex items-center gap-2 px-6 min-h-[48px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-medium hover:border-[var(--accent)] transition-colors cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 flex justify-center">
              <div className="vault-card rounded-3xl p-8 flex flex-col items-center gap-4">
                <VaultDoorAnimation size={200} />
                <p className="text-xs font-medium text-[var(--muted)]">
                  Encrypted in your browser · AES-256-GCM
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Four Layers of Protection */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
          <div className="max-w-2xl space-y-2 mb-10">
            <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent)]">
              Four-Layer Protection
            </p>
            <h2 className="font-display text-3xl font-bold">
              Built to keep only you in control
            </h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {LAYERS.map((layer, idx) => (
              <motion.div
                key={layer.num}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.3, delay: idx * 0.06 }}
                className="vault-card rounded-2xl p-5 space-y-2.5"
              >
                <span className="font-mono-secret text-xs font-semibold text-[var(--accent)]">
                  {layer.num}
                </span>
                <h3 className="font-display text-lg font-semibold">{layer.title}</h3>
                <p className="text-sm text-[var(--muted)] leading-relaxed">{layer.desc}</p>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Key Highlights */}
        <section className="border-y border-[var(--line)] bg-[var(--surface)]/50">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 grid md:grid-cols-3 gap-5">
            {[
              {
                icon: <CreditCard className="w-5 h-5 text-[var(--accent)]" />,
                title: 'Logins & Banking PINs',
                body: 'Store website passwords alongside Transaction, UPI, ATM, and Net Banking PINs in one place.',
              },
              {
                icon: <Clock className="w-5 h-5 text-[var(--accent-2)]" />,
                title: 'Auto-Lock & Clipboard Clear',
                body: 'Idle vaults lock after 3 minutes and copied secrets clear automatically after 25 seconds.',
              },
              {
                icon: <ShieldCheck className="w-5 h-5 text-[var(--ok)]" />,
                title: 'Live Security Health',
                body: 'Spot weak, reused, or outdated passwords at a glance and generate strong replacements.',
              },
            ].map((item) => (
              <div key={item.title} className="vault-card rounded-2xl p-5 space-y-2.5">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center">
                  {item.icon}
                </div>
                <h3 className="font-display text-base font-semibold">{item.title}</h3>
                <p className="text-sm text-[var(--muted)]">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="max-w-3xl mx-auto px-4 sm:px-6 py-16 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-bold">Frequently asked questions</h2>
            <button
              type="button"
              onClick={() => navigate('/security')}
              className="text-sm font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              Security details →
            </button>
          </div>
          <Accordion.Root type="single" collapsible className="space-y-2.5">
            {FAQS.map((item, idx) => (
              <Accordion.Item
                key={idx}
                value={`faq-${idx}`}
                className="vault-card rounded-2xl overflow-hidden"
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
        </section>
      </main>

      <footer className="border-t border-[var(--line)] bg-[var(--surface)]/70">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <LockbookLogo size={24} />
            <span className="text-xs text-[var(--muted)] flex items-center gap-1">
              <Lock className="w-3 h-3" /> Encrypted in your browser
            </span>
          </div>
          <div className="flex flex-wrap gap-4 text-sm text-[var(--muted)]">
            <button type="button" onClick={() => navigate('/security')} className="hover:text-[var(--ink)] cursor-pointer">
              Security
            </button>
            <button type="button" onClick={() => navigate('/privacy')} className="hover:text-[var(--ink)] cursor-pointer">
              Privacy
            </button>
            <button type="button" onClick={() => navigate('/signin')} className="hover:text-[var(--ink)] cursor-pointer">
              Sign in
            </button>
            <button type="button" onClick={() => navigate('/signup')} className="hover:text-[var(--ink)] cursor-pointer">
              Create vault
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
