import { describe, expect, it } from 'vitest';
import {
  analyzeJobDescription,
  analyzeResume,
  applyPatch,
  DEMO_JOBS,
  DEMO_RESUME,
  emptyResume,
  extractMetrics,
  findTerms,
  findWeakPhrase,
  matchResumeToJob,
  ResumeDocumentSchema,
  ruleRewriteBullet,
  SCORE_WEIGHTS,
  totalYears,
  verifyRewrite,
  resumeToText,
  READINESS_WEIGHTS,
  READINESS_DISCLAIMER,
  statusForScore,
  detectStuffing,
  composeWithFacts,
  analyzeProjects,
  bulletQuestions,
  careerIntelligence,
  matchKeywords,
  applyPatches,
  AUTO_APPLICABLE_CLASSES,
} from '../src/index';

const NOW = new Date('2026-10-01T00:00:00Z');

const mini = ResumeDocumentSchema.parse({
  personal: { name: 'Test User', email: 't@example.com', phone: '123' },
  experience: [
    { id: 'e1', company: 'ABC Technologies', role: 'Data Intern', startDate: 'Jan 2025', endDate: 'Jun 2025', bullets: ['Built Python scripts to clean SQL data for 15 datasets.', 'Trained Machine Learning models with Git version control.'] },
  ],
  education: [{ id: 'ed1', institution: 'Uni', degree: 'B.Tech', field: 'Computer Science' }],
  skills: { technical: ['Python', 'SQL', 'Machine Learning'], tools: ['Git'] },
});

describe('taxonomy', () => {
  it('matches symbols and aliases without false positives', () => {
    const t = findTerms('Languages: C, C++, C#, Python | Go. Node.js, NodeJS, k8s, Postgres, the rest of the team, Spring 2023');
    expect([...t.keys()]).toEqual(expect.arrayContaining(['C', 'C++', 'C#', 'Python', 'Go', 'Node.js', 'Kubernetes', 'PostgreSQL']));
    expect(t.has('REST APIs')).toBe(false);
    expect(t.get('Node.js')!.count).toBe(2);
  });
  it('prefers the longest alias (Power BI over BI)', () => {
    const t = findTerms('Dashboards in Power BI');
    expect(t.has('Power BI')).toBe(true);
    expect(t.has('Business Intelligence')).toBe(false);
  });
});

describe('job description analyzer', () => {
  it('extracts role, experience, required and preferred skills', () => {
    const j = analyzeJobDescription({ text: DEMO_JOBS[0].description });
    expect(j.role).toBe('Machine Learning Engineer');
    expect(j.company).toBe('Nimbus Analytics');
    expect(j.experience.min).toBe(1);
    expect(j.experience.max).toBe(3);
    expect(j.requiredSkills).toEqual(expect.arrayContaining(['Python', 'SQL', 'PyTorch', 'TensorFlow']));
    expect(j.preferredSkills).toEqual(expect.arrayContaining(['Docker', 'Kubernetes']));
    expect(j.responsibilities.length).toBeGreaterThanOrEqual(4);
    expect(j.education[0]).toMatch(/Bachelor/);
  });
});

describe('keyword matching (spec example)', () => {
  it('reports 4 matched and 3 missing with evidence', () => {
    const job = analyzeJobDescription({ text: 'Requirements:\n- Python\n- SQL\n- Power BI\n- Machine Learning\n- AWS\n- Docker\n- Git' });
    const { report, keywords } = matchResumeToJob(mini, job, NOW);
    const matched = keywords.filter((k) => k.matched).map((k) => k.term).sort();
    const missing = keywords.filter((k) => !k.matched).map((k) => k.term).sort();
    expect(matched).toEqual(['Git', 'Machine Learning', 'Python', 'SQL']);
    expect(missing).toEqual(['AWS', 'Docker', 'Power BI']);
    const py = keywords.find((k) => k.term === 'Python')!;
    expect(py.evidence.map((e) => e.label)).toEqual(expect.arrayContaining(['Experience → ABC Technologies', 'Skills → Technical']));
    expect(report.overall).toBeGreaterThan(0);
  });
});

describe('ATS score', () => {
  it('weights sum to 100', () => {
    expect(Object.values(SCORE_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('is deterministic and explainable', () => {
    const job = analyzeJobDescription({ text: DEMO_JOBS[0].description });
    const a = analyzeResume(DEMO_RESUME, { job, now: NOW });
    const b = analyzeResume(DEMO_RESUME, { job, now: NOW });
    expect(a.scores).toEqual(b.scores);
    const sum = a.scores.atsComponents.reduce((s, c) => s + c.score, 0);
    expect(a.scores.ats).toBe(Math.round(sum));
    for (const c of a.scores.atsComponents) {
      expect(c.score).toBeLessThanOrEqual(c.max);
      expect(c.explanation.length).toBeGreaterThan(10);
    }
  });
  it('uses baseline mode without a job and marks job components unavailable', () => {
    const r = analyzeResume(DEMO_RESUME, { now: NOW });
    expect(r.scores.mode).toBe('baseline');
    expect(r.scores.jobMatch).toBeNull();
    expect(r.scores.atsComponents.filter((c) => !c.available).map((c) => c.key).sort()).toEqual(['keywords', 'relevance', 'skills']);
    expect(r.readiness.status).toBe('baseline');
    expect(r.readiness.ready).toBe(false);
  });
  it('scores an empty resume low without crashing', () => {
    const r = analyzeResume(emptyResume(), { now: NOW });
    expect(r.scores.ats).toBeLessThan(30);
    expect(r.suggestions.some((s) => s.type === 'contact')).toBe(true);
  });
});

describe('bullet analysis', () => {
  it('detects weak phrases and missing metrics', () => {
    expect(findWeakPhrase('Worked on machine learning models.')).toBe('worked on');
    expect(findWeakPhrase('Developed APIs')).toBeUndefined();
    expect(extractMetrics('Reduced latency by 40% for 50,000 users')).toEqual(expect.arrayContaining(['40%']));
    expect(extractMetrics('Graduated in 2024')).toEqual([]);
    const r = analyzeResume(DEMO_RESUME, { now: NOW });
    const weak = r.bullets.find((b) => b.text.startsWith('Worked on'))!;
    expect(weak.issues).toEqual(expect.arrayContaining(['weak_phrase', 'no_metric']));
  });
  it('flags repeated verbs and duplicate skills', () => {
    const r = analyzeResume(DEMO_RESUME, { now: NOW });
    expect(r.redundancy.verbCounts.find((v) => v.verb === 'Developed')?.count).toBeGreaterThanOrEqual(3);
    expect(r.redundancy.repeatedSkills).toContain('git');
  });
});

describe('TruthGuard', () => {
  const corpus = resumeToText(DEMO_RESUME);
  it('blocks invented metrics', () => {
    const t = verifyRewrite({ original: 'Developed a React website.', suggested: 'Developed a React website, improving page load performance by 30%.', corpus });
    expect(t.status).toBe('UNSUPPORTED');
    expect(t.newNumbers).toContain('30');
  });
  it('blocks invented skills and flags scope escalation (spec example)', () => {
    const t = verifyRewrite({ original: 'Built a React website.', suggested: 'Led a team of 5 engineers to develop a scalable React platform serving 100,000 users.', corpus });
    expect(t.status).toBe('UNSUPPORTED');
    expect(t.escalations).toEqual(expect.arrayContaining(['led', 'team of']));
  });
  it('rejects technologies the user never claimed', () => {
    const t = verifyRewrite({ original: 'Built ML models.', suggested: 'Built ML models with PyTorch and deployed them on AWS.', corpus });
    expect(t.status).toBe('UNSUPPORTED');
    expect(t.newTerms).toEqual(expect.arrayContaining(['PyTorch', 'AWS']));
  });
  it('marks skills claimed elsewhere as INFERRED for this item', () => {
    const t = verifyRewrite({ original: 'Worked on machine learning models.', suggested: 'Developed machine learning models in Python.', context: 'Software Engineering Intern at XYZ Technologies', corpus });
    expect(t.status).toBe('INFERRED');
    expect(t.linkedTerms).toContain('Python');
  });
  it('accepts pure restructuring as SUPPORTED', () => {
    const t = verifyRewrite({ original: 'Responsible for maintaining REST APIs built with Node.js and PostgreSQL.', suggested: 'Maintained REST APIs built with Node.js and PostgreSQL.', corpus });
    expect(t.status).toBe('SUPPORTED');
  });
});

describe('rule rewrites', () => {
  it('restructures weak openings without adding facts', () => {
    expect(ruleRewriteBullet('Responsible for maintaining REST APIs.')).toBe('Maintained REST APIs.');
    expect(ruleRewriteBullet('Helped with website development.')).toBe('Contributed to website development.');
    expect(ruleRewriteBullet('Helped build the onboarding flow')).toBe('Contributed to building the onboarding flow');
    expect(ruleRewriteBullet('Developed a dashboard.')).toBeNull();
  });

  it('handles more weak patterns offline', () => {
    expect(ruleRewriteBullet('Used Python to automate weekly sales reports')).toBe('Automated weekly sales reports using Python');
    expect(ruleRewriteBullet('My role was to design the onboarding emails')).toBe('Designed the onboarding emails');
    expect(ruleRewriteBullet('Developing dashboards for the finance team')).toBe('Developed dashboards for the finance team');
    expect(ruleRewriteBullet('Training sessions for new hires')).toBeNull();
    expect(ruleRewriteBullet('Was responsible for the payroll system.')).toBe('Owned the payroll system.');
    expect(ruleRewriteBullet('Successfully migrated various services to AWS, etc.')).toBe('Migrated services to AWS');
  });
});

describe('applyPatch', () => {
  it('applies a bullet replacement and refuses stale patches', () => {
    const target = { section: 'experience' as const, itemId: 'exp_xyz', field: 'bullets', index: 0 };
    const ok = applyPatch(DEMO_RESUME, { op: 'replace_text', target, value: 'Developed ML models.', expected: 'Worked on machine learning models.' });
    expect(ok.applied).toBe(true);
    expect(ok.doc.experience[0].bullets[0]).toBe('Developed ML models.');
    expect(DEMO_RESUME.experience[0].bullets[0]).toBe('Worked on machine learning models.');
    const stale = applyPatch(ok.doc, { op: 'replace_text', target, value: 'X', expected: 'Worked on machine learning models.' });
    expect(stale.applied).toBe(false);
  });
  it('adds skills to the right bucket and removes duplicates', () => {
    const r = applyPatch(DEMO_RESUME, { op: 'add_skills', target: { section: 'skills' }, value: ['Docker', 'FastAPI', 'Python'] });
    expect(r.doc.skills.tools).toContain('Docker');
    expect(r.doc.skills.technical).toContain('FastAPI');
    expect(r.doc.skills.technical.filter((s) => s === 'Python')).toHaveLength(1);
    const d = applyPatch(DEMO_RESUME, { op: 'remove_skills', target: { section: 'skills' }, value: ['git'] });
    expect(d.doc.skills.tools.filter((s) => s.toLowerCase() === 'git')).toHaveLength(1);
  });
});

describe('formatting checks', () => {
  it('reports parsing hazards from file signals', () => {
    const r = analyzeResume(mini, { now: NOW, signals: { source: 'pdf', multiColumn: true, images: 1, iconGlyphs: 3, nonStandardHeadings: ['My Journey'] } });
    const ids = r.formatting.filter((c) => c.status !== 'pass').map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['columns', 'images', 'icons', 'headings']));
    expect(r.scores.formatting).toBeLessThan(100);
  });
});

describe('dates', () => {
  it('merges overlapping experience', () => {
    expect(totalYears([{ start: 'Jan 2020', end: 'Dec 2020' }, { start: 'Jun 2020', end: 'Dec 2021' }], NOW)).toBe(2);
  });
});

describe('ATS readiness engine', () => {
  const job = analyzeJobDescription({ text: DEMO_JOBS[0].description });

  it('uses the frozen benchmark weights (20/20/15/15/10/10/5/5)', () => {
    expect(READINESS_WEIGHTS).toEqual({ parsing: 20, keywords: 20, relevance: 15, skills: 15, structure: 10, quality: 10, formatting: 5, completeness: 5 });
    expect(Object.isFrozen(READINESS_WEIGHTS)).toBe(true);
  });

  it('maps scores to status tiers', () => {
    expect(statusForScore(95)).toBe('excellent');
    expect(statusForScore(80)).toBe('ready');
    expect(statusForScore(79)).toBe('needs_improvement');
    expect(statusForScore(60)).toBe('significant');
    expect(statusForScore(40)).toBe('not_ready');
  });

  it('never claims a probability and always includes the disclaimer', () => {
    const r = analyzeResume(DEMO_RESUME, { job, now: NOW }).readiness;
    expect(r.disclaimer).toBe(READINESS_DISCLAIMER);
    expect(JSON.stringify(r)).not.toMatch(/probabilit|chance of|guarantee(d)? (an )?interview/i);
    expect(r.jobContext?.basis).toMatch(/^Based on the job description provided/);
    expect(r.criticalChecks.map((c) => c.id)).toEqual(expect.arrayContaining(['text', 'sections', 'contact', 'images', 'reading-order', 'critical-keywords', 'claims', 'pdf-text', 'parser']));
  });

  it('is only ATS Ready when the score is 80+ AND every critical check passes', () => {
    const base = analyzeResume(DEMO_RESUME, { job, now: NOW }).readiness;
    expect(base.ready).toBe(base.score >= 80 && base.criticalChecks.every((c) => c.passed));
    // break a critical check: remove the email → contact check fails → never ready
    const noEmail = { ...DEMO_RESUME, personal: { ...DEMO_RESUME.personal, email: '' } };
    const r = analyzeResume(noEmail, { job, now: NOW }).readiness;
    expect(r.criticalChecks.find((c) => c.id === 'contact')!.passed).toBe(false);
    expect(r.ready).toBe(false);
    expect(r.blockers[0].kind).toBe('critical');
    if (r.score >= 80) expect(r.status).toBe('action_required');
  });

  it('a failed export validation lowers parsing and fails the PDF check', () => {
    const ok = analyzeResume(DEMO_RESUME, { job, now: NOW, exportValidation: { passed: true, pages: 1, checks: [{ id: 'text', label: 'Text', ok: true, detail: '' }] } }).readiness;
    const bad = analyzeResume(DEMO_RESUME, { job, now: NOW, exportValidation: { passed: false, pages: 1, checks: [{ id: 'email', label: 'Email', ok: false, detail: '' }, { id: 'roundtrip-sections', label: 'Sections', ok: false, detail: '' }] } }).readiness;
    expect(ok.exportVerified).toBe(true);
    expect(bad.criticalChecks.find((c) => c.id === 'pdf-text')!.passed).toBe(false);
    expect(bad.categories.find((c) => c.key === 'parsing')!.score).toBeLessThan(ok.categories.find((c) => c.key === 'parsing')!.score);
    expect(bad.ready).toBe(false);
  });

  it('gives more credit to demonstrated skills than listed ones, and infers from supporting tech', () => {
    const j = analyzeJobDescription({ text: 'Requirements:\n- Python\n- Docker\n- Machine Learning' });
    const doc = ResumeDocumentSchema.parse({
      personal: { name: 'A', email: 'a@b.co' },
      projects: [{ id: 'p1', name: 'Churn model', bullets: ['Built a churn classifier in Python with scikit-learn and XGBoost.'] }],
      skills: { tools: ['Docker'] },
    });
    const k = Object.fromEntries(matchKeywords(doc, j).map((x) => [x.term, x]));
    expect(k['Python'].strength).toBe('strong');
    expect(k['Docker'].strength).toBe('listed');
    expect(k['Machine Learning'].strength).toBe('implied');
    expect(k['Machine Learning'].supporting).toEqual(expect.arrayContaining(['scikit-learn']));
  });

  it('detects keyword stuffing and penalises quality', () => {
    const stuffed = ResumeDocumentSchema.parse({
      ...DEMO_RESUME,
      skills: { ...DEMO_RESUME.skills, technical: [...DEMO_RESUME.skills.technical, ...Array.from({ length: 45 }, (_, n) => ['Python', 'SQL', 'AWS', 'Docker', 'React', 'Java', 'Go', 'Rust', 'Scala'][n % 9] + ' ' + n)] },
      summary: 'Python Python Python machine learning machine learning machine learning Python SQL SQL SQL Python AWS AWS Docker Docker Python.',
    });
    expect(detectStuffing(stuffed).flagged).toBe(true);
    const r = analyzeResume(stuffed, { job, now: NOW });
    const clean = analyzeResume(DEMO_RESUME, { job, now: NOW });
    expect(r.scores.contentQuality).toBeLessThan(clean.scores.contentQuality);
    expect(r.readiness.blockers.some((b) => b.id === 'stuffing')).toBe(true);
  });

  it('student mode credits projects for entry-level experience requirements', () => {
    const r = analyzeResume(DEMO_RESUME, { job, now: NOW, studentMode: true }).readiness;
    expect(r.studentMode).toBe(true);
    expect(r.categories.find((c) => c.key === 'relevance')!.details.join(' ')).toBeTruthy();
  });

  it('fails the claims check when unverified generated text is in the resume', () => {
    const exp = DEMO_RESUME.experience[0];
    const flagged = { ...DEMO_RESUME, provenance: { [`experience:${exp.id}:bullets:0`]: 'needs-verification' as const } };
    const r = analyzeResume(flagged, { job, now: NOW }).readiness;
    expect(r.criticalChecks.find((c) => c.id === 'claims')!.passed).toBe(false);
    expect(r.ready).toBe(false);
  });
});

describe('Resume Truth System', () => {
  it('labels every suggestion with a claim class', () => {
    const job = analyzeJobDescription({ text: DEMO_JOBS[0].description });
    const r = analyzeResume(DEMO_RESUME, { job, now: NOW });
    const patched = r.suggestions.filter((s) => s.patch);
    expect(patched.length).toBeGreaterThan(0);
    for (const s of patched) expect(s.claimClass).toBeDefined();
    for (const s of r.suggestions.filter((x) => x.truthStatus === 'UNSUPPORTED')) expect(AUTO_APPLICABLE_CLASSES).not.toContain(s.claimClass);
  });
  it('records provenance when a patch is applied, and clears it for user wording', () => {
    const e = DEMO_RESUME.experience[0];
    const patch = { op: 'replace_text' as const, target: { section: 'experience' as const, itemId: e.id, field: 'bullets', index: 0 }, expected: e.bullets[0], value: 'Rewritten.' };
    const a = applyPatches(DEMO_RESUME, [{ id: 's1', patch, claim: 'derived' }]);
    expect(a.doc.provenance[`experience:${e.id}:bullets:0`]).toBe('derived');
    const b = applyPatches(a.doc, [{ id: 's2', patch: { ...patch, expected: 'Rewritten.' }, override: 'My own words.' }]);
    expect(b.doc.provenance[`experience:${e.id}:bullets:0`]).toBeUndefined();
    expect(DEMO_RESUME.provenance[`experience:${e.id}:bullets:0`]).toBeUndefined();
  });
});

describe('smart questions & project optimization', () => {
  it('composes bullets only from user-provided facts', () => {
    const r = composeWithFacts('Developed a fake news detection model using Python and NLP.', { datasetSize: '20,000 articles', accuracy: '92%', f1: '0.89' });
    expect(r.text).toBe('Developed a fake news detection model using Python and NLP on a dataset of 20,000 articles, achieving 92% accuracy and an F1 score of 0.89.');
    expect(r.added).toContain('20,000 articles');
    // TruthGuard accepts it when the facts are supplied as context
    const check = verifyRewrite({ original: 'Developed a fake news detection model using Python and NLP.', suggested: r.text, context: r.added, corpus: 'Python NLP' });
    expect(check.status).not.toBe('UNSUPPORTED');
    // nothing supplied → nothing changes
    expect(composeWithFacts('Built a website.', {}).text).toBe('Built a website.');
  });
  it('asks domain-specific questions for projects lacking results', () => {
    const doc = ResumeDocumentSchema.parse({ personal: { name: 'A', email: 'a@b.co' }, projects: [{ id: 'p1', name: 'Fake news detector', technologies: ['Python', 'scikit-learn'], bullets: ['Trained a classification model to detect fake news articles.'] }] });
    const [p] = analyzeProjects(doc);
    expect(p.facets.find((f) => f.key === 'technology')!.present).toBe(true);
    expect(p.facets.find((f) => f.key === 'result')!.present).toBe(false);
    expect(p.facets.find((f) => f.key === 'scale')!.present).toBe(false);
    expect(p.questions[0].prompt).toMatch(/dataset/);
    expect(p.questions[0].fields).toEqual(expect.arrayContaining(['datasetSize', 'accuracy', 'f1']));
    const r = analyzeResume(doc, { now: NOW });
    expect(bulletQuestions(r.bullets).length).toBeGreaterThan(0);
  });
});

describe('career intelligence', () => {
  it('finds the most requested skill missing from the resume', () => {
    const jobs = [
      'Requirements:\n- Python\n- Docker\n- SQL',
      'Requirements:\n- Docker\n- AWS\n- Python',
      'Requirements:\n- Docker\n- Kubernetes',
    ].map((text) => analyzeJobDescription({ text }));
    const ci = careerIntelligence(mini, jobs);
    expect(ci.jobsAnalyzed).toBe(3);
    expect(ci.opportunity?.skill.term).toBe('Docker');
    expect(ci.opportunity?.message).toMatch(/100% of the jobs you analyzed/);
    expect(ci.opportunity?.advice).toMatch(/before claiming it as a skill/);
    expect(ci.strengths.map((s) => s.term)).toContain('Python');
  });
});

import { buildRenderModel, MARGIN_PT, resumeFragments as fragmentsOf, ResumeDocumentSchema as DocSchema, workEntries } from '../src';

describe('student sections', () => {
  const doc = DocSchema.parse({
    ...DEMO_RESUME,
    internships: [{ id: 'int_1', company: 'Acme Labs', role: 'Data Science Intern', location: '', startDate: 'May 2024', endDate: 'Jul 2024', current: false, bullets: ['Built a churn model with scikit-learn.'] }],
    hackathons: [{ id: 'h1', name: 'CropCast', description: 'Crop-price forecasting', technologies: ['Python'], link: '', bullets: ['Forecast prices from public data.'], event: 'Smart India Hackathon', date: '2024', result: 'Finalist' }],
    openSource: [{ id: 'os1', name: 'pandas', description: 'Docs fixes', technologies: ['Python'], link: '', bullets: ['Fixed groupby examples.'] }],
    leadership: [{ id: 'l1', company: 'ACM Chapter', role: 'Vice President', location: '', startDate: '2024', endDate: '', current: true, bullets: ['Ran weekly workshops.'] }],
    coursework: ['Data Structures', 'Operating Systems'],
    layout: { ...DEMO_RESUME.layout, margins: 'wide', hiddenSections: ['openSource'] },
  });

  it('renders the new sections (respecting hidden sections) with the chosen margins', () => {
    const m = buildRenderModel(doc);
    const titles = m.sections.map((s) => s.title.toLowerCase());
    expect(titles.some((t) => t.includes('internship'))).toBe(true);
    expect(titles.some((t) => t.includes('hackathon'))).toBe(true);
    expect(titles.some((t) => t.includes('leadership'))).toBe(true);
    expect(titles.some((t) => t.includes('coursework'))).toBe(true);
    expect(titles.some((t) => t.includes('open source'))).toBe(false);
    expect(m.margin).toBe(MARGIN_PT.wide);
  });

  it('counts internships as work experience and uses every section as evidence', () => {
    expect(workEntries(doc).map((e) => e.company)).toContain('Acme Labs');
    const text = fragmentsOf(doc).map((f) => f.text).join(' ');
    expect(text).toContain('churn model');
    expect(text).toContain('Forecast prices');
    expect(text).toContain('Data Structures');
    const report = analyzeResume(doc, { job: analyzeJobDescription({ text: DEMO_JOBS[0].description }) });
    const sk = report.keywords.find((k) => k.term === 'scikit-learn');
    if (sk) expect(sk.matched).toBe(true);
  });
});

describe('measured recommendation impact', () => {
  const job = analyzeJobDescription({ text: DEMO_JOBS[0].description, company: 'Acme', role: DEMO_JOBS[0].role });
  it('applies each change to a copy, re-scores it, and ranks by real gain', async () => {
    const { measureImpact } = await import('../src/index');
    const base = analyzeResume(DEMO_RESUME, { job });
    const r = measureImpact(DEMO_RESUME, base, { job });
    const patched = r.suggestions.filter((s) => s.patch);
    expect(patched.length).toBeGreaterThan(0);
    for (const s of patched) {
      expect(s.impact?.kind).toBe('measured');
      // the number is exactly what applying the patch does (overall before rounding)
      const applied = applyPatch(DEMO_RESUME, s.patch!, undefined, s.claimClass);
      const after = analyzeResume(applied.doc, { job });
      const { preciseOverall } = await import('../src/index');
      expect(s.impact!.overall).toBeCloseTo(preciseOverall(after) - preciseOverall(base), 1);
      expect(s.impact!.ats).toBe(after.scores.ats - base.scores.ats);
      expect(s.impact!.quality).toBe(after.scores.contentQuality - base.scores.contentQuality);
    }
    expect(r.suggestions.every((s, i) => i === 0 || (r.suggestions[i - 1].priority ?? 0) >= (s.priority ?? 0))).toBe(true);
    // the input report is not modified
    expect(base.suggestions[0].impact).toBeUndefined();
  });

  it('builds a fix plan whose steps only go up and reproduce the final score', async () => {
    const { measureImpact } = await import('../src/index');
    const r = measureImpact(DEMO_RESUME, analyzeResume(DEMO_RESUME, { job }), { job });
    const plan = r.fixPlan!;
    let doc = DEMO_RESUME;
    for (const step of plan.steps) {
      const s = r.suggestions.find((x) => x.id === step.suggestionId)!;
      doc = applyPatch(doc, s.patch!, undefined, s.claimClass).doc;
      expect(analyzeResume(doc, { job }).scores.overall).toBe(step.overall);
    }
    expect(plan.end.overall).toBeGreaterThanOrEqual(plan.start.overall);
    // small quality gains count too: the demo resume's weak phrasing is fixable from what it already says
    expect(plan.steps.length).toBeGreaterThan(0);
    expect(plan.end.quality).toBeGreaterThan(plan.start.quality);
    for (let i = 1; i < plan.steps.length; i++) {
      expect(plan.steps[i].ats).toBeGreaterThanOrEqual(plan.steps[i - 1].ats);
      expect(plan.steps[i].quality).toBeGreaterThanOrEqual(plan.steps[i - 1].quality);
    }
  });

  it('ranks changes you can make above skills you may not have', async () => {
    const { measureImpact } = await import('../src/index');
    const r = measureImpact(DEMO_RESUME, analyzeResume(DEMO_RESUME, { job }), { job });
    const firstPotential = r.suggestions.findIndex((s) => s.impact?.kind === 'potential');
    const measuredHigh = r.suggestions.findIndex((s) => s.impact?.kind === 'measured' && s.impact.overall > 0 && s.severity === 'high');
    if (measuredHigh >= 0 && firstPotential >= 0) expect(measuredHigh).toBeLessThan(firstPotential);
  });

  it('missing skills get a potential effect but never a patch', async () => {
    const { measureImpact } = await import('../src/index');
    const r = measureImpact(DEMO_RESUME, analyzeResume(DEMO_RESUME, { job }), { job });
    const missing = r.suggestions.filter((s) => s.title.startsWith('Missing keyword:'));
    expect(missing.length).toBeGreaterThan(0);
    for (const m of missing) {
      expect(m.patch).toBeUndefined();
      expect(m.impact?.kind).toBe('potential');
    }
  });
});
