import type { ResumeDocument } from '../schema/resume';
import type { ClaimClass, SuggestionPatch } from '../schema/analysis';
import { allSkills, provenanceKey } from '../schema/resume';
import { lookupTerm, skillBucket } from './taxonomy';

export interface ApplyResult {
  doc: ResumeDocument;
  applied: boolean;
  reason?: string;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function clone<T>(x: T): T {
  return typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x));
}

/**
 * Applies a single patch immutably. A patch carries the text it expects to replace;
 * if the resume changed since the suggestion was generated, the patch is refused
 * instead of silently overwriting the user's newer edit.
 */
export function applyPatch(input: ResumeDocument, patch: SuggestionPatch, override?: string, claim?: ClaimClass): ApplyResult {
  const r = applyPatchInner(input, patch, override);
  if (r.applied) {
    // Resume Truth System: remember where generated text came from.
    // The user's own wording (override) is treated as user-written: no provenance entry.
    const key = patch.op === 'set_summary' ? provenanceKey({ section: 'summary' }) : provenanceKey(patch.target);
    r.doc.provenance = { ...(r.doc.provenance ?? {}) };
    if (override !== undefined || !claim) delete r.doc.provenance[key];
    else r.doc.provenance[key] = claim;
  }
  return r;
}

function applyPatchInner(input: ResumeDocument, patch: SuggestionPatch, override?: string): ApplyResult {
  const doc = clone(input);
  const t = patch.target;
  const value = override ?? patch.value;

  if (patch.op === 'set_summary') {
    if (patch.expected !== undefined && norm(doc.summary) !== norm(patch.expected)) return { doc: input, applied: false, reason: 'Summary changed since this suggestion was generated.' };
    doc.summary = String(value);
    return { doc, applied: true };
  }

  if (patch.op === 'add_skills' || patch.op === 'remove_skills') {
    const names = (Array.isArray(value) ? value : String(value).split(',')).map((s) => s.trim()).filter(Boolean);
    if (patch.op === 'add_skills') {
      const existing = new Set(allSkills(doc).map(norm));
      for (const n of names) {
        if (existing.has(norm(n))) continue;
        const bucket = patch.bucket ?? (lookupTerm(n) ? skillBucket(lookupTerm(n)!.category) : 'technical');
        doc.skills[bucket].push(n);
        existing.add(norm(n));
      }
    } else {
      const drop = new Set(names.map(norm));
      // remove duplicates: keep the first occurrence of each skill across all buckets
      const seen = new Set<string>();
      for (const c of doc.skills.categories) {
        c.items = c.items.filter((s) => {
          const k = norm(s);
          if (drop.has(k) && seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
      for (const b of ['technical', 'tools', 'softSkills'] as const) {
        doc.skills[b] = doc.skills[b].filter((s) => {
          const k = norm(s);
          if (drop.has(k) && seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
    }
    return { doc, applied: true };
  }

  // replace_text
  const text = String(value);
  const fail = (reason: string): ApplyResult => ({ doc: input, applied: false, reason });
  const check = (current: string | undefined) => patch.expected === undefined || (current !== undefined && norm(current) === norm(patch.expected));

  switch (t.section) {
    case 'summary':
      if (!check(doc.summary)) return fail('Summary changed since this suggestion was generated.');
      doc.summary = text;
      return { doc, applied: true };
    case 'personal': {
      const f = (t.field ?? 'headline') as keyof ResumeDocument['personal'];
      if (!check(doc.personal[f])) return fail('Field changed since this suggestion was generated.');
      doc.personal[f] = text;
      return { doc, applied: true };
    }
    case 'experience':
    case 'internships':
    case 'research':
    case 'leadership':
    case 'projects':
    case 'hackathons':
    case 'openSource':
    case 'volunteering':
    case 'education': {
      const list = doc[t.section] as Array<{ id: string; bullets?: string[]; details?: string[]; description?: string }>;
      const item = list.find((x) => x.id === t.itemId);
      if (!item) return fail('The item this suggestion refers to no longer exists.');
      if (t.field === 'description' && 'description' in item) {
        if (!check(item.description)) return fail('Description changed since this suggestion was generated.');
        item.description = text;
        return { doc, applied: true };
      }
      const arr = t.section === 'education' ? item.details : item.bullets;
      if (!arr || t.index === undefined || t.index < 0 || t.index >= arr.length) return fail('Bullet no longer exists.');
      if (!check(arr[t.index])) return fail('Bullet changed since this suggestion was generated.');
      arr[t.index] = text;
      return { doc, applied: true };
    }
    case 'achievements': {
      const item = doc.achievements.find((a) => a.id === t.itemId);
      if (!item) return fail('Achievement no longer exists.');
      if (!check(item.text)) return fail('Achievement changed since this suggestion was generated.');
      item.text = text;
      return { doc, applied: true };
    }
    default:
      return fail('This suggestion cannot be applied automatically.');
  }
}

/** Applies a list of patches in order; returns the final doc plus per-patch outcome. */
export function applyPatches(doc: ResumeDocument, patches: Array<{ id: string; patch: SuggestionPatch; override?: string; claim?: ClaimClass }>) {
  let current = doc;
  const results: Array<{ id: string; applied: boolean; reason?: string }> = [];
  for (const p of patches) {
    const r = applyPatch(current, p.patch, p.override, p.claim);
    current = r.doc;
    results.push({ id: p.id, applied: r.applied, reason: r.reason });
  }
  return { doc: current, results };
}
