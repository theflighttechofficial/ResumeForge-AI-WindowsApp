import type { SectionKey, TemplateId } from './schema/resume';

/**
 * ATS-safe template definitions shared by the live HTML preview and the PDF/DOCX
 * exporters, so what you see is what gets exported.
 * All templates are single-column, text-only, standard fonts — no tables, text boxes,
 * icons, images or columns.
 */
export interface TemplateSpec {
  id: TemplateId;
  name: string;
  description: string;
  font: 'Helvetica' | 'Times' ;
  /** CSS font stack for the HTML preview */
  cssFont: string;
  /** DOCX font name */
  docxFont: string;
  baseSize: number; // pt
  nameSize: number; // pt
  headingSize: number; // pt
  headingCase: 'upper' | 'title';
  headingRule: boolean;
  accent: string; // hex, used for headings only (prints fine in grayscale)
  nameAlign: 'left' | 'center';
  lineGap: number; // pt between lines
  sectionGap: number; // pt before a section
  defaultOrder: SectionKey[];
}

export const TEMPLATES: Record<TemplateId, TemplateSpec> = {
  classic: {
    id: 'classic', name: 'Classic', description: 'Centered name, serif type, ruled headings. Timeless and conservative.',
    font: 'Times', cssFont: '"Times New Roman", Times, Georgia, serif', docxFont: 'Times New Roman',
    baseSize: 10.5, nameSize: 20, headingSize: 11, headingCase: 'upper', headingRule: true, accent: '#111111', nameAlign: 'center', lineGap: 1.6, sectionGap: 10,
    defaultOrder: ['summary', 'experience', 'internships', 'education', 'skills', 'projects', 'research', 'hackathons', 'openSource', 'leadership', 'certifications', 'achievements', 'publications', 'volunteering', 'coursework'],
  },
  modern: {
    id: 'modern', name: 'Modern', description: 'Clean sans-serif with a subtle accent colour on headings.',
    font: 'Helvetica', cssFont: 'Helvetica, Arial, "Liberation Sans", sans-serif', docxFont: 'Arial',
    baseSize: 10, nameSize: 22, headingSize: 11, headingCase: 'upper', headingRule: true, accent: '#1f4fd1', nameAlign: 'left', lineGap: 1.8, sectionGap: 11,
    defaultOrder: ['summary', 'experience', 'internships', 'projects', 'skills', 'education', 'research', 'hackathons', 'openSource', 'leadership', 'certifications', 'achievements', 'publications', 'volunteering', 'coursework'],
  },
  minimal: {
    id: 'minimal', name: 'Minimal', description: 'Generous whitespace, no rules, quiet hierarchy.',
    font: 'Helvetica', cssFont: 'Helvetica, Arial, "Liberation Sans", sans-serif', docxFont: 'Calibri',
    baseSize: 10, nameSize: 20, headingSize: 10.5, headingCase: 'title', headingRule: false, accent: '#333333', nameAlign: 'left', lineGap: 2, sectionGap: 13,
    defaultOrder: ['summary', 'experience', 'internships', 'education', 'projects', 'skills', 'research', 'hackathons', 'openSource', 'leadership', 'certifications', 'achievements', 'publications', 'volunteering', 'coursework'],
  },
  technical: {
    id: 'technical', name: 'Technical', description: 'Skills and projects first — built for engineering and data roles.',
    font: 'Helvetica', cssFont: 'Helvetica, Arial, "Liberation Sans", sans-serif', docxFont: 'Arial',
    baseSize: 10, nameSize: 20, headingSize: 10.5, headingCase: 'upper', headingRule: true, accent: '#0f766e', nameAlign: 'left', lineGap: 1.5, sectionGap: 9,
    defaultOrder: ['summary', 'skills', 'experience', 'internships', 'projects', 'openSource', 'hackathons', 'education', 'research', 'leadership', 'certifications', 'achievements', 'publications', 'volunteering', 'coursework'],
  },
  academic: {
    id: 'academic', name: 'Academic', description: 'Education and publications lead. Suited to research and graduate applications.',
    font: 'Times', cssFont: '"Times New Roman", Times, Georgia, serif', docxFont: 'Times New Roman',
    baseSize: 10.5, nameSize: 18, headingSize: 11, headingCase: 'upper', headingRule: true, accent: '#7c2d12', nameAlign: 'center', lineGap: 1.6, sectionGap: 10,
    defaultOrder: ['summary', 'education', 'research', 'publications', 'experience', 'internships', 'projects', 'skills', 'coursework', 'certifications', 'achievements', 'hackathons', 'openSource', 'leadership', 'volunteering'],
  },
};

export const TEMPLATE_LIST = Object.values(TEMPLATES);

/** Applies the user's font preference (layout.font) to a template, keeping it ATS-safe. */
export function withFont(spec: TemplateSpec, font: 'template' | 'sans' | 'serif'): TemplateSpec {
  if (font === 'sans') return { ...spec, font: 'Helvetica', cssFont: 'Helvetica, Arial, "Liberation Sans", sans-serif', docxFont: 'Arial' };
  if (font === 'serif') return { ...spec, font: 'Times', cssFont: '"Times New Roman", Times, Georgia, serif', docxFont: 'Times New Roman' };
  return spec;
}

export function formatDateRange(start: string, end: string, current?: boolean): string {
  const s = start.trim();
  const e = current ? 'Present' : end.trim();
  if (s && e) return `${s} – ${e}`;
  return s || e;
}

export function contactLine(p: { email: string; phone: string; location: string; linkedin: string; github: string; portfolio: string }): string[] {
  const clean = (u: string) => u.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
  return [p.email, p.phone, p.location, p.linkedin && clean(p.linkedin), p.github && clean(p.github), p.portfolio && clean(p.portfolio)].filter(Boolean) as string[];
}
