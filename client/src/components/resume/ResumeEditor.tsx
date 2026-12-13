import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import {
  allSkills,
  newId,
  normalizeLayout,
  SECTION_LABELS,
  type EntrySection as EntrySectionKey,
  type Hackathon,
  type LowConfidenceField,
  type Project,
  type ProjectSection as ProjectSectionKey,
  type ResumeDocument,
  type SectionKey,
} from '@resumeforge/shared';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Switch, Tooltip } from '@/components/ui/misc';
import { AutoTextarea, TagInput } from './fields';
import { BulletListEditor } from './BulletListEditor';
import { SummaryGeneratorDialog } from './AssistDialogs';

export type Updater = (recipe: (draft: ResumeDocument) => void) => void;

/** Fields the importer placed with low confidence: "<section>:<item id>:<field>" -> reason. */
const LowConfidence = createContext<Map<string, string>>(new Map());

/** A Field that is highlighted when the importer was unsure about its value. */
function CheckField({ path, label, hint, className, htmlFor, children }: { path: string; label: string; hint?: ReactNode; className?: string; htmlFor?: string; children: ReactNode }) {
  const reason = useContext(LowConfidence).get(path);
  return (
    <Field label={label} htmlFor={htmlFor} className={cn(className, reason && 'rounded-md bg-warning/8 p-1.5 ring-2 ring-warning/50')} hint={reason ? <span className="text-warning">Check this field: {reason}.</span> : hint}>
      {children}
    </Field>
  );
}

export interface EditorContext {
  versionId: string | null;
  jobId?: string | null;
  flush: () => Promise<void>;
}

function Section({ title, count, hidden, onToggleHidden, children, defaultOpen = true, extra }: { title: string; count?: number; hidden?: boolean; onToggleHidden?: () => void; children: ReactNode; defaultOpen?: boolean; extra?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={cn('rounded-xl border bg-card', hidden && 'opacity-60')}>
      <div className="flex items-center gap-2 px-4 py-3">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex flex-1 items-center gap-2 text-left cursor-pointer" aria-expanded={open}>
          <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', !open && '-rotate-90')} />
          <span className="text-sm font-semibold">{title}</span>
          {count !== undefined && <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">{count}</span>}
          {hidden && <span className="text-xs text-muted-foreground">(hidden in this version)</span>}
        </button>
        {extra}
        {onToggleHidden && (
          <Tooltip content={hidden ? 'Show section' : 'Hide section in this version'}>
            <Button type="button" variant="ghost" size="icon-sm" onClick={onToggleHidden} aria-label={hidden ? `Show ${title}` : `Hide ${title}`}>{hidden ? <EyeOff /> : <Eye />}</Button>
          </Tooltip>
        )}
      </div>
      {open && <div className="grid gap-3 border-t px-4 py-4">{children}</div>}
    </section>
  );
}

function ItemCard({ title, subtitle, onUp, onDown, onRemove, children, defaultOpen }: { title: string; subtitle?: string; onUp?: () => void; onDown?: () => void; onRemove: () => void; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen ?? !title);
  return (
    <div className="rounded-lg border bg-background">
      <div className="flex items-center gap-1 px-3 py-2">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer" aria-expanded={open}>
          <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
          <span className="truncate text-sm font-medium">{title || 'Untitled'}</span>
          {subtitle && <span className="truncate text-xs text-muted-foreground">{subtitle}</span>}
        </button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onUp} disabled={!onUp} aria-label="Move up"><ArrowUp /></Button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onDown} disabled={!onDown} aria-label="Move down"><ArrowDown /></Button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Remove item"><Trash2 className="text-muted-foreground" /></Button>
      </div>
      {open && <div className="grid gap-3 border-t p-3">{children}</div>}
    </div>
  );
}

function moveIn<T>(arr: T[], i: number, d: -1 | 1) {
  const j = i + d;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
}

const grid2 = 'grid gap-3 sm:grid-cols-2';

const ENTRY_COPY: Record<EntrySectionKey, { title: string; org: string; add: string; titlePh: string; orgPh: string; current: string; prefix: string }> = {
  experience: { title: 'Job title', org: 'Company', add: 'Add position', titlePh: 'Software Engineer', orgPh: 'XYZ Technologies', current: 'I currently work here', prefix: 'exp' },
  internships: { title: 'Internship title', org: 'Company', add: 'Add internship', titlePh: 'Data Analyst Intern', orgPh: 'L&T Construction', current: 'Ongoing', prefix: 'int' },
  research: { title: 'Role', org: 'Lab / institution', add: 'Add research', titlePh: 'Undergraduate Research Assistant', orgPh: 'NLP Lab, XYZ University', current: 'Ongoing', prefix: 'res' },
  leadership: { title: 'Position', org: 'Organisation / club', add: 'Add leadership role', titlePh: 'Technical Lead', orgPh: 'ACM Student Chapter', current: 'Current role', prefix: 'lead' },
};

/** Experience-shaped sections: experience, internships, research, leadership. */
function EntrySection({ section, doc, update, ctx, hidden, onToggle }: { section: EntrySectionKey; doc: ResumeDocument; update: Updater; ctx: EditorContext; hidden: boolean; onToggle: () => void }) {
  const list = doc[section];
  const c = ENTRY_COPY[section];
  const vid = ctx.versionId ?? '';
  return (
    <Section title={SECTION_LABELS[section]} count={list.length} hidden={hidden} onToggleHidden={onToggle} defaultOpen={section === 'experience' || list.length > 0}>
      {list.map((e, i) => (
        <ItemCard key={e.id} title={e.role} subtitle={e.company} onUp={i > 0 ? () => update((d) => moveIn(d[section], i, -1)) : undefined} onDown={i < list.length - 1 ? () => update((d) => moveIn(d[section], i, 1)) : undefined} onRemove={() => update((d) => { d[section].splice(i, 1); })}>
          <div className={grid2}>
            <CheckField path={`${section}:${e.id}:role`} label={c.title}><Input value={e.role} onChange={(ev) => update((d) => { d[section][i].role = ev.target.value; })} placeholder={c.titlePh} /></CheckField>
            <CheckField path={`${section}:${e.id}:company`} label={c.org}><Input value={e.company} onChange={(ev) => update((d) => { d[section][i].company = ev.target.value; })} placeholder={c.orgPh} /></CheckField>
            <CheckField path={`${section}:${e.id}:location`} label="Location"><Input value={e.location} onChange={(ev) => update((d) => { d[section][i].location = ev.target.value; })} placeholder="Chennai, India" /></CheckField>
            <div className="grid grid-cols-[1fr_1fr_0.8fr] gap-2">
              <CheckField path={`${section}:${e.id}:dates`} label="Start"><Input value={e.startDate} onChange={(ev) => update((d) => { d[section][i].startDate = ev.target.value; })} placeholder="Jan 2025" /></CheckField>
              <Field label="End"><Input value={e.current ? 'Present' : e.endDate} disabled={e.current} onChange={(ev) => update((d) => { d[section][i].endDate = ev.target.value; })} placeholder="Jun 2025" /></Field>
              <Field label="Note"><Input value={e.endNote} onChange={(ev) => update((d) => { d[section][i].endNote = ev.target.value; })} placeholder="(expected)" aria-label="Note after the end date" /></Field>
            </div>
          </div>
          <CheckField path={`${section}:${e.id}:subtitle`} label="Line under the title (optional)" hint="A department, team or project name shown under the title.">
            <Input value={e.subtitle} onChange={(ev) => update((d) => { d[section][i].subtitle = ev.target.value; })} placeholder="Project: Demand forecasting" />
          </CheckField>
          {(section === 'research' || e.venue) && (
            <CheckField path={`${section}:${e.id}:venue`} label="Venue / status (optional)">
              <Input value={e.venue} onChange={(ev) => update((d) => { d[section][i].venue = ev.target.value; })} placeholder="Submitted to …" />
            </CheckField>
          )}
          <label className="flex items-center gap-2 text-sm"><Switch checked={e.current} onCheckedChange={(v) => update((d) => { d[section][i].current = v; })} /> {c.current}</label>
          <Field label="Bullets" hint="Action + Task + Technology + Impact. The dot shows an instant quality check; the wand asks the local AI for truth-checked rewrites.">
            <BulletListEditor bullets={e.bullets} onChange={(b) => update((d) => { d[section][i].bullets = b; })} versionId={vid} itemId={e.id} jobId={ctx.jobId} flush={ctx.flush} />
          </Field>
        </ItemCard>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d[section].push({ id: newId(c.prefix), company: '', role: '', location: '', startDate: '', endDate: '', current: false, subtitle: '', endNote: '', venue: '', bullets: [''] }); })}><Plus /> {c.add}</Button>
    </Section>
  );
}

const PROJECT_COPY: Record<ProjectSectionKey, { name: string; add: string; desc: string; prefix: string }> = {
  projects: { name: 'Project name', add: 'Add project', desc: 'One-line description', prefix: 'proj' },
  hackathons: { name: 'Project / team name', add: 'Add hackathon or competition', desc: 'What you built (one line)', prefix: 'hack' },
  openSource: { name: 'Repository / project', add: 'Add contribution', desc: 'What the project is (one line)', prefix: 'oss' },
};

/** Project-shaped sections: projects, hackathons, open source. */
function ProjectSection({ section, doc, update, ctx, hidden, onToggle }: { section: ProjectSectionKey; doc: ResumeDocument; update: Updater; ctx: EditorContext; hidden: boolean; onToggle: () => void }) {
  const list = doc[section] as Array<Project & Partial<Hackathon>>;
  const c = PROJECT_COPY[section];
  const vid = ctx.versionId ?? '';
  const set = (i: number, k: string, v: unknown) => update((d) => { ((d[section] as unknown as Array<Record<string, unknown>>)[i])[k] = v; });
  return (
    <Section title={SECTION_LABELS[section]} count={list.length} hidden={hidden} onToggleHidden={onToggle} defaultOpen={section === 'projects' || list.length > 0}>
      {list.map((p, i) => (
        <ItemCard key={p.id} title={p.name} subtitle={section === 'hackathons' ? p.event : p.technologies.slice(0, 3).join(', ')} onUp={i > 0 ? () => update((d) => moveIn(d[section] as Project[], i, -1)) : undefined} onDown={i < list.length - 1 ? () => update((d) => moveIn(d[section] as Project[], i, 1)) : undefined} onRemove={() => update((d) => { (d[section] as Project[]).splice(i, 1); })}>
          <div className={grid2}>
            <CheckField path={`${section}:${p.id}:name`} label={c.name}><Input value={p.name} onChange={(ev) => set(i, 'name', ev.target.value)} /></CheckField>
            <CheckField path={`${section}:${p.id}:link`} label="Link (optional)"><Input value={p.link} onChange={(ev) => set(i, 'link', ev.target.value)} placeholder="github.com/you/project" /></CheckField>
            {section !== 'hackathons' && (
              <CheckField path={`${section}:${p.id}:context`} label="Context (optional)" className="sm:col-span-2"><Input value={p.context} onChange={(ev) => set(i, 'context', ev.target.value)} placeholder="Personal project, 2026" /></CheckField>
            )}
            {section === 'hackathons' && (
              <>
                <Field label="Event"><Input value={p.event ?? ''} onChange={(ev) => set(i, 'event', ev.target.value)} placeholder="Smart India Hackathon 2025" /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Date"><Input value={p.date ?? ''} onChange={(ev) => set(i, 'date', ev.target.value)} placeholder="Dec 2025" /></Field>
                  <Field label="Result (optional)"><Input value={p.result ?? ''} onChange={(ev) => set(i, 'result', ev.target.value)} placeholder="Finalist" /></Field>
                </div>
              </>
            )}
          </div>
          <CheckField path={`${section}:${p.id}:description`} label={c.desc}><AutoTextarea value={p.description} onChange={(v) => set(i, 'description', v)} aria-label={c.desc} /></CheckField>
          <CheckField path={`${section}:${p.id}:technologies`} label="Technologies"><TagInput value={p.technologies} onChange={(v) => set(i, 'technologies', v)} ariaLabel="Technologies" /></CheckField>
          <Field label={section === 'openSource' ? 'Your contributions' : 'Bullets'}><BulletListEditor bullets={p.bullets} onChange={(b) => set(i, 'bullets', b)} versionId={vid} itemId={p.id} jobId={ctx.jobId} flush={ctx.flush} /></Field>
        </ItemCard>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => update((d) => {
        const base = { id: newId(c.prefix), name: '', description: '', technologies: [], link: '', context: '', bullets: [''] };
        (d[section] as Array<Record<string, unknown>>).push(section === 'hackathons' ? { ...base, event: '', date: '', result: '' } : base);
      })}><Plus /> {c.add}</Button>
    </Section>
  );
}

export function ResumeEditor({ doc, update, ctx, lowConfidence }: { doc: ResumeDocument; update: Updater; ctx: EditorContext; lowConfidence?: LowConfidenceField[] }) {
  const flagged = useMemo(() => new Map((lowConfidence ?? []).map((c) => [c.path, c.reason])), [lowConfidence]);
  const layout = normalizeLayout(doc.layout);
  const hidden = (k: SectionKey) => layout.hiddenSections.includes(k);
  const toggle = (k: SectionKey) => update((d) => {
    const h = new Set(d.layout.hiddenSections);
    if (h.has(k)) h.delete(k); else h.add(k);
    d.layout.hiddenSections = [...h];
  });
  const canAssist = Boolean(ctx.versionId);
  const vid = ctx.versionId ?? '';

  const sections: Record<SectionKey, ReactNode> = {
    summary: (
      <Section key="summary" title={SECTION_LABELS.summary} hidden={hidden('summary')} onToggleHidden={() => toggle('summary')}
        extra={canAssist ? <SummaryGeneratorDialog versionId={vid} jobId={ctx.jobId} beforeRequest={ctx.flush} current={doc.summary} onApply={(t) => update((d) => { d.summary = t; })} /> : undefined}>
        <AutoTextarea value={doc.summary} onChange={(v) => update((d) => { d.summary = v; })} placeholder="2–4 sentences: your specialisation, core technologies and the problems you solve." className="min-h-24" aria-label="Professional summary" />
        <p className="text-xs text-muted-foreground">{doc.summary.trim().split(/\s+/).filter(Boolean).length} words · aim for 40–80. Plain text keeps it ATS-safe.</p>
      </Section>
    ),
    experience: <EntrySection key="experience" section="experience" doc={doc} update={update} ctx={ctx} hidden={hidden('experience')} onToggle={() => toggle('experience')} />,
    internships: <EntrySection key="internships" section="internships" doc={doc} update={update} ctx={ctx} hidden={hidden('internships')} onToggle={() => toggle('internships')} />,
    research: <EntrySection key="research" section="research" doc={doc} update={update} ctx={ctx} hidden={hidden('research')} onToggle={() => toggle('research')} />,
    leadership: <EntrySection key="leadership" section="leadership" doc={doc} update={update} ctx={ctx} hidden={hidden('leadership')} onToggle={() => toggle('leadership')} />,
    hackathons: <ProjectSection key="hackathons" section="hackathons" doc={doc} update={update} ctx={ctx} hidden={hidden('hackathons')} onToggle={() => toggle('hackathons')} />,
    openSource: <ProjectSection key="openSource" section="openSource" doc={doc} update={update} ctx={ctx} hidden={hidden('openSource')} onToggle={() => toggle('openSource')} />,
    coursework: (
      <Section key="coursework" title={SECTION_LABELS.coursework} count={doc.coursework.length} hidden={hidden('coursework')} onToggleHidden={() => toggle('coursework')} defaultOpen={doc.coursework.length > 0}>
        <Field label="Courses" hint="4–8 courses relevant to the roles you target. Press Enter or comma to add.">
          <TagInput value={doc.coursework} onChange={(v) => update((d) => { d.coursework = v.map((x) => x.slice(0, 120)).slice(0, 30); })} placeholder="Data Structures, Database Systems, Machine Learning…" ariaLabel="Relevant coursework" />
        </Field>
      </Section>
    ),
    education: (
      <Section key="education" title={SECTION_LABELS.education} count={doc.education.length} hidden={hidden('education')} onToggleHidden={() => toggle('education')}>
        {doc.education.map((e, i) => (
          <ItemCard key={e.id} title={e.institution} subtitle={[e.degree, e.field].filter(Boolean).join(' ')} onUp={i > 0 ? () => update((d) => moveIn(d.education, i, -1)) : undefined} onDown={i < doc.education.length - 1 ? () => update((d) => moveIn(d.education, i, 1)) : undefined} onRemove={() => update((d) => { d.education.splice(i, 1); })}>
            <div className={grid2}>
              <CheckField path={`education:${e.id}:institution`} label="Institution"><Input value={e.institution} onChange={(ev) => update((d) => { d.education[i].institution = ev.target.value; })} /></CheckField>
              <CheckField path={`education:${e.id}:degree`} label="Degree"><Input value={e.degree} onChange={(ev) => update((d) => { d.education[i].degree = ev.target.value; })} placeholder="B.Tech" /></CheckField>
              <CheckField path={`education:${e.id}:field`} label="Field of study"><Input value={e.field} onChange={(ev) => update((d) => { d.education[i].field = ev.target.value; })} placeholder="Computer Science" /></CheckField>
              <CheckField path={`education:${e.id}:location`} label="Location"><Input value={e.location} onChange={(ev) => update((d) => { d.education[i].location = ev.target.value; })} /></CheckField>
              <div className="grid grid-cols-[1fr_1fr_0.8fr] gap-2">
                <CheckField path={`education:${e.id}:dates`} label="Start"><Input value={e.startDate} onChange={(ev) => update((d) => { d.education[i].startDate = ev.target.value; })} placeholder="2022" /></CheckField>
                <Field label="End"><Input value={e.endDate} onChange={(ev) => update((d) => { d.education[i].endDate = ev.target.value; })} placeholder="2026" /></Field>
                <Field label="Note"><Input value={e.endNote} onChange={(ev) => update((d) => { d.education[i].endNote = ev.target.value; })} placeholder="(expected)" aria-label="Note after the end date" /></Field>
              </div>
              <div className="grid grid-cols-[0.8fr_1fr] gap-2">
                <Field label="Score label"><Input value={e.scoreLabel} onChange={(ev) => update((d) => { d.education[i].scoreLabel = ev.target.value; })} placeholder="GPA" aria-label="Score label, e.g. CGPA or Percentage" /></Field>
                <CheckField path={`education:${e.id}:gpa`} label="Score (optional)"><Input value={e.gpa} onChange={(ev) => update((d) => { d.education[i].gpa = ev.target.value; })} placeholder="8.4/10" /></CheckField>
              </div>
            </div>
            <Field label="Details (optional)" hint="Relevant coursework, honours, thesis.">
              <BulletListEditor bullets={e.details} onChange={(b) => update((d) => { d.education[i].details = b; })} versionId={vid} itemId={e.id} jobId={ctx.jobId} flush={ctx.flush} placeholder="Relevant coursework: …" />
            </Field>
          </ItemCard>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d.education.push({ id: newId('edu'), institution: '', degree: '', field: '', location: '', startDate: '', endDate: '', gpa: '', scoreLabel: '', endNote: '', details: [] }); })}><Plus /> Add education</Button>
      </Section>
    ),
    skills: (
      <Section key="skills" title={SECTION_LABELS.skills} count={allSkills(doc).length} hidden={hidden('skills')} onToggleHidden={() => toggle('skills')}>
        {doc.skills.categories.map((c, i) => (
          <div key={c.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(8rem,0.6fr)_2fr_auto]">
            <CheckField path={`skills:${c.id}:label`} label="Category"><Input value={c.label} onChange={(ev) => update((d) => { d.skills.categories[i].label = ev.target.value; })} placeholder="Languages" /></CheckField>
            <Field label="Skills"><TagInput value={c.items} onChange={(v) => update((d) => { d.skills.categories[i].items = v; })} ariaLabel={`${c.label || 'Category'} skills`} /></Field>
            <div className="flex items-end gap-0.5">
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => update((d) => moveIn(d.skills.categories, i, -1))} disabled={i === 0} aria-label="Move category up"><ArrowUp /></Button>
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => update((d) => { d.skills.categories.splice(i, 1); })} aria-label="Remove category"><Trash2 /></Button>
            </div>
          </div>
        ))}
        <div><Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d.skills.categories.push({ id: newId('skc'), label: '', items: [] }); })}><Plus /> Add skill category</Button></div>
        <Field label="Technical skills" hint="Languages, frameworks, libraries, concepts."><TagInput value={doc.skills.technical} onChange={(v) => update((d) => { d.skills.technical = v; })} placeholder="Python, React, SQL…" ariaLabel="Technical skills" /></Field>
        <Field label="Tools & platforms"><TagInput value={doc.skills.tools} onChange={(v) => update((d) => { d.skills.tools = v; })} placeholder="Git, Docker, AWS…" ariaLabel="Tools" /></Field>
        <Field label="Soft skills" hint="Keep this short — demonstrate soft skills in your bullets."><TagInput value={doc.skills.softSkills} onChange={(v) => update((d) => { d.skills.softSkills = v; })} placeholder="Communication…" ariaLabel="Soft skills" /></Field>
      </Section>
    ),
    projects: <ProjectSection key="projects" section="projects" doc={doc} update={update} ctx={ctx} hidden={hidden('projects')} onToggle={() => toggle('projects')} />,
    certifications: (
      <Section key="certifications" title={SECTION_LABELS.certifications} count={doc.certifications.length} hidden={hidden('certifications')} onToggleHidden={() => toggle('certifications')} defaultOpen={doc.certifications.length > 0}>
        {doc.certifications.map((c, i) => (
          <div key={c.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[2fr_1.4fr_1fr_auto]">
            <Input aria-label="Certification name" value={c.name} placeholder="Certification" onChange={(ev) => update((d) => { d.certifications[i].name = ev.target.value; })} />
            <Input aria-label="Issuer" value={c.issuer} placeholder="Issuer" onChange={(ev) => update((d) => { d.certifications[i].issuer = ev.target.value; })} />
            <Input aria-label="Date" value={c.date} placeholder="2024" onChange={(ev) => update((d) => { d.certifications[i].date = ev.target.value; })} />
            <Button type="button" variant="ghost" size="icon" onClick={() => update((d) => { d.certifications.splice(i, 1); })} aria-label="Remove certification"><Trash2 /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d.certifications.push({ id: newId('cert'), name: '', issuer: '', date: '', url: '' }); })}><Plus /> Add certification</Button>
      </Section>
    ),
    achievements: (
      <Section key="achievements" title={SECTION_LABELS.achievements} count={doc.achievements.length} hidden={hidden('achievements')} onToggleHidden={() => toggle('achievements')} defaultOpen={doc.achievements.length > 0}>
        {doc.achievements.map((a, i) => (
          <div key={a.id} className="flex items-start gap-2">
            <AutoTextarea value={a.text} onChange={(v) => update((d) => { d.achievements[i].text = v; })} aria-label={`Achievement ${i + 1}`} placeholder="Award, ranking or recognition — with the context that makes it meaningful." />
            <Button type="button" variant="ghost" size="icon" onClick={() => update((d) => { d.achievements.splice(i, 1); })} aria-label="Remove achievement"><Trash2 /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d.achievements.push({ id: newId('ach'), text: '' }); })}><Plus /> Add achievement</Button>
      </Section>
    ),
    publications: (
      <Section key="publications" title={SECTION_LABELS.publications} count={doc.publications.length} hidden={hidden('publications')} onToggleHidden={() => toggle('publications')} defaultOpen={doc.publications.length > 0}>
        {doc.publications.map((p, i) => (
          <ItemCard key={p.id} title={p.title} subtitle={p.venue} onRemove={() => update((d) => { d.publications.splice(i, 1); })}>
            <Field label="Title"><Input value={p.title} onChange={(ev) => update((d) => { d.publications[i].title = ev.target.value; })} /></Field>
            <div className={grid2}>
              <Field label="Authors"><Input value={p.authors} onChange={(ev) => update((d) => { d.publications[i].authors = ev.target.value; })} /></Field>
              <Field label="Venue / journal"><Input value={p.venue} onChange={(ev) => update((d) => { d.publications[i].venue = ev.target.value; })} /></Field>
              <Field label="Date"><Input value={p.date} onChange={(ev) => update((d) => { d.publications[i].date = ev.target.value; })} /></Field>
              <Field label="URL / DOI"><Input value={p.url} onChange={(ev) => update((d) => { d.publications[i].url = ev.target.value; })} /></Field>
            </div>
          </ItemCard>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d.publications.push({ id: newId('pub'), title: '', venue: '', authors: '', date: '', url: '' }); })}><Plus /> Add publication</Button>
      </Section>
    ),
    volunteering: (
      <Section key="volunteering" title={SECTION_LABELS.volunteering} count={doc.volunteering.length} hidden={hidden('volunteering')} onToggleHidden={() => toggle('volunteering')} defaultOpen={doc.volunteering.length > 0}>
        {doc.volunteering.map((v, i) => (
          <ItemCard key={v.id} title={v.role} subtitle={v.organization} onRemove={() => update((d) => { d.volunteering.splice(i, 1); })}>
            <div className={grid2}>
              <Field label="Role"><Input value={v.role} onChange={(ev) => update((d) => { d.volunteering[i].role = ev.target.value; })} /></Field>
              <Field label="Organization"><Input value={v.organization} onChange={(ev) => update((d) => { d.volunteering[i].organization = ev.target.value; })} /></Field>
              <Field label="Location"><Input value={v.location} onChange={(ev) => update((d) => { d.volunteering[i].location = ev.target.value; })} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Start"><Input value={v.startDate} onChange={(ev) => update((d) => { d.volunteering[i].startDate = ev.target.value; })} /></Field>
                <Field label="End"><Input value={v.endDate} onChange={(ev) => update((d) => { d.volunteering[i].endDate = ev.target.value; })} /></Field>
              </div>
            </div>
            <Field label="Line under the title (optional)"><Input value={v.subtitle} onChange={(ev) => update((d) => { d.volunteering[i].subtitle = ev.target.value; })} /></Field>
            <Field label="Bullets"><BulletListEditor bullets={v.bullets} onChange={(b) => update((d) => { d.volunteering[i].bullets = b; })} versionId={vid} itemId={v.id} jobId={ctx.jobId} flush={ctx.flush} /></Field>
          </ItemCard>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d.volunteering.push({ id: newId('vol'), organization: '', role: '', location: '', subtitle: '', startDate: '', endDate: '', bullets: [''] }); })}><Plus /> Add volunteer role</Button>
      </Section>
    ),
    customSections: (
      <Section key="customSections" title={SECTION_LABELS.customSections} count={doc.customSections.length} hidden={hidden('customSections')} onToggleHidden={() => toggle('customSections')} defaultOpen={doc.customSections.length > 0}>
        <p className="text-xs text-muted-foreground">Sections with their own title, such as Languages or Interests. One line per row, kept exactly as written.</p>
        {doc.customSections.map((c, i) => (
          <ItemCard key={c.id} title={c.title || 'Lines above the first heading'} subtitle={`${c.lines.length} line(s)`} defaultOpen onUp={i > 0 ? () => update((d) => moveIn(d.customSections, i, -1)) : undefined} onDown={i < doc.customSections.length - 1 ? () => update((d) => moveIn(d.customSections, i, 1)) : undefined} onRemove={() => update((d) => { d.customSections.splice(i, 1); })}>
            <CheckField path={`customSections:${c.id}:title`} label="Section title" hint="Leave empty for lines shown under your name, without a heading.">
              <Input value={c.title} onChange={(ev) => update((d) => { d.customSections[i].title = ev.target.value; })} placeholder="Languages" />
            </CheckField>
            <Field label="Lines">
              <AutoTextarea value={c.lines.join('\n')} onChange={(v) => update((d) => { d.customSections[i].lines = v.split('\n').slice(0, 60); })} aria-label={`${c.title || 'Section'} lines`} className="min-h-16" />
            </Field>
          </ItemCard>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => update((d) => { d.customSections.push({ id: newId('cus'), title: '', lines: [''] }); })}><Plus /> Add section</Button>
      </Section>
    ),
  };

  const p = doc.personal;
  const setP = (k: keyof typeof p) => (ev: React.ChangeEvent<HTMLInputElement>) => update((d) => { d.personal[k] = ev.target.value; });
  return (
    <LowConfidence.Provider value={flagged}>
    <div className="grid gap-3">
      <Section title="Personal information">
        <div className={grid2}>
          <CheckField path="personal::name" label="Full name" htmlFor="pi-name"><Input id="pi-name" value={p.name} onChange={setP('name')} placeholder="Alex Kumar" autoComplete="name" /></CheckField>
          <CheckField path="personal::headline" label="Headline" htmlFor="pi-headline"><Input id="pi-headline" value={p.headline} onChange={setP('headline')} placeholder="Software Engineer" /></CheckField>
          <Field label="Email" htmlFor="pi-email"><Input id="pi-email" type="email" value={p.email} onChange={setP('email')} autoComplete="email" /></Field>
          <Field label="Phone" htmlFor="pi-phone"><Input id="pi-phone" value={p.phone} onChange={setP('phone')} autoComplete="tel" /></Field>
          <Field label="Location" htmlFor="pi-loc"><Input id="pi-loc" value={p.location} onChange={setP('location')} placeholder="City, Country" /></Field>
          <Field label="LinkedIn" htmlFor="pi-li"><Input id="pi-li" value={p.linkedin} onChange={setP('linkedin')} placeholder="linkedin.com/in/you" /></Field>
          <Field label="GitHub" htmlFor="pi-gh"><Input id="pi-gh" value={p.github} onChange={setP('github')} placeholder="github.com/you" /></Field>
          <Field label="Portfolio" htmlFor="pi-pf"><Input id="pi-pf" value={p.portfolio} onChange={setP('portfolio')} placeholder="you.dev" /></Field>
        </div>
        <p className="text-xs text-muted-foreground">Contact details are rendered as plain text in the body — never icons or headers — so every ATS can read them.</p>
      </Section>
      {layout.sectionOrder.map((k) => sections[k])}
    </div>
    </LowConfidence.Provider>
  );
}
