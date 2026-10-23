import { ENTRY_SECTIONS, ITEM_LABELS, PROJECT_SECTIONS, type Project, type ResumeDocument } from '../schema/resume';
import type { SectionRef, SuggestionTarget } from '../schema/analysis';

/** A located fragment of resume text — lets every finding point at where it came from. */
export interface Fragment {
  section: SectionRef;
  label: string;
  text: string;
  target: SuggestionTarget;
  kind: 'bullet' | 'summary' | 'skill' | 'header' | 'description' | 'item';
}

export function resumeFragments(doc: ResumeDocument): Fragment[] {
  const out: Fragment[] = [];
  const p = doc.personal;
  if (p.headline) out.push({ section: 'personal', label: 'Headline', text: p.headline, target: { section: 'personal', field: 'headline' }, kind: 'header' });
  if (doc.summary.trim()) out.push({ section: 'summary', label: 'Summary', text: doc.summary, target: { section: 'summary' }, kind: 'summary' });

  for (const section of ENTRY_SECTIONS) {
    for (const e of doc[section]) {
      const label = `${ITEM_LABELS[section]} → ${e.company || e.role || 'Untitled'}`;
      out.push({ section, label, text: [e.role, e.company].filter(Boolean).join(' at '), target: { section, itemId: e.id, field: 'role' }, kind: 'header' });
      e.bullets.forEach((b, i) => {
        if (b.trim()) out.push({ section, label, text: b, target: { section, itemId: e.id, field: 'bullets', index: i }, kind: 'bullet' });
      });
    }
  }
  for (const section of PROJECT_SECTIONS) {
    for (const pr of doc[section] as Project[]) {
      const label = `${ITEM_LABELS[section]} → ${pr.name || 'Untitled'}`;
      out.push({ section, label, text: pr.name, target: { section, itemId: pr.id, field: 'name' }, kind: 'header' });
      const ev = (pr as Project & { event?: string; result?: string });
      if (ev.event?.trim() || ev.result?.trim()) out.push({ section, label, text: [ev.event, ev.result].filter(Boolean).join(' — '), target: { section, itemId: pr.id, field: 'event' }, kind: 'item' });
      if (pr.description.trim()) out.push({ section, label, text: pr.description, target: { section, itemId: pr.id, field: 'description' }, kind: 'description' });
      if (pr.technologies.length) out.push({ section, label, text: pr.technologies.join(', '), target: { section, itemId: pr.id, field: 'technologies' }, kind: 'skill' });
      pr.bullets.forEach((b, i) => {
        if (b.trim()) out.push({ section, label, text: b, target: { section, itemId: pr.id, field: 'bullets', index: i }, kind: 'bullet' });
      });
    }
  }
  const sk = doc.skills;
  if (sk.technical.length) out.push({ section: 'skills', label: 'Skills → Technical', text: sk.technical.join(', '), target: { section: 'skills', field: 'technical' }, kind: 'skill' });
  if (sk.tools.length) out.push({ section: 'skills', label: 'Skills → Tools', text: sk.tools.join(', '), target: { section: 'skills', field: 'tools' }, kind: 'skill' });
  if (sk.softSkills.length) out.push({ section: 'skills', label: 'Skills → Soft skills', text: sk.softSkills.join(', '), target: { section: 'skills', field: 'softSkills' }, kind: 'skill' });

  for (const ed of doc.education) {
    const label = `Education → ${ed.institution || ed.degree || 'Education'}`;
    out.push({ section: 'education', label, text: [ed.degree, ed.field, ed.institution].filter(Boolean).join(', '), target: { section: 'education', itemId: ed.id }, kind: 'header' });
    ed.details.forEach((d, i) => d.trim() && out.push({ section: 'education', label, text: d, target: { section: 'education', itemId: ed.id, field: 'details', index: i }, kind: 'bullet' }));
  }
  for (const c of doc.certifications) {
    if (c.name.trim()) out.push({ section: 'certifications', label: 'Certifications', text: [c.name, c.issuer].filter(Boolean).join(' — '), target: { section: 'certifications', itemId: c.id }, kind: 'item' });
  }
  for (const a of doc.achievements) {
    if (a.text.trim()) out.push({ section: 'achievements', label: 'Achievements', text: a.text, target: { section: 'achievements', itemId: a.id }, kind: 'item' });
  }
  for (const pub of doc.publications) {
    if (pub.title.trim()) out.push({ section: 'publications', label: 'Publications', text: [pub.title, pub.venue].filter(Boolean).join(', '), target: { section: 'publications', itemId: pub.id }, kind: 'item' });
  }
  if (doc.coursework.some((c) => c.trim())) out.push({ section: 'coursework', label: 'Relevant Coursework', text: doc.coursework.filter((c) => c.trim()).join(', '), target: { section: 'coursework' }, kind: 'skill' });
  for (const v of doc.volunteering) {
    const label = `Volunteering → ${v.organization || v.role}`;
    out.push({ section: 'volunteering', label, text: [v.role, v.organization].filter(Boolean).join(' at '), target: { section: 'volunteering', itemId: v.id }, kind: 'header' });
    v.bullets.forEach((b, i) => b.trim() && out.push({ section: 'volunteering', label, text: b, target: { section: 'volunteering', itemId: v.id, field: 'bullets', index: i }, kind: 'bullet' }));
  }
  return out;
}

/** Plain-text rendering of the whole resume (used for TruthGuard and keyword search). */
export function resumeToText(doc: ResumeDocument): string {
  const p = doc.personal;
  const head = [p.name, p.headline, p.email, p.phone, p.location, p.linkedin, p.github, p.portfolio].filter(Boolean).join('\n');
  return [head, ...resumeFragments(doc).map((f) => f.text)].join('\n');
}

export function bulletFragments(doc: ResumeDocument): Fragment[] {
  return resumeFragments(doc).filter((f) => f.kind === 'bullet' && f.section !== 'education');
}
