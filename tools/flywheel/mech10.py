# Mech look, round 16: clear glass shells over a chrome frame (ref: chrome-and-clear figure), a
# cell-tower array on the back (white radomes, galvanised brackets, cables), violin f-hole lines on the
# torso, thicker thighs and a fuller bust. Built on the round 14 sections.
# Round 14 notes: angled inset lines instead of stuck-on plates, and mechanical joint sections.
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
import mech8
from mech8 import dot
L, D, J = "shellL", "chrome", "chrome"
mech8.J = J
from mech6 import V, ball, ring, rod, plate, helm, sculpt, cut, SHOULDER, ELBOW, WRIST, WAIST, NECK, HEAD
# legs per the user's sketch: thigh tops high and wide under the hips, tapering hard so the knees nearly meet
HIP = lambda s: V(s * 0.84, 0.08, 7.75)
KNEE0 = lambda s: V(s * 0.37, -0.04, 4.45)     # the thigh's taper is still laid out on these
LEG_DROP = 0.27    # 2026-12-09: the whole leg below the hip moved down with the thigh (user)
KNEE = lambda s: KNEE0(s) - V(0, 0, LEG_DROP)
ANKLE = lambda s: V(s * 0.33, 0.16, 1.35 - LEG_DROP)
SHOULDER = lambda s: M.SHOULDER(s) + V(s * 0.08, 0, 0)    # shoulders set a little further out
ELBOW = lambda s: M.ELBOW(s) + V(s * 0.08, 0, 0)
WRIST = lambda s: M.WRIST(s) + V(s * 0.08, 0, 0)
THIGH_DROP = 0.27   # user's move in Blender (2026-12-09): thighs sit 0.27 lower, 0.006 further in
TOFF = lambda s: V(-s * 0.006, 0, -THIGH_DROP)
CHEST_DROP = 0.35   # the chest, arms and head sit this much lower: a shorter torso
SHELLS = {}   # (part, side) -> the limb's base shell object, for templates and hard-surface passes

def slice_(ob, p, n):
    """Remove everything on the +n side of the plane through p."""
    n = Vector(n).normalized(); p = Vector(p)
    bpy.ops.mesh.primitive_cube_add(size=20, location=p + n * 10); c = bpy.context.object
    c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = n.to_track_quat('Z', 'Y')
    c.hide_render = True; c.hide_viewport = True
    m = ob.modifiers.new("slice", 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c; m.solver = 'EXACT'
    return ob

def groove(rows, bumps, pts, w=0.026, m="chrome", step=0.025):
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
    pel = sculpt(Pv, PB, "glassS")
    for s in (-1, 1): cut(pel, V(s * 1.02, 0.08, 7.55), 0.8, (1.15, 1.25, 1.2))
    slice_(pel, V(0, 0, 9.95), (0, 0, 1))                          # pelvis ends well below the chest
    ch = sculpt(C, CB, "glassS")
    for s in (-1, 1):
        cut(ch, SHOULDER(s), 0.36)
        slice_(ch, V(0, 0, 10.45), (s * 0.22, 0, -1))              # chest bottom cut to a point at the centre
    # waist: a dark segmented column with gaps between its rings
    rod(V(0, 0.05, 9.7), V(0, 0.02, 10.25), 0.34, J)
    for i, z in enumerate((9.99, 10.14)):
        r = 0.5 + 0.03 * i
        bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=1, depth=0.12, location=(0, 0.03, z)); o = bpy.context.object
        o.scale = (r * 1.12, r * 0.8, 1); smooth(link(o, D), 0.03)
    for s in (-1, 1): rod(V(s * 0.38, 0.25, 9.75), V(s * 0.42, 0.25, 10.2), 0.035, "metal")   # side pistons
    # neck
    ball(NECK, 0.2, J); rod(NECK, HEAD + V(0, 0.04, -0.6), 0.16, J)
    # dark centre panel, now with angled edges
    # belly window: a cavity behind dark frosted glass, a lit core inside
    if "smoke" not in fly.M: fly.mat("smoke", (0.35, 0.4, 0.48), 0.3, trans=1.0)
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

def leg(s):
    h, k, a = HIP(s), KNEE(s), ANKLE(s)
    X = lambda z: h.x + (KNEE0(s).x - h.x) * (h.z - z) / (h.z - KNEE0(s).z)
    TR = [(z, rx, ry, dy, X(z)) for z, rx, ry, dy in [(4.6, 0.3, 0.33, -0.01), (5.4, 0.42, 0.46, 0.02), (6.3, 0.55, 0.6, 0.07),
          (7.2, 0.64, 0.68, 0.1), (7.85, 0.64, 0.66, 0.09), (8.2, 0.52, 0.54, 0.05), (8.38, 0.22, 0.24, 0.02)]]
    TB = [(-s * 90, 0, 7.9, 0.06, 38, 0.32), (s * 90, 0, 6.9, 0.05, 40, 0.6), (180, 0, 7.0, 0.04, 50, 0.5)]
    # hip pivot showing in the gap at the top of the thigh (stays at the hip)
    rod(V(X(7.6) - s * 0.1, 0.08, 7.6), V(X(7.6) + s * 0.62, 0.08, 7.6), 0.16, D)
    before = set(bpy.data.objects)
    th = sculpt(TR, TB, L); SHELLS[("thigh", s)] = th
    slice_(th, V(X(5.0), -0.4, 4.85), (0, 0.45, -1))           # thigh ends lower at the front, over the knee
    # lines: a diagonal from the inner top down across the front, a long side line, the twist cut
    groove(TR, TB, [(-s * 70, 7.45), (-s * 20, 6.7), (s * 40, 6.45), (s * 80, 6.5)])
    groove(TR, TB, [(s * 80, 6.5), (s * 120, 6.6), (s * 180, 6.75), (-s * 120, 6.6), (-s * 70, 7.45)])
    groove(TR, TB, [(s * 75, 6.4), (s * 72, 5.4), (s * 40, 5.05)])
    groove(TR, TB, [(-s * 55, 6.55), (-s * 50, 5.3), (-s * 25, 4.98)])
    dot(V(X(6.95) - s * 0.15, -0.6, 6.95), (0, -1, 0))
    for o in set(bpy.data.objects) - before: o.location += TOFF(s)     # the thigh shell and its lines move as one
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
          [(1.0, 0.16, 0.17, 0), (0.85, 0.18, 0.19, 0.01), (0.62, 0.23, 0.27, 0.04), (0.42, 0.3, 0.38, 0.11), (0.24, 0.33, 0.45, 0.15), (0.08, 0.31, 0.38, 0.07), (0.0, 0.29, 0.32, 0.01)]]
    CB = [(s * 150, 0, zk - Ln * 0.3, 0.05, 22, 0.35), (-s * 150, 0, zk - Ln * 0.26, 0.06, 22, 0.35)]   # the calf's two heads, inner one higher
    sh = sculpt(SR, CB, L); SHELLS[("calf", s)] = sh
    slice_(sh, V(XS(zk), Y(zk), zk - 0.15), (0, 0.55, 1))
    slice_(sh, V(XS(zb), Y(zb), zb + 0.4), (0, -0.5, -1))
    groove(SR, [], [(-40, zk - 0.35), (0, zk - 0.85), (40, zk - 0.35)])
    groove(SR, [], [(-s * 70, zk - 0.9), (-s * 75, zb + 1.0), (-s * 40, zb + 0.6)])
    groove(SR, [], [(s * 90, zk - 0.7), (s * 100, zb + 0.9), (s * 140, zb + 0.75)])
    # ankle section: a stack of dark rings with gaps, the ball, foot and fins
    for i in range(3): ring(V(a.x, a.y, a.z + 0.45 - 0.11 * i), 0.17 - 0.01 * i, 0.04, (0, 0, 1), m=D)
    rod(V(a.x, a.y, a.z + 0.55), V(a.x, a.y, a.z), 0.1, J)
    ball(a, 0.19, J)
    toe = a + V(0, -0.32, -1.35)
    ft = M.limb(a - V(0, 0, 0.12), toe, [(0, 0.22, 0.24, 0), (0.55, 0.18, 0.16, 0), (1.0, 0.05, 0.05, 0)], m=L, side=(1, 0, 0)); SHELLS[("foot", s)] = ft
    plate(a + V(0, 0.14, 0.0), a + V(0, 0.3, -1.0), 0.22, 0.06, V(0, 1, 0), V(1, 0, 0), th=0.05, m=D, tip=0.06, cham=0.5)
    for q in (-1, 1):
        plate(a + V(q * 0.16, 0.08, 0.15), a + V(q * 1.08, 0.55, 0.98), 0.42, 0.1, V(q * 0.45, -0.95, 0), V(0, 0, 1), th=0.04, m=L, tip=0.12, cham=0.5)   # swept back

def arm(s):
    sh, el, wr = SHOULDER(s), ELBOW(s), WRIST(s)
    # shoulder: a frosted cap shaped like a deltoid, full at the top, tapering down the arm, with a chrome pivot inside
    top = sh + V(s * -0.06, 0.02, 0.3); bot = sh + V(s * 0.1, 0.04, -0.5)
    M.limb(top, bot, [(0, 0.12, 0.12, 0), (0.18, 0.3, 0.28, 0), (0.45, 0.34, 0.3, 0.02), (0.8, 0.24, 0.22, 0.02), (1.0, 0.1, 0.1, 0)], m="frostS", side=(1, 0, 0))
    ball(sh, 0.17, "chrome"); rod(sh - V(s * 0.25, 0, 0), sh + V(s * 0.12, 0, 0), 0.07, "chrome")
    ring(sh + V(s * 0.02, 0.02, -0.08), 0.33, 0.016, (s * 0.25, 0, 1), m="chrome")
    def vrows(a, b, radii):
        out = []
        for t, rx, ry in reversed(radii):
            p = a + (b - a) * t; out.append((p.z, rx, ry, p.y, p.x))
        return out
    UA = vrows(sh + V(0, 0, -0.15), el + V(0, 0, 0.05), [(0, 0.27, 0.27), (0.5, 0.25, 0.25), (1, 0.2, 0.2)])
    FA = vrows(el + V(0, 0, -0.05), wr + V(0, 0, 0.1), [(0, 0.19, 0.19), (0.25, 0.23, 0.22), (1, 0.15, 0.14)])
    ua = sculpt(UA, [], L); fa = sculpt(FA, [], L); SHELLS[("upperarm", s)] = ua; SHELLS[("forearm", s)] = fa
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
    # (shoulder plate removed so the frosted cap shows)
    #    plate(sh + V(s * 0.08, 0, 0.42), sh + V(s * 0.28, 0, -0.6), 0.66, 0.5, V(s, 0, 0.25), V(0, 1, 0), th=0.06, off=0.24, m=L, tip=0.3, cham=0.45)
    ball(wr, 0.11, J)
    bpy.ops.mesh.primitive_cube_add(size=1, location=wr + V(0, 0, -0.32)); hd = bpy.context.object; hd.scale = (0.14, 0.24, 0.42); smooth(link(hd, D), 0.05)

def mats():
    M.mats(); mech8.mats()
    if "chrome" not in fly.M:
        fly.mat("chrome", (0.93, 0.94, 0.96), 0.05, metal=1.0)
        fly.mat("glassS", (0.9, 0.93, 0.96), 0.04, coat=0.6, trans=1.0)
        fly.mat("frostS", (0.88, 0.9, 0.93), 0.32, trans=1.0)
        fly.mat("radome", (0.86, 0.87, 0.87), 0.55)
        fly.mat("galv", (0.58, 0.6, 0.61), 0.38, metal=1.0)
        fly.mat("cablek", (0.025, 0.025, 0.028), 0.45)

def at(rows, bumps, a, z, off=0.0):
    p = surf(rows, bumps, z, a, off); c = surf(rows, bumps, z, a, -0.3); n = p - c; n.z = 0
    return p, n.normalized()

def terminal(rows, bumps, a, z, r):     # the round end of a violin f-hole: a chrome ring with a dark eye
    p, n = at(rows, bumps, a, z, 0.006)
    ring(p, r, 0.014, n, m="chrome"); ball(p - n * 0.01, r * 0.7, "dark", (1, 1, 1))

def violin():
    """f-hole lines across the waist: a small round top, an S stem, a larger round foot; matching
    C-curves rising round the ribs. The torso reads as a violin body: chest, waist, hips."""
    C, CB, Pv, PB = M.CHEST, M.CHEST_BUMPS, M.PELVIS, M.PELVIS_BUMPS
    for s in (-1, 1):
        f = [(s * a, z) for a, z in ((24, 9.82), (27, 9.6), (34, 9.38), (42, 9.12), (44, 8.88), (40, 8.66))]
        groove(Pv, PB, f, w=0.03); terminal(Pv, PB, s * 24, 9.82, 0.05); terminal(Pv, PB, s * 40, 8.62, 0.07)
        c = [(s * a, z) for a, z in ((62, 10.72), (54, 10.95), (51, 11.3), (55, 11.65), (64, 11.85))]
        groove(C, CB, c, w=0.03); terminal(C, CB, s * 64, 11.88, 0.045); terminal(C, CB, s * 62, 10.7, 0.055)
        # the long outline curve down the side of the body, chest to hip
        groove(Pv, PB, [(s * a, z) for a, z in ((86, 9.9), (80, 9.5), (84, 9.1), (96, 8.7))], w=0.022)

def frame():
    """The chrome skeleton seen through the glass."""
    for i in range(22):                                               # vertebrae
        z = 8.5 + 0.19 * i
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.11, depth=0.1, location=(0, 0.3, z)); smooth(link(bpy.context.object, "chrome"), 0.02)
    rod(V(0, 0.3, 8.4), V(0, 0.3, 12.7), 0.05, "chrome")
    for i in range(6):                                                # ribs
        z = 10.75 + 0.24 * i; w = 0.55 + 0.17 * math.sin(math.pi * (i + 1) / 7)
        o = ring(V(0, 0.02, z), 1.0, 0.022, (0, 0, 1), m="chrome"); o.scale = (w, w * 0.62, 1)
    for s in (-1, 1):
        ball(V(s * 0.5, 0.12, 8.8), 0.42, "chrome", (0.9, 0.45, 0.9))  # pelvis wings
        h, k, a = HIP(s), KNEE(s), ANKLE(s)
        rod(V(0, 0.2, 8.6), h, 0.06, "chrome"); ball(h, 0.16, "chrome")
        rod(h, k, 0.07, "chrome")                                     # femur, with a piston beside it
        rod(h + V(s * 0.18, 0.12, -0.5), k + V(s * 0.12, 0.12, 0.6), 0.045, "metal")
        rod(h + V(s * 0.18, 0.12, -0.5), h + V(s * 0.18, 0.12, -1.6), 0.07, "chrome")
        rod(k, a, 0.06, "chrome"); rod(k + V(0, 0.12, -0.5), a + V(0, 0.1, 0.8), 0.04, "metal")
        sh, el, wr = SHOULDER(s), ELBOW(s), WRIST(s)
        rod(V(0, 0.2, 12.5), sh, 0.05, "chrome"); rod(sh, el, 0.05, "chrome"); rod(el, wr, 0.045, "chrome")
        # cables from the spine to each hip and down the leg
        fly.cable([V(0, 0.38, 10.2), V(s * 0.3, 0.3, 9.2), V(s * 0.55, 0.2, 8.3), h + V(0, 0.05, -0.6), k + V(s * 0.1, 0.15, 0.5)], 0.02, "cablek")
    rod(V(0, 0.3, 12.7), NECK, 0.06, "chrome")

def tower():
    """A cell-tower array on the back: a galvanised mast, two tiers of cross-arms, white radomes,
    small boxes and drooping cable bundles."""
    y = 0.95
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.72, 11.6)); b = bpy.context.object; b.scale = (0.6, 0.25, 1.1); smooth(link(b, "galv"), 0.04)
    rod(V(0, y, 10.2), V(0, y, 14.4), 0.09, "galv")
    for z, span in ((13.5, 2.5), (11.5, 2.0)):
        rod(V(-span, y, z), V(span, y, z), 0.045, "galv")
        rod(V(-span, y + 0.35, z - 0.25), V(span, y + 0.35, z - 0.25), 0.035, "galv")
        for x in (-span, span): rod(V(x, y, z), V(x, y + 0.35, z - 0.25), 0.03, "galv")
        for i, x in enumerate((-span * 0.95, -span * 0.55, -span * 0.2, span * 0.2, span * 0.55, span * 0.95)):
            if abs(x) < 0.45: continue
            ln = (1.1, 0.8, 0.6, 0.9, 0.7, 1.0)[i] * (1.0 if z > 13 else 0.8)
            yy = y + (0.0 if i % 2 else 0.35); zz = z - (0.25 if i % 2 == 0 else 0)
            bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.1 if i % 3 else 0.13, depth=ln, location=(x, yy, zz + ln * 0.25)); o = bpy.context.object
            smooth(link(o, "radome"), 0.03)
            for q in (-1, 1): ring(V(x, yy, zz + ln * 0.25 + q * ln * 0.3), 0.11 if i % 3 else 0.14, 0.012, (0, 0, 1), m="galv")
            for c in range(3):
                d = (c - 1) * 0.04
                fly.cable([V(x + d, yy, zz + ln * 0.25 - ln / 2), V(x + d, yy + 0.05, zz - 0.5 - 0.15 * c), V(x * 0.6 + d, yy - 0.05, zz - 0.9), V(d * 2, y, zz - 1.2 - 0.1 * c)], 0.012, "cablek")
            if i in (1, 4):
                bpy.ops.mesh.primitive_cube_add(size=1, location=(x, yy - 0.18, zz - 0.35)); bx = bpy.context.object; bx.scale = (0.2, 0.1, 0.28); smooth(link(bx, "radome"), 0.02)

def spikes(s):
    el, wr = ELBOW(s), WRIST(s)
    for t, ln in ((0.3, 0.9), (0.6, 0.5)):
        p = el + (wr - el) * t + V(s * 0.2, 0, 0)
        bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.06, radius2=0.0, depth=ln, location=p + V(s * ln / 2, 0, 0))
        o = bpy.context.object; o.rotation_euler = (0, s * math.pi / 2, 0); smooth(link(o, "chrome"))
        ring(p, 0.08, 0.02, (s, 0, 0), m="chrome")

def cuff(c, axis, r, flare=1.4, h=0.16, points=4, rot=0.0):
    """A sharp chrome cuff: a flared collar with pointed tabs, like the chrome figure's bracers."""
    axis = Vector(axis).normalized(); c = Vector(c)
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=r, radius2=r * flare, depth=h, location=c)
    o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = axis.to_track_quat('Z', 'Y')
    so = o.modifiers.new("t", 'SOLIDIFY'); so.thickness = 0.02; smooth(link(o, "chrome"))
    u = axis.orthogonal().normalized(); w = axis.cross(u)
    for i in range(points):
        a = rot + 2 * math.pi * i / points; d = u * math.cos(a) + w * math.sin(a)
        base = c + axis * (h / 2) + d * (r * flare)
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.05, radius2=0.0, depth=0.32, location=base + (d * 0.6 + axis).normalized() * 0.16)
        t = bpy.context.object; t.rotation_mode = 'QUATERNION'; t.rotation_quaternion = (d * 0.6 + axis).normalized().to_track_quat('Z', 'Y')
        t.scale = (1, 0.35, 1); link(t, "chrome")

def pill(a, b, r, m="radome"):
    """A slim antenna unit: a cylinder with rounded ends, clamped by two thin bands."""
    a, b = Vector(a), Vector(b)
    rod(a, b, r, m); ball(a, r, m); ball(b, r, m)
    for t in (0.2, 0.8): ring(a + (b - a) * t, r * 1.08, 0.012, b - a, m="galv")

def bracket(p, q):
    rod(p, q, 0.022, "galv"); ball(q, 0.035, "galv")

def details(s):
    """Tower language on the limbs: slim vertical units on clamps, short cable loops; chrome cuffs at joints."""
    h, k, a = HIP(s), KNEE(s), ANKLE(s)
    el, wr, sh = ELBOW(s), WRIST(s), SHOULDER(s)
    # outer thigh: two slim units side by side on brackets
    X = lambda z: h.x + (KNEE0(s).x - h.x) * (h.z - z) / (h.z - KNEE0(s).z)
    # calf: one unit down the back
    pill(k + V(s * 0.05, 0.5, -0.9), a + V(s * 0.03, 0.36, 1.3), 0.06)
    for t in (0.25, 0.75):
        p = k + (a - k) * t; bracket(p + V(0, 0.28, 0), p + V(0, 0.42 + 0.06 * (1 - t), 0))
    # forearm: a unit on the outside, cable looping to the elbow
    pill(el + (wr - el) * 0.2 + V(s * 0.32, 0.05, 0), el + (wr - el) * 0.8 + V(s * 0.28, 0.05, 0), 0.055)
    fly.cable([el + (wr - el) * 0.2 + V(s * 0.32, 0.05, 0.05), el + V(s * 0.3, 0.2, 0.15), el + V(s * 0.15, 0.2, 0.1)], 0.012, "cablek")
    # cuffs
    cuff(el + V(0, 0, -0.22), (0, 0, 1), 0.2, points=0)
    cuff(wr + V(0, 0, 0.12), (0, 0, 1), 0.15, points=0)
    cuff(k + V(0, 0, -0.36), (0, 0, 1), 0.3, points=4, rot=0.8)
    cuff(a + V(0, 0, 0.5), (0, 0, 1), 0.19, points=4, rot=0.3)
    cuff(sh + V(s * 0.12, 0.03, -0.42), (s * 0.15, 0, 1), 0.24, flare=1.3, h=0.1, points=0)

def thigh_rows(s):
    h, k = HIP(s), KNEE(s)
    X = lambda z: h.x + (KNEE0(s).x - h.x) * (h.z - z) / (h.z - KNEE0(s).z)
    TR = [(z, rx, ry, dy, X(z)) for z, rx, ry, dy in [(4.6, 0.3, 0.33, -0.01), (5.4, 0.42, 0.46, 0.02), (6.3, 0.55, 0.6, 0.07),
          (7.2, 0.64, 0.68, 0.1), (7.85, 0.64, 0.66, 0.09), (8.2, 0.52, 0.54, 0.05), (8.38, 0.22, 0.24, 0.02)]]
    TB = [(-s * 90, 0, 7.9, 0.06, 38, 0.32), (s * 90, 0, 6.9, 0.05, 40, 0.6), (180, 0, 7.0, 0.04, 50, 0.5)]
    return TR, TB, X

def muscles(s):
    """Leg muscles read as mechanism (anatomy ref): glute max as a white shell over the buttock, glute medius as a
    fan joint over the hip pivot, the iliotibial tract as a white strap down the outer thigh, tensor fasciae latae as
    a frosted actuator from the hip bone to the strap, sartorius as a cable standing off the front of the thigh."""
    if "whiteS" not in fly.M: fly.mat("whiteS", (0.82, 0.83, 0.84), 0.28, coat=0.6)
    Pv, PB = M.PELVIS, M.PELVIS_BUMPS
    TR, TB, X = thigh_rows(s)
    k = KNEE(s)
    lerp = lambda z, z0, z1, a, b: a + (b - a) * min(1, max(0, (z - z0) / (z1 - z0)))
    # gluteus maximus: a diagonal shell, from beside the spine down and out toward the strap
    gp = band(Pv, PB, lambda z: s * lerp(z, 7.85, 9.0, 112, 150), lambda z: s * lerp(z, 7.85, 9.0, 168, 177), 7.85, 9.0, "whiteS", off=0.07, th=0.05)
    gt = band(TR, TB, lambda z: s * lerp(z, 7.2, 8.0, 100, 118), lambda z: s * lerp(z, 7.2, 8.0, 135, 172), 7.2, 8.0, "whiteS", off=0.07, th=0.05)
    TO = TOFF(s); gt.location += TO      # everything built on the thigh's surface moves with the thigh
    # keep a clear gap where the buttock plate meets the top of the thigh: each plate is cut back by an inflated
    # copy of the other body part, so the two read as separate pieces with a dark line between them
    GAP = 0.09
    for plate_, rows_, bumps_ in ((gp, TR, TB), (gt, Pv, PB)):
        big = [(r[0], r[1] + GAP + 0.05, r[2] + GAP + 0.05, *r[3:]) for r in rows_]
        cu = sculpt(big, bumps_, "dark"); cu.hide_render = True; cu.hide_viewport = True
        if rows_ is TR: cu.location += TO
        mb = plate_.modifiers.new("gap", 'BOOLEAN'); mb.operation = 'DIFFERENCE'; mb.object = cu; mb.solver = 'EXACT'
    for t in (0.3, 0.62):      # fibre lines: thin chrome inlays running the same diagonal
        z0, z1 = 7.98 + 0.12 * t, 8.75 + 0.15 * t
        pts = [surf(Pv, PB, z1 - (z1 - z0) * u, s * (172 - 50 * u - 10 * t), 0.08) for u in [i / 8 for i in range(9)]]
        fly.cable(pts, 0.012, "chrome")
    # gluteus medius: a hub over the hip pivot with a frosted fan up to the hip crest and chrome ribs
    # seated on the outer thigh's surface (facing along its normal), level with the hip pivot
    TO_ = TOFF(s); sp, sn = at(TR, TB, s * 92, 7.6 + THIGH_DROP, 0.0); sp = sp + TO_
    hub = sp + sn * 0.05
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.27, depth=0.1, location=hub); o = bpy.context.object
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = sn.to_track_quat('Z', 'Y'); smooth(link(o, "chrome"), 0.02)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, location=hub + sn * 0.05); cap = bpy.context.object
    cap.rotation_mode = 'QUATERNION'; cap.rotation_quaternion = sn.to_track_quat('Z', 'Y'); cap.scale = (0.2, 0.2, 0.09); smooth(link(cap, "frostS"))
    ring(hub + sn * 0.08, 0.12, 0.014, sn, m="light")
    band(Pv, PB, lambda z: s * lerp(z, 8.15, 9.15, 96, 70), lambda z: s * lerp(z, 8.15, 9.15, 112, 150), 8.15, 9.15, "frostS", off=0.05, th=0.03)
    for a in (72, 92, 112, 132, 148):
        q = surf(Pv, PB, 9.1, s * a, 0.07)
        rod(hub + (q - hub).normalized() * 0.26, q, 0.016, "chrome"); ball(q, 0.035, "chrome")
    # iliotibial tract: a white strap from under the hub to the outer knee, anchored on the knee disc
    band(TR, TB, lambda z: s * (90 - lerp(z, 4.75, 7.35, 7, 15)), lambda z: s * (96 + lerp(z, 4.75, 7.35, 7, 13)), 4.75, 7.35, "chrome", off=0.035, th=0.035).location += TO
    p, _ = at(TR, TB, s * 93, 4.8, 0.04); rod(p + TO, k + V(s * 0.33, 0.02, 0), 0.045, "chrome")
    # tensor fasciae latae: a short frosted actuator from the front of the hip bone round to the top of the strap
    a_, _ = at(Pv, PB, s * 52, 8.9, 0.07); b_, _ = at(TR, TB, s * 80, 7.15, 0.07); b_ = b_ + TO
    M.limb(a_, b_, [(0, 0.05, 0.05, 0), (0.15, 0.1, 0.08, 0), (0.55, 0.13, 0.1, 0), (0.9, 0.08, 0.07, 0), (1, 0.04, 0.04, 0)], m="frostS", side=(0, -1, 0))
    rod(a_ + (b_ - a_) * 0.35, a_ + (b_ - a_) * 0.75, 0.03, "chrome")
    for e in (a_, b_): ball(e, 0.06, "chrome")
    # sartorius: from the hip bone, standing up and out, across the front of the thigh to the inside of the knee
    top, _ = at(Pv, PB, s * 50, 9.05, 0.12)
    pts = [top]
    for a, z, off in ((s * 48, 8.25, 0.22), (s * 18, 7.1, 0.2), (-s * 25, 5.95, 0.16), (-s * 70, 5.0, 0.1)):
        pts.append(at(TR, TB, a, z, off)[0] + TO)
    pts.append(k + V(-s * 0.33, 0.02, -0.05))
    fly.cable(pts, 0.05, "cablek")
    for p_, d_ in ((pts[0], pts[1] - pts[0]), (pts[-1], pts[-2] - pts[-1])):
        rod(p_, p_ + d_.normalized() * 0.14, 0.072, "chrome")
    for i, (a, z) in enumerate(((s * 18, 7.1), (-s * 25, 5.95))):    # standoffs holding it off the thigh
        p, n = at(TR, TB, a, z, 0.0); p = p + TO; q = pts[2 + i]
        rod(p, q, 0.018, "chrome"); ring(q, 0.07, 0.016, q - pts[1 + i], m="chrome")
    # a chrome plate leaves the cable at its side, sweeps up and out onto the outer thigh, wraps a little round
    # the back of it, and ends in a spearhead at the top of the thigh (user's sketch)
    def pw(tab, z):
        for (z0, v0), (z1, v1) in zip(tab, tab[1:]):
            if z0 <= z <= z1: return v0 + (v1 - v0) * (z - z0) / (z1 - z0)
        return tab[0][1] if z < tab[0][0] else tab[-1][1]
    C_ = [(6.85, 10), (7.1, 38), (7.4, 68), (7.8, 92), (8.3, 102)]
    H_ = [(6.85, 0), (7.1, 8), (7.45, 16), (7.75, 14), (8.3, 0)]
    O_ = [(6.85, 0.19), (7.05, 0.1), (7.35, 0.04), (8.3, 0.04)]
    band(TR, TB, lambda z: s * (pw(C_, z) - pw(H_, z)), lambda z: s * (pw(C_, z) + pw(H_, z)), 6.85, 8.3, "chrome", off=lambda z: pw(O_, z), th=0.035).location += TO

def band(rows, bumps, lo, hi, z0, z1, m, off=0.045, th=0.05):
    """A plate between two edges that vary with height: lo(z), hi(z) in degrees."""
    import bmesh
    me = bpy.data.meshes.new("band"); bm = bmesh.new(); g = []
    nz = int((z1 - z0) / 0.03); na = 24
    for i in range(nz + 1):
        z = z0 + (z1 - z0) * i / nz; a0, a1 = lo(z), hi(z)
        o_ = off(z) if callable(off) else off
        g.append([bm.verts.new(surf(rows, bumps, z, a0 + (a1 - a0) * j / na, o_)) for j in range(na + 1)])
    for A, B in zip(g, g[1:]):
        for j in range(na): bm.faces.new((A[j], A[j + 1], B[j + 1], B[j]))
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("band", me); fly.COL.objects.link(ob); link(ob, m)
    for q in ob.data.polygons: q.use_smooth = True
    so = ob.modifiers.new("t", 'SOLIDIFY'); so.thickness = th; so.offset = 0
    sub = ob.modifiers.new("s", 'SUBSURF'); sub.levels = sub.render_levels = 2
    return ob

def bust():
    """White plates wrapping the outer sides of the glass bust, open at the centre and the top,
    the inner edge a crescent that curves in most at the fullest point."""
    if "whiteS" not in fly.M: fly.mat("whiteS", (0.82, 0.83, 0.84), 0.28, coat=0.6)
    C, CB = M.CHEST, M.CHEST_BUMPS
    z0, z1 = 10.55, 11.95
    def inner(z):   # wraps under the bust toward the centre, curves out past the fullest point, open at the top
        t = (z - z0) / (z1 - z0)
        return 12 + 22 * t + 60 * t ** 3
    for s in (-1, 1):
        if s > 0: band(C, CB, inner, lambda z: 112, z0, z1, "whiteS")
        else: band(C, CB, lambda z: -112, lambda z: -inner(z), z0, z1, "whiteS")
    # frosted glass: a band across the collarbones narrowing down the sternum to a point under the bust
    def w(z):
        if z >= 12.0: return 100.0
        t = (z - 10.5) / (12.0 - 10.5)
        return 1.5 + 26 * t ** 1.3 + 72 * max(0.0, (z - 11.75) / 0.25) ** 2
    band(C, CB, lambda z: -w(z), w, 10.5, 12.62, "frostS", off=0.022, th=0.03)

def dark_studio(sc, target):
    """A dark backdrop: near-black floor and world, a cool rim light behind so edges and chrome read."""
    if "floorD" not in fly.M: fly.mat("floorD", (0.018, 0.018, 0.02), 0.35)
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.data.materials and ob.data.materials[0].name == "floor": link(ob, "floorD")
    w = sc.world or bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.012, 0.012, 0.014, 1)
    for loc, size, e in (((target.x + 3, target.y + 9, target.z + 6), 6, 2600), ((target.x - 6, target.y + 6, target.z + 2), 5, 1400)):
        bpy.ops.object.light_add(type='AREA', location=loc); l = bpy.context.object; l.data.size = size; l.data.energy = e
        l.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    for ob in bpy.data.objects:
        if ob.type == 'LIGHT' and ob.data.type == 'AREA' and ob.data.energy < 1000: ob.data.energy *= 2.2

def head(c, k=0.86):
    """A mechanical head on the user's doll-head shape: a big rounded skull running far back, a small
    narrow face with a pointed chin, large eyes at the middle. White shell split by a faceplate seam,
    dark glass eye lenses with lit irises, sensor discs for ears, a frosted window over the back of the skull."""
    c = Vector(c)
    import os
    if os.environ.get("HEADBASE", "1") == "1":
        import headsculpt
        return headsculpt.head_sculpt(c)
    # side profile traced from the user's photo (eye line and chin bottom matched, same scale both ways):
    # brow, a straight nose bridge, the mouth area set forward, a small dip, a rounded chin, then a near-level
    # jaw underside back to the throat. Each ring's front = dy - ry, back = dy + ry.
    R = [(-1.03, 0.06, 0.13, -0.575), (-1.0, 0.2, 0.335, -0.435), (-0.9, 0.36, 0.475, -0.355), (-0.78, 0.44, 0.55, -0.25),
         (-0.62, 0.5, 0.71, -0.11), (-0.5, 0.55, 0.77, -0.03), (-0.38, 0.6, 0.8, 0.06), (-0.22, 0.65, 0.85, 0.15), (-0.05, 0.72, 0.875, 0.205), (0.15, 0.78, 0.91, 0.21), (0.5, 0.8, 0.91, 0.21), (0.85, 0.74, 0.84, 0.22), (1.0, 0.64, 0.73, 0.23), (1.1, 0.46, 0.55, 0.25), (1.16, 0.22, 0.305, 0.255), (1.18, 0.04, 0.06, 0.26)]
    rows = [(c.z + z * k, rx * k, ry * k, c.y + dy * k, c.x) for z, rx, ry, dy in R]
    Z = lambda z: c.z + z * k
    B = [(27, 1, Z(-0.05), -0.13, 13, 0.12 * k),     # eye sockets, set back behind the brow and nose bridge
         (24, 1, Z(0.1), 0.04, 18, 0.06 * k),        # brow ridge over each eye
         (0, 0, Z(-0.3), 0.26, 7, 0.11 * k),         # nose
         (0, 0, Z(-0.44), -0.025, 10, 0.04 * k),     # under the nose
         (45, 1, Z(-0.32), 0.03, 16, 0.15 * k),      # cheekbones
         (0, 0, Z(0.2), 0.03, 30, 0.15 * k),         # brow
         (0, 0, Z(-0.9), 0.0, 18, 0.07 * k)]         # chin: shape is in the rings now
    sculpt(rows, B, "whiteS")
    # faceplate seam: temple, down in front of the ear, along the jaw to the chin; a crown seam over the top
    for s in (-1, 1):
        groove(rows, B, [(s * 62, Z(0.55)), (s * 78, Z(0.2)), (s * 80, Z(-0.3)), (s * 62, Z(-0.68)), (s * 25, Z(-0.92)), (0, Z(-1.0))], w=0.02)
        groove(rows, B, [(s * 62, Z(0.55)), (s * 30, Z(0.72)), (0, Z(0.75))], w=0.02)
    groove(rows, B, [(0, Z(0.75)), (0, Z(1.12))], w=0.02)
    groove(rows, B, [(180, Z(1.1)), (180, Z(-0.4))], w=0.02)
    for s in (-1, 1):   # jaw line: from behind the ear, down round the jaw angle, forward to the chin
        groove(rows, B, [(s * 102, Z(-0.12)), (s * 104, Z(-0.45)), (s * 92, Z(-0.7)), (s * 62, Z(-0.88)), (s * 28, Z(-0.98))], w=0.02)
    # eyes: dark lens, lit iris ring, pupil, a thin chrome rim
    for s in (-1, 1):
        p, n = at(rows, B, s * 27, Z(-0.05), 0.0)
        q = n.to_track_quat('Z', 'Y'); sq = (1.3, 0.78, 1.0)     # almond: wide, low, outer end lifted
        tilt = __import__("mathutils").Quaternion(n, 0.0)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, location=p - n * 0.07 * k); e = bpy.context.object
        e.rotation_mode = 'QUATERNION'; e.rotation_quaternion = tilt @ q; e.scale = (0.19 * k * sq[0], 0.19 * k * sq[1], 0.12 * k); smooth(link(e, "smoke"))
        for r_, th_, off_, mm in ((0.085, 0.012, 0.02, "light"),):
            o = ring(p + n * off_, r_ * k, th_, n, m=mm); o.rotation_quaternion = tilt @ q
            if mm == "chrome": o.scale = (sq[0], sq[1], 1)

        ball(p + n * 0.03, 0.035 * k, "dark")
        # ear: a chrome sensor disc with a lit ring
        q, m = at(rows, B, s * 90, Z(-0.1), 0.0)
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.16 * k, depth=0.06, location=q); d = bpy.context.object
        d.rotation_mode = 'QUATERNION'; d.rotation_quaternion = m.to_track_quat('Z', 'Y'); smooth(link(d, "chrome"), 0.02)
        ring(q + m * 0.035, 0.1 * k, 0.012, m, m="light")
    # mouth: a short dark slit
    p, n = at(rows, B, 0, Z(-0.63), 0.004)
    rod(p - V(0.07 * k, 0, 0), p + V(0.07 * k, 0, 0), 0.012, "dark")
    # back of the skull: a frosted window with chrome rings showing through
    band(rows, B, lambda z: 125, lambda z: 235, Z(0.05), Z(0.9), "frostS", off=0.01, th=0.03)
    for i in range(4): ring(V(c.x, c.y + 0.45 * k, Z(0.2 + 0.18 * i)), 0.3 * k, 0.02, (0, 1, 0.3), m="chrome")
    # neck: a long slender chrome column with rings and two cables
    for i in range(4): ring(V(0, 0.02, Z(-1.5) + 0.16 * i), 0.18, 0.022, (0, 0, 1), m="chrome")
    # frosted sheath over the chrome core, slightly flared at the base like a throat
    M.limb(NECK + V(0, 0, -0.05), HEAD + V(0, 0.04, -0.7), [(0, 0.3, 0.32, 0.02), (0.3, 0.27, 0.33, 0.07), (0.7, 0.26, 0.36, 0.11), (1, 0.25, 0.36, 0.12)], m="frostS", side=(1, 0, 0))
    # the neck's long muscles as thick cables: from behind each ear down and forward to the top of the sternum
    for s in (-1, 1):
        # starts inside the skull behind the jaw and runs into the chest shell at the sternum, hugging the neck
        top = c + V(s * 0.3 * k, 0.16 * k, -0.45 * k); bot = V(s * 0.08, -0.22, 12.35)
        mid = top + (bot - top) * 0.5 + V(s * 0.02, -0.1, 0)
        fly.cable([top, top + (bot - top) * 0.18 + V(s * 0.02, -0.02, 0), mid, bot], 0.05, "cablek")

def finish():
    remap = {"panel2": "chrome", "shellA": "chrome"}
    for ob in list(bpy.data.objects):
        if ob.type != 'MESH' or not ob.data.materials: continue
        n = ob.data.materials[0].name
        if n in remap: link(ob, remap[n]); n = remap[n]
        if n in ("glassS", "frostS") and ob.visible_get():
            so = ob.modifiers.new("shell", 'SOLIDIFY'); so.thickness = 0.03; so.offset = -1

def build(back=True):
    mats()
    M.CHEST_BUMPS[0] = (32, 1, 11.2, 0.32, 22, 0.3)    # fuller bust
    if len(M.CHEST_BUMPS) < 12:   # collarbones: a raised ridge from the notch out to each shoulder, hollows under it
        M.CHEST_BUMPS += [(10 + 72 * t, 1, 12.42 - 0.12 * t + 0.06 * math.sin(math.pi * t), 0.09, 6, 0.05) for t in [i / 16 for i in range(17)]]
        M.CHEST_BUMPS += [(40, 1, 12.15, -0.05, 22, 0.1), (0, 0, 12.55, -0.12, 9, 0.1)]
        M.CHEST_BUMPS += [(88, 1, 12.1, 0.07, 22, 0.28)]     # broader at the shoulders, meeting the wider-set arms
    torso(); violin(); frame()
    for s in (-1, 1): leg(s); arm(s); details(s); muscles(s)
    bust()
    head(HEAD)
    finish()

# ---------- posing: rigid segments rotated about their joints, root to tip ----------
SEGS = {}   # name: (parent, pivot, line a, line b)
def _segs():
    T = lambda s: "R" if s < 0 else "L"
    SEGS.clear()
    SEGS["pelvis"] = (None, V(0, 0, 8.5), V(0, 0, 7.5), V(0, 0, 10.25))
    SEGS["chest"] = ("pelvis", WAIST, V(0, 0, 10.35), V(0, 0, 12.75))
    SEGS["head"] = ("chest", NECK, NECK, HEAD + V(0, 0, 0.8))
    for s in (-1, 1):
        t = T(s)
        SEGS["uarm" + t] = ("chest", SHOULDER(s), SHOULDER(s), ELBOW(s))
        SEGS["farm" + t] = ("uarm" + t, ELBOW(s), ELBOW(s), WRIST(s) + V(0, 0, -0.75))
        SEGS["thigh" + t] = ("pelvis", HIP(s), HIP(s) + V(0, 0, -0.3), KNEE(s))
        SEGS["shin" + t] = ("thigh" + t, KNEE(s), KNEE(s), ANKLE(s))
        SEGS["foot" + t] = ("shin" + t, ANKLE(s), ANKLE(s) + V(0, 0, -0.1), ANKLE(s) + V(0, -0.32, -1.35))

def _dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)); return (a + ab * t - p).length

def _centre(ob):
    from mathutils import Vector as Vv
    pts = [ob.matrix_world @ Vv(c) for c in ob.bound_box]; return sum(pts, Vv()) / 8

def pose(P):
    """P: {segment: (rx, ry, rz) degrees about world axes at the joint}; hips and lower limbs follow parents."""
    from mathutils import Matrix, Euler
    _segs(); bpy.context.view_layer.update()
    cutters = {}
    for ob in bpy.data.objects:
        for m in getattr(ob, "modifiers", []):
            if m.type == 'BOOLEAN' and m.object: cutters[m.object.name] = ob
    rest = {ob.name: ob.matrix_world.copy() for ob in bpy.data.objects if ob.type in ('MESH', 'CURVE')}
    owner = {}
    for ob in bpy.data.objects:
        if ob.type not in ('MESH', 'CURVE') or ob.name in cutters: continue
        c = _centre(ob); owner[ob.name] = min(SEGS, key=lambda k: _dist(c, SEGS[k][2], SEGS[k][3]))
    for n, o in cutters.items(): owner[n] = owner.get(o.name, "pelvis")
    W = {}
    def world(k):
        if k in W: return W[k]
        par, piv, _, _ = SEGS[k]
        r = Euler([math.radians(a) for a in P.get(k, (0, 0, 0))], 'XYZ').to_matrix().to_4x4()
        loc = Matrix.Translation(piv) @ r @ Matrix.Translation(-piv)
        if k == "chest": loc = Matrix.Translation((0, 0, -CHEST_DROP)) @ loc
        W[k] = (world(par) if par else Matrix.Identity(4)) @ loc; return W[k]
    for n, k in owner.items():
        bpy.data.objects[n].matrix_world = world(k) @ rest[n]
    bpy.context.view_layer.update()
    lo = min((bpy.data.objects[n].matrix_world @ Vector(c)).z for n in owner if n not in cutters for c in bpy.data.objects[n].bound_box)
    for n in owner: bpy.data.objects[n].matrix_world = Matrix.Translation((0, 0, -lo)) @ bpy.data.objects[n].matrix_world

POSES = {
    # weight on the left leg, right knee eased forward, hip dropped, one hand on the hip
    "stand": {"pelvis": (0, -5, 8), "chest": (-3, 7, -10), "head": (4, -4, 14),
              "thighL": (-2, 4, 0), "shinL": (2, 0, 0), "thighR": (-16, 7, -6), "shinR": (24, 0, 0), "footR": (-6, 0, 0),
              "uarmR": (-8, 32, 0), "farmR": (-20, -100, 0), "uarmL": (4, -8, 0), "farmL": (-12, 0, 0)},
    # a long stride, arms swinging, torso turned
    "stride": {"pelvis": (6, 0, -14), "chest": (-8, 0, 22), "head": (2, 0, -10),
               "thighR": (-42, 0, 0), "shinR": (30, 0, 0), "footR": (-10, 0, 0), "thighL": (22, 0, 0), "shinL": (40, 0, 0), "footL": (10, 0, 0),
               "uarmR": (35, 10, 0), "farmR": (-30, 0, 0), "uarmL": (-60, -15, 0), "farmL": (-45, 0, 0)},
    # down on one knee, a forearm resting on the raised knee
    "kneel": {"pelvis": (0, 0, 10), "chest": (-14, 0, -8), "head": (-10, 0, 8),
              "thighR": (-86, -4, 0), "shinR": (84, 0, 0), "footR": (-62, 0, 0),
              "thighL": (4, 6, 0), "shinL": (86, 0, 0), "footL": (-4, 0, 0),
              "uarmR": (-50, 0, 0), "farmR": (-45, 0, 0), "uarmL": (-8, -10, 0), "farmL": (-20, 0, 0)},
}

if __name__ == "__main__":
    out = sys.argv[1]
    scale = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
    yaw = float(sys.argv[3]) if len(sys.argv) > 3 else 0
    close = sys.argv[4] if len(sys.argv) > 4 else ""
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    build()
    import os
    pose(POSES[os.environ["POSE"]] if os.environ.get("POSE") else {})
    box = {"": (V(-2, -1, 0), V(2, 1, 15.3), 16), "close": (V(-1.5, -1, 7.0), V(1.5, 1, 12.0), 6), "legs": (V(-1.5, -1, 0.5), V(1.5, 1, 7.5), 7.5), "hips": (V(-1.6, -1, 4.4), V(1.6, 1, 10.0), 6.2), "head": (V(-1.1, -1, 12.4), V(1.1, 1, 15.2), 3.4)}[close]
    lo, hi, d = box
    fly.studio(sc, target=(lo + hi) / 2, dist=d * 3.6, lens=90, yaw=yaw, pitch=5, floor_z=0.0)
    dark_studio(sc, (lo + hi) / 2)
    sc.cycles.samples = int(96 * scale) or 8
    sc.cycles.max_bounces = 16; sc.cycles.transmission_bounces = 16; sc.cycles.glossy_bounces = 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
