from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter, landscape

PW, PH = landscape(letter)
M = 27
W = PW - 2 * M
X0 = M
TOP = PH - M
BOT = M

B = "Helvetica-Bold"
R = "Helvetica"
SHADE = 0.90
LBL = 0.30  # grey for pre-printed mark-off labels
NUM = 0.25  # larger mark-off numbers


def rect(x, y, w, h, fill=None, lw=0.6):
    c.setLineWidth(lw)
    if fill is not None:
        c.setFillGray(fill)
        c.rect(x, y, w, h, stroke=1, fill=1)
        c.setFillGray(0)
    else:
        c.rect(x, y, w, h, stroke=1, fill=0)


def line(x1, y1, x2, y2, lw=0.6, dash=None):
    c.setLineWidth(lw)
    if dash:
        c.setDash(*dash)
    c.line(x1, y1, x2, y2)
    if dash:
        c.setDash()


def text(x, y, s, size=6, font=B, gray=0, align="l"):
    c.setFont(font, size)
    c.setFillGray(gray)
    if align == "c":
        c.drawCentredString(x, y, s)
    elif align == "r":
        c.drawRightString(x, y, s)
    else:
        c.drawString(x, y, s)
    c.setFillGray(0)


def ctext(x, y, w, h, s, size=6, font=B, gray=0):
    """centre text in a box whose lower-left is x,y"""
    text(x + w / 2, y + h / 2 - size * 0.35, s, size, font, gray, "c")



OUTER, BIND = 27, 54          # 3/8" outer margin, 3/4" binding margin
SC = (PW - OUTER - BIND) / W
OY = (PH - (TOP - BOT) * SC) / 2


def draw_page(MIRROR):
    # ---------------- column geometry ----------------
    cols = [("POS", 24), ("QTRS", 44), ("PLAYER", 130), ("NO", 26), ("FOULS", 76),
            ("Q1", 56), ("Q2", 56), ("Q3", 56), ("Q4", 56), ("Q5", 56), ("OT", 40),
            ("2s", 24), ("3s", 24), ("FTA", 22), ("FTM", 22), ("TP", 26)]
    cx = {}
    x = X0
    for name, w in cols:
        cx[name] = (x, w)
        x += w
    assert abs(x - (X0 + W)) < 0.01
    XR = X0 + W

    # ---------------- header block ----------------
    RH = 16
    LW_ = cx["NO"][0] + cx["NO"][1] - X0  # team block width (224)
    GA = W - LW_                            # running-score block width
    if MIRROR:
        gx, LB = X0, X0 + GA
    else:
        LB, gx = X0, X0 + LW_
    y = TOP
    # TEAM
    rect(LB, y - RH, LW_, RH); text(LB + 4, y - RH + 5, "TEAM", 8)
    # COACH (double)
    rect(LB, y - 3 * RH, LW_, 2 * RH); text(LB + 4, y - 2 * RH - 3, "COACH", 8)
    tw = 16
    tx = LB + LW_ - 2 * tw
    for i, lab in enumerate(["T1", "T2"]):
        rect(tx + i * tw, y - 2 * RH, tw, RH)
        text(tx + i * tw + 2, y - RH - 6, lab, 4.5, gray=LBL)
    rect(tx, y - 3 * RH, 2 * tw, RH)
    text(tx + 2, y - 2 * RH - 6, "T3", 4.5, gray=LBL)
    # DATE
    rect(LB, y - 4 * RH, LW_, RH); text(LB + 4, y - 4 * RH + 5, "DATE", 8)

    # Running score grid: 1-90, 3 rows of 30
    labw = 40
    rect(gx, y - 3 * RH, labw, 3 * RH, fill=SHADE)
    text(gx + labw / 2, y - 1.5 * RH + 2, "RUNNING", 6.5, align="c")
    text(gx + labw / 2, y - 1.5 * RH - 6, "SCORE", 6.5, align="c")
    gw = (GA - labw) / 30.0
    n = 1
    for r in range(3):
        ry = y - (r + 1) * RH
        for k in range(30):
            bx = gx + labw + k * gw
            rect(bx, ry, gw, RH)
            ctext(bx, ry, gw, RH, str(n), 8.5, B)
            n += 1
    # period score boxes beside DATE
    sw = GA / 5.0
    for i, lab in enumerate(["1ST PER. SCORE", "2ND PER. SCORE", "HALFTIME SCORE", "4TH PER. SCORE", "FINAL SCORE"]):
        bx = gx + i * sw
        rect(bx, y - 4 * RH, sw, RH)
        text(bx + 3, y - 4 * RH + 5.5, lab, 5.5)

    # SCORER / TIMER / TURNOVERS row
    y5 = y - 5 * RH
    rect(LB, y5, 112, RH); text(LB + 4, y5 + 5, "SCORER", 8)
    rect(LB + 112, y5, 112, RH); text(LB + 116, y5 + 5, "TIMER", 8)
    rect(gx, y5, GA, RH); text(gx + 4, y5 + 5, "TURNOVERS", 8)

    # POB strip: 3 rows x 22 boxes (team letter | time remaining)
    PR = 18
    NPOB = 10
    pl = 30
    y6 = y5 - 2 * PR
    rect(X0, y6, pl, 2 * PR, fill=SHADE)
    text(X0 + pl / 2, y6 + PR + 1, "POB", 8.5, align="c")
    text(X0 + pl / 2, y6 + PR - 8, "team/time", 4.3, R, align="c")
    bw_ = (XR - X0 - pl) / NPOB
    lw_ = 18
    for r in range(2):
        ry = y5 - (r + 1) * PR
        for k in range(NPOB):
            bx = X0 + pl + k * bw_
            c.setFillGray(0.93); c.rect(bx, ry, lw_, PR, stroke=0, fill=1); c.setFillGray(0)
            rect(bx, ry, bw_, PR)
            c.setStrokeGray(0.6); line(bx + lw_, ry + 2, bx + lw_, ry + PR - 2, 0.4, dash=([1.5, 1.5], 0)); c.setStrokeGray(0)
            line(bx, ry, bx, ry + PR, 1.3)
            if r == 0 and k == 0:
                text(bx + lw_ / 2, ry + 2, "TEAM", 4.5, R, LBL, "c")
                text(bx + lw_ + (bw_ - lw_) / 2, ry + 2, "TIME LEFT", 4.5, R, LBL, "c")
    line(X0 + pl, y5, XR, y5, 1.0)

    # ---------------- table header ----------------
    HH = 26
    FH = 32  # footer height
    yh_top = y6
    yh = yh_top - HH
    N = 15
    PH_ = (yh - BOT - FH) / N  # player row height


    def hbox(name, label, size=6, two=None):
        bx, bw = cx[name]
        rect(bx, yh, bw, HH, fill=SHADE)
        if two:
            text(bx + bw / 2, yh + HH / 2 + 1.5, two[0], size, align="c")
            text(bx + bw / 2, yh + HH / 2 - size - 0.5, two[1], size, align="c")
        else:
            ctext(bx, yh, bw, HH, label, size)


    hbox("POS", "POS", 6)
    hbox("QTRS", "", 5.5, two=("PERIODS", "PLAYED"))
    hbox("PLAYER", "PLAYER", 9)
    hbox("NO", "NO.", 7)
    hbox("FOULS", "", 6.5, two=("PERSONAL", "FOULS"))
    hbox("OT", "", 5.5, two=("OVER-", "TIME"))

    # halves
    for (names, big, labs) in [(["Q1", "Q2", "Q3"], "FIRST HALF", ["1ST PER.", "2ND PER.", "3RD PER."]),
                               (["Q4", "Q5"], "SECOND HALF", ["4TH PER.", "5TH PER."])]:
        ax = cx[names[0]][0]
        tot = sum(cx[n_][1] for n_ in names)
        rect(ax, yh + HH / 2, tot, HH / 2, fill=SHADE)
        ctext(ax, yh + HH / 2, tot, HH / 2, big, 8.5)
        for n_, lab in zip(names, labs):
            bx, bw = cx[n_]
            rect(bx, yh, bw, HH / 2, fill=SHADE); ctext(bx, yh, bw, HH / 2, lab, 6.5)

    # scoring summary
    sx = cx["2s"][0]
    sw_all = XR - sx
    t = HH / 3.0
    rect(sx, yh + 2 * t, sw_all, t, fill=SHADE)
    ctext(sx, yh + 2 * t, sw_all, t, "SCORING SUMMARY", 6)
    fgw = cx["2s"][1] + cx["3s"][1]
    rect(sx, yh + t, fgw, t, fill=SHADE); ctext(sx, yh + t, fgw, t, "FG", 6)
    for nm, lab in [("2s", "2's"), ("3s", "3's")]:
        bx, bw = cx[nm]
        rect(bx, yh, bw, t, fill=SHADE); ctext(bx, yh, bw, t, lab, 6)
    for nm, lab in [("FTA", "FTA"), ("FTM", "FTM"), ("TP", "TP")]:
        bx, bw = cx[nm]
        rect(bx, yh, bw, 2 * t, fill=SHADE); ctext(bx, yh, bw, 2 * t, lab, 6.5)

    # ---------------- player rows ----------------
    for i in range(N):
        ry = yh - (i + 1) * PH_
        half = PH_ / 2
        if i % 2 == 1:
            c.setFillGray(0.95)
            c.rect(X0, ry, W, PH_, stroke=0, fill=1)
            c.setFillGray(0)
        for name, w in cols:
            bx, bw = cx[name]
            rect(bx, ry, bw, PH_)
        # periods played
        bx, bw = cx["QTRS"]
        line(bx, ry + half, bx + bw, ry + half, 0.3)
        for k in range(1, 3):
            line(bx + k * bw / 3, ry + half, bx + k * bw / 3, ry + PH_, 0.3)
        line(bx + bw / 2, ry, bx + bw / 2, ry + half, 0.3)
        for k, lab in enumerate(["1", "2", "3"]):
            ctext(bx + k * bw / 3, ry + half, bw / 3, half, lab, 8.5, B, NUM)
        for k, lab in enumerate(["4", "5"]):
            ctext(bx + k * bw / 2, ry, bw / 2, half, lab, 8.5, B, NUM)
        # fouls
        bx, bw = cx["FOULS"]
        line(bx, ry + half, bx + bw, ry + half, 0.3)
        for k in range(1, 3):
            line(bx + k * bw / 3, ry + half, bx + k * bw / 3, ry + PH_, 0.3)
        for k in range(1, 4):
            line(bx + k * bw / 4, ry, bx + k * bw / 4, ry + half, 0.3)
        for k, lab in enumerate(["P1", "P2", "P3"]):
            ctext(bx + k * bw / 3, ry + half, bw / 3, half, lab, 8, B, NUM)
        for k, lab in enumerate(["P4", "P5"]):
            ctext(bx + k * bw / 4, ry, bw / 4, half, lab, 8, B, NUM)
        # T1/T2 at the left of their boxes: room to write the period of the technical beside it
        for k, lab in enumerate(["T1", "T2"]):
            text(bx + (k + 2) * bw / 4 + 1.2, ry + half / 2 - 6.5 * 0.35, lab, 6.5, B, NUM)
        # dashed mid-lines in quarter / OT cells
        for nm in ["Q1", "Q2", "Q3", "Q4", "Q5", "OT"]:
            bx, bw = cx[nm]
            line(bx + 3, ry + half, bx + bw - 3, ry + half, 0.35, dash=([2, 2], 0))

    # ---------------- footer ----------------
    fy = BOT
    fh2 = FH / 2
    # time outs
    tox = cx["PLAYER"][0]
    rect(X0, fy, tox - X0, FH, fill=SHADE)
    text(X0 + (tox - X0) / 2, fy + FH / 2 + 1.5, "TIME", 7, align="c")
    text(X0 + (tox - X0) / 2, fy + FH / 2 - 7, "OUTS", 7, align="c")
    tw_ = (X0 + LW_ - tox) / 5.0
    for i, lab in enumerate(["1ST", "2ND", "3RD", "4TH", "5TH (OT)"]):
        if i == 4:
            rect(tox + i * tw_, fy, tw_, FH, fill=0.85)
            c.setLineWidth(1.8)
            c.rect(tox + i * tw_ + 0.9, fy + 0.9, tw_ - 1.8, FH - 1.8, stroke=1, fill=0)
            text(tox + i * tw_ + tw_ / 2, fy + FH - 8, lab, 5.5, align="c")
        else:
            rect(tox + i * tw_, fy, tw_, FH)
            text(tox + i * tw_ + tw_ / 2, fy + FH - 7, lab, 5.5, align="c")

    fx = X0 + LW_          # 224 offset
    otx = cx["OT"][0]
    # team fouls: two rows per period, 1-5 on top and 6-10 below; the 5th is bold
    ty = fy + fh2
    rect(fx, fy, 76, FH, fill=SHADE)
    text(fx + 38, fy + FH / 2 + 1.5, "TEAM FOULS", 6, align="c")
    text(fx + 38, fy + FH / 2 - 6.5, "1-5, then 6-10", 4.8, R, align="c")
    for nm in ["Q1", "Q2", "Q3", "Q4", "Q5"]:
        bx, bw = cx[nm]
        for yy, start in ((ty, 1), (fy, 6)):
            for k in range(5):
                v = start + k
                if v == 5:
                    rect(bx + k * bw / 5, yy, bw / 5, fh2, fill=0.85)
                    ctext(bx + k * bw / 5, yy, bw / 5, fh2, "5", 9.5, B, 0)
                else:
                    rect(bx + k * bw / 5, yy, bw / 5, fh2)
                    ctext(bx + k * bw / 5, yy, bw / 5, fh2, str(v), 8.5 if v < 10 else 7.5, B, NUM)
        c.setLineWidth(1.8)
        c.rect(bx + 4 * bw / 5 + 0.9, ty + 0.9, bw / 5 - 1.8, fh2 - 1.8, stroke=1, fill=0)
        line(bx, fy, bx, fy + FH, 1.0)
    line(otx, fy, otx, fy + FH, 1.0)
    # team totals
    rect(otx, ty, cx["OT"][1], fh2, fill=SHADE)
    text(otx + cx["OT"][1] / 2, ty + fh2 / 2 + 0.8, "TEAM", 5, align="c")
    text(otx + cx["OT"][1] / 2, ty + fh2 / 2 - 5, "TOTALS", 5, align="c")
    for nm in ["2s", "3s", "FTA", "FTM", "TP"]:
        bx, bw = cx[nm]
        rect(bx, ty, bw, fh2)
    # FT percent
    rect(otx, fy, 70, fh2, fill=SHADE); ctext(otx, fy, 70, fh2, "FT PERCENT", 6)
    rect(otx + 70, fy, XR - otx - 70, fh2)
    text(XR - 4, fy + fh2 / 2 - 2, "( FTM / FTA )", 5.5, R, LBL, "r")

    # heavy outer borders
    rect(X0, BOT, W, TOP - BOT, lw=1.3)
    line(X0, yh_top, XR, yh_top, 1.1)
    line(X0, yh, XR, yh, 1.1)
    line(X0, fy + FH, XR, fy + FH, 1.1)



def page(MIRROR, binding_on_right):
    ox = OUTER if binding_on_right else BIND
    c.saveState()
    c.translate(ox - X0 * SC, OY - BOT * SC)
    c.scale(SC, SC)
    draw_page(MIRROR)
    c.restoreState()
    c.showPage()


import sys
import os
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
os.makedirs(OUT_DIR, exist_ok=True)
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(OUT_DIR, "game_pages.pdf")
c = canvas.Canvas(out, pagesize=(PW, PH))
c.setTitle("Basketball Scorebook")
page(False, True)   # left-hand page: binding on the right
page(True, False)   # right-hand page: mirrored header, binding on the left
c.save()
