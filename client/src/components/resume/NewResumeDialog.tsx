import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { FilePlus2, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { DEMO_JOBS, DEMO_RESUME, emptyResume, ResumeDocumentSchema } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { qk, useCreateResume, useInvalidate } from '@/lib/queries';
import { useApp } from '@/lib/app';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export function NewResumeDialog({ trigger }: { trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('Software Engineer Resume');
  const [start, setStart] = useState<'blank' | 'demo'>('blank');
  const create = useCreateResume();
  const nav = useNavigate();
  const { profile } = useApp();
  const submit = async () => {
    try {
      const p = profile?.preferences ?? {};
      // a blank resume starts from the resume defaults chosen in Settings
      const layout = { ...emptyResume().layout, ...(p.defaultTemplate ? { template: p.defaultTemplate } : {}), ...(p.paper ? { paper: p.paper } : {}), ...(p.margins ? { margins: p.margins } : {}), ...(p.font ? { font: p.font } : {}) };
      const base = start === 'demo' ? DEMO_RESUME : ResumeDocumentSchema.parse({ ...emptyResume(), layout, personal: { ...emptyResume().personal, name: profile?.fullName ?? '' } });
      const r = await create.mutateAsync({ title: title.trim() || 'My Resume', document: base });
      setOpen(false);
      nav(`/resumes/${r.id}/edit`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title="Create a resume" description="Start from scratch or explore with sample data. You can create tailored versions later.">
        <Field label="Resume name" htmlFor="new-title"><Input id="new-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></Field>
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            { k: 'blank' as const, icon: FilePlus2, t: 'Blank resume', d: 'Fill in your own details.' },
            { k: 'demo' as const, icon: FlaskConical, t: 'Sample resume', d: 'Fictional data to explore features.' },
          ].map((o) => (
            <button key={o.k} type="button" onClick={() => setStart(o.k)} className={cn('rounded-xl border p-4 text-left cursor-pointer', start === o.k && 'border-primary ring-2 ring-primary/20')}>
              <o.icon className="mb-2 size-5 text-primary" />
              <div className="text-sm font-medium">{o.t}</div>
              <div className="text-xs text-muted-foreground">{o.d}</div>
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit} loading={create.isPending}>Create & open builder</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One-click sample workspace: a demo resume plus three sample jobs. */
export function useLoadDemo() {
  const create = useCreateResume();
  const inv = useInvalidate();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await create.mutateAsync({ title: 'Software Engineer Resume (sample)', document: DEMO_RESUME });
      for (const j of DEMO_JOBS) await api('/jobs', { body: { company: j.company, role: j.role, description: j.description, status: 'saved' } });
      await api('/analyze/resume', { body: { versionId: r.id, persist: true } });
      await inv(qk.resumes, qk.jobs, ['analyses'], qk.analytics);
      toast.success('Sample resume and 3 sample jobs added');
      return r;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}
