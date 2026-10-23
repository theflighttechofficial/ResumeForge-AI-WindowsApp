import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import type { TruthStatus } from '@resumeforge/shared';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/misc';

const META: Record<TruthStatus, { label: string; variant: 'success' | 'warning' | 'danger'; icon: typeof ShieldCheck; help: string }> = {
  SUPPORTED: { label: 'Supported', variant: 'success', icon: ShieldCheck, help: 'Every fact already appears in your resume. Safe to apply.' },
  INFERRED: { label: 'Verify first', variant: 'warning', icon: ShieldQuestion, help: 'Plausible, but connects facts in a new way. Please verify this before adding it.' },
  UNSUPPORTED: { label: 'Not in your resume', variant: 'danger', icon: ShieldAlert, help: 'Introduces facts you have not claimed. It will never be applied automatically.' },
};

export function TruthBadge({ status, reasons }: { status?: TruthStatus; reasons?: string[] }) {
  if (!status) return null;
  const m = META[status];
  return (
    <Tooltip content={<div className="grid gap-1"><div className="font-medium">{m.help}</div>{reasons?.slice(0, 3).map((r) => <div key={r} className="opacity-80">• {r}</div>)}</div>}>
      <span tabIndex={0} className="inline-flex"><Badge variant={m.variant}><m.icon /> {m.label}</Badge></span>
    </Tooltip>
  );
}
