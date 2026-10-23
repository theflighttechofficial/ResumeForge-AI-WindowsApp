import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.round(diff / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString();
}

export type Tone = 'good' | 'ok' | 'warn' | 'bad' | 'none';

export function scoreTone(score: number | null | undefined): Tone {
  if (score === null || score === undefined) return 'none';
  if (score >= 80) return 'good';
  if (score >= 65) return 'ok';
  if (score >= 45) return 'warn';
  return 'bad';
}

export const toneText: Record<Tone, string> = {
  good: 'text-success',
  ok: 'text-primary',
  warn: 'text-warning',
  bad: 'text-danger',
  none: 'text-muted-foreground',
};
export const toneBg: Record<Tone, string> = {
  good: 'bg-success',
  ok: 'bg-primary',
  warn: 'bg-warning',
  bad: 'bg-danger',
  none: 'bg-muted-foreground',
};
export const toneLabel: Record<Tone, string> = {
  good: 'Strong',
  ok: 'Good',
  warn: 'Needs work',
  bad: 'Weak',
  none: 'Not analyzed',
};

export function pluralize(n: number, word: string, plural = `${word}s`) {
  return `${n} ${n === 1 ? word : plural}`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
