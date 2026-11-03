/**
 * Conservative, rule-based bullet rewrites (used when no AI provider is configured,
 * and as a baseline the AI must beat). Only restructures the user's own words —
 * never adds facts. Output still passes through TruthGuard.
 */

const IRREGULAR: Record<string, string> = {
  building: 'built', writing: 'wrote', running: 'ran', making: 'made', leading: 'led', teaching: 'taught', setting: 'set',
  getting: 'got', doing: 'did', bringing: 'brought', drawing: 'drew', finding: 'found', holding: 'held', keeping: 'kept',
  shipping: 'shipped', planning: 'planned', mapping: 'mapped', scanning: 'scanned', debugging: 'debugged', logging: 'logged',
  designing: 'designed', developing: 'developed', testing: 'tested', creating: 'created', managing: 'managed', analyzing: 'analyzed',
  analysing: 'analysed', implementing: 'implemented', maintaining: 'maintained', deploying: 'deployed', integrating: 'integrated',
  automating: 'automated', optimizing: 'optimized', cleaning: 'cleaned', preparing: 'prepared', training: 'trained',
  researching: 'researched', documenting: 'documented', coordinating: 'coordinated', organizing: 'organized', monitoring: 'monitored',
  configuring: 'configured', migrating: 'migrated', refactoring: 'refactored', reviewing: 'reviewed', visualizing: 'visualized',
  collecting: 'collected', processing: 'processed', handling: 'handled', supporting: 'supported', fixing: 'fixed', improving: 'improved',
  modeling: 'modeled', modelling: 'modelled', evaluating: 'evaluated', conducting: 'conducted', generating: 'generated', programming: 'programmed',
};

function pastTense(gerund: string): string | null {
  const g = gerund.toLowerCase();
  if (IRREGULAR[g]) return IRREGULAR[g];
  if (!g.endsWith('ing') || g.length < 6) return null;
  // "creating" → "creat" + "ed", "stopping" → "stopp" + "ed", "deploying" → "deploy" + "ed"
  return g.slice(0, -3) + 'ed';
}

function gerund(verb: string): string {
  const v = verb.toLowerCase();
  if (v.endsWith('ing')) return v;
  if (/[^e]e$/.test(v)) return v.slice(0, -1) + 'ing';
  if (/^[^aeiou]*[aeiou][bdgmnpt]$/.test(v)) return v + v.slice(-1) + 'ing';
  return v + 'ing';
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const PAST_IRREGULAR: Record<string, string> = { build: 'built', write: 'wrote', run: 'ran', make: 'made', lead: 'led', teach: 'taught', set: 'set', get: 'got', do: 'did', bring: 'brought', draw: 'drew', find: 'found', hold: 'held', keep: 'kept', ship: 'shipped', plan: 'planned', map: 'mapped', scan: 'scanned', debug: 'debugged', log: 'logged', fix: 'fixed' };

/** -ing words that often start a bullet as nouns ("Training sessions for …"): never turned into verbs. */
const NOUN_LIKE = new Set(['training', 'processing', 'programming', 'testing', 'logging', 'planning', 'mapping', 'monitoring', 'modeling', 'modelling', 'handling', 'setting', 'holding', 'building', 'running', 'documenting', 'reviewing']);

/** "automate" → "automated", "analyze" → "analyzed", "deploy" → "deployed", "classify" → "classified". */
function pastOf(verb: string): string {
  const v = verb.toLowerCase();
  if (PAST_IRREGULAR[v]) return PAST_IRREGULAR[v];
  if (v.endsWith('e')) return v + 'd';
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ied';
  return v + 'ed';
}

/** Leading-phrase patterns we can safely restructure. */
const RULES: Array<{ re: RegExp; build: (m: RegExpMatchArray) => string | null }> = [
  // "Responsible for maintaining X" → "Maintained X"
  { re: /^(?:was\s+)?(?:responsible for|in charge of|tasked with|involved in|worked on|duties included)\s+([a-z]+ing)\b\s*(.*)$/i, build: (m) => { const v = pastTense(m[1]); return v ? `${cap(v)} ${m[2]}` : null; } },
  // "Helped (in|with) building X" → "Contributed to building X"
  { re: /^(?:helped|assisted|supported)\s+(?:in|with)\s+([a-z]+ing\b.*)$/i, build: (m) => `Contributed to ${m[1]}` },
  // "Helped with the migration" → "Contributed to the migration"
  { re: /^(?:helped|assisted)\s+(?:with|in|on)\s+(.*)$/i, build: (m) => `Contributed to ${m[1]}` },
  // "Helped build X" → "Contributed to building X"
  { re: /^(?:helped|assisted)\s+(?:the\s+team\s+)?(?:to\s+)?(?!(?:with|in|on|the|a|an|out)\b)([a-z]+)\b\s*(.*)$/i, build: (m) => `Contributed to ${gerund(m[1])} ${m[2]}` },
  // "Worked on the checkout flow" → "Contributed to the checkout flow" (keeps the original scope)
  { re: /^worked on\s+(.*)$/i, build: (m) => `Contributed to ${m[1]}` },
  // "Participated in X" → "Contributed to X"
  { re: /^(?:participated in|was part of|was involved in)\s+(.*)$/i, build: (m) => `Contributed to ${m[1]}` },
  // "Worked with X to Y" → "Collaborated with X to Y"
  { re: /^worked with\s+(.*)$/i, build: (m) => `Collaborated with ${m[1]}` },
  // "Made a X" → "Created a X"
  { re: /^made\s+(a|an|the)\s+(.*)$/i, build: (m) => `Created ${m[1]} ${m[2]}` },
  // "Did X analysis" → "Performed X analysis"
  { re: /^did\s+(.*)$/i, build: (m) => `Performed ${m[1]}` },
  // "I developed X" → "Developed X"
  { re: /^(?:i|we)\s+([a-z]+ed)\s+(.*)$/i, build: (m) => `${cap(m[1])} ${m[2]}` },
  // "My role was to design X" / "I was asked to build X" → "Designed X"
  { re: /^(?:my (?:role|job|task|responsibility) (?:was|involved)|i was (?:asked|hired|assigned) to|was (?:asked|assigned) to)\s+(?:to\s+)?([a-z]+)\s+(.*)$/i, build: (m) => (m[1].endsWith('ing') ? null : `${cap(pastOf(m[1]))} ${m[2]}`) },
  // "Used Python to automate reports" → "Automated reports using Python"
  { re: /^(?:used|utilized|utilised|leveraged)\s+(.{2,60}?)\s+to\s+([a-z]+)\s+(.+)$/i, build: (m) => `${cap(pastOf(m[2]))} ${m[3].replace(/[.]$/, '')} using ${m[1]}` },
  // "Developing dashboards for X" → "Developed dashboards for X"
  { re: /^([a-z]+ing)\s+(.+)$/i, build: (m) => { const g = m[1].toLowerCase(); const v = NOUN_LIKE.has(g) ? null : IRREGULAR[g]; return v ? `${cap(v)} ${m[2]}` : null; } },
  // "Was responsible for the payroll system" → "Owned the payroll system"
  { re: /^(?:was\s+)?(?:responsible for|in charge of)\s+((?:the|a|an|all|our)\s+.*)$/i, build: (m) => `Owned ${m[1]}` },
];

/** Filler that weakens a bullet without changing its facts. */
const FILLER: Array<[RegExp, string]> = [
  [/^(?:successfully|actively|effectively|efficiently)\s+/i, ''],
  [/\s*,?\s*(?:etc\.?|and so on|and more)\s*\.?$/i, ''],
  [/\b(?:various|several different|a number of)\s+/gi, ''],
];

export function ruleRewriteBullet(text: string): string | null {
  let clean = text.trim().replace(/^[•\-*▪◦●·–—>\s]+/, '').replace(/\s+/g, ' ');
  const original = clean;
  for (const [re, by] of FILLER) clean = clean.replace(re, by).trim();
  if (clean && clean !== original) clean = cap(clean);
  for (const r of RULES) {
    const m = clean.match(r.re);
    if (m) {
      const out = r.build(m);
      if (!out) continue;
      const result = out.replace(/\s+/g, ' ').trim().replace(/\s+([.,;])/g, '$1');
      if (result.toLowerCase() !== original.toLowerCase() && result.length > 8) return result.endsWith('.') || !original.endsWith('.') ? result : result + '.';
    }
  }
  // no structural rule applied, but removing filler still helps
  return clean !== original && clean.length > 8 ? clean : null;
}
