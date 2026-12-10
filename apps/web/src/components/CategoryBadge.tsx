import React from 'react';

export interface CategoryStyle {
  bg: string;
  text: string;
  border: string;
  dot: string;
}

const BUILTIN_STYLES: Record<string, CategoryStyle> = {
  Banking: {
    bg: 'bg-emerald-500/15',
    text: 'text-emerald-600 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    dot: 'bg-emerald-500',
  },
  Email: {
    bg: 'bg-sky-500/15',
    text: 'text-sky-600 dark:text-sky-300',
    border: 'border-sky-500/30',
    dot: 'bg-sky-400',
  },
  Social: {
    bg: 'bg-violet-500/15',
    text: 'text-violet-600 dark:text-violet-300',
    border: 'border-violet-500/30',
    dot: 'bg-violet-400',
  },
  Shopping: {
    bg: 'bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dot: 'bg-amber-400',
  },
  Work: {
    bg: 'bg-slate-500/15',
    text: 'text-slate-600 dark:text-slate-300',
    border: 'border-slate-500/30',
    dot: 'bg-slate-400',
  },
  Other: {
    bg: 'bg-zinc-500/15',
    text: 'text-zinc-600 dark:text-zinc-300',
    border: 'border-zinc-500/30',
    dot: 'bg-zinc-400',
  },
};

const CUSTOM_PALETTE: CategoryStyle[] = [
  BUILTIN_STYLES.Banking!,
  BUILTIN_STYLES.Email!,
  BUILTIN_STYLES.Social!,
  BUILTIN_STYLES.Shopping!,
  BUILTIN_STYLES.Work!,
];

export function getCategoryStyle(category: string): CategoryStyle {
  if (BUILTIN_STYLES[category]) return BUILTIN_STYLES[category]!;
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return CUSTOM_PALETTE[hash % CUSTOM_PALETTE.length]!;
}

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0]![0] ?? '?';
  const second = words.length > 1 ? (words[1]![0] ?? '') : (words[0]![1] ?? '');
  return (first + second).toUpperCase();
}

export const EntryInitialTile: React.FC<{ name: string; category: string }> = ({
  name,
  category,
}) => {
  const style = getCategoryStyle(category);
  return (
    <span
      aria-hidden="true"
      className={`w-10 h-10 rounded-lg border flex items-center justify-center font-mono-secret text-sm font-semibold shrink-0 ${style.bg} ${style.text} ${style.border}`}
    >
      {getInitials(name)}
    </span>
  );
};
