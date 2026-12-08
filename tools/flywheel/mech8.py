# Mech look, round 13: plating read off the user's ref. Big light-grey shells cover almost everything,
# split by thin dark seams; the dark shows as inset panels only: a centre panel from the collar to the
# crotch, angular hip armour over the thigh tops, slots above the knees and down the shins, knee bands,
# joints. Small round details and a few lights.
# python3 mech8.py <out.png> [scale] [yaw] [close]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector
import fly
from fly import link, smooth
import mech6 as M
import mech7 as Q
from mech7 import patch, pair, strip
from mech6 import V, ball, ring, rod, plate, helm, sculpt, HIP, KNEE, ANKLE, SHOULDER, ELBOW, WRIST

L = "shellL"   # light grey shell
D = "shellB"   # dark inset panels
J = "suit"     # joints

def mats():
    M.mats()
    if "shellL" not in fly.M: fly.mat("shellL", (0.55, 0.56, 0.58), 0.34, coat=0.45)
    if "shellB" not in fly.M: fly.mat("shellB", (0.07, 0.072, 0.08), 0.35, metal=0.2, coat=0.4)

def seam(rows, bumps, a0, a1, z, w=0.022):            # a thin dark line round part of a shell
    patch(rows, bumps, a0, a1, z - w / 2, z + w / 2, m=J, off=0.004, th=0.02)

def vseam(rows, bumps, a, z0, z1, w=1.2):
    patch(rows, bumps, a - w, a + w, z0, z1, m=J, off=0.004, th=0.02)

def dot(p, n, r=0.07):                                  # small round detail: a ring set on the surface
    ring(p, r, 0.012, n, m=J)

def torso():
    C, CB, Pv, PB = M.CHEST, M.CHEST_BUMPS, M.PELVIS, M.PELVIS_BUMPS
    M.SH = L; M.torso()
    # dark centre panel: a narrow V under the collar, down the sternum, widening over the belly, into the crotch
    patch(C, CB, -15, 15, 10.22, 12.0, m=D, off=0.02, th=0.03, top=-0.6, bot=-0.4)
    patch(Pv, PB, -26, 26, 7.55, 10.25, m=D, off=0.02, th=0.03, bot=0.8, top=0.25)
    for z in (9.2, 9.6, 10.0): seam(Pv, PB, -20, 20, z, 0.018)      # faint bands across the belly
    ring(V(0, -0.62, 9.45), 0.06, 0.012, (0, -1, 0), m="light")
    # light trims edging the panel
    for s in (-1, 1):
        vseam(C, CB, s * 17, 10.25, 11.95, 1.0)
    # collar: two layered plates round the neck
    patch(C, CB, -70, 70, 12.2, 12.62, off=0.05, th=0.05, top=0.4)
    patch(C, CB, -40, 40, 12.05, 12.3, m=D, off=0.025, th=0.03)
    # chest seams: under the bust, round the sides, across the shoulder blades
    seam(C, CB, -95, 95, 10.42)
    for s in (-1, 1): vseam(C, CB, s * 95, 10.3, 12.2)
    seam(C, CB, 120, 240, 11.6)
    # hip armour: dark angular plates over the thigh tops, a white trim on each
    for s in (-1, 1):
        plate(V(s * 0.86, -0.45, 8.75), V(s * 1.25, -0.25, 7.65), 0.7, 0.5, V(s * 0.6, -1, 0), V(0, 0, 1), th=0.07, off=0.0, m=D, tip=0.25, cham=0.5)
        plate(V(s * 1.08, 0.15, 8.85), V(s * 1.3, 0.25, 7.8), 0.8, 0.5, V(s, 0.1, 0), V(0, 1, 0), th=0.07, off=0.0, m=D, tip=0.2, cham=0.5)
        plate(V(s * 1.0, -0.62, 8.5), V(s * 1.22, -0.48, 8.0), 0.12, 0.08, V(s * 0.6, -1, 0), V(0, 0, 1), th=0.03, off=0.04, m="panel", cham=0.5)
    # back seams
    seam(Pv, PB, 125, 235, 9.2)

def leg(s):
    h, k, a = HIP(s), KNEE(s), ANKLE(s)
    X = lambda z: h.x + (k.x - h.x) * (h.z - z) / (h.z - k.z)
    TR = [(z, rx, ry, dy, X(z)) for z, rx, ry, dy in [(4.77, 0.31, 0.34, -0.01), (5.4, 0.41, 0.45, 0.02), (6.2, 0.51, 0.55, 0.06),
          (7.0, 0.56, 0.61, 0.09), (7.55, 0.53, 0.57, 0.07), (7.82, 0.42, 0.46, 0.04), (7.95, 0.2, 0.22, 0.02)]]
    TB = [(-s * 90, 0, 7.55, 0.2, 38, 0.32), (s * 90, 0, 6.9, 0.05, 40, 0.6), (180, 0, 7.0, 0.04, 50, 0.5)]
    sculpt(TR, TB, L)
    seam(TR, TB, -180, 180, 6.55, 0.03)                                # twist seam
    vseam(TR, TB, s * 70, 4.95, 6.5); vseam(TR, TB, -s * 60, 5.2, 6.5)  # long panel lines
    patch(TR, TB, -9, 9, 4.95, 5.95, m=D, off=0.01, th=0.03, top=0.2, bot=0.2)   # dark slot above the knee
    dot(V(X(6.95) - s * 0.12, -0.58, 6.95), (0, -1, 0)); dot(V(X(6.0) + s * 0.25, -0.52, 6.0), (s * 0.4, -1, 0), 0.05)
    # outer hip disc
    c = V(X(7.0) + s * 0.6, 0.12, 7.0); ball(c, 0.26, D, (0.35, 1, 1)); ring(c + V(s * 0.08, 0, 0), 0.18, 0.02, (s, 0, 0), m="light")
    # knee: a dark band, small light cap
    ball(k + V(0, 0, 0.18), 0.24, J); ball(k - V(0, 0, 0.18), 0.24, J)
    ball(k + V(0, -0.1, 0), 0.26, L, (1.0, 0.8, 0.8))
    # shin: one long light shell, dark slot at the top front, seam above the ankle
    Y = lambda z: a.y + (k.y - a.y) * (z - a.z) / (k.z - a.z)
    XS = lambda z: a.x + (k.x - a.x) * (z - a.z) / (k.z - a.z)
    zb, zk = a.z + 0.26, k.z - 0.36; Ln = zk - zb
    SR = [(zb + Ln * (1 - t), rx, ry, dy + Y(zb + Ln * (1 - t)), XS(zb + Ln * (1 - t))) for t, rx, ry, dy in
          [(1.0, 0.18, 0.19, 0), (0.9, 0.2, 0.21, 0.01), (0.5, 0.27, 0.34, 0.07), (0.2, 0.31, 0.4, 0.1), (0.0, 0.29, 0.32, 0.01)]]
    sculpt(SR, [], L)
    patch(SR, [], -12, 12, zk - 1.3, zk - 0.1, m=D, off=0.01, th=0.03, bot=0.5)
    seam(SR, [], -180, 180, zb + 0.55); vseam(SR, [], s * 80, zb + 0.6, zk - 0.2); vseam(SR, [], 180, zb + 0.6, zk - 0.3)
    dot(V(XS(zk - 1.6), -0.36 + Y(zk - 1.6), zk - 1.6), (0, -1, 0), 0.05)
    # ankle block, white foot, big flared fins
    ball(a, 0.2, J)
    toe = a + V(0, -0.32, -1.35)
    M.limb(a - V(0, 0, 0.12), toe, [(0, 0.22, 0.24, 0), (0.55, 0.18, 0.16, 0), (1.0, 0.05, 0.05, 0)], m=L, side=(1, 0, 0))
    plate(a + V(0, 0.14, 0.0), a + V(0, 0.3, -1.0), 0.22, 0.06, V(0, 1, 0), V(1, 0, 0), th=0.05, m=D, tip=0.06, cham=0.5)
    for q in (-1, 1):
        plate(a + V(q * 0.16, 0.05, 0.15), a + V(q * 1.25, -0.05, 1.0), 0.42, 0.1, V(0, -1, 0), V(0, 0, 1), th=0.04, m=L, tip=0.12, cham=0.5)

def arm(s):
    sh, el, wr = SHOULDER(s), ELBOW(s), WRIST(s)
    ball(sh, 0.32, J)
    def vrows(a, b, radii):
        out = []
        for t, rx, ry in reversed(radii):
            p = a + (b - a) * t; out.append((p.z, rx, ry, p.y, p.x))
        return out
    UA = vrows(sh + V(0, 0, -0.2), el + V(0, 0, 0.2), [(0, 0.27, 0.27), (0.5, 0.25, 0.25), (1, 0.2, 0.2)])
    FA = vrows(el + V(0, 0, -0.18), wr + V(0, 0, 0.1), [(0, 0.19, 0.19), (0.25, 0.23, 0.22), (1, 0.15, 0.14)])
    sculpt(UA, [], L); sculpt(FA, [], L)
    seam(UA, [], -180, 180, UA[-1][0] - 0.55, 0.03); patch(UA, [], -180, 180, UA[0][0] + 0.15, UA[0][0] + 0.4, m=D, off=0.01, th=0.03)
    seam(FA, [], -180, 180, FA[0][0] + 0.3); vseam(FA, [], s * 90, FA[0][0] + 0.35, FA[-1][0] - 0.2)
    # shoulder: a light cap with a dark under-plate
    plate(sh + V(s * 0.08, 0, 0.42), sh + V(s * 0.28, 0, -0.6), 0.66, 0.5, V(s, 0, 0.25), V(0, 1, 0), th=0.06, off=0.24, m=L, cham=0.45)
    plate(sh + V(s * 0.18, -0.02, -0.3), sh + V(s * 0.26, 0, -0.75), 0.46, 0.4, V(s, 0, 0.1), V(0, 1, 0), th=0.05, off=0.22, m=D, cham=0.45)
    ball(el, 0.18, J); ball(wr, 0.11, J)
    bpy.ops.mesh.primitive_cube_add(size=1, location=wr + V(0, 0, -0.32)); hd = bpy.context.object; hd.scale = (0.14, 0.24, 0.42); smooth(link(hd, D), 0.05)

def build():
    mats()
    torso()
    for s in (-1, 1): leg(s); arm(s)
    helm(M.HEAD, 1.2)

if __name__ == "__main__":
    out = sys.argv[1]
    scale = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
    yaw = float(sys.argv[3]) if len(sys.argv) > 3 else 0
    close = len(sys.argv) > 4
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    build()
    lo, hi = (V(-1.5, -1, 7.0), V(1.5, 1, 12.0)) if close else (V(-2, -1, 0), V(2, 1, 15.3))
    fly.studio(sc, target=(lo + hi) / 2, dist=(6 if close else 16) * 3.6, lens=90, yaw=yaw, pitch=5, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
