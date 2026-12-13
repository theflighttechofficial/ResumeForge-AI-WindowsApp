/**
 * Golden-file comparison for resume import.
 *
 * Only the keys present in the expected JSON are compared, so internal fields (ids,
 * provenance, layout details) are ignored. Arrays must have the same length. Strings
 * are compared after whitespace normalisation. `sectionOrder` is compared against the
 * non-empty sections of the document's layout order.
 */
import { isSectionEmpty, type ResumeDocument, type SectionKey } from '@resumeforge/shared';

const ws = (s: string) => s.replace(/\s+/g, ' ').trim();

export function diffAgainst(actual: unknown, expected: unknown, path = ''): string[] {
  if (typeof expected === 'string') {
    return typeof actual === 'string' && ws(actual) === ws(expected) ? [] : [`${path}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`];
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return [`${path}: got ${JSON.stringify(actual)}, want an array`];
    const out: string[] = [];
    if (actual.length !== expected.length) out.push(`${path}: got ${actual.length} items, want ${expected.length}: ${JSON.stringify(actual).slice(0, 400)}`);
    for (let i = 0; i < Math.min(actual.length, expected.length); i++) out.push(...diffAgainst(actual[i], expected[i], `${path}[${i}]`));
    return out;
  }
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return [`${path}: got ${JSON.stringify(actual)}, want an object`];
    return Object.entries(expected).flatMap(([k, v]) => diffAgainst((actual as Record<string, unknown>)[k], v, path ? `${path}.${k}` : k));
  }
  return actual === expected ? [] : [`${path}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`];
}

/** The document as the golden files describe it: the sections plus the source section order. */
export function goldenView(doc: ResumeDocument): Record<string, unknown> {
  const sectionOrder = doc.layout.sectionOrder.filter((k: SectionKey) => !isSectionEmpty(doc, k));
  return { ...doc, sectionOrder };
}
