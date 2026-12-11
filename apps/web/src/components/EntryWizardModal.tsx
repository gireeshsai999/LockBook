import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ChevronDown, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { BUILTIN_CATEGORIES } from '../crypto/constants';
import { generateId } from '../crypto/utils';
import { generateStrongPassword, getPasswordStrength } from '../crypto/validation';
import type { VaultEntry, VaultField } from '../types/vault';
import { SecretInput } from './SecretInput';

interface QuickOption {
  label: string;
  secret: boolean;
  blank?: boolean;
  group?: boolean;
  gname?: string;
}

const QUICK_OPTIONS: QuickOption[] = [
  { label: 'Transaction PIN', secret: true },
  { label: 'UPI PIN', secret: true },
  { label: 'ATM PIN', secret: true },
  { label: 'Net banking PIN', secret: true },
  { label: 'Something else', secret: true, blank: true },
  { label: 'Net banking login', secret: true, group: true, gname: 'Net banking' },
  { label: 'Another username and password', secret: true, group: true, gname: '' },
];

interface DraftEntry {
  id: string;
  name: string;
  category: string;
  purpose: string;
  newCat: string;
  notes: string;
  fields: VaultField[];
}

function createEmptyDraft(): DraftEntry {
  return {
    id: generateId(),
    name: '',
    category: 'Banking',
    purpose: '',
    newCat: '',
    notes: '',
    fields: [
      { id: generateId(), label: 'Username', value: '', secret: false, kind: 'username' },
      { id: generateId(), label: 'Password', value: '', secret: true, kind: 'password' },
    ],
  };
}

function groupLabel(gname?: string): string {
  return (gname || '').trim() || 'Extra login';
}

interface EntryWizardModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingEntry: VaultEntry | null;
  existingCategories: string[];
  onSave: (entry: VaultEntry, newCategory?: string) => Promise<void>;
}

export const EntryWizardModal: React.FC<EntryWizardModalProps> = ({
  open,
  onOpenChange,
  existingEntry,
  existingCategories,
  onSave,
}) => {
  const isEdit = Boolean(existingEntry);
  const [draft, setDraft] = useState<DraftEntry>(createEmptyDraft);
  const [showExtras, setShowExtras] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const allCategories = [...BUILTIN_CATEGORIES, ...existingCategories];

  useEffect(() => {
    if (!open) return;
    setErrors([]);
    if (existingEntry) {
      const notesField = existingEntry.fields.find(
        (f) => f.kind === 'extra' && !f.group && f.label.toLowerCase() === 'notes',
      );
      const otherFields = existingEntry.fields.filter((f) => f.id !== notesField?.id);
      setDraft({
        id: existingEntry.id,
        name: existingEntry.name,
        category: existingEntry.category,
        purpose: existingEntry.purpose || '',
        newCat: '',
        notes: notesField?.value ?? '',
        fields: JSON.parse(JSON.stringify(otherFields)) as VaultField[],
      });
      setShowExtras(otherFields.some((f) => f.kind === 'extra'));
    } else {
      setDraft(createEmptyDraft());
      setShowExtras(false);
    }
  }, [open, existingEntry]);

  const primaryPassword = draft.fields[1]?.value ?? '';
  const pwStrength = getPasswordStrength(primaryPassword);

  const validateAll = (): string[] => {
    const errs: string[] = [];
    if (!draft.name.trim()) errs.push('Enter the website or app name.');
    if (draft.category === 'Other' && draft.purpose.trim().length < 2) {
      errs.push('Enter a short purpose for the Other category.');
    }
    if (draft.category === '__new') {
      const n = draft.newCat.trim();
      if (n.length < 2) errs.push('Type a name for the new category.');
      else if (allCategories.some((c) => c.toLowerCase() === n.toLowerCase())) {
        errs.push(`Category "${n}" already exists.`);
      }
    }
    if (!draft.fields[0]?.value.trim()) errs.push('Enter a username or email.');
    if (!draft.fields[1]?.value) errs.push('Enter a password.');

    const extras = draft.fields.filter((f) => f.kind === 'extra');
    for (const f of extras.filter((x) => !x.group)) {
      if (!f.label.trim() && !f.value) continue;
      if (!f.label.trim()) errs.push('Give every extra PIN or field a label.');
      else if (!f.value) errs.push(`Enter a value for "${f.label.trim()}", or remove it.`);
    }
    const gids = [...new Set(extras.filter((f) => f.group).map((f) => f.group!))];
    for (const gid of gids) {
      const u = extras.find((f) => f.group === gid && f.part === 'u');
      const p = extras.find((f) => f.group === gid && f.part === 'p');
      if (u && p && (u.value.trim() || p.value) && !(u.value.trim() && p.value)) {
        errs.push(`"${groupLabel(u.gname)}" needs both a username and a password.`);
      }
    }
    return [...new Set(errs)];
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateAll();
    if (errs.length > 0) {
      setErrors(errs);
      return;
    }

    let finalCategory = draft.category;
    let newCategory: string | undefined;
    if (finalCategory === '__new') {
      newCategory = draft.newCat.trim();
      finalCategory = newCategory;
    }

    const cleanedFields = draft.fields
      .filter((f) => {
        if (f.kind !== 'extra') return true;
        if (f.group) return Boolean(f.value.trim() || f.value);
        return Boolean(f.label.trim() && f.value);
      })
      .map((f) => ({ ...f, label: f.label.trim() }));

    if (draft.notes.trim()) {
      cleanedFields.push({
        id: generateId(),
        label: 'Notes',
        value: draft.notes.trim(),
        secret: false,
        kind: 'extra',
      });
    }

    const now = new Date().toISOString();
    const entry: VaultEntry = {
      id: draft.id,
      name: draft.name.trim(),
      category: finalCategory,
      purpose: finalCategory === 'Other' ? draft.purpose.trim() : '',
      fields: cleanedFields,
      createdAt: existingEntry?.createdAt ?? now,
      updatedAt: now,
    };

    setSaving(true);
    setErrors([]);
    try {
      await onSave(entry, newCategory);
      onOpenChange(false);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Could not save entry.']);
    } finally {
      setSaving(false);
    }
  };

  const addQuick = (opt: QuickOption) => {
    setShowExtras(true);
    if (opt.group) {
      const gid = generateId();
      const lbl = groupLabel(opt.gname);
      setDraft((prev) => ({
        ...prev,
        fields: [
          ...prev.fields,
          {
            id: generateId(),
            label: `${lbl} username`,
            value: '',
            secret: false,
            kind: 'extra',
            group: gid,
            part: 'u',
            gname: opt.gname ?? '',
          },
          {
            id: generateId(),
            label: `${lbl} password`,
            value: '',
            secret: true,
            kind: 'extra',
            group: gid,
            part: 'p',
            gname: opt.gname ?? '',
          },
        ],
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        fields: [
          ...prev.fields,
          {
            id: generateId(),
            label: opt.blank ? '' : opt.label,
            value: '',
            secret: opt.secret,
            kind: 'extra',
          },
        ],
      }));
    }
  };

  const extras = draft.fields.filter((f) => f.kind === 'extra');
  const singles = extras.filter((f) => !f.group);
  const groupIds = [...new Set(extras.filter((f) => f.group).map((f) => f.group!))];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm" />
        <Dialog.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(600px,calc(100vw-24px))] max-h-[90vh] overflow-y-auto rounded-2xl vault-card p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="font-display text-xl font-bold">
              {isEdit ? `Edit ${draft.name || 'Entry'}` : 'Add New Entry'}
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close entry dialog"
              className="touch-target inline-flex items-center justify-center rounded-xl text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="e-name" className="block text-xs font-semibold">
                  Website / App Name
                </label>
                <input
                  id="e-name"
                  type="text"
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="e.g. Gmail, HDFC Bank"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus-glow)]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="e-cat" className="block text-xs font-semibold">
                  Category
                </label>
                <select
                  id="e-cat"
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)]"
                >
                  {allCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__new">+ New category…</option>
                </select>
              </div>
            </div>

            {draft.category === 'Other' && (
              <div className="space-y-1.5">
                <label htmlFor="e-purpose" className="block text-xs font-semibold">
                  Purpose
                </label>
                <input
                  id="e-purpose"
                  type="text"
                  maxLength={60}
                  value={draft.purpose}
                  onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
                  placeholder="e.g. Home Wi-Fi, Gym Portal"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}

            {draft.category === '__new' && (
              <div className="space-y-1.5">
                <label htmlFor="e-newcat" className="block text-xs font-semibold">
                  New Category Name
                </label>
                <input
                  id="e-newcat"
                  type="text"
                  maxLength={30}
                  value={draft.newCat}
                  onChange={(e) => setDraft({ ...draft, newCat: e.target.value })}
                  placeholder="e.g. Travel, Insurance"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="e-user" className="block text-xs font-semibold">
                Username / Email
              </label>
              <input
                id="e-user"
                type="text"
                autoCapitalize="off"
                spellCheck={false}
                value={draft.fields[0]?.value ?? ''}
                onChange={(e) => {
                  const next = [...draft.fields];
                  next[0] = { ...next[0]!, value: e.target.value };
                  setDraft({ ...draft, fields: next });
                }}
                placeholder="name@example.com"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus-glow)]"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="e-pass" className="block text-xs font-semibold">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const next = [...draft.fields];
                    next[1] = { ...next[1]!, value: generateStrongPassword() };
                    setDraft({ ...draft, fields: next });
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate strong password
                </button>
              </div>
              <SecretInput
                id="e-pass"
                label="password"
                autoComplete="new-password"
                value={primaryPassword}
                onChange={(e) => {
                  const next = [...draft.fields];
                  next[1] = { ...next[1]!, value: e.target.value };
                  setDraft({ ...draft, fields: next });
                }}
              />
              <div className="flex items-center gap-2.5">
                <div className="flex-1 h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: primaryPassword ? `${pwStrength.score * 100}%` : '0%',
                      backgroundColor:
                        pwStrength.tone === 'bad'
                          ? 'var(--bad)'
                          : pwStrength.tone === 'warn'
                            ? 'var(--brass)'
                            : 'var(--ok)',
                    }}
                  />
                </div>
                <span className="text-xs font-medium text-[var(--muted)] min-w-[44px] text-right">
                  {primaryPassword ? pwStrength.label : ''}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="e-notes" className="block text-xs font-semibold">
                Notes <span className="text-[var(--muted)] font-normal">(optional)</span>
              </label>
              <textarea
                id="e-notes"
                rows={2}
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                placeholder="Any extra details you want to remember…"
                className="w-full p-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            {/* Optional PINs & Paired Logins */}
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/40 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowExtras((s) => !s)}
                className="w-full flex items-center justify-between px-4 py-3 text-xs font-semibold hover:bg-[var(--raised)] transition-colors cursor-pointer"
              >
                <span>
                  PINs &amp; Extra Logins{' '}
                  {extras.length > 0 && (
                    <span className="ml-1.5 px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                      {extras.length}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--muted)] transition-transform ${
                    showExtras ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showExtras && (
                <div className="p-4 pt-2 border-t border-[var(--line)] space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_OPTIONS.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => addQuick(opt)}
                        className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
                      >
                        <Plus className="w-3 h-3 text-[var(--accent)]" />
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {groupIds.map((gid) => {
                    const u = extras.find((f) => f.group === gid && f.part === 'u');
                    const p = extras.find((f) => f.group === gid && f.part === 'p');
                    if (!u || !p) return null;
                    return (
                      <div
                        key={gid}
                        className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            maxLength={60}
                            value={u.gname ?? ''}
                            onChange={(e) => {
                              const gname = e.target.value;
                              const lbl = groupLabel(gname);
                              setDraft((prev) => ({
                                ...prev,
                                fields: prev.fields.map((f) =>
                                  f.group === gid
                                    ? {
                                        ...f,
                                        gname,
                                        label: f.part === 'u' ? `${lbl} username` : `${lbl} password`,
                                      }
                                    : f,
                                ),
                              }));
                            }}
                            placeholder="Login label (e.g. Net banking)"
                            className="flex-1 min-h-[38px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                fields: prev.fields.filter((f) => f.group !== gid),
                              }))
                            }
                            className="text-xs text-[var(--muted)] hover:text-[var(--bad)] px-2 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            placeholder="Username"
                            value={u.value}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                fields: prev.fields.map((f) =>
                                  f.id === u.id ? { ...f, value: e.target.value } : f,
                                ),
                              }))
                            }
                            className="min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                          />
                          <SecretInput
                            label={`${groupLabel(u.gname)} password`}
                            placeholder="Password"
                            value={p.value}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                fields: prev.fields.map((f) =>
                                  f.id === p.id ? { ...f, value: e.target.value } : f,
                                ),
                              }))
                            }
                          />
                        </div>
                      </div>
                    );
                  })}

                  {singles.map((f) => (
                    <div
                      key={f.id}
                      className="grid sm:grid-cols-[1fr_1.1fr_auto] gap-2 items-center rounded-xl border border-[var(--line)] bg-[var(--surface)] p-2.5"
                    >
                      <input
                        type="text"
                        aria-label="Field label"
                        placeholder="Label (e.g. UPI PIN)"
                        maxLength={60}
                        value={f.label}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            fields: prev.fields.map((x) =>
                              x.id === f.id ? { ...x, label: e.target.value } : x,
                            ),
                          }))
                        }
                        className="min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] text-sm"
                      />
                      {f.secret ? (
                        <SecretInput
                          label={f.label || 'PIN'}
                          placeholder="Value"
                          value={f.value}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              fields: prev.fields.map((x) =>
                                x.id === f.id ? { ...x, value: e.target.value } : x,
                              ),
                            }))
                          }
                        />
                      ) : (
                        <input
                          type="text"
                          placeholder="Value"
                          value={f.value}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              fields: prev.fields.map((x) =>
                                x.id === f.id ? { ...x, value: e.target.value } : x,
                              ),
                            }))
                          }
                          className="min-h-[42px] px-3 rounded-xl border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                        />
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${f.label}`}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            fields: prev.fields.filter((x) => x.id !== f.id),
                          }))
                        }
                        className="touch-target inline-flex items-center justify-center rounded-xl text-[var(--muted)] hover:text-[var(--bad)] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {errors.length > 0 && (
              <div
                role="alert"
                className="rounded-xl bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-xs space-y-1"
              >
                <ul className="list-disc pl-4 space-y-0.5">
                  {errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[var(--line)]">
              <Dialog.Close className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm font-medium cursor-pointer">
                Cancel
              </Dialog.Close>
              <button
                type="submit"
                disabled={saving}
                className="btn-glow px-6 min-h-[44px] rounded-xl text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
