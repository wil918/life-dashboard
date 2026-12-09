# Frame modules for the mech arc (plan phase 1 design sheet): turret ring, post, base, deck, strut,
# actuator, foot, reactor, armour plate, sensor cluster. Drafts at Mk V only, same kit and colours.
# Frame parts are built Z-up at size M; sizes scale them (S 0.7, M 1, L 1.6, XL 2.5).
# python3 mech.py <sheet|stage1..stage5|stages> <out.png> [scale]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector, Euler, Matrix
import fly
from fly import cyl_x, box, torus_x, smooth, link, M
import modules as MD
from modules import begin, end, rod, ball
import build as BL

SIZE = {"S": 0.7, "M": 1.0, "L": 1.6, "XL": 2.5}

def cyl_z(r, h, loc, m, verts=48, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc)
    return smooth(link(bpy.context.object, m), bevel)

def torus_z(R, r, loc, m):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, major_segments=64, minor_segments=12)
    return smooth(link(bpy.context.object, m))

def cyl_y(r, h, loc, m, verts=40, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=(math.pi / 2, 0, 0))
    return smooth(link(bpy.context.object, m), bevel)

def shell_z(r0, r1, z0, z1, a0, a1, m, seg=32):
    """A ring sector about Z (a panel wrapped round a column)."""
    import bmesh
    me = bpy.data.meshes.new("sh"); bm = bmesh.new(); rings = []
    for i in range(seg + 1):
        a = math.radians(a0 + (a1 - a0) * i / seg); c, s = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((r * c, r * s, z)) for (z, r) in ((z0, r0), (z1, r0), (z1, r1), (z0, r1))])
    for i in range(seg):
        A, B = rings[i], rings[i + 1]
        for k in range(4): bm.faces.new((A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("sh", me); fly.COL.objects.link(ob); link(ob, m)
    return smooth(ob, 0.01, angle=30)

# ---------- base: a low plinth with four dark pads ----------
def base(at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    parent, parts, prev = begin("base"); P = parts.append
    P(cyl_z(1.5, 0.28, (0, 0, 0.14), "panel", verts=64, bevel=0.03))
    P(cyl_z(1.56, 0.08, (0, 0, 0.02), "dark", verts=64))
    P(cyl_z(1.1, 0.06, (0, 0, 0.31), "panel2", verts=64))
    for k in range(4):
        a = math.radians(45 + 90 * k)
        P(box(0.5, 0.26, 0.12, (1.45 * math.cos(a), 1.45 * math.sin(a), 0.06), "dark", rot=(0, 0, a), bevel=0.02))
    P(box(0.06, 0.02, 0.02, (1.2, -0.85, 0.29), "light"))
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- post: a column, white half-shells over a dark core, frost window lit inside ----------
def post(h=2.4, at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    parent, parts, prev = begin("post"); P = parts.append
    P(cyl_z(0.26, h, (0, 0, h / 2), "dark", verts=32))
    for z in (0.06, h - 0.06): P(cyl_z(0.46, 0.12, (0, 0, z), "metal", verts=48, bevel=0.01))
    P(shell_z(0.36, 0.42, 0.25, h - 0.25, 20, 160, "panel"))
    P(shell_z(0.36, 0.42, 0.25, h - 0.25, 200, 340, "panel"))
    P(cyl_z(0.33, h * 0.42, (0, 0, h * 0.5), "frost", verts=32))
    for k in range(3): P(torus_z(0.3, 0.012, (0, 0, h * (0.36 + 0.14 * k)), "light"))
    P(cyl_z(0.12, h + 0.3, (0, -0.0, h / 2), "satin", verts=16))
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- turret ring: bearing ring, yoke, clamp for a weapon's butt ----------
def ring(at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    parent, parts, prev = begin("ring"); P = parts.append
    P(cyl_z(0.95, 0.18, (0, 0, 0.09), "dark", verts=64))
    P(torus_z(0.9, 0.05, (0, 0, 0.2), "metal"))
    for k in range(6):
        P(shell_z(0.98, 1.06, 0.02, 0.24, k * 60 + 4, k * 60 + 54, "panel", seg=10))
    P(torus_z(1.08, 0.012, (0, 0, 0.13), "light"))
    P(cyl_z(0.75, 0.14, (0, 0, 0.3), "panel2", verts=64, bevel=0.02))
    for y in (-0.55, 0.55):  # yoke arms
        P(box(0.6, 0.14, 1.2, (0, y, 0.95), "panel", bevel=0.04))
        P(cyl_y(0.32, 0.18, (0, y, 1.35), "dark"))
        P(cyl_y(0.14, 0.24, (0, y * 1.05, 1.35), "metal"))
    P(cyl_x(0.36, 0.7, 0.0, "dark", z=1.35, verts=32))  # the clamp the weapon's butt slots into
    P(torus_x(0.38, 0.03, 0.3, "metal", z=1.35)); P(torus_x(0.38, 0.012, -0.2, "light", z=1.35))
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- deck: a slab, white top panels, dark underframe, socket collars along the edges ----------
def deck(lx=6.0, ly=4.0, at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0), sockets=True):
    parent, parts, prev = begin("deck"); P = parts.append
    P(box(lx, ly, 0.36, (0, 0, 0), "dark", bevel=0.04))
    nx, ny = 3, 2
    for i in range(nx):
        for j in range(ny):
            P(box(lx / nx - 0.12, ly / ny - 0.12, 0.08, (-lx / 2 + (i + 0.5) * lx / nx, -ly / 2 + (j + 0.5) * ly / ny, 0.21), "panel" if (i + j) % 2 == 0 else "panel2", bevel=0.03))
    P(box(lx + 0.06, 0.05, 0.05, (0, -ly / 2 - 0.02, 0.0), "light"))
    P(box(lx * 0.9, ly * 0.8, 0.3, (0, 0, -0.3), "satin", bevel=0.03))
    if sockets:
        for x in (-lx / 2, lx / 2):
            for y in (-ly / 4, ly / 4): P(cyl_x(0.22, 0.12, x, "metal", y=y))
        for y in (-ly / 2, ly / 2):
            for x in (-lx / 3, 0, lx / 3): P(cyl_y(0.22, 0.12, (x, y, 0), "metal"))
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- strut: a dark tube between metal collars, white clamshell covers ----------
def strut(L=2.4, at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    """Runs along local -Z from the origin (hangs down), length L."""
    parent, parts, prev = begin("strut"); P = parts.append
    P(cyl_z(0.2, L, (0, 0, -L / 2), "dark", verts=32))
    for z in (-0.08, -L + 0.08): P(cyl_z(0.3, 0.16, (0, 0, z), "metal", verts=40, bevel=0.01))
    P(shell_z(0.26, 0.34, -L + 0.3, -0.3, -70, 70, "panel"))
    P(shell_z(0.26, 0.31, -L + 0.5, -0.5, 110, 250, "panel2"))
    P(rod((0.32, 0.12, -0.4), (0.32, 0.12, -L + 0.4), 0.04, "satin"))  # a piston alongside
    P(box(0.02, 0.06, 0.24, (0.35, 0, -L * 0.3), "light"))
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- actuator: a hinge; two dark side discs on a metal axle, white cover, blue ring ----------
def actuator(at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    parent, parts, prev = begin("actuator"); P = parts.append
    for y in (-0.28, 0.28):
        P(cyl_y(0.5, 0.14, (0, y, 0), "dark", verts=48, bevel=0.01))
    P(cyl_y(0.16, 0.9, (0, 0, 0), "metal"))
    P(cyl_y(0.36, 0.42, (0, 0, 0), "satin"))
    for y in (-0.36, 0.36):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.42, minor_radius=0.012, location=(0, y, 0), rotation=(math.pi / 2, 0, 0)); P(smooth(link(bpy.context.object, "light")))
    P(box(0.62, 0.5, 0.34, (-0.18, 0, 0.36), "panel", bevel=0.06))  # cover over the top
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- foot: a white wedge shell over a dark sole, metal ankle ball ----------
def foot(at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    """Ankle at the origin, sole below."""
    parent, parts, prev = begin("foot"); P = parts.append
    P(ball((0, 0, 0), (0.3, 0.3, 0.3), "metal"))
    P(box(1.8, 0.9, 0.16, (0.25, 0, -0.62), "dark", bevel=0.04))
    MD_prof = [(-0.42, -0.54), (0.42, -0.54), (0.36, -0.2), (-0.36, -0.2)]
    P(box(1.2, 0.82, 0.32, (0.15, 0, -0.38), "panel", bevel=0.08))
    P(box(0.5, 0.78, 0.22, (0.95, 0, -0.46), "panel2", bevel=0.06))  # toe
    P(box(0.06, 0.5, 0.03, (1.2, 0, -0.34), "light"))
    P(box(0.4, 0.7, 0.24, (-0.62, 0, -0.48), "panel2", bevel=0.06))  # heel
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- reactor: a frosted drum lit inside, white cage ribs, dark caps ----------
def reactor(at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    parent, parts, prev = begin("reactor"); P = parts.append
    P(cyl_z(0.62, 1.4, (0, 0, 0), "frost", verts=48))
    P(cyl_z(0.3, 1.3, (0, 0, 0), "dark", verts=32))
    for k in range(5): P(torus_z(0.42, 0.03, (0, 0, -0.5 + 0.25 * k), "light"))
    for z in (-0.78, 0.78): P(cyl_z(0.78, 0.18, (0, 0, z), "dark", verts=48, bevel=0.02)); P(cyl_z(0.82, 0.05, (0, 0, z * 1.1), "metal", verts=48))
    for k in range(6):
        a = math.radians(30 + 60 * k)
        P(box(0.14, 0.1, 1.5, (0.7 * math.cos(a), 0.7 * math.sin(a), 0), "panel", rot=(0, 0, a), bevel=0.03))
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- armour plate: a curved white panel with a dark rim and bolts ----------
def plate(w=1.6, h=1.2, at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    """Faces +X."""
    parent, parts, prev = begin("plate"); P = parts.append
    P(box(0.12, w, h, (0, 0, 0), "panel", bevel=0.05))
    P(box(0.1, w + 0.08, h + 0.08, (-0.04, 0, 0), "dark", bevel=0.03))
    P(box(0.03, w * 0.7, 0.04, (0.07, 0, -h * 0.3), "panel2"))
    for y in (-w * 0.4, w * 0.4):
        for z in (-h * 0.38, h * 0.38): P(cyl_x(0.04, 0.04, 0.07, "metal", y=y, z=z, verts=12))
    P(box(0.02, 0.18, 0.03, (0.075, w * 0.25, h * 0.3), "light"))
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- sensor cluster: the head. White rounded housing, dark visor, frosted lens lit blue ----------
def sensor(at=Vector((0, 0, 0)), size="M", rot=(0, 0, 0)):
    """Looks along +X."""
    parent, parts, prev = begin("sensor"); P = parts.append
    P(ball((0, 0, 0.1), (0.75, 0.62, 0.5), "panel"))
    P(box(0.5, 1.12, 0.2, (0.42, 0, 0.12), "dark", bevel=0.06))     # visor band
    P(cyl_x(0.16, 0.12, 0.7, "frost", z=0.12, verts=32)); P(cyl_x(0.08, 0.14, 0.7, "light", z=0.12, verts=24))
    for y in (-0.32, 0.32): P(cyl_x(0.06, 0.08, 0.68, "light", y=y, z=0.12, verts=16))
    P(cyl_z(0.36, 0.24, (0, 0, -0.42), "dark", verts=32))             # neck collar
    P(cyl_z(0.4, 0.06, (0, 0, -0.3), "metal", verts=40))
    P(rod((-0.3, 0.3, 0.45), (-0.5, 0.36, 1.05), 0.02, "satin")); P(ball((-0.5, 0.36, 1.07), (0.04, 0.04, 0.04), "light"))
    P(box(0.5, 0.06, 0.3, (-0.25, -0.6, 0.15), "panel2", bevel=0.03))  # side ear
    return end(parent, parts, prev, at, SIZE[size], rot)

# ---------- whole weapons, grouped so they can be moved onto mounts ----------
def weapon(name, at, scale=1.0, rot=(0, 0, 0)):
    before = set(bpy.data.objects)
    L = BL.assemble(BL.BUILDS[name])
    new = [o for o in bpy.data.objects if o not in before]
    g = bpy.data.objects.new(f"w_{name}", None); bpy.context.scene.collection.objects.link(g)
    for o in new:
        if o.parent is None: o.parent = g
    g.location = at; g.rotation_euler = rot; g.scale = (scale,) * 3
    return g, L

# ---------- legs: hip actuator, strut, knee actuator, strut, foot ----------
def leg(hip, size="L", thigh=2.4, shin=2.6, bend=25, yaw=0.0):
    s = SIZE[size]; b = math.radians(bend)
    actuator(at=hip, size=size, rot=(0, 0, yaw))
    # thigh leans forward, shin back, the foot flat
    d1 = Vector((math.sin(b), 0, -math.cos(b))); d1.rotate(Euler((0, 0, yaw)))
    knee = hip + d1 * thigh * s
    strut(L=thigh - 0.5, at=hip + d1 * 0.25 * s, size=size, rot=(0, -b, yaw) if True else (0, 0, 0))
    actuator(at=knee, size=size, rot=(0, 0, yaw))
    d2 = Vector((-math.sin(b), 0, -math.cos(b))); d2.rotate(Euler((0, 0, yaw)))
    ankle = knee + d2 * shin * s
    strut(L=shin - 0.5, at=knee + d2 * 0.25 * s, size=size, rot=(0, b, yaw))
    foot(at=ankle, size=size, rot=(0, 0, yaw))
    return ankle

def floor_at(z): return z

# ---------- the five stage examples ----------
def stage1():
    base(at=Vector((0, 0, 0)), size="L")
    post(h=2.2, at=Vector((0, 0, 0.5)), size="L")
    ring(at=Vector((0, 0, 0.5 + 2.2 * 1.6)), size="L")
    top = 0.5 + 2.2 * 1.6 + 1.35 * 1.6
    weapon("mid_gun", Vector((-2.2, 0, top)), 1.0)
    return Vector((2.5, 0, 3.2)), 20, 6.5

def stage2():
    z = 3.0
    deck(7.0, 4.4, at=Vector((0, 0, z)), size="L")
    for x in (-4.4, 4.4):
        for y in (-2.6, 2.6):
            post(h=1.2, at=Vector((x, y, 0)), size="L"); base(at=Vector((x, y, 0)), size="M")
    top = z + 0.36 * 1.6
    for y, wpn in ((-1.7, "mid_gun"), (1.7, "mid_spear")):
        ring(at=Vector((-1.5, y, top)), size="M")
        weapon(wpn, Vector((-2.4, y, top + 1.35)), 0.8)
    return Vector((2, 0, 4)), 30, 8.0

def stage3():
    z = 7.4
    deck(7.0, 4.6, at=Vector((0, 0, z)), size="L")
    for x in (-4.0, 4.0):
        for y in (-2.9, 2.9):
            leg(Vector((x, y * 1.15, z - 0.5)), size="M", thigh=2.6, shin=3.0, bend=20 if x > 0 else -20, yaw=0.0)
    top = z + 0.58
    ring(at=Vector((-1.0, -1.6, top)), size="M"); weapon("late_rifle", Vector((-1.9, -1.6, top + 1.35)), 0.75)
    ring(at=Vector((-1.0, 1.6, top)), size="M"); weapon("mid_gun", Vector((-1.9, 1.6, top + 1.35)), 0.8)
    reactor(at=Vector((3.2, 0, top + 0.9)), size="M")
    return Vector((2, 0, 5.5)), 38, 9.5

def torso_arms(z, walk=0.0, head=False, pack=False):
    """Two legs, a hip, a reactor torso, two arms ending in mounts. Returns the chest top."""
    for y, ph in ((-1.7, 1), (1.7, -1)):
        leg(Vector((0, y, z)), size="L", thigh=2.6, shin=2.9, bend=18 + 14 * walk * ph)
    box(1.6, 4.6, 1.0, (0, 0, z + 0.5), "dark", bevel=0.08)                # hip block
    box(1.4, 3.8, 0.3, (0.1, 0, z + 1.05), "panel2", bevel=0.05)
    reactor(at=Vector((0, 0, z + 3.0)), size="XL")                          # torso core
    for y in (-1, 1):
        plate(2.0, 1.8, at=Vector((2.0, y * 1.0, z + 3.3)), size="L", rot=(0, 0, y * 0.45))
        plate(1.8, 1.4, at=Vector((-2.0, y * 1.0, z + 3.0)), size="L", rot=(0, 0, math.pi - y * 0.45))
    box(2.6, 6.0, 0.7, (0, 0, z + 5.3), "panel", bevel=0.12)                # shoulder yoke
    box(2.7, 6.1, 0.14, (0, 0, z + 4.92), "dark")
    chest = z + 5.65
    arms = []
    for y in (-1, 1):
        sh = Vector((0, y * 3.4, z + 5.1))
        actuator(at=sh, size="L")
        strut(L=2.2, at=sh + Vector((0, y * 0.2, -0.4)), size="M", rot=(0, 0, 0))
        el = sh + Vector((0.0, y * 0.2, -2.4))
        actuator(at=el, size="M")
        cyl_x(0.3, 1.6, el.x + 0.8, "dark", y=el.y, z=el.z, verts=32)            # forearm out to the front
        torus_x(0.34, 0.02, el.x + 1.2, "light", y=el.y, z=el.z)
        arms.append(Vector((el.x + 1.6, el.y, el.z)))
    if head:
        sensor(at=Vector((0.4, 0, chest + 1.0)), size="L")
    if pack:
        for y in (-0.9, 0.9):
            MD.MODS["capacitor"](5, at=Vector((-2.6, y * 1.2, z + 4.6)), scale=1.8, rot=(0, -math.pi / 2, 0))
        MD.MODS["lens"](5, at=Vector((-2.2, 0, z + 6.4)), scale=1.2, rot=(0, -1.2, 0))
    return arms

def stage4():
    z = 5.6
    arms = torso_arms(z)
    for a, wpn in zip(arms, ("late_rifle", "late_cleaver")):
        weapon(wpn, a + Vector((-0.4, 0, 0)), 0.9)
    return Vector((3, 0, 5.5)), 34, 10.0

def stage5():
    z = 5.6
    arms = torso_arms(z, walk=1.0, head=True, pack=True)
    for a, wpn in zip(arms, ("late_rifle", "late_hammer")):
        weapon(wpn, a + Vector((-0.4, 0, 0)), 0.9)
    # a shoulder mount with a third weapon
    ring(at=Vector((-0.6, 2.2, z + 5.65)), size="S"); weapon("mid_gun", Vector((-1.2, 2.2, z + 5.65 + 0.95)), 0.6)
    return Vector((3, 0, 6.0)), 36, 11.0

def ground():
    """Drop the whole scene so its lowest point sits on the floor; return its bounds."""
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in bpy.context.scene.objects if o.type == 'MESH' for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    for o in bpy.context.scene.objects:
        if o.parent is None and o.type in ('MESH', 'EMPTY'): o.location.z -= lo.z
    hi.z -= lo.z; lo.z = 0
    return lo, hi

STAGES = {"stage1": stage1, "stage2": stage2, "stage3": stage3, "stage4": stage4, "stage5": stage5}

SHEET = ["base", "post", "ring", "deck", "strut", "actuator", "foot", "reactor", "plate", "sensor"]
def sheet():
    """The new modules at size M on a 5 x 2 grid."""
    g = lambda k: Vector(((k % 5) * 5.0, (k // 5) * 6.0, 0))
    base(at=g(0))
    post(h=2.2, at=g(1))
    ring(at=g(2))
    deck(3.2, 2.2, at=g(3) + Vector((0, 0, 0.6)))
    strut(L=2.6, at=g(4) + Vector((0, 0, 2.8)))
    actuator(at=g(5) + Vector((0, 0, 0.6)), rot=(0, 0, -0.5))
    foot(at=g(6) + Vector((0, 0, 0.85)), rot=(0, 0, -0.5))
    reactor(at=g(7) + Vector((0, 0, 0.95)))
    plate(at=g(8) + Vector((0, 0, 0.8)), rot=(0, 0, -1.2))
    sensor(at=g(9) + Vector((0, 0, 0.75)), rot=(0, 0, -1.1))

if __name__ == "__main__":
    shot, out = sys.argv[1], sys.argv[2]
    scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    if shot.startswith("tile_"):
        k = shot[5:]
        {"base": lambda: base(), "post": lambda: post(h=2.2), "ring": lambda: ring(), "deck": lambda: deck(3.2, 2.2),
         "strut": lambda: strut(L=2.6, rot=(0, math.pi / 2, 0)), "actuator": lambda: actuator(rot=(0, 0, -0.4)), "foot": lambda: foot(rot=(0, 0, -0.3)),
         "reactor": lambda: reactor(), "plate": lambda: plate(rot=(0, 0, -1.0)), "sensor": lambda: sensor(rot=(0, 0, -0.9))}[k]()
        lo, hi = ground(); size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
        fly.studio(sc, target=(lo + hi) / 2, dist=size * 2.6 + 1.5, lens=50, yaw=-30, pitch=18, floor_z=0.0)
        sc.cycles.samples = int(48 * scale) or 8
        fly.render(sc, out, int(800 * scale), int(640 * scale))
    elif shot == "sheet":
        sheet()
        fly.studio(sc, target=Vector((10, 3, 0.6)), dist=34, lens=50, yaw=-14, pitch=26, floor_z=0.0)
        sc.cycles.samples = int(48 * scale) or 8
        fly.render(sc, out, int(2000 * scale), int(1150 * scale))
    else:
        STAGES[shot]()
        lo, hi = ground()
        size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
        fly.studio(sc, target=(lo + hi) / 2, dist=size * 2.3, lens=50, yaw=-40, pitch=12, floor_z=0.0)
        sc.cycles.samples = int(48 * scale) or 8
        fly.render(sc, out, int(1400 * scale), int(1000 * scale))
