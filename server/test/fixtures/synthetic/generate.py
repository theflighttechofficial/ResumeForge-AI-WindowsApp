"""
Synthetic import fixtures: five small resumes, each built around one layout that
real resumes use and that a naive parser gets wrong. Every person, company and
number is fictional. The expected results (*.expected.json) are written by hand,
not generated, and describe what the importer must produce without AI.

    python server/test/fixtures/synthetic/generate.py

Requires: reportlab, python-docx.

  two-column-dates.pdf      dates in a narrow left column, content in a wide right column
  company-dash-title.pdf    entry headers written "Company — Title" with right-aligned dates
  indented-no-bullets.pdf   points written as indented lines without bullet glyphs
  tabs.docx                 Word file with tab stops between title and dates
  internships-section.pdf   a section named "Internships" next to "Experience"
"""
from pathlib import Path

from docx import Document
from docx.enum.text import WD_TAB_ALIGNMENT
from docx.shared import Pt, Inches
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent
W, H = A4
L, R = 50, W - 50


class Page:
    """Tiny top-down writer over a reportlab canvas."""

    def __init__(self, name: str):
        self.c = canvas.Canvas(str(OUT / name), pagesize=A4)
        self.c.setTitle("Resume")
        self.y = H - 56

    def text(self, s: str, x: float = L, size: float = 10, bold: bool = False, italic: bool = False, right: str | None = None, step: float | None = None):
        font = "Helvetica-BoldOblique" if bold and italic else "Helvetica-Bold" if bold else "Helvetica-Oblique" if italic else "Helvetica"
        self.c.setFont(font, size)
        if s:
            self.c.drawString(x, self.y, s)
        if right:
            self.c.setFont("Helvetica", size)
            self.c.drawRightString(R, self.y, right)
        self.y -= step if step is not None else size * 1.35

    def at(self, x: float, s: str, size: float = 10, bold: bool = False):
        """Draws on the current baseline without moving down."""
        self.c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
        self.c.drawString(x, self.y, s)

    def bullet(self, s: str, x: float = L + 4, size: float = 10):
        self.c.setFont("Helvetica", size)
        self.c.drawString(x, self.y, "•")
        self.c.drawString(x + 10, self.y, s)
        self.y -= size * 1.35

    def heading(self, s: str):
        self.y -= 6
        self.text(s, size=11.5, bold=True, step=4)
        self.c.setLineWidth(0.6)
        self.c.line(L, self.y, R, self.y)
        self.y -= 13

    def header(self, name: str, contact: str):
        self.text(name, size=18, bold=True, step=20)
        self.text(contact, size=9.5)

    def save(self):
        self.c.showPage()
        self.c.save()


def two_column_dates():
    p = Page("two-column-dates.pdf")
    p.header("Arjun Mehta", "arjun.mehta@example.org | +91 90031 44120 | Pune, India")
    col = L + 110
    p.heading("EDUCATION")
    p.at(L, "2021 – 2025")
    p.text("College of Engineering Pune", x=col, bold=True)
    p.text("B.E. in Mechanical Engineering | GPA: 8.1 / 10", x=col, italic=True)
    p.heading("EXPERIENCE")
    p.at(L, "Jun 2024 – Aug 2024")
    p.text("Data Engineering Intern | Orbit Logistics", x=col, bold=True)
    p.bullet("Built Airflow jobs that load 2 million shipment events a day into BigQuery.", x=col + 4)
    p.bullet("Cut the nightly reporting run from 3 hours to 25 minutes.", x=col + 4)
    p.y -= 4
    p.at(L, "Dec 2023 – Jan 2024")
    p.text("Research Assistant | Fluid Dynamics Lab", x=col, bold=True)
    p.bullet("Labelled 1,800 wind-tunnel images for a turbulence classifier.", x=col + 4)
    p.heading("SKILLS")
    p.text("Languages: Python, SQL, Go")
    p.text("Data: Airflow, BigQuery, dbt, Spark")
    p.save()


def company_dash_title():
    p = Page("company-dash-title.pdf")
    p.header("Meera Krishnan", "meera.k@example.net | +1 415 555 0142 | San Jose, CA")
    p.heading("SUMMARY")
    p.text("Operations analyst who turns warehouse data into weekly decisions.")
    p.heading("EXPERIENCE")
    p.text("Northwind Traders — Operations Analyst", bold=True, right="Jan 2023 – Present")
    p.bullet("Rebuilt the replenishment model in SQL, lowering stock-outs by 18%.")
    p.bullet("Owns the weekly operations review deck for 4 regional managers.")
    p.y -= 4
    p.text("Globex Corporation — Business Analyst Intern", bold=True, right="May 2022 – Aug 2022")
    p.bullet("Mapped the returns process and removed 2 manual approval steps.")
    p.heading("EDUCATION")
    p.text("San Jose State University — B.S. Industrial Engineering", bold=True, right="2018 – 2022")
    p.heading("SKILLS")
    p.text("Tools: SQL, Tableau, Excel, Python")
    p.save()


def indented_no_bullets():
    p = Page("indented-no-bullets.pdf")
    p.header("Kavya Iyer", "kavya.iyer@example.com | +91 98450 77001 | Bengaluru, India")
    p.heading("EXPERIENCE")
    p.text("Frontend Developer | Pixel Forge Studio", bold=True, right="Mar 2023 – Present")
    p.text("Shipped a design system of 40 React components used by 6 product teams.", x=L + 14)
    p.text("Moved the main dashboard to server-side rendering and halved the time to", x=L + 14)
    p.text("first paint on low-end phones.", x=L + 14)
    p.y -= 4
    p.text("Web Developer Intern | Kite Labs", bold=True, right="Jun 2022 – Dec 2022")
    p.text("Built the signup flow with form validation and analytics events.", x=L + 14)
    p.heading("PROJECTS")
    p.text("Tidepool | Offline-first notes app", bold=True, right="2024")
    p.text("Syncs notes through CRDTs so edits made offline merge without conflicts.", x=L + 14)
    p.heading("EDUCATION")
    p.text("PES University | B.Tech in Computer Science", bold=True, right="2018 – 2022")
    p.save()


def internships_section():
    p = Page("internships-section.pdf")
    p.header("Rohan Das", "rohan.das@example.in | +91 97000 31415 | Kolkata, India")
    p.heading("SUMMARY")
    p.text("Electronics student who likes embedded systems and test automation.")
    p.heading("INTERNSHIPS")
    p.text("Embedded Systems Intern | Voltra Motors", bold=True, right="May 2025 – Jul 2025")
    p.bullet("Wrote CAN bus diagnostics for the battery management unit in C.")
    p.bullet("Automated 120 bench tests with Python and a USB relay board.")
    p.y -= 4
    p.text("Test Automation Intern | Signal Grid", bold=True, right="Dec 2024 – Jan 2025")
    p.bullet("Added hardware-in-the-loop checks to the nightly firmware build.")
    p.heading("PROJECTS")
    p.text("SoilSense | LoRa soil-moisture network", bold=True, right="2024")
    p.bullet("Ran 12 solar-powered sensor nodes for 3 months on one charge each.")
    p.heading("EDUCATION")
    p.text("Jadavpur University | B.E. in Electronics and Telecommunication", bold=True, right="2022 – 2026")
    p.heading("CERTIFICATIONS")
    p.text("Embedded C Programming — NPTEL (2024)")
    p.save()


def tabs_docx():
    d = Document()
    for s in d.sections:
        s.left_margin = s.right_margin = Inches(0.75)
    normal = d.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10.5)
    tab_at = Inches(7.0)

    def para(text: str = "", bold: bool = False, size: float | None = None, right: str | None = None, style: str | None = None):
        p = d.add_paragraph(style=style)
        p.paragraph_format.space_after = Pt(2)
        if right is not None:
            p.paragraph_format.tab_stops.add_tab_stop(tab_at, WD_TAB_ALIGNMENT.RIGHT)
        r = p.add_run(text)
        r.bold = bold
        if size:
            r.font.size = Pt(size)
        if right is not None:
            p.add_run("\t" + right)
        return p

    para("Nisha Verma", bold=True, size=18)
    para("nisha.verma@example.com | +91 99887 66554 | Hyderabad, India")
    para("EXPERIENCE", bold=True, size=12)
    para("Product Analyst", bold=True, right="Aug 2023 – Present")
    para("Lumen Health", right="Hyderabad, India")
    para("Built the activation funnel dashboard used in every weekly product review.", style="List Bullet")
    para("Designed 9 A/B tests on onboarding; 3 shipped and raised activation by 7%.", style="List Bullet")
    para("Analytics Intern", bold=True, right="Jan 2023 – Jun 2023")
    para("Quanta Retail", right="Remote")
    para("Cleaned 3 years of loyalty-card data in pandas for a churn study.", style="List Bullet")
    para("EDUCATION", bold=True, size=12)
    para("University of Hyderabad", bold=True, right="2019 – 2023")
    para("B.Sc. in Statistics")
    para("SKILLS", bold=True, size=12)
    para("Analysis: SQL, Python, pandas, Excel")
    para("Product: Amplitude, Mixpanel, Figma")
    d.save(str(OUT / "tabs.docx"))


if __name__ == "__main__":
    two_column_dates()
    company_dash_title()
    indented_no_bullets()
    internships_section()
    tabs_docx()
    print("wrote", ", ".join(sorted(p.name for p in OUT.iterdir() if p.suffix in (".pdf", ".docx"))))
