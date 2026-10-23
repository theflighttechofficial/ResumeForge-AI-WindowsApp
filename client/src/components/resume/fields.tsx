import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/input';

/** Textarea that grows with its content. */
export function AutoTextarea({ value, onChange, className, ...rest }: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, 400)}px`;
  }, [value]);
  return <Textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value)} className={cn('min-h-9 resize-none py-1.5', className)} {...rest} />;
}

/** Chip input for skills / technologies. Enter or comma adds; paste splits lists. */
export function TagInput({ value, onChange, placeholder, ariaLabel }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; ariaLabel?: string }) {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const items = raw.split(/\s*[,;|\n]\s*/).map((s) => s.trim()).filter(Boolean).map((s) => s.slice(0, 60));
    const existing = new Set(value.map((v) => v.toLowerCase()));
    const next = [...value];
    for (const i of items) if (!existing.has(i.toLowerCase())) { next.push(i); existing.add(i.toLowerCase()); }
    onChange(next);
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && draft.trim()) { e.preventDefault(); add(draft); }
    if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring/40">
      {value.map((v, i) => (
        <span key={v + i} className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-xs font-medium">
          {v}
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded text-muted-foreground hover:text-foreground cursor-pointer" aria-label={`Remove ${v}`}><X className="size-3" /></button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => draft.trim() && add(draft)}
        onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/[,;\n|]/.test(t)) { e.preventDefault(); add(t); } }}
        placeholder={value.length ? '' : placeholder}
        aria-label={ariaLabel}
        className="min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
      />
    </div>
  );
}
