import { DATE_RANGE_RE, type FormattingSignals, type ResumeDocument } from '@resumeforge/shared';

/**
 * Scores how trustworthy a parse is, so the app can tell the user what to check and —
 * in Online mode — decide whether Gemini should re-read the PDF.
 * 100 = everything looks consistent. Below ~75 something is probably jumbled.
 */
export function assessParse(doc: ResumeDocument, signals: FormattingSignals, warnings: string[]): { score: number; issues: string[] } {
  let score = 100;
  const issues: string[] = [];
  const hit = (points: number, issue: string) => { score -= points; issues.push(issue); };

  if (!doc.personal.name) hit(12, 'Name not found');
  if (!doc.personal.email && !doc.personal.phone) hit(10, 'No contact details found');
  const entries = [...doc.experience, ...doc.internships, ...doc.research, ...doc.leadership];
  const projects = [...doc.projects, ...doc.hackathons, ...doc.openSource];
  if (!entries.length && !projects.length) hit(25, 'No experience or projects found');
  const headless = entries.filter((e) => !e.role && !e.company).length;
  if (headless) hit(Math.min(20, headless * 8), `${headless} entr${headless === 1 ? 'y has' : 'ies have'} no job title or company`);
  const nameless = projects.filter((p) => !p.name || p.name === 'Project').length;
  if (nameless) hit(Math.min(10, nameless * 5), `${nameless} project(s) without a name`);
  const bullets = [...entries, ...projects].flatMap((x) => x.bullets);
  const cut = bullets.filter((b) => /(\b(and|of|in|for|with|the|to|on|a|an)|[,–-])$/i.test(b.trim()) || /^[a-z]/.test(b.trim())).length;
  if (cut) hit(Math.min(15, cut * 5), `${cut} bullet(s) look cut off or split`);
  const merged = bullets.filter((b) => b.length > 420 || (DATE_RANGE_RE.test(b) && b.length > 60)).length;
  if (merged) hit(Math.min(15, merged * 5), `${merged} bullet(s) look merged with other text`);
  const datesInHeaders = entries.filter((e) => /\b(19|20)\d{2}\b/.test(`${e.role} ${e.company}`)).length;
  if (datesInHeaders) hit(Math.min(10, datesInHeaders * 5), 'Dates mixed into job titles or company names');
  if (!doc.education.length) hit(8, 'Education not found');
  if (doc.skills.technical.length + doc.skills.tools.length + doc.skills.softSkills.length === 0) hit(8, 'Skills not found');
  const unmapped = warnings.filter((w) => /could not be mapped/.test(w)).length;
  if (unmapped) hit(Math.min(10, unmapped * 5), 'Some sections could not be recognised');
  if (signals.multiColumn) hit(5, 'Multi-column layout (reading order was reconstructed)');
  return { score: Math.max(0, Math.min(100, score)), issues };
}
