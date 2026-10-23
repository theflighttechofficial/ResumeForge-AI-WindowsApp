import { useDeferredValue, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, CloudOff, Eye, Loader2, PencilLine, ScanSearch } from 'lucide-react';
import { analyzeResume, type JobIntelligence, type ResumeDocument } from '@resumeforge/shared';
import { useResumeEditor, type SaveState } from '@/hooks/useResumeEditor';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useJobs } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { ResumeEditor } from '@/components/resume/ResumeEditor';
import { ResumePreview } from '@/components/resume/ResumePreview';
import { ExportMenu, SectionOrderDialog, TemplatePicker } from '@/components/resume/LayoutControls';
import { ScoreRing } from '@/components/analysis/ScoreRing';
import { ScoreBreakdown } from '@/components/analysis/ScoreBreakdown';
import { SuggestionCard } from '@/components/analysis/SuggestionCard';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/lib/queries';

function SaveIndicator({ state, error }: { state: SaveState; error: string | null }) {
  const map = {
    idle: { i: Check, t: 'All changes saved', c: 'text-muted-foreground' },
    saved: { i: Check, t: 'Saved', c: 'text-muted-foreground' },
    dirty: { i: PencilLine, t: 'Unsaved changes', c: 'text-muted-foreground' },
    saving: { i: Loader2, t: 'Saving…', c: 'text-muted-foreground' },
    error: { i: CloudOff, t: error ?? 'Save failed', c: 'text-danger' },
  }[state];
  return <span className={cn('inline-flex items-center gap-1.5 text-xs', map.c)} role="status" aria-live="polite"><map.i className={cn('size-3.5', state === 'saving' && 'animate-spin')} />{map.t}</span>;
}

function LiveAnalysis({ doc, jobIntel, versionId }: { doc: ResumeDocument; jobIntel: JobIntelligence | null; versionId: string }) {
  const deferred = useDeferredValue(doc);
  const report = useMemo(() => analyzeResume(deferred, { job: jobIntel }), [deferred, jobIntel]);
  return (
    <div className="grid gap-4">
      <Card>
        <CardContent className="flex flex-col items-center gap-2 p-5">
          <ScoreRing value={report.scores.ats} size={116} sublabel={report.scores.mode === 'job' ? `Live vs ${report.job?.role}` : 'Live baseline (no job selected)'} />
          <p className="text-center text-xs text-muted-foreground">Updates as you type — computed locally, no AI calls.</p>
        </CardContent>
      </Card>
      <Card><CardContent className="p-5"><ScoreBreakdown scores={report.scores} /></CardContent></Card>
      <div className="grid gap-2">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Top suggestions</h3><Button variant="link" size="sm" asChild><Link to={`/analysis/${versionId}`}>Full analysis</Link></Button></div>
        {report.suggestions.slice(0, 6).map((s) => <SuggestionCard key={s.id} s={s} />)}
      </div>
    </div>
  );
}

export default function Builder() {
  const { id } = useParams();
  const ed = useResumeEditor(id);
  const jobs = useJobs();
  const qc = useQueryClient();
  const [jobId, setJobId] = useState<string>('');
  const isMobile = !useMediaQuery('(min-width: 768px)');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const effectiveJobId = jobId || ed.version?.jobId || '';
  const job = jobs.data?.find((j) => j.id === effectiveJobId);

  if (ed.loadError) {
    return <div className="flex flex-col items-center gap-3 py-20 text-center"><AlertCircle className="size-6 text-danger" /><p>We couldn’t load this resume.</p><Button asChild variant="outline"><Link to="/resumes">Back to resumes</Link></Button></div>;
  }
  if (!ed.doc || !ed.version) {
    return <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-[70vh]" /><Skeleton className="h-[70vh]" /></div>;
  }
  const doc = ed.doc;
  const version = ed.version;
  const ctx = { versionId: version.id, jobId: effectiveJobId || null, flush: ed.flush };

  const saveName = async () => {
    setRenaming(false);
    const n = name.trim();
    if (!n || n === version.name) return;
    try {
      await api(`/resumes/${version.id}`, { method: 'PUT', body: { name: n } });
      await qc.invalidateQueries({ queryKey: qk.resume(version.id) });
      await qc.invalidateQueries({ queryKey: qk.resumes });
    } catch {
      toast.error('Could not rename resume');
    }
  };

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <TemplatePicker doc={doc} update={ed.update} />
      <SectionOrderDialog doc={doc} update={ed.update} />
      <div className="w-full sm:w-56">
        <Select value={effectiveJobId} onValueChange={setJobId} ariaLabel="Target job" placeholder="Target job (optional)"
          options={[{ value: '', label: 'No target job' }, ...(jobs.data ?? []).map((j) => ({ value: j.id, label: j.role || 'Untitled role', hint: j.company }))]} />
      </div>
    </div>
  );

  const preview = <ResumePreview doc={doc} />;
  const analysis = <LiveAnalysis doc={doc} jobIntel={job?.intelligence ?? null} versionId={version.id} />;

  return (
    <div className="mx-auto max-w-[1600px]">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon-sm" asChild><Link to="/resumes" aria-label="Back to resumes"><ArrowLeft /></Link></Button>
        <div className="min-w-0 flex-1">
          {renaming ? (
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => e.key === 'Enter' && saveName()} className="h-8 max-w-sm" aria-label="Resume name" />
          ) : (
            <button className="flex max-w-full items-center gap-2 text-left text-lg font-semibold tracking-tight cursor-pointer" onClick={() => { setName(version.name); setRenaming(true); }}><span className="truncate">{version.name}</span><PencilLine className="size-3.5 shrink-0 text-muted-foreground" /></button>
          )}
          <SaveIndicator state={ed.state} error={ed.error} />
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Button variant="outline" size="sm" asChild><Link to={`/resumes/${version.id}/preview`}><Eye /> Preview</Link></Button>
          <Button variant="outline" size="sm" asChild><Link to={`/analysis/${version.id}`} onClick={() => void ed.flush()}><ScanSearch /> Analyze</Link></Button>
          <ExportMenu versionId={version.id} flush={ed.flush} />
        </div>
      </div>

      {/* Mobile: tabs EDIT | PREVIEW | ANALYZE · Tablet: stacked · Desktop: editor | preview */}
      {isMobile ? (
      <div>
        <Tabs defaultValue="edit">
          <TabsList className="grid w-full grid-cols-3"><TabsTrigger value="edit">Edit</TabsTrigger><TabsTrigger value="preview">Preview</TabsTrigger><TabsTrigger value="analyze">Analyze</TabsTrigger></TabsList>
          <TabsContent value="edit" className="grid gap-3">{toolbar}<ResumeEditor doc={doc} update={ed.update} ctx={ctx} /></TabsContent>
          <TabsContent value="preview">{preview}</TabsContent>
          <TabsContent value="analyze">{analysis}</TabsContent>
        </Tabs>
      </div>
      ) : (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          {toolbar}
          <ResumeEditor doc={doc} update={ed.update} ctx={ctx} />
        </div>
        <div className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pr-1 scrollbar-thin">
          <Tabs defaultValue="preview">
            <TabsList><TabsTrigger value="preview"><Eye /> Live preview</TabsTrigger><TabsTrigger value="analyze"><ScanSearch /> Live analysis</TabsTrigger></TabsList>
            <TabsContent value="preview" className="rounded-xl bg-muted/50 p-4">{preview}</TabsContent>
            <TabsContent value="analyze">{analysis}</TabsContent>
          </Tabs>
        </div>
      </div>
      )}
    </div>
  );
}
