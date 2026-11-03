import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Briefcase, ExternalLink, FileText, MessagesSquare, MoreHorizontal, PencilLine, Plus, ShieldCheck, Target, Trash2, Wand2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { JOB_STATUS_LABELS, JOB_STATUSES, type ApplicationReminder, type JobRecord, type JobStatus } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { qk, useInvalidate, useJobs, useResumes } from '@/lib/queries';
import { cn, scoreTone, timeAgo, toneText } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';
import { EmptyState, Skeleton } from '@/components/ui/misc';

const STATUS_LABEL = JOB_STATUS_LABELS;
const STATUS_DOT: Record<JobStatus, string> = { saved: 'bg-muted-foreground', applied: 'bg-primary', online_assessment: 'bg-info', interview: 'bg-warning', offer: 'bg-success', rejected: 'bg-danger' };

type Draft = { company: string; role: string; url: string; location: string; status: JobStatus; appliedAt: string; interviewAt: string; offer: string; resumeVersionId: string; notes: string; description: string };
const blank: Draft = { company: '', role: '', url: '', location: '', status: 'saved', appliedAt: '', interviewAt: '', offer: '', resumeVersionId: '', notes: '', description: '' };

function JobDialog({ job, onClose }: { job: JobRecord | null; onClose: () => void }) {
  const resumes = useResumes();
  const inv = useInvalidate();
  const [d, setD] = useState<Draft>(job ? { company: job.company, role: job.role, url: job.url, location: job.location, status: job.status, appliedAt: job.appliedAt?.slice(0, 10) ?? '', interviewAt: job.interviewAt ?? '', offer: job.offer ?? '', resumeVersionId: job.resumeVersionId ?? '', notes: job.notes, description: job.description } : blank);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...d, appliedAt: d.appliedAt || (d.status === 'applied' && !job?.appliedAt ? new Date().toISOString().slice(0, 10) : null), resumeVersionId: d.resumeVersionId || null, interviewAt: d.interviewAt || null };
      if (job) await api(`/jobs/${job.id}`, { method: 'PUT', body });
      else await api('/jobs', { body });
      await inv(qk.jobs, qk.analytics);
      toast.success(job ? 'Job updated' : 'Job saved');
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide title={job ? 'Edit job' : 'Add a job'} description="Track the role, the resume version you used and where the application stands.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company"><Input value={d.company} onChange={(e) => set('company', e.target.value)} /></Field>
          <Field label="Role"><Input value={d.role} onChange={(e) => set('role', e.target.value)} /></Field>
          <Field label="Status"><Select value={d.status} onValueChange={(v) => set('status', v as JobStatus)} options={JOB_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} ariaLabel="Status" /></Field>
          <Field label="Application date"><Input type="date" value={d.appliedAt} onChange={(e) => set('appliedAt', e.target.value)} /></Field>
          <Field label="Resume version"><Select value={d.resumeVersionId} onValueChange={(v) => set('resumeVersionId', v)} ariaLabel="Resume version" placeholder="None" options={[{ value: '', label: 'None' }, ...(resumes.data ?? []).map((r) => ({ value: r.id, label: r.name }))]} /></Field>
          <Field label="Interview" hint="Date and time, if scheduled"><Input type="datetime-local" value={d.interviewAt} onChange={(e) => set('interviewAt', e.target.value)} /></Field>
          <Field label="Offer" hint="Offer details, if any"><Input value={d.offer} onChange={(e) => set('offer', e.target.value.slice(0, 1000))} placeholder="e.g. Offer received — reply by 30 Oct" /></Field>
          <Field label="Location"><Input value={d.location} onChange={(e) => set('location', e.target.value)} /></Field>
          <Field label="Job posting URL" className="sm:col-span-2"><Input value={d.url} onChange={(e) => set('url', e.target.value)} placeholder="https://" /></Field>
        </div>
        <Field label="Job description" hint="Used for job intelligence and matching. Paste the full posting."><Textarea rows={6} value={d.description} onChange={(e) => set('description', e.target.value.slice(0, 30000))} /></Field>
        <Field label="Notes"><Textarea rows={3} value={d.notes} onChange={(e) => set('notes', e.target.value.slice(0, 5000))} placeholder="Recruiter name, referral, interview prep…" /></Field>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>{job ? 'Save changes' : 'Add job'}</Button></div>
      </DialogContent>
    </Dialog>
  );
}

function JobCard({ j, onEdit, onDelete, onStatus, resumeName }: { j: JobRecord; onEdit: () => void; onDelete: () => void; onStatus: (s: JobStatus) => void; resumeName?: string }) {
  return (
    <div className="grid gap-2 rounded-xl border bg-card p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{j.role || 'Untitled role'}</div>
          <div className="truncate text-xs text-muted-foreground">{j.company || '—'}{j.location ? ` · ${j.location}` : ''}</div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Job actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={onEdit}><PencilLine /> Edit</DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={`/match?job=${j.id}${j.resumeVersionId ? `&resume=${j.resumeVersionId}` : ''}`}><Target /> Match resume</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={`/optimize?job=${j.id}${j.resumeVersionId ? `&resume=${j.resumeVersionId}` : ''}`}><Wand2 /> Optimize for this job</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={`/ats?job=${j.id}${j.resumeVersionId ? `&resume=${j.resumeVersionId}` : ''}`}><ShieldCheck /> Check & tailor for this job</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={`/toolkit?tab=cover-letter&job=${j.id}${j.resumeVersionId ? `&resume=${j.resumeVersionId}` : ''}`}><FileText /> Write cover letter</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={`/toolkit?tab=interview&job=${j.id}${j.resumeVersionId ? `&resume=${j.resumeVersionId}` : ''}`}><MessagesSquare /> Interview prep</Link></DropdownMenuItem>
            {j.url && <DropdownMenuItem asChild><a href={j.url} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open posting</a></DropdownMenuItem>}
            <DropdownMenuSeparator />
            {JOB_STATUSES.filter((s) => s !== j.status).map((s) => <DropdownMenuItem key={s} onSelect={() => onStatus(s)}><span className={cn('size-2 rounded-full', STATUS_DOT[s])} /> Move to {STATUS_LABEL[s]}</DropdownMenuItem>)}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDelete} className="text-danger"><Trash2 /> Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className={cn('shrink-0 whitespace-nowrap font-semibold tabular-nums', toneText[scoreTone(j.atsScore)])}>ATS {j.atsScore ?? '—'}</span>
        {resumeName && <span className="truncate">· {resumeName}</span>}
      </div>
      {j.interviewAt && <div className="text-[11px] font-medium text-warning">Interview {new Date(j.interviewAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: j.interviewAt.includes('T') ? 'short' : undefined })}</div>}
      {j.offer && <div className="truncate text-[11px] font-medium text-success" title={j.offer}>Offer: {j.offer}</div>}
      <div className="text-[11px] text-muted-foreground">{j.appliedAt ? `Applied ${new Date(j.appliedAt).toLocaleDateString()}` : `Updated ${timeAgo(j.updatedAt)}`}</div>
    </div>
  );
}

export default function Jobs() {
  const jobs = useJobs();
  const resumes = useResumes();
  const inv = useInvalidate();
  const [editing, setEditing] = useState<JobRecord | null | 'new'>(null);
  const byStatus = useMemo(() => {
    const m = new Map<JobStatus, JobRecord[]>(JOB_STATUSES.map((s) => [s, []]));
    for (const j of jobs.data ?? []) m.get(j.status)!.push(j);
    return m;
  }, [jobs.data]);
  const reminders = useQuery({ queryKey: [...qk.jobs, 'reminders'], queryFn: () => api<{ reminders: ApplicationReminder[] }>('/tools/reminders').then((r) => r.reminders) });
  const resumeName = (id: string | null) => (id ? resumes.data?.find((r) => r.id === id)?.name : undefined);

  const setStatus = async (j: JobRecord, status: JobStatus) => {
    try {
      await api(`/jobs/${j.id}`, { method: 'PUT', body: { status, ...(status === 'applied' && !j.appliedAt ? { appliedAt: new Date().toISOString().slice(0, 10) } : {}) } });
      await inv(qk.jobs, qk.analytics);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const del = async (j: JobRecord) => {
    if (!window.confirm(`Delete ${j.role || 'this job'}?`)) return;
    try { await api(`/jobs/${j.id}`, { method: 'DELETE' }); await inv(qk.jobs, qk.analytics); } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div>
      <PageHeader eyebrow="Application tracker" title="Applications" description="Save roles, link the resume version you used, and track each application from Saved to Offer. Stored only on this computer." actions={<Button onClick={() => setEditing('new')}><Plus /> Add job</Button>} />
      {Boolean(reminders.data?.length) && (
        <div className="mb-4 grid gap-2 rounded-xl border bg-card p-3">
          <div className="flex items-center gap-2 text-sm font-medium"><BellRing className="size-4 text-warning" /> Next steps</div>
          <ul className="grid gap-1.5 text-sm">
            {reminders.data!.map((r) => (
              <li key={`${r.jobId}-${r.kind}`} className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{r.message}</span>
                {r.kind === 'interview' && <Button size="xs" variant="outline" asChild><Link to={`/toolkit?tab=interview&job=${r.jobId}`}>Prepare</Link></Button>}
                {r.kind === 'tailor' && <Button size="xs" variant="outline" asChild><Link to={`/ats?job=${r.jobId}`}>Tailor</Link></Button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {jobs.isLoading ? <Skeleton className="h-64" /> : !jobs.data?.length ? (
        <EmptyState icon={Briefcase} title="No saved jobs" description="Add a job description to match your resume against it and track your application." action={<Button onClick={() => setEditing('new')}><Plus /> Add job</Button>} />
      ) : (
        <div className="grid gap-3 overflow-x-auto pb-2 md:grid-cols-3 xl:grid-cols-6">
          {JOB_STATUSES.map((s) => (
            <div key={s} className="grid content-start gap-2 rounded-xl bg-muted/50 p-2">
              <div className="flex items-center gap-2 px-1 py-1 text-sm font-medium"><span className={cn('size-2 rounded-full', STATUS_DOT[s])} />{STATUS_LABEL[s]}<span className="ml-auto text-xs text-muted-foreground">{byStatus.get(s)!.length}</span></div>
              {byStatus.get(s)!.map((j) => <JobCard key={j.id} j={j} resumeName={resumeName(j.resumeVersionId)} onEdit={() => setEditing(j)} onDelete={() => del(j)} onStatus={(st) => setStatus(j, st)} />)}
              {byStatus.get(s)!.length === 0 && <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">Empty</div>}
            </div>
          ))}
        </div>
      )}
      {editing && <JobDialog job={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <p className="mt-6"><Badge variant="muted">Tip</Badge> <span className="text-xs text-muted-foreground">Use “Optimize for this job” to create a tailored resume version linked to the role.</span></p>
    </div>
  );
}
