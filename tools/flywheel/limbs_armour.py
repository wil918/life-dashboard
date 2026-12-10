# Armour over the limb templates (2026-12-09). Refs: the dark mecha figure (layered angular plates on
# thighs, shins, forearms, elbows), the white bust (crisp white over machinery), our own direction
# (white, graphite, chrome, small blue lights). Each piece stands clear of its shell on hinge
# knuckles and lifts at its edges, so it reads as a separate part: one armour module per piece, the
# graphite trim on it a smaller module of its own.
import math
from mathutils import Vector
import hs
from hs import Shell, LoftShell, pw, _obj
from limbs_hs import reg
from mech6 import V

class Piece:
    """An armour plate's outline and lift, so trims, cuts and lights can sit on its top face."""
    def __init__(self, S, s, lo_tab, hi_tab, z0, z1, off, th, peak=None, h=0.0, half=40.0, flare=0.0, cols=4, m="armW", bevel=0.009):
        self.S, self.s = S, s
        self.lo, self.hi = reg(s, lo_tab, hi_tab)
        self.off = off if callable(off) else (lambda z, o=off: o)
        self.th, self.peak, self.h, self.half, self.flare = th, peak, h, half, flare
        self.ob = S.armour(self.lo, self.hi, z0, z1, self.off, th, cols=cols, ridge=self.lift, m=m, bevel=bevel)
    def lift(self, a, z):
        r = 0.0
        if self.peak is not None: r += self.h * max(0.0, 1 - abs(a - self.s * self.peak) / self.half)
        if self.flare:
            lo, hi = self.lo(z), self.hi(z); u = (a - lo) / max(hi - lo, 1e-3)
            r += self.flare * min(1.0, max(0.0, abs(2 * u - 1))) ** 3
        return r
    def top(self, a, z): return self.off(z) + self.lift(a, z)
    def trim(self, lo_tab, hi_tab, z0, z1, th=0.016, cols=None, m="hsGraph"):
        """A thinner plate laid on this one, following its lift."""
        lo, hi = reg(self.s, lo_tab, hi_tab)
        o = self.S.armour(lo, hi, z0, z1, lambda z: self.off(z) - 0.004, th, cols=cols or 4, ridge=self.lift, m=m, bevel=0.005)
        o["base_th"] = th
        return o

def lightbar(S, pts, w, o0, o1):
    return _obj("hs_light", *S._path(pts, w, -o0, o1), "hsLight")

def mark(C, P, pts, into, w=0.016, depth=0.014, extra=0.0, light=False):
    """A cut line on a plate's top face (P.top at the path's middle, plus `extra` for a trim on it)."""
    a, z = pts[len(pts) // 2]
    at = P.top(a, z) + extra
    C.gap(pts, w=w, depth=depth, into=into, at=at)
    if light: lightbar(P.S, pts, w * 0.7, at - depth + 0.003, at - 0.004)

# ---------------------------------------------------------------- thigh
def thigh(s, S):
    A = lambda a: s * a
    C = Shell(S.ob, S.rows, S.bumps)
    # front tasset: from just under the twist cut down over the knee, standing further out at the bottom
    off = lambda z: 0.06 + 0.045 * (6.62 - z) / 1.62
    T = Piece(S, s, [(5.0, -12), (5.22, -38), (6.2, -48), (6.62, -30)], [(5.0, 22), (5.22, 54), (6.15, 74), (6.62, 54)],
              5.0, 6.62, off, 0.05, peak=14, h=0.04, half=48, flare=0.03)
    tr = T.trim([(5.3, -10), (5.45, -26), (6.02, -30), (6.18, -18)], [(5.3, 18), (5.45, 40), (6.02, 54), (6.18, 40)], 5.3, 6.18)
    mark(C, T, [(A(-8), 6.04), (A(14), 5.9), (A(36), 6.04)], tr, depth=0.01, extra=0.05 - 0.004 + 0.016)
    mark(C, T, [(A(14), 5.48), (A(14), 5.76)], tr, w=0.024, depth=0.01, extra=0.05 - 0.004 + 0.016, light=True)
    C.gap([(A(-34), 5.3), (A(-20), 5.12)], w=0.014, depth=0.016, into=T.ob, at=T.top(A(-27), 5.2) + 0.05)
    for a in (-24, 44): S.hinge(A(a), 6.52, off(6.52) + 0.02)
    # outer: a side plate behind the IT band, a window in it over the graphite vent beneath
    P = Piece(S, s, [(5.2, 112), (5.4, 109), (6.32, 109), (6.52, 116)], [(5.2, 142), (5.4, 156), (6.28, 158), (6.52, 144)],
              5.2, 6.52, 0.06, 0.042, peak=134, h=0.02, half=30, flare=0.025, cols=3)
    lo, hi = reg(s, [(5.46, 116), (5.52, 114), (6.06, 114), (6.12, 116)], [(5.46, 128), (5.52, 132), (6.06, 132), (6.12, 128)])
    C.pocket(lo, hi, 5.46, 6.12, depth=0.2, into=P.ob, at=0.15)
    mark(C, P, [(A(142), 5.5), (A(148), 6.08)], P.ob, extra=0.042, light=True)
    for z in (5.36, 6.4): S.hinge(A(150), z, 0.07, length=0.06)
    C.finish(split_self=False)

# ---------------------------------------------------------------- calf
def calf(s, S, zb, zk):
    A = lambda a: s * a
    C = Shell(S.ob, S.rows, S.bumps)
    # greave: a ridged plate down the shin, rising to a point under the knee
    G = Piece(S, s, [(zb + 0.5, -18), (zb + 0.78, -44), (zk - 0.62, -50), (zk - 0.3, -32), (zk - 0.06, -5)],
                    [(zb + 0.5, 18), (zb + 0.78, 44), (zk - 0.62, 50), (zk - 0.3, 32), (zk - 0.06, 5)],
              zb + 0.5, zk - 0.06, lambda z: 0.055 + 0.02 * max(0.0, (zb + 1.1 - z) / 0.6), 0.045, peak=0, h=0.045, half=38, flare=0.02)
    tr = G.trim([(zb + 0.92, -8), (zb + 1.02, -18), (zk - 0.95, -20), (zk - 0.74, -5)], [(zb + 0.92, 8), (zb + 1.02, 18), (zk - 0.95, 20), (zk - 0.74, 5)], zb + 0.92, zk - 0.74)
    mark(C, G, [(0, zb + 1.1), (0, zb + 1.5)], tr, w=0.022, extra=0.045 - 0.004 + 0.016, light=True)
    mark(C, G, [(A(-14), zk - 1.0), (0, zk - 1.1), (A(14), zk - 1.0)], tr, extra=0.045 - 0.004 + 0.016)
    for a in (-46, 46): S.hinge(A(a), zk - 0.5, 0.06, length=0.06)
    # outer calf: an angled side plate with a window over the vent and a short fin at the back
    P = Piece(S, s, [(zb + 0.75, 74), (zb + 0.9, 70), (zb + 1.82, 70), (zb + 1.95, 78)], [(zb + 0.75, 104), (zb + 0.9, 118), (zb + 1.82, 118), (zb + 1.95, 108)],
              zb + 0.75, zb + 1.95, 0.05, 0.036, peak=92, h=0.016, half=26, flare=0.02, cols=3)
    lo, hi = reg(s, [(zb + 1.0, 82), (zb + 1.05, 80), (zb + 1.5, 80), (zb + 1.55, 82)], [(zb + 1.0, 98), (zb + 1.05, 102), (zb + 1.5, 102), (zb + 1.55, 98)])
    C.pocket(lo, hi, zb + 1.0, zb + 1.55, depth=0.2, into=P.ob, at=0.14)
    for z in (zb + 0.85, zb + 1.85): S.hinge(A(112), z, 0.05, length=0.05)
    C.finish(split_self=False)

# ---------------------------------------------------------------- foot
def foot(s, ob, a, toe):
    a = Vector(a) - V(0, 0, 0.12)
    S = LoftShell(ob, a, toe, [(0, 0.22, 0.24, 0), (0.55, 0.18, 0.16, 0), (1.0, 0.05, 0.05, 0)])
    P = Piece(S, s, [(0.03, -50), (0.3, -30), (0.34, -10)], [(0.03, 50), (0.3, 30), (0.34, 10)],
              0.03, 0.34, 0.035, 0.034, peak=0, h=0.03, half=34, flare=0.02)
    mark(S, P, [(0, 0.09), (0, 0.25)], P.ob, w=0.022, extra=0.034, light=True)
    S.finish(split_self=False)

# ---------------------------------------------------------------- arms
def upperarm(s, S):
    A = lambda a: s * a
    C = Shell(S.ob, S.rows, S.bumps)
    zt, zbm = S.rows[-1][0], S.rows[0][0]
    P = Piece(S, s, [(zbm + 0.1, 72), (zbm + 0.22, 48), (zt - 0.42, 44), (zt - 0.28, 58)], [(zbm + 0.1, 112), (zbm + 0.22, 136), (zt - 0.42, 140), (zt - 0.28, 126)],
              zbm + 0.1, zt - 0.28, 0.05, 0.042, peak=92, h=0.03, half=50, flare=0.02, cols=3)
    C.hole(A(92), zbm + 0.4, 0.075, into=P.ob, at=0.08)                 # the port shows through
    tr = P.trim([(zt - 0.8, 52), (zt - 0.46, 50)], [(zt - 0.8, 130), (zt - 0.46, 132)], zt - 0.8, zt - 0.46, cols=3)
    mark(C, P, [(A(72), zt - 0.63), (A(112), zt - 0.63)], tr, w=0.022, extra=0.042 - 0.004 + 0.016, light=True)
    for a in (66, 114): S.hinge(A(a), zt - 0.32, 0.07, length=0.06)
    C.finish(split_self=False)

def forearm(s, S):
    A = lambda a: s * a
    C = Shell(S.ob, S.rows, S.bumps)
    zt, zbm = S.rows[-1][0], S.rows[0][0]
    # bracer: pointed toward the wrist, ridged, flaring at its edges
    P = Piece(S, s, [(zbm + 0.3, 16), (zbm + 0.5, -14), (zt - 0.42, -22), (zt - 0.26, -6)], [(zbm + 0.3, 46), (zbm + 0.5, 72), (zt - 0.42, 82), (zt - 0.26, 68)],
              zbm + 0.3, zt - 0.26, 0.048, 0.042, peak=30, h=0.032, half=46, flare=0.022)
    tr = P.trim([(zbm + 0.62, 18), (zbm + 0.7, 6), (zt - 0.62, 2), (zt - 0.54, 14)], [(zbm + 0.62, 42), (zbm + 0.7, 54), (zt - 0.62, 58), (zt - 0.54, 46)], zbm + 0.62, zt - 0.54)
    mark(C, P, [(A(30), zbm + 0.76), (A(30), zbm + 1.0)], tr, w=0.022, extra=0.042 - 0.004 + 0.016, light=True)
    mark(C, P, [(A(12), zt - 0.72), (A(30), zt - 0.8), (A(48), zt - 0.72)], tr, extra=0.042 - 0.004 + 0.016)
    for a in (6, 58): S.hinge(A(a), zt - 0.3, 0.07, length=0.06)
    # elbow guard: a small pointed plate on the back of the forearm's top
    E = Piece(S, s, [(zt - 0.5, 150), (zt - 0.3, 140), (zt - 0.14, 158)], [(zt - 0.5, 172), (zt - 0.3, 205), (zt - 0.14, 190)],
              zt - 0.5, zt - 0.14, lambda z: 0.04 + 0.05 * (z - (zt - 0.5)) / 0.36, 0.036, peak=175, h=0.02, half=30, cols=3)
    C.finish(split_self=False)
