import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Eye, FilePlus2, Files, GitBranch, History, MoreHorizontal, PencilLine, RotateCcw, ScanSearch, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { ResumeVersionRecord, ResumeVersionSummary } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { qk, useHistory, useInvalidate, useJobs, useResumes } from '@/lib/queries';
import { cn, scoreTone, timeAgo, toneText } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DrawerContent } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';
import { Field, Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { NewResumeDialog } from '@/components/resume/NewResumeDialog';

function HistoryDrawer({ version, onClose }: { version: ResumeVersionSummary; onClose: () => void }) {
  const h = useHistory(version.id);
  const inv = useInvalidate();
  const restore = async (hid: string) => {
    try {
      await api(`/resumes/${version.id}/history/${hid}/restore`, { body: {} });
      await inv(qk.resume(version.id), qk.history(version.id), qk.resumes);
      toast.success('Version restored. The state before restoring was saved too.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DrawerContent title="Version history" description={`Snapshots of “${version.name}” taken before major changes.`}>
        {h.isLoading ? <Skeleton className="h-24" /> : h.data?.length ? (
          <ul className="grid gap-2">
            {h.data.map((e) => (
              <li key={e.id} className="flex items-center gap-3 rounded-lg border p-3 text-sm">
                <History className="size-4 text-muted-foreground" />
                <div className="flex-1"><div className="font-medium">{e.reason}</div><div className="text-xs text-muted-foreground">{new Date(e.createdAt).toLocaleString()}</div></div>
                <Button size="sm" variant="outline" onClick={() => restore(e.id)}><RotateCcw /> Restore</Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No snapshots yet. Snapshots are created automatically before optimizations and restores.</p>}
      </DrawerContent>
    </Dialog>
  );
}

function DuplicateDialog({ version, onClose }: { version: ResumeVersionSummary; onClose: () => void }) {
  const jobs = useJobs();
  const inv = useInvalidate();
  const nav = useNavigate();
  const [name, setName] = useState(`${version.name} (copy)`);
  const [jobId, setJobId] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ resume: ResumeVersionRecord }>(`/resumes/${version.id}/duplicate`, { body: { name: name.trim() || 'Untitled version', jobId: jobId || null } });
      await inv(qk.resumes);
      toast.success('Version created');
      onClose();
      nav(`/resumes/${r.resume.id}/edit`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Create a tailored version" description="Copy this resume and tailor it for a specific job. The original stays unchanged.">
        <Field label="Version name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
        <Field label="Target job (optional)"><Select value={jobId} onValueChange={(v) => { setJobId(v); const j = jobs.data?.find((x) => x.id === v); if (j) setName(`${[j.company, j.role].filter(Boolean).join(' ')}`.slice(0, 120) || name); }} ariaLabel="Target job" placeholder="None" options={[{ value: '', label: 'None' }, ...(jobs.data ?? []).map((j) => ({ value: j.id, label: j.role || 'Untitled', hint: j.company }))]} /></Field>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={busy}><GitBranch /> Create version</Button></div>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ version, siblings, onClose }: { version: ResumeVersionSummary; siblings: number; onClose: () => void }) {
  const inv = useInvalidate();
  const [busy, setBusy] = useState(false);
  const del = async () => {
    setBusy(true);
    try {
      await api(`/resumes/${version.id}`, { method: 'DELETE' });
      await inv(qk.resumes, ['analyses'], qk.analytics);
      toast.success('Deleted');
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Delete “${version.name}”?`} description={version.isMaster && siblings > 0 ? `This is the master resume. Deleting it also deletes its ${siblings} tailored version${siblings === 1 ? '' : 's'}, analyses and history.` : 'This deletes the version, its analyses and history. This cannot be undone.'}>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="destructive" onClick={del} loading={busy}><Trash2 /> Delete</Button></div>
      </DialogContent>
    </Dialog>
  );
}

function Row({ v, child, jobLabel, onAction }: { v: ResumeVersionSummary; child?: boolean; jobLabel?: string; onAction: (a: 'dup' | 'hist' | 'del') => void }) {
  return (
    <div className={cn('flex items-center gap-3 px-4 py-3', child && 'pl-10')}>
      {child ? <GitBranch className="size-4 shrink-0 text-muted-foreground" /> : <Files className="size-4 shrink-0 text-primary" />}
      <div className="min-w-0 flex-1">
        <Link to={`/resumes/${v.id}/edit`} className="block truncate text-sm font-medium hover:underline">{v.name}</Link>
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {v.isMaster ? <span>Master</span> : <span className="capitalize">{v.source === 'optimizer' ? 'Optimized' : 'Tailored'}</span>}
          {jobLabel && <><span>·</span><span className="truncate">for {jobLabel}</span></>}
          <span>·</span><span className="capitalize">{v.template}</span>
          <span>·</span><span>updated {timeAgo(v.updatedAt)}</span>
        </div>
      </div>
      <div className="text-right">
        <div className={cn('text-sm font-semibold tabular-nums', toneText[scoreTone(v.latestScore)])}>{v.latestScore ?? '—'}</div>
        <div className="text-[11px] text-muted-foreground">ATS</div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${v.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem asChild><Link to={`/resumes/${v.id}/edit`}><PencilLine /> Edit</Link></DropdownMenuItem>
          <DropdownMenuItem asChild><Link to={`/resumes/${v.id}/preview`}><Eye /> Preview & export</Link></DropdownMenuItem>
          <DropdownMenuItem asChild><Link to={`/analysis/${v.id}`}><ScanSearch /> Analyze</Link></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onAction('dup')}><Copy /> Duplicate / tailor</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onAction('hist')}><History /> History</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => onAction('del')} className="text-danger"><Trash2 /> Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export default function Versions() {
  const resumes = useResumes();
  const jobs = useJobs();
  const [dialog, setDialog] = useState<{ kind: 'dup' | 'hist' | 'del'; v: ResumeVersionSummary } | null>(null);
  const groups = new Map<string, ResumeVersionSummary[]>();
  for (const v of resumes.data ?? []) groups.set(v.resumeId, [...(groups.get(v.resumeId) ?? []), v]);
  const jobLabel = (id: string | null) => {
    const j = id ? jobs.data?.find((x) => x.id === id) : undefined;
    return j ? [j.role, j.company].filter(Boolean).join(' · ') : undefined;
  };

  return (
    <div>
      <PageHeader eyebrow="My Resumes" title="Resumes & versions" description="Keep one master resume and a tailored version for every role. Optimization never overwrites the master." actions={<>
        <Button variant="outline" asChild><Link to="/resumes/import"><Upload /> Import resume</Link></Button>
        <NewResumeDialog trigger={<Button><FilePlus2 /> New resume</Button>} />
      </>} />
      {resumes.isLoading ? <div className="grid gap-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div> : groups.size === 0 ? (
        <EmptyState icon={Files} title="No resumes yet" description="Create or upload your first resume." action={<NewResumeDialog trigger={<Button><FilePlus2 /> New resume</Button>} />} />
      ) : (
        <div className="grid gap-4">
          {[...groups.values()].map((list) => {
            const master = list.find((x) => x.isMaster) ?? list[0];
            const children = list.filter((x) => x.id !== master.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            return (
              <Card key={master.resumeId} className="overflow-hidden">
                <div className="flex items-center justify-between border-b bg-subtle px-4 py-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{master.resumeTitle}</span>
                  <Badge variant="muted">{list.length} version{list.length === 1 ? '' : 's'}</Badge>
                </div>
                <div className="divide-y">
                  <Row v={master} jobLabel={jobLabel(master.jobId)} onAction={(k) => setDialog({ kind: k, v: master })} />
                  {children.map((c) => <Row key={c.id} v={c} child jobLabel={jobLabel(c.jobId)} onAction={(k) => setDialog({ kind: k, v: c })} />)}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {dialog?.kind === 'dup' && <DuplicateDialog version={dialog.v} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'hist' && <HistoryDrawer version={dialog.v} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'del' && <DeleteDialog version={dialog.v} siblings={(groups.get(dialog.v.resumeId)?.length ?? 1) - 1} onClose={() => setDialog(null)} />}
    </div>
  );
}
