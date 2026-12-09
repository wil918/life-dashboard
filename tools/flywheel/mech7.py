# Mech look, round 12: plates layered over the approved doll body (mech6). The body under them is
# dark graphite; grey-white plates follow its sculpted surface (patches of the same surface pushed
# out and given thickness), with gaps between them where the dark body shows.
# python3 mech7.py <out.png> [scale] [yaw] [close]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy, bmesh
from mathutils import Vector
import fly
from fly import link, smooth
import mech6 as M
from mech6 import V, ball, ring, rod, plate, helm, sculpt, _cr, cut, HIP, KNEE, ANKLE, SHOULDER, ELBOW, WRIST

BODY = "shellB"   # dark graphite under-body
P1 = "shellA"     # light grey plates
P2 = "panel"      # white plates

def surf(rows, bumps, z, ad, off):
    rx, ry, dy, *rest = _cr(rows, z); dx = rest[0] if rest else 0.0
    k = 1.0
    for ang, mir, bz, amt, sa, sz in bumps:
        for sgn in ((1, -1) if mir else (1,)):
            da = (ad - sgn * ang + 180) % 360 - 180
            k += amt * math.exp(-(da / sa) ** 2 - ((z - bz) / sz) ** 2)
    r = math.radians(ad)
    return Vector((math.sin(r) * (rx * k + off) + dx, -math.cos(r) * (ry * k + off) + dy, z))

def patch(rows, bumps, a0, a1, z0, z1, m=P1, off=0.05, th=0.05, top=0.0, bot=0.0):
    """A plate that follows the body: the region a0..a1 degrees (0 = front, + = +x side), z0..z1,
    pushed off the surface and given thickness. top/bot narrow its ends (0..1) toward the middle."""
    me = bpy.data.meshes.new("plate"); bm = bmesh.new()
    nz = max(4, int((z1 - z0) / 0.04)); na = max(4, int(abs(a1 - a0) / 3)); g = []
    for i in range(nz + 1):
        t = i / nz; z = z0 + (z1 - z0) * t
        sh = bot * (1 - t) ** 2 + top * t ** 2; mid = (a0 + a1) / 2; half = (a1 - a0) / 2 * (1 - sh)
        g.append([bm.verts.new(surf(rows, bumps, z, mid - half + 2 * half * j / na, off)) for j in range(na + 1)])
    for A, B in zip(g, g[1:]):
        for j in range(na): bm.faces.new((A[j], A[j + 1], B[j + 1], B[j]))
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("plate", me); fly.COL.objects.link(ob); link(ob, m)
    for q in ob.data.polygons: q.use_smooth = True
    so = ob.modifiers.new("t", 'SOLIDIFY'); so.thickness = th; so.offset = 0; so.use_even_offset = True
    sub = ob.modifiers.new("s", 'SUBSURF'); sub.levels = sub.render_levels = 2
    return ob

def pair(rows, bumps, a0, a1, *a, **k):
    patch(rows, bumps, a0, a1, *a, **k); patch(rows, bumps, -a1, -a0, *a, **k)

def strip(rows, bumps, a, z0, z1, off=0.09):   # a thin light line set into a plate
    patch(rows, bumps, a - 1.6, a + 1.6, z0, z1, m="light", off=off, th=0.02)

def torso():
    C, CB, Pv, PB = M.CHEST, M.CHEST_BUMPS, M.PELVIS, M.PELVIS_BUMPS
    # chest: two bust plates meeting near the centre, a collar plate, a back plate
    pair(C, CB, 5, 80, 10.5, 11.85, m=P2, bot=0.35, top=0.2)
    patch(C, CB, -62, 62, 11.93, 12.47, top=0.35)
    patch(C, CB, 118, 242, 10.55, 12.4, bot=0.15, top=0.2)
    for s in (-1, 1): strip(C, CB, s * 62, 10.7, 11.4)
    ring(V(0, -0.69, 11.15), 0.08, 0.012, (0, -1, 0)); ball(V(0, -0.7, 11.15), 0.035, "light")
    # abdomen: three segmented bands over the dark core
    for z0, z1, w in ((9.0, 9.36, 30), (9.44, 9.78, 28), (9.86, 10.14, 30)): patch(Pv, PB, -w, w, z0, z1, off=0.04)
    # a white V plate over the lower belly, running into the crotch
    patch(Pv, PB, -36, 36, 7.5, 8.8, m=P2, bot=0.75, top=0.05)
    # hip plates over the ridges, seat plates behind
    pair(Pv, PB, 54, 116, 8.5, 9.05, top=0.3, bot=0.2)
    pair(Pv, PB, 130, 174, 8.4, 9.0, bot=0.25)
    for s in (-1, 1): strip(Pv, PB, s * 85, 8.45, 8.9)

def leg(s):
    h, k, a = HIP(s), KNEE(s), ANKLE(s)
    X = lambda z: h.x + (k.x - h.x) * (h.z - z) / (h.z - k.z)
    TR = [(z, rx, ry, dy, X(z)) for z, rx, ry, dy in [(4.77, 0.31, 0.34, -0.01), (5.4, 0.41, 0.45, 0.02), (6.2, 0.51, 0.55, 0.06),
          (7.0, 0.56, 0.61, 0.09), (7.55, 0.53, 0.57, 0.07), (7.82, 0.42, 0.46, 0.04), (7.95, 0.2, 0.22, 0.02)]]
    TB = [(-s * 90, 0, 7.55, 0.2, 38, 0.32), (s * 90, 0, 6.9, 0.05, 40, 0.6), (180, 0, 7.0, 0.04, 50, 0.5)]
    sculpt(TR, TB, BODY)
    zt = 6.55; ring(V(X(zt), 0.08, zt), 0.555, 0.035, (0, 0, 1), "suit")
    # thigh plates: white front above the twist seam, grey below, a white outer plate with a light
    patch(TR, TB, -50, 50, 6.65, 7.5, m=P2, top=0.25)
    patch(TR, TB, -46, 46, 5.15, 6.45, bot=0.35)
    lo, hi = sorted((s * 70, s * 150)); patch(TR, TB, lo, hi, 5.5, 7.45, m=P2, bot=0.3, top=0.15)
    strip(TR, TB, s * 110, 5.9, 7.0, off=0.1)
    patch(TR, TB, 150, 210, 5.4, 6.45, bot=0.3)        # back of the thigh, below the seam
    # knee
    ball(k + V(0, 0, 0.18), 0.22, "suit"); ball(k - V(0, 0, 0.18), 0.22, "suit")
    ball(k + V(0, -0.06, 0), 0.3, P2, (1.0, 0.95, 0.85))
    # shin: dark body, a long grey front plate, a white calf plate, a light down the front
    Y = lambda z: a.y + (k.y - a.y) * (z - a.z) / (k.z - a.z)
    XS = lambda z: a.x + (k.x - a.x) * (z - a.z) / (k.z - a.z)
    zb, zk = a.z + 0.26, k.z - 0.36; L = zk - zb
    SR = [(zb + L * (1 - t), rx, ry, dy + Y(zb + L * (1 - t)), XS(zb + L * (1 - t))) for t, rx, ry, dy in
          [(1.0, 0.18, 0.19, 0), (0.9, 0.2, 0.21, 0.01), (0.5, 0.27, 0.34, 0.07), (0.2, 0.31, 0.4, 0.1), (0.0, 0.29, 0.32, 0.01)]]
    sculpt(SR, [], BODY)
    patch(SR, [], -60, 60, zb + 0.35, zk - 0.1, bot=0.45, top=0.1)
    patch(SR, [], 125, 235, zb + 0.9, zk - 0.2, m=P2, bot=0.4, top=0.2)
    strip(SR, [], 0, zk - 0.9, zk - 0.35, off=0.09)
    # ankle and foot: white foot shell, flared fins
    ball(a, 0.19, "suit")
    toe = a + V(0, -0.32, -1.35)
    M.limb(a - V(0, 0, 0.12), toe, [(0, 0.21, 0.23, 0), (0.55, 0.18, 0.16, 0), (1.0, 0.05, 0.05, 0)], m=P2, side=(1, 0, 0))
    plate(a + V(0, 0.14, 0.0), a + V(0, 0.3, -1.0), 0.22, 0.06, V(0, 1, 0), V(1, 0, 0), th=0.05, m=BODY, tip=0.06, cham=0.5)
    for q in (-1, 1):
        plate(a + V(q * 0.14, 0.05, 0.1), a + V(q * 0.9, -0.05, 0.65), 0.3, 0.09, V(0, -1, 0), V(1, 0, 0) if False else V(0, 0, 1), th=0.04, m=P1, tip=0.15, cham=0.5)

def arm(s):
    sh, el, wr = SHOULDER(s), ELBOW(s), WRIST(s)
    ball(sh, 0.32, "suit")
    def vrows(a, b, radii):   # a above b; radii from a (t=0) to b (t=1)
        out = []
        for t, rx, ry in reversed(radii):
            p = a + (b - a) * t; out.append((p.z, rx, ry, p.y, p.x))
        return out
    UA = vrows(sh + V(0, 0, -0.2), el + V(0, 0, 0.2), [(0, 0.27, 0.27), (0.5, 0.25, 0.25), (1, 0.2, 0.2)])
    FA = vrows(el + V(0, 0, -0.18), wr + V(0, 0, 0.1), [(0, 0.19, 0.19), (0.3, 0.21, 0.2), (1, 0.14, 0.13)])
    sculpt(UA, [], BODY); sculpt(FA, [], BODY)
    # pauldron: two stacked plates over the shoulder ball
    plate(sh + V(s * 0.05, 0, 0.44), sh + V(s * 0.3, 0, -0.72), 0.72, 0.52, V(s, 0, 0.25), V(0, 1, 0), th=0.06, off=0.24, m=P2, cham=0.45)
    plate(sh + V(s * 0.2, -0.02, -0.4), sh + V(s * 0.3, 0, -0.9), 0.52, 0.44, V(s, 0, 0.1), V(0, 1, 0), th=0.05, off=0.3, m=P1, cham=0.45)
    lo, hi = sorted((s * 30, s * 170))
    patch(UA, [], lo, hi, UA[0][0] + 0.25, UA[-1][0] - 0.75, bot=0.2)
    patch(FA, [], lo, hi, FA[0][0] + 0.2, FA[-1][0] - 0.15, m=P2, bot=0.35, top=0.1)
    strip(FA, [], s * 100, FA[0][0] + 0.5, FA[-1][0] - 0.5, off=0.1)
    ball(el, 0.18, "suit"); ball(wr, 0.11, "suit")
    bpy.ops.mesh.primitive_cube_add(size=1, location=wr + V(0, 0, -0.32)); hd = bpy.context.object; hd.scale = (0.14, 0.24, 0.42); smooth(link(hd, BODY), 0.05)

def build():
    M.mats(); M.SH = BODY
    if "shellB" not in fly.M: fly.mat("shellB", (0.08, 0.083, 0.09), 0.35, metal=0.2, coat=0.4)
    M.torso(); torso()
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
