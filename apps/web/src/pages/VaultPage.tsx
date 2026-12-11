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
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { BUILTIN_CATEGORIES } from '../crypto/constants';
import { computePasswordEntropy } from '../crypto/validation';
import { EntryInitialTile, getCategoryStyle } from '../components/CategoryBadge';
import { CommandPalette } from '../components/CommandPalette';
import { EntryWizardModal } from '../components/EntryWizardModal';
import { VaultDoorAnimation } from '../components/VaultDoorAnimation';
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

export const VaultPage: React.FC = () => {
  const { session, saveVaultData, justUnlocked, clearJustUnlocked } = useSession();
  const { showToast } = useToast();
  const { navigate } = useRouter();

  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('All');
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<VaultEntry | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const clipTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!justUnlocked) return;
    const t = window.setTimeout(() => clearJustUnlocked(), 650);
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
  const issueCount = entries.filter((e) => (healthMap[e.id]?.length ?? 0) > 0).length;
  const weakCount = entries.filter((e) => healthMap[e.id]?.includes('Weak')).length;

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries
      .filter((e) => {
        if (selectedCat !== 'All' && e.category !== selectedCat) return false;
        if (!q) return true;
        const catText = e.category === 'Other' && e.purpose ? `Other: ${e.purpose}` : e.category;
        const fieldText = e.fields.map((f) => `${f.label} ${f.secret ? '' : f.value}`).join(' ');
        return `${e.name} ${catText} ${fieldText}`.toLowerCase().includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [entries, selectedCat, search]);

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
      showToast('Copy was blocked. Reveal the value and copy manually.', 'warn');
      return;
    }

    showToast(`${label} copied (clears in 25s)`);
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
    showToast(exists ? 'Entry updated' : 'Entry saved');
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
              <VaultDoorAnimation unlocked size={150} />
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
              Recovery questions aren&apos;t set up yet.
            </span>
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="underline underline-offset-4 font-semibold cursor-pointer"
            >
              Set up now
            </button>
          </div>
        )}

        {/* Simplified Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-2xl sm:text-3xl font-bold">Your Vault</h1>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold">
                {entries.length} {entries.length === 1 ? 'account' : 'accounts'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/security')}
              className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer hover:underline"
              style={{
                color:
                  weakCount > 0
                    ? 'var(--bad)'
                    : issueCount > 0
                      ? 'var(--brass)'
                      : 'var(--ok)',
              }}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {entries.length === 0
                ? 'Ready to protect your accounts'
                : issueCount === 0
                  ? 'All passwords look strong and unique'
                  : `${issueCount} ${issueCount === 1 ? 'account needs' : 'accounts need'} attention`}
            </button>
          </div>

          <button
            type="button"
            disabled={session.offline}
            onClick={() => {
              setEditingEntry(null);
              setWizardOpen(true);
            }}
            className="btn-glow inline-flex items-center gap-2 px-5 min-h-[46px] rounded-xl text-sm font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add New Entry
          </button>
        </div>

        {/* Search & Category Filters */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search accounts"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search websites, apps, or usernames…"
                className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus-glow)] transition-all"
              />
            </div>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick search"
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Command className="w-3.5 h-3.5" />
              <span>K</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
            <button
              type="button"
              aria-pressed={selectedCat === 'All'}
              onClick={() => setSelectedCat('All')}
              className={`px-3.5 min-h-[36px] rounded-full border text-xs font-medium transition-all cursor-pointer ${
                selectedCat === 'All'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent shadow-[var(--focus-glow)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              All ({entries.length})
            </button>
            {allCategories.map((cat) => {
              const count = entries.filter((e) => e.category === cat).length;
              if (count === 0 && !BUILTIN_CATEGORIES.includes(cat as (typeof BUILTIN_CATEGORIES)[number])) {
                return null;
              }
              const style = getCategoryStyle(cat);
              const active = selectedCat === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedCat(cat)}
                  className={`inline-flex items-center gap-1.5 px-3.5 min-h-[36px] rounded-full border text-xs font-medium transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent shadow-[var(--focus-glow)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${active ? 'bg-current' : style.dot}`} />
                  {cat}
                  {count > 0 && <span className="opacity-75">({count})</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Entries List */}
        {entries.length === 0 ? (
          <div className="vault-card rounded-2xl p-8 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="font-display text-xl font-bold">Your vault is empty</h2>
              <p className="text-sm text-[var(--muted)]">
                Save your first website, app, or bank login to keep your passwords and PINs protected.
              </p>
            </div>
            <button
              type="button"
              disabled={session.offline}
              onClick={() => {
                setEditingEntry(null);
                setWizardOpen(true);
              }}
              className="btn-glow inline-flex items-center gap-2 px-5 min-h-[46px] rounded-xl text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add your first entry
            </button>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="vault-card rounded-2xl p-8 text-center text-sm text-[var(--muted)]">
            No saved accounts match your search or category filter.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredEntries.map((entry) => {
              const isOpen = openIds.has(entry.id);
              const flags = healthMap[entry.id] ?? [];
              const primaryUser = entry.fields.find((f) => f.kind === 'username');
              const primaryPass = entry.fields.find((f) => f.kind === 'password');
              const extraFields = entry.fields.filter((f) => f.kind === 'extra');
              const catText =
                entry.category === 'Other' && entry.purpose
                  ? `Other · ${entry.purpose}`
                  : entry.category;
              const passShown = primaryPass ? revealedIds.has(primaryPass.id) : false;

              return (
                <article
                  key={entry.id}
                  className="vault-card rounded-2xl overflow-hidden transition-all"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleOpen(entry.id)}
                    className="w-full flex items-center gap-3.5 px-4 sm:px-5 py-4 text-left hover:bg-[var(--raised)]/60 transition-colors cursor-pointer min-h-[68px]"
                  >
                    <EntryInitialTile name={entry.name} category={entry.category} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-base truncate">{entry.name}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--raised)] border border-[var(--line)] text-[var(--muted)]">
                          {catText}
                        </span>
                        {flags.map((f) => (
                          <span
                            key={f}
                            className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                              f === 'Weak'
                                ? 'bg-[var(--bad-soft)] text-[var(--bad)]'
                                : 'bg-[var(--brass-soft)] text-[var(--brass)]'
                            }`}
                          >
                            {f === 'Old' ? '6+ months old' : f}
                          </span>
                        ))}
                      </div>
                      {primaryUser?.value && (
                        <p className="text-xs text-[var(--muted)] font-mono-secret truncate mt-0.5">
                          {primaryUser.value}
                        </p>
                      )}
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--muted)] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-[var(--line)] bg-[var(--bg)]/35 space-y-4">
                      {/* Primary Credentials */}
                      <div className="grid sm:grid-cols-2 gap-3">
                        {primaryUser && (
                          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11px] text-[var(--muted)] font-medium">
                                Username / Email
                              </p>
                              <p className="font-mono-secret text-sm truncate">{primaryUser.value}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(primaryUser.value, 'Username')}
                              className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer shrink-0"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Copy username
                            </button>
                          </div>
                        )}

                        {primaryPass && (
                          <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11px] text-[var(--muted)] font-medium">Password</p>
                              <p className="font-mono-secret text-sm truncate">
                                {passShown ? primaryPass.value : '••••••••••••'}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleReveal(primaryPass.id)}
                                className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
                              >
                                {passShown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                {passShown ? 'Hide' : 'View password'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(primaryPass.value, 'Password')}
                                className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                Copy password
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Extra PINs, Paired Logins, or Notes */}
                      {extraFields.length > 0 && (
                        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] divide-y divide-dashed divide-[var(--line)] px-3">
                          {extraFields.map((field) => {
                            const shown = !field.secret || revealedIds.has(field.id);
                            return (
                              <div
                                key={field.id}
                                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <span className="text-xs text-[var(--muted)] block">
                                    {field.label}
                                  </span>
                                  <span className="font-mono-secret text-sm break-all">
                                    {shown ? field.value : '••••••••'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  {field.secret && (
                                    <button
                                      type="button"
                                      onClick={() => toggleReveal(field.id)}
                                      className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg text-xs text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--raised)] cursor-pointer"
                                    >
                                      {shown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                      {shown ? 'Hide' : 'View'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(field.value, field.label)}
                                    className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg text-xs text-[var(--muted)] hover:text-[var(--accent)] hover:bg-[var(--raised)] cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                    Copy
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Edit & Delete Actions */}
                      {!session.offline && (
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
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
                                Cancel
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
                                className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl border border-[var(--line)] bg-[var(--surface)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit entry
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(entry.id)}
                                className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl text-xs text-[var(--muted)] hover:text-[var(--bad)] hover:bg-[var(--bad-soft)] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete entry
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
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
