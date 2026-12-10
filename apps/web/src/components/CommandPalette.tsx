import React, { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Search, X } from 'lucide-react';
import type { VaultEntry } from '../types/vault';
import { EntryInitialTile } from './CategoryBadge';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: VaultEntry[];
  onSelectEntry: (entryId: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onOpenChange,
  entries,
  onSelectEntry,
}) => {
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 8);
    return entries
      .filter((e) => {
        const text = [
          e.name,
          e.category,
          e.purpose,
          ...e.fields.map((f) => `${f.label} ${f.secret ? '' : f.value}`),
        ]
          .join(' ')
          .toLowerCase();
        return text.includes(q);
      })
      .slice(0, 10);
  }, [entries, query]);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery('');
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content className="fixed z-50 left-1/2 top-[15%] -translate-x-1/2 w-[min(540px,calc(100vw-24px))] rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-2xl overflow-hidden">
          <Dialog.Title className="sr-only">Quick search vault entries</Dialog.Title>
          <div className="flex items-center gap-3 px-4 border-b border-[var(--line)]">
            <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Jump to an entry, category, or username…"
              className="flex-1 min-h-[52px] bg-transparent text-sm focus:outline-none"
            />
            <Dialog.Close
              aria-label="Close search"
              className="p-2 text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </Dialog.Close>
          </div>
          <div className="max-h-80 overflow-y-auto p-2 space-y-1">
            {results.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--muted)]">
                No matching entries found.
              </p>
            ) : (
              results.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    onSelectEntry(entry.id);
                    onOpenChange(false);
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--accent-soft)] text-left cursor-pointer min-h-[48px]"
                >
                  <EntryInitialTile name={entry.name} category={entry.category} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-sm truncate">{entry.name}</div>
                    <div className="text-xs text-[var(--muted)] truncate">
                      {entry.category === 'Other' && entry.purpose
                        ? `Other: ${entry.purpose}`
                        : entry.category}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
