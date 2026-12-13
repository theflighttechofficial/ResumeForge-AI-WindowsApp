/** Stage 3-4: line joining, entry segmentation helpers and the pure field parsers. */
import { describe, expect, it } from 'vitest';
import {
  extractDateRange,
  extractScore,
  parseCertLine,
  parseDateRange,
  parseDegreeLine,
  parseSkillLine,
  splitAt,
  splitHeader,
  splitTrailingPlace,
} from '../src/import/fields';
import { joinWrapped, splitTopLevel } from '../src/import/text';

describe('date parser', () => {
  const cases: Array<[string, { start: string; end: string; endNote?: string; current?: boolean }]> = [
    ['May 2026 - Jul 2026', { start: 'May 2026', end: 'Jul 2026' }],
    ['2024 - 2028 (expected)', { start: '2024', end: '2028', endNote: '(expected)' }],
    ['Jan 2024 – Present', { start: 'Jan 2024', end: 'Present', current: true }],
    ['January 2023 — December 2024', { start: 'January 2023', end: 'December 2024' }],
    ['Sept. 2022 to Current', { start: 'Sept. 2022', end: 'Current', current: true }],
    ['05/2023 - 08/2023', { start: '05/2023', end: '08/2023' }],
    ['2023-05 – 2023-08', { start: '2023-05', end: '2023-08' }],
    ['2022', { start: '', end: '2022' }],
    ['2020 – 2024', { start: '2020', end: '2024' }],
    ["Jun '24 – Aug '24", { start: "Jun '24", end: "Aug '24" }],
    ['Summer 2024', { start: '', end: 'Summer 2024' }],
    ['Fall 2023 - Spring 2024', { start: 'Fall 2023', end: 'Spring 2024' }],
    ['Mar 2025 – Ongoing', { start: 'Mar 2025', end: 'Ongoing', current: true }],
    ['(Jan 2025 - Mar 2025)', { start: 'Jan 2025', end: 'Mar 2025' }],
    ['May 2025 Jul 2025', { start: 'May 2025', end: 'Jul 2025' }],
    ['Expected May 2026', { start: '', end: 'May 2026', endNote: 'Expected' }],
    ['Dec, 2024', { start: '', end: 'Dec, 2024' }],
    ['2021 ~ 2025', { start: '2021', end: '2025' }],
    ['April 2024 until Now', { start: 'April 2024', end: 'Now', current: true }],
  ];
  for (const [input, want] of cases) {
    it(`parses "${input}"`, () => {
      const d = parseDateRange(input);
      expect(d).not.toBeNull();
      expect(d).toMatchObject({ start: want.start, end: want.end, endNote: want.endNote ?? '', current: want.current ?? false, raw: input });
    });
  }
  it('rejects text that is not only a date', () => {
    for (const s of ['Open Finance Datathon 2026', 'Personal project, 2026', 'Chennai', 'Submitted in ICDSA 27', '12', 'Smart India Hackathon 2026: team lead']) expect(parseDateRange(s)).toBeNull();
  });
  it('finds a date range at the edge of a text or in parentheses only', () => {
    expect(extractDateRange('Data Science Intern, Acme (May 2025 - Jul 2025)')).toMatchObject({ before: 'Data Science Intern, Acme', after: '' });
    expect(extractDateRange('May 2025 – Jul 2025 Data Science Intern, Acme')?.after).toBe('Data Science Intern, Acme');
    expect(extractDateRange('Smart India Hackathon 2026: team lead')).toBeNull();
  });
});

describe('splitting and joining', () => {
  it('splits on commas but never inside parentheses', () => {
    expect(splitTopLevel('Kafka (Redpanda), FastAPI, RAG (FAISS, BM25), GPT-4o')).toEqual(['Kafka (Redpanda)', 'FastAPI', 'RAG (FAISS, BM25)', 'GPT-4o']);
    expect(splitTopLevel('GitHub Actions (Android APK, iOS), Website')).toEqual(['GitHub Actions (Android APK, iOS)', 'Website']);
    expect(splitTopLevel('a [b, c], {d, e}, f')).toEqual(['a [b, c]', '{d, e}', 'f']);
  });
  it('joins wrapped lines and keeps hyphens', () => {
    expect(joinWrapped('detectors flag holds, go-', 'arounds, diversions.')).toBe('detectors flag holds, go-arounds, diversions.');
    expect(joinWrapped('with GPT-4o-', 'mini verification')).toBe('with GPT-4o-mini verification');
    expect(joinWrapped('state-of-the-', 'art')).toBe('state-of-the-art');
    expect(joinWrapped('ends with a dash -', 'Next')).toBe('ends with a dash - Next');
    expect(joinWrapped('Reciprocal Rank', 'Fusion')).toBe('Reciprocal Rank Fusion');
    expect(joinWrapped('Built a 10,485-', 'Item benchmark')).toBe('Built a 10,485- Item benchmark');
  });
});

describe('header split', () => {
  it('splits on | / — / – and keeps parts as written', () => {
    expect(splitHeader('Harbourline & Sons Construction | Data Analyst Intern, Data Analytics Department')).toEqual(['Harbourline & Sons Construction', 'Data Analyst Intern, Data Analytics Department']);
    expect(splitHeader('Acme Corp — Software Engineer')).toEqual(['Acme Corp', 'Software Engineer']);
    expect(splitHeader('PotholeNet | Road damage analytics (Python, YOLOv8, OpenCV, GeoJSON)')).toEqual(['PotholeNet', 'Road damage analytics (Python, YOLOv8, OpenCV, GeoJSON)']);
    expect(splitHeader('ResumeLens – Python, FastAPI, React')).toEqual(['ResumeLens', 'Python, FastAPI, React']);
  });
  it('splits "title at company" only when the left part is a job title', () => {
    expect(splitAt('Software Engineer at Google')).toEqual(['Software Engineer', 'Google']);
    expect(splitAt('Look at this')).toBeNull();
  });
  it('separates a trailing place from an organisation', () => {
    expect(splitTrailingPlace('Acme Analytics Pvt Ltd, Bengaluru, India')).toEqual({ org: 'Acme Analytics Pvt Ltd', place: 'Bengaluru, India' });
    expect(splitTrailingPlace('Data Analyst Intern, Data Analytics Department')).toBeNull();
  });
});

describe('education', () => {
  it('splits degree, field and score and keeps the score label', () => {
    expect(parseDegreeLine('B.Tech, Computer Science and Engineering (AI and Data Analytics)  |  CGPA: 8.5 / 10')).toEqual({ degree: 'B.Tech', field: 'Computer Science and Engineering (AI and Data Analytics)', scoreLabel: 'CGPA', score: '8.5 / 10', rest: [] });
    expect(parseDegreeLine('Bachelor of Technology in Computer Science, GPA: 3.8/4.0')).toMatchObject({ degree: 'Bachelor of Technology', field: 'Computer Science', scoreLabel: 'GPA', score: '3.8/4.0' });
    expect(parseDegreeLine('M.S. – Data Science')).toMatchObject({ degree: 'M.S.', field: 'Data Science' });
    expect(parseDegreeLine('B.S. Industrial Engineering')).toMatchObject({ degree: 'B.S.', field: 'Industrial Engineering' });
    expect(parseDegreeLine('MBA Finance')).toMatchObject({ degree: 'MBA', field: 'Finance' });
    expect(parseDegreeLine('Bachelor Science')).toMatchObject({ degree: 'Bachelor Science', field: '' });
    expect(parseDegreeLine('Class XII')).toMatchObject({ degree: 'Class XII', field: '' });
    expect(extractScore('Percentage: 92.4%')).toMatchObject({ label: 'Percentage', value: '92.4%' });
    expect(extractScore('8.7/10 CGPA')).toMatchObject({ label: 'CGPA', value: '8.7/10' });
  });
});

describe('skills', () => {
  it('keeps the label and splits items outside parentheses', () => {
    expect(parseSkillLine('Tools: Kafka (Redpanda), FastAPI, RAG (FAISS, BM25), GPT-4o')).toEqual([{ label: 'Tools', items: ['Kafka (Redpanda)', 'FastAPI', 'RAG (FAISS, BM25)', 'GPT-4o'] }]);
    expect(parseSkillLine('Statistics and ML: hypothesis and permutation testing, FDR control')).toEqual([{ label: 'Statistics and ML', items: ['hypothesis and permutation testing', 'FDR control'] }]);
    expect(parseSkillLine('Languages: Python, SQL; Tools: Git, Docker')).toEqual([{ label: 'Languages', items: ['Python', 'SQL'] }, { label: 'Tools', items: ['Git', 'Docker'] }]);
    expect(parseSkillLine('Python, SQL, Excel')).toEqual([{ label: '', items: ['Python', 'SQL', 'Excel'] }]);
  });
});

describe('certifications', () => {
  it('gives one item per "|" segment and keeps each year with its segment', () => {
    expect(parseCertLine('Google Data Analytics Professional Certificate (2026)  |  Machine Learning Specialization, Stanford and DeepLearning.AI (2026)')).toEqual([
      { name: 'Google Data Analytics Professional Certificate', issuer: '', date: '2026' },
      { name: 'Machine Learning Specialization', issuer: 'Stanford and DeepLearning.AI', date: '2026' },
    ]);
    expect(parseCertLine('HackerRank: SQL (Intermediate), Python (Basic), Gold badges in both  |  IBM: Python 101 for Data Science (2025)')).toEqual([
      { name: 'SQL (Intermediate), Python (Basic), Gold badges in both', issuer: 'HackerRank', date: '' },
      { name: 'Python 101 for Data Science', issuer: 'IBM', date: '2025' },
    ]);
    expect(parseCertLine('Google Prompting Essentials (2026)  |  Microsoft Learn: ML Models (2026)  |  IBM Z Day 2025  |  Cisco: intro to Packet Tracer')).toEqual([
      { name: 'Google Prompting Essentials', issuer: '', date: '2026' },
      { name: 'ML Models', issuer: 'Microsoft Learn', date: '2026' },
      { name: 'IBM Z Day 2025', issuer: '', date: '' },
      { name: 'intro to Packet Tracer', issuer: 'Cisco', date: '' },
    ]);
    expect(parseCertLine('AWS Certified Cloud Practitioner – Amazon Web Services, 2024')).toEqual([{ name: 'AWS Certified Cloud Practitioner', issuer: 'Amazon Web Services', date: '2024' }]);
  });
});
