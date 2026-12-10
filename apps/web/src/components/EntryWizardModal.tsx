import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Eye, EyeOff, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { BUILTIN_CATEGORIES } from '../crypto/constants';
import { generateId } from '../crypto/utils';
import { generateStrongPassword } from '../crypto/validation';
import type { VaultEntry, VaultField } from '../types/vault';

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
  fields: VaultField[];
}

function createEmptyDraft(): DraftEntry {
  return {
    id: generateId(),
    name: '',
    category: 'Banking',
    purpose: '',
    newCat: '',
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
  const [stage, setStage] = useState<'basics' | 'ask' | 'extras'>('basics');
  const [draft, setDraft] = useState<DraftEntry>(createEmptyDraft);
  const [showPrimaryPw, setShowPrimaryPw] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const allCategories = [...BUILTIN_CATEGORIES, ...existingCategories];

  useEffect(() => {
    if (!open) return;
    setErrors([]);
    setShowPrimaryPw(false);
    if (existingEntry) {
      setDraft({
        id: existingEntry.id,
        name: existingEntry.name,
        category: existingEntry.category,
        purpose: existingEntry.purpose || '',
        newCat: '',
        fields: JSON.parse(JSON.stringify(existingEntry.fields)) as VaultField[],
      });
      setStage('extras');
    } else {
      setDraft(createEmptyDraft());
      setStage('basics');
    }
  }, [open, existingEntry]);

  const validateBasics = (): string[] => {
    const errs: string[] = [];
    if (!draft.name.trim()) errs.push('Enter the application or website name.');
    if (draft.category === 'Other' && draft.purpose.trim().length < 2) {
      errs.push('Say what this is for, so you can find it later.');
    }
    if (draft.category === '__new') {
      const n = draft.newCat.trim();
      if (n.length < 2) errs.push('Type a name for the new category.');
      else if (allCategories.some((c) => c.toLowerCase() === n.toLowerCase())) {
        errs.push(`A category called "${n}" already exists. Choose it from the list.`);
      }
    }
    if (!draft.fields[0]?.value.trim()) errs.push('Enter the username.');
    if (!draft.fields[1]?.value) errs.push('Enter the password.');
    return errs;
  };

  const validateExtras = (): string[] => {
    const errs: string[] = [];
    const extras = draft.fields.filter((f) => f.kind === 'extra');
    for (const f of extras.filter((x) => !x.group)) {
      if (!f.label.trim() && !f.value) continue;
      if (!f.label.trim()) errs.push('Give every extra item a label.');
      else if (!f.value) errs.push(`Enter a value for "${f.label.trim()}", or remove it.`);
    }
    const gids = [...new Set(extras.filter((f) => f.group).map((f) => f.group!))];
    for (const gid of gids) {
      const u = extras.find((f) => f.group === gid && f.part === 'u');
      const p = extras.find((f) => f.group === gid && f.part === 'p');
      if (u && p && (u.value.trim() || p.value) && !(u.value.trim() && p.value)) {
        errs.push(
          `"${groupLabel(u.gname)}" needs both a username and a password. Add the missing one, or remove it.`,
        );
      }
    }
    return [...new Set(errs)];
  };

  const commitSave = async () => {
    const errs = [...validateBasics(), ...validateExtras()];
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

  const basicsSection = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="e-name" className="block text-xs font-semibold">
          Application or website name
        </label>
        <input
          id="e-name"
          type="text"
          maxLength={80}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder="For example: HDFC Bank, Gmail, Amazon"
          className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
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
          className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
        >
          {allCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value="__new">+ Add a new category…</option>
        </select>
      </div>

      {draft.category === 'Other' && (
        <div className="space-y-1.5">
          <label htmlFor="e-purpose" className="block text-xs font-semibold">
            What is this for?
          </label>
          <input
            id="e-purpose"
            type="text"
            maxLength={60}
            value={draft.purpose}
            onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
            placeholder="For example: Gym membership, Home Wi-Fi, Tax portal"
            className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
          />
        </div>
      )}

      {draft.category === '__new' && (
        <div className="space-y-1.5">
          <label htmlFor="e-newcat" className="block text-xs font-semibold">
            Name of the new category
          </label>
          <input
            id="e-newcat"
            type="text"
            maxLength={30}
            value={draft.newCat}
            onChange={(e) => setDraft({ ...draft, newCat: e.target.value })}
            placeholder="For example: Travel, Insurance, Education"
            className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
          />
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="e-user" className="block text-xs font-semibold">
          Username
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
          className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="e-pass" className="block text-xs font-semibold">
          Password
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="e-pass"
            type={showPrimaryPw ? 'text' : 'password'}
            autoComplete="new-password"
            value={draft.fields[1]?.value ?? ''}
            onChange={(e) => {
              const next = [...draft.fields];
              next[1] = { ...next[1]!, value: e.target.value };
              setDraft({ ...draft, fields: next });
            }}
            className="flex-1 min-w-[160px] min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
          />
          <button
            type="button"
            onClick={() => setShowPrimaryPw((s) => !s)}
            className="px-3 min-h-[44px] rounded-lg border border-[var(--line)] bg-[var(--raised)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            {showPrimaryPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            {showPrimaryPw ? 'Hide' : 'Show'}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = [...draft.fields];
              next[1] = { ...next[1]!, value: generateStrongPassword() };
              setDraft({ ...draft, fields: next });
              setShowPrimaryPw(true);
            }}
            className="px-3 min-h-[44px] rounded-lg border border-[var(--line)] bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Generate
          </button>
        </div>
      </div>
    </div>
  );

  const extrasSection = (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">
          More PINs and logins for {draft.name.trim() || 'this entry'}
        </h3>
        <p className="text-xs text-[var(--muted)]">
          PINs are saved individually. An extra login always keeps its username and password together.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_OPTIONS.map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => addQuick(opt)}
            className="inline-flex items-center gap-1 px-3 min-h-[36px] rounded-full border border-[var(--line)] bg-[var(--raised)] text-xs font-medium hover:border-[var(--accent)] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
            {opt.label}
          </button>
        ))}
      </div>

      {extras.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">Nothing added yet. Tap a suggestion above.</p>
      ) : (
        <div className="space-y-3">
          {groupIds.map((gid) => {
            const u = extras.find((f) => f.group === gid && f.part === 'u');
            const p = extras.find((f) => f.group === gid && f.part === 'p');
            if (!u || !p) return null;
            return (
              <div
                key={gid}
                className="rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 p-3.5 space-y-3"
              >
                <div className="flex items-end gap-2">
                  <div className="flex-1 space-y-1">
                    <label className="text-xs font-medium text-[var(--muted)]">
                      What is this login for?
                    </label>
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
                      placeholder="For example: Net banking, Corporate account"
                      className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        fields: prev.fields.filter((f) => f.group !== gid),
                      }))
                    }
                    className="min-h-[40px] px-2.5 rounded-lg text-xs text-[var(--muted)] hover:text-[var(--bad)] cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Username</label>
                    <input
                      type="text"
                      value={u.value}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          fields: prev.fields.map((f) =>
                            f.id === u.id ? { ...f, value: e.target.value } : f,
                          ),
                        }))
                      }
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">Password</label>
                    <input
                      type="password"
                      value={p.value}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          fields: prev.fields.map((f) =>
                            f.id === p.id ? { ...f, value: e.target.value } : f,
                          ),
                        }))
                      }
                      className="w-full min-h-[42px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
                    />
                  </div>
                </div>
              </div>
            );
          })}

          {singles.map((f) => (
            <div
              key={f.id}
              className="grid sm:grid-cols-[1fr_1.1fr_auto_auto] gap-2 items-center rounded-lg border border-[var(--line)] bg-[var(--bg)]/40 p-2.5"
            >
              <input
                type="text"
                aria-label="Field label"
                placeholder="Label"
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
                className="min-h-[42px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] text-sm"
              />
              <input
                type={f.secret ? 'password' : 'text'}
                aria-label={`Value for ${f.label || 'extra field'}`}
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
                className="min-h-[42px] px-3 rounded-lg border border-[var(--line)] bg-[var(--raised)] font-mono-secret text-sm"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)] px-1 cursor-pointer min-h-[40px]">
                <input
                  type="checkbox"
                  checked={f.secret}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      fields: prev.fields.map((x) =>
                        x.id === f.id ? { ...x, secret: e.target.checked } : x,
                      ),
                    }))
                  }
                />
                Hide
              </label>
              <button
                type="button"
                aria-label={`Remove ${f.label}`}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    fields: prev.fields.filter((x) => x.id !== f.id),
                  }))
                }
                className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--bad)] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(620px,calc(100vw-24px))] max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6 shadow-2xl space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              {!isEdit && (
                <p className="font-mono-secret text-xs text-[var(--accent)]">
                  {stage === 'basics'
                    ? 'STEP 1 OF 3'
                    : stage === 'ask'
                      ? 'STEP 2 OF 3'
                      : 'STEP 3 OF 3'}
                </p>
              )}
              <Dialog.Title className="font-display text-xl font-bold">
                {isEdit
                  ? `Edit ${draft.name || 'entry'}`
                  : stage === 'basics'
                    ? 'Add an application or website'
                    : stage === 'ask'
                      ? `More to save for ${draft.name}?`
                      : `Extras for ${draft.name}`}
              </Dialog.Title>
            </div>
            <Dialog.Close
              aria-label="Close entry dialog"
              className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </Dialog.Close>
          </div>

          {isEdit ? (
            <div className="space-y-6">
              {basicsSection}
              <div className="pt-4 border-t border-[var(--line)]">{extrasSection}</div>
            </div>
          ) : stage === 'basics' ? (
            basicsSection
          ) : stage === 'ask' ? (
            <div className="space-y-4">
              <p className="text-sm text-[var(--muted)]">
                Do you have any further PINs or logins for {draft.name}? Banks usually have a Transaction PIN, UPI PIN, ATM PIN, or a separate net banking login.
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setErrors([]);
                    setStage('extras');
                  }}
                  className="min-h-[64px] rounded-xl border border-[var(--line)] bg-[var(--raised)] p-3 text-left hover:border-[var(--accent)] cursor-pointer"
                >
                  <div className="font-semibold text-sm">Yes, add more</div>
                  <div className="text-xs text-[var(--muted)]">Open the extras list</div>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={commitSave}
                  className="min-h-[64px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] p-3 text-left hover:brightness-110 cursor-pointer"
                >
                  <div className="font-semibold text-sm">No, save it</div>
                  <div className="text-xs opacity-85">Just username and password</div>
                </button>
              </div>
            </div>
          ) : (
            extrasSection
          )}

          {errors.length > 0 && (
            <div role="alert" className="rounded-lg bg-[var(--bad-soft)] text-[var(--bad)] p-3 text-xs space-y-1">
              <ul className="list-disc pl-4 space-y-0.5">
                {errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[var(--line)]">
            {isEdit ? (
              <>
                <Dialog.Close className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm cursor-pointer">
                  Cancel
                </Dialog.Close>
                <button
                  type="button"
                  disabled={saving}
                  onClick={commitSave}
                  className="px-5 min-h-[44px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </>
            ) : stage === 'basics' ? (
              <>
                <Dialog.Close className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm cursor-pointer">
                  Cancel
                </Dialog.Close>
                <button
                  type="button"
                  onClick={() => {
                    const errs = validateBasics();
                    if (errs.length > 0) {
                      setErrors(errs);
                      return;
                    }
                    setErrors([]);
                    setStage('ask');
                  }}
                  className="px-5 min-h-[44px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold cursor-pointer"
                >
                  Next
                </button>
              </>
            ) : stage === 'ask' ? (
              <button
                type="button"
                onClick={() => setStage('basics')}
                className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm cursor-pointer"
              >
                Back
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setStage('ask')}
                  className="px-4 min-h-[44px] rounded-xl border border-[var(--line)] text-sm cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={commitSave}
                  className="px-5 min-h-[44px] rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Saving…' : 'Save entry'}
                </button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
