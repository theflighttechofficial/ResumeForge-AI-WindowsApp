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
];

export function ruleRewriteBullet(text: string): string | null {
  const clean = text.trim().replace(/^[•\-*▪◦●·–—>\s]+/, '').replace(/\s+/g, ' ');
  for (const r of RULES) {
    const m = clean.match(r.re);
    if (m) {
      const out = r.build(m);
      if (!out) continue;
      const result = out.replace(/\s+/g, ' ').trim().replace(/\s+([.,;])/g, '$1');
      if (result.toLowerCase() !== clean.toLowerCase() && result.length > 8) return result.endsWith('.') || !clean.endsWith('.') ? result : result + '.';
    }
  }
  return null;
}
