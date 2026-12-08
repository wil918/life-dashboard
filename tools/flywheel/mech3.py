# Mech look, round 3: a feminine frame closer to the user's first ref. One smooth lofted body shell
# (thighs into hips, a narrow waist, ribcage and chest) in grey, with white angular plates laid
# over it, long legs, slim arms, narrow shoulders, the mechanical face, floating blade wings.
# Z-up, faces -Y, right hand at -X.  python3 mech3.py <stage5|stage4|body> <out.png> [scale] [yaw]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy, bmesh
from mathutils import Vector
import fly
from fly import link, smooth, M
import mech as MC
import mech2 as M2
from mech2 import V, rod, ball, ring, plate, helm, held, wing

def suit():
    if "suit" not in M: fly.mat("suit", (0.085, 0.088, 0.095), 0.32, metal=0.35, coat=0.5)

def loft(rings, m, n=28, subsurf=2):
    """rings: [(centre, axis, side, rx, ry)] -> a closed smooth tube through ellipses."""
    me = bpy.data.meshes.new("loft"); bm = bmesh.new(); vs = []
    for c, ax, side, rx, ry in rings:
        c, ax = Vector(c), Vector(ax).normalized()
        u = (Vector(side) - ax * Vector(side).dot(ax)).normalized(); w = ax.cross(u)
        vs.append([bm.verts.new(c + u * (rx * math.cos(2 * math.pi * i / n)) + w * (ry * math.sin(2 * math.pi * i / n))) for i in range(n)])
    for A, B in zip(vs, vs[1:]):
        for i in range(n): j = (i + 1) % n; bm.faces.new((A[i], A[j], B[j], B[i]))
    bm.faces.new(vs[0][::-1]); bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("loft", me); fly.COL.objects.link(ob); link(ob, m)
    for p in ob.data.polygons: p.use_smooth = True
    if subsurf: s = ob.modifiers.new("s", 'SUBSURF'); s.levels = subsurf; s.render_levels = subsurf
    return ob

def limb(a, b, radii, m="suit", side=(1, 0, 0), back=None):
    """A tapered limb from a to b; radii = [(t, rx, ry, dy)] where dy shifts the section back (calf, thigh)."""
    a, b = Vector(a), Vector(b); ax = b - a
    rings = [(a + ax * t + V(0, dy, 0), ax, side, rx, ry) for t, rx, ry, dy in radii]
    return loft(rings, m)

# ---------- the body shell ----------
BODY = [  # z, rx (width), ry (depth), dy (back), from the crotch to the neck
    (8.25, 0.42, 0.38, 0.05), (8.6, 0.98, 0.62, 0.05), (9.0, 1.14, 0.7, 0.06), (9.45, 1.02, 0.64, 0.05),
    (9.95, 0.66, 0.5, 0.02), (10.3, 0.64, 0.5, 0.0), (10.7, 0.8, 0.56, -0.02), (11.15, 0.95, 0.66, -0.06),
    (11.55, 0.98, 0.66, -0.05), (11.95, 0.9, 0.56, 0.0), (12.3, 0.78, 0.46, 0.04), (12.6, 0.38, 0.32, 0.04), (12.95, 0.24, 0.24, 0.02)]

def body(wings=True):
    suit()
    loft([(V(0, dy, z), (0, 0, 1), (1, 0, 0), rx, ry) for z, rx, ry, dy in BODY], "suit")
    f = V(0, -1, 0)
    # hip plates: a white band low on each hip, a narrow front plate dropping to a point
    for s in (-1, 1):
        plate(V(s * 0.55, -0.45, 9.35), V(s * 1.12, -0.12, 8.7), 0.55, 0.38, V(s * 0.6, -1, 0), V(0, 0, 1), th=0.05, off=0.06, cham=0.5)
        plate(V(s * 1.0, 0.05, 9.25), V(s * 1.05, 0.25, 8.55), 0.7, 0.42, V(s, 0, 0), V(0, 1, 0), th=0.05, off=0.12, m="panel2", cham=0.5)
    plate(V(0, -0.66, 9.25), V(0, -0.5, 8.45), 0.62, 0.18, f, V(1, 0, 0), th=0.05, off=0.0, tip=0.12, cham=0.4)
    # abdomen: three short white plates in a column, narrowing to the waist, a light between
    for i, (z0, w0, w1, y) in enumerate(((9.55, 0.7, 0.52, -0.58), (9.98, 0.5, 0.48, -0.5), (10.36, 0.5, 0.62, -0.52))):
        plate(V(0, y, z0), V(0, y - 0.02, z0 + 0.36), w0, w1, f, V(1, 0, 0), th=0.04, off=0.0, m="panel" if i != 1 else "panel2", cham=0.45)
    ball(V(0, -0.56, 9.93), 0.035, "light")
    # chest: two shaped plates meeting at a centre seam, a collar plate, a small core light under them
    for s in (-1, 1):
        plate(V(s * 0.12, -0.68, 10.95), V(s * 0.62, -0.62, 11.95), 0.42, 0.58, V(s * 0.25, -1, 0.2), V(0, 0, 1), th=0.05, off=0.02, cham=0.5)
        plate(V(s * 0.65, -0.4, 11.7), V(s * 1.0, -0.15, 12.25), 0.42, 0.3, V(s * 0.7, -0.7, 0.3), V(0, 0, 1), th=0.04, off=0.02, m="panel2", cham=0.5)
    plate(V(0, -0.45, 12.25), V(0, -0.3, 12.6), 0.9, 0.5, V(0, -1, 0.6), V(1, 0, 0), th=0.04, off=0.0, cham=0.5)
    ring(V(0, -0.69, 10.82), 0.07, 0.012, (0, -1, 0)); ball(V(0, -0.7, 10.82), 0.03, "light")
    # back: a dark spine block, a light line, the wing mounts
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.66, 11.5)); bp = bpy.context.object; bp.scale = (0.7, 0.3, 1.2); smooth(link(bp, "dark"), 0.05)
    plate(V(0, 0.82, 10.95), V(0, 0.82, 12.0), 0.04, 0.04, V(0, 1, 0), V(1, 0, 0), th=0.02, m="light", cham=0, bevel=0)
    if wings:
        for s in (-1, 1): wing(V(s * 0.2, 0.75, 11.9), s, 0.8)
    return V(-1.12, 0.02, 12.35), V(1.12, 0.02, 12.35), V(0, 0, 13.65)

def leg(s, knee_fwd=0.22):
    """Long legs: full thighs tapering to slim knees, shaped calves, pointed feet."""
    hip = V(s * 0.58, 0.05, 8.75); knee = V(s * 0.4, -knee_fwd, 4.95); ankle = V(s * 0.38, 0.08, 1.05)
    limb(hip, knee, [(0, 0.62, 0.6, 0), (0.12, 0.6, 0.6, 0.02), (0.45, 0.48, 0.48, 0.03), (0.8, 0.34, 0.33, 0.02), (1.0, 0.27, 0.27, 0)], side=(1, 0, 0))
    limb(knee, ankle, [(0, 0.27, 0.27, 0), (0.2, 0.3, 0.34, 0.08), (0.42, 0.27, 0.3, 0.06), (0.8, 0.18, 0.19, 0.01), (1.0, 0.15, 0.15, 0)], side=(1, 0, 0))
    ball(knee, 0.24, "dark")
    f, sd = V(0, -1, 0), V(1, 0, 0)
    # thigh: a white front plate, an outer side plate, a lit line
    plate(hip + V(0, -0.42, -0.55), knee + V(0, -0.2, 0.75), 0.7, 0.42, f, sd, th=0.05, off=0.06, cham=0.5)
    plate(hip + V(s * 0.5, 0.0, -0.4), knee + V(s * 0.26, 0, 1.1), 0.62, 0.34, V(s, 0, 0), V(0, 1, 0), th=0.05, off=0.04, m="panel2", cham=0.5)
    plate(hip + V(0, -0.5, -1.4), hip + V(0, -0.47, -2.2), 0.035, 0.035, f, sd, th=0.02, off=0.02, m="light", cham=0, bevel=0)
    # knee cap, shin greave to a point at the ankle, a dark calf plate
    plate(knee + V(0, -0.22, 0.32), knee + V(0, -0.27, -0.42), 0.42, 0.3, f, sd, th=0.07, off=0.02, tip=0.15, cham=0.5)
    plate(knee + V(0, -0.3, -0.55), ankle + V(0, -0.14, 0.4), 0.5, 0.24, f, sd, th=0.05, off=0.02, tip=0.2, cham=0.5)
    plate(knee + V(0, 0.35, -0.5), ankle + V(0, 0.18, 0.9), 0.5, 0.22, V(0, 1, 0), sd, th=0.05, off=0.0, m="dark", cham=0.5)
    # pointed foot on a raised heel
    toe = ankle + V(0, -1.3, -0.82)
    ball(ankle, 0.15, "metal")
    plate(ankle + V(0, 0.05, -0.05), toe, 0.4, 0.16, V(0, -0.3, 1), sd, th=0.09, off=0.02, tip=0.28, cham=0.5)
    plate(ankle + V(0, 0.12, -0.25), toe + V(0, 0, -0.08), 0.34, 0.12, V(0, 0, -1), sd, th=0.06, m="dark", tip=0.2, cham=0.5)
    plate(ankle + V(0, 0.15, -0.18), ankle + V(0, 0.3, -0.95), 0.12, 0.05, V(0, 1, 0), sd, th=0.06, m="satin", cham=0)  # heel strut
    return toe

def arm(sh, s, hand=None):
    elbow = sh + V(s * 0.28, 0.12, -2.25); hand = Vector(hand) if hand else elbow + V(s * 0.08, -0.45, -2.0)
    limb(sh, elbow, [(0, 0.24, 0.24, 0), (0.3, 0.22, 0.22, 0), (1.0, 0.15, 0.15, 0)], side=(0, 1, 0))
    limb(elbow, hand, [(0, 0.15, 0.15, 0), (0.25, 0.18, 0.17, 0), (1.0, 0.11, 0.1, 0)], side=(0, 1, 0))
    ball(sh, 0.3, "panel"); ball(elbow, 0.16, "dark")
    plate(sh + V(-s * 0.05, 0, 0.3), sh + V(s * 0.42, 0, -0.42), 0.6, 0.42, V(s, 0, 0.6), V(0, 1, 0), th=0.05, off=0.2, tip=0.1, cham=0.5)
    plate(elbow + (hand - elbow) * 0.15, elbow + (hand - elbow) * 0.85, 0.36, 0.26, V(s, -0.2, 0), V(0, 1, 0), th=0.05, off=0.14, cham=0.5)
    plate(elbow + (hand - elbow) * 0.3, elbow + (hand - elbow) * 0.6, 0.03, 0.03, V(s, -0.2, 0), V(0, 1, 0), th=0.02, off=0.2, m="light", cham=0, bevel=0)
    ring(elbow + (hand - elbow) * 0.92, 0.12, 0.01, hand - elbow)
    bpy.ops.mesh.primitive_cube_add(size=1, location=hand); h = bpy.context.object; h.scale = (0.17, 0.22, 0.3); smooth(link(h, "dark"), 0.04)
    return hand

def stage5():
    suit()
    for s in (-1, 1): leg(s)
    shR, shL, head = body()
    hR = arm(shR, -1); arm(shL, 1)
    rod(V(0, 0.02, 12.9), head + V(0, 0, -0.45), 0.13, "suit")
    helm(head, 0.82)
    held("late_cleaver", hR, (-0.7, -0.45, -0.55), 1.05)

def body_only():
    suit()
    for s in (-1, 1): leg(s)
    shR, shL, head = body(wings=False)
    arm(shR, -1); arm(shL, 1)
    rod(V(0, 0.02, 12.9), head + V(0, 0, -0.45), 0.13, "suit")
    helm(head, 0.82)

STAGES = {"stage5": stage5, "body": body_only}

if __name__ == "__main__":
    shot, out = sys.argv[1], sys.argv[2]
    scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    yaw = float(sys.argv[4]) if len(sys.argv) > 4 else -28
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    STAGES[shot]()
    lo, hi = MC.ground()
    size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
    fly.studio(sc, target=(lo + hi) / 2, dist=size * 2.0, lens=50, yaw=yaw, pitch=6, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
