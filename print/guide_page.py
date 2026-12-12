from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter, landscape
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle

PW, PH = landscape(letter)
import os
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
os.makedirs(OUT_DIR, exist_ok=True)
OUT = os.path.join(OUT_DIR, "guide_page.pdf")
c = canvas.Canvas(OUT, pagesize=(PW, PH))
c.setTitle("How to Keep the Scorebook")

GS = (PW - 27) / PW
GOY = (PH - PH * GS) / 2

# ---------- page 2: instructions ----------
c.saveState(); c.translate(27, GOY); c.scale(GS, GS)
body = ParagraphStyle("b", fontName="Helvetica", fontSize=9.2, leading=11.6, leftIndent=20, spaceAfter=5.5)
head = ParagraphStyle("h", fontName="Helvetica-Bold", fontSize=11.5, leading=14, spaceBefore=4, spaceAfter=5)

items = [
    ("H", "Before the game"),
    (1, "Game info", "Fill in the team, coach, date, scorer and timer before tip-off. Use one sheet per team."),
    (2, "Roster", "List players in jersey-number order and write each number under NO. Use POS for position (G, F, C) or to star the five starters. Confirm the numbers with the coach."),
    ("H", "During the game"),
    (3, "Running score", "Every time the team scores, slash numbers up to the new total: two numbers for a basket, three for a three-pointer, one for a free throw (the grid runs 1 to 90). The last slashed number is always the team's score. Check it against the scoreboard at every stoppage."),
    (4, "Period columns", "Find the shooter's row and the current period. Write <b>2</b> for a basket and <b>3</b> for a three-pointer above the dashed line. Below the line, draw an O for each free throw attempted and put an X inside it if it is made. When two or three free throws are awarded together, link their circles with a small arc over the top (the NFHS symbol). A circle on its own is a single free throw, such as an and-one."),
    (5, "Periods played", "Slash the period number (1 to 5) the first time a player enters the game in that period. This shows at a glance who has and hasn't played."),
    (6, "Personal fouls", "Slash P1, P2, P3... in order as fouls are called on the player. Tell the officials at once when a player reaches the fifth foul. Slash a T for a technical foul on that player and write the period beside it (3P)."),
    (7, "Team fouls", "Every foul on any player also slashes the next team-foul box under the current period: 1 to 5 on the top row, then 6 to 10 below. The bold <b>5</b> is the reminder: on the fifth team foul of a period, and every foul after it, the fouled team shoots two free throws (offensive fouls excepted). Tell the officials. Start over at 1 in the next period."),
    (8, "Coach technicals", "Slash T1, T2, T3 for each technical foul charged to the coach or the bench."),
    (9, "Fouls after the fifth", "Keep slashing on the second row (6 to 10) so the period's full foul count is on the sheet. Each of these fouls still sends the other team to the line for two."),
    (10, "Time outs", "Use one box per time-out, in order: write the period and the time on the clock. The fifth box (shaded and outlined) is for overtime only. Tell the officials when the team uses its last regulation time-out."),
    (11, "POB", "Possession out of bounds. Starting with the opening jump ball, fill the next box (20 per page; continue onto the facing page if needed) every time a team inbounds the ball: the team's letter or jersey color in the small shaded section, the time left on the clock in the larger section. When a period ends, draw a heavy line after the last box used."),
    (12, "Turnovers", "Optional stat: keep a tally of this team's turnovers."),
    (13, "Overtime", "Record overtime scoring exactly as in a period column."),
    ("H", "End of each period and after the game"),
    (14, "Period scores", "When a period ends, copy the team's total so far from the running score into the matching box beside DATE: 1st period, 2nd period, halftime (after the 3rd), 4th period, final."),
    (15, "Scoring summary", "For each player, count the 2's, the 3's, free throws attempted (FTA) and made (FTM). Total points: TP = (2's x 2) + (3's x 3) + FTM."),
    (16, "Team totals and FT percent", "Add each column. The TP total must equal the last slashed number in the running score. FT percent = FTM divided by FTA."),
]

c.setFont("Helvetica-Bold", 17)
c.drawString(36, PH - 40, "Filling In the Sheet, Step by Step")
c.setFont("Helvetica", 9.5)
c.drawString(36, PH - 54, "Use pencil. Each numbered step matches a number on the map of the sheet at the bottom right.")

colw = 345
cols_x = [36, PW - 36 - colw]
top = PH - 72
bottom = 36
col = 0
y = top
EX_H = 118  # reserved for the worked example at the bottom of column 2


def floor(col):
    return bottom


for it in items:
    if it[0] == "H":
        p = Paragraph(it[1], head)
    else:
        p = Paragraph("<b>%s.</b> %s" % (it[1], it[2]), body)
    w, h = p.wrap(colw, 1000)
    extra = head.spaceBefore if it[0] == "H" else 0
    need = h + extra + (45 if it[0] == "H" else 0)
    if y - need < floor(col):
        col += 1
        y = top
        extra = 0
    y -= extra
    p.drawOn(c, cols_x[col], y - h)
    if it[0] != "H":
        cxn, cyn = cols_x[col] + 8, y - 6
        c.setFillGray(0); c.circle(cxn, cyn, 7, stroke=0, fill=1)
        c.setFillGray(1); c.setFont("Helvetica-Bold", 8)
        c.drawCentredString(cxn, cyn - 2.8, str(it[0]))
        c.setFillGray(0)
    y -= h + (head.spaceAfter if it[0] == "H" else body.spaceAfter)
print("ended col", col, "y", y)

# ---------- worked example ----------
ex = cols_x[1]
ey = y - EX_H - 2
c.setLineWidth(0.8)
c.rect(ex, ey, colw, EX_H - 12)
c.setFont("Helvetica-Bold", 10)
c.drawString(ex + 8, ey + EX_H - 27, "Worked example: one player's row")
rx, ry, rh = ex + 8, ey + 44, 30
half = rh / 2
cells = [("PERIODS", 54), ("FOULS", 84), ("1ST PER.", 90), ("2ND PER.", 90)]
x = rx
c.setFont("Helvetica-Bold", 6)
pos = {}
for name, w in cells:
    c.setLineWidth(0.6)
    c.rect(x, ry, w, rh)
    c.drawCentredString(x + w / 2, ry + rh + 3, name)
    pos[name] = (x, w)
    x += w


def lab(x, y, s, slash=False):
    c.setFont("Helvetica", 6.5); c.setFillGray(0.3)
    c.drawCentredString(x, y - 2.3, s)
    c.setFillGray(0)
    if slash:
        c.setLineWidth(1.1); c.line(x - 5, y - 5, x + 5, y + 5)


# periods
x, w = pos["PERIODS"]
c.setLineWidth(0.3)
c.line(x, ry + half, x + w, ry + half)
for k in (1, 2):
    c.line(x + k * w / 3, ry + half, x + k * w / 3, ry + rh)
c.line(x + w / 2, ry, x + w / 2, ry + half)
for k, s in enumerate("123"):
    lab(x + (k + .5) * w / 3, ry + 1.5 * half, s, slash=(k < 2))
for k, s in enumerate("45"):
    lab(x + (k + .5) * w / 2, ry + .5 * half, s)
# fouls
x, w = pos["FOULS"]
c.setLineWidth(0.3)
c.line(x, ry + half, x + w, ry + half)
for k in (1, 2):
    c.line(x + k * w / 3, ry + half, x + k * w / 3, ry + rh)
for k in (1, 2, 3):
    c.line(x + k * w / 4, ry, x + k * w / 4, ry + half)
for k, s in enumerate(["P1", "P2", "P3"]):
    lab(x + (k + .5) * w / 3, ry + 1.5 * half, s, slash=(k < 2))
for k, s in enumerate(["P4", "P5"]):
    lab(x + (k + .5) * w / 4, ry + .5 * half, s)
for k, s in enumerate(["T", "T"]):  # at the left, with room for the period
    c.setFont("Helvetica", 6.5); c.setFillGray(0.3); c.drawString(x + (k + 2) * w / 4 + 1.2, ry + .5 * half - 2.3, s); c.setFillGray(0)
# period cells
for name, marks, trips in [("1ST PER.", "2  2  3", [[0, 1]]), ("2ND PER.", "2", [[1]])]:
    x, w = pos[name]
    c.setLineWidth(0.35); c.setDash([2, 2], 0)
    c.line(x + 3, ry + half, x + w - 3, ry + half); c.setDash()
    c.setFont("Helvetica-Oblique", 10)
    c.drawString(x + 8, ry + half + 3.5, marks)
    k = 0
    for t in trips:  # a trip = free throws awarded together, drawn as linked circles
        for i, made in enumerate(t):
            c.setLineWidth(0.9)
            cxx, cyy = x + 13 + k * 11, ry + half / 2
            if i:  # the small arc over the top that links it to the circle before
                c.setLineWidth(0.7)
                pth = c.beginPath(); pth.moveTo(cxx - 11 + 2.4, cyy + 3.2)
                pth.curveTo(cxx - 11 + 4, cyy + 5.4, cxx - 4, cyy + 5.4, cxx - 2.4, cyy + 3.2)
                c.drawPath(pth, stroke=1, fill=0); c.setLineWidth(0.9)
            c.circle(cxx, cyy, 4, stroke=1, fill=0)
            if made:
                c.line(cxx - 2.6, cyy - 2.6, cxx + 2.6, cyy + 2.6)
                c.line(cxx - 2.6, cyy + 2.6, cxx + 2.6, cyy - 2.6)
            k += 1
        k += 0.6

note = ParagraphStyle("n", fontName="Helvetica", fontSize=8.3, leading=10.2)
p = Paragraph("This player entered in periods 1 and 2 and has two fouls. 1st period: two baskets and a "
              "three-pointer, plus 1 of 2 free throws (linked: one trip, missed then made) = 8 points. "
              "2nd period: a basket and its and-one free throw, made = 3 points. Total so far: 11.", note)
w, h = p.wrap(colw - 16, 100)
p.drawOn(c, ex + 8, ey + 36 - h)


# ---------- numbered map, bottom right ----------
mx1 = cols_x[1] + colw
mtop = ey - 10
mbot = bottom
MS = (mtop - mbot) / 558.0
mw = 738 * MS
mx0 = mx1 - mw
c.saveState()
c.translate(mx0 - 27 * MS, mbot - 27 * MS)
c.scale(MS, MS)
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "single_sheet.py")).read()
lines = [l for l in src.split("\n")
         if not l.startswith("c = canvas.Canvas") and not l.startswith("c.setTitle")
         and l.strip() not in ("c.showPage()", "c.save()")]
exec("\n".join(lines), {"c": c, "__file__": os.path.join(os.path.dirname(os.path.abspath(__file__)), "single_sheet.py")})
callouts = {
    1: (110, 577), 8: (200, 553), 3: (271, 561), 14: (400, 529), 12: (480, 513),
    11: (42, 487), 5: (73, 456), 2: (184, 456), 6: (289, 456), 4: (450, 456),
    13: (627, 456), 15: (706, 456), 10: (54, 43), 7: (289, 51), 9: (420, 35), 16: (700, 43),
}
r_ = 7 / MS
for n, (x, y) in callouts.items():
    c.setFillGray(0); c.setStrokeGray(1); c.setLineWidth(1.0 / MS)
    c.circle(x, y, r_, stroke=1, fill=1)
    c.setFillGray(1); c.setFont("Helvetica-Bold", 8 / MS)
    c.drawCentredString(x, y - 2.8 / MS, str(n))
c.setFillGray(0); c.setStrokeGray(0)
c.restoreState()
c.restoreState()
c.showPage()
c.save()
