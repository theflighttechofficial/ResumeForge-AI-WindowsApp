import { z } from 'zod';

/**
 * Canonical structured resume model.
 * Everything in ResumeForge (builder, parser, analyzer, optimizer, exporters)
 * reads and writes this shape. Raw text is never the source of truth.
 */

const str = (max = 500) => z.string().max(max).default('');
const id = () => z.string().min(1).max(64);

export const PersonalSchema = z.object({
  name: str(120),
  headline: str(300),
  email: str(200),
  phone: str(40),
  location: str(120),
  linkedin: str(300),
  github: str(300),
  portfolio: str(300),
});

export const ExperienceSchema = z.object({
  id: id(),
  company: str(160),
  role: str(160),
  /** a line under the header, e.g. "Project: ..." or a department */
  subtitle: str(300),
  location: str(120),
  startDate: str(40),
  endDate: str(40),
  /** a note written after the end date, e.g. "(expected)" */
  endNote: str(60),
  current: z.boolean().default(false),
  /** research: where the work was submitted, accepted or published */
  venue: str(200),
  bullets: z.array(z.string().max(600)).max(30).default([]),
});

export const EducationSchema = z.object({
  id: id(),
  institution: str(200),
  degree: str(160),
  field: str(160),
  location: str(120),
  startDate: str(40),
  endDate: str(40),
  gpa: str(40),
  /** the score label as written: "CGPA", "GPA", "Percentage"... Empty means "GPA". */
  scoreLabel: str(30),
  /** a note written after the end date, e.g. "(expected)" */
  endNote: str(60),
  details: z.array(z.string().max(400)).max(15).default([]),
});

export const ProjectSchema = z.object({
  id: id(),
  name: str(160),
  description: str(600),
  technologies: z.array(z.string().max(60)).max(40).default([]),
  link: str(300),
  /** right-column context that is not a link, e.g. "Personal project, 2026" or an event */
  context: str(200),
  bullets: z.array(z.string().max(600)).max(20).default([]),
});

export const CertificationSchema = z.object({
  id: id(),
  name: str(200),
  issuer: str(160),
  date: str(40),
  url: str(300),
});

export const TextItemSchema = z.object({
  id: id(),
  text: z.string().max(600).default(''),
});

export const PublicationSchema = z.object({
  id: id(),
  title: str(300),
  venue: str(200),
  authors: str(300),
  date: str(40),
  url: str(300),
});

export const VolunteeringSchema = z.object({
  id: id(),
  organization: str(160),
  role: str(160),
  location: str(120),
  subtitle: str(300),
  startDate: str(40),
  endDate: str(40),
  bullets: z.array(z.string().max(600)).max(15).default([]),
});

/** Hackathons, competitions and similar events: a project built at a named event. */
export const HackathonSchema = ProjectSchema.extend({
  event: str(200),
  date: str(40),
  result: str(160),
});

/** A labeled skills row as written on the resume, e.g. "Languages: Python, SQL". */
export const SkillCategorySchema = z.object({
  id: id(),
  label: str(80),
  items: z.array(z.string().max(80)).max(80).default([]),
});

/** A section the app has no dedicated form for, kept with its original title. */
export const CustomSectionSchema = z.object({
  id: id(),
  title: str(120),
  lines: z.array(z.string().max(600)).max(60).default([]),
});

export const SkillsSchema = z.object({
  categories: z.array(SkillCategorySchema).max(20).default([]),
  technical: z.array(z.string().max(60)).max(80).default([]),
  tools: z.array(z.string().max(60)).max(80).default([]),
  softSkills: z.array(z.string().max(60)).max(40).default([]),
});

export const SECTION_KEYS = [
  'summary',
  'experience',
  'internships',
  'education',
  'skills',
  'projects',
  'research',
  'hackathons',
  'openSource',
  'leadership',
  'certifications',
  'achievements',
  'publications',
  'volunteering',
  'coursework',
  /** sections the app has no dedicated form for (doc.customSections), kept with their own titles */
  'customSections',
] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export const SectionKeySchema = z.enum(SECTION_KEYS);

export const SECTION_LABELS: Record<SectionKey, string> = {
  summary: 'Professional Summary',
  experience: 'Experience',
  internships: 'Internships',
  education: 'Education',
  skills: 'Skills',
  projects: 'Projects',
  research: 'Research Experience',
  hackathons: 'Hackathons & Competitions',
  openSource: 'Open Source Contributions',
  leadership: 'Leadership',
  certifications: 'Certifications',
  achievements: 'Achievements',
  publications: 'Publications',
  volunteering: 'Volunteer Experience',
  coursework: 'Relevant Coursework',
  customSections: 'Other sections',
};

/** Sections whose items share the Experience shape (organisation, role, dates, bullets). */
export const ENTRY_SECTIONS = ['experience', 'internships', 'research', 'leadership'] as const;
export type EntrySection = (typeof ENTRY_SECTIONS)[number];
/** Sections whose items share the Project shape (name, description, technologies, link, bullets). */
export const PROJECT_SECTIONS = ['projects', 'hackathons', 'openSource'] as const;
export type ProjectSection = (typeof PROJECT_SECTIONS)[number];
/** Sections whose items carry an editable `bullets` array. */
export const BULLET_SECTIONS = [...ENTRY_SECTIONS, ...PROJECT_SECTIONS, 'volunteering'] as const;
export type BulletSection = (typeof BULLET_SECTIONS)[number];

/** Labels used when an item from a section is referenced ("Internship → Acme"). */
export const ITEM_LABELS: Record<BulletSection, string> = {
  experience: 'Experience',
  internships: 'Internship',
  research: 'Research',
  leadership: 'Leadership',
  projects: 'Project',
  hackathons: 'Hackathon',
  openSource: 'Open source',
  volunteering: 'Volunteering',
};

export const TEMPLATE_IDS = ['classic', 'modern', 'minimal', 'technical', 'academic'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export const LayoutSchema = z.object({
  template: z.enum(TEMPLATE_IDS).default('classic'),
  paper: z.enum(['A4', 'LETTER']).default('A4'),
  sectionOrder: z.array(SectionKeySchema).default([...SECTION_KEYS]),
  hiddenSections: z.array(SectionKeySchema).default([]),
  /** page margins: narrow 0.5in, normal 0.75in, wide 1in */
  margins: z.enum(['narrow', 'normal', 'wide']).default('normal'),
  /** standard ATS-safe font family; "template" keeps the template's own choice */
  font: z.enum(['template', 'sans', 'serif']).default('template'),
  /** page count of the imported file: exports tighten spacing (within limits) to stay within it */
  targetPages: z.number().int().min(1).max(10).nullable().default(null),
});

export const MARGIN_PT: Record<'narrow' | 'normal' | 'wide', number> = { narrow: 36, normal: 54, wide: 72 };

export const ResumeDocumentSchema = z.object({
  personal: PersonalSchema.default({}),
  summary: z.string().max(2000).default(''),
  experience: z.array(ExperienceSchema).max(30).default([]),
  education: z.array(EducationSchema).max(15).default([]),
  skills: SkillsSchema.default({}),
  projects: z.array(ProjectSchema).max(30).default([]),
  certifications: z.array(CertificationSchema).max(40).default([]),
  achievements: z.array(TextItemSchema).max(40).default([]),
  publications: z.array(PublicationSchema).max(40).default([]),
  volunteering: z.array(VolunteeringSchema).max(20).default([]),
  internships: z.array(ExperienceSchema).max(20).default([]),
  research: z.array(ExperienceSchema).max(15).default([]),
  leadership: z.array(ExperienceSchema).max(15).default([]),
  hackathons: z.array(HackathonSchema).max(20).default([]),
  openSource: z.array(ProjectSchema).max(20).default([]),
  coursework: z.array(z.string().max(120)).max(30).default([]),
  customSections: z.array(CustomSectionSchema).max(10).default([]),
  layout: LayoutSchema.default({}),
  /**
   * Resume Truth System: provenance of individual statements, keyed by
   * `section:itemId:field:index` (see provenanceKey). Absent = written by the user.
   */
  provenance: z.record(z.string().max(160), z.enum(['verified', 'user-provided', 'derived', 'needs-verification', 'unsupported'])).default({}),
});

export type Personal = z.infer<typeof PersonalSchema>;
export type Experience = z.infer<typeof ExperienceSchema>;
export type Education = z.infer<typeof EducationSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type Certification = z.infer<typeof CertificationSchema>;
export type TextItem = z.infer<typeof TextItemSchema>;
export type Publication = z.infer<typeof PublicationSchema>;
export type Volunteering = z.infer<typeof VolunteeringSchema>;
export type Hackathon = z.infer<typeof HackathonSchema>;
export type Skills = z.infer<typeof SkillsSchema>;
export type SkillCategory = z.infer<typeof SkillCategorySchema>;
export type CustomSection = z.infer<typeof CustomSectionSchema>;
export type ResumeLayout = z.infer<typeof LayoutSchema>;
export type ResumeDocument = z.infer<typeof ResumeDocumentSchema>;

export function provenanceKey(t: { section: string; itemId?: string; field?: string; index?: number }): string {
  return [t.section, t.itemId ?? '', t.field ?? '', t.index ?? ''].join(':');
}

export function emptyResume(): ResumeDocument {
  return ResumeDocumentSchema.parse({});
}

/** Normalises layout so every section appears exactly once in sectionOrder. */
export function normalizeLayout(layout: ResumeLayout): ResumeLayout {
  const seen = new Set<SectionKey>();
  const order: SectionKey[] = [];
  for (const k of layout.sectionOrder) if (!seen.has(k)) { seen.add(k); order.push(k); }
  for (const k of SECTION_KEYS) if (!seen.has(k)) order.push(k);
  return { ...layout, sectionOrder: order, hiddenSections: [...new Set(layout.hiddenSections)] };
}

let counter = 0;
/** Small collision-resistant id usable in both browser and Node. */
export function newId(prefix = 'i'): string {
  counter = (counter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

/** Is the section empty (nothing meaningful to render)? */
export function isSectionEmpty(doc: ResumeDocument, key: SectionKey): boolean {
  switch (key) {
    case 'summary':
      return !doc.summary.trim();
    case 'skills':
      return allSkills(doc).length === 0;
    case 'achievements':
      return doc.achievements.every((a) => !a.text.trim());
    case 'coursework':
      return doc.coursework.every((c) => !c.trim());
    case 'customSections':
      return doc.customSections.every((c) => c.lines.every((l) => !l.trim()));
    default:
      return (doc[key] as unknown[]).length === 0;
  }
}

/** Every listed skill: the labeled categories first, then the technical / tools / soft lists. */
export function allSkills(doc: ResumeDocument): string[] {
  return [...doc.skills.categories.flatMap((c) => c.items), ...doc.skills.technical, ...doc.skills.tools, ...doc.skills.softSkills].filter((s) => s.trim());
}

/** Every Experience-shaped item with the section it belongs to. */
export function entryItems(doc: ResumeDocument): Array<{ section: EntrySection; item: Experience }> {
  return ENTRY_SECTIONS.flatMap((section) => doc[section].map((item) => ({ section, item })));
}

/** Every Project-shaped item (projects, hackathons, open source) with its section. */
export function projectItems(doc: ResumeDocument): Array<{ section: ProjectSection; item: Project }> {
  return PROJECT_SECTIONS.flatMap((section) => (doc[section] as Project[]).map((item) => ({ section, item })));
}

/** Paid or internship work — what counts toward "years of experience". */
export function workEntries(doc: ResumeDocument): Experience[] {
  return [...doc.experience, ...doc.internships];
}

/** Sections that should render, in order. */
export function visibleSections(doc: ResumeDocument): SectionKey[] {
  const layout = normalizeLayout(doc.layout);
  return layout.sectionOrder.filter((k) => !layout.hiddenSections.includes(k) && !isSectionEmpty(doc, k));
}
