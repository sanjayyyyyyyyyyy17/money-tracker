"""Draws the display font. Run with fonttools, skia-pathops and brotli.

Every letter is built from pen strokes with flat, blade-cut ends. Where two
strokes meet, a 45 degree nick is cut, the same shape as the logo's notches.
"""

import math
import sys
from pathlib import Path

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.basePen import BasePen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.ttLib import TTFont

FAMILY = "Hazel Notch"
UPM, CAP, XH, ASC, DESC = 1000, 700, 512, 740, -200
V, H = 112, 92      # stroke weight: upright, level
OV = 10             # overshoot of round shapes
K = 0.60            # squarer than a circle (0.5523)


def width_at(nx, ny):
    return math.hypot(V * nx, H * ny)


def bez(p, t):
    a, b, c, d = p
    u = 1 - t
    return tuple(u**3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i]
                 + t**3 * d[i] for i in (0, 1))


def dbez(p, t):
    a, b, c, d = p
    u = 1 - t
    return tuple(3 * u * u * (b[i] - a[i]) + 6 * u * t * (c[i] - b[i])
                 + 3 * t * t * (d[i] - c[i]) for i in (0, 1))


def unit(v):
    n = math.hypot(*v)
    return (v[0] / n, v[1] / n)


def fit(points, t0, t1):
    """One cubic through the end points with the given end directions."""
    p0, p3 = points[0], points[-1]
    acc = [0.0]
    for a, b in zip(points, points[1:]):
        acc.append(acc[-1] + math.dist(a, b))
    ts = [x / acc[-1] for x in acc]
    a = b = acc[-1] / 3
    for _ in range(12):
        c11 = c12 = c22 = x1 = x2 = 0.0
        for q, t in zip(points, ts):
            u = 1 - t
            b0, b1, b2, b3 = u**3, 3*u*u*t, 3*u*t*t, t**3
            a1 = (t0[0] * b1, t0[1] * b1)
            a2 = (-t1[0] * b2, -t1[1] * b2)
            r = tuple(q[i] - (b0 + b1) * p0[i] - (b2 + b3) * p3[i]
                      for i in (0, 1))
            c11 += a1[0]**2 + a1[1]**2
            c12 += a1[0]*a2[0] + a1[1]*a2[1]
            c22 += a2[0]**2 + a2[1]**2
            x1 += r[0]*a1[0] + r[1]*a1[1]
            x2 += r[0]*a2[0] + r[1]*a2[1]
        det = c11 * c22 - c12 * c12
        if abs(det) < 1e-9:
            break
        a, b = (x1*c22 - x2*c12) / det, (c11*x2 - c12*x1) / det
        a, b = max(a, 1), max(b, 1)
        cur = (p0, (p0[0]+a*t0[0], p0[1]+a*t0[1]),
               (p3[0]-b*t1[0], p3[1]-b*t1[1]), p3)
        new = []
        for q, t in zip(points, ts):
            e, d = bez(cur, t), dbez(cur, t)
            den = d[0]**2 + d[1]**2 or 1
            new.append(min(1, max(0, t - ((e[0]-q[0])*d[0]
                                          + (e[1]-q[1])*d[1]) / den)))
        ts = [0.0] + new[1:-1] + [1.0]
    return ((p0[0]+a*t0[0], p0[1]+a*t0[1]),
            (p3[0]-b*t1[0], p3[1]-b*t1[1]), p3)


class Glyph:
    def __init__(self):
        self.path = pathops.Path()

    def _op(self, other, op):
        self.path = pathops.op(self.path, other, op, fix_winding=True)
        return self

    def add(self, p):
        return self._op(p, pathops.PathOp.UNION)

    def cut(self, p):
        return self._op(p, pathops.PathOp.DIFFERENCE)

    def clip(self, x0, y0, x1, y1):
        return self._op(rect(x0, y0, x1, y1), pathops.PathOp.INTERSECTION)


def poly(*pts):
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo(pts[0])
    for q in pts[1:]:
        pen.lineTo(q)
    pen.closePath()
    return p


def rect(x0, y0, x1, y1):
    return poly((x0, y0), (x1, y0), (x1, y1), (x0, y1))


def oval(x0, y0, x1, y1, k=K):
    cx, cy, rx, ry = (x0+x1)/2, (y0+y1)/2, (x1-x0)/2, (y1-y0)/2
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo((x1, cy))
    pen.curveTo((x1, cy+k*ry), (cx+k*rx, y1), (cx, y1))
    pen.curveTo((cx-k*rx, y1), (x0, cy+k*ry), (x0, cy))
    pen.curveTo((x0, cy-k*ry), (cx-k*rx, y0), (cx, y0))
    pen.curveTo((cx+k*rx, y0), (x1, cy-k*ry), (x1, cy))
    pen.closePath()
    return p


def stroke(*segs, w=None):
    """Expand joined cubic segments of a centre line into an outline."""
    w = w or width_at
    left, right = [], []
    n = 40
    for s in segs:
        lp, rp = [], []
        for i in range(n + 1):
            t = min(max(i / n, 1e-4), 1 - 1e-4)
            x, y = bez(s, i / n)
            dx, dy = unit(dbez(s, t))
            nx, ny = -dy, dx
            h = w(nx, ny) / 2
            lp.append((x + nx*h, y + ny*h))
            rp.append((x - nx*h, y - ny*h))
        left.append(lp)
        right.append(rp)
    p = pathops.Path()
    pen = p.getPen()

    def ends(q):
        return (unit((q[1][0]-q[0][0], q[1][1]-q[0][1])),
                unit((q[-1][0]-q[-2][0], q[-1][1]-q[-2][1])))
    pen.moveTo(left[0][0])
    for q in left:
        pen.curveTo(*fit(q, *ends(q)))
    pen.lineTo(right[-1][-1])
    for q in reversed(right):
        q = q[::-1]
        pen.curveTo(*fit(q, *ends(q)))
    pen.closePath()
    return p


def qtr(x0, y0, x1, y1, first, k=K):
    """Quarter bend from (x0,y0) to (x1,y1); first is 'h' or 'v'."""
    if first == "h":
        return ((x0, y0), (x0+k*(x1-x0), y0), (x1, y1-k*(y1-y0)), (x1, y1))
    return ((x0, y0), (x0, y0+k*(y1-y0)), (x1-k*(x1-x0), y1), (x1, y1))


def cut45(x0, y0, x1, y1, bl=0, br=0, tr=0, tl=0):
    """A box whose corners are sliced off at 45 degrees: the knife cut."""
    pts = []
    for x, y, c, sx, sy, first in ((x0, y0, bl, 1, 1, "y"),
                                   (x1, y0, br, -1, 1, "x"),
                                   (x1, y1, tr, -1, -1, "y"),
                                   (x0, y1, tl, 1, -1, "x")):
        if not c:
            pts.append((x, y))
        elif first == "y":
            pts += [(x, y + sy*c), (x + sx*c, y)]
        else:
            pts += [(x + sx*c, y), (x, y + sy*c)]
    return poly(*pts)


GLYPHS = {}


def glyph(char, adv):
    def wrap(fn):
        g = Glyph()
        fn(g)
        GLYPHS[char] = (g, adv)
        return fn
    return wrap


def ring(g, x0, y0, x1, y1, c, v=V, h=H):
    g.add(oval(x0, y0, x1, y1))
    g.cut(cut45(x0+v, y0+h, x1-v, y1-h, c, c, c, c))


T = XH + OV          # top of round lowercase
JOIN = 26            # small knife cut where straight strokes meet


@glyph("H", 712)
def _(g):
    g.add(rect(72, 0, 640, CAP))
    g.cut(cut45(72+V, -9, 640-V, 308, 0, 0, JOIN, JOIN))
    g.cut(cut45(72+V, 308+H, 640-V, CAP+9, JOIN, JOIN))


@glyph("O", 768)
def _(g):
    ring(g, 42, -OV, 726, CAP+OV, 132)


@glyph("o", 578)
def _(g):
    ring(g, 36, -OV, 542, T, 84)


@glyph("zero", 612)
def _(g):
    ring(g, 40, -OV, 572, CAP+OV, 104)


def arch(g, x0, x1, lean=0):
    """Outer curve of n, m, h, r springing from the stem at x0."""
    a = x0 + V - 34
    p = pathops.Path()
    pen = p.getPen()
    r = 330
    pen.moveTo((a, 0))
    pen.lineTo((a, r))
    m = (a + x1) / 2 + 12
    pen.curveTo((a, r+K*(T-r)), (m-K*(m-a), T), (m, T))
    pen.curveTo((m+K*(x1-m), T), (x1, r-20+K*(T-r+20)), (x1, r-20))
    pen.lineTo((x1, 0))
    pen.closePath()
    g.add(p)


@glyph("n", 572)
def _(g):
    x0, x1 = 60, 512
    arch(g, x0, x1)
    g.cut(cut45(x0+V, -9, x1-V, T-H, 0, 0, 72, 72))
    g.add(rect(x0, 0, x0+V, XH))


@glyph("a", 536)
def _(g):
    x1 = 476
    i = x1 - V
    g.add(oval(50, 130, x1, T)).add(rect(i, 0, x1, 330))
    g.cut(poly((i, 90), (i, 358), (i-72, T-H), (212, T-H), (184, 402),
               (-16, 602), (-60, 602), (-60, 90)))
    bowl = Glyph()
    bowl.add(oval(34, -OV, 364, 316)).add(rect(200, -OV, i+4, 316))
    bowl.cut(cut45(34+V-4, 74, i, 236, 50, 60, 0, 50))
    bowl.cut(poly((i-78, -OV-9), (i+5, -OV-9), (i+5, 64)))
    g.add(bowl.path)


@glyph("e", 552)
def _(g):
    x0, x1 = 36, 520
    g.add(oval(x0, -OV, x1, T))
    g.cut(cut45(x0+V, 294, x1-V, T-H, 0, 0, 76, 76))
    g.cut(poly((x0+V, 216), (x0+V, 162), (x0+V+80, H-OV), (364, H-OV),
               (394, 112), (614, -108), (700, -108), (700, 216)))


@glyph("s", 478)
def _(g):
    cx, cy = 239, XH / 2
    half = Glyph()
    half.add(oval(40, cy-47, 446, T))
    half.cut(poly((cx, cy-200), (cx, cy+47), (200, cy+47), (152, cy+95),
                  (152, T-H-46), (198, T-H), (318, T-H), (344, T-H-26),
                  (544, T+148), (900, T+148), (900, cy-200)))
    g.add(half.path)
    g.add(half.path.transform(-1, 0, 0, -1, 2*cx, 2*cy))


@glyph("one", 430)
def _(g):
    x1 = 334
    i = x1 - V
    g.add(rect(i, 0, x1, CAP))
    g.add(poly((i+9, CAP), (i, CAP), (56, CAP-166), (56, CAP-296),
               (i, CAP-130), (i+9, CAP-130)))


@glyph("two", 580)
def _(g):
    x0, x1 = 48, 526
    top = CAP + OV
    i = x1 - V
    g.add(oval(x0, 270, x1, top))
    g.cut(poly((i, 200), (i, top-H-92), (i-92, top-H), (236, top-H),
               (204, top-H-32), (4, top+76), (-60, top+76), (-60, 200)))
    g.cut(rect(0, 200, 700, 332))
    g.add(poly((i, 520), (i, 436), (50, H), (50, 0), (208, H),
               (462, 330), (500, 388), (x1-8, 450)))
    g.add(rect(50, 0, 538, H))


@glyph("M", 812)
def _(g):
    x0, x1, m = 72, 740, 406
    g.add(rect(x0, 0, x1, CAP))
    d = m - x0 - 96
    g.cut(poly((x0+96, CAP+9), (x0+96, CAP), (m, CAP-d), (x1-96, CAP),
               (x1-96, CAP+9)))
    y = CAP - 96 - 62
    g.cut(poly((x0+V, -9), (x0+V, y), (m, y-(m-x0-V)), (x1-V, y),
               (x1-V, -9)))


@glyph("t", 376)
def _(g):
    x0 = 92
    g.add(poly((x0, 420), (x0+V, 420), (x0+V, 660), (x0, 660-V+30)))
    g.add(rect(24, XH-84, 340, XH))
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo((x0, 440))
    pen.lineTo((x0, 170))
    pen.curveTo((x0, 50), (150, -OV), (262, -OV))
    pen.curveTo((300, -OV), (326, -4), (348, 8))
    pen.lineTo((348, H))
    pen.lineTo((x0+V+44, H-10))
    pen.lineTo((x0+V, H+34))
    pen.lineTo((x0+V, 440))
    pen.closePath()
    g.add(p)


@glyph("r", 372)
def _(g):
    x0, i = 60, 60 + V
    arch(g, x0, 520)
    g.cut(poly((i, -9), (i, T-H-72), (i+72, T-H), (700, T-H), (700, -9)))
    g.cut(rect(362, -9, 700, 700))
    g.add(rect(x0, 0, i, XH))


@glyph("c", 486)
def _(g):
    x0, x1 = 36, 520
    b, t = H - OV, T - H
    g.add(oval(x0, -OV, x1, T))
    g.cut(poly((x0+V, b+80), (x0+V+80, b), (364, b), (394, b+30),
               (614, b-190), (700, b-190), (700, t+190), (614, t+190),
               (394, t-30), (364, t), (x0+V+80, t), (x0+V, t-80)))


@glyph("k", 548)
def _(g):
    x0 = 60
    g.add(rect(x0, 0, x0+V, ASC))
    g.add(poly((x0+V, 160), (x0+V, 304), (382, XH), (532, XH)))
    g.add(poly((258, 246), (340, 328), (548, 0), (410, 0)))


@glyph("y", 528)
def _(g):
    g.add(poly((10, XH), (130, XH), (264, 145), (204, -20)))
    g.add(poly((398, XH), (518, XH), (262, -190), (58, -190), (58, -98),
               (175.5, -98)))


def turned(g, cx, cy):
    """The glyph's outline rotated half a turn about a point."""
    return g.path.transform(-1, 0, 0, -1, 2*cx, 2*cy)


def flipped(g, cx):
    """The glyph's outline mirrored left to right."""
    return g.path.transform(-1, 0, 0, 1, 2*cx, 0)


@glyph("three", 576)
def _(g):
    g.add(oval(60, 316, 500, CAP+OV))
    g.cut(poly((388, 468), (388, 544), (314, 618), (232, 618), (200, 586),
               (0, 786), (-60, 786), (-60, 300), (200, 300), (200, 408),
               (328, 408)))
    low = Glyph()
    low.add(oval(44, -OV, 528, 402))
    low.cut(poly((416, 160), (416, 232), (338, 310), (200, 310), (200, 420),
                 (-60, 420), (-60, -84), (-14, -84), (186, 116), (220, 82),
                 (338, 82)))
    g.add(low.path)


@glyph("four", 584)
def _(g):
    g.add(poly((322, CAP), (452, CAP), (452, 0), (340, 0), (340, 140),
               (36, 140), (36, 232)))
    g.add(rect(440, 140, 552, 232))
    g.cut(poly((159, 232), (340, 232), (340, 528)))


@glyph("five", 580)
def _(g):
    g.add(oval(40, -OV, 528, 444))
    g.cut(poly((416, 162), (416, 272), (336, 352), (204, 352), (204, 312),
               (-60, 312), (-60, -84), (-14, -84), (186, 116), (220, 82),
               (336, 82)))
    g.cut(rect(-60, 300, 92, 600))
    g.add(rect(92, 312, 204, CAP)).add(rect(92, 608, 494, CAP))


def six(g):
    g.add(oval(40, -268, 546, CAP+OV))  # widest level with the bowl
    g.cut(poly((152, 220), (152, 514), (256, 618), (360, 618), (392, 586),
               (592, 786), (700, 786), (700, -290), (-60, -290), (-60, 220)))
    bowl = Glyph()
    ring(bowl, 40, -OV, 546, 452, 80)
    g.add(bowl.path)


@glyph("six", 586)
def _(g):
    six(g)


@glyph("nine", 586)
def _(g):
    h = Glyph()
    six(h)
    g.add(turned(h, 293, 350))


@glyph("seven", 536)
def _(g):
    g.add(poly((32, CAP), (512, CAP), (512, 600), (254, 0), (130, 0),
               (380, 608), (32, 608)))


@glyph("eight", 584)
def _(g):
    g.add(oval(72, 310, 512, CAP+OV)).add(oval(40, -OV, 544, 402))
    g.cut(cut45(184, 402, 400, 618, 60, 60, 66, 66))
    g.cut(cut45(152, 82, 432, 310, 74, 74, 66, 66))


@glyph("\u20b9", 580)
def _(g):
    g.add(oval(96, 296, 452, CAP)).add(rect(40, 296, 274, CAP))
    g.cut(cut45(-20, 378, 340, 618, 0, 72, 72, 0))
    g.add(rect(40, 618, 540, CAP)).add(rect(40, 462, 540, 540))
    g.add(poly((92, 330), (232, 330), (500, 0), (352, 0), (92, 318)))


@glyph(",", 228)
def _(g):
    g.add(poly((58, V), (170, V), (170, 8), (104, -128), (26, -128),
               (74, 0), (58, 0)))


@glyph(".", 228)
def _(g):
    g.add(rect(58, 0, 170, V))


@glyph("\u2019", 220)
def _(g):
    g.add(poly((54, ASC), (166, ASC), (166, 636), (110, 520), (32, 520),
               (74, 628), (54, 628)))


def bowl_right(g):
    g.add(oval(104, -OV, 552, T))
    g.cut(cut45(172, H-OV, 552-V, T-H, 64, 78, 78, 64))


@glyph("b", 588)
def _(g):
    bowl_right(g)
    g.add(rect(60, 0, 172, ASC))


@glyph("d", 588)
def _(g):
    h = Glyph()
    bowl_right(h)
    h.add(rect(60, 0, 172, ASC))
    g.add(flipped(h, 294))


@glyph("p", 588)
def _(g):
    bowl_right(g)
    g.add(rect(60, DESC, 172, XH))


@glyph("g", 588)
def _(g):
    h = Glyph()
    bowl_right(h)
    g.add(oval(60, -214, 528, 150))
    g.cut(poly((416, 200), (416, -66), (356, -126), (200, -126), (170, -96),
               (-30, -296), (-100, -296), (-100, 200)))
    g.cut(rect(-100, -20, 700, 300))
    g.add(flipped(h, 294)).add(rect(416, -30, 528, XH))


@glyph("h", 572)
def _(g):
    arch(g, 60, 512)
    g.cut(cut45(172, -9, 512-V, T-H, 0, 0, 72, 72))
    g.add(rect(60, 0, 172, ASC))


@glyph("i", 232)
def _(g):
    g.add(rect(60, 0, 172, XH))
    g.add(poly((116, 582), (196, 662), (116, 742), (36, 662)))


@glyph("l", 232)
def _(g):
    g.add(rect(60, 0, 172, ASC))


@glyph("m", 832)
def _(g):
    arch(g, 60, 472)
    arch(g, 360, 772)
    for x in (172, 472):
        g.cut(cut45(x, -9, x+188, T-H, 0, 0, 58, 58))
    g.add(rect(60, 0, 172, XH))


@glyph("u", 572)
def _(g):
    h = Glyph()
    arch(h, 60, 512)
    h.cut(cut45(172, -9, 512-V, T-H, 0, 0, 72, 72))
    h.add(rect(60, 0, 172, XH))
    g.add(turned(h, 286, 256))


@glyph("v", 516)
def _(g):
    g.add(poly((10, XH), (132, XH), (258, 148), (384, XH), (506, XH),
               (316, 0), (200, 0)))


@glyph("w", 754)
def _(g):
    g.add(poly((10, XH), (126, XH), (222, 160), (322, XH), (432, XH),
               (532, 160), (628, XH), (744, XH), (590, 0), (476, 0),
               (377, 344), (278, 0), (164, 0)))


@glyph("f", 356)
def _(g):
    p = pathops.Path()
    pen = p.getPen()
    pen.moveTo((92, 0))
    pen.lineTo((92, 570))
    pen.curveTo((92, 690), (150, 750), (262, 750))
    pen.curveTo((300, 750), (324, 745), (346, 736))
    pen.lineTo((346, 656))
    pen.lineTo((250, 656))
    pen.lineTo((204, 610))
    pen.lineTo((204, 0))
    pen.closePath()
    g.add(p).add(rect(24, XH-84, 336, XH))


@glyph("A", 676)
def _(g):
    g.add(poly((16, 0), (138, 0), (338, 570), (538, 0), (660, 0),
               (408, CAP), (268, CAP)))
    g.add(rect(176, 156, 500, 246))


@glyph("C", 660)
def _(g):
    g.add(oval(42, -OV, 660, CAP+OV))
    g.cut(poly((154, 210), (282, 82), (470, 82), (508, 120), (728, -100),
               (820, -100), (820, 800), (728, 800), (508, 580), (470, 618),
               (282, 618), (154, 490)))


@glyph("D", 744)
def _(g):
    g.add(oval(72, 0, 702, CAP)).add(rect(72, 0, 390, CAP))
    g.cut(cut45(184, H, 590, CAP-H, JOIN, 132, 132, JOIN))


@glyph("F", 552)
def _(g):
    g.add(rect(72, 0, 520, CAP))
    g.cut(cut45(184, 404, 900, CAP-H, JOIN, 0, 0, JOIN))
    g.cut(cut45(184, -9, 900, 312, 0, 0, 0, JOIN))
    g.cut(rect(472, -9, 900, 500))


@glyph("J", 484)
def _(g):
    g.add(oval(20, -OV, 412, 420))
    g.cut(poly((300, 600), (300, 150), (232, 82), (180, 82), (150, 112),
               (-50, -88), (-100, -88), (-100, 600)))
    g.cut(rect(-100, 205, 700, 600))
    g.add(rect(300, 200, 412, CAP))


@glyph("N", 712)
def _(g):
    g.add(rect(72, 0, 640, CAP))
    g.cut(poly((190, 709), (190, CAP), (528, 180), (528, 709)))
    g.cut(poly((184, -9), (184, 520), (522, 0), (522, -9)))


@glyph("P", 612)
def _(g):
    g.add(oval(72, 262, 576, CAP)).add(rect(72, 262, 324, CAP))
    g.cut(cut45(184, 354, 464, CAP-H, JOIN, 82, 82, JOIN))
    g.add(rect(72, 0, 184, CAP))


@glyph("S", 600)
def _(g):
    cx, cy = 300, 350
    half = Glyph()
    half.add(oval(48, 303, 556, CAP+OV))
    half.cut(poly((cx, 100), (cx, 397), (232, 397), (160, 469), (160, 546),
                  (232, 618), (400, 618), (434, 584), (634, 784), (900, 784),
                  (900, 100)))
    g.add(half.path).add(turned(half, cx, cy))


@glyph("W", 928)
def _(g):
    g.add(poly((14, CAP), (136, CAP), (262, 188), (402, CAP), (526, CAP),
               (666, 188), (792, CAP), (914, CAP), (728, 0), (604, 0),
               (464, 512), (324, 0), (200, 0)))


@glyph("Y", 624)
def _(g):
    g.add(poly((10, CAP), (140, CAP), (312, 400), (484, CAP), (614, CAP),
               (368, 290), (368, 0), (256, 0), (256, 290)))


NAMES = {"0": "zero", "1": "one", "2": "two", "3": "three", "4": "four",
         "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine", "\u20b9": "uni20B9", ",": "comma",
         ".": "period", "\u2019": "quoteright"}


class QuadToCubic(BasePen):
    """BasePen raises quadratics to exact cubics for the CFF outline."""

    def __init__(self, out):
        super().__init__(None)
        self.out = out

    def _moveTo(self, p):
        self.out.moveTo(p)

    def _lineTo(self, p):
        self.out.lineTo(p)

    def _curveToOne(self, a, b, c):
        self.out.curveTo(a, b, c)

    def _closePath(self):
        self.out.closePath()


def build(out):
    extra = {}
    try:
        import letters  # the rest of the alphabet
        extra = letters.KERN
    except ImportError:
        pass
    cmap, metrics, charstrings = {32: "space"}, {}, {}
    pen = T2CharStringPen(230, None)
    charstrings["space"] = pen.getCharString()
    metrics["space"] = (230, 0)
    pen = T2CharStringPen(500, None)
    charstrings[".notdef"] = pen.getCharString()
    metrics[".notdef"] = (500, 0)
    for key, (g, adv) in GLYPHS.items():
        code = {v: k for k, v in NAMES.items()}.get(key, key)
        name = NAMES.get(key, key)
        cmap[ord(code)] = name
        pen = T2CharStringPen(adv, None)
        path = pathops.Path(g.path)
        path.convertConicsToQuads()
        path.draw(QuadToCubic(pen))
        charstrings[name] = pen.getCharString()
        metrics[name] = (adv, round(path.bounds[0]))
    order = [".notdef", "space"] + [n for n in charstrings
                                    if n not in (".notdef", "space")]
    fb = FontBuilder(UPM, isTTF=False)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    ps = FAMILY.replace(" ", "") + "-SemiBold"
    fb.setupCFF(ps, {"FullName": FAMILY + " SemiBold", "FamilyName": FAMILY},
                charstrings, {})
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=900, descent=-240)
    fb.setupNameTable({"familyName": FAMILY, "styleName": "Regular",
                       "uniqueFontIdentifier": ps + " 0.1",
                       "fullName": FAMILY, "psName": ps,
                       "version": "Version 0.100"})
    fb.setupOS2(sTypoAscender=900, sTypoDescender=-240, sTypoLineGap=0,
                usWinAscent=950, usWinDescent=260, sxHeight=XH,
                sCapHeight=CAP, usWeightClass=600)
    fb.setupPost()
    if extra:
        fb.addOpenTypeFeatures(extra)
    out.mkdir(parents=True, exist_ok=True)
    otf = out / "HazelNotch.otf"
    fb.save(otf)
    f = TTFont(otf)
    f.flavor = "woff2"
    f.save(out / "HazelNotch.woff2")
    print("built", len(GLYPHS), "glyphs")


if __name__ == "__main__":
    build(Path(sys.argv[1]) if len(sys.argv) > 1
          else Path(__file__).resolve().parent / "dist")
