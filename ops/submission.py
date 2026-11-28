from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

root = Path(__file__).resolve().parents[1]
evidence = root / "output" / "evidence"
target = root / "output" / "pdf" / "InsureCore-submission.pdf"
target.parent.mkdir(parents=True, exist_ok=True)
ink = colors.HexColor("#1b2140")
accent = colors.HexColor("#4e43a9")
light = colors.HexColor("#efedfa")
muted = colors.HexColor("#505975")
styles = {
    "kicker": ParagraphStyle("kicker", fontName="Helvetica-Bold", fontSize=10, leading=14, textColor=accent, spaceAfter=8),
    "title": ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=34, leading=38, textColor=ink, spaceAfter=9),
    "head": ParagraphStyle("head", fontName="Helvetica-Bold", fontSize=22, leading=26, textColor=ink, spaceAfter=8),
    "sub": ParagraphStyle("sub", fontName="Helvetica-Bold", fontSize=12, leading=16, textColor=accent, spaceAfter=7),
    "body": ParagraphStyle("body", fontName="Helvetica", fontSize=10.5, leading=15, textColor=ink, spaceAfter=8),
    "small": ParagraphStyle("small", fontName="Helvetica", fontSize=9, leading=12, textColor=muted, spaceAfter=6),
    "white": ParagraphStyle("white", fontName="Helvetica-Bold", fontSize=9, leading=12, textColor=colors.white, spaceAfter=5),
}
story = []

def p(value, style="body"):
    story.append(Paragraph(value, styles[style]))

def page(kicker, heading):
    story.append(PageBreak())
    p(kicker, "kicker")
    p(heading, "head")

def table(headers, items, widths):
    rows = [[Paragraph(value, styles["white"]) for value in headers]]
    rows += [[Paragraph(value, styles["small"]) for value in item] for item in items]
    view = Table(rows, colWidths=widths, repeatRows=1)
    view.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [light, colors.white]),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 9),
        ("RIGHTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(view)
    story.append(Spacer(1, 12))

def picture(name, caption):
    file = evidence / name
    if not file.exists():
        return
    width, height = ImageReader(str(file)).getSize()
    scale = min(485 / width, 268 / height)
    story.append(Image(str(file), width=width * scale, height=height * scale))
    p(caption, "small")

p("LOCAL ASSESSMENT PACKAGE", "kicker")
p("InsureCore", "title")
p("Insurance policies and claims workspace", "head")
p("A synthetic insurance project with role-scoped quotes, policy issue, endorsements, renewals, evidence, claims review, appeals, simulated settlements, and an audit history.")
table(["Deliverable", "Location"], [
    ("Project", r"D:\InsureCore"),
    ("Local preview", "http://127.0.0.1:4386/"),
    ("REST API", "http://127.0.0.1:4386/api/v1"),
    ("Evidence", "output/evidence"),
    ("Demo recording", "output/video/InsureCore-preview.webm"),
], [155, 330])
p("Demonstration", "sub")
p("Sign in as Policyholder, start a Home Protect claim for indoor water damage, and upload a fictional text file. Submit the draft. As Claims officer, assign it to yourself and approve it. As Finance officer, record the simulated settlement. Administrator can read the audit trail.")
p("The demo uses fictional identities. Password-based sign-in is available with demo mode disabled and credentials configured. Review is local. GitHub publication and public deployment are pending.", "small")

page("APPLICATION", "Policyholder and finance views")
picture("overview.png", "The selected policyholder sees their own policies, quotes and claims.")
picture("settlement.png", "Finance records the simulated settlement after review approval.")

page("ENGINEERING", "Claims consistency and verification")
p("Next.js serves the workspace. Express owns authoritative records in PostgreSQL. FastAPI calculates premiums and benefits and returns aggregate claims metrics. A Redis worker is configured to compute one persistent checksum per evidence file.", "body")
p("A claim must match policy dates and the covered peril. The quote and claims APIs lock rows before applying state transitions. A successful approval and an audit event commit together. The settlement table allows one row per claim, and repeating the same payment reference returns the saved result.")
checks = []
for name, label in [
    ("api-tests.txt", "API integration with embedded PostgreSQL"),
    ("postgres-tests.txt", "API integration with native PostgreSQL"),
    ("python-tests.txt", "FastAPI calculation and analytics tests"),
    ("browser-test.txt", "Browser claim, evidence, review and settlement"),
    ("restore.txt", "Disposable native PostgreSQL restore"),
    ("compose-config.txt", "Docker Compose configuration parse"),
    ("npm-audit.txt", "Runtime npm dependency audit"),
]:
    checks.append((label, name if (evidence / name).exists() else "Evidence pending"))
table(["Verification", "Evidence file"], checks, [282, 203])
p("The API, ER and service diagrams are in docs/architecture.md. Request examples are in the OpenAPI document and Postman collection. The operations guide covers evidence errors, unauthorized access, incorrect premiums, payout duplicates and a processing outage.", "small")

page("ASSESSMENT MATRIX", "What the local package covers")
table(["#", "Assessment", "Status"], [
    ("01", "Frontend", "Policyholder, agent, underwriter, reviewer and finance screens."),
    ("02", "API", "Quotes, issue, renewal, endorsements, claims, evidence, decisions, appeals and settlement."),
    ("03", "Database", "SQL schema with indexed ownership and claim state, plus settlement uniqueness."),
    ("04", "Access security", "Revocable sessions, role checks, record ownership and evidence permissions."),
    ("05", "Premium and benefits", "Decimal calculations in FastAPI. Express checks incident eligibility."),
    ("06", "Claims analytics", "Aggregate volume, state counts, average decision duration and large-amount indicators."),
    ("07", "Workflow", "Completeness checks, assignment, decision, appeal and idempotent settlement."),
    ("08", "External integrations", "Synthetic accounts and simulated settlement. External providers, object storage and callbacks pending."),
    ("09", "Docker", "Dockerfiles, Compose health checks and Redis worker configuration. Runtime verification pending."),
    ("10", "Change governance", "Local Git history and review workflow documented. Hosted branch protection pending."),
    ("11", "CI/CD", "GitHub Actions workflow present. Hosted runs, staging and release approvals pending."),
    ("12", "Testing", "Eligibility, isolation, evidence, appeals and concurrent approval and settlement checks."),
    ("13", "API documentation", "OpenAPI and Postman contracts for implemented endpoints. Provider webhook contract pending."),
    ("14", "Deployment", "TLS proxy configuration and runbook. Public hosting and production controls pending."),
    ("15", "Incident simulation", "Local regression scenarios and investigation runbook. External incident drills pending."),
], [32, 150, 303])

def footer(canvas, doc):
    width, height = doc.pagesize
    canvas.setFillColor(accent)
    canvas.rect(0, height - 10, width, 10, fill=1, stroke=0)
    canvas.setStrokeColor(light)
    canvas.line(55, 45, width - 55, 45)
    canvas.setFillColor(muted)
    canvas.setFont("Helvetica", 9)
    canvas.drawString(55, 31, "InsureCore / Local review")
    canvas.drawRightString(width - 55, 31, str(doc.page))

doc = SimpleDocTemplate(str(target), pagesize=(595, 842), topMargin=48, bottomMargin=58, leftMargin=55, rightMargin=55, title="InsureCore Submission")
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print(target)
