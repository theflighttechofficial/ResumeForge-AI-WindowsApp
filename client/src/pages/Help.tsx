import { CheckCircle2, Clock, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { SCORE_WEIGHTS } from '@resumeforge/shared';
import { Badge } from '@/components/ui/badge';

const COMPONENTS: Array<[keyof typeof SCORE_WEIGHTS, string, string]> = [
  ['parsing', 'Parsing Compatibility', 'Measured on the actual exported PDF: extractable text (6), contact details (4), detectable section headings (4), single-column reading order (3), no content in images or text boxes (3). Each structure lost when the PDF is re-parsed costs 2 points.'],
  ['keywords', 'Keyword Alignment', 'Job keywords weighted by importance (critical ×3, important ×2, nice-to-have ×1) and by evidence: demonstrated in experience/projects 100%, implied by a supporting technology 75%, listed in Skills only 70%, mentioned only in summary/education 50%. Keyword stuffing reduces this category by 15%.'],
  ['relevance', 'Job Relevance', 'How well your bullets cover the job’s responsibilities (8), role/title alignment (4) and the experience requirement (3). In student mode, projects and internships count for entry-level roles.'],
  ['skills', 'Skills Alignment', 'Coverage of the job’s hard skills, with extra credit for skills demonstrated in experience or projects rather than only listed.'],
  ['structure', 'Resume Structure', 'Core sections — experience or projects, education, skills (6) — a section order that suits your profile (2) and parseable dates (2).'],
  ['quality', 'Content Quality', 'Average bullet strength (5), share of bullets with a measurable result (3) and natural, non-repetitive language (2).'],
  ['formatting', 'Formatting', 'ATS parsing safety: single column, standard fonts, no tables, text boxes, images, icons or content in headers/footers.'],
  ['completeness', 'Completeness', 'One point each for a summary, a LinkedIn/GitHub/portfolio link, skills, education and at least two experience or project entries.'],
];

const IMPLEMENTED = [
  'Resume builder with live preview, five ATS-safe templates, section ordering & visibility',
  'PDF / DOCX / TXT upload with layout-aware reading (two-column, sidebar, table and LaTeX resumes), a reading-quality score, and optional AI checking — every AI value verified against the file',
  'Online mode (opt-in): paste an API key from any major AI provider — OpenAI, Claude, Gemini, Groq, Mistral, OpenRouter, DeepSeek, xAI and more — the app detects which one it is and verifies it; Local AI (Ollama) stays the default',
  'Password-protected local accounts: each person on the PC gets separate resumes, jobs, settings and API keys, with a recovery code, lock (Ctrl+L) and auto-lock',
  'Recommendations ranked by measured score gain, and a step-by-step “fastest path to a higher score” plan',
  'Windows 11 look: Mica window, custom title bar with the native caption buttons, Ctrl+K command palette',
  'Self-hosted web edition with an access code',
  'Formatting inspection: columns, tables, text boxes, images, icon glyphs, headers/footers, fonts',
  'ATS Readiness engine: eight-category benchmark, nine critical checks, measured on the exported PDF',
  'Approval-based optimization (max 3 verified passes) with before/after scores — approved changes go to a tailored copy; the master resume is never changed',
  'Smart questions that rebuild bullets only from results you provide',
  'Resume Truth System: verified, user-provided, derived, needs-verification and unsupported content',
  'Student / fresh graduate mode and project optimization (problem → result → scale)',
  'Career intelligence across saved jobs: skill frequency, strengths, gaps and the biggest opportunity',
  'Job description analysis, keyword extraction & categorisation, resume-vs-job matching with evidence',
  'Bullet, impact, quantification, redundancy and length analysis',
  'AI bullet improvement, summary generation and batch optimisation — all classified by TruthGuard',
  'Optimization review with Accept / Reject / Edit and a word-level diff',
  'Resume versions, version history snapshots and restore',
  'Job application workspace and analytics',
  'Validated ATS-friendly PDF, editable DOCX and JSON export',
];

const PLANNED = [
  'Cover letter generator (verified resume facts only)',
  'LinkedIn profile optimisation',
  'GitHub / portfolio analyzer',
  'Anonymised resume benchmarking',
  'Multiple interview rounds per application',
];

export default function Help() {
  return (
    <div className="mx-auto max-w-3xl py-2">
      <h1 className="text-3xl font-semibold tracking-tight">Help & methodology</h1>
      <p className="mt-2 text-muted-foreground">How ResumeForge analyses resumes, how the score is calculated, and how we keep AI honest.</p>

      <section id="how" className="mt-10 scroll-mt-20">
        <h2 className="text-xl font-semibold">How it works</h2>
        <ol className="mt-3 grid gap-2 text-sm text-muted-foreground">
          <li><span className="font-medium text-foreground">1. Build or upload.</span> Resumes are stored as structured data (experience, education, skills…), not just text.</li>
          <li><span className="font-medium text-foreground">2. Add a job description.</span> We extract required and preferred skills, tools, responsibilities, experience and education requirements.</li>
          <li><span className="font-medium text-foreground">3. Analyze.</span> A deterministic engine scores the resume. The same resume and job always produce the same score.</li>
          <li><span className="font-medium text-foreground">4. Improve.</span> Suggestions explain what is wrong, why it matters and how to fix it. AI rewrites are verified before you see them.</li>
          <li><span className="font-medium text-foreground">5. Export.</span> The PDF is re-read after generation to confirm an ATS can extract your text, headings and structure.</li>
        </ol>
      </section>

      <section id="scoring" className="mt-10 scroll-mt-20">
        <h2 className="text-xl font-semibold">ATS Readiness score</h2>
        <p className="mt-2 text-sm text-muted-foreground">ATS Readiness measures how reliably an ATS can parse your resume and how strongly it aligns with the specific job description you provide. <strong className="text-foreground">ATS systems vary by employer and configuration. This score is an optimization benchmark, not a guarantee of progression.</strong> We never estimate a probability of passing, and we never claim to know a specific employer’s ATS rules.</p>
        <div className="mt-4 overflow-hidden rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-subtle text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Category</th><th className="px-4 py-2 font-medium">Points</th><th className="px-4 py-2 font-medium">How it’s measured</th></tr></thead>
            <tbody>{COMPONENTS.map(([k, label, how]) => <tr key={k} className="border-t align-top"><td className="px-4 py-3 font-medium">{label}</td><td className="px-4 py-3 tabular-nums">{SCORE_WEIGHTS[k]}</td><td className="px-4 py-3 text-muted-foreground">{how}</td></tr>)}</tbody>
          </table>
        </div>
        <h3 className="mt-6 font-semibold">When is a resume “ATS Ready”?</h3>
        <p className="mt-2 text-sm text-muted-foreground">Only when the score is 80 or higher <em>and</em> every critical check passes: extractable text, major sections detected, parseable contact details, no important content in images or text boxes, intact reading order, job-critical keywords stated where you have evidence for them, no unverified generated statements, intact text in the exported PDF, and no parser-breaking formatting. A score of 80+ with a failed critical check is shown as “Action Required”.</p>
        <ul className="mt-3 grid gap-1 text-sm text-muted-foreground">
          <li>• <span className="text-foreground">90–100</span> Excellent · <span className="text-foreground">80–89</span> ATS Ready · <span className="text-foreground">70–79</span> Needs Improvement · <span className="text-foreground">50–69</span> Significant Optimization Needed · <span className="text-foreground">below 50</span> Not ATS Ready</li>
        </ul>
        <h3 className="mt-6 font-semibold">Three separate scores</h3>
        <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
          <li>• <span className="text-foreground">ATS Readiness</span> — the benchmark above.</li>
          <li>• <span className="text-foreground">Job Match</span> — skills 35%, keywords 30%, experience 25%, education 10%.</li>
          <li>• <span className="text-foreground">Resume Quality</span> — how the resume reads to a human: bullet quality (50%), summary (20%), redundancy (15%), length fit (15%). Keyword stuffing costs 20 points.</li>
        </ul>
        <h3 className="mt-6 font-semibold">Scoring and optimization are separate</h3>
        <p className="mt-2 text-sm text-muted-foreground">The optimizer cannot change the benchmark. It proposes changes, applies only those verified against your own resume, and re-scores every pass with the unchanged benchmark on a freshly exported PDF. A pass that lowers the score or the resume quality is reverted. It stops after at most three passes, when the resume is ATS Ready, or when nothing more can be improved without your input.</p>
      </section>

      <section id="truth" className="mt-10 scroll-mt-20">
        <h2 className="text-xl font-semibold">Truthfulness (TruthGuard)</h2>
        <p className="mt-2 text-sm text-muted-foreground">ResumeForge never invents jobs, degrees, certifications, skills, companies, projects, achievements or metrics. Every AI-generated change is compared with your resume by a deterministic verifier, and the stricter of the AI’s own assessment and the verifier’s result is used.</p>
        <div className="mt-4 grid gap-3">
          <div className="flex gap-3 rounded-xl border p-4"><ShieldCheck className="size-5 shrink-0 text-success" /><div><div className="font-medium">Supported</div><p className="text-sm text-muted-foreground">Every fact already appears in your resume. These can be applied automatically.</p></div></div>
          <div className="flex gap-3 rounded-xl border p-4"><ShieldQuestion className="size-5 shrink-0 text-warning" /><div><div className="font-medium">Inferred</div><p className="text-sm text-muted-foreground">Connects facts in a new way — e.g. naming a skill from your Skills section inside a specific job, adding scope language, or implying an outcome. You must verify it before it’s applied.</p></div></div>
          <div className="flex gap-3 rounded-xl border p-4"><ShieldAlert className="size-5 shrink-0 text-danger" /><div><div className="font-medium">Unsupported</div><p className="text-sm text-muted-foreground">Introduces a number, skill or tool that you never claimed. It is never applied — the engine re-checks every change before saving it.</p></div></div>
        </div>
        <h3 className="mt-6 font-semibold">Resume Truth System</h3>
        <p className="mt-2 text-sm text-muted-foreground">Every change the optimizer applies is recorded with its origin: <span className="text-foreground">Verified</span> (already stated in your resume), <span className="text-foreground">User-provided</span> (you entered it, e.g. in a smart question), <span className="text-foreground">Derived</span> (a safe rewrite of your own words), <span className="text-foreground">Needs verification</span> or <span className="text-foreground">Unsupported</span>. Only the first three are ever applied automatically, and a resume with unconfirmed statements cannot reach ATS Ready status.</p>
        <p className="mt-3 text-sm text-muted-foreground">Missing keywords are shown as information only: “This keyword appears in the target job description but not in your resume. Add it only if you have relevant experience.”</p>
      </section>

      <section id="privacy" className="mt-10 scroll-mt-20">
        <h2 className="text-xl font-semibold">Privacy</h2>
        <p className="mt-2 text-sm text-muted-foreground">ResumeForge is an offline-first desktop app. Your resumes, job descriptions and uploads are stored in a local database in your Windows user profile. By default AI runs through Ollama on 127.0.0.1, so nothing leaves the computer. If you turn on Online mode (Settings → AI) and add your own API key, the text needed for each AI request is sent to that provider (with email, phone and profile links replaced by placeholders) — and, for providers that read PDFs, a hard-to-read PDF itself. Scores never come from the AI, there is no online account and no telemetry. Local accounts keep each person’s data on this PC separate. The self-hosted web edition stores everything on your own server and uses your online provider. You can export or delete all data in Settings → Privacy.</p>
      </section>

      <section id="roadmap" className="mt-10 scroll-mt-20">
        <h2 className="text-xl font-semibold">What’s available</h2>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div><Badge variant="success">Available now</Badge><ul className="mt-3 grid gap-2 text-sm">{IMPLEMENTED.map((x) => <li key={x} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />{x}</li>)}</ul></div>
          <div><Badge variant="muted">Planned — not yet available</Badge><ul className="mt-3 grid gap-2 text-sm text-muted-foreground">{PLANNED.map((x) => <li key={x} className="flex gap-2"><Clock className="mt-0.5 size-4 shrink-0" />{x}</li>)}</ul></div>
        </div>
      </section>

      <section id="faq" className="mt-10 scroll-mt-20">
        <h2 className="text-xl font-semibold">FAQ</h2>
        <div className="mt-3 grid gap-2">
          {[
            ['Does a high score guarantee interviews?', 'No. It measures how well an ATS can read your resume and how closely it matches a job description. Recruiters still judge fit, experience and many other factors.'],
            ['Should I add every missing keyword?', 'Only if you genuinely have that experience. Listing skills you don’t have can cost you in interviews and background checks.'],
            ['Why do you recommend single-column templates?', 'Many ATS parsers read text left-to-right across the page, which scrambles multi-column layouts. Tables, text boxes and icons are frequently dropped.'],
            ['Is a one-page resume required?', 'Not always. We recommend length based on your experience level: one focused page is typical for students and early-career roles; two pages is normal with several years of experience.'],
            ['Does it work without AI?', 'Yes. Parsing, scoring, keyword matching, formatting checks and rule-based suggestions are fully deterministic. The local AI adds rewrites, reviews and semantic evidence when Ollama and a model are installed.'],
          ].map(([q, a]) => (
            <details key={q} className="rounded-xl border p-4"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-2 text-sm text-muted-foreground">{a}</p></details>
          ))}
        </div>
      </section>
    </div>
  );
}
