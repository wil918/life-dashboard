# Frame parts, modelled for review: turret ring, deck, actuator (Mk I-V, they have levels),
# strut and foot (plain, one design each). Same kit and materials as fly.py / modules.py.
# Conventions: the ring and actuator are built on the X axis like the spine modules (ring: X is its up axis,
# top face at x = 0; actuator: the leg runs along X from 0 to 1.1, the barrel across Y).
# The deck is built flat (top face at z = 0, x towards the foes, y across). A strut runs along X from 0 to
# 2.8; a foot hangs below z = 0. Parents place them: rot turns a ring so its axis points up.
import bpy, bmesh, math
from mathutils import Vector
import fly
from fly import cyl_x, box, torus_x, sector, cable, smooth, link, M
from modules import begin, end

RING_R, RING_H = 1.46, 0.56
DECK_W, DECK_D = 5.0, 7.5
STRUT_L = 2.8
JOINT_L = 1.1

def cyl_z(r, length, loc, m, verts=48, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=length, location=loc)
    return smooth(link(bpy.context.object, m), bevel)

def cyl_y(r, length, loc, m, verts=48, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=length, location=loc, rotation=(math.pi / 2, 0, 0))
    return smooth(link(bpy.context.object, m), bevel)

def torus_at(R, r, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=64, minor_segments=12)
    return smooth(link(bpy.context.object, m))

def bolt_z(P, x, y, z, r=0.05):
    P(cyl_z(r, 0.04, (x, y, z), "metal", verts=12))

# ---------- turret ring ----------
# Mk I (Lv 1): a dark race under a white turntable, a blue band round the race, a metal saddle.
# Mk II (Lv 10): gear teeth round the race, bolts on the turntable, two clamp lugs.
# Mk III (Lv 25): an armoured rear shroud with panel lines and light strips, a frosted window ring over the bearing.
# Mk IV (Lv 50): the dark bearing disc under the window, fins on the shroud, cable runs, shroud bolts.
# Mk V (Lv 100): a vented lower shroud, hub light rings, greeble plates and a label plate.
def ring(stage, at=Vector((0, 0, 0)), rot=(0, 0, 0), scale=1.0):
    parent, parts, prev = begin(f"ring_mk{stage}"); P = parts.append
    P(cyl_x(RING_R, 0.22, -0.44, "dark", verts=96, bevel=0.02))
    P(cyl_x(1.36, 0.30, -0.19, "panel", verts=96, bevel=0.015))
    P(cyl_x(1.18, 0.04, -0.02, "panel2", verts=96))
    P(torus_x(RING_R + 0.01, 0.028, -0.44, "light"))
    P(box(0.1, 1.0, 0.5, (0.05, 0, 0), "metal", bevel=0.02))          # the saddle the weapon sits in
    if stage >= 2:
        n = 60
        for i in range(n):
            a = 360 * i / n
            P(sector(RING_R + 0.02, RING_R + 0.1, -0.54, -0.36, a, a + 360 / n * 0.5, "dark", seg=2))
        for i in range(8):
            a = 2 * math.pi * i / 8 + 0.2
            P(cyl_x(0.045, 0.05, 0.04, "metal", y=1.06 * math.cos(a), z=1.06 * math.sin(a), verts=12))
        for a in (-60, 120):   # clamp lugs on the rim
            r = math.radians(a); P(box(0.34, 0.26, 0.2, (-0.2, 1.48 * math.cos(r), 1.48 * math.sin(r)), "metal", rot=(r, 0, 0), bevel=0.02))
    if stage >= 3:
        P(sector(1.38, 1.56, -0.36, 0.06, 20, 160, "panel", seg=48, bevel=0.015))
        P(sector(1.36, 1.39, -0.37, 0.07, 20, 160, "dark", seg=48))
        for a in (60, 120): P(sector(1.555, 1.565, -0.37, 0.07, a, a + 0.8, "dark", seg=2))
        P(sector(1.38, 1.565, -0.2, -0.16, 30, 65, "light", seg=12)); P(sector(1.38, 1.565, -0.2, -0.16, 115, 150, "light", seg=12))
        P(torus_x(1.0, 0.03, 0.005, "frost"))
    if stage >= 4:
        cd = cyl_x(0.98, 0.05, -0.1, "dark", verts=64); P(cd)
        for i in range(7):
            a = 35 + i * 110 / 6
            P(sector(1.56, 1.7, -0.3, 0.0, a - 1.2, a + 1.2, "panel2", seg=2, bevel=0.004))
        for sy in (-1, 1):
            P(cable([Vector((-0.1, sy * 1.2, 1.0)), Vector((0.06, sy * 0.9, 0.7)), Vector((0.06, sy * 0.45, 0.3))], 0.028, "dark"))
        for a in (30, 150):
            r = math.radians(a); P(cyl_x(0.04, 0.05, 0.08, "metal", y=1.47 * math.cos(r), z=1.47 * math.sin(r), verts=12))
    if stage >= 5:
        P(sector(1.38, 1.5, -0.34, 0.0, 210, 330, "panel2", seg=40, bevel=0.012))
        for a in range(220, 326, 12): P(sector(1.495, 1.52, -0.28, -0.06, a, a + 5, "dark", seg=2))
        for x in (0.02,): P(torus_x(0.55, 0.018, x, "light"))
        P(torus_x(1.18, 0.016, 0.0, "light"))
        for sy in (-1, 1):
            P(box(0.08, 0.22, 0.14, (0.04, sy * 0.7, 0.95), "panel2", bevel=0.01))
            P(box(0.06, 0.14, 0.2, (0.04, sy * 0.4, -0.85), "dark", bevel=0.01))
        P(box(0.05, 0.28, 0.07, (0.03, 0, -1.12), "dark", bevel=0.006)); P(box(0.03, 0.05, 0.012, (0.04, 0.08, -1.12), "light"))
    return end(parent, parts, prev, at, scale, rot)

# ---------- deck ----------
# Mk I (Lv 1): a white slab over a dark tray, four mount pads on top, four hip sockets and a reactor housing underneath.
# Mk II (Lv 10): panel lines, corner bolts, a blue light strip down each long side.
# Mk III (Lv 25): armoured corner plates, a frosted window over the reactor core.
# Mk IV (Lv 50): reactor fins, cable runs from the reactor to the mounts, side vents.
# Mk V (Lv 100): reactor light rings, hip shrouds, greeble plates, label plate.
MOUNTS = [(-0.12 * DECK_W + 0.0, 0.16 * DECK_D), (-0.12 * DECK_W, -0.16 * DECK_D), (-0.12 * DECK_W, 0.47 * DECK_D), (-0.12 * DECK_W, -0.47 * DECK_D)]
HIPS = [(sx * 0.4 * DECK_W, sy * 0.4 * DECK_D) for sx in (1, -1) for sy in (1, -1)]
def deck(stage, at=Vector((0, 0, 0)), rot=(0, 0, 0), scale=1.0):
    parent, parts, prev = begin(f"deck_mk{stage}"); P = parts.append
    P(box(DECK_W, DECK_D, 0.34, (0, 0, -0.17), "panel", bevel=0.05))
    P(box(DECK_W * 0.94, DECK_D * 0.94, 0.22, (0, 0, -0.45), "dark", bevel=0.03))
    P(cyl_z(0.95, 0.4, (0, 0, -0.76), "metal", bevel=0.02))                      # the reactor's housing
    for x, y in HIPS:
        P(cyl_z(0.55, 0.3, (x, y, -0.7), "dark", bevel=0.02)); P(torus_at(0.55, 0.03, (x, y, -0.7), "metal"))
    for x, y in MOUNTS:
        P(cyl_z(0.85, 0.06, (x, y, 0.03), "satin", bevel=0.01)); P(torus_at(0.86, 0.025, (x, y, 0.05), "light"))
    if stage >= 2:
        for sy in (-1, 1): P(box(DECK_W * 0.8, 0.05, 0.04, (0, sy * (DECK_D / 2 + 0.005), -0.12), "light"))
        for sx in (-1, 1):
            P(box(0.03, DECK_D * 0.9, 0.012, (sx * DECK_W * 0.3, 0, 0.001), "dark"))
        for sx in (-1, 1):
            for sy in (-1, 1): bolt_z(P, sx * (DECK_W / 2 - 0.2), sy * (DECK_D / 2 - 0.2), 0.02)
    if stage >= 3:
        for sx in (-1, 1):
            for sy in (-1, 1):
                P(box(0.9, 0.9, 0.08, (sx * (DECK_W / 2 - 0.45), sy * (DECK_D / 2 - 0.45), 0.04), "panel2", bevel=0.02))
        P(box(1.8, 1.8, 0.02, (DECK_W * 0.28, 0, 0.012), "dark"))
        P(box(1.7, 1.7, 0.03, (DECK_W * 0.28, 0, 0.03), "frost"))
        P(cyl_z(0.5, 0.05, (DECK_W * 0.28, 0, 0.04), "metal"))
    if stage >= 4:
        for i in range(9):
            a = 2 * math.pi * i / 9
            P(box(0.5, 0.05, 0.3, (math.cos(a) * 0.95, math.sin(a) * 0.95, -0.76), "panel2", rot=(0, 0, a), bevel=0.01))
        for x, y in MOUNTS[:2]:
            P(cable([Vector((DECK_W * 0.28, 0, 0.05)), Vector(((x + DECK_W * 0.28) / 2, y / 2, 0.14)), Vector((x + 0.7, y, 0.1))], 0.03, "dark"))
        for sy in (-1, 1):
            for i in range(6): P(box(0.12, 0.02, 0.1, (-1.4 + i * 0.5, sy * (DECK_D / 2 + 0.005), -0.3), "dark"))
    if stage >= 5:
        for r in (0.7, 0.85): P(torus_at(r, 0.02, (0, 0, -0.56 if r == 0.7 else -0.96), "light"))
        for x, y in HIPS: P(cyl_z(0.62, 0.18, (x, y, -0.55), "panel2", bevel=0.015))
        for sx in (-1, 1):
            P(box(0.5, 0.3, 0.05, (sx * 1.2, DECK_D * 0.33, 0.03), "dark", bevel=0.01)); P(box(0.34, 0.2, 0.05, (sx * 1.0, -DECK_D * 0.33, 0.03), "panel2", bevel=0.01))
        P(box(0.7, 0.2, 0.025, (DECK_W * 0.4, 0, 0.012), "dark", bevel=0.006)); P(box(0.14, 0.05, 0.03, (DECK_W * 0.4 + 0.2, 0, 0.02), "light"))
    return end(parent, parts, prev, at, scale, rot)

# ---------- actuator ----------
# Mk I (Lv 1): a dark barrel across the leg between two white cheeks, collars to the leg, a blue dot.
# Mk II (Lv 10): bolted collars, a short piston stub, a metal band round the barrel.
# Mk III (Lv 25): an armoured shroud over the barrel, frosted windows over both cheeks.
# Mk IV (Lv 50): fins on the shroud, cables from the cheeks to the collars, a piston sleeve.
# Mk V (Lv 100): light rings round the barrel, dampers, greeble plates and a label plate.
def joint(stage, at=Vector((0, 0, 0)), rot=(0, 0, 0), scale=1.0):
    parent, parts, prev = begin(f"joint_mk{stage}"); P = parts.append
    c = JOINT_L / 2
    P(cyl_y(0.34, 0.62, (c, 0, 0), "dark", bevel=0.015))
    for sy in (-1, 1):
        P(cyl_y(0.5, 0.1, (c, sy * 0.37, 0), "panel", bevel=0.012)); P(cyl_y(0.18, 0.14, (c, sy * 0.4, 0), "metal", bevel=0.01))
    P(cyl_x(0.2, 0.24, 0.12, "dark", verts=32, bevel=0.01)); P(cyl_x(0.2, 0.24, JOINT_L - 0.12, "dark", verts=32, bevel=0.01))
    P(cyl_y(0.045, 0.04, (c, -0.46, 0.0), "light", verts=16))
    if stage >= 2:
        for x in (0.03, JOINT_L - 0.03):
            P(torus_x(0.22, 0.025, x, "metal"))
            for i in range(6):
                a = 2 * math.pi * i / 6; P(cyl_x(0.02, 0.04, x, "metal", y=0.2 * math.cos(a), z=0.2 * math.sin(a), verts=10))
        P(cyl_y(0.355, 0.1, (c, 0, 0), "metal", bevel=0.01))
        P(cyl_x(0.08, 0.2, JOINT_L - 0.32, "satin", verts=20))
    if stage >= 3:
        P(box(0.7, 0.5, 0.14, (c, 0, 0.4), "panel", bevel=0.025)); P(box(0.5, 0.3, 0.03, (c, 0, 0.485), "dark"))
        for sy in (-1, 1): P(cyl_y(0.34, 0.02, (c, sy * 0.44, 0), "frost", verts=40))
    if stage >= 4:
        for i in range(5): P(box(0.05, 0.4, 0.1, (c - 0.24 + i * 0.12, 0, 0.5), "panel2", bevel=0.006))
        for sy in (-1, 1):
            P(cable([Vector((c, sy * 0.46, 0.34)), Vector((c * 0.5, sy * 0.4, 0.22)), Vector((0.1, sy * 0.15, 0.2))], 0.022, "dark"))
        P(cyl_x(0.12, 0.34, JOINT_L - 0.34, "metal", verts=24, bevel=0.008))
    if stage >= 5:
        for sy in (-1, 1): P(torus_at(0.36, 0.014, (c, sy * 0.2, 0), "light", rot=(math.pi / 2, 0, 0)))
        for sy in (-1, 1):
            P(box(0.34, 0.06, 0.2, (c - 0.1, sy * 0.45, -0.38), "panel2", bevel=0.01))
        P(box(0.2, 0.02, 0.06, (c + 0.1, 0.0, 0.57), "dark", bevel=0.005)); P(box(0.05, 0.022, 0.012, (c + 0.16, 0.0, 0.57), "light"))
    return end(parent, parts, prev, at, scale, rot)

# ---------- strut (plain) ----------
def strut(at=Vector((0, 0, 0)), rot=(0, 0, 0), scale=1.0):
    parent, parts, prev = begin("strut"); P = parts.append
    P(cyl_x(0.17, STRUT_L, STRUT_L / 2, "satin", verts=32))
    for x in (0.17, STRUT_L - 0.17):
        P(cyl_x(0.27, 0.3, x, "dark", verts=32, bevel=0.012)); P(torus_x(0.27, 0.02, x + (0.12 if x < 1 else -0.12), "metal"))
    P(cyl_x(0.235, 1.1, STRUT_L / 2, "panel", verts=32, bevel=0.01))
    for x in (STRUT_L / 2 - 0.55, STRUT_L / 2 + 0.55): P(torus_x(0.24, 0.012, x, "dark"))
    P(torus_x(0.24, 0.011, STRUT_L / 2 - 0.2, "light"))
    P(box(0.34, 0.02, 0.06, (STRUT_L / 2 + 0.15, -0.235, 0.0), "dark", bevel=0.005)); P(box(0.05, 0.022, 0.012, (STRUT_L / 2 + 0.25, -0.236, 0.0), "light"))
    return end(parent, parts, prev, at, scale, rot)

# ---------- foot (plain) ----------
def foot(at=Vector((0, 0, 0)), rot=(0, 0, 0), scale=1.0):
    parent, parts, prev = begin("foot"); P = parts.append
    P(cyl_z(0.28, 0.28, (0, 0, -0.14), "dark", verts=32, bevel=0.012))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.3, location=(0, 0, -0.4)); P(smooth(link(bpy.context.object, "metal")))
    P(cyl_z(0.8, 0.2, (0, 0, -0.72), "panel", verts=64, bevel=0.03))
    P(cyl_z(0.84, 0.09, (0, 0, -0.9), "dark", verts=64, bevel=0.02))
    P(torus_at(0.8, 0.02, (0, 0, -0.66), "light"))
    for i in range(3):
        a = 2 * math.pi * i / 3 + 0.5; bolt_z(P, 0.55 * math.cos(a), 0.55 * math.sin(a), -0.615)
    P(cyl_z(0.33, 0.1, (0, 0, -0.5), "panel2", verts=32, bevel=0.01))
    return end(parent, parts, prev, at, scale, rot)

PARTS = {"ring": ring, "deck": deck, "joint": joint}
