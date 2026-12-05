"""Builds the Syd Mead style room in Blender, bakes its lighting and exports it.

Run with Blender's Python module (pip install bpy numpy pillow pyoidn):
    python build_room.py <output_dir> [--samples 256] [--size 2048] [--preview]

Writes to <output_dir>:
    room.glb          the room geometry and materials (one UV set = lightmap UVs)
    room_sky.png      light arriving through the window from a uniform white sky
    room_lamps.png    light from the room's own lamps at night
Lightmaps are stored as sqrt(value / RANGE) in 8-bit PNG; the page decodes them.

Coordinates below are written in the web scene's axes (x right, y up, z towards
the viewer; the window wall is at z = -2) and converted with T().
"""
import math
import os
import sys
import time

import bpy  # must come before bmesh/mathutils
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

try:
    import pyoidn  # Intel Open Image Denoise (pip install pyoidn)
except ImportError:
    pyoidn = None

args = sys.argv[1:]
OUT = os.path.abspath(args[0]) if args and not args[0].startswith("--") else os.path.abspath("room_out")
SAMPLES = int(args[args.index("--samples") + 1]) if "--samples" in args else 256
SIZE = int(args[args.index("--size") + 1]) if "--size" in args else 2048
PREVIEW = "--preview" in args
RANGE = 4.0
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection


def T(x, y, z):
    return Vector((x, -z, y))


def lin(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


# ---------------------------------------------------------------- materials
MATS = {}
EMISSIVE = {}  # material name -> night emission strength


def material(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*lin(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if coat:
        b.inputs["Coat Weight"].default_value = coat
    if emit:
        b.inputs["Emission Color"].default_value = (*lin(emit), 1)
        b.inputs["Emission Strength"].default_value = strength
        EMISSIVE[name] = strength
    MATS[name] = m
    return m


M = {
    "wall": material("Wall", "#ddd6ec", 0.75),
    "ceiling": material("Ceiling", "#d3cce6", 0.85),
    "floor": material("Floor", "#151c33", 0.12, 0.1),
    "pit": material("PitFloor", "#1d2a52", 0.08, 0.1),
    "step": material("Step", "#e9e4f2", 0.4),
    "frame": material("Frame", "#0e1016", 0.28, 0.7),
    "seam": material("Seam", "#2a2836", 0.6),
    "leather": material("Leather", "#24262f", 0.38, 0.0, coat=0.3),
    "seat": material("Seat", "#34343f", 0.5),
    "tan": material("CushionTan", "#c98a4e", 0.6),
    "rust": material("CushionRust", "#cf6338", 0.6),
    "cream": material("CushionCream", "#eadbc0", 0.7),
    "chrome": material("Chrome", "#e2e6ee", 0.08, 1.0),
    "darkchrome": material("DarkChrome", "#3a3f4a", 0.2, 1.0),
    "tabletop": material("TableTop", "#0b0c10", 0.05, 0.2, coat=1.0),
    "strip": material("LightStrip", "#f4efe6", 0.4, emit="#ffd9b0", strength=30.0),
    "dome": material("DomeLight", "#f4f1f8", 0.35, emit="#ffe2bd", strength=12.0),
    "globe": material("Globe", "#f7f2ea", 0.3, emit="#ffd2a0", strength=40.0),
    "panel": material("ConsolePanel", "#0c0e13", 0.3, 0.4),
    "ledR": material("LedRed", "#ff4a4a", 0.4, emit="#ff4a4a", strength=6.0),
    "ledA": material("LedAmber", "#ff9a3c", 0.4, emit="#ff9a3c", strength=6.0),
    "ledC": material("LedCyan", "#7fe3ff", 0.4, emit="#7fe3ff", strength=6.0),
    "ledW": material("LedWhite", "#ffffff", 0.4, emit="#ffffff", strength=4.0),
    # Dieter Rams inspired wall pieces
    "alu": material("Aluminium", "#c4c6c9", 0.35, 0.75),
    "ramsWhite": material("RamsWhite", "#efede8", 0.5),
    "ramsGrey": material("RamsGrey", "#cfcdc7", 0.55),
    "ramsDark": material("RamsDark", "#2a2a2a", 0.45),
    "ramsOrange": material("RamsOrange", "#e2561c", 0.45),
    "screen": material("ScreenGlass", "#0d0e10", 0.2),
}

# ---------------------------------------------------------------- helpers
OBJECTS = []


def link(name, mesh, mat, bevel=0.0, segs=3):
    ob = bpy.data.objects.new(name, mesh)
    coll.objects.link(ob)
    if mat:
        ob.data.materials.append(mat)
    if bevel:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = "ANGLE"
    OBJECTS.append(ob)
    return ob


def box(name, w, h, d, x, y, z, mat, bevel=0.0, segs=3, rot=(0, 0, 0)):
    """Box of width w (x), height h (y), depth d (z) centred at (x, y, z) in web axes."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((w, d, h)), verts=bm.verts)
    bm.to_mesh(me)
    bm.free()
    ob = link(name, me, mat, bevel, segs)
    ob.location = T(x, y, z)
    ob.rotation_euler = (rot[0], rot[2] * -1, rot[1])  # web x, y(up), z -> blender x, z, -y
    return ob


def cylinder(name, r1, r2, h, x, y, z, mat, segs=48, bevel=0.0, caps=True):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, segments=segs, radius1=r1, radius2=r2, depth=h)
    bm.to_mesh(me)
    bm.free()
    ob = link(name, me, mat, bevel)
    ob.location = T(x, y, z)
    return ob


def sphere(name, r, x, y, z, mat, half=False, segs=32):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=r)
    if half:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context="VERTS")
    bm.to_mesh(me)
    bm.free()
    ob = link(name, me, mat)
    ob.location = T(x, y, z)
    return ob


def polyface(name, pts, mat, thickness=0.0):
    """Flat polygon from points given in blender coordinates."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    bm.faces.new(vs)
    bm.to_mesh(me)
    bm.free()
    ob = link(name, me, mat)
    if thickness:
        s = ob.modifiers.new("solid", "SOLIDIFY")
        s.thickness = thickness
        s.offset = 0.0
    return ob


def tube(name, pts, radius, mat, res=24):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 4
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for p, co in zip(sp.points, pts):
        p.co = (*T(*co), 1)
    sp.use_endpoint_u = True
    sp.order_u = 4
    sp.resolution_u = res
    ob = bpy.data.objects.new(name, cu)
    coll.objects.link(ob)
    ob.data.materials.append(mat)
    OBJECTS.append(ob)
    return ob


# ---------------------------------------------------------------- shell
# Cross-section of the room (web x, y) with rounded ceiling corners, extruded
# from the window wall (z = -2) to the back wall (z = 9.3).
X0, X1, H, R = -7.0, 7.0, 4.0, 0.55
Z0, Z1 = -2.0, 9.3
WIN = dict(left=-6.0, right=6.0, bottom=0.45, top=3.55)


def profile(n=10):
    pts = [(X1, 0.0), (X1, H - R)]
    for i in range(1, n):
        a = i / n * math.pi / 2
        pts.append((X1 - R + R * math.cos(a), H - R + R * math.sin(a)))
    pts += [(X1 - R, H), (X0 + R, H)]
    for i in range(1, n):
        a = math.pi / 2 + i / n * math.pi / 2
        pts.append((X0 + R + R * math.cos(a), H - R + R * math.sin(a)))
    pts += [(X0, H - R), (X0, 0.0)]
    return pts


prof = profile()
me = bpy.data.meshes.new("Shell")
bm = bmesh.new()
front = [bm.verts.new(T(x, y, Z0 - 0.2)) for x, y in prof]
back = [bm.verts.new(T(x, y, Z1)) for x, y in prof]
for i in range(len(prof) - 1):
    bm.faces.new([front[i], front[i + 1], back[i + 1], back[i]])
bm.normal_update()
bm.to_mesh(me)
bm.free()
shell = link("Shell", me, M["wall"])
sol = shell.modifiers.new("solid", "SOLIDIFY")
sol.thickness = 0.25
sol.offset = 0.0
# ceiling faces get the ceiling material
shell.data.materials.append(M["ceiling"])
for poly in shell.data.polygons:
    if poly.center.z > H - R - 0.01:
        poly.material_index = 1

# back wall
polyface("BackWall", [T(x, y, Z1) for x, y in reversed(prof)], M["wall"], 0.25)

# window wall pieces (inside face at z = -2, 0.3 thick going outwards)
def wall_piece(name, x0, x1, y0, y1):
    box(name, x1 - x0, y1 - y0, 0.3, (x0 + x1) / 2, (y0 + y1) / 2, Z0 - 0.15, M["wall"])


wall_piece("SillWall", X0, X1, 0.0, WIN["bottom"])
wall_piece("SideL", X0, WIN["left"], WIN["bottom"], WIN["top"])
wall_piece("SideR", WIN["right"], X1, WIN["bottom"], WIN["top"])
# above the window: follows the rounded profile
head = [(x, y) for x, y in prof if y >= WIN["top"] - 1e-6]
head_pts = [T(X1, WIN["top"], Z0)] + [T(x, y, Z0) for x, y in head] + [T(X0, WIN["top"], Z0)]
hw = polyface("HeadWall", head_pts, M["wall"], 0.3)

# window frame (mullions at the same x as the web scene's holograms expect)
for i, x in enumerate([-6, -2.62, 2.62, 6]):
    box(f"Mullion{i}", 0.16, WIN["top"] - WIN["bottom"], 0.34, x, (WIN["top"] + WIN["bottom"]) / 2, Z0, M["frame"], 0.02)
box("HeadRail", 12.3, 0.14, 0.34, 0, WIN["top"], Z0, M["frame"], 0.02)
box("SillRail", 12.3, 0.1, 0.34, 0, WIN["bottom"], Z0, M["frame"], 0.02)
box("Ledge", 13.2, 0.08, 0.55, 0, WIN["bottom"] - 0.04, Z0 + 0.3, M["step"], 0.03)

# ---------------------------------------------------------------- floor with a sunken lounge
PIT = dict(x0=-4.6, x1=4.6, z0=-1.3, z1=2.25, depth=0.42)
FT = 0.2
box("FloorFront", X1 - X0, FT, PIT["z0"] - Z0, 0, -FT / 2, (Z0 + PIT["z0"]) / 2, M["floor"])
box("FloorBack", X1 - X0, FT, Z1 - PIT["z1"], 0, -FT / 2, (PIT["z1"] + Z1) / 2, M["floor"])
box("FloorL", PIT["x0"] - X0, FT, PIT["z1"] - PIT["z0"], (X0 + PIT["x0"]) / 2, -FT / 2, (PIT["z0"] + PIT["z1"]) / 2, M["floor"])
box("FloorR", X1 - PIT["x1"], FT, PIT["z1"] - PIT["z0"], (PIT["x1"] + X1) / 2, -FT / 2, (PIT["z0"] + PIT["z1"]) / 2, M["floor"])
pw, pd = PIT["x1"] - PIT["x0"], PIT["z1"] - PIT["z0"]
box("PitFloor", pw, 0.1, pd, 0, -PIT["depth"] - 0.05, (PIT["z0"] + PIT["z1"]) / 2, M["pit"])
# pit edge trim (light coloured step nosing)
box("PitEdgeF", pw + 0.1, 0.05, 0.1, 0, -0.025, PIT["z0"], M["step"], 0.02)
box("PitEdgeL", 0.1, 0.05, pd, PIT["x0"], -0.025, (PIT["z0"] + PIT["z1"]) / 2, M["step"], 0.02)
box("PitEdgeR", 0.1, 0.05, pd, PIT["x1"], -0.025, (PIT["z0"] + PIT["z1"]) / 2, M["step"], 0.02)
for name, (w, d, x, z) in {
    "PitWallF": (pw, 0.04, 0, PIT["z0"] + 0.02), "PitWallB": (pw, 0.04, 0, PIT["z1"] - 0.02),
    "PitWallL": (0.04, pd, PIT["x0"] + 0.02, (PIT["z0"] + PIT["z1"]) / 2), "PitWallR": (0.04, pd, PIT["x1"] - 0.02, (PIT["z0"] + PIT["z1"]) / 2),
}.items():
    box(name, w, PIT["depth"], d, x, -PIT["depth"] / 2, z, M["step"])

# ---------------------------------------------------------------- banquettes in the pit
pf = -PIT["depth"]


def banquette(prefix, x0, x1, z, facing):
    """A run of tufted seats along x at depth z; facing -1 = towards the window."""
    n = max(1, round((x1 - x0) / 1.15))
    w = (x1 - x0) / n
    box(f"{prefix}Base", x1 - x0, 0.14, 0.95, (x0 + x1) / 2, pf + 0.07, z, M["darkchrome"], 0.03)
    for i in range(n):
        cx = x0 + w * (i + 0.5)
        box(f"{prefix}Seat{i}", w - 0.04, 0.22, 0.85, cx, pf + 0.25, z + 0.02 * facing, M["seat"], 0.09, 4)
        box(f"{prefix}Back{i}", w - 0.04, 0.62, 0.28, cx, pf + 0.66, z - 0.36 * facing, M["leather"], 0.12, 5, rot=(0.15 * -facing, 0, 0))
        for ty in (0.55, 0.78):
            sphere(f"{prefix}Btn{i}{ty}", 0.025, cx, pf + ty, z - 0.36 * facing + 0.15 * facing, M["frame"], segs=10)


banquette("BanqB", PIT["x0"] + 0.5, PIT["x1"] - 0.5, PIT["z1"] - 0.5, -1)
# side runs (rotated): build along z by making thin boxes manually
for side, x in (("L", PIT["x0"] + 0.5), ("R", PIT["x1"] - 0.5)):
    s = -1 if side == "L" else 1
    box(f"Banq{side}Base", 0.95, 0.14, 2.3, x, pf + 0.07, 0.2, M["darkchrome"], 0.03)
    for i in range(2):
        cz = -0.95 + i * 1.15 + 0.58
        box(f"Banq{side}Seat{i}", 0.85, 0.22, 1.11, x, pf + 0.25, cz, M["seat"], 0.09, 4)
        box(f"Banq{side}Back{i}", 0.28, 0.62, 1.11, x + 0.36 * s, pf + 0.66, cz, M["leather"], 0.12, 5, rot=(0, 0, -0.15 * s))
pillows = [(-2.6, "tan", 0.2), (-2.05, "rust", -0.1), (0.4, "cream", 0.1), (1.0, "tan", -0.25), (2.9, "rust", 0.2)]
for i, (x, m, r) in enumerate(pillows):
    box(f"Pillow{i}", 0.55, 0.42, 0.16, x, pf + 0.55, PIT["z1"] - 0.72, M[m], 0.08, 4, rot=(0.35, r, 0))

# low oval table in the pit
tbl = cylinder("TableTop", 1.0, 1.0, 0.05, 0, pf + 0.38, 0.45, M["tabletop"], 64)
tbl.scale = (1.6, 0.6, 1)
cylinder("TableStem", 0.12, 0.35, 0.34, 0, pf + 0.18, 0.45, M["chrome"], 32)

# ---------------------------------------------------------------- left wall: tall doors, seams, console
for z in (-1.4, 0.1, 1.6, 3.1, 4.6, 6.1, 7.6):
    box(f"SeamL{z}", 0.02, H - R - 0.1, 0.035, X0 + 0.005, (H - R) / 2, z, M["seam"])
for z in (6.5, 7.65):
    box(f"Door{z}", 0.06, 3.0, 1.12, X0 + 0.04, 1.5, z, M["wall"], 0.01)
box("DoorGap", 0.03, 3.05, 0.03, X0 + 0.06, 1.52, 7.075, M["frame"])
# arched floor lamp
cylinder("LampBase", 0.28, 0.28, 0.05, -6.2, 0.025, 2.6, M["chrome"], 48)
tube("LampArc", [(-6.2, 0.05, 2.6), (-6.2, 1.8, 2.6), (-5.9, 2.75, 2.2), (-5.1, 2.7, 1.5), (-4.7, 2.25, 1.2)], 0.025, M["chrome"])
sphere("LampGlobe", 0.2, -4.7, 2.08, 1.2, M["globe"])

# ---------------------------------------------------------------- right wall: domes, porthole, column
for i in range(10):
    d = sphere(f"Dome{i}", 0.11, X1 - 0.005, 2.0 + (i % 3) * 0.3 + (i % 2) * 0.05, 6.6 + (i // 3) * 0.32 + (i % 3) * 0.08, M["dome"], half=True)
    d.rotation_euler = (0, -math.pi / 2, 0)
bpy.ops.mesh.primitive_torus_add(major_radius=0.28, minor_radius=0.06, major_segments=48, minor_segments=16, location=T(X1 - 0.04, 3.05, 2.4), rotation=(0, math.pi / 2, 0))
port = bpy.context.active_object
port.data.materials.append(M["frame"])
OBJECTS.append(port)
pf_ = cylinder("PortFace", 0.24, 0.24, 0.01, X1 - 0.02, 3.05, 2.4, M["darkchrome"], 48)
pf_.rotation_euler = (0, math.pi / 2, 0)
y = 0.0
for i in range(40):
    h = 0.12 + ((i * 37) % 5) * 0.07
    r = 0.22 + ((i * 53) % 4) * 0.05
    if y + h > H - 0.05:
        break
    if i % 3 == 2:
        bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=0.05, major_segments=40, minor_segments=12, location=T(6.25, y + h / 2, 3.0))
        t = bpy.context.active_object
        t.data.materials.append(M["darkchrome"])
        OBJECTS.append(t)
    else:
        cylinder(f"Col{i}", r, r * 0.92, h, 6.25, y + h / 2, 3.0, M["chrome" if i % 2 == 0 else "darkchrome"], 40)
    y += h + 0.02
for k, a in enumerate((0, 2.1, 4.2)):
    tube(f"Hose{k}", [(6.25, 0.1, 3.0), (6.25 + math.cos(a) * 0.45, 1.2, 3.0 + math.sin(a) * 0.45),
                      (6.25 + math.cos(a) * 0.3, 2.6, 3.0 + math.sin(a) * 0.3), (6.25, 3.95, 3.0)], 0.035, M["frame"])

# ---------------------------------------------------------------- wall screens with Rams style pieces
# Pages are shown on these screens (the web scene places them at the same spots:
# scene/walls.js). Left wall: trackers. Right wall: mail.
SCREEN_W, SCREEN_H, SCREEN_Y = 2.05, 1.37, 1.7
WALLS = {"L": dict(x=X0, s=1, z=4.3), "R": dict(x=X1, s=-1, z=4.6)}


def on_wall(side, name, w, h, d, along, y, depth_off, mat, bevel=0.0, segs=3):
    """Box against a side wall. along = position along z, depth_off = distance out from the wall."""
    W = WALLS[side]
    return box(name, d, h, w, W["x"] + W["s"] * (depth_off + d / 2), y, along, mat, bevel, segs)


def dot_grid(side, name, z0, y0, cols, rows, pitch, r, out, mat):
    W = WALLS[side]
    for i in range(cols):
        for j in range(rows):
            c = cylinder(f"{name}{i}_{j}", r, r, 0.006, W["x"] + W["s"] * out, y0 + j * pitch, z0 + i * pitch, mat, 10)
            c.rotation_euler = (0, math.pi / 2, 0)


for side, W in WALLS.items():
    z = W["z"]
    # screen: aluminium bezel, dark glass
    on_wall(side, f"Bezel{side}", SCREEN_W + 0.12, SCREEN_H + 0.12, 0.04, z, SCREEN_Y, 0.0, M["alu"], 0.01)
    on_wall(side, f"Screen{side}", SCREEN_W, SCREEN_H, 0.01, z, SCREEN_Y, 0.04, M["screen"])
    # shelving: two aluminium rails, a long shelf below the screen and a short one above
    for k, dz in enumerate((-1.55, 1.55)):
        on_wall(side, f"Rail{side}{k}", 0.025, 3.0, 0.02, z + dz, 1.75, 0.0, M["alu"])
    on_wall(side, f"ShelfLow{side}", 3.2, 0.025, 0.32, z, 0.78, 0.0, M["ramsWhite"], 0.004)
    on_wall(side, f"ShelfHigh{side}", 1.0, 0.025, 0.28, z + (1.0 if side == "L" else -1.0), 2.75, 0.0, M["ramsWhite"], 0.004)

L, R = WALLS["L"]["z"], WALLS["R"]["z"]
# Left wall: receiver with a speaker grille and knobs, a turntable, books, a small speaker up high
on_wall("L", "Radio", 0.62, 0.24, 0.24, L - 1.0, 0.913, 0.03, M["ramsGrey"], 0.01)
dot_grid("L", "RadioDot", L - 1.24, 0.84, 7, 5, 0.032, 0.008, 0.272, M["ramsDark"])
for k in range(3):
    c = cylinder(f"Knob{k}", 0.022, 0.022, 0.03, WALLS["L"]["x"] + 0.285, 0.95 - k * 0.0, L - 0.92 + k * 0.08, M["alu"], 24)
    c.rotation_euler = (0, math.pi / 2, 0)
c = cylinder("RadioSwitch", 0.012, 0.012, 0.03, WALLS["L"]["x"] + 0.285, 0.86, L - 0.76, M["ramsOrange"], 16)
c.rotation_euler = (0, math.pi / 2, 0)
on_wall("L", "TurntablePlinth", 0.52, 0.09, 0.3, L + 0.15, 0.838, 0.0, M["ramsWhite"], 0.01)
platter = cylinder("Platter", 0.13, 0.13, 0.012, WALLS["L"]["x"] + 0.15, 0.89, L + 0.1, M["ramsDark"], 48)
cylinder("Spindle", 0.006, 0.006, 0.02, WALLS["L"]["x"] + 0.15, 0.9, L + 0.1, M["alu"], 12)
on_wall("L", "Tonearm", 0.012, 0.012, 0.16, L + 0.33, 0.9, 0.08, M["alu"])
for k, (w, h, m) in enumerate([(0.03, 0.26, "ramsDark"), (0.025, 0.23, "ramsWhite"), (0.04, 0.27, "ramsOrange"), (0.03, 0.22, "ramsGrey"), (0.028, 0.25, "ramsDark")]):
    on_wall("L", f"Book{k}", w, h, 0.2, L + 0.9 + k * 0.045, 0.79 + h / 2, 0.04, M[m])
on_wall("L", "SpeakerHigh", 0.26, 0.34, 0.2, L + 0.95, 2.935, 0.02, M["ramsWhite"], 0.01)
dot_grid("L", "SpkDot", L + 0.85, 2.84, 5, 6, 0.04, 0.009, 0.222, M["ramsGrey"])

# Right wall: pair of speakers, a calculator-style control box, a clock (hands are live in the browser)
for k, dz in enumerate((-1.25, 1.25)):
    on_wall("R", f"Speaker{k}", 0.24, 0.46, 0.22, R + dz, 0.793 + 0.23, 0.02, M["ramsWhite"], 0.01)
    dot_grid("R", f"SpkR{k}_", R + dz - 0.08, 0.86, 5, 9, 0.04, 0.009, 0.242, M["ramsGrey"])
on_wall("R", "CalcBody", 0.4, 0.06, 0.24, R, 0.823, 0.02, M["ramsDark"], 0.008)
for i in range(4):
    for j in range(3):
        m = M["ramsOrange"] if (i, j) == (3, 0) else M["ramsGrey"]
        b = cylinder(f"Key{i}{j}", 0.018, 0.018, 0.012, WALLS["R"]["x"] - 0.07 - j * 0.06, 0.86, R - 0.12 + i * 0.08, m, 16)
cylinder("ClockFace", 0.3, 0.3, 0.03, WALLS["R"]["x"] - 0.015, 3.1, R, M["ramsWhite"], 64).rotation_euler = (0, math.pi / 2, 0)
for h in range(12):
    a = h / 12 * math.tau
    long = h % 3 == 0
    tick = box(f"Tick{h}", 0.006, 0.06 if long else 0.035, 0.012, WALLS["R"]["x"] - 0.033, 3.1 + math.cos(a) * 0.24, R + math.sin(a) * 0.24, M["ramsDark"], rot=(a, 0, 0))

# ---------------------------------------------------------------- ceiling light strips and downlights
box("StripWin", 12.0, 0.03, 0.14, 0, H - 0.015, Z0 + 0.55, M["strip"])
box("StripBack", 12.0, 0.03, 0.14, 0, H - 0.015, Z1 - 0.6, M["strip"])
for x in (-3.5, 0, 3.5):
    cylinder(f"Down{x}", 0.16, 0.16, 0.02, x, H - 0.01, 4.5, M["strip"], 32)

# ---------------------------------------------------------------- finalize geometry
bpy.ops.object.select_all(action="DESELECT")
for ob in OBJECTS:
    ob.select_set(True)
bpy.context.view_layer.objects.active = OBJECTS[0]
bpy.ops.object.convert(target="MESH")
meshes = [o for o in bpy.context.selected_objects if o.type == "MESH"]
bpy.ops.object.join()
room = bpy.context.view_layer.objects.active
room.name = "Room"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
try:
    bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
except Exception as e:  # older/newer API
    print("auto smooth unavailable:", e)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=0.0005)
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
bpy.ops.object.mode_set(mode="OBJECT")
print("triangles:", sum(len(p.vertices) - 2 for p in room.data.polygons))

# ---------------------------------------------------------------- baking
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 2
scene.render.bake.margin = 12
world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]

img = bpy.data.images.new("bake", SIZE, SIZE, float_buffer=True)
for m in MATS.values():
    n = m.node_tree.nodes.new("ShaderNodeTexImage")
    n.image = img
    m.node_tree.nodes.active = n


def set_emission(on):
    for name, strength in EMISSIVE.items():
        MATS[name].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = strength if on else 0.0


def bake(label):
    t = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=12, use_clear=True)
    px = np.ascontiguousarray(np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)[::-1, :, :3])
    if pyoidn:
        px = pyoidn.denoise(px, filter_type="RTLightmap", quality="high")
    enc = np.sqrt(np.clip(px / RANGE, 0, 1))
    Image.fromarray((enc * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, f"room_{label}.png"), optimize=True)
    print(f"baked {label} in {time.time() - t:.0f}s, mean {px.mean():.3f}, p99 {np.percentile(px, 99):.3f}")


bpy.ops.object.select_all(action="DESELECT")
room.select_set(True)
bpy.context.view_layer.objects.active = room

# Sky: uniform white sky outside, room lights off.
bg.inputs["Color"].default_value = (1, 1, 1, 1)
bg.inputs["Strength"].default_value = 1.0
set_emission(False)
bake("sky")

# Lamps: dark outside, every emissive surface on, plus soft fill from the ceiling.
bg.inputs["Strength"].default_value = 0.0
set_emission(True)
for i, x in enumerate((-3.5, 0, 3.5)):
    ld = bpy.data.lights.new(f"Fill{i}", "AREA")
    ld.energy = 220
    ld.size = 0.6
    ld.color = lin("#ffcf9a")
    lo = bpy.data.objects.new(f"Fill{i}", ld)
    lo.location = T(x, H - 0.05, 4.5)
    coll.objects.link(lo)
bake("lamps")

# ---------------------------------------------------------------- export
for m in MATS.values():
    for n in [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]:
        m.node_tree.nodes.remove(n)
    set_emission(True)
for o in [o for o in scene.objects if o.type == "LIGHT"]:
    bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "room.glb"), export_format="GLB", use_selection=True,
                          export_apply=True, export_texcoords=True, export_normals=True, export_yup=True)
print("done", OUT)
