import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DEMO_RESUME, ResumeDocumentSchema } from '@resumeforge/shared';
import { diffWords } from '@/components/analysis/DiffViewer';
import { quickBulletCheck } from '@/components/resume/BulletListEditor';
import { ResumePreview } from '@/components/resume/ResumePreview';
import { ScoreRing } from '@/components/analysis/ScoreRing';

describe('diffWords', () => {
  it('marks added and removed words', () => {
    const ops = diffWords('Worked on models.', 'Built ML models.');
    expect(ops.filter((o) => o.t === 'del').map((o) => o.w.trim()).filter(Boolean)).toEqual(['Worked', 'on']);
    expect(ops.filter((o) => o.t === 'add').map((o) => o.w.trim()).filter(Boolean)).toEqual(['Built', 'ML']);
  });
});

describe('quickBulletCheck', () => {
  it('flags weak openings and missing metrics locally', () => {
    expect(quickBulletCheck('Worked on websites').tone).toBe('bad');
    expect(quickBulletCheck('Reduced API latency by 40% for 20,000 daily users with Redis caching').tone).toBe('good');
    expect(quickBulletCheck('').tone).toBe('none');
  });
});

describe('ResumePreview', () => {
  it('renders name, contact and section headings in order', () => {
    render(<ResumePreview doc={DEMO_RESUME} />);
    expect(screen.getByText('Alex Kumar')).toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe('PROFESSIONAL SUMMARY');
    expect(headings).toContain('EXPERIENCE');
  });
  it('omits hidden sections', () => {
    const doc = ResumeDocumentSchema.parse({ ...DEMO_RESUME, layout: { ...DEMO_RESUME.layout, hiddenSections: ['projects'] } });
    render(<ResumePreview doc={doc} />);
    expect(screen.queryByText('PROJECTS')).not.toBeInTheDocument();
  });
});

describe('ScoreRing', () => {
  it('announces the score with a text label (not color alone)', () => {
    render(<ScoreRing value={87} />);
    expect(screen.getByRole('img', { name: /ATS Readiness: 87 out of 100/ })).toBeInTheDocument();
    expect(screen.getByText('Strong')).toBeInTheDocument();
  });
});

import { buildPrompt, redactPII } from '@/lib/prompts';
import { statusLabel } from '@/components/ai/AIStatus';

describe('Learn More prompts', () => {
  it('removes personal identifiers by default', () => {
    const text = 'Alex Kumar (alex.kumar@example.com, +91 98765 43210) from Chennai, India — https://github.com/alexkumar-demo. Alex built a model.';
    const out = redactPII(text, DEMO_RESUME);
    expect(out).not.toMatch(/Alex|Kumar|alex\.kumar@|98765|Chennai|github\.com/);
    expect(out).toContain('[NAME]');
    expect(out).toContain('[EMAIL]');
    expect(out).toContain('[PHONE]');
    expect(out).toContain('[LOCATION]');
    expect(out).toContain('[LINK]');
  });
  it('redacts generic emails, phones and links even without a resume', () => {
    expect(redactPII('mail me at a.b@c.io or call 555-123-4567, see www.me.dev')).toBe('mail me at [EMAIL] or call [PHONE], see [LINK]');
    expect(redactPII('Improved accuracy from 82 to 91 in 2024')).toBe('Improved accuracy from 82 to 91 in 2024');
  });
  it('never claims insider knowledge of a company ATS and asks for honesty', () => {
    const p = buildPrompt('missing-skill', { skill: 'Docker', role: 'ML Engineer', company: 'Google', jobsAsking: 5, totalJobs: 8 });
    expect(p).toContain('Docker');
    expect(p).toContain('5 of the 8 job descriptions');
    expect(p).toMatch(/based on the job description I have/);
    expect(p).toMatch(/do not invent/);
  });
});

describe('AI status labels', () => {
  it('maps local AI states to the user-facing text', () => {
    expect(statusLabel(null).label).toMatch(/Checking/);
    expect(statusLabel({ state: 'ready' } as never).label).toBe('Local AI Ready');
    expect(statusLabel({ state: 'not_running' } as never).detail).toBe('Local AI unavailable. Please start Ollama or check your local model installation.');
  });
});
