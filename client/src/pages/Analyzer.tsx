import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { produce } from 'immer';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, Check, CircleDashed, FileText, Info, Loader2, ScanSearch, ShieldCheck, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { analyzeResume, type AISettings, type LocalAIStatus, type ParsedUpload, type ResumeDocument } from '@resumeforge/shared';
import { api, ApiError, errorMessage, reportClientError } from '@/lib/api';
import { aiAvailable, useApp } from '@/lib/app';
import { useCreateResume, useResumes } from '@/lib/queries';
import { cn, scoreTone, toneText } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { ResumeEditor } from '@/components/resume/ResumeEditor';
import { FormattingChecklist } from '@/components/analysis/FormattingChecklist';
import { ScoreRing } from '@/components/analysis/ScoreRing';

const PARSED_BY: Record<ParsedUpload['parsedBy'], string> = {
  rules: 'Rule-based reading',
  'local-ai': 'Layout classified by Local AI',
  cloud: 'Layout classified by Online AI',
};

/** "experience:exp_1:location" -> "Experience · location" */
const fieldLabel = (path: string) => {
  const [section, , field] = path.split(':');
  const name = section === 'personal' ? 'Header' : section.charAt(0).toUpperCase() + section.slice(1);
  return `${name} · ${field ?? ''}`;
};

const EXTRACT_STEPS = ['Contact information', 'Education', 'Experience', 'Skills', 'Projects', 'Certifications', 'Achievements', 'Resume structure'];
const STEP_KEYS = ['contact', 'education', 'experience', 'skills', 'projects', 'certifications', 'achievements', 'structure'];
const ACCEPT = '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

function Dropzone({ onFile, maxMb }: { onFile: (f: File) => void; maxMb: number }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      className={cn('flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed px-6 py-14 text-center transition-colors', over ? 'border-primary bg-accent/40' : 'border-border bg-subtle')}
    >
      <div className="flex size-12 items-center justify-center rounded-xl bg-accent"><Upload className="size-5 text-accent-foreground" /></div>
      <div>
        <div className="text-lg font-semibold">Drag & drop your resume</div>
        <div className="text-sm text-muted-foreground">or</div>
      </div>
      <Button onClick={() => input.current?.click()}>Browse files</Button>
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" aria-label="Upload resume file" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <p className="text-xs text-muted-foreground">PDF, DOCX or TXT · up to {maxMb} MB · processed on this computer</p>
    </div>
  );
}

function ParsingProgress({ fileName, result }: { fileName: string; result: ParsedUpload | null }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => Math.min(x + 1, EXTRACT_STEPS.length)), 380);
    return () => clearInterval(t);
  }, []);
  return (
    <Card className="mx-auto max-w-lg">
      <CardContent className="p-6">
        <div className="flex items-center gap-3">
          {result ? <Check className="size-5 text-success" /> : <Loader2 className="size-5 animate-spin text-primary" />}
          <div><div className="font-semibold">{result ? 'Resume parsed' : 'Parsing resume…'}</div><div className="text-xs text-muted-foreground">{fileName}</div></div>
        </div>
        <div className="mt-5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Extracting</div>
        <ul className="mt-2 grid gap-1.5">
          {EXTRACT_STEPS.map((s, i) => {
            const found = result?.sections.find((x) => x.key === STEP_KEYS[i]);
            const done = result ? true : i < tick;
            return (
              <motion.li key={s} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="flex items-center gap-2 text-sm">
                {!done ? <CircleDashed className="size-4 animate-pulse text-muted-foreground" /> : result && found && !found.found ? <X className="size-4 text-muted-foreground" /> : <Check className="size-4 text-success" />}
                <span className={cn(!done && 'text-muted-foreground')}>{s}</span>
                {result && found && <span className="ml-auto text-xs text-muted-foreground">{found.found ? (found.count !== undefined ? `${found.count} found` : 'found') : 'not found'}</span>}
              </motion.li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

export default function Analyzer() {
  const { config, ai, setAI } = useApp();
  const resumes = useResumes();
  const create = useCreateResume();
  const nav = useNavigate();
  const [stage, setStage] = useState<'select' | 'parsing' | 'review'>('select');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ParsedUpload | null>(null);
  const [doc, setDoc] = useState<ResumeDocument | null>(null);
  const [title, setTitle] = useState('');
  // "Use AI to help import" is a saved setting, off by default
  const useAI = Boolean(ai?.settings.importAssist);
  const maxMb = config?.limits.maxUploadMb ?? 5;
  const aiReady = aiAvailable(ai);
  const setUseAI = async (v: boolean) => {
    try {
      const patch: Partial<AISettings> = { importAssist: v };
      setAI((await api<{ ai: LocalAIStatus }>('/ai/settings', { method: 'PUT', body: patch })).ai);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const update = useCallback((recipe: (d: ResumeDocument) => void) => setDoc((d) => (d ? produce(d, recipe) : d)), []);

  const upload = async (file: File) => {
    if (file.size > maxMb * 1024 * 1024) { toast.error(`File is larger than ${maxMb} MB.`); return; }
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) { toast.error('Only PDF, DOCX and TXT files are supported.'); return; }
    setFileName(file.name);
    setResult(null);
    setStage('parsing');
    // Read the file into memory first: a file open in Word or still syncing in OneDrive can fail
    // to read mid-upload, which used to surface as a vague network error.
    let bytes: ArrayBuffer | null = null;
    for (let attempt = 0; attempt < 3 && !bytes; attempt++) {
      try { bytes = await file.arrayBuffer(); } catch { await new Promise((res) => setTimeout(res, 400)); }
    }
    if (!bytes || !bytes.byteLength) {
      toast.error('Could not read this file. Close it in Word (or wait for OneDrive to finish syncing) and try again.');
      setStage('select');
      return;
    }
    const send = () => {
      const form = new FormData();
      form.append('file', new Blob([bytes!], { type: file.type || 'application/octet-stream' }), file.name);
      form.append('useAI', String(useAI && aiReady));
      return api<ParsedUpload>('/resumes/upload', { form });
    };
    try {
      const started = Date.now();
      let r: ParsedUpload;
      try {
        r = await send();
      } catch (e) {
        // one automatic retry for transient failures (engine busy, network hiccup, server error)
        if (e instanceof ApiError && (e.status === 0 || e.status >= 500 || e.status === 429)) {
          await new Promise((res) => setTimeout(res, 800));
          r = await send();
        } else throw e;
      }
      setResult(r);
      await new Promise((res) => setTimeout(res, Math.max(0, 1600 - (Date.now() - started))));
      setDoc(r.document);
      setTitle(r.document.personal.name ? `${r.document.personal.name.split(' ')[0]}’s Resume` : file.name.replace(/\.[^.]+$/, ''));
      setStage('review');
    } catch (e) {
      reportClientError('resume upload', e);
      toast.error(errorMessage(e));
      setStage('select');
    }
  };

  const originalCheck = useMemo(() => (doc && result ? analyzeResume(doc, { signals: result.signals }) : null), [doc, result]);

  const save = async () => {
    if (!doc) return;
    try {
      const r = await create.mutateAsync({ title: title.trim() || 'Uploaded resume', document: doc, source: 'upload', fileId: result?.storedFileId });
      toast.success('Resume saved');
      nav(`/analysis/${r.id}?run=1`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div>
      <PageHeader eyebrow="Import resume" title={stage === 'review' ? 'Review parsed content' : 'Analyze a resume'} description={stage === 'review' ? 'Check what we extracted and fix anything we got wrong — then save to run the full ATS analysis.' : 'Upload your existing resume to see how an ATS reads it, or pick one you’ve already built.'} />
      <AnimatePresence mode="wait">
        {stage === 'select' && (
          <motion.div key="select" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div className="grid gap-3">
              <Dropzone onFile={upload} maxMb={maxMb} />
              <label className={cn('flex items-center gap-3 rounded-lg border p-3 text-sm', !aiReady && 'opacity-60')}>
                <Switch checked={useAI && aiReady} disabled={!aiReady} onCheckedChange={(v) => void setUseAI(v)} aria-label="Use AI to help import" />
                <div>
                  <div className="font-medium">Use AI to help import</div>
                  <div className="text-xs text-muted-foreground">{aiReady ? 'Off by default — the rules read the whole file on their own. When on, the AI only answers layout questions (which part is the job title, what an unusual heading means); it never writes or changes your text, and its answer is kept only if every word still matches your file.' : 'AI unavailable — the rule-based reader is used (it reads the whole file without AI).'}</div>
                </div>
              </label>
            </div>
            <Card>
              <CardHeader><CardTitle>Or analyze an existing resume</CardTitle><CardDescription>Resumes you’ve built or uploaded.</CardDescription></CardHeader>
              <CardContent>
                {resumes.data?.length ? (
                  <ul className="divide-y">
                    {resumes.data.slice(0, 8).map((r) => (
                      <li key={r.id}>
                        <Link to={`/analysis/${r.id}`} className="flex items-center gap-3 py-2.5 text-sm hover:text-primary">
                          <FileText className="size-4 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate">{r.name}</span>
                          <span className={cn('font-semibold tabular-nums', toneText[scoreTone(r.latestScore)])}>{r.latestScore ?? '—'}</span>
                          <ArrowRight className="size-3.5 text-muted-foreground" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No resumes yet.</p>}
              </CardContent>
            </Card>
          </motion.div>
        )}

        {stage === 'parsing' && <motion.div key="parsing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><ParsingProgress fileName={fileName} result={result} /></motion.div>}

        {stage === 'review' && doc && result && originalCheck && (
          <motion.div key="review" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="grid content-start gap-3">
              <Card>
                <CardContent className="flex flex-wrap items-end gap-3 p-4">
                  <Field label="Save as" className="min-w-56 flex-1" htmlFor="resume-title"><Input id="resume-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></Field>
                  <Button variant="ghost" onClick={() => setStage('select')}>Upload another</Button>
                  <Button onClick={save} loading={create.isPending}><ScanSearch /> Save & run full analysis</Button>
                </CardContent>
              </Card>
              {result.warnings.length > 0 && (
                <div className="grid gap-1.5 rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm">
                  <div className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 text-warning" /> Please double-check</div>
                  {result.warnings.map((w) => <div key={w} className="text-muted-foreground">• {w}</div>)}
                </div>
              )}
              {result.fidelity && result.fidelity.unplacedLines.length > 0 && (
                <div className="grid gap-2 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm" role="region" aria-label="Unplaced text">
                  <div className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 text-danger" /> Unplaced text</div>
                  <p className="text-xs text-muted-foreground">These lines from your file did not fit any field. Copy them where they belong so nothing is lost.</p>
                  <ul className="grid gap-1">
                    {result.fidelity.unplacedLines.map((l, i) => <li key={`${i}-${l}`} className="select-all rounded border bg-card px-2 py-1 font-mono text-xs">{l}</li>)}
                  </ul>
                </div>
              )}
              {result.lowConfidence.length > 0 && (
                <details className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm">
                  <summary className="flex cursor-pointer items-center gap-2 font-medium"><Info className="size-4 text-warning" /> {result.lowConfidence.length} field(s) to check</summary>
                  <p className="mt-1 text-xs text-muted-foreground">The reader was less sure where these values belong. They are highlighted in the editor below.</p>
                  <ul className="mt-2 grid gap-1 text-xs">
                    {result.lowConfidence.map((c) => <li key={c.path}><span className="font-medium">{fieldLabel(c.path)}</span>: “{c.value}” <span className="text-muted-foreground">({c.reason})</span></li>)}
                  </ul>
                </details>
              )}
              <ResumeEditor doc={doc} update={update} ctx={{ versionId: null, flush: async () => {} }} lowConfidence={result.lowConfidence} />
            </div>
            <div className="grid content-start gap-4 lg:sticky lg:top-6">
              <Card>
                <CardHeader>
                  <CardTitle>Original file — ATS readability</CardTitle>
                  <CardDescription>How parsers see <span className="font-medium text-foreground">{result.fileName}</span> ({result.fileType.toUpperCase()}{result.signals.pages ? `, ${result.signals.pages} page${result.signals.pages > 1 ? 's' : ''}` : ''}).</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <div className="flex items-center gap-4">
                    <ScoreRing value={originalCheck.scores.formatting} size={96} label="Formatting" />
                    <div className="grid gap-1 text-sm">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={result.aiUsed ? 'primary' : 'muted'}>{PARSED_BY[result.parsedBy]}</Badge>
                        <Badge variant={result.quality.score >= 85 ? 'success' : result.quality.score >= 70 ? 'warning' : 'danger'} title={result.quality.issues.join('\n')}>Reading quality {result.quality.score}/100</Badge>
                        {result.fidelity && (
                          <Badge variant={result.fidelity.coverage >= 1 && !result.fidelity.newWords.length ? 'success' : 'warning'} title={`${result.fidelity.placedTokens} of ${result.fidelity.sourceTokens} words placed; ${result.fidelity.newWords.length} new word(s)`}>
                            Words placed {Math.floor(result.fidelity.coverage * 1000) / 10}%
                          </Badge>
                        )}
                      </div>
                      {result.quality.issues.length > 0 && <ul className="text-xs text-muted-foreground">{result.quality.issues.slice(0, 4).map((i) => <li key={i}>• {i}</li>)}</ul>}
                      <p className="text-xs text-muted-foreground">Once saved, ResumeForge exports with ATS-safe templates, so layout issues in the original file won’t carry over.</p>
                    </div>
                  </div>
                  <FormattingChecklist checks={originalCheck.formatting} />
                  {result.droppedByVerification.length > 0 && (
                    <details className="rounded-lg border p-3 text-xs">
                      <summary className="flex cursor-pointer items-center gap-1.5 font-medium"><ShieldCheck className="size-3.5 text-success" /> AI suggestions rejected by the fidelity check</summary>
                      <ul className="mt-2 grid gap-0.5 text-muted-foreground">{result.droppedByVerification.map((d) => <li key={d}>{d}</li>)}</ul>
                    </details>
                  )}
                  <details className="rounded-lg border p-3 text-xs">
                    <summary className="flex cursor-pointer items-center gap-1.5 font-medium"><Info className="size-3.5" /> Raw text as extracted (what an ATS reads)</summary>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">{result.text}</pre>
                  </details>
                </CardContent>
              </Card>
              <p className="text-xs text-muted-foreground">Your original file is processed on this computer and is never exposed through a public URL.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
