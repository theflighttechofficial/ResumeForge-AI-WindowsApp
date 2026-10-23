import { ArrowDown, Check, CircleDot, TriangleAlert } from 'lucide-react';
import type { JobIntelligence, JobMatchReport, KeywordMatch } from '@resumeforge/shared';
import { cn, scoreTone, toneText } from '@/lib/utils';
import { ProgressBar } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { EvidenceList, KeywordChip } from './Keywords';

export function MatchBars({ match }: { match: JobMatchReport }) {
  const rows = [
    { label: 'Skills', v: match.skills },
    { label: 'Experience', v: match.experience },
    { label: 'Keywords', v: match.keywords },
    { label: 'Education', v: match.education },
  ];
  return (
    <div className="grid gap-4">
      <div>
        <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Overall alignment</div>
        <div className={cn('text-4xl font-semibold tabular-nums tracking-tight', toneText[scoreTone(match.overall)])}>{match.overall}%</div>
      </div>
      <div className="grid gap-3">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[88px_1fr_44px] items-center gap-3 text-sm">
            <span>{r.label}</span>
            <ProgressBar value={r.v} label={`${r.label} match`} />
            <span className="text-right tabular-nums font-medium">{r.v}%</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Experience: {match.yearsFound} yrs found{match.yearsRequired !== null ? ` vs ${match.yearsRequired}+ required` : ''}. Weights: skills 35%, keywords 30%, experience 25%, education 10%.
      </p>
    </div>
  );
}

export function StrongMatches({ items }: { items: KeywordMatch[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">No direct keyword matches yet.</p>;
  return (
    <ul className="divide-y">
      {items.slice(0, 14).map((k) => (
        <li key={k.term} className="py-3">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm">
              <Check className="size-4 text-success" aria-hidden />
              <span className="font-medium">{k.term}</span>
              <Badge variant="muted">{k.importance === 'critical' ? 'Critical' : k.importance === 'important' ? 'Important' : 'Nice'}</Badge>
              <span className="ml-auto text-xs text-muted-foreground">found in {k.evidence.length} place{k.evidence.length === 1 ? '' : 's'}</span>
            </summary>
            <div className="ml-6 mt-2"><EvidenceList evidence={k.evidence} /></div>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function SkillGapPanel({ match, resumeSkillCount }: { match: JobMatchReport; resumeSkillCount: number }) {
  const required = match.strong.length + match.missing.length;
  const cols = [
    { key: 'critical', title: 'Critical', items: match.gaps.critical, note: 'Required in the job description' },
    { key: 'important', title: 'Important', items: match.gaps.important, note: 'Mentioned in responsibilities or repeatedly' },
    { key: 'nice', title: 'Nice to have', items: match.gaps.nice, note: 'Preferred / bonus' },
  ];
  const Step = ({ label, value, tone }: { label: string; value: number; tone?: string }) => (
    <div className="rounded-lg border px-3 py-2 text-center">
      <div className={cn('text-xl font-semibold tabular-nums', tone)}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr]">
        <Step label="Your skills" value={resumeSkillCount} />
        <ArrowDown className="mx-auto hidden size-4 -rotate-90 text-muted-foreground sm:block" />
        <Step label="Job requirements" value={required} />
        <ArrowDown className="mx-auto hidden size-4 -rotate-90 text-muted-foreground sm:block" />
        <Step label="Overlap" value={match.strong.length} tone="text-success" />
        <ArrowDown className="mx-auto hidden size-4 -rotate-90 text-muted-foreground sm:block" />
        <Step label="Skill gaps" value={match.missing.length} tone="text-warning" />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {cols.map((c) => (
          <div key={c.key} className="rounded-xl border p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {c.key === 'critical' ? <TriangleAlert className="size-4 text-danger" /> : <CircleDot className={cn('size-4', c.key === 'important' ? 'text-warning' : 'text-muted-foreground')} />}
              {c.title} <span className="font-normal text-muted-foreground">({c.items.length})</span>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">{c.note}</p>
            <div className="flex flex-wrap gap-1.5">{c.items.length ? c.items.map((k) => <KeywordChip key={k.term} k={k} />) : <span className="text-sm text-muted-foreground">None</span>}</div>
          </div>
        ))}
      </div>
      <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
        A gap is not an instruction to add the skill. If you have real experience with it, add the project or role where you used it. If not, treat it as a learning goal — never list skills you don’t have.
      </p>
    </div>
  );
}

export function ResponsibilityCoverage({ match }: { match: JobMatchReport }) {
  if (!match.responsibilities.length) return null;
  return (
    <ul className="grid gap-2">
      {match.responsibilities.map((r) => (
        <li key={r.text} className="rounded-lg border p-3 text-sm">
          <div className="flex items-start gap-2">
            {r.score >= 0.3 ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Covered" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-label="Not clearly covered" />}
            <div>
              <div>{r.text}</div>
              {r.bestEvidence ? <div className="mt-1 text-xs text-muted-foreground">Closest: {r.bestEvidence.label} — “{r.bestEvidence.snippet}”</div> : <div className="mt-1 text-xs text-muted-foreground">No bullet clearly covers this.</div>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function JobIntelligenceCard({ job }: { job: JobIntelligence }) {
  const List = ({ title, items }: { title: string; items: string[] }) =>
    items.length ? (
      <div>
        <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</div>
        <div className="flex flex-wrap gap-1.5">{items.map((i) => <Badge key={i} variant="outline" className="font-normal">{i}</Badge>)}</div>
      </div>
    ) : null;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Role</div>
          <div className="text-lg font-semibold">{job.role}</div>
          {job.company && <div className="text-sm text-muted-foreground">{job.company}</div>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {job.experience.text && <Badge variant="primary">Experience: {job.experience.text}</Badge>}
          {job.seniority !== 'unknown' && <Badge variant="muted" className="capitalize">{job.seniority}</Badge>}
          <Badge variant="muted">{job.source === 'ai' ? 'AI-enriched' : 'Rule-based'}</Badge>
        </div>
      </div>
      <List title="Required skills" items={job.requiredSkills} />
      <List title="Preferred skills" items={job.preferredSkills} />
      <List title="Tools & platforms" items={job.tools} />
      <List title="Domain & methodologies" items={job.domain} />
      <List title="Soft skills" items={job.softSkills} />
      <List title="Certifications" items={job.certifications} />
      {job.responsibilities.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Key responsibilities</div>
          <ul className="grid gap-1 text-sm">{job.responsibilities.slice(0, 8).map((r) => <li key={r} className="flex gap-2"><span className="text-muted-foreground">•</span>{r}</li>)}</ul>
        </div>
      )}
      {job.education.length > 0 && <List title="Education" items={job.education} />}
    </div>
  );
}
