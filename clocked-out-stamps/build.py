"""Generates clocked-out-stamps.html: 12 stamp-logo directions for Clocked Out.

v2: Express-friendly. Shapes are plain SVG (imported as native vector shapes),
all lettering is HTML text (imported as editable text in Adobe Fonts), and
curved text is set letter by letter using measured Futura PT Bold widths.
"""
import math, os

W = H = 1080
CX = CY = 540
BG = "#F3EBDD"
CAP = "#8A7F70"

# Futura PT Bold advance widths at 100px, measured in the browser
FUT_W = {"0": 60, "1": 60, "2": 60, "3": 60, "4": 60, "5": 60, "6": 60, "7": 60, "8": 60, "9": 60,
         "A": 67.7, "B": 59.4, "C": 60.5, "D": 68.5, "E": 50.2, "F": 48.3, "G": 76.7, "H": 72, "I": 30.6,
         "J": 41.5, "K": 67, "L": 44.8, "M": 88.6, "N": 79.6, "O": 81, "P": 57.2, "Q": 81.3, "R": 60.7,
         "S": 55, "T": 46, "U": 71, "V": 67.8, "W": 100.2, "X": 68.6, "Y": 63.2, "Z": 61.6, " ": 23.3,
         "★": 100, "·": 25.6, ".": 27.8}

FUT = "futura-pt"
FUTC = "futura-pt-condensed"
ROCK = "rockwell"
IND = "industry"
TGC = "trade-gothic-next-condensed"
CLAR = "clarendon-urw"
COUR = "courier-prime"
MOST = "mostra-nuova"
BEB = "bebas-neue-by-fontfabric"
COOP = "cooper-black-std"
LUST = "lust-script"


def f(x):
    return str(int(round(x)))


def rot_pt(x, y, deg, cx=CX, cy=CY):
    a = math.radians(deg)
    dx, dy = x - cx, y - cy
    return cx + dx * math.cos(a) - dy * math.sin(a), cy + dx * math.sin(a) + dy * math.cos(a)


def T(x, y, text, font, size, color, weight=400, spacing=0, rot=0, width=980, align="center", pivot=None):
    """Text box whose visual cap-center sits at (x, y). Optional rotation about pivot (default: slide center)."""
    if rot and pivot is not False:
        x, y = rot_pt(x, y, rot, *(pivot or (CX, CY)))
    left = {"center": x - width / 2, "left": x, "right": x - width}[align]
    top = y - size * 0.47
    pad = f"padding-left:{f(spacing)}px;" if spacing and align == "center" else ""
    tr = f"transform:rotate({f(rot)}deg);" if rot else ""
    return (f'<div class="t" style="left:{f(left)}px;top:{f(top)}px;width:{f(width)}px;height:{f(size)}px;'
            f'line-height:{f(size)}px;font-family:{font};font-weight:{weight};font-size:{f(size)}px;'
            f'color:{color};letter-spacing:{f(spacing)}px;text-align:{align};{pad}{tr}">{text}</div>')


def arc_text(cx, cy, r, text, size, color, spacing=4, where="top", fill_circle=False):
    """Letter-by-letter text on a circle. r = radius of the letters' visual centre line."""
    adv = [FUT_W.get(ch, 60) * size / 100 for ch in text]
    total = sum(adv) + spacing * (len(text) - 1)
    if fill_circle:
        spacing = (2 * math.pi * r - sum(adv)) / len(text)
        total = 2 * math.pi * r
    out = []
    s = -total / 2
    for ch, w in zip(text, adv):
        mid = s + w / 2
        a = mid / r
        if where == "top":
            x, y, deg = cx + r * math.sin(a), cy - r * math.cos(a), math.degrees(a)
        else:
            x, y, deg = cx - r * math.sin(-a), cy + r * math.cos(-a), -math.degrees(a)
            x = cx + r * math.sin(a)  # left-to-right along the bottom
            deg = -math.degrees(a)
        s += w + spacing
        if ch == " ":
            continue
        out.append(f'<div class="t a" style="left:{f(x - w / 2 - 4)}px;top:{f(y - size / 2)}px;width:{f(w + 8)}px;height:{f(size)}px;'
                   f'line-height:{f(size)}px;font-size:{f(size)}px;color:{color};transform:rotate({f(deg)}deg)">{ch}</div>')
    return "".join(out)


def clock(cx, cy, r, color, hour=5, minute=0, ticks=True, stroke=None, hand_w=None):
    stroke = stroke or max(3, r * 0.09)
    hand_w = hand_w or max(3, r * 0.08)
    out = [f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}" fill="none" stroke="{color}" stroke-width="{f(stroke)}"/>']
    if ticks:
        for i in range(12):
            a = math.radians(i * 30)
            long = i % 3 == 0
            r1, r2 = r * (0.70 if long else 0.80), r * 0.88
            out.append(f'<line x1="{f(cx + r1 * math.sin(a))}" y1="{f(cy - r1 * math.cos(a))}" x2="{f(cx + r2 * math.sin(a))}" '
                       f'y2="{f(cy - r2 * math.cos(a))}" stroke="{color}" stroke-width="{f(stroke * (0.8 if long else 0.5))}" stroke-linecap="round"/>')
    ha, ma = math.radians((hour % 12) * 30 + minute * 0.5), math.radians(minute * 6)
    out.append(f'<line x1="{f(cx)}" y1="{f(cy)}" x2="{f(cx + r * 0.45 * math.sin(ha))}" y2="{f(cy - r * 0.45 * math.cos(ha))}" stroke="{color}" stroke-width="{f(hand_w * 1.25)}" stroke-linecap="round"/>')
    out.append(f'<line x1="{f(cx)}" y1="{f(cy)}" x2="{f(cx + r * 0.66 * math.sin(ma))}" y2="{f(cy - r * 0.66 * math.cos(ma))}" stroke="{color}" stroke-width="{f(hand_w)}" stroke-linecap="round"/>')
    out.append(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(hand_w * 1.1)}" fill="{color}"/>')
    return "".join(out)


def scallop(cx, cy, r, bumps, depth):
    n = bumps * 4
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        rr = r + depth * math.cos(bumps * a)
        pts.append(f"{f(cx + rr * math.sin(a))} {f(cy - rr * math.cos(a))}")
    return "M " + " L ".join(pts) + " Z"


def blob(cx, cy, r, seed):
    import random
    rnd = random.Random(seed)
    n = 14
    pts = [(cx + r * (1 + rnd.uniform(-0.07, 0.09)) * math.sin(2 * math.pi * i / n),
            cy - r * (1 + rnd.uniform(-0.07, 0.09)) * math.cos(2 * math.pi * i / n)) for i in range(n)]
    d = f"M {f((pts[0][0] + pts[-1][0]) / 2)} {f((pts[0][1] + pts[-1][1]) / 2)} "
    for i in range(n):
        p, q = pts[i], pts[(i + 1) % n]
        d += f"Q {f(p[0])} {f(p[1])} {f((p[0] + q[0]) / 2)} {f((p[1] + q[1]) / 2)} "
    return d + "Z"


def poly(pts):
    return "M " + " L ".join(f"{f(x)} {f(y)}" for x, y in pts) + " Z"


def hexagon(cx, cy, r):
    return poly([(cx + r * math.cos(math.radians(60 * i)), cy + r * math.sin(math.radians(60 * i))) for i in range(6)])


def rrect_path(x, y, w, h, rad, deg):
    """Rounded rectangle as a path, rotated deg around slide centre (keeps rotation in the geometry)."""
    pts = []
    corners = [(x + w - rad, y + rad, -90), (x + w - rad, y + h - rad, 0), (x + rad, y + h - rad, 90), (x + rad, y + rad, 180)]
    for ccx, ccy, start in corners:
        for k in range(0, 91, 15 if rad else 90):
            a = math.radians(start + k)
            pts.append(rot_pt(ccx + rad * math.cos(a), ccy + rad * math.sin(a), deg))
    return poly(pts)


slides = []


def slide(num, name, svg, texts, bg=BG, cap=CAP):
    slides.append(f'''
<div class="slide" data-canvas-width="{W}" data-canvas-height="{H}" style="background:{bg};">
<svg class="art" width="{W}" height="{H}" viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg">{svg}</svg>
{texts}
<p class="cap" style="color:{cap};">{num:02d} — {name}</p>
</div>''')


# 01 Classic round rubber stamp
red = "#B3262D"
slide(1, "Classic rubber stamp",
      f'''<circle cx="{CX}" cy="{CY}" r="360" fill="none" stroke="{red}" stroke-width="16"/>
<circle cx="{CX}" cy="{CY}" r="336" fill="none" stroke="{red}" stroke-width="5"/>
<circle cx="{CX}" cy="{CY}" r="218" fill="none" stroke="{red}" stroke-width="5"/>
{clock(CX, CY, 150, red)}''',
      arc_text(CX, CY, 278, "CLOCKED OUT", 76, red, 10) + arc_text(CX, CY, 290, "★  OFF THE CLOCK  ★", 38, red, 7, "bottom"))

# 02 Time-clock card imprint (tilted -4°)
purple, tilt = "#4E3A86", -4
slide(2, "Time-clock imprint",
      f'''<path d="{rrect_path(130, 320, 820, 440, 0, tilt)}" fill="none" stroke="{purple}" stroke-width="10"/>
<path d="{rrect_path(148, 338, 784, 404, 0, tilt)}" fill="none" stroke="{purple}" stroke-width="3"/>
<path d="M {f(rot_pt(190, 446, tilt)[0])} {f(rot_pt(190, 446, tilt)[1])} L {f(rot_pt(890, 446, tilt)[0])} {f(rot_pt(890, 446, tilt)[1])}" stroke="{purple}" stroke-width="3" stroke-dasharray="10 8" fill="none"/>
<path d="M {f(rot_pt(190, 638, tilt)[0])} {f(rot_pt(190, 638, tilt)[1])} L {f(rot_pt(890, 638, tilt)[0])} {f(rot_pt(890, 638, tilt)[1])}" stroke="{purple}" stroke-width="3" stroke-dasharray="10 8" fill="none"/>''',
      T(CX, 400, "TIME CARD · NO. 1700", COUR, 34, purple, 700, 6, tilt)
      + T(CX, 540, "CLOCKED OUT", TGC, 132, purple, 800, 4, tilt)
      + T(CX, 690, "OUT ▸ 17:00 · FRI", COUR, 44, purple, 700, 4, tilt))

# 03 Postmark with cancellation waves
black = "#1E1E1E"
pcx = 400
waves = "".join(
    f'<path d="M {" L ".join(f"{f(610 + x)} {f(420 + i * 48 + 14 * math.sin(x / 38))}" for x in range(0, 361, 18))}" '
    f'fill="none" stroke="{black}" stroke-width="7" stroke-linecap="round"/>' for i in range(6))
slide(3, "Postmark",
      f'''<circle cx="{pcx}" cy="{CY}" r="240" fill="none" stroke="{black}" stroke-width="10"/>
<circle cx="{pcx}" cy="{CY}" r="128" fill="none" stroke="{black}" stroke-width="4"/>{waves}''',
      arc_text(pcx, CY, 184, "CLOCKED OUT", 58, black, 8) + arc_text(pcx, CY, 186, "AFTER HOURS DEPT.", 32, black, 5, "bottom")
      + T(pcx, 520, "5:00", ROCK, 86, black, 700, 0, width=300) + T(pcx, 586, "P.M.", FUT, 30, black, 700, 8, width=300))

# 04 Retro 70s scalloped badge
orange, brown, cream = "#E0612B", "#4A2A17", "#F6E7C8"
slide(4, "Retro scalloped badge",
      f'''<path d="{scallop(CX, CY, 360, 22, 16)}" fill="{orange}"/>
<circle cx="{CX}" cy="{CY}" r="300" fill="{cream}"/>
<circle cx="{CX}" cy="{CY}" r="282" fill="none" stroke="{brown}" stroke-width="6"/>
{clock(CX, 340, 40, brown, stroke=6, hand_w=5, ticks=False)}''',
      T(CX, 470, "Clocked", COOP, 150, brown) + T(CX, 610, "Out", COOP, 150, orange)
      + T(CX, 722, "— EST. 2026 —", FUT, 30, brown, 700, 10), bg="#FBF4E6")

# 05 Bold "APPROVED"-style rectangle (tilted -9°)
tilt = -9
slide(5, "Bold rectangle stamp",
      f'''<path d="{rrect_path(150, 380, 780, 320, 18, tilt)}" fill="none" stroke="{red}" stroke-width="16"/>
<path d="{rrect_path(172, 402, 736, 276, 8, tilt)}" fill="none" stroke="{red}" stroke-width="4"/>''',
      T(CX, 530, "CLOCKED OUT", BEB, 164, red, 400, 6, tilt) + T(CX, 645, "NO OVERTIME · NO EXCEPTIONS", FUT, 24, red, 700, 8, tilt))

# 06 Oval with clock-as-O wordmark
navy = "#1F3A68"
slide(6, "Oval · clock as the O",
      f'''<ellipse cx="{CX}" cy="{CY}" rx="430" ry="250" fill="none" stroke="{navy}" stroke-width="14"/>
<ellipse cx="{CX}" cy="{CY}" rx="404" ry="226" fill="none" stroke="{navy}" stroke-width="4"/>
{clock(452, 496, 46, navy, stroke=12, hand_w=7, ticks=False)}''',
      T(398, 496, "CL", MOST, 128, navy, 900, 0, width=300, align="right")
      + T(506, 496, "CKED", MOST, 128, navy, 900, 0, width=400, align="left")
      + T(CX, 622, "OUT", MOST, 128, navy, 900, 20)
      + T(CX, 372, "SINCE 5 P.M.", FUT, 28, navy, 700, 12))

# 07 Industrial hexagon
yellow, ink = "#F2B705", "#161616"
stripes = "".join(f'<path d="{poly([(300 + i * 40 + 18, 684), (300 + i * 40 + 38, 684), (300 + i * 40 + 20, 730), (300 + i * 40, 730)])}" fill="{ink}"/>' for i in range(12))
slide(7, "Industrial hexagon",
      f'''<path d="{hexagon(CX, CY, 380)}" fill="{ink}"/>
<path d="{hexagon(CX, CY, 350)}" fill="none" stroke="{yellow}" stroke-width="6"/>
<rect x="300" y="684" width="480" height="46" fill="{yellow}"/>{stripes}''',
      T(CX, 398, "SHIFT ENDED", IND, 34, yellow, 900, 10) + T(CX, 494, "CLOCKED", IND, 132, yellow, 900)
      + T(CX, 614, "OUT", IND, 132, yellow, 900))

# 08 Passport / travel stamp (tilted 7°)
blue, tilt = "#2557A7", 7
c1, c2 = rot_pt(300, 422, tilt), rot_pt(780, 422, tilt)
l1, l2 = rot_pt(270, 590, tilt), rot_pt(810, 590, tilt)
slide(8, "Passport stamp",
      f'''<path d="{rrect_path(170, 330, 740, 420, 210, tilt)}" fill="none" stroke="{blue}" stroke-width="12"/>
<path d="{rrect_path(192, 352, 696, 376, 188, tilt)}" fill="none" stroke="{blue}" stroke-width="3"/>
<path d="M {f(l1[0])} {f(l1[1])} L {f(l2[0])} {f(l2[1])}" stroke="{blue}" stroke-width="4" fill="none"/>
{clock(c1[0], c1[1], 26, blue, stroke=5, hand_w=4, ticks=False)}{clock(c2[0], c2[1], 26, blue, stroke=5, hand_w=4, ticks=False)}''',
      T(CX, 420, "DEPARTED", CLAR, 34, blue, 700, 10, tilt) + T(CX, 522, "CLOCKED OUT", CLAR, 86, blue, 700, 0, tilt)
      + T(CX, 636, "24 NOV 2026 · 17:00", COUR, 40, blue, 700, 6, tilt))

# 09 CO monogram seal
slide(9, "CO monogram seal",
      f'''<circle cx="{CX}" cy="{CY}" r="372" fill="none" stroke="{black}" stroke-width="10"/>
<circle cx="{CX}" cy="{CY}" r="290" fill="none" stroke="{black}" stroke-width="4"/>
{clock(632, 548, 92, black, stroke=22, hand_w=12, ticks=False)}''',
      arc_text(CX, CY, 331, "CLOCKED OUT · CLOCKED OUT · CLOCKED OUT · ", 40, black, 0, fill_circle=True)
      + T(470, 552, "C", FUT, 330, black, 700, 0, width=300))

# 10 Ticket stub (tilted -3°)
green, tilt = "#1F6B4A", -3
tick_pts = [(140, 340), (940, 340), (940, 470)]
tick_pts += [(940 - 70 * math.sin(math.radians(a)), 540 - 70 * math.cos(math.radians(a))) for a in range(0, 181, 15)]
tick_pts += [(940, 610), (940, 740), (140, 740), (140, 610)]
tick_pts += [(140 + 70 * math.sin(math.radians(a)), 540 + 70 * math.cos(math.radians(a))) for a in range(0, 181, 15)]
tick_pts += [(140, 470)]
holes = "".join(f'<circle cx="{f(rot_pt(760, y, tilt)[0])}" cy="{f(rot_pt(760, y, tilt)[1])}" r="5" fill="{green}"/>' for y in range(372, 720, 22))
slide(10, "Ticket stub",
      f'''<path d="{poly([rot_pt(x, y, tilt) for x, y in tick_pts])}" fill="none" stroke="{green}" stroke-width="10"/>{holes}''',
      T(450, 418, "ADMIT ONE · TO FREEDOM", FUT, 30, green, 700, 10, tilt, width=620)
      + T(450, 528, "CLOCKED OUT", FUTC, 112, green, 800, 2, tilt, width=620)
      + T(450, 646, "VALID AFTER 5:00 PM", COUR, 34, green, 700, 4, tilt, width=620)
      + T(*rot_pt(852, 540, tilt), "Nº 1700", COUR, 40, green, 700, 6, tilt - 90, width=340, pivot=False))

# 11 After-hours script seal (dark)
cream2, gold = "#F3E6C8", "#E8B04A"
slide(11, "After-hours script seal",
      f'''<circle cx="{CX}" cy="{CY}" r="380" fill="none" stroke="{cream2}" stroke-width="8"/>
<circle cx="{CX}" cy="{CY}" r="250" fill="none" stroke="{cream2}" stroke-width="3"/>
<path d="M 540 360 A 44 44 0 1 0 580 422 A 34 34 0 1 1 540 360 Z" fill="{gold}"/>''',
      arc_text(CX, CY, 316, "AFTER HOURS CLUB", 50, cream2, 12) + arc_text(CX, CY, 314, "EST · MMXXVI", 40, cream2, 12, "bottom")
      + T(CX, 560, "Clocked Out", LUST, 150, gold)
      + "".join(T(x, y, "★", FUT, s, gold, 400, 0, width=60) for x, y, s in [(330, 410, 26), (760, 400, 20), (720, 680, 24), (360, 670, 18)]),
      bg="#1B1F33", cap="#9A9AB5")

# 12 Wax seal
wax, wax_dark, wax_hi = "#A31F2A", "#6E1219", "#C8424C"
slide(12, "Wax seal",
      f'''<defs><radialGradient id="waxg" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#C33641"/><stop offset="1" stop-color="#7E1720"/></radialGradient></defs>
<path d="{blob(CX, CY, 360, 7)}" fill="url(#waxg)"/>
<circle cx="{CX}" cy="{CY}" r="300" fill="{wax_dark}" opacity="0.35"/>
<circle cx="{CX}" cy="{CY}" r="292" fill="{wax}" stroke="{wax_hi}" stroke-width="4"/>
<circle cx="{CX}" cy="{CY}" r="196" fill="none" stroke="{wax_dark}" stroke-width="5"/>''',
      arc_text(CX, CY, 244, "CLOCKED OUT", 50, wax_dark, 12) + arc_text(CX, CY, 246, "SEALED AT FIVE", 32, wax_dark, 9, "bottom")
      + T(CX + 3, 537, "CO", CLAR, 200, wax_hi, 700) + T(CX, 540, "CO", CLAR, 200, wax_dark, 700))

html = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="hz:slide-selector" content=".slide">
<title>Clocked Out Stamps</title>
<link rel="stylesheet" href="https://use.typekit.net/mri6qne.css">
<style>
html,body{{margin:0;padding:0;background:#d9d2c5;}}
.slide{{position:relative;width:{W}px;height:{H}px;overflow:hidden;margin:0 auto 40px;}}
.slide .art{{position:absolute;left:0;top:0;width:{W}px;height:{H}px;}}
.slide .t{{position:absolute;margin:0;white-space:nowrap;box-sizing:border-box;transform-origin:50% 50%;}}
.slide .a{{font-family:futura-pt;font-weight:700;text-align:center;}}
.slide .cap{{position:absolute;left:56px;bottom:40px;margin:0;font-family:futura-pt,sans-serif;font-weight:500;font-size:24px;letter-spacing:3px;text-transform:uppercase;}}
</style>
</head>
<body>
{"".join(slides)}
</body>
</html>'''

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "clocked-out-stamps.html")
open(out, "w").write(html)
print("wrote", out, len(html), "bytes")
