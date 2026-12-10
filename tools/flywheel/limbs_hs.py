# Hard-surface layouts for each limb shell, built with hs.Shell. Angles are written for the left
# side (+ = outer) and mirrored with s. Module splits follow the main gaps: on the thigh the twist
# cut parts the hip piece from the strut; ports are the side-module sockets.
import math
from mathutils import Vector
import bpy
import fly
import hs
from hs import Shell, pw, _obj, _box
from mech6 import V, rod, ball, ring

def reg(s, lo_tab, hi_tab):
    """An angle range per height from two piecewise tables written for the left side."""
    if s > 0: return (lambda z: pw(lo_tab, z), lambda z: pw(hi_tab, z))
    return (lambda z: -pw(hi_tab, z), lambda z: -pw(lo_tab, z))

def lightbar(sh, pts, w, o0, o1):
    return _obj("hs_light", *sh._path(pts, w, -o0, o1), "hsLight")

# ---------------------------------------------------------------- thigh
def thigh(s, ob, TR, TB):
    S = Shell(ob, TR, TB)
    A = lambda a: s * a
    # the twist cut: one split right round the thigh, high on the inside, dipping across the front.
    # It parts the hip piece (above) from the thigh strut (below).
    loop = [(80, 6.5), (120, 6.6), (180, 6.75), (240, 6.6), (290, 7.45), (340, 6.7), (400, 6.45), (445, 6.5)]
    S.gap([(A(a), z) for a, z in loop])
    # front: a raised armour plate set into its own pocket, with a dark slot, a light bar, a port, marks
    lo, hi = reg(s, [(5.17, -30), (5.42, -50), (6.38, -50), (6.46, -40)], [(5.17, 40), (5.42, 58), (6.2, 60), (6.3, 46)])
    pl = S.panel(lo, hi, 5.17, 6.46, gap=0.02, depth=0.05, raise_=0.022)
    lo, hi = reg(s, [(5.42, -1), (5.52, -6), (6.08, -6), (6.18, -1)], [(5.42, 1), (5.52, 6), (6.08, 6), (6.18, 1)])
    S.pocket(lo, hi, 5.42, 6.18, depth=0.04, into=pl)
    lightbar(S, [(0, 5.55), (0, 5.8)], 0.026, -0.012, 0.0)
    S.port(A(36), 6.0, 0.075, depth=0.05)
    S.circle(A(-30), 5.62, 0.03, into=pl); S.circle(A(-30), 5.62, 0.012, w=0.01, into=pl)
    S.vent(A(22), A(44), 5.36, 5.56, 4, w=0.014, depth=0.03, into=pl)
    for a, z in ((-40, 5.35), (48, 5.35)): S.bolt(A(a), z, 0.038)
    # inner-front edge: a long recess with a piston in it, seen between the legs
    lo, hi = reg(s, [(5.3, -72), (5.4, -84), (6.32, -84), (6.42, -72)], [(5.3, -72), (5.4, -62), (6.32, -62), (6.42, -72)])
    S.pocket(lo, hi, 5.3, 6.42, depth=0.06)
    p0, p1 = S.p(A(-73), 5.44, -0.035), S.p(A(-73), 6.28, -0.035)
    rod(p0, p1, 0.014, "chrome"); rod(p0 + (p1 - p0) * 0.45, p1, 0.026, "hsGraph")
    for p in (p0, p1): ball(p, 0.028, "hsGraph")
    # outer, behind the IT band: a graphite sub-plate with a vent
    lo, hi = reg(s, [(5.3, 112), (5.4, 108), (6.2, 108), (6.36, 116)], [(5.3, 120), (5.4, 132), (6.2, 132), (6.36, 124)])
    gp = S.panel(lo, hi, 5.3, 6.36, gap=0.016, depth=0.045, raise_=0.006, m="hsGraph")
    S.vent(A(114), A(128), 5.5, 6.0, 5, w=0.014, depth=0.03, into=gp)
    # hamstrings as ribs: rounded flutes across the back, a soft U at the bottom
    S.flutes(A(140), A(220), lambda a: 5.36 + 0.16 * ((abs(a) - 180) / 40) ** 2, 6.42, 12, w=0.04, depth=0.02)
    # above the knee: a dark recessed band right round, the knee section's own part
    S.pocket(lambda z: -179, lambda z: 179, 4.98, 5.07, depth=0.03)
    # a chrome line from the port down round the outside into the knee
    S.pipe([(A(36), 6.0, 0.0), (A(44), 5.9, 0.03), (A(62), 5.55, 0.035), (A(72), 5.15, 0.035), (A(74), 4.9, 0.0)], r=0.013, clamps=(2,))
    # under the hip hub: a panel line, two bolts, a light dash
    S.gap([(A(104), 7.12), (A(150), 7.2)], w=0.018, depth=0.04)
    S.bolt(A(112), 7.02, 0.032); S.bolt(A(142), 7.08, 0.032)
    S.slot([(A(120), 7.0), (A(134), 7.02)], w=0.018)
    S.circle(A(100), 6.86, 0.035)
    for a in (138, 222): S.bolt(A(a), 6.8, 0.036)
    # upper front, over the hip: a grille of short slots and a light dash
    S.vent(A(-52), A(-34), 7.28, 7.52, 4, w=0.016, depth=0.03)
    S.slot([(A(-30), 7.62), (A(-12), 7.55)], w=0.02)
    S.finish(); return S

# ---------------------------------------------------------------- calf
def calf(s, ob, SR, CB, zb, zk):
    S = Shell(ob, SR, CB)
    A = lambda a: s * a
    # chevron under the knee, running round to the sides
    S.gap([(A(-88), zk - 0.42), (A(-45), zk - 0.32), (0, zk - 0.8), (A(45), zk - 0.32), (A(88), zk - 0.42)], w=0.02, depth=0.04)
    # shin plate: a raised shield down the front, set in its own pocket, a dark slot and light in it
    lo, hi = reg(s, [(zb + 0.72, -12), (zb + 0.95, -30), (zk - 1.14, -32), (zk - 0.98, -18)],
                    [(zb + 0.72, 12), (zb + 0.95, 30), (zk - 1.14, 32), (zk - 0.98, 18)])
    pl = S.panel(lo, hi, zb + 0.72, zk - 0.98, gap=0.018, depth=0.045, raise_=0.018)
    z0, z1 = zb + 1.0, zk - 1.3
    lo, hi = reg(s, [(z0, -1), (z0 + 0.08, -6), (z1 - 0.08, -6), (z1, -1)], [(z0, 1), (z0 + 0.08, 6), (z1 - 0.08, 6), (z1, 1)])
    S.pocket(lo, hi, z0, z1, depth=0.04, into=pl)
    lightbar(S, [(0, z0 + 0.12), (0, z0 + 0.36)], 0.024, -0.01, 0.002)
    S.circle(0, z1 + 0.16, 0.028, into=pl)
    # the calf heads as ribs, bolts at their tops
    S.flutes(A(132), A(228), lambda a: zb + 1.45 + 0.25 * ((abs(a) - 180) / 48) ** 2, zk - 0.62, 11, w=0.032, depth=0.016)
    for a in (140, 220): S.bolt(A(a), zk - 0.52, 0.03)
    # Achilles: a recess low at the back with a piston in it
    lo, hi = reg(s, [(zb + 0.7, 180), (zb + 0.78, 171), (zb + 1.28, 171), (zb + 1.36, 180)], [(zb + 0.7, 180), (zb + 0.78, 189), (zb + 1.28, 189), (zb + 1.36, 180)])
    S.pocket(lo, hi, zb + 0.7, zb + 1.36, depth=0.05)
    p0, p1 = S.p(180, zb + 0.82, -0.03), S.p(180, zb + 1.24, -0.03)
    rod(p0, p1, 0.011, "chrome"); rod(p0 + (p1 - p0) * 0.5, p1, 0.02, "hsGraph")
    # ankle split: the cuff section is its own part
    S.gap([(A(a), zb + 0.62 + 0.05 * math.cos(math.radians(a))) for a in range(0, 375, 15)], w=0.02, depth=0.04)
    # outer: a port high up, a graphite sub-plate with a vent below it, a chrome line down the back edge
    S.port(A(84), zk - 0.78, 0.065, depth=0.04)
    lo, hi = reg(s, [(zb + 0.85, 82), (zb + 0.95, 76), (zb + 1.65, 76), (zb + 1.78, 84)], [(zb + 0.85, 100), (zb + 0.95, 108), (zb + 1.65, 108), (zb + 1.78, 100)])
    gp = S.panel(lo, hi, zb + 0.85, zb + 1.78, gap=0.014, depth=0.04, raise_=0.006, m="hsGraph")
    S.vent(A(82), A(102), zb + 1.05, zb + 1.5, 5, w=0.013, depth=0.03, into=gp)
    S.pipe([(A(92), zk - 0.86, 0.0), (A(104), zk - 0.95, 0.028), (A(118), zb + 1.7, 0.03), (A(120), zb + 1.0, 0.03), (A(124), zb + 0.68, 0.0)], r=0.012, clamps=(2, 3))
    # inner: a vertical light dash and a ring mark
    S.slot([(A(-96), zb + 1.45), (A(-96), zb + 1.8)], w=0.02)
    S.circle(A(-96), zb + 1.95, 0.03)
    for a, z in ((-60, zk - 0.6), (60, zk - 0.6)): S.bolt(A(a), z, 0.03)
    S.finish(); return S

# ---------------------------------------------------------------- foot
def foot(s, ob, a, toe):
    """The foot is a loft, not a rows shell: planar gap rings across it, a front slot with a light."""
    a = Vector(a) - V(0, 0, 0.12); toe = Vector(toe); ax = (toe - a).normalized()
    fwd = V(0, -1, 0); fwd = (fwd - ax * ax.dot(fwd)).normalized(); sd = fwd.cross(ax).normalized()
    cut = []
    def hidden(o): fly.link(o, "hsDark"); o.hide_render = True; o.hide_viewport = True; cut.append(o); return o
    for t in (0.36, 0.7):
        c = a + (toe - a) * t
        hidden(_box(c, sd, fwd, ax, 1.0, 1.0, 0.02, "hsDark"))
    # front slot from the top of the foot, a light bar sunk in it
    ry = lambda t: 0.24 - 0.08 * t / 0.55
    c = a + (toe - a) * 0.19 + fwd * ry(0.19)
    hidden(_box(c, sd, fwd, ax, 0.045, 0.1, (toe - a).length * 0.26, "hsDark"))
    _box(c - fwd * 0.035 + ax * (toe - a).length * 0.06, sd, fwd, ax, 0.03, 0.02, (toe - a).length * 0.1, "hsLight")
    for o in cut:
        md = ob.modifiers.new("hs", 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = o; md.solver = 'MANIFOLD'; md.material_mode = 'TRANSFER'
    es = ob.modifiers.new("es", 'EDGE_SPLIT'); es.split_angle = math.radians(60)
    # graphite tip: the piece past the lower split, a hair proud of the white
    tip = ob.copy(); tip.data = ob.data.copy(); fly.COL.objects.link(tip); tip.modifiers.clear(); fly.link(tip, "hsGraph")
    sub = tip.modifiers.new("s", 'SUBSURF'); sub.levels = sub.render_levels = 2
    bx = _box(a + (toe - a) * 0.72 + ax * 1.0 + ax * 0.012, sd, fwd, ax, 2.0, 2.0, 2.0, "hsDark"); bx.hide_render = True; bx.hide_viewport = True
    md = tip.modifiers.new("cut", 'BOOLEAN'); md.operation = 'INTERSECT'; md.object = bx; md.solver = 'MANIFOLD'
    dp = tip.modifiers.new("d", 'DISPLACE'); dp.strength = 0.004
    return ob

# ---------------------------------------------------------------- arms
def upperarm(s, ob, UA):
    S = Shell(ob, UA, [])
    A = lambda a: s * a
    zt, zbm = UA[-1][0], UA[0][0]; L = zt - zbm
    zm = zbm + L * 0.48
    S.gap([(A(a), zm + 0.05 * math.cos(math.radians(a))) for a in range(0, 375, 15)], w=0.02, depth=0.04)
    # outer: a raised plate above the split, with a ring mark and bolts
    lo, hi = reg(s, [(zm + 0.14, 62), (zm + 0.2, 52), (zt - 0.36, 52), (zt - 0.3, 62)], [(zm + 0.14, 118), (zm + 0.2, 128), (zt - 0.42, 128), (zt - 0.3, 108)])
    pl = S.panel(lo, hi, zm + 0.14, zt - 0.3, gap=0.016, depth=0.04, raise_=0.016)
    S.circle(A(90), zm + 0.34, 0.032, into=pl); S.circle(A(90), zm + 0.34, 0.012, w=0.01, into=pl)
    S.bolt(A(66), zm + 0.24, 0.028); S.bolt(A(114), zm + 0.24, 0.028)
    # front below the split: a long dark slot with a light bar
    lo, hi = reg(s, [(zbm + 0.18, 4), (zbm + 0.24, -2), (zm - 0.14, -2), (zm - 0.08, 4)], [(zbm + 0.18, 6), (zbm + 0.24, 12), (zm - 0.14, 12), (zm - 0.08, 6)])
    S.pocket(lo, hi, zbm + 0.18, zm - 0.08, depth=0.035)
    lightbar(S, [(A(5), zbm + 0.28), (A(5), zbm + 0.44)], 0.02, -0.03, -0.02)
    # triceps as ribs at the back, a port on the outside
    S.flutes(A(150), A(210), zbm + 0.2, zm - 0.1, 7, w=0.03, depth=0.014)
    S.port(A(92), zbm + 0.4, 0.058, depth=0.035)
    S.finish(); return S

def forearm(s, ob, FA):
    S = Shell(ob, FA, [])
    A = lambda a: s * a
    zt, zbm = FA[-1][0], FA[0][0]; L = zt - zbm
    # wrist cuff split
    S.gap([(A(a), zbm + 0.3 - 0.04 * math.cos(math.radians(a))) for a in range(0, 375, 15)], w=0.018, depth=0.035)
    # armour plate on the front-outer face, pointed toward the wrist, stood proud, a vent in it
    lo, hi = reg(s, [(zbm + 0.42, 44), (zbm + 0.62, 18), (zt - 0.42, 14), (zt - 0.3, 26)],
                    [(zbm + 0.42, 46), (zbm + 0.62, 74), (zt - 0.42, 80), (zt - 0.3, 60)])
    pl = S.panel(lo, hi, zbm + 0.42, zt - 0.3, gap=0.016, depth=0.04, raise_=0.024)
    S.vent(A(30), A(56), zt - 0.62, zt - 0.48, 3, w=0.013, depth=0.035, into=pl)
    S.slot([(A(44), zbm + 0.72), (A(44), zbm + 0.98)], w=0.02, into=pl)
    # inner forearm: a dark slot with a light bar
    lo, hi = reg(s, [(zbm + 0.5, -136), (zbm + 0.56, -144), (zt - 0.5, -144), (zt - 0.44, -136)], [(zbm + 0.5, -136), (zbm + 0.56, -128), (zt - 0.5, -128), (zt - 0.44, -136)])
    S.pocket(lo, hi, zbm + 0.5, zt - 0.44, depth=0.032)
    lightbar(S, [(A(-136), zbm + 0.6), (A(-136), zbm + 0.8)], 0.02, -0.028, -0.018)
    # back: a port near the elbow, ribs below it
    S.port(A(150), zt - 0.36, 0.05, depth=0.032)
    S.flutes(A(160), A(215), zbm + 0.45, zt - 0.5, 6, w=0.026, depth=0.012)
    S.bolt(A(100), zt - 0.36, 0.026); S.bolt(A(120), zbm + 0.4, 0.026)
    S.finish(); return S
