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
HIP = lambda s: V(s * 0.66, 0.06, 7.95)
KNEE = lambda s: V(s * 0.48, -0.04, 4.45)
ANKLE = lambda s: V(s * 0.42, 0.16, 1.35)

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
    pel = tube([(7.62, 0.5, 0.5, 0.14), (7.85, 0.98, 0.68, 0.2), (8.3, 1.08, 0.74, 0.24), (8.75, 1.02, 0.68, 0.2),
                (9.2, 0.84, 0.56, 0.1), (9.6, 0.7, 0.48, 0.04), (9.95, 0.7, 0.48, 0.0), (10.2, 0.58, 0.4, 0.0), (10.32, 0.3, 0.24, 0.0)], SH)
    for s in (-1, 1): cut(pel, HIP(s) + V(s * 0.16, 0, -0.22), 0.62, (1, 1.2, 1))   # high-cut leg openings
    ball(WAIST, 0.62, J, (1.15, 0.8, 0.7))                       # waist ball
    # chest: socket for the waist ball below, shoulder sockets at the sides, a bust from the side
    ch = tube([(10.2, 0.8, 0.54, -0.02), (10.5, 0.88, 0.66, -0.12), (11.0, 0.95, 0.76, -0.22), (11.45, 0.96, 0.72, -0.2),
               (11.9, 0.98, 0.6, -0.06), (12.3, 0.98, 0.5, 0.02), (12.55, 0.72, 0.4, 0.04), (12.7, 0.26, 0.24, 0.04)], SH)
    cut(ch, WAIST, 0.68, (1.15, 0.85, 0.75))
    for s in (-1, 1): cut(ch, SHOULDER(s), 0.36)
    # neck: a ball at each end
    ball(NECK, 0.2, J); rod(NECK, HEAD + V(0, 0.04, -0.6), 0.15, J); ball(HEAD + V(0, 0.04, -0.62), 0.2, J)

def leg(s):
    h, k, a = HIP(s), KNEE(s), ANKLE(s)
    ball(h, 0.46, SH)                                             # thigh top: a ball held in the pelvis
    d = (k - h); seam = h + d * 0.3
    limb(h, seam, [(0, 0.46, 0.5, 0.0), (0.5, 0.48, 0.52, 0.03), (1.0, 0.44, 0.48, 0.02)], m=SH, side=(1, 0, 0))
    rod(seam - d.normalized() * 0.02, seam + d.normalized() * 0.05, 0.4, J)   # thigh twist cut
    limb(seam + d.normalized() * 0.06, k + V(0, 0, 0.32), [(0, 0.43, 0.47, 0.02), (0.5, 0.38, 0.42, 0.0), (1.0, 0.3, 0.33, -0.01)], m=SH, side=(1, 0, 0))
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
    lo, hi = V(-2, -1, 0), V(2, 1, 15.3)
    fly.studio(sc, target=(lo + hi) / 2, dist=16 * 3.6, lens=90, yaw=yaw, pitch=5, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
