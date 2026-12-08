# Mech look, round 7: blocked out from a skeleton, with ball-jointed-doll joints.
# Height 16 (toe 0). Bones first: spine, rib cage, pelvis with hip sockets at x +-0.66, z 7.95; femurs
# angle in to the knees (x +-0.48); shells then sit over the bones and take the joints in sockets
# (boolean-cut), the way a doll's pelvis holds the ball top of its thighs.
# python3 mech6.py <shell|bones|xray> <out.png> [scale] [yaw]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector
import fly
from fly import link, smooth
import mech as MC
from mech2 import V, rod, ball, ring, plate, helm
from mech3 import loft, limb, suit

MODE = "shell"
SH = "shellA"     # shell material (frost in xray)
J = "suit"        # joint balls and frame

# ---------- the skeleton (all joint centres come from here) ----------
NECK = V(0, 0.02, 12.75); HEAD = V(0, -0.06, 14.15)
SHOULDER = lambda s: V(s * 1.12, 0.04, 12.15)
ELBOW = lambda s: V(s * 1.3, 0.14, 10.1)
WRIST = lambda s: V(s * 1.34, -0.08, 8.3)
WAIST = V(0, 0.02, 10.3)
HIP = lambda s: V(s * 0.86, 0.08, 7.7)
KNEE = lambda s: V(s * 0.56, -0.04, 4.45)
ANKLE = lambda s: V(s * 0.45, 0.16, 1.35)

def mats():
    suit()
    if "shellA" not in fly.M:
        fly.mat("shellA", (0.5, 0.51, 0.53), 0.32, coat=0.5)
        fly.mat("bone", (0.75, 0.72, 0.62), 0.5)

def cut(ob, c, r, sq=(1, 1, 1)):
    """Boolean a spherical socket out of a shell."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, location=Vector(c)); s = bpy.context.object
    s.scale = (r * sq[0], r * sq[1], r * sq[2]); s.hide_render = True; s.hide_viewport = True; s.display_type = 'WIRE'
    m = ob.modifiers.new("cut", 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = s; m.solver = 'EXACT'
    return ob


def _cr(rows, z):
    """Catmull-Rom through the rows' (rx, ry, dy) at height z."""
    zs = [r[0] for r in rows]
    i = max(0, min(len(rows) - 2, sum(1 for q in zs if q <= z) - 1))
    p = [rows[max(0, min(len(rows) - 1, j))] for j in (i - 1, i, i + 1, i + 2)]
    t = (z - p[1][0]) / (p[2][0] - p[1][0])
    return [0.5 * ((2 * p[1][k]) + (-p[0][k] + p[2][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t
                   + (-p[0][k] + 3 * p[1][k] - 3 * p[2][k] + p[3][k]) * t ** 3) for k in range(1, len(rows[0]))]

def sculpt(rows, bumps, m, n=72, step=0.05):
    """An organic shell: elliptical rings through the rows, pushed in/out by gaussian bumps.
    bumps: (angle deg from front, -1 = mirrored both sides | 0 one, z, amount (fraction of radius), sigma deg, sigma z)."""
    import bmesh
    me = bpy.data.meshes.new("sculpt"); bm = bmesh.new(); rings = []
    z0, z1 = rows[0][0], rows[-1][0]; nz = int((z1 - z0) / step) + 1
    for iz in range(nz + 1):
        z = z0 + (z1 - z0) * iz / nz; rx, ry, dy, *rest = _cr(rows, z); dx = rest[0] if rest else 0.0; ring_ = []
        for i in range(n):
            a = 2 * math.pi * i / n; ad = (math.degrees(a) + 90) % 360 - 180   # 0 = front (-Y), +-180 = back
            k = 1.0
            for ang, mir, bz, amt, sa, sz in bumps:
                for sgn in ((1, -1) if mir else (1,)):
                    da = (ad - sgn * ang + 180) % 360 - 180
                    k += amt * math.exp(-(da / sa) ** 2 - ((z - bz) / sz) ** 2)
            ring_.append(bm.verts.new((0, 0, z)))
            v = ring_[-1]; v.co.x = math.sin(math.radians(ad)) * rx * k + dx; v.co.y = -math.cos(math.radians(ad)) * ry * k + dy
        rings.append(ring_)
    for A, B in zip(rings, rings[1:]):
        for i in range(n): j = (i + 1) % n; bm.faces.new((A[i], A[j], B[j], B[i]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("sculpt", me); fly.COL.objects.link(ob); link(ob, m)
    for q in ob.data.polygons: q.use_smooth = True
    sub = ob.modifiers.new("s", 'SUBSURF'); sub.levels = sub.render_levels = 1
    return ob

PELVIS = [(7.45, 0.26, 0.34, 0.1), (7.8, 0.98, 0.62, 0.14), (8.2, 1.18, 0.72, 0.17), (8.6, 1.2, 0.72, 0.16), (8.95, 1.04, 0.62, 0.12),
          (9.25, 0.8, 0.52, 0.06), (9.65, 0.66, 0.47, 0.02), (9.95, 0.68, 0.47, 0.0), (10.2, 0.62, 0.42, 0.0), (10.34, 0.3, 0.22, 0.0)]
PELVIS_BUMPS = [   # the groove from each hip ridge down and in to the crotch, as a dense line of dents
    *[(64 - 50 * t, 1, 8.65 - 1.03 * t, -0.12 * (1 - 0.3 * t), 8, 0.09) for t in [i / 13 for i in range(14)]],
    (58, 1, 8.8, 0.15, 15, 0.2),     # hip bone ridges at the top of the flare
    (0, 0, 8.45, 0.07, 26, 0.4),      # lower belly mound narrowing into the crotch
    (0, 0, 7.85, 0.05, 14, 0.25),
    (0, 0, 9.3, -0.07, 5, 0.07),      # navel
    (0, 0, 9.8, -0.025, 5, 0.35),     # centre line up the abdomen
    (22, 1, 9.75, 0.03, 12, 0.3),     # abdominal muscles either side
    (90, 1, 9.45, -0.04, 20, 0.3),    # waist pinch at the sides
    (155, 1, 8.4, 0.08, 22, 0.3),   # seat
    (180, 0, 9.3, -0.04, 8, 0.4),     # spine groove
]
CHEST = [(10.2, 0.74, 0.5, -0.02), (10.5, 0.82, 0.56, -0.06), (11.0, 0.9, 0.6, -0.08), (11.45, 0.94, 0.6, -0.06),
         (11.9, 0.96, 0.56, -0.02), (12.3, 0.9, 0.48, 0.02), (12.55, 0.72, 0.4, 0.04), (12.7, 0.26, 0.24, 0.04)]
CHEST_BUMPS = [
    (32, 1, 11.2, 0.26, 22, 0.3),   # bust
    (0, 0, 11.1, -0.05, 8, 0.4),      # between
    (60, 1, 10.6, -0.04, 22, 0.14),  # rib cage edge
    (180, 0, 11.4, -0.04, 10, 0.6),   # spine groove
    (150, 1, 11.9, 0.05, 20, 0.3),    # shoulder blades
]

def tube(rows, m):
    return loft([(V(0, dy, z), (0, 0, 1), (1, 0, 0), rx, ry) for z, rx, ry, dy in rows], m)

def bones():
    B = "bone"; r = 0.07
    for z0, z1 in ((8.7, 9.6), (9.6, 10.6), (10.6, 11.8), (11.8, 12.75)): rod(V(0, 0.32, z0), V(0, 0.3, z1), r * 1.3, B)   # spine
    rod(NECK, HEAD + V(0, 0.1, -0.5), r, B)
    for i in range(6):   # ribs as rings
        z = 10.55 + 0.28 * i; w = 0.62 + 0.25 * math.sin(math.pi * (i + 1) / 7)
        ring(V(0, 0.0, z), 1.0, 0.035, (0, 0, 1), B).scale = (w, w * 0.68, 1)
    for s in (-1, 1): ball(V(s * 0.5, 0.16, 8.75), 0.5, B, (0.9, 0.5, 1.0))   # iliac wings
    ball(V(0, 0.3, 8.4), 0.26, B, (1, 0.8, 1.4))   # sacrum
    for s in (-1, 1):
        rod(NECK + V(0, -0.1, -0.15), SHOULDER(s), r, B)          # clavicle
        ball(SHOULDER(s), 0.14, B); rod(SHOULDER(s), ELBOW(s), r, B); ball(ELBOW(s), 0.11, B); rod(ELBOW(s), WRIST(s), r * 0.9, B)
        ball(HIP(s), 0.18, B); rod(HIP(s), HIP(s) + V(s * 0.3, 0, -0.1), r, B)   # femoral head and neck
        rod(HIP(s) + V(s * 0.3, 0, -0.1), KNEE(s), r * 1.2, B); ball(KNEE(s), 0.14, B)
        rod(KNEE(s), ANKLE(s), r * 1.1, B); ball(ANKLE(s), 0.1, B)
        rod(ANKLE(s), ANKLE(s) + V(0, -0.32, -1.35), r, B)

def torso():
    # pelvis + lower abdomen, one shell; leg sockets cut from the underside like a doll's hips
    pel = sculpt(PELVIS, PELVIS_BUMPS, SH)
    for s in (-1, 1): cut(pel, V(s * 0.96, 0.08, 7.35), 0.78, (1.15, 1.25, 1.1))   # high-cut leg openings
    ball(WAIST, 0.62, J, (1.15, 0.8, 0.7))                       # waist ball
    # chest: socket for the waist ball below, shoulder sockets at the sides, a bust from the side
    ch = sculpt(CHEST, CHEST_BUMPS, SH)
    cut(ch, WAIST, 0.68, (1.15, 0.85, 0.75))
    for s in (-1, 1): cut(ch, SHOULDER(s), 0.36)
    # neck: a ball at each end
    ball(NECK, 0.2, J); rod(NECK, HEAD + V(0, 0.04, -0.6), 0.15, J); ball(HEAD + V(0, 0.04, -0.62), 0.2, J)

def leg(s):
    h, k, a = HIP(s), KNEE(s), ANKLE(s)
    # thigh: one sculpted shell, domed top sitting below the socket, the inner top swelling in
    # toward the crotch so it nearly meets the socket edge; a dark twist seam a third of the way down
    X = lambda z: h.x + (k.x - h.x) * (h.z - z) / (h.z - k.z)
    rows = [(4.77, 0.31, 0.34, -0.01), (5.4, 0.41, 0.45, 0.02), (6.2, 0.51, 0.55, 0.06), (7.0, 0.56, 0.61, 0.09),
            (7.55, 0.53, 0.57, 0.07), (7.82, 0.42, 0.46, 0.04), (7.95, 0.2, 0.22, 0.02)]
    sculpt([(z, rx, ry, dy, X(z)) for z, rx, ry, dy in rows],
           [(-s * 90, 0, 7.55, 0.2, 38, 0.32), (s * 90, 0, 6.9, 0.05, 40, 0.6), (180, 0, 7.0, 0.04, 50, 0.5)], SH)
    zt = 6.55; ring(V(X(zt), 0.08, zt), 0.555, 0.035, (0, 0, 1), J)   # twist seam
    # double-jointed knee: a separate knee piece between two balls
    ball(k + V(0, 0, 0.18), 0.22, J); ball(k - V(0, 0, 0.18), 0.22, J)
    ball(k + V(0, -0.06, 0), 0.3, SH, (1.0, 0.95, 0.85))
    limb(k - V(0, 0, 0.36), a + V(0, 0, 0.26), [(0, 0.29, 0.32, 0.01), (0.2, 0.31, 0.4, 0.1), (0.5, 0.27, 0.34, 0.07), (0.9, 0.2, 0.21, 0.01), (1.0, 0.18, 0.19, 0)], m=SH, side=(1, 0, 0))
    ball(a, 0.19, J)
    toe = a + V(0, -0.32, -1.35)
    limb(a - V(0, 0, 0.12), toe, [(0, 0.2, 0.22, 0), (0.55, 0.17, 0.15, 0), (1.0, 0.05, 0.05, 0)], m=SH, side=(1, 0, 0))

def arm(s):
    sh, el, wr = SHOULDER(s), ELBOW(s), WRIST(s)
    ball(sh, 0.32, J)
    d = el - sh
    limb(sh + d.normalized() * 0.2, el - d.normalized() * 0.2, [(0, 0.27, 0.27, 0), (0.5, 0.25, 0.25, 0), (1, 0.2, 0.2, 0)], m=SH, side=(0, 1, 0))
    ball(el, 0.18, J)
    e = wr - el
    limb(el + e.normalized() * 0.18, wr - e.normalized() * 0.1, [(0, 0.19, 0.19, 0), (0.3, 0.21, 0.2, 0), (1, 0.14, 0.13, 0)], m=SH, side=(0, 1, 0))
    ball(wr, 0.11, J)
    bpy.ops.mesh.primitive_cube_add(size=1, location=wr + V(0, 0, -0.32)); hd = bpy.context.object; hd.scale = (0.14, 0.24, 0.42); smooth(link(hd, SH), 0.05)

def build():
    global SH
    mats()
    if MODE in ("bones", "xray"): bones()
    if MODE == "bones": return
    if MODE == "xray": SH = "frost"
    torso()
    for s in (-1, 1): leg(s); arm(s)
    helm(HEAD, 1.2)

if __name__ == "__main__":
    MODE, out = sys.argv[1], sys.argv[2]
    scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    yaw = float(sys.argv[4]) if len(sys.argv) > 4 else 0
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    build()
    close = len(sys.argv) > 5    # close-up on the torso: [scale] [yaw] close
    lo, hi = (V(-1.5, -1, 7.0), V(1.5, 1, 12.0)) if close else (V(-2, -1, 0), V(2, 1, 15.3))
    fly.studio(sc, target=(lo + hi) / 2, dist=(6 if close else 16) * 3.6, lens=90, yaw=yaw, pitch=5, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
