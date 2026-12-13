/**
 * Stage 5: fidelity guard. Compares the structured result with the extracted text.
 *
 *  - Coverage: every word token of the source (except section headings and labels the
 *    parser consumed, such as "Tech:") must appear in the result as often as in the source.
 *    Missing tokens are reported with the source lines they came from ("Unplaced text").
 *  - No new words: every word token of the result must exist in the source. This blocks
 *    rewrites ("...using Python" when the file never said it).
 */
import type { ResumeDocument } from '@resumeforge/shared';
import { normalizeHeading, tokens } from './text';
import type { Line } from './types';

export interface FidelityReport {
  /** word tokens in the source (headings and consumed labels excluded) */
  sourceTokens: number;
  /** of those, how many were placed in the result */
  placedTokens: number;
  /** placed / source, 0-1 */
  coverage: number;
  dropped: Array<{ token: string; count: number }>;
  /** source lines that hold tokens missing from the result, as written */
  unplacedLines: string[];
  /** result tokens that do not exist anywhere in the source */
  newWords: string[];
}

/** Every user-visible string of the document (ids, layout and provenance excluded). */
export function documentStrings(doc: ResumeDocument): string[] {
  const out: string[] = [];
  const walk = (v: unknown, key = '') => {
    if (key === 'id' || key === 'layout' || key === 'provenance') return;
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(doc);
  return out;
}

const count = (ts: string[]) => {
  const m = new Map<string, number>();
  for (const t of ts) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
};

export function checkFidelity(lines: Line[], headingLines: Line[], doc: ResumeDocument, consumedLabels: string[] = []): FidelityReport {
  const headings = new Set(headingLines);
  const content = lines.filter((l) => !headings.has(l));
  const src = count(content.flatMap((l) => tokens(l.text)));
  for (const t of consumedLabels.flatMap(tokens)) {
    const n = src.get(t) ?? 0;
    if (n > 1) src.set(t, n - 1);
    else src.delete(t);
  }
  const res = count(documentStrings(doc).flatMap(tokens));

  // vocabulary of the whole file, including headings and squeezed letter-spaced words
  const vocab = new Set<string>();
  for (const l of lines) {
    for (const t of tokens(l.text)) vocab.add(t);
    if (l.text.length <= 60) vocab.add(normalizeHeading(l.text).toLowerCase());
    // pdf.js may put stray spaces inside a word: allow the squeezed pairs too
    const ts = tokens(l.text);
    for (let i = 0; i + 1 < ts.length; i++) vocab.add(ts[i] + ts[i + 1]);
  }

  let sourceTokens = 0;
  let placed = 0;
  const dropped: FidelityReport['dropped'] = [];
  for (const [t, n] of src) {
    sourceTokens += n;
    const got = Math.min(n, res.get(t) ?? 0);
    placed += got;
    if (got < n) dropped.push({ token: t, count: n - got });
  }
  const missing = new Set(dropped.map((d) => d.token));
  const unplacedLines = missing.size ? content.filter((l) => tokens(l.text).some((t) => missing.has(t))).map((l) => l.text) : [];
  const newWords = [...res.keys()].filter((t) => !vocab.has(t));
  return {
    sourceTokens,
    placedTokens: placed,
    coverage: sourceTokens ? placed / sourceTokens : 1,
    dropped,
    unplacedLines,
    newWords,
  };
}
