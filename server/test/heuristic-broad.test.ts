import { describe, expect, it } from 'vitest';
import { parseResumeText } from '../src/parsing/heuristicParser';

const HEADER = 'Asha Verma\nasha.verma@example.com | +91 98765 43210 | Pune, India\n';

describe('broader section recognition', () => {
  it('maps non-dictionary headings by keyword ("Career History", "Toolkit", "Honours & Recognition")', () => {
    const r = parseResumeText(`${HEADER}
Career History
Backend Engineer   Jan 2022 – Present
Nimbus Labs | Pune, India
• Built payment APIs in Go and PostgreSQL serving 2M requests a day.
Toolkit
Go, PostgreSQL, Docker, Kubernetes
Academic Qualifications
B.E. in Computer Engineering
Pune University   2017 – 2021
Honours & Recognition
• Winner, Smart India Hackathon 2020
`);
    expect(r.document.experience).toHaveLength(1);
    expect(r.document.experience[0].company).toBe('Nimbus Labs');
    expect(r.document.skills.technical.concat(r.document.skills.tools)).toEqual(expect.arrayContaining(['Go', 'PostgreSQL', 'Docker', 'Kubernetes']));
    expect(r.document.education[0].institution).toBe('Pune University');
    expect(r.document.achievements[0].text).toMatch(/Smart India Hackathon/);
  });

  it('reads a heading and its content on one line ("SKILLS: …", "Certifications: …")', () => {
    const r = parseResumeText(`${HEADER}SKILLS: Python, SQL, Tableau
EXPERIENCE
Data Analyst   Jun 2021 – May 2023
Brightside Retail | Mumbai, India
• Automated weekly sales reports with Python and SQL.
Certifications: Google Data Analytics Certificate – Coursera (2022)
`);
    expect(r.document.skills.technical.concat(r.document.skills.tools)).toEqual(expect.arrayContaining(['Python', 'SQL', 'Tableau']));
    expect(r.document.certifications[0].name).toMatch(/Google Data Analytics/);
    expect(r.document.experience[0].bullets).toHaveLength(1);
  });

  it('keeps "Technologies:" inside a project and "Tools" inside Skills as labels', () => {
    const r = parseResumeText(`${HEADER}SKILLS
Tools
Git, Docker
PROJECTS
ShopSense
Technologies: React, Node.js
• Built a price tracker used by 300 students.
`);
    expect(r.document.projects).toHaveLength(1);
    expect(r.document.projects[0].technologies).toEqual(['React', 'Node.js']);
    expect(r.document.skills.tools).toEqual(expect.arrayContaining(['Git', 'Docker']));
  });

  it('classifies unknown headings by their content', () => {
    const r = parseResumeText(`${HEADER}EXPERIENCE
Analyst   Jan 2020 – Dec 2021
Orbit Finance | Delhi, India
• Reconciled 1,200 accounts a month in Excel.
WHERE I STUDIED
MBA in Finance
Delhi School of Management   2018 – 2020
`);
    expect(r.document.education[0].degree).toBe('MBA');
    expect(r.warnings.some((w) => /WHERE I STUDIED.*education/.test(w))).toBe(true);
  });

  it('lists skills named in experience when there is no Skills section, and says so', () => {
    const r = parseResumeText(`${HEADER}EXPERIENCE
Software Engineer   Jan 2021 – Present
Kite Systems | Pune, India
• Built React dashboards backed by Node.js and PostgreSQL.
`);
    const all = [...r.document.skills.technical, ...r.document.skills.tools];
    expect(all).toEqual(expect.arrayContaining(['React', 'Node.js', 'PostgreSQL']));
    expect(r.warnings.some((w) => /No Skills section was found/.test(w))).toBe(true);
  });
});
