"""
Generates the resume parsing test corpus: the same fictional person rendered in
layouts that real students use (LaTeX "Jake's Resume", two-column LaTeX, Word with
tab stops and Symbol-font bullets, Word with tables, a Canva-style sidebar with
letter-spaced headings, Google-Docs style, and a two-page resume with headers and
footers). The generated files are committed; regenerate with:

    python3 server/test/fixtures/resumes/generate.py

Requires: pdflatex (TeX Live), LibreOffice (soffice), python-docx, reportlab.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, Inches, RGBColor
from reportlab.lib.colors import HexColor, white, black
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent

P = {
    "name": "Priya Raman",
    "email": "priya.raman@example.com",
    "phone": "+91 98400 12345",
    "location": "Chennai, India",
    "linkedin": "linkedin.com/in/priya-raman-demo",
    "github": "github.com/priya-raman-demo",
    "summary": "Final-year computer science student who builds data and web products with Python, SQL and React.",
}
EDU = {"inst": "SRM Institute of Science and Technology", "deg": "B.Tech in Computer Science and Engineering", "dates": "2022 – 2026", "gpa": "CGPA: 8.7/10", "loc": "Chennai, India"}
EXP = [
    {"company": "Acme Analytics Pvt Ltd", "role": "Data Science Intern", "loc": "Bengaluru, India", "dates": "May 2025 – Jul 2025", "bullets": [
        "Built a customer churn prediction model with scikit-learn and XGBoost on 40,000 customer records.",
        "Automated weekly KPI reports with Python and SQL, saving the team 6 hours per week.",
        "Presented model insights to the product team using Power BI dashboards.",
    ]},
    {"company": "Zeta Systems", "role": "Software Engineering Intern", "loc": "Chennai, India", "dates": "Dec 2024 – Feb 2025", "bullets": [
        "Developed REST APIs in Node.js and PostgreSQL for the internal inventory service.",
        "Wrote unit tests with Jest, raising coverage from 52% to 81%.",
    ]},
]
PROJ = [
    {"name": "ResumeLens", "tech": "Python, FastAPI, React", "date": "Jan 2025", "bullets": [
        "Built a resume parser that extracts sections from PDF files using pdfplumber.",
        "Deployed the API on Render with Docker.",
    ]},
    {"name": "CropCast", "tech": "Python, Prophet, Streamlit", "date": "2024", "bullets": [
        "Forecast mandi crop prices from public government data.",
    ]},
]
SKILLS = [("Languages", "Python, SQL, JavaScript, Java"), ("Frameworks", "React, FastAPI, Node.js, scikit-learn"), ("Tools", "Git, Docker, Power BI, PostgreSQL")]
SKILL_JAKE = r"\textbf{{{k}}}{{: {v}}} \\"
SKILL_PLAIN = r"\textbf{{{k}:}} {v}\\"
CERT = "AWS Certified Cloud Practitioner – Amazon Web Services (2024)"
ACH = "Finalist, Smart India Hackathon 2024"


def tex_escape(s: str) -> str:
    return s.replace("&", r"\&").replace("%", r"\%").replace("#", r"\#").replace("–", "--")


def tex_items(cmd: str, items) -> str:
    """One LaTeX command per item, e.g. tex_items("\\item", bullets)."""
    return "".join(cmd + "{" + tex_escape(b) + "}\n" if cmd.endswith("Item") else cmd + " " + tex_escape(b) + "\n" for b in items)


def tex_skill_rows(fmt: str) -> str:
    return "".join(fmt.format(k=k, v=tex_escape(v)) + "\n" for k, v in SKILLS)


def pdflatex(name: str, src: str):
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / f"{name}.tex").write_text(src)
        for _ in range(2):
            subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{name}.tex"], cwd=d, check=True, stdout=subprocess.DEVNULL)
        shutil.copy(Path(d) / f"{name}.pdf", OUT / f"{name}.pdf")


def soffice_pdf(docx_path: Path, name: str):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", d, str(docx_path)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        shutil.copy(Path(d) / (docx_path.stem + ".pdf"), OUT / f"{name}.pdf")


# ---------------------------------------------------------------------------
# A. Jake's Resume (the most common LaTeX template among CS students)
# ---------------------------------------------------------------------------
def jake():
    e = tex_escape
    exp = "\n".join(
        rf"""\resumeSubheading{{{e(x['company'])}}}{{{e(x['loc'])}}}{{{e(x['role'])}}}{{{e(x['dates'])}}}
\resumeItemListStart
{tex_items(chr(92) + 'resumeItem', x['bullets'])}\resumeItemListEnd"""
        for x in EXP
    )
    proj = "\n".join(
        rf"""\resumeProjectHeading{{\textbf{{{e(p['name'])}}} $|$ \emph{{{e(p['tech'])}}}}}{{{e(p['date'])}}}
\resumeItemListStart
{tex_items(chr(92) + 'resumeItem', p['bullets'])}\resumeItemListEnd"""
        for p in PROJ
    )
    src = rf"""\documentclass[letterpaper,11pt]{{article}}
\usepackage{{latexsym}}
\usepackage[empty]{{fullpage}}
\usepackage{{titlesec}}
\usepackage{{marvosym}}
\usepackage[usenames,dvipsnames]{{color}}
\usepackage{{enumitem}}
\usepackage[hidelinks]{{hyperref}}
\usepackage{{fancyhdr}}
\usepackage{{tabularx}}
\input{{glyphtounicode}}
\pdfgentounicode=1
\pagestyle{{fancy}}\fancyhf{{}}\renewcommand{{\headrulewidth}}{{0pt}}
\addtolength{{\oddsidemargin}}{{-0.5in}}\addtolength{{\evensidemargin}}{{-0.5in}}
\addtolength{{\textwidth}}{{1in}}\addtolength{{\topmargin}}{{-.5in}}\addtolength{{\textheight}}{{1.0in}}
\urlstyle{{same}}\raggedbottom\raggedright\setlength{{\tabcolsep}}{{0in}}
\titleformat{{\section}}{{\vspace{{-4pt}}\scshape\raggedright\large}}{{}}{{0em}}{{}}[\color{{black}}\titlerule \vspace{{-5pt}}]
\newcommand{{\resumeItem}}[1]{{\item\small{{{{#1 \vspace{{-2pt}}}}}}}}
\newcommand{{\resumeSubheading}}[4]{{\vspace{{-2pt}}\item
  \begin{{tabular*}}{{0.97\textwidth}}[t]{{l@{{\extracolsep{{\fill}}}}r}}
    \textbf{{#1}} & #2 \\ \textit{{\small#3}} & \textit{{\small #4}} \\
  \end{{tabular*}}\vspace{{-7pt}}}}
\newcommand{{\resumeProjectHeading}}[2]{{\item
  \begin{{tabular*}}{{0.97\textwidth}}{{l@{{\extracolsep{{\fill}}}}r}}
    \small#1 & #2 \\
  \end{{tabular*}}\vspace{{-7pt}}}}
\renewcommand\labelitemii{{$\vcenter{{\hbox{{\tiny$\bullet$}}}}$}}
\newcommand{{\resumeSubHeadingListStart}}{{\begin{{itemize}}[leftmargin=0.15in, label={{}}]}}
\newcommand{{\resumeSubHeadingListEnd}}{{\end{{itemize}}}}
\newcommand{{\resumeItemListStart}}{{\begin{{itemize}}}}
\newcommand{{\resumeItemListEnd}}{{\end{{itemize}}\vspace{{-5pt}}}}
\begin{{document}}
\begin{{center}}
  \textbf{{\Huge \scshape {P['name']}}} \\ \vspace{{1pt}}
  \small {P['phone']} $|$ \href{{mailto:{P['email']}}}{{\underline{{{P['email']}}}}} $|$
  \href{{https://{P['linkedin']}}}{{\underline{{{P['linkedin']}}}}} $|$
  \href{{https://{P['github']}}}{{\underline{{{P['github']}}}}}
\end{{center}}
\section{{Education}}
\resumeSubHeadingListStart
\resumeSubheading{{{e(EDU['inst'])}}}{{{e(EDU['loc'])}}}{{{e(EDU['deg'])}; {e(EDU['gpa'])}}}{{{e(EDU['dates'])}}}
\resumeSubHeadingListEnd
\section{{Experience}}
\resumeSubHeadingListStart
{exp}
\resumeSubHeadingListEnd
\section{{Projects}}
\resumeSubHeadingListStart
{proj}
\resumeSubHeadingListEnd
\section{{Technical Skills}}
\begin{{itemize}}[leftmargin=0.15in, label={{}}]
\small{{\item{{
{tex_skill_rows(SKILL_JAKE)}
}}}}
\end{{itemize}}
\section{{Certifications}}
\begin{{itemize}}[leftmargin=0.15in, label={{}}]\small\item {e(CERT)}\end{{itemize}}
\end{{document}}
"""
    pdflatex("latex-jake", src)


# ---------------------------------------------------------------------------
# B. Two-column LaTeX (sidebar with contact/skills/education; main with experience)
# ---------------------------------------------------------------------------
def twocol():
    e = tex_escape
    exp = "\n".join(
        rf"""\textbf{{{e(x['role'])}}} \hfill {{\small {e(x['dates'])}}}\\
{e(x['company'])}, {e(x['loc'])}
\begin{{itemize}}[leftmargin=*,itemsep=0pt,topsep=2pt]
{tex_items(chr(92) + 'item', x['bullets'])}\end{{itemize}}"""
        for x in EXP
    )
    proj = "\n".join(
        rf"""\textbf{{{e(p['name'])}}} \hfill {{\small {e(p['date'])}}}\\
\textit{{{e(p['tech'])}}}
\begin{{itemize}}[leftmargin=*,itemsep=0pt,topsep=2pt]
{tex_items(chr(92) + 'item', p['bullets'])}\end{{itemize}}"""
        for p in PROJ
    )
    skills = "\n".join(rf"\textbf{{{k}}}\\ {e(v)}\\[4pt]" for k, v in SKILLS)
    src = rf"""\documentclass[10pt,a4paper]{{article}}
\usepackage[margin=1.5cm]{{geometry}}
\usepackage{{paracol}}
\usepackage{{enumitem}}
\usepackage{{xcolor}}
\input{{glyphtounicode}}
\pdfgentounicode=1
\pagestyle{{empty}}
\setlength{{\parindent}}{{0pt}}
\newcommand{{\sect}}[1]{{\par\vspace{{8pt}}{{\large\bfseries\color{{blue!60!black}}#1}}\\[-6pt]\rule{{\linewidth}}{{0.4pt}}\\[2pt]}}
\begin{{document}}
{{\LARGE\bfseries {P['name']}}}\\[2pt]
{{\large Computer Science Student}}
\columnratio{{0.32}}
\setlength{{\columnsep}}{{1.2cm}}
\begin{{paracol}}{{2}}
\sect{{Contact}}
{P['email']}\\ {P['phone']}\\ {P['location']}\\ {P['linkedin']}\\ {P['github']}
\sect{{Skills}}
{skills}
\sect{{Education}}
\textbf{{{e(EDU['deg'])}}}\\ {e(EDU['inst'])}\\ {e(EDU['dates'])}\\ {e(EDU['gpa'])}
\sect{{Certifications}}
{e(CERT)}
\switchcolumn
\sect{{Summary}}
{e(P['summary'])}
\sect{{Experience}}
{exp}
\sect{{Projects}}
{proj}
\sect{{Achievements}}
{e(ACH)}
\end{{paracol}}
\end{{document}}
"""
    pdflatex("latex-two-column", src)


# ---------------------------------------------------------------------------
# Word helpers
# ---------------------------------------------------------------------------
def add_bottom_border(paragraph):
    pPr = paragraph._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    for k, v in (("w:val", "single"), ("w:sz", "6"), ("w:space", "1"), ("w:color", "444444")):
        bottom.set(qn(k), v)
    pbdr.append(bottom)
    pPr.append(pbdr)


def heading(doc, text):
    p = doc.add_paragraph()
    r = p.add_run(text.upper())
    r.bold = True
    r.font.size = Pt(11)
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(2)
    add_bottom_border(p)


def tab_line(doc, left, right, bold=False, italic=False, width=Inches(6.5)):
    p = doc.add_paragraph()
    p.paragraph_format.tab_stops.add_tab_stop(width, WD_TAB_ALIGNMENT.RIGHT)
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(left)
    r.bold = bold
    r.italic = italic
    r2 = p.add_run("\t" + right)
    r2.italic = italic
    return p


def bullets(doc, items):
    for b in items:
        p = doc.add_paragraph(b, style="List Bullet")  # Word's default bullet uses the Symbol font (U+F0B7)
        p.paragraph_format.space_after = Pt(0)


# ---------------------------------------------------------------------------
# C. Word: single column, right tab stops for dates, Symbol-font list bullets
# ---------------------------------------------------------------------------
def word_tabs():
    doc = Document()
    for s in doc.sections:
        s.left_margin = s.right_margin = Inches(1)
    t = doc.add_paragraph()
    t.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = t.add_run(P["name"])
    r.bold = True
    r.font.size = Pt(20)
    c = doc.add_paragraph(f"{P['location']} | {P['phone']} | {P['email']} | {P['linkedin']} | {P['github']}")
    c.alignment = WD_ALIGN_PARAGRAPH.CENTER
    heading(doc, "Professional Summary")
    doc.add_paragraph(P["summary"])
    heading(doc, "Work Experience")
    for x in EXP:
        tab_line(doc, x["role"], x["dates"], bold=True)
        tab_line(doc, x["company"], x["loc"], italic=True)
        bullets(doc, x["bullets"])
    heading(doc, "Projects")
    for p in PROJ:
        tab_line(doc, f"{p['name']} | {p['tech']}", p["date"], bold=True)
        bullets(doc, p["bullets"])
    heading(doc, "Education")
    tab_line(doc, EDU["inst"], EDU["dates"], bold=True)
    doc.add_paragraph(f"{EDU['deg']} | {EDU['gpa']}")
    heading(doc, "Skills")
    for k, v in SKILLS:
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(0)
        p.add_run(k + ": ").bold = True
        p.add_run(v)
    heading(doc, "Certifications")
    bullets(doc, [CERT])
    heading(doc, "Achievements")
    bullets(doc, [ACH])
    path = OUT / "word-tabs.docx"
    doc.save(path)
    soffice_pdf(path, "word-tabs")


# ---------------------------------------------------------------------------
# D. Word: header table (name | contact) and a timeline table (dates | details)
# ---------------------------------------------------------------------------
def word_table():
    doc = Document()
    for s in doc.sections:
        s.left_margin = s.right_margin = Inches(0.8)
    top = doc.add_table(rows=1, cols=2)
    top.alignment = WD_TABLE_ALIGNMENT.CENTER
    left, right = top.rows[0].cells
    lp = left.paragraphs[0]
    r = lp.add_run(P["name"])
    r.bold = True
    r.font.size = Pt(22)
    left.add_paragraph("Computer Science Student")
    right.paragraphs[0].add_run(P["email"])
    for v in (P["phone"], P["location"], P["github"]):
        q = right.add_paragraph(v)
        q.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    right.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.RIGHT
    heading(doc, "Experience")
    tbl = doc.add_table(rows=0, cols=2)
    for x in EXP:
        row = tbl.add_row().cells
        row[0].width = Inches(1.5)
        row[0].paragraphs[0].add_run(x["dates"]).italic = True
        hp = row[1].paragraphs[0]
        hp.add_run(x["role"]).bold = True
        hp.add_run(f", {x['company']}")
        for b in x["bullets"]:
            row[1].add_paragraph("• " + b)
    heading(doc, "Education")
    tbl2 = doc.add_table(rows=1, cols=2)
    tbl2.rows[0].cells[0].paragraphs[0].add_run(EDU["dates"]).italic = True
    tbl2.rows[0].cells[1].paragraphs[0].add_run(EDU["deg"]).bold = True
    tbl2.rows[0].cells[1].add_paragraph(EDU["inst"])
    tbl2.rows[0].cells[1].add_paragraph(EDU["gpa"])
    heading(doc, "Projects")
    for p in PROJ:
        q = doc.add_paragraph()
        q.add_run(p["name"]).bold = True
        q.add_run(f" – {p['tech']}")
        for b in p["bullets"]:
            doc.add_paragraph("• " + b)
    heading(doc, "Technical Skills")
    for k, v in SKILLS:
        doc.add_paragraph(f"{k}: {v}")
    path = OUT / "word-table.docx"
    doc.save(path)
    soffice_pdf(path, "word-table")


# ---------------------------------------------------------------------------
# E. Google-Docs style: centered header, "●" bullets, role/company/dates inline
# ---------------------------------------------------------------------------
def gdocs():
    doc = Document()
    t = doc.add_paragraph()
    t.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = t.add_run(P["name"].upper())
    r.bold = True
    r.font.size = Pt(18)
    c = doc.add_paragraph(f"{P['email']} • {P['phone']} • {P['location']}")
    c.alignment = WD_ALIGN_PARAGRAPH.CENTER
    def h(text):
        p = doc.add_paragraph()
        rr = p.add_run(text)
        rr.bold = True
        rr.font.size = Pt(13)
        rr.font.color.rgb = RGBColor(0x1F, 0x4E, 0x79)
    h("Education")
    doc.add_paragraph(f"{EDU['inst']}, {EDU['loc']} — {EDU['deg']} ({EDU['dates']}), {EDU['gpa']}")
    h("Experience")
    for x in EXP:
        p = doc.add_paragraph()
        p.add_run(f"{x['role']}, {x['company']}").bold = True
        p.add_run(f" ({x['dates'].replace('–', '-')})")
        for b in x["bullets"]:
            doc.add_paragraph("● " + b)
    h("Projects")
    for pr in PROJ:
        p = doc.add_paragraph()
        p.add_run(pr["name"]).bold = True
        p.add_run(f" | {pr['tech']}")
        for b in pr["bullets"]:
            doc.add_paragraph("● " + b)
    h("Skills")
    doc.add_paragraph("; ".join(f"{k}: {v}" for k, v in SKILLS))
    path = OUT / "gdocs-style.docx"
    doc.save(path)
    soffice_pdf(path, "gdocs-style")


# ---------------------------------------------------------------------------
# F. Canva-style: dark sidebar, letter-spaced headings, icon glyphs, main column
# ---------------------------------------------------------------------------
def spaced(s: str) -> str:
    return " ".join(s.upper())


def canva():
    path = OUT / "canva-sidebar.pdf"
    c = canvas.Canvas(str(path), pagesize=A4)
    W, H = A4
    side = W * 0.33
    c.setFillColor(HexColor("#1f2a44"))
    c.rect(0, 0, side, H, fill=1, stroke=0)
    # sidebar
    c.setFillColor(white)
    y = H - 60
    c.setFont("Helvetica-Bold", 20)
    for part in P["name"].split():
        c.drawString(24, y, part.upper())
        y -= 24
    def side_head(text):
        nonlocal y
        y -= 18
        c.setFont("Helvetica-Bold", 10)
        c.drawString(24, y, spaced(text))
        y -= 16
    def side_line(text, size=8.5):
        nonlocal y
        c.setFont("Helvetica", size)
        c.drawString(24, y, text)
        y -= 12
    side_head("Contact")
    for v in (P["phone"], P["email"], P["location"], P["github"]):
        side_line(v)
    side_head("Skills")
    for k, v in SKILLS:
        side_line(k, 9)
        line = ""
        for word in v.split(" "):
            if len(line) + len(word) + 1 > 34:
                side_line(line)
                line = word
            else:
                line = (line + " " + word).strip()
        if line:
            side_line(line)
    side_head("Education")
    side_line("B.Tech, Computer Science", 9)
    side_line("SRM Institute of Science")
    side_line("and Technology")
    side_line(EDU["dates"])
    side_line(EDU["gpa"])
    # main column
    c.setFillColor(black)
    x0 = side + 26
    y = H - 60
    def main_head(text):
        nonlocal y
        y -= 10
        c.setFont("Helvetica-Bold", 12)
        c.drawString(x0, y, spaced(text))
        c.line(x0, y - 4, W - 30, y - 4)
        y -= 20
    def para(text, font="Helvetica", size=9.5, indent=0):
        nonlocal y
        c.setFont(font, size)
        words = text.split()
        line = ""
        maxw = W - 30 - x0 - indent
        for w in words:
            t = (line + " " + w).strip()
            if c.stringWidth(t, font, size) > maxw:
                c.drawString(x0 + indent, y, line)
                y -= 12
                line = w
            else:
                line = t
        if line:
            c.drawString(x0 + indent, y, line)
            y -= 12
    main_head("Profile")
    para(P["summary"])
    main_head("Experience")
    for x in EXP:
        c.setFont("Helvetica-Bold", 10.5)
        c.drawString(x0, y, x["role"])
        c.setFont("Helvetica", 9)
        c.drawRightString(W - 30, y, x["dates"])
        y -= 13
        para(f"{x['company']} | {x['loc']}", "Helvetica-Oblique", 9.5)
        for b in x["bullets"]:
            c.setFont("Helvetica", 9.5)
            c.drawString(x0, y, "•")
            para(b, indent=10)
        y -= 6
    main_head("Projects")
    for p in PROJ:
        c.setFont("Helvetica-Bold", 10.5)
        c.drawString(x0, y, p["name"])
        c.setFont("Helvetica", 9)
        c.drawRightString(W - 30, y, p["date"])
        y -= 13
        para(p["tech"], "Helvetica-Oblique", 9.5)
        for b in p["bullets"]:
            c.drawString(x0, y, "•")
            para(b, indent=10)
        y -= 6
    main_head("Certifications")
    para(CERT)
    c.showPage()
    c.save()


# ---------------------------------------------------------------------------
# G. Two pages with a running header/footer and an entry split across the break
# ---------------------------------------------------------------------------
def multipage():
    e = tex_escape
    extra = [
        "Designed feature pipelines in pandas for 12 behavioural signals.",
        "Tuned hyperparameters with cross-validation and documented the experiments.",
        "Reviewed pull requests and wrote internal documentation for the data team.",
        "Partnered with analysts to define churn and retention metrics.",
    ]
    exp = "\n".join(
        rf"""\noindent\textbf{{{e(x['role'])}}} \hfill {e(x['dates'])}\\
\textit{{{e(x['company'])}, {e(x['loc'])}}}
\begin{{itemize}}\setlength\itemsep{{2pt}}
{tex_items(chr(92) + 'item', x['bullets'] + (extra if i == 0 else []))}\end{{itemize}}"""
        for i, x in enumerate(EXP)
    )
    proj = "\n".join(
        rf"""\noindent\textbf{{{e(p['name'])}}} -- {e(p['tech'])} \hfill {e(p['date'])}
\begin{{itemize}}\setlength\itemsep{{2pt}}
{tex_items(chr(92) + 'item', p['bullets'])}\end{{itemize}}"""
        for p in PROJ
    )
    src = rf"""\documentclass[11pt,a4paper]{{article}}
\usepackage[margin=2.2cm,top=2.5cm]{{geometry}}
\usepackage{{fancyhdr,lastpage}}
\usepackage[T1]{{fontenc}}
\pdfgentounicode=1
\pagestyle{{fancy}}\fancyhf{{}}
\fancyhead[R]{{\small {P['name']} -- Resume}}
\fancyfoot[C]{{\small Page \thepage\ of \pageref{{LastPage}}}}
\setlength{{\parindent}}{{0pt}}
\newcommand{{\sect}}[1]{{\par\vspace{{10pt}}{{\large\bfseries #1}}\\[-4pt]\rule{{\linewidth}}{{0.6pt}}\\}}
\begin{{document}}
{{\huge\bfseries {P['name']}}}\\[4pt]
{P['email']} \quad {P['phone']} \quad {P['location']}\\
{P['linkedin']} \quad {P['github']}
\sect{{Summary}}
{e(P['summary'])} I enjoy turning messy operational data into dashboards and models that teams actually use, and I like
writing clear documentation for everything I ship. {e(P['summary'])}
\vspace{{120pt}}
\sect{{Experience}}
{exp}
\sect{{Projects}}
{proj}
\sect{{Education}}
\textbf{{{e(EDU['inst'])}}} \hfill {e(EDU['dates'])}\\
{e(EDU['deg'])}, {e(EDU['gpa'])}
\sect{{Skills}}
{tex_skill_rows(SKILL_PLAIN)}
\end{{document}}
"""
    pdflatex("latex-two-page", src)


# ---------------------------------------------------------------------------
# H. Main column on the LEFT, narrow sidebar on the RIGHT; "Role | Company | Place"
#    headers with the dates on the next line; bullets without any glyph
# ---------------------------------------------------------------------------
def right_sidebar():
    path = OUT / "right-sidebar.pdf"
    c = canvas.Canvas(str(path), pagesize=A4)
    W, H = A4
    split = W * 0.66
    y = H - 50
    c.setFont("Helvetica-Bold", 22)
    c.drawString(36, y, P["name"])
    y -= 18
    c.setFont("Helvetica", 11)
    c.drawString(36, y, "Data Science and Software Engineering")
    main_y = y - 26
    side_y = y - 26

    def wrap(text, font, size, maxw):
        words, lines, line = text.split(), [], ""
        for w in words:
            t = (line + " " + w).strip()
            if c.stringWidth(t, font, size) > maxw:
                lines.append(line)
                line = w
            else:
                line = t
        if line:
            lines.append(line)
        return lines

    def mh(text):
        nonlocal main_y
        main_y -= 6
        c.setFont("Helvetica-Bold", 12)
        c.drawString(36, main_y, text.upper() + ":")
        main_y -= 16

    def mtext(text, font="Helvetica", size=9.5, indent=0, gap=12):
        nonlocal main_y
        for ln in wrap(text, font, size, split - 36 - 24 - indent):
            c.setFont(font, size)
            c.drawString(36 + indent, main_y, ln)
            main_y -= gap

    mh("Work Experience")
    for x in EXP:
        mtext(f"{x['role']} | {x['company']} | {x['loc']}", "Helvetica-Bold", 10)
        mtext(x["dates"].replace("–", "-"), "Helvetica-Oblique", 9)
        for b in x["bullets"]:
            mtext(b, indent=8)
        main_y -= 6
    mh("Projects")
    for p in PROJ:
        mtext(f"{p['name']} ({p['date']})", "Helvetica-Bold", 10)
        mtext("Tech: " + p["tech"], "Helvetica-Oblique", 9)
        for b in p["bullets"]:
            mtext(b, indent=8)
        main_y -= 6

    sx = split + 12
    def sh(text):
        nonlocal side_y
        side_y -= 6
        c.setFont("Helvetica-Bold", 11)
        c.drawString(sx, side_y, text)
        side_y -= 14
    def stext(text, font="Helvetica", size=8.5):
        nonlocal side_y
        for ln in wrap(text, font, size, W - sx - 24):
            c.setFont(font, size)
            c.drawString(sx, side_y, ln)
            side_y -= 11
    sh("Contact")
    for v in (P["email"], P["phone"], P["location"], P["linkedin"], P["github"]):
        stext(v)
    sh("Education")
    stext(EDU["inst"], "Helvetica-Bold")
    stext(EDU["deg"])
    stext(EDU["dates"])
    stext(EDU["gpa"])
    sh("Skills")
    for k, v in SKILLS:
        stext(f"{k}: {v}")
    sh("Certifications")
    stext(CERT)
    c.showPage()
    c.save()


if __name__ == "__main__":
    for fn in (jake, twocol, word_tabs, word_table, gdocs, canva, multipage, right_sidebar):
        fn()
        print("generated", fn.__name__)
