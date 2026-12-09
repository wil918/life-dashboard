# Mech look, round 14: angled inset lines instead of stuck-on plates, and mechanical joint sections.
# The shells are cut at angles near every joint (boolean half-spaces), leaving gaps where dark
# mechanisms show: a segmented waist, hip pivots, knee axles with pistons, ankle ring stacks, elbow hinges.
# python3 mech9.py <out.png> [scale] [yaw] [close]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector
import fly
from fly import link, smooth
import mech6 as M
from mech7 import patch, surf
from mech8 import mats, dot, L, D, J
from mech6 import V, ball, ring, rod, plate, helm, sculpt, cut, HIP, KNEE, ANKLE, SHOULDER, ELBOW, WRIST, WAIST, NECK, HEAD

def slice_(ob, p, n):
    """Remove everything on the +n side of the plane through p."""
    n = Vector(n).normalized(); p = Vector(p)
    bpy.ops.mesh.primitive_cube_add(size=20, location=p + n * 10); c = bpy.context.object
    c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = n.to_track_quat('Z', 'Y')
    c.hide_render = True; c.hide_viewport = True
    m = ob.modifiers.new("slice", 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c; m.solver = 'EXACT'
    return ob

def groove(rows, bumps, pts, w=0.026, m=J, step=0.025):
    """An inset line along a path of (angle deg, z) points on a shell."""
    import bmesh
    samp = []
    for (a0, z0), (a1, z1) in zip(pts, pts[1:]):
        p0, p1 = surf(rows, bumps, z0, a0, 0), surf(rows, bumps, z1, a1, 0)
        n = max(2, int((p1 - p0).length / step))
        for i in range(n): t = i / n; samp.append((a0 + (a1 - a0) * t, z0 + (z1 - z0) * t))
    samp.append(pts[-1])
    P = [surf(rows, bumps, z, a, 0.004) for a, z in samp]
    me = bpy.data.meshes.new("groove"); bm = bmesh.new(); prev = None
    for i, p in enumerate(P):
        tg = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        c = surf(rows, bumps, samp[i][1], samp[i][0], -0.3); nrm = (p - c); nrm.z = 0; nrm.normalize()
        sd = tg.cross(nrm).normalized() * (w / 2)
        cur = (bm.verts.new(p + sd), bm.verts.new(p - sd))
        if prev: bm.faces.new((prev[0], prev[1], cur[1], cur[0]))
        prev = cur
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("groove", me); fly.COL.objects.link(ob); link(ob, m)
    so = ob.modifiers.new("t", 'SOLIDIFY'); so.thickness = 0.014; so.offset = 0
    return ob

def mirror_pts(pts): return [(-a, z) for a, z in pts]

def grooves(rows, bumps, pts, **k):
    groove(rows, bumps, pts, **k); groove(rows, bumps, mirror_pts(pts), **k)

def torso():
    C, CB, Pv, PB = M.CHEST, M.CHEST_BUMPS, M.PELVIS, M.PELVIS_BUMPS
    pel = sculpt(Pv, PB, L)
    for s in (-1, 1): cut(pel, V(s * 0.96, 0.08, 7.35), 0.78, (1.15, 1.25, 1.1))
    slice_(pel, V(0, 0, 9.95), (0, 0, 1))                          # pelvis ends well below the chest
    ch = sculpt(C, CB, L)
    for s in (-1, 1):
        cut(ch, SHOULDER(s), 0.36)
        slice_(ch, V(0, 0, 10.45), (s * 0.22, 0, -1))              # chest bottom cut to a point at the centre
    # waist: a dark segmented column with gaps between its rings
    rod(V(0, 0.05, 9.7), V(0, 0.02, 10.75), 0.34, J)
    for i, z in enumerate((9.98, 10.18, 10.38)):
        r = 0.5 + 0.03 * i
        bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=1, depth=0.12, location=(0, 0.03, z)); o = bpy.context.object
        o.scale = (r * 1.12, r * 0.8, 1); smooth(link(o, D), 0.03)
    for s in (-1, 1): rod(V(s * 0.38, 0.25, 9.75), V(s * 0.42, 0.25, 10.6), 0.035, "metal")   # side pistons
    # neck
    ball(NECK, 0.2, J); rod(NECK, HEAD + V(0, 0.04, -0.6), 0.15, J); ball(HEAD + V(0, 0.04, -0.62), 0.2, J)
    # dark centre panel, now with angled edges
    patch(C, CB, -14, 14, 10.7, 11.95, m=D, off=0.015, th=0.025, bot=0.6, top=-0.8)
    # belly window: a cavity behind dark frosted glass, a lit core inside
    if "smoke" not in fly.M: fly.mat("smoke", (0.05, 0.06, 0.075), 0.22, trans=1.0)
    cut(pel, V(0, -0.2, 8.75), 0.4, (0.95, 1.2, 2.7))
    ball(V(0, 0.02, 8.75), 0.4, D, (0.95, 0.6, 2.6))                     # dark back wall of the cavity
    patch(Pv, PB, -24, 24, 7.55, 9.9, m="smoke", off=0.0, th=0.03, bot=0.8, top=0.1)
    rod(V(0, -0.24, 8.0), V(0, -0.24, 9.55), 0.07, "light")             # the core: a lit rod
    for z in (8.2, 8.55, 8.95, 9.3): ring(V(0, -0.24, z), 0.13, 0.025, (0, 0, 1), m=D)
    ball(V(0, -0.26, 8.75), 0.13, "light")
    for z in (7.95, 9.6): rod(V(0, -0.24, z - 0.06), V(0, -0.24, z + 0.06), 0.12, "metal")
    # chest lines: collar diagonals, a chevron under the bust, side cuts
    grooves(C, CB, [(10, 12.45), (40, 12.05), (70, 11.95), (100, 12.15)])
    grooves(C, CB, [(16, 11.2), (40, 10.85), (70, 10.8), (92, 11.05)])
    grooves(C, CB, [(92, 11.05), (100, 11.9)])
    grooves(C, CB, [(135, 12.2), (160, 11.7), (180, 11.6)])
    # pelvis lines: along the hip groove into the crotch, a diagonal over each hip, a cut across the back
    grooves(Pv, PB, [(66, 8.7), (40, 8.2), (24, 7.75)])
    grooves(Pv, PB, [(66, 8.7), (95, 9.25)])
    grooves(Pv, PB, [(95, 9.25), (125, 9.05), (150, 9.3), (180, 9.15)])
    grooves(Pv, PB, [(110, 8.2), (140, 8.75)])
    # hip armour: dark angled blades over the thigh tops
    for s in (-1, 1):
        plate(V(s * 1.08, 0.1, 8.85), V(s * 1.28, 0.22, 7.75), 0.82, 0.46, V(s, 0.1, 0), V(0, 1, 0), th=0.07, m=D, tip=0.22, cham=0.5)
        plate(V(s * 1.18, -0.08, 8.55), V(s * 1.3, 0.0, 8.0), 0.1, 0.08, V(s, 0.1, 0), V(0, 1, 0), th=0.03, off=0.05, m="light", cham=0, bevel=0)

def leg(s):
    h, k, a = HIP(s), KNEE(s), ANKLE(s)
    X = lambda z: h.x + (k.x - h.x) * (h.z - z) / (h.z - k.z)
    TR = [(z, rx, ry, dy, X(z)) for z, rx, ry, dy in [(4.6, 0.3, 0.33, -0.01), (5.4, 0.41, 0.45, 0.02), (6.2, 0.51, 0.55, 0.06),
          (7.0, 0.56, 0.61, 0.09), (7.55, 0.53, 0.57, 0.07), (7.82, 0.42, 0.46, 0.04), (7.95, 0.2, 0.22, 0.02)]]
    TB = [(-s * 90, 0, 7.55, 0.2, 38, 0.32), (s * 90, 0, 6.9, 0.05, 40, 0.6), (180, 0, 7.0, 0.04, 50, 0.5)]
    th = sculpt(TR, TB, L)
    slice_(th, V(X(5.0), -0.4, 4.85), (0, 0.45, -1))           # thigh ends lower at the front, over the knee
    # hip pivot showing in the gap at the top of the thigh
    rod(V(X(7.6) - s * 0.1, 0.08, 7.6), V(X(7.6) + s * 0.62, 0.08, 7.6), 0.16, D)
    # lines: a diagonal from the inner top down across the front, a long side line, the twist cut
    groove(TR, TB, [(-s * 70, 7.45), (-s * 20, 6.7), (s * 40, 6.45), (s * 80, 6.5)])
    groove(TR, TB, [(s * 80, 6.5), (s * 120, 6.6), (s * 180, 6.75), (-s * 120, 6.6), (-s * 70, 7.45)])
    groove(TR, TB, [(s * 75, 6.4), (s * 72, 5.4), (s * 40, 5.05)])
    groove(TR, TB, [(-s * 55, 6.55), (-s * 50, 5.3), (-s * 25, 4.98)])
    patch(TR, TB, -8, 8, 5.15, 6.05, m=D, off=0.01, th=0.025, top=0.5, bot=0.3)
    dot(V(X(6.95) - s * 0.15, -0.6, 6.95), (0, -1, 0))
    c = V(X(7.0) + s * 0.6, 0.12, 7.0); ball(c, 0.26, D, (0.35, 1, 1)); ring(c + V(s * 0.08, 0, 0), 0.18, 0.02, (s, 0, 0), m="light")
    # knee section: an axle across, side discs, a light angled cap, pistons behind
    rod(k + V(-0.34, 0.02, 0), k + V(0.34, 0.02, 0), 0.2, J)
    for q in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.24, depth=0.08, location=k + V(q * 0.3, 0.02, 0)); o = bpy.context.object
        o.rotation_euler = (0, math.pi / 2, 0); smooth(link(o, D), 0.02)
        rod(k + V(q * 0.16, 0.26, 0.55), k + V(q * 0.16, 0.24, -0.55), 0.035, "metal")
    plate(k + V(0, -0.26, 0.28), k + V(0, -0.3, -0.3), 0.36, 0.2, V(0, -1, 0), V(1, 0, 0), th=0.07, m=L, tip=0.12, cham=0.55)
    # shin: cut high at the front, low at the back; a chevron, side lines, a slot
    Y = lambda z: a.y + (k.y - a.y) * (z - a.z) / (k.z - a.z)
    XS = lambda z: a.x + (k.x - a.x) * (z - a.z) / (k.z - a.z)
    zb, zk = a.z + 0.1, k.z - 0.2; Ln = zk - zb
    SR = [(zb + Ln * (1 - t), rx, ry, dy + Y(zb + Ln * (1 - t)), XS(zb + Ln * (1 - t))) for t, rx, ry, dy in
          [(1.0, 0.17, 0.18, 0), (0.9, 0.2, 0.21, 0.01), (0.5, 0.27, 0.34, 0.07), (0.2, 0.31, 0.4, 0.1), (0.0, 0.3, 0.33, 0.01)]]
    sh = sculpt(SR, [], L)
    slice_(sh, V(XS(zk), Y(zk), zk - 0.15), (0, 0.55, 1))
    slice_(sh, V(XS(zb), Y(zb), zb + 0.4), (0, -0.5, -1))
    groove(SR, [], [(-40, zk - 0.35), (0, zk - 0.85), (40, zk - 0.35)])
    groove(SR, [], [(-s * 70, zk - 0.9), (-s * 75, zb + 1.0), (-s * 40, zb + 0.6)])
    groove(SR, [], [(s * 90, zk - 0.7), (s * 100, zb + 0.9), (s * 140, zb + 0.75)])
    patch(SR, [], -10, 10, zk - 1.6, zk - 0.95, m=D, off=0.01, th=0.025, bot=0.6)
    # ankle section: a stack of dark rings with gaps, the ball, foot and fins
    for i in range(3): ring(V(a.x, a.y, a.z + 0.45 - 0.11 * i), 0.17 - 0.01 * i, 0.04, (0, 0, 1), m=D)
    rod(V(a.x, a.y, a.z + 0.55), V(a.x, a.y, a.z), 0.1, J)
    ball(a, 0.19, J)
    toe = a + V(0, -0.32, -1.35)
    ft = M.limb(a - V(0, 0, 0.12), toe, [(0, 0.22, 0.24, 0), (0.55, 0.18, 0.16, 0), (1.0, 0.05, 0.05, 0)], m=L, side=(1, 0, 0))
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
    UA = vrows(sh + V(0, 0, -0.15), el + V(0, 0, 0.05), [(0, 0.27, 0.27), (0.5, 0.25, 0.25), (1, 0.2, 0.2)])
    FA = vrows(el + V(0, 0, -0.05), wr + V(0, 0, 0.1), [(0, 0.19, 0.19), (0.25, 0.23, 0.22), (1, 0.15, 0.14)])
    ua = sculpt(UA, [], L); fa = sculpt(FA, [], L)
    slice_(ua, el + V(0, 0, 0.22), (0, -0.6, -1))       # upper arm ends higher at the front
    slice_(fa, el + V(0, 0, -0.2), (0, -0.6, 1))        # forearm starts lower at the front
    # elbow hinge: an axle and side plates in the gap
    rod(el + V(-0.2, 0, 0), el + V(0.2, 0, 0), 0.13, J)
    for q in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.16, depth=0.05, location=el + V(q * 0.18, 0, 0)); o = bpy.context.object
        o.rotation_euler = (0, math.pi / 2, 0); smooth(link(o, D), 0.02)
    groove(UA, [], [(s * 20, UA[-1][0] - 0.3), (s * 90, UA[-1][0] - 0.55), (s * 160, UA[-1][0] - 0.3)])
    groove(FA, [], [(-s * 30, FA[0][0] + 0.15), (s * 60, FA[0][0] + 0.4), (s * 150, FA[0][0] + 0.2)])
    groove(FA, [], [(s * 60, FA[0][0] + 0.4), (s * 70, FA[-1][0] - 0.2)])
    # shoulder: an angled cap over the joint
    plate(sh + V(s * 0.08, 0, 0.42), sh + V(s * 0.28, 0, -0.6), 0.66, 0.5, V(s, 0, 0.25), V(0, 1, 0), th=0.06, off=0.24, m=L, tip=0.3, cham=0.45)
    ball(wr, 0.11, J)
    bpy.ops.mesh.primitive_cube_add(size=1, location=wr + V(0, 0, -0.32)); hd = bpy.context.object; hd.scale = (0.14, 0.24, 0.42); smooth(link(hd, D), 0.05)

def build():
    mats()
    torso()
    for s in (-1, 1): leg(s); arm(s)
    helm(HEAD, 1.2)

if __name__ == "__main__":
    out = sys.argv[1]
    scale = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
    yaw = float(sys.argv[3]) if len(sys.argv) > 3 else 0
    close = sys.argv[4] if len(sys.argv) > 4 else ""
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    build()
    box = {"": (V(-2, -1, 0), V(2, 1, 15.3), 16), "close": (V(-1.5, -1, 7.0), V(1.5, 1, 12.0), 6), "legs": (V(-1.5, -1, 0.5), V(1.5, 1, 7.5), 7.5)}[close]
    lo, hi, d = box
    fly.studio(sc, target=(lo + hi) / 2, dist=d * 3.6, lens=90, yaw=yaw, pitch=5, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
