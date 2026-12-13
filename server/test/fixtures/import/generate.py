"""
Golden import fixture: a one-page, fictional student resume (golden-resume.pdf) with
the layout traits that broke the old importer:

  - section headings that pdf.js reads letter-spaced ("EXP ERIENC E", "ACHIEVEM ENTS")
  - a right column on entry rows (dates, locations, links, event names, a venue)
  - italic second rows ("Project: ...", degree and score, technology lists)
  - words split into two text items ("re" + "constructed")
  - line-end hyphens that must survive joining ("go-" + "arounds", "GPT-4o-" + "mini")
  - a bullet whose continuation line has no hanging indent marker
  - labeled skill rows and "|"-separated certification lists

Every name, number, company and link is invented. golden-resume.expected.json is
written by hand and describes what the importer must produce without AI.

    python server/test/fixtures/import/generate.py

Requires: reportlab.
"""
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent / "golden-resume.pdf"
W, H = A4
L, R = 36, W - 36
BODY, HEAD, NAME = 9.6, 10.6, 17
LEAD = 11.9
FONT = {"r": "Times-Roman", "b": "Times-Bold", "i": "Times-Italic"}

# "¦" splits a word into two text items with no gap between them
SPLIT = "¦"

c = canvas.Canvas(str(OUT), pagesize=A4)
c.setTitle("Resume")
c.setAuthor("")
y = H - 40


def run(x: float, text: str, style: str = "r", size: float = BODY) -> float:
    """Draws text from x; returns the x after it. SPLIT marks item boundaries."""
    for piece in text.split(SPLIT):
        c.setFont(FONT[style], size)
        c.drawString(x, y, piece)
        x += stringWidth(piece, FONT[style], size)
    return x


def row(parts, right: str = "", right_style: str = "r", size: float = BODY, x: float = L):
    """One line: left runs [(text, style)], optional right-aligned text."""
    global y
    end = x
    for text, style in parts:
        end = run(end, text, style, size)
    if right:
        c.setFont(FONT[right_style], size)
        c.drawRightString(R, y, right)
        assert end + 12 < R - stringWidth(right, FONT[right_style], size), f"row too long: {parts}"
    assert end <= R + 0.5, f"line too long: {parts}"
    y -= LEAD


def bullet(*lines: str):
    """A bullet point; later lines continue it at the text indent."""
    global y
    c.setFont(FONT["r"], BODY)
    c.drawString(L + 6, y, "•")
    for k, text in enumerate(lines):
        row([(text, "r")], x=L + 16)


def heading(*chunks: str):
    """Section heading; several chunks are drawn with small gaps (letter-spaced in pdf.js)."""
    global y
    y -= 4
    x = L
    for k, ch in enumerate(chunks):
        x = run(x, ch, "b", HEAD) + (3.2 if k < len(chunks) - 1 else 0)
    y -= 3
    c.setLineWidth(0.5)
    c.line(L, y, R, y)
    y -= LEAD


# ---- header ------------------------------------------------------------------------
c.setFont(FONT["b"], NAME)
c.drawCentredString(W / 2, y, "K. NILA RAGHAVAN")
y -= 15
c.setFont(FONT["b"], HEAD)
c.drawCentredString(W / 2, y, "Data Analyst | SQL, Python, Statistics, Data Pipelines, Dashboards")
y -= 13
c.setFont(FONT["r"], BODY)
c.drawCentredString(W / 2, y, "+91 98765 43210 | nila.raghavan@example.com | linkedin.com/in/nila-raghavan-7a1b2c3d4 | github.com/nila-raghavan-demo")
y -= LEAD

heading("SUMMARY")
row([("Computer Science (AI and Data Analytics) undergraduate with industry experience automating document analytics at Harbourline.", "r")])
row([("Builds complete analyses on real data: ingestion, cleaning, statistical validation, modeling, and dashboards, tested against baselines.", "r")])

heading("EDUCATION")
row([("Coastal Institute of Higher Education and Research (CIHER)", "b")], "Madurai, India")
row([("B.Tech, Computer Science and Engineering (AI and Data Analytics) | CGPA: 8.7 / 10", "i")], "2024 - 2028 (expected)", "i")

heading("EXP", "ERIENC", "E")
row([("Harbourline & Sons Construction", "b"), (" | Data Analyst Intern, Data Analytics Department", "r")], "May 2026 - Jul 2026")
row([("Project: Automated Tender Document Intelligence Using Hybrid RAG and OCR", "i")], "Madurai", "i")
bullet("Built a hybrid RAG pipeline (FAISS + BM25, Reciprocal Rank Fusion) with GPT-4o extraction and GPT-4o-",
       "mini verification that fills Excel checklists across 11 inspection sheet types from 900+ page contract PDFs.")
bullet("Cut a 2 to 3 day manual process to 20 minutes per run and LLM cost by 87% ($30 to $4) via offline embeddings and caching.")
bullet("Added Tesseract OCR for scanned drawing PDFs; both tools adopted by the team, earning a letter of recommendation.")
row([("Bluefern Digital (OPC) Pvt. Ltd.", "b"), (" | Web Design and Development Intern (Remote)", "r")], "May 2025 - Jul 2025")
bullet("Rebuilt the company site in React and Tailwind; fixed mobile layouts on 4 client sites; added a Node.js form backend.")

heading("PROJECTS")
row([("SkyQueue", "b"), (" | Airspace analytics for regional airports from open ADS-B data", "r")], "skyqueue-demo.netlify.app")
row([("Python, DuckDB, ClickHouse, Redpanda (Kafka), FastAPI, Grafana, gradient boosting, JavaScript, Docker", "i")])
bullet(f"Streamed 88 GB of ADS-B history (1.6M aircraft-days), re{SPLIT}constructed 15,200 flights near Madurai; detectors flag holds, go-",
       "arounds, diversions.")
bullet("Oct 2026: 87 holds (702 min, 1.5% of arrivals), 12.1 t fuel and 38.2 t CO2 burned holding; median extra arrival time 1.8 min.")
bullet("Delay model on unseen days: MAE 2.61 min, 13% below hour-of-day baseline; live map, replays, dashboards; 37 tests.")
row([("LedgerWatch AI", "b"), (" | Payment risk analytics on cloud mainframes", "r")], "Open Finance Datathon 2026")
row([("Python, pandas, scikit-learn, Snap ML, matplotlib | AML-Synth (synthetic, 640K test transactions)", "i")])
bullet("Engineered account and counterparty network features that lifted laundering detection PR-AUC from 0.071 to 0.498 (recall 0.69);",
       "ruled out a channel artifact (PR-AUC held at 0.45 without it).")
bullet("Review bands catch 76% of laundering while reviewing 2.8% of traffic; 54% of patterns flagged before the final transfer.")
row([("LeafScript", "b"), (" | Palm-leaf manuscript reader and writer", "r")], "Personal project, 2026")
row([("Website, offline app, GitHub Actions (Android APK, iOS)", "i")])
bullet("Reads palm-leaf manuscripts from photos; transliteration and translation run offline.")
bullet("Website live on Netlify; offline app packaged for Android (APK) and iOS through GitHub Actions.")
row([("PingSort", "b"), (" | LLM notification routing (Python, Groq, Llama 3.1 8B, Whisper)", "r")], "City Hack Week 2026")
bullet("Routes customer messages and voice notes using past-message evidence: 81% type and 72% action accuracy on 120 messages.")
row([("PotholeNet", "b"), (" | Road damage analytics (Python, YOLOv8, OpenCV, GeoJSON)", "r")], "CIHER Research Day 2026")
bullet("YOLOv8 ensemble, Monte Carlo Dropout: mAP50 0.612 (RDD2022), 31% fewer false positives; repair-cost estimates.")
row([("Roastr.", "b"), (" | Public-profile analytics (React, TypeScript, Express, Gemini)", "r")], "roastr-demo.vercel.app")
bullet("Pulls public stats from 28 platform APIs into profile signals and shareable cards; Gemini, Groq, and local fallback chain.")

heading("RESEARCH")
row([("TAB-ABSTAIN: Abstention in LLM Tabular Question Answering", "b")], "Submitted in ICDSA 27")
bullet("Built a 9,820-item benchmark from 4,110 FinQA tables in 5 variants; evaluated Qwen2.5-3B, Qwen2.5-7B, and Llama-3.1-8B.",
       "Models abstain far more on missing evidence than on contradictory or underspecified questions.")

heading("SKILLS")
row([("Languages: Python, C++, SQL, JavaScript, TypeScript, HTML", "r")])
row([("Data and Analytics: pandas, NumPy, DuckDB, ClickHouse, PostgreSQL, MySQL, MongoDB, Advanced Excel, matplotlib, Grafana", "r")])
row([("Statistics and ML: hypothesis and permutation testing, FDR control, scikit-learn, gradient boosting, XGBoost, SHAP", "r")])
row([("Tools: Kafka (Redpanda), FastAPI, Docker, Git, Linux, RAG (FAISS, BM25), GPT-4o, Gemini, Groq, Tesseract OCR", "r")])

heading("CERTIFICATIONS")
row([("Google Data Analytics Professional Certificate (2026) | Machine Learning Specialization, Stanford and DeepLearning.AI (2026)", "r")])
row([("HackerRank: SQL (Intermediate), Python (Basic), Gold badges in both | IBM: Python 101 for Data Science (2025)", "r")])
row([("Google Prompting Essentials (2026) | Microsoft Learn: ML Models (2026) | Open Mainframe Day 2025 | Cisco: intro to Packet Tracer", "r")])

heading("ACHIEVEM", "ENTS")
bullet("State Innovation Hackathon 2026: team lead (5 members); TideMap selected through the institute round for national evaluation.")
bullet("Published StudyNest on the Microsoft Store (Sep 2026) | Kaggle: WellLog (RMSE 141.37), GridPuzzle (31 of 400)")
bullet("Presented PotholeNet at CIHER Research Day 2026 and a state robotics meet; ran a LaTeX research-writing workshop for juniors.")

assert y > 30, f"does not fit on one page (y={y:.1f})"
c.showPage()
c.save()
print("wrote", OUT.name, f"(bottom y={y:.1f})")
