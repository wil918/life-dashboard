# Mech look, round 2 (user's refs: slender mecha frames, angular layered white plates over a dark
# inner frame, small blue lights, floating blade wings, oversized hand-held weapons, a four-legged
# lower body). Z-up, the mech faces -Y, its right hand is at -X.
# python3 mech2.py <stage3|stage4|stage5|parts> <out.png> [scale]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy, bmesh
from mathutils import Vector, Quaternion
import fly
from fly import link, smooth
import mech as MC

V = lambda *a: Vector(a)

def rod(a, b, r, m="dark", verts=20):
    a, b = Vector(a), Vector(b); v = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=v.length, location=(a + b) / 2)
    o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = v.to_track_quat('Z', 'Y')
    return smooth(link(o, m))

def ball(c, r, m="metal", sq=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, location=Vector(c)); o = bpy.context.object
    o.scale = (r * sq[0], r * sq[1], r * sq[2]); return smooth(link(o, m))

def ring(c, R, r, axis, m="light"):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=Vector(c), major_segments=48, minor_segments=8)
    o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector(axis).to_track_quat('Z', 'Y')
    return smooth(link(o, m))

def plate(a, b, w0, w1, out, side, th=0.08, off=0.0, m="panel", cham=0.25, bevel=0.025, tip=0.0):
    """An angular armour plate along a->b: width w0 at a, w1 at b, its face turned towards `out`,
    lifted `off` along it. Corners are cut (cham, as a share of the width); tip > 0 adds a point past b."""
    a, b, out, side = Vector(a), Vector(b), Vector(out).normalized(), Vector(side)
    u = b - a; L = u.length; u.normalize()
    v = (side - u * side.dot(u)).normalized(); n = u.cross(v)
    if n.dot(out) < 0: n = -n
    c0, c1 = cham * w0 / 2, cham * w1 / 2
    pts = [(0, -w0 / 2 + c0), (c0, -w0 / 2), (L - c1, -w1 / 2), (L, -w1 / 2 + c1)]
    if tip: pts += [(L + tip, 0)]
    pts += [(L, w1 / 2 - c1), (L - c1, w1 / 2), (c0, w0 / 2), (0, w0 / 2 - c0)]
    base = a + out * off
    me = bpy.data.meshes.new("pl"); bm = bmesh.new()
    lo = [bm.verts.new(base + u * s + v * t) for s, t in pts]
    hi = [bm.verts.new(base + u * s + v * t + n * th) for s, t in pts]
    bm.faces.new(lo[::-1]); bm.faces.new(hi)
    k = len(pts)
    for i in range(k): j = (i + 1) % k; bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("pl", me); fly.COL.objects.link(ob); link(ob, m)
    return smooth(ob, bevel, seg=2, angle=25)

def layered(a, b, w0, w1, out, side, off=0.2, accent=True, tip=0.0, m="panel"):
    """A main plate, a narrower second layer on it, and a short light dash: the refs' layered look."""
    plate(a, b, w0, w1, out, side, th=0.09, off=off, m=m, tip=tip)
    a, b = Vector(a), Vector(b); u = b - a
    plate(a + u * 0.18, a + u * 0.82, w0 * 0.55, w1 * 0.55, out, side, th=0.05, off=off + 0.09, m="panel2", cham=0.4)
    if accent:
        c = a + u * 0.3 + Vector(out).normalized() * (off + 0.15)
        plate(c, c + u.normalized() * 0.28, 0.05, 0.05, out, side, th=0.02, off=0.0, m="light", cham=0, bevel=0)

# ---------- limbs ----------
def leg(hip, s, knee_fwd=0.35, scale=1.0, stance=0.0):
    """A slim leg: dark inner frame, layered plates, a pointed foot with a heel spike. s = +1 left, -1 right."""
    k = scale
    hipv = Vector(hip)
    knee = hipv + V(s * 0.15 * k + stance * s, -knee_fwd * k, -4.0 * k)
    ankle = knee + V(s * 0.05 * k, 0.25 * k, -3.9 * k)
    fwd, sidev = V(0, -1, 0), V(1, 0, 0)
    outer = V(s, 0, 0)
    rod(hipv, knee, 0.17 * k); rod(knee, ankle, 0.14 * k)
    ball(hipv, 0.38 * k); ball(knee, 0.3 * k, "dark"); ball(ankle, 0.22 * k)
    ring(knee, 0.33 * k, 0.018 * k, (1, 0, 0))
    # thigh: front plate, outer plate
    layered(hipv + V(0, 0, -0.3 * k), knee + V(0, 0, 0.45 * k), 1.3 * k, 0.85 * k, fwd, sidev, off=0.28 * k)
    plate(hipv + V(0, 0, -0.5 * k), knee + V(0, 0, 0.6 * k), 1.15 * k, 0.7 * k, outer, V(0, 1, 0), th=0.08 * k, off=0.36 * k, m="panel2")
    # knee cap
    plate(knee + V(0, 0, 0.35 * k), knee + V(0, 0, -0.5 * k), 0.62 * k, 0.4 * k, fwd, sidev, th=0.12 * k, off=0.3 * k, tip=0.25 * k)
    # shin greave, calf
    layered(knee + V(0, 0, -0.55 * k), ankle + V(0, 0, 0.5 * k), 0.95 * k, 0.55 * k, fwd, sidev, off=0.22 * k)
    plate(knee + V(0, 0.1 * k, -0.4 * k), ankle + V(0, 0, 0.9 * k), 0.75 * k, 0.35 * k, V(0, 1, 0), sidev, th=0.1 * k, off=0.2 * k, m="dark")
    # foot: a long pointed toe plate, a dark sole, a heel spike back and up
    toe = ankle + V(0, -1.5 * k, -0.6 * k)
    plate(ankle + V(0, 0.1 * k, -0.15 * k), toe, 0.62 * k, 0.3 * k, V(0, 0, 1), sidev, th=0.12 * k, off=0.05 * k, tip=0.35 * k)
    plate(ankle + V(0, 0.2 * k, -0.42 * k), toe + V(0, 0, -0.1 * k), 0.5 * k, 0.24 * k, V(0, 0, -1), sidev, th=0.1 * k, m="dark", tip=0.3 * k)
    plate(ankle + V(0, 0.1 * k, -0.1 * k), ankle + V(0, 1.0 * k, 0.5 * k), 0.3 * k, 0.08 * k, outer, V(0, 0, 1), th=0.08 * k, m="panel2", tip=0.2 * k)
    return toe

def arm(shoulder, s, hand_at=None, scale=1.0):
    k = scale; sh = Vector(shoulder)
    elbow = sh + V(s * 0.35 * k, 0.15 * k, -2.5 * k)
    hand = Vector(hand_at) if hand_at else elbow + V(s * 0.15 * k, -0.6 * k, -2.2 * k)
    outer, fwd = V(s, 0, 0), V(0, -1, 0)
    rod(sh, elbow, 0.13 * k); rod(elbow, hand, 0.11 * k)
    ball(sh, 0.4 * k); ball(elbow, 0.22 * k, "dark")
    # pauldron: two stacked plates sweeping out over the shoulder
    plate(sh + V(-s * 0.3 * k, 0, 0.55 * k), sh + V(s * 0.85 * k, 0, -0.3 * k), 1.2 * k, 0.9 * k, V(s * 0.4, 0, 1), V(0, 1, 0), th=0.12 * k, off=0.25 * k, tip=0.3 * k)
    plate(sh + V(0, 0, 0.2 * k), sh + V(s * 0.95 * k, 0, -0.75 * k), 0.95 * k, 0.6 * k, V(s, 0, 0.3), V(0, 1, 0), th=0.08 * k, off=0.35 * k, m="panel2")
    layered(sh + V(0, 0, -0.6 * k), elbow + V(0, 0, 0.3 * k), 0.7 * k, 0.52 * k, outer, V(0, 1, 0), off=0.12 * k, accent=False)
    # forearm bracer, wrist light, a dark hand
    layered(elbow + (hand - elbow) * 0.12, elbow + (hand - elbow) * 0.85, 0.78 * k, 0.5 * k, outer, V(0, 1, 0), off=0.1 * k)
    ring(elbow + (hand - elbow) * 0.9, 0.16 * k, 0.015 * k, hand - elbow)
    bpy.ops.mesh.primitive_cube_add(size=1, location=hand); h = bpy.context.object; h.scale = (0.3 * k, 0.34 * k, 0.4 * k)
    smooth(link(h, "dark"), 0.03)
    return hand

def helm(c, scale=1.0):
    """A mechanical face: a white shell, a faceplate in layered plates (brow, cheeks, jaw), narrow lit
    eye slits angled up at the outer ends, a dark seam where the faceplate meets the shell."""
    k = scale; c = Vector(c)
    ball(c, 0.62 * k, "panel", (0.82, 0.95, 1.08))                         # skull shell
    ball(c + V(0, 0.08 * k, -0.05 * k), 0.6 * k, "dark", (0.86, 0.9, 1.0))   # the seam shows round the face
    f = V(0, -1, 0)
    # brow plate with a centre ridge running back over the crown
    plate(c + V(0, -0.5 * k, 0.12 * k), c + V(0, -0.38 * k, 0.6 * k), 0.62 * k, 0.36 * k, V(0, -1, 0.5), V(1, 0, 0), th=0.035 * k, off=0.02 * k, cham=0.5)
    plate(c + V(0, -0.45 * k, 0.45 * k), c + V(0, 0.45 * k, 0.55 * k), 0.16 * k, 0.1 * k, V(0, 0, 1), V(1, 0, 0), th=0.05 * k, off=0.0, m="panel2")
    # eyes: two thin lit slits, outer ends higher, set in a dark band
    plate(c + V(-0.42 * k, -0.55 * k, 0.05 * k), c + V(0.42 * k, -0.55 * k, 0.05 * k), 0.09 * k, 0.09 * k, f, V(0, 0, 1), th=0.03 * k, m="dark", cham=0.3)
    for s in (-1, 1):
        plate(c + V(s * 0.08 * k, -0.6 * k, 0.03 * k), c + V(s * 0.34 * k, -0.57 * k, 0.09 * k), 0.045 * k, 0.03 * k, f, V(0, 0, 1), th=0.02 * k, m="light", cham=0, bevel=0)
        # cheek plates, angled in towards the mouth
        plate(c + V(s * 0.38 * k, -0.48 * k, -0.04 * k), c + V(s * 0.16 * k, -0.56 * k, -0.42 * k), 0.26 * k, 0.16 * k, V(s * 0.35, -1, 0), V(0, 0, 1), th=0.035 * k, off=0.0, cham=0.5)
        # side plates over where ears would be, a small vent light
        plate(c + V(s * 0.5 * k, -0.15 * k, 0.15 * k), c + V(s * 0.5 * k, 0.35 * k, -0.1 * k), 0.4 * k, 0.3 * k, V(s, 0, 0), V(0, 0, 1), th=0.035 * k, off=0.0, m="panel2", cham=0.5)
        ball(c + V(s * 0.56 * k, 0.1 * k, 0.03 * k), 0.05 * k, "light")
    # mouth: a dark seam under the nose line, then the jaw plate
    plate(c + V(-0.14 * k, -0.6 * k, -0.3 * k), c + V(0.14 * k, -0.6 * k, -0.3 * k), 0.03 * k, 0.03 * k, f, V(0, 0, 1), th=0.02 * k, m="dark", cham=0, bevel=0)
    plate(c + V(0, -0.55 * k, -0.36 * k), c + V(0, -0.3 * k, -0.68 * k), 0.3 * k, 0.18 * k, V(0, -1, -0.4), V(1, 0, 0), th=0.035 * k, off=0.0, cham=0.5)

def wing(root, s, scale=1.0, n=2):
    """Floating blade wings behind the shoulders, held by field links (light rings, no contact)."""
    k = scale; r = Vector(root)
    for i in range(n):
        a = r + V(s * (0.8 + 0.25 * i) * k, (0.7 + 0.3 * i) * k, (0.4 - 1.1 * i) * k)
        b = a + V(s * (1.3 + 0.9 * i) * k, (1.6 + 0.4 * i) * k, (5.2 - 2.2 * i) * k)
        plate(a, b, 1.25 * k, 0.45 * k, V(s * 0.3, -1, 0), V(1, 0, 0), th=0.1 * k, m="panel" if i % 2 == 0 else "dark", tip=0.9 * k)
        plate(a + (b - a) * 0.12, a + (b - a) * 0.8, 0.55 * k, 0.22 * k, V(s * 0.3, -1, 0), V(1, 0, 0), th=0.06 * k, off=0.1 * k, m="dark" if i % 2 == 0 else "panel2", cham=0.5)
        plate(a + (b - a) * 0.2, a + (b - a) * 0.65, 0.05 * k, 0.05 * k, V(s * 0.3, -1, 0), V(1, 0, 0), th=0.02 * k, off=0.17 * k, m="light", cham=0, bevel=0)
        ring(a, 0.3 * k, 0.022 * k, b - a); ring(a - (b - a).normalized() * 0.3 * k, 0.2 * k, 0.016 * k, b - a)

def torso(pelvis, scale=1.0, wings=True):
    """Pelvis, a segmented narrow waist, a chest of layered plates, a back pack. Returns (shoulders L/R, neck)."""
    k = scale; p = Vector(pelvis)
    # pelvis block and hip skirts
    ball(p, 0.7 * k, "dark", (1.1, 0.8, 0.7))
    plate(p + V(0, 0, 0.4 * k), p + V(0, 0, -0.9 * k), 1.5 * k, 0.4 * k, V(0, -1, 0), V(1, 0, 0), th=0.1 * k, off=0.55 * k, tip=0.2 * k)
    for s in (-1, 1):
        plate(p + V(s * 0.9 * k, 0, 0.3 * k), p + V(s * 1.4 * k, -0.1 * k, -1.5 * k), 1.2 * k, 0.8 * k, V(s, 0, 0), V(0, 1, 0), th=0.08 * k, off=0.1 * k)
        plate(p + V(s * 0.95 * k, 0.1 * k, 0.1 * k), p + V(s * 1.5 * k, 0.4 * k, -1.2 * k), 0.9 * k, 0.5 * k, V(s, 0.4, 0), V(0, 1, 0), th=0.06 * k, off=0.25 * k, m="panel2")
    plate(p + V(0, 0.2 * k, 0.2 * k), p + V(0, 0.9 * k, -1.3 * k), 1.4 * k, 0.9 * k, V(0, 1, 0), V(1, 0, 0), th=0.08 * k, off=0.3 * k, m="panel2")
    # waist: three dark segments, a light between
    for i in range(3):
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=(0.42 - 0.03 * i) * k, depth=0.36 * k, location=p + V(0, 0, (0.75 + 0.42 * i) * k))
        smooth(link(bpy.context.object, "dark" if i != 1 else "satin"), 0.03)
    ring(p + V(0, 0, 1.15 * k), 0.4 * k, 0.015 * k, (0, 0, 1))
    for i in range(3):  # abdomen plates, stacked like the refs
        z = (0.65 + 0.42 * i) * k
        plate(p + V(0, 0, z), p + V(0, 0, z + 0.38 * k), (0.75 + 0.12 * i) * k, (0.82 + 0.12 * i) * k, V(0, -1, 0), V(1, 0, 0), th=0.07 * k, off=0.4 * k, m="panel" if i != 1 else "panel2")
        for s in (-1, 1): plate(p + V(s * 0.4 * k, 0, z), p + V(s * 0.42 * k, 0, z + 0.36 * k), 0.6 * k, 0.6 * k, V(s, -0.3, 0), V(0, 1, 0), th=0.05 * k, off=0.05 * k, m="panel2")
    c = p + V(0, 0, 2.9 * k)               # chest centre
    ball(c, 1.0 * k, "dark", (1.15, 0.75, 1.1))
    # chest: a broad upper plate, two lower plates meeting in a V, a core light
    plate(c + V(0, 0, 1.0 * k), c + V(0, 0, -0.1 * k), 2.6 * k, 1.5 * k, V(0, -1, 0.15), V(1, 0, 0), th=0.12 * k, off=0.7 * k)
    for s in (-1, 1):
        plate(c + V(s * 0.45 * k, 0, -0.1 * k), c + V(s * 0.15 * k, 0, -1.2 * k), 0.85 * k, 0.3 * k, V(0, -1, -0.1), V(1, 0, 0), th=0.1 * k, off=0.62 * k, m="panel2")
    plate(c + V(0, 0, 0.75 * k), c + V(0, 0, 0.1 * k), 1.1 * k, 0.7 * k, V(0, -1, 0.15), V(1, 0, 0), th=0.06 * k, off=0.83 * k, m="panel2", cham=0.4)
    ball(c + V(0, -0.85 * k, -0.25 * k), 0.13 * k, "light"); ring(c + V(0, -0.83 * k, -0.25 * k), 0.24 * k, 0.02 * k, (0, -1, 0))
    # collar and back pack
    plate(c + V(0, 0.3 * k, 1.15 * k), c + V(0, 0.9 * k, 0.1 * k), 2.0 * k, 1.6 * k, V(0, 1, 0.5), V(1, 0, 0), th=0.1 * k, off=0.2 * k, m="panel2")
    bpy.ops.mesh.primitive_cube_add(size=1, location=c + V(0, 1.0 * k, 0.2 * k)); bp = bpy.context.object; bp.scale = (1.3 * k, 0.6 * k, 1.6 * k); smooth(link(bp, "dark"), 0.06)
    for s in (-1, 1): ring(c + V(s * 0.45 * k, 1.32 * k, 0.5 * k), 0.18 * k, 0.02 * k, (0, 1, 0))
    if wings:
        for s in (-1, 1): wing(c + V(s * 0.4 * k, 1.3 * k, 0.6 * k), s, k)
    neck = c + V(0, 0, 1.25 * k); rod(neck, neck + V(0, 0, 0.6 * k), 0.2 * k)
    return (c + V(-1.6 * k, 0, 0.75 * k), c + V(1.6 * k, 0, 0.75 * k)), neck + V(0, 0, 1.1 * k)

def held(name, hand, direction, scale):
    """A whole weapon from build.py, its grip in the hand, pointing along `direction`."""
    g, L = MC.weapon(name, Vector((0, 0, 0)), scale)
    g.rotation_mode = 'QUATERNION'; g.rotation_quaternion = Vector(direction).normalized().to_track_quat('X', 'Z')
    g.location = Vector(hand) - Vector(direction).normalized() * 0.9 * scale
    return g

# ---------- a four-legged lower body (stage 3), and the centaur with a torso on it (stage 4) ----------
def quad_body(c, scale=1.0):
    k = scale; c = Vector(c)
    ball(c, 1.0 * k, "dark", (1.3, 2.6, 0.75))
    for i, (y0, y1) in enumerate(((-2.3, -0.6), (-0.4, 1.0), (1.2, 2.6))):
        plate(c + V(0, y0 * k, 0.55 * k), c + V(0, y1 * k, 0.6 * k), 2.1 * k, 1.9 * k, V(0, 0, 1), V(1, 0, 0), th=0.12 * k, off=0.1 * k, m="panel" if i != 1 else "panel2")
        for s in (-1, 1):
            plate(c + V(s * 1.15 * k, (y0 + 0.1) * k, 0.3 * k), c + V(s * 1.25 * k, (y1 - 0.1) * k, 0.1 * k), 0.9 * k, 0.7 * k, V(s, 0, 0.2), V(0, 0, 1), th=0.08 * k, off=0.05 * k, m="panel2" if i != 1 else "panel")
    plate(c + V(0, 0.2 * k, 0.8 * k), c + V(0, 1.6 * k, 0.8 * k), 0.05 * k, 0.05 * k, V(0, 0, 1), V(1, 0, 0), th=0.02 * k, m="light", cham=0, bevel=0)
    for s in (-1, 1): ring(c + V(s * 1.3 * k, 0, 0), 0.3 * k, 0.025 * k, (1, 0, 0))
    legs = []
    for y in (-1.8, 2.0):
        for s in (-1, 1):
            leg(c + V(s * 1.0 * k, y * k, -0.4 * k), s, knee_fwd=0.5 if y < 0 else -0.5, scale=0.85 * k, stance=0.25)
    return c

def stage3():
    c = quad_body(V(0, 0, 7.4))
    for y, w in ((-1.0, "late_rifle"), (1.4, "mid_gun")):
        MC.ring(at=c + V(0, y, 0.75), size="S")
        MC.weapon(w, c + V(0, y - 0.6, 0.75 + 0.95), 0.7)[0].rotation_euler = (0, 0, -math.pi / 2)

def stage4():
    c = quad_body(V(0, 0, 7.4))
    (shR, shL), head = torso(c + V(0, -2.0, 0.9), wings=False)
    hR = arm(shR, -1); arm(shL, 1)
    helm(head, 1.15)
    held("late_cleaver", hR, (-0.75, -0.4, -0.5), 1.15)

def stage5():
    p = V(0, 0, 8.3)
    for s in (-1, 1): leg(p + V(s * 0.75, 0, -0.35), s, stance=0.1)
    (shR, shL), head = torso(p)
    hR = arm(shR, -1); hL = arm(shL, 1, hand_at=shL + V(0.6, -0.9, -3.6))
    helm(head, 1.15)
    held("late_cleaver", hR, (-0.75, -0.35, -0.55), 1.15)

def parts():
    leg(V(-3, 0, 8), 1); arm(V(0, 0, 6), 1); helm(V(3, 0, 5.5)); wing(V(5, 0, 5), 1, n=3)

STAGES = {"stage3": stage3, "stage4": stage4, "stage5": stage5, "parts": parts, "head": lambda: helm(V(0, 0, 2), 1.0)}

if __name__ == "__main__":
    shot, out = sys.argv[1], sys.argv[2]
    scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    STAGES[shot]()
    lo, hi = MC.ground()
    size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
    yaw = float(sys.argv[4]) if len(sys.argv) > 4 else -32
    fly.studio(sc, target=(lo + hi) / 2, dist=size * 1.9, lens=50, yaw=yaw, pitch=8, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1300 * scale))
