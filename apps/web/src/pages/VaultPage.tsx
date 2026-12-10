import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ChevronDown,
  Command,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { BUILTIN_CATEGORIES } from '../crypto/constants';
import { computePasswordEntropy } from '../crypto/validation';
import { EntryInitialTile, getCategoryStyle } from '../components/CategoryBadge';
import { CommandPalette } from '../components/CommandPalette';
import { EntryWizardModal } from '../components/EntryWizardModal';
import { VaultDoorAnimation } from '../components/VaultDoorAnimation';
import { VaultHealthRing } from '../components/VaultHealthRing';
import { VaultShell } from '../components/VaultShell';
import { useRouter } from '../context/RouterContext';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import type { HealthFlag, VaultEntry } from '../types/vault';

function analyzeEntries(entries: VaultEntry[]): Record<string, HealthFlag[]> {
  const counts = new Map<string, number>();
  for (const e of entries) {
    const pw = e.fields.find((f) => f.kind === 'password')?.value;
    if (pw) counts.set(pw, (counts.get(pw) ?? 0) + 1);
  }
  const result: Record<string, HealthFlag[]> = {};
  const sixMonthsMs = 180 * 24 * 60 * 60 * 1000;
  for (const e of entries) {
    const flags: HealthFlag[] = [];
    const pw = e.fields.find((f) => f.kind === 'password')?.value;
    if (pw) {
      if ((counts.get(pw) ?? 0) > 1) flags.push('Reused');
      if (computePasswordEntropy(pw) < 40) flags.push('Weak');
    }
    if (Date.now() - new Date(e.updatedAt).getTime() > sixMonthsMs) {
      flags.push('Old');
    }
    result[e.id] = flags;
  }
  return result;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const VaultPage: React.FC = () => {
  const { session, saveVaultData, justUnlocked, clearJustUnlocked } = useSession();
  const { showToast } = useToast();
  const { navigate } = useRouter();

  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('All');
  const [sortBy, setSortBy] = useState<'name' | 'updated' | 'issues'>('name');
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<VaultEntry | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const clipTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!justUnlocked) return;
    const t = window.setTimeout(() => clearJustUnlocked(), 700);
    return () => window.clearTimeout(t);
  }, [justUnlocked, clearJustUnlocked]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const entries = useMemo(() => session?.data.entries ?? [], [session?.data.entries]);
  const customCategories = useMemo(() => session?.data.categories ?? [], [session?.data.categories]);
  const allCategories = useMemo(
    () => [...BUILTIN_CATEGORIES, ...customCategories],
    [customCategories],
  );

  const healthMap = useMemo(() => analyzeEntries(entries), [entries]);
  const reusedCount = entries.filter((e) => healthMap[e.id]?.includes('Reused')).length;
  const weakCount = entries.filter((e) => healthMap[e.id]?.includes('Weak')).length;
  const oldCount = entries.filter((e) => healthMap[e.id]?.includes('Old')).length;

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (selectedCat !== 'All' && e.category !== selectedCat) return false;
      if (!q) return true;
      const catText = e.category === 'Other' && e.purpose ? `Other: ${e.purpose}` : e.category;
      const fieldText = e.fields.map((f) => `${f.label} ${f.secret ? '' : f.value}`).join(' ');
      return `${e.name} ${catText} ${fieldText}`.toLowerCase().includes(q);
    });

    return list.sort((a, b) => {
      if (sortBy === 'updated') {
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      }
      if (sortBy === 'issues') {
        const diff = (healthMap[b.id]?.length ?? 0) - (healthMap[a.id]?.length ?? 0);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name);
    });
  }, [entries, selectedCat, search, sortBy, healthMap]);

  if (!session) return null;

  const toggleOpen = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        const entry = entries.find((e) => e.id === id);
        if (entry) {
          setRevealedIds((rev) => {
            const r = new Set(rev);
            entry.fields.forEach((f) => r.delete(f.id));
            return r;
          });
        }
      } else {
        next.add(id);
      }
      return next;
    });
    setConfirmDeleteId(null);
  };

  const toggleReveal = (fieldId: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fieldId)) next.delete(fieldId);
      else next.add(fieldId);
      return next;
    });
  };

  const handleCopy = async (value: string, label: string) => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      showToast('Copy was blocked. Reveal the value and copy it manually.', 'warn');
      return;
    }

    showToast(`${label} copied. Clears in 25 seconds.`);
    if (clipTimerRef.current) window.clearTimeout(clipTimerRef.current);
    clipTimerRef.current = window.setTimeout(() => {
      try {
        void navigator.clipboard.writeText(' ');
      } catch {
        // clipboard permission may not allow background clear
      }
    }, 25_000);
  };

  const handleSaveEntry = async (entry: VaultEntry, newCategory?: string) => {
    const nextCategories = newCategory ? [...customCategories, newCategory] : customCategories;
    const exists = entries.some((e) => e.id === entry.id);
    const nextEntries = exists
      ? entries.map((e) => (e.id === entry.id ? entry : e))
      : [...entries, entry];

    await saveVaultData({ entries: nextEntries, categories: nextCategories });
    setOpenIds((prev) => new Set(prev).add(entry.id));
    showToast(exists ? 'Changes saved' : 'Entry saved');
  };

  const handleDeleteEntry = async (entryId: string) => {
    const nextEntries = entries.filter((e) => e.id !== entryId);
    try {
      await saveVaultData({ entries: nextEntries, categories: customCategories });
      setConfirmDeleteId(null);
      setOpenIds((prev) => {
        const next = new Set(prev);
        next.delete(entryId);
        return next;
      });
      showToast('Entry deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete entry.', 'warn');
    }
  };

  return (
    <VaultShell>
      {/* Unlock animation */}
      <AnimatePresence>
        {justUnlocked && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-[var(--bg)]/85 backdrop-blur-md pointer-events-none"
          >
            <div className="flex flex-col items-center gap-3">
              <VaultDoorAnimation unlocked size={160} />
              <p className="font-mono-secret text-xs uppercase tracking-widest text-[var(--accent)]">
                Vault Unlocked
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="space-y-6">
        {!session.hasRec && (
          <div
            role="status"
            className="rounded-xl border border-[var(--line)] bg-[var(--brass-soft)] text-[var(--brass)] p-3.5 text-sm flex flex-wrap items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              No recovery questions are set up. If you forget your master password you could lose this vault.
            </span>
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="underline underline-offset-4 font-semibold cursor-pointer"
            >
              Set them up now
            </button>
          </div>
        )}

        {/* Top Summary & Health Ring */}
        <div className="grid lg:grid-cols-[1fr_340px] gap-4 items-stretch">
          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono-secret text-xs text-[var(--accent)] uppercase tracking-wider">
                  Encrypted Ledger
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">
                  {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
                </h1>
              </div>

              <button
                type="button"
                disabled={session.offline}
                onClick={() => {
                  setEditingEntry(null);
                  setWizardOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold hover:brightness-110 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add entry
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search vault entries"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, category, or field…"
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                />
              </div>

              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-lg border border-[var(--line)] bg-[var(--raised)] text-xs text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <Command className="w-3.5 h-3.5" />
                <span>K</span>
              </button>

              <select
                aria-label="Sort entries"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'updated' | 'issues')}
                className="min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-xs font-medium"
              >
                <option value="name">Sort: A–Z</option>
                <option value="updated">Sort: Recently updated</option>
                <option value="issues">Sort: Health issues first</option>
              </select>
            </div>
          </div>

          <VaultHealthRing
            total={entries.length}
            reused={reusedCount}
            weak={weakCount}
            old={oldCount}
          />
        </div>

        {/* Category Filter Chips */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
          <button
            type="button"
            aria-pressed={selectedCat === 'All'}
            onClick={() => setSelectedCat('All')}
            className={`px-3.5 min-h-[38px] rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              selectedCat === 'All'
                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            All <span className="font-mono-secret ml-1 opacity-75">{entries.length}</span>
          </button>

          {allCategories.map((cat) => {
            const count = entries.filter((e) => e.category === cat).length;
            const style = getCategoryStyle(cat);
            const active = selectedCat === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedCat(cat)}
                className={`inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                    : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${style.dot}`} />
                {cat}
                <span className="font-mono-secret opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Entry List or Empty State */}
        {entries.length === 0 ? (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8 flex flex-col items-start gap-6">
            <div className="flex items-start gap-4">
              <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
                <rect x="4" y="8" width="40" height="32" rx="8" fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth="1.5" />
                <circle cx="24" cy="22" r="4" fill="var(--accent)" />
                <path d="M21 26h6l1 7h-8z" fill="var(--accent)" />
              </svg>
              <div className="space-y-1">
                <h2 className="font-display text-xl font-bold">Nothing saved yet</h2>
                <p className="text-sm text-[var(--muted)] max-w-lg">
                  Add a bank, app, or website. Each entry stores a username and password, plus optional Transaction, UPI, ATM, or Net Banking PINs and paired logins.
                </p>
              </div>
            </div>

            <div className="w-full max-w-md rounded-xl border border-dashed border-[var(--line)] bg-[var(--bg)]/50 p-4 space-y-2" aria-hidden="true">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Example Bank</span>
                <span className="text-[var(--muted)] font-normal">Preview only</span>
              </div>
              {['Username', 'Password', 'Transaction PIN', 'UPI PIN', 'ATM PIN'].map((lbl) => (
                <div key={lbl} className="flex items-center justify-between py-1 border-b border-dashed border-[var(--line)] last:border-b-0 text-xs">
                  <span className="text-[var(--muted)]">{lbl}</span>
                  <span className="font-mono-secret tracking-widest text-[var(--muted)]">••••••••</span>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={session.offline}
              onClick={() => {
                setEditingEntry(null);
                setWizardOpen(true);
              }}
              className="px-5 min-h-[46px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold cursor-pointer"
            >
              Add your first entry
            </button>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--muted)]">
            Nothing matches that search or category filter.
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] divide-y divide-[var(--line)] overflow-hidden">
            {filteredEntries.map((entry) => {
              const isOpen = openIds.has(entry.id);
              const flags = healthMap[entry.id] ?? [];
              const extraCount = entry.fields.filter((f) => f.kind === 'extra').length;
              const catText =
                entry.category === 'Other' && entry.purpose
                  ? `Other: ${entry.purpose}`
                  : entry.category;

              return (
                <article key={entry.id} className="transition-colors">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleOpen(entry.id)}
                    className="w-full flex items-center gap-3.5 px-4 sm:px-5 py-3.5 text-left hover:bg-[var(--raised)]/60 transition-colors cursor-pointer min-h-[64px]"
                  >
                    <EntryInitialTile name={entry.name} category={entry.category} />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm sm:text-base truncate">{entry.name}</div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted)] mt-0.5">
                        <span>{catText}</span>
                        <span>
                          {entry.fields.length} saved item{entry.fields.length === 1 ? '' : 's'}
                          {extraCount > 0 ? ` (${extraCount} extra)` : ''}
                        </span>
                        {flags.map((f) => (
                          <span
                            key={f}
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              f === 'Weak'
                                ? 'bg-[var(--bad-soft)] text-[var(--bad)]'
                                : 'bg-[var(--brass-soft)] text-[var(--brass)]'
                            }`}
                          >
                            {f === 'Old' ? 'Not changed in 6 months' : f}
                          </span>
                        ))}
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--muted)] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-4 pt-1 sm:pl-[74px] space-y-3">
                      <dl className="divide-y divide-dashed divide-[var(--line)]">
                        {entry.fields.map((field) => {
                          const shown = !field.secret || revealedIds.has(field.id);
                          return (
                            <div
                              key={field.id}
                              className="py-2.5 grid grid-cols-1 sm:grid-cols-[160px_1fr_auto] gap-1.5 sm:gap-3 items-center"
                            >
                              <dt className="text-xs text-[var(--muted)] font-medium">{field.label}</dt>
                              <dd className="font-mono-secret text-sm break-all">
                                {shown ? (
                                  field.value
                                ) : (
                                  <span className="tracking-widest text-[var(--muted)]">••••••••</span>
                                )}
                              </dd>
                              <div className="flex items-center gap-1">
                                {field.secret && (
                                  <button
                                    type="button"
                                    onClick={() => toggleReveal(field.id)}
                                    aria-label={`${shown ? 'Hide' : 'Show'} ${field.label}`}
                                    className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-xs text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--raised)] cursor-pointer"
                                  >
                                    {shown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                    {shown ? 'Hide' : 'Show'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopy(field.value, field.label)}
                                  aria-label={`Copy ${field.label}`}
                                  className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-xs text-[var(--muted)] hover:text-[var(--accent)] hover:bg-[var(--raised)] cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </dl>

                      <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]">
                        <span className="text-xs text-[var(--muted)]">
                          Updated {formatDate(entry.updatedAt)}
                        </span>

                        {!session.offline && (
                          <div className="flex flex-wrap items-center gap-2">
                            {confirmDeleteId === entry.id ? (
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="text-[var(--bad)] font-medium">
                                  Delete {entry.name}?
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEntry(entry.id)}
                                  className="px-3 min-h-[36px] rounded-lg bg-[var(--bad)] text-white font-semibold cursor-pointer"
                                >
                                  Yes, delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-3 min-h-[36px] rounded-lg border border-[var(--line)] cursor-pointer"
                                >
                                  Keep it
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingEntry(entry);
                                    setWizardOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-[var(--line)] bg-[var(--raised)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(entry.id)}
                                  className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg text-xs text-[var(--muted)] hover:text-[var(--bad)] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        <footer className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-[var(--muted)] pt-2">
          <span>Locks automatically after 3 minutes of inactivity.</span>
          <span>Copied credentials are cleared from the clipboard after 25 seconds.</span>
        </footer>
      </div>

      <EntryWizardModal
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        existingEntry={editingEntry}
        existingCategories={customCategories}
        onSave={handleSaveEntry}
      />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        entries={entries}
        onSelectEntry={(id) => setOpenIds((prev) => new Set(prev).add(id))}
      />
    </VaultShell>
  );
};
