import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronDown, Search, Sparkles } from 'lucide-react';
import type { PromptContext, PromptKind } from '@/lib/prompts';
import { PROMPT_TITLES } from '@/lib/prompts';
import { useResume, useResumes } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { LearnMoreButton } from '@/components/learn/LearnMore';

interface Topic {
  id: string;
  title: string;
  summary: string;
  points: string[];
  example?: { before: string; after: string };
}

/** Practical, general guidance — not claims about any specific company's hiring system. */
export const TOPICS: Topic[] = [
  {
    id: 'ats', title: 'What an ATS does', summary: 'Applicant tracking systems store applications and help recruiters search and filter them.',
    points: [
      'Most ATS software turns your file into plain text, then splits it into fields such as contact details, experience and education.',
      'Recruiters often search that text for skills and job titles, so the words in the job description matter.',
      'Tables, text boxes, columns, icons and images can scramble the extracted text. A single-column layout with standard headings is safest.',
      'There is no universal "ATS score". Different companies use different systems and settings — ResumeForge measures readiness against the job description you provide.',
    ],
  },
  {
    id: 'structure', title: 'Resume structure', summary: 'Use standard section headings in a predictable order.',
    points: [
      'Contact details at the top in the body text (not in the page header).',
      'Students: Education, Skills, Projects, Internships/Experience, then extras such as Hackathons, Leadership and Certifications.',
      'Experienced candidates: Summary, Experience, Skills, Projects, Education.',
      'One page is ideal with under 3 years of experience; two pages is fine beyond that.',
    ],
  },
  {
    id: 'keywords', title: 'Keywords that matter', summary: 'Mirror the job description’s exact terms — only for skills you really have.',
    points: [
      'Use the same spelling as the job description (for example "PostgreSQL" vs "Postgres", "Machine Learning" vs "ML").',
      'Critical keywords are the required skills; important ones appear repeatedly; nice-to-haves are optional.',
      'A skill listed only in the Skills section is weaker than one shown in a bullet or project.',
      'Never stuff keywords. Repeating terms unnaturally is easy for recruiters to spot.',
    ],
  },
  {
    id: 'star', title: 'The STAR method', summary: 'Situation, Task, Action, Result — a structure for bullets and interview answers.',
    points: ['Situation: the context in a few words.', 'Task: what needed to be done.', 'Action: what YOU did — the most important part.', 'Result: what changed, with a real number if you have one.'],
    example: { before: 'Worked on the college website.', after: 'Rebuilt the club’s event website in React, adding online registration used for 3 campus events.' },
  },
  {
    id: 'verbs', title: 'Action verbs', summary: 'Start every bullet with a strong, specific verb.',
    points: ['Built, Developed, Designed, Implemented, Automated, Analysed, Optimised, Led, Deployed, Tested.', 'Avoid "Responsible for", "Worked on", "Helped with" and "Involved in".', 'Do not overstate: use "Led" only if you led, "Architected" only if you designed the system.'],
    example: { before: 'Responsible for maintaining REST APIs.', after: 'Maintained REST APIs built with Node.js and PostgreSQL.' },
  },
  {
    id: 'quantify', title: 'Quantifying impact', summary: 'Numbers make bullets concrete — but only real numbers.',
    points: ['Useful numbers: users, records, response time, accuracy, money saved, number of features or people.', 'If you do not know the number, describe the result without one. Never estimate or invent.', 'ResumeForge marks bullets that would benefit from a metric and asks you for the real figure.'],
  },
  {
    id: 'projects', title: 'Writing project entries', summary: 'Projects are your experience when you are a student.',
    points: ['Name, one-line description and the technologies used.', 'Two or three bullets: the problem, what you built, and the result.', 'Mention data size, users, deployment or a link to the code when you have them.', 'Hackathon projects: name the event and your result (for example "Finalist").'],
  },
  {
    id: 'skills', title: 'Technical skills section', summary: 'Group skills so they are easy to scan.',
    points: ['Languages, Frameworks, Tools, Databases, Cloud — or similar groups.', 'List skills you could discuss in an interview.', 'Remove duplicates and outdated tools that do not help this application.'],
  },
  {
    id: 'internships', title: 'Internships', summary: 'Treat internships like jobs: role, company, dates and achievement bullets.',
    points: ['Focus on what you built or improved, not on the tasks you were given.', 'Name the technologies you used in the bullet itself.', 'Short internships count — two strong bullets are better than five vague ones.'],
  },
  {
    id: 'certifications', title: 'Certifications', summary: 'Certifications help most when the job asks for them.',
    points: ['Include the issuer and the year.', 'Only list certifications you have completed.', 'A project that uses the skill is usually stronger evidence than the certificate alone.'],
  },
  {
    id: 'jd', title: 'Reading a job description', summary: 'Separate must-haves from nice-to-haves before you tailor.',
    points: ['Required / must-have / minimum qualifications are critical.', 'Skills mentioned several times are important.', 'Preferred / bonus / nice-to-have items are optional — do not panic if you lack them.', 'Tailor a copy of your resume for each role; keep your master resume unchanged.'],
  },
  {
    id: 'interview', title: 'Interview preparation', summary: 'Everything on your resume is fair game in an interview.',
    points: ['Prepare a STAR story for each project and internship.', 'Revise every technology you list.', 'Practise explaining one project end to end: problem, design, trade-offs, results.', 'Prepare two or three questions to ask the interviewer.'],
  },
];

function TopicCard({ t, open, onToggle }: { t: Topic; open: boolean; onToggle: () => void }) {
  return (
    <Card id={`topic-${t.id}`}>
      <button className="flex w-full items-start justify-between gap-3 p-5 text-left cursor-pointer" onClick={onToggle} aria-expanded={open}>
        <div>
          <div className="font-medium">{t.title}</div>
          <div className="text-sm text-muted-foreground">{t.summary}</div>
        </div>
        <ChevronDown className={cn('mt-1 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <CardContent className="grid gap-3 pt-0 text-sm">
          <ul className="grid list-disc gap-1.5 pl-5">{t.points.map((p) => <li key={p}>{p}</li>)}</ul>
          {t.example && (
            <div className="grid gap-1 rounded-lg border p-3 text-[13px]">
              <div><span className="font-medium text-danger">Before:</span> {t.example.before}</div>
              <div><span className="font-medium text-success">After:</span> {t.example.after}</div>
            </div>
          )}
          <div><LearnMoreButton kind="topic" context={{ topic: t.title }} variant="outline" /></div>
        </CardContent>
      )}
    </Card>
  );
}

const KINDS: PromptKind[] = ['ats', 'missing-skill', 'bullet', 'project', 'interview', 'roadmap'];

function PromptBuilder() {
  const resumes = useResumes();
  const [versionId, setVersionId] = useState('');
  const resume = useResume(versionId || undefined);
  const [kind, setKind] = useState<PromptKind>('missing-skill');
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  const [value, setValue] = useState('');
  const ctx: PromptContext = useMemo(() => {
    const base = { role: role || undefined, company: company || undefined };
    switch (kind) {
      case 'ats': return { ...base, issue: value || 'Missing critical keywords' };
      case 'missing-skill': return { ...base, skill: value || 'Docker' };
      case 'bullet': return { ...base, bullet: value || 'Worked on machine learning models.' };
      case 'project': return { ...base, projectName: value || 'My project' };
      case 'interview': return { ...base, requirements: value.split(',').map((s) => s.trim()).filter(Boolean) };
      default: return { ...base, gaps: value.split(',').map((s) => s.trim()).filter(Boolean) };
    }
  }, [kind, role, company, value]);
  const valueLabel: Record<PromptKind, string> = {
    ats: 'ATS issue', 'missing-skill': 'Skill', bullet: 'Bullet', project: 'Project name', interview: 'Key requirements (comma separated)', roadmap: 'Skill gaps (comma separated)', topic: 'Topic',
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Sparkles className="size-4" /> Prompt generator</CardTitle>
        <CardDescription>Make a ready-to-paste prompt. Personal details are removed unless you choose to include them.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Prompt type"><Select value={kind} onValueChange={(v) => setKind(v as PromptKind)} ariaLabel="Prompt type" options={KINDS.map((k) => ({ value: k, label: PROMPT_TITLES[k] }))} /></Field>
          <Field label="Resume (for removing personal details)"><Select value={versionId} onValueChange={setVersionId} ariaLabel="Resume" placeholder="Optional" options={(resumes.data ?? []).map((r) => ({ value: r.id, label: r.name }))} /></Field>
          <Field label="Target role"><Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Data Analyst" maxLength={120} /></Field>
          <Field label="Company (optional)"><Input value={company} onChange={(e) => setCompany(e.target.value)} maxLength={120} /></Field>
        </div>
        <Field label={valueLabel[kind]}>
          {kind === 'bullet' ? <Textarea value={value} onChange={(e) => setValue(e.target.value)} rows={2} maxLength={600} /> : <Input value={value} onChange={(e) => setValue(e.target.value)} maxLength={400} />}
        </Field>
        <div><LearnMoreButton kind={kind} context={ctx} doc={resume.data?.document} label="Generate prompt" variant="default" size="sm" /></div>
      </CardContent>
    </Card>
  );
}

export default function Learn() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>('ats');
  const shown = TOPICS.filter((t) => !q.trim() || `${t.title} ${t.summary} ${t.points.join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader eyebrow="Learn" title="Resume and ATS guides" description="Short, practical guides. Use “Learn More with ChatGPT” to get a ready-made prompt you can paste into an assistant — ResumeForge never sends it anywhere."
        actions={<Button variant="ghost" size="sm" asChild><Link to="/help"><BookOpen /> How ResumeForge scores</Link></Button>} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid content-start gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search guides" className="pl-9" aria-label="Search guides" />
          </div>
          {shown.map((t) => <TopicCard key={t.id} t={t} open={open === t.id || Boolean(q.trim())} onToggle={() => setOpen(open === t.id ? null : t.id)} />)}
          {!shown.length && <p className="text-sm text-muted-foreground">No guides match “{q}”.</p>}
        </div>
        <div className="lg:sticky lg:top-6 lg:self-start"><PromptBuilder /></div>
      </div>
    </div>
  );
}
