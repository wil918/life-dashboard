"""Builds the Syd Mead style room in Blender, bakes its lighting and exports it.

Run with Blender's Python module (pip install bpy numpy pillow pyoidn):
    python build_room.py <output_dir> [--samples 256] [--size 2048]
    python build_room.py <output_dir> --models [--shots mail,trackers]   (previews only, no bake)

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
# the window wraps round the front-left corner and runs along the left wall to ZW,
# stopping short of the arched floor lamp; its top there is where the ceiling curve starts
ZW = 2.15
WIN_SIDE_TOP = 3.45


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
# the straight part of the left wall is left out here and built round the window below
sprof = prof[:-1]
front = [bm.verts.new(T(x, y, Z0 - 0.2)) for x, y in sprof]
back = [bm.verts.new(T(x, y, Z1)) for x, y in sprof]
for i in range(len(sprof) - 1):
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

# left wall: solid behind the window, and a low wall under it
box("LeftWall", 0.25, H - R, Z1 - ZW, X0, (H - R) / 2, (ZW + Z1) / 2, M["wall"])
box("LeftSillWall", 0.25, WIN["bottom"], ZW - (Z0 - 0.2), X0, WIN["bottom"] / 2, (ZW + Z0 - 0.2) / 2, M["wall"])

# back wall
polyface("BackWall", [T(x, y, Z1) for x, y in reversed(prof)], M["wall"], 0.25)

# window wall pieces (inside face at z = -2, 0.3 thick going outwards)
def wall_piece(name, x0, x1, y0, y1):
    box(name, x1 - x0, y1 - y0, 0.3, (x0 + x1) / 2, (y0 + y1) / 2, Z0 - 0.15, M["wall"])


wall_piece("SillWall", X0, X1, 0.0, WIN["bottom"])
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
# the ledge stops at x = -6.3, where the ledge along the left window takes over
box("Ledge", 12.9, 0.08, 0.55, 0.15, WIN["bottom"] - 0.04, Z0 + 0.3, M["step"], 0.03)
# round the corner: rails continue to a corner post, then along the left wall to ZW
box("HeadRailC", 0.85, 0.14, 0.34, X0 + 0.425, WIN["top"], Z0, M["frame"], 0.02)
box("SillRailC", 0.85, 0.1, 0.34, X0 + 0.425, WIN["bottom"], Z0, M["frame"], 0.02)
box("CornerPost", 0.2, WIN["top"] + 0.07 - (WIN["bottom"] - 0.05), 0.2, X0 + 0.07, (WIN["top"] + 0.07 + WIN["bottom"] - 0.05) / 2, Z0 + 0.0, M["frame"], 0.02)
XLi = X0 + 0.125  # inside face of the left wall
sl = ZW - Z0
box("HeadRailS", 0.34, 0.16, sl, XLi, WIN_SIDE_TOP + 0.05, (Z0 + ZW) / 2, M["frame"], 0.02)
box("SillRailS", 0.34, 0.1, sl, XLi, WIN["bottom"], (Z0 + ZW) / 2, M["frame"], 0.02)
for i, z in enumerate([(Z0 + ZW) / 2, ZW]):
    box(f"MullionS{i}", 0.34, WIN_SIDE_TOP - WIN["bottom"], 0.16, XLi, (WIN_SIDE_TOP + WIN["bottom"]) / 2, z, M["frame"], 0.02)
box("LedgeS", 0.55, 0.08, ZW + 0.1 - (Z0 + 0.025), XLi + 0.3 - 0.025, WIN["bottom"] - 0.04, (ZW + 0.1 + Z0 + 0.025) / 2, M["step"], 0.03)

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
for z in (3.1, 4.6, 6.1, 7.6):
    box(f"SeamL{z}", 0.02, H - R - 0.1, 0.035, X0 + 0.005, (H - R) / 2, z, M["seam"])
# (the tall doors that stood at z 6.5 and 7.65 made way for the food planner board, below)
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

# ---------------------------------------------------------------- walls where the pages live (Dieter Rams references)
# The pages are drawn straight onto these surfaces by the web scene (scene/walls.js
# uses the same numbers). Left wall: trackers on a steel pinboard. Right wall: mail
# on a module of a Braun style hi-fi wall unit hung on aluminium rails.
M.update({
    "braunFace": material("BraunFace", "#ebe9e4", 0.45),
    "braunGrille": material("BraunGrille", "#a3a29d", 0.85),
    "grilleDark": material("GrilleDark", "#8f8e89", 0.85),
    "scale": material("TunerScale", "#f6f4ee", 0.4, emit="#fff0d4", strength=1.5),
    "slot": material("Slot", "#3a3a38", 0.6),
    "steel": material("SteelBoard", "#7e7d79", 0.5),
    "steelDark": material("SteelDark", "#55544f", 0.45),
    "stone": material("Stone", "#cbc4b8", 0.6),
    "wood": material("Wood", "#b07f52", 0.55),
    "woodDark": material("WoodDark", "#4b3f36", 0.5),
    "frost": material("Frost", "#f2ece2", 0.3, emit="#ffe7c7", strength=3.0),
    "frostShade": material("FrostShade", "#cfc6b8", 0.4, emit="#e9d3b5", strength=1.2),
    "frostLine": material("FrostLine", "#d6cec0", 0.4),
    "paper": material("Paper", "#f1eee6", 0.7),
    "photo": material("Photo", "#5b5a57", 0.4),
    "black": material("Black", "#1c1c1c", 0.5),
    "vinylCream": material("SleeveCream", "#e7dcc4", 0.7),
    "vinylBlue": material("SleeveBlue", "#46546b", 0.6),
    # named LightStrip* so the web scene dims it with the other strips
    "barLight": material("LightStripBar", "#fff6ea", 0.4, emit="#ffd9b0", strength=30.0),
})


def light_bar(side, name, along, y, length, out=0.26):
    """Slim aluminium bar light on two arms, shining down onto the wall below it."""
    on_wall(side, f"{name}Body", length, 0.035, 0.06, along, y, out - 0.06, M["alu"], 0.004)
    on_wall(side, f"{name}Diffuser", length - 0.02, 0.006, 0.046, along, y - 0.02, out - 0.053, M["barLight"])
    for k, dz in enumerate((-length * 0.38, length * 0.38)):
        on_wall(side, f"{name}Arm{k}", 0.014, 0.014, out - 0.06, along + dz, y, 0.0, M["alu"])
        on_wall(side, f"{name}Plate{k}", 0.05, 0.08, 0.008, along + dz, y, 0.0, M["alu"], 0.002)
# the shell is solidified about its centre, so the inside faces of the side walls sit 0.125 in
XL, XR = X0 + 0.125, X1 - 0.125
WALLS = {"L": dict(x=XL, s=1, z=4.0), "R": dict(x=XR, s=-1, z=4.6)}
PAGE = {"L": dict(w=2.0, h=1.32, y=1.55), "R": dict(w=1.64, h=1.04, y=1.55)}


def on_wall(side, name, w, h, d, along, y, depth_off, mat, bevel=0.0, segs=3, rot=(0, 0, 0)):
    """Box against a side wall. along = position along z, depth_off = distance out from the wall."""
    W = WALLS[side]
    return box(name, d, h, w, W["x"] + W["s"] * (depth_off + d / 2), y, along, mat, bevel, segs, rot)


def wall_disc(side, name, r, t, along, y, out, mat, segs=40):
    """Disc facing out of a side wall, its back face `out` metres from the wall."""
    W = WALLS[side]
    c = cylinder(name, r, r, t, W["x"] + W["s"] * (out + t / 2), y, along, mat, segs)
    c.rotation_euler = (0, math.pi / 2, 0)
    return c


def wx(side, out):
    W = WALLS[side]
    return W["x"] + W["s"] * out


# ---- left wall: steel pinboard, stone shelf with tins, tool rail, frosted cabinet
L = WALLS["L"]["z"]
on_wall("L", "Pinboard", 2.3, 1.55, 0.02, L, 1.55, 0.0, M["steel"], 0.003)
# stone shelf below the board with tin cups of pencils and a stack of notebooks
on_wall("L", "StoneShelf", 1.5, 0.04, 0.34, L - 0.25, 0.74, 0.0, M["stone"], 0.004)
for k, dz in enumerate((-0.6, 0.1)):
    on_wall("L", f"ShelfBracket{k}", 0.02, 0.12, 0.26, L - 0.25 + dz, 0.66, 0.0, M["alu"])
for k, (dz, r, h) in enumerate([(-0.85, 0.045, 0.12), (-0.74, 0.04, 0.1), (-0.63, 0.045, 0.13), (0.25, 0.04, 0.11)]):
    cx, cz = wx("L", 0.17), L + dz
    cylinder(f"Tin{k}", r, r, h, cx, 0.76 + h / 2, cz, M["alu"], 32)
    for p in range(6):
        a = p / 6 * math.tau + k
        ph = 0.15 + ((p * 7 + k) % 4) * 0.02
        pc = cylinder(f"Pencil{k}_{p}", 0.0045, 0.0045, ph, cx + math.cos(a) * r * 0.5, 0.77 + ph / 2, cz + math.sin(a) * r * 0.5,
                      M["black"] if (p + k) % 3 else M["wood"], 8)
        pc.rotation_euler = (math.cos(a) * 0.12, math.sin(a) * 0.12, 0)
for k in range(3):
    box(f"Notebook{k}", 0.15, 0.022, 0.21, wx("L", 0.17) + (k % 2) * 0.01, 0.771 + k * 0.023, L - 0.25 + 0.22 + k * 0.012, M["black"], 0.003)
# tool rail above the board's right edge: a ruler and two knives
on_wall("L", "ToolRail", 0.62, 0.04, 0.03, L - 0.75, 2.85, 0.0, M["steelDark"], 0.003)
on_wall("L", "Ruler", 0.035, 0.42, 0.004, L - 0.55, 2.66, 0.03, M["alu"])
for k, dz in enumerate((-0.95, -0.88)):
    c = cylinder(f"KnifeHandle{k}", 0.012, 0.012, 0.11, wx("L", 0.047), 2.75, L + dz, M["wood"], 16)
    on_wall("L", f"KnifeBlade{k}", 0.014, 0.08, 0.003, L + dz, 2.85, 0.045, M["alu"])
# a photo and two paper swatches on the wall above the board
on_wall("L", "Photo", 0.22, 0.16, 0.002, L + 0.55, 2.62, 0.0, M["photo"])
on_wall("L", "PhotoBorder", 0.24, 0.18, 0.0015, L + 0.55, 2.62, 0.0, M["paper"])
for k in range(2):
    on_wall("L", f"Swatch{k}", 0.1, 0.07, 0.002, L + 0.95, 2.66 - k * 0.09, 0.0, M["grilleDark"] if k else M["braunFace"])
# light bar over the board
light_bar("L", "BarL", L, 2.5, 2.2, 0.34)
# frosted glass cabinet on thin legs, lit from inside
CZ = L + 1.55
for k, (dx, dz) in enumerate([(0.06, -0.33), (0.06, 0.33), (0.4, -0.33), (0.4, 0.33)]):
    box(f"CabLeg{k}", 0.022, 0.7, 0.022, wx("L", dx), 0.35, CZ + dz, M["alu"])
box("CabFrame", 0.4, 0.025, 0.7, wx("L", 0.23), 0.7, CZ, M["alu"])
on_wall("L", "CabBody", 0.7, 1.05, 0.38, CZ, 1.24, 0.04, M["woodDark"], 0.006)
box("CabFront", 0.006, 1.0, 0.66, wx("L", 0.423), 1.24, CZ, M["frost"])
# shelves and dividers seen through the frosted front, and blurred shapes of objects
for k, (y, dz0, dz1) in enumerate([(1.42, -0.33, 0.33), (1.06, -0.33, 0.33)]):
    box(f"CabShelf{k}", 0.004, 0.008, dz1 - dz0, wx("L", 0.428), y, CZ + (dz0 + dz1) / 2, M["frostLine"])
for k, (dz, y0, y1) in enumerate([(-0.08, 1.42, 1.74), (0.17, 1.42, 1.74), (0.02, 1.06, 1.42), (0.05, 0.74, 1.06)]):
    box(f"CabDiv{k}", 0.004, y1 - y0, 0.008, wx("L", 0.428), (y0 + y1) / 2, CZ + dz, M["frostLine"])
for k, (dz, y, w, h) in enumerate([(-0.2, 1.5, 0.12, 0.09), (0.05, 1.53, 0.06, 0.15), (0.25, 1.52, 0.07, 0.12),
                                    (-0.15, 1.14, 0.09, 0.1), (0.15, 1.16, 0.04, 0.18), (-0.18, 0.82, 0.11, 0.16), (0.2, 0.84, 0.06, 0.2)]):
    box(f"CabShape{k}", 0.003, h, w, wx("L", 0.4275), y, CZ + dz, M["frostShade"], 0.012)

# ---- left wall, towards the back: the food and gym planner. A white enamel board in an
# aluminium frame on two Vitsoe style rails, a light bar above, a shelf below with storage
# jars and a kitchen scale, and a kettlebell on the floor. scene/walls.js (station "food")
# draws the page on the board: 1.8 m wide, 1440 x 840 px, centred at FOOD.
FOOD = dict(z=7.07, y=1.55, w=1.8, h=1.05)
M.update({
    "enamel": material("Enamel", "#f2f1ec", 0.28, coat=0.6),
    "jarGlass": material("JarGlass", "#e9ece6", 0.15),
    "jarLid": material("JarLid", "#c7c3ba", 0.45),
    "castIron": material("CastIron", "#2a2a29", 0.6, 0.4),
})
FZ = FOOD["z"]
for k, dz in enumerate((-1.02, 1.02)):
    on_wall("L", f"FoodRail{k}", 0.03, 3.3, 0.015, FZ + dz, 1.8, 0.0, M["alu"])
    for j in range(60):
        on_wall("L", f"FoodRailSlot{k}_{j}", 0.008, 0.025, 0.002, FZ + dz, 0.25 + j * 0.052, 0.015, M["slot"])
# the board stands 2 cm off the wall on the rails; the page sits on its face
on_wall("L", "FoodBoard", FOOD["w"] + 0.1, FOOD["h"] + 0.1, 0.012, FZ, FOOD["y"], 0.02, M["enamel"], 0.003)
for k, (w, h, dz, dy) in enumerate([(FOOD["w"] + 0.124, 0.012, 0, FOOD["h"] / 2 + 0.056), (FOOD["w"] + 0.124, 0.012, 0, -(FOOD["h"] / 2 + 0.056)),
                                     (0.012, FOOD["h"] + 0.124, -(FOOD["w"] / 2 + 0.056), 0), (0.012, FOOD["h"] + 0.124, FOOD["w"] / 2 + 0.056, 0)]):
    on_wall("L", f"FoodEdge{k}", w, h, 0.018, FZ + dz, FOOD["y"] + dy, 0.018, M["alu"])
light_bar("L", "BarFood", FZ, 2.32, 1.7, 0.3)
# shelf on the rails with three storage jars (oats, rice, lentils) and a kitchen scale
on_wall("L", "FoodShelf", 1.9, 0.02, 0.26, FZ, 0.86, 0.0, M["alu"], 0.003)
for k, (dz, r, h, fill) in enumerate([(-0.7, 0.06, 0.2, "#d9c9a6"), (-0.54, 0.06, 0.24, "#ece6d6"), (-0.38, 0.06, 0.17, "#c46b3a")]):
    cx = wx("L", 0.13)
    cylinder(f"JarFill{k}", r - 0.006, r - 0.006, h * 0.7, cx, 0.87 + h * 0.35, FZ + dz, material(f"JarFill{k}", fill, 0.8), 32)
    cylinder(f"Jar{k}", r, r, h, cx, 0.87 + h / 2, FZ + dz, M["jarGlass"], 40)
    cylinder(f"JarLid{k}", r + 0.004, r + 0.004, 0.025, cx, 0.87 + h + 0.0125, FZ + dz, M["jarLid"], 40)
box("Scale", 0.2, 0.025, 0.2, wx("L", 0.13), 0.883, FZ + 0.6, M["ramsWhite"], 0.008)
cylinder("ScaleDial", 0.035, 0.035, 0.004, wx("L", 0.13) + 0.07, 0.897, FZ + 0.6, M["black"], 24)
box("ScalePlate", 0.17, 0.006, 0.17, wx("L", 0.13), 0.899, FZ + 0.6, M["alu"], 0.002)
# a kettlebell on the floor below the board
cylinder("KbBase", 0.075, 0.075, 0.03, wx("L", 0.3), 0.015, FZ + 0.75, M["castIron"], 32)
sphere("KbBell", 0.11, wx("L", 0.3), 0.12, FZ + 0.75, M["castIron"], segs=40)
tube("KbHandle", [(wx("L", 0.3), 0.2, FZ + 0.66), (wx("L", 0.3), 0.3, FZ + 0.68), (wx("L", 0.3), 0.33, FZ + 0.75),
                   (wx("L", 0.3), 0.3, FZ + 0.82), (wx("L", 0.3), 0.2, FZ + 0.84)], 0.016, M["castIron"])

# ---- right wall: hi-fi wall unit (speaker, receiver, tape deck, speaker) on rails
R = WALLS["R"]["z"]
for k, dz in enumerate((-0.92, 0.92)):
    on_wall("R", f"Rail{k}", 0.03, 3.3, 0.015, R + dz, 1.8, 0.0, M["alu"])
    for j in range(60):
        on_wall("R", f"RailSlot{k}_{j}", 0.008, 0.025, 0.002, R + dz, 0.25 + j * 0.052, 0.015, M["slot"])
BY = 2.32


def module(name, dz):
    on_wall("R", name, 0.6, 0.3, 0.2, R + dz, BY, 0.03, M["braunFace"], 0.006)


for k, (dz, outer) in enumerate([(-0.93, -1), (0.93, 1)]):
    module(f"Speaker{k}", dz)
    on_wall("R", f"Grille{k}", 0.56, 0.26, 0.004, R + dz, BY, 0.23, M["braunGrille"], 0.002)
    wall_disc("R", f"Woofer{k}", 0.095, 0.002, R + dz + outer * 0.1, BY, 0.234, M["grilleDark"], 48)
    wall_disc("R", f"Tweeter{k}", 0.035, 0.002, R + dz - outer * 0.16, BY + 0.03, 0.234, M["grilleDark"], 32)
# receiver: vent slots, two tuning scales, knobs, an orange switch
RZ = R - 0.31
module("Receiver", -0.31)
for j in range(9):
    on_wall("R", f"Vent{j}", 0.005, 0.13, 0.002, RZ - 0.25 + j * 0.012, BY + 0.03, 0.23, M["slot"])
for k, y in enumerate((BY + 0.07, BY - 0.015)):
    on_wall("R", f"Scale{k}", 0.2, 0.05, 0.003, RZ + 0.02, y, 0.23, M["scale"])
    for t in range(9):
        on_wall("R", f"ScaleTick{k}_{t}", 0.0015, 0.012, 0.001, RZ - 0.06 + t * 0.02, y - 0.012, 0.233, M["slot"])
    wall_disc("R", f"TuneKnob{k}", 0.016, 0.02, RZ + 0.17, y, 0.23, M["alu"], 24)
for j in range(5):
    wall_disc("R", f"Knob{j}", 0.011, 0.016, RZ - 0.06 + j * 0.045, BY - 0.1, 0.23, M["ramsDark"], 20)
wall_disc("R", "PowerSwitch", 0.008, 0.012, RZ - 0.2, BY - 0.1, 0.23, M["ramsOrange"], 16)
# tape deck: two reels, head block, piano keys
TZ = R + 0.31
module("TapeDeck", 0.31)
for k, dz in enumerate((-0.13, 0.13)):
    wall_disc("R", f"Reel{k}", 0.085, 0.006, TZ + dz, BY + 0.045, 0.23, M["chrome"], 48)
    wall_disc("R", f"Hub{k}", 0.02, 0.008, TZ + dz, BY + 0.045, 0.236, M["ramsDark"], 24)
    for h in range(3):
        a = h / 3 * math.tau + 0.4
        wall_disc("R", f"ReelHole{k}_{h}", 0.022, 0.001, TZ + dz + math.cos(a) * 0.05, BY + 0.045 + math.sin(a) * 0.05, 0.2365, M["ramsDark"], 20)
on_wall("R", "HeadBlock", 0.13, 0.03, 0.02, TZ, BY - 0.055, 0.23, M["ramsDark"], 0.003)
for j in range(6):
    on_wall("R", f"PianoKey{j}", 0.022, 0.016, 0.01, TZ - 0.07 + j * 0.028, BY - 0.11, 0.23, M["ramsDark"] if j in (2, 5) else M["ramsWhite"], 0.002)
on_wall("R", "VuMeter", 0.06, 0.025, 0.003, TZ + 0.2, BY - 0.1, 0.23, M["scale"])
# the page module, hung between the rails under the band
on_wall("R", "PageModule", 1.7, 1.1, 0.03, R, PAGE["R"]["y"], 0.02, M["braunFace"], 0.004)
# turntable shelf with records
on_wall("R", "TrayShelf", 1.84, 0.02, 0.38, R, 0.59, 0.0, M["alu"], 0.003)
on_wall("R", "TrayLip", 1.84, 0.05, 0.012, R, 0.615, 0.37, M["alu"], 0.002)
on_wall("R", "TurntablePlinth", 0.5, 0.1, 0.34, R - 0.45, 0.65, 0.02, M["braunFace"], 0.008)
cylinder("Platter", 0.15, 0.15, 0.014, wx("R", 0.19), 0.707, R - 0.48, M["ramsDark"], 64)
cylinder("RecordLabel", 0.045, 0.045, 0.003, wx("R", 0.19), 0.715, R - 0.48, M["ramsOrange"], 32)
cylinder("Spindle", 0.005, 0.005, 0.02, wx("R", 0.19), 0.72, R - 0.48, M["alu"], 12)
cylinder("ArmPivot", 0.018, 0.018, 0.03, wx("R", 0.3), 0.715, R - 0.28, M["alu"], 20)
box("Tonearm", 0.012, 0.01, 0.2, wx("R", 0.27), 0.728, R - 0.36, M["alu"], rot=(0, 0.35, 0))
for k in range(6):
    m = [M["black"], M["vinylCream"], M["ramsOrange"], M["braunGrille"], M["vinylBlue"], M["black"]][k]
    on_wall("R", f"Sleeve{k}", 0.006, 0.31, 0.31, R + 0.2 + k * 0.035, 0.76, 0.03, m, rot=(0.0, 0.0, 0.0))
on_wall("R", "RecordStop", 0.01, 0.12, 0.3, R + 0.42, 0.66, 0.04, M["alu"])
# light bar under the hi-fi band, washing down over the page module
light_bar("R", "BarR", R, 2.135, 1.6, 0.3)
# wall clock above the unit (hands are live in the browser)
cylinder("ClockFace", 0.3, 0.3, 0.03, XR - 0.015, 3.1, R, M["ramsWhite"], 64).rotation_euler = (0, math.pi / 2, 0)
for h in range(12):
    a = h / 12 * math.tau
    long = h % 3 == 0
    box(f"Tick{h}", 0.006, 0.06 if long else 0.035, 0.012, XR - 0.033, 3.1 + math.cos(a) * 0.24, R + math.sin(a) * 0.24, M["ramsDark"], rot=(a, 0, 0))

# ---- back wall: gallery wall for the fashion references (a large, evenly lit panel)
ZB = Z1 - 0.125  # inside face of the back wall
M.update({
    "brushed": material("BrushedAlu", "#c6c6c1", 0.42, 0.7),
    "oak": material("Oak", "#c9a57a", 0.55),
})
GAL = dict(w=3.2, h=1.8, y=1.65)  # page area; scene/walls.js uses the same numbers


def on_back(name, w, h, d, x, y, out, mat, bevel=0.0, segs=3):
    """Box against the back wall; out = distance from the wall to its back face."""
    return box(name, w, h, d, x, y, ZB - out - d / 2, mat, bevel, segs)


on_back("GalleryBoard", GAL["w"] + 0.2, GAL["h"] + 0.2, 0.03, 0, GAL["y"], 0.0, M["brushed"], 0.003)
for k, (w, h, x, y) in enumerate([(GAL["w"] + 0.24, 0.012, 0, GAL["y"] + GAL["h"] / 2 + 0.106), (GAL["w"] + 0.24, 0.012, 0, GAL["y"] - GAL["h"] / 2 - 0.106),
                                   (0.012, GAL["h"] + 0.224, -(GAL["w"] / 2 + 0.106), GAL["y"]), (0.012, GAL["h"] + 0.224, GAL["w"] / 2 + 0.106, GAL["y"])]):
    on_back(f"GalleryEdge{k}", w, h, 0.036, x, y, 0.0, M["alu"])
# wall-washer bar above, on two arms, lighting the board evenly
on_back("GalBarBody", 3.3, 0.035, 0.06, 0, 2.85, 0.36, M["alu"], 0.004)
on_back("GalBarDiffuser", 3.28, 0.006, 0.046, 0, 2.83, 0.367, M["barLight"])
for k, x in enumerate((-1.2, 1.2)):
    on_back(f"GalBarArm{k}", 0.014, 0.014, 0.36, x, 2.85, 0.0, M["alu"])
    on_back(f"GalBarPlate{k}", 0.05, 0.08, 0.008, x, 2.85, 0.0, M["alu"], 0.002)
# low sideboard (Vitsoe 620 style) with a few things on it
on_back("Sideboard", 2.6, 0.46, 0.44, 0, 0.29, 0.03, M["ramsWhite"], 0.006)
on_back("SideboardPlinth", 2.5, 0.06, 0.4, 0, 0.03, 0.05, M["alu"])
for k, x in enumerate((-0.65, 0.65)):
    on_back(f"SideboardSeam{k}", 0.004, 0.42, 0.002, x, 0.29, 0.47, M["seam"])
for k in range(4):
    on_back(f"LookBook{k}", 0.34 - k * 0.02, 0.035, 0.26, -0.85 + k * 0.01, 0.537 + k * 0.036, 0.12, M[["black", "paper", "ramsGrey", "black"][k]], 0.003)
cylinder("Vase", 0.07, 0.05, 0.32, 0.7, 0.68, ZB - 0.25, M["ramsDark"], 40)
cylinder("VaseBowl", 0.13, 0.08, 0.07, 0.25, 0.555, ZB - 0.22, M["oak"], 40)
on_back("SideClock", 0.12, 0.12, 0.06, 1.05, 0.58, 0.2, M["black"], 0.01)
c = cylinder("SideClockFace", 0.045, 0.045, 0.004, 1.05, 0.58, ZB - 0.262, M["ramsWhite"], 32)
c.rotation_euler = (math.pi / 2, 0, 0)

# ---- back wall, left: a hi-fi style module for markets, with a pocket calculator and radio below
M.update({"anthracite": material("Anthracite", "#2d2d2c", 0.5)})
SX = -4.4
STK = dict(w=1.64, h=1.04, y=1.55)
for k, dx in enumerate((-0.92, 0.92)):
    on_back(f"StkRail{k}", 0.03, 3.3, 0.015, SX + dx, 1.8, 0.0, M["alu"])
    for j in range(60):
        on_back(f"StkRailSlot{k}_{j}", 0.008, 0.025, 0.002, SX + dx, 0.25 + j * 0.052, 0.015, M["slot"])
on_back("StkModule", 1.7, 1.1, 0.03, SX, STK["y"], 0.02, M["braunFace"], 0.004)
on_back("StkBarBody", 1.6, 0.035, 0.06, SX, 2.2, 0.26, M["alu"], 0.004)
on_back("StkBarDiffuser", 1.58, 0.006, 0.046, SX, 2.18, 0.267, M["barLight"])
for k, dx in enumerate((-0.6, 0.6)):
    on_back(f"StkBarArm{k}", 0.014, 0.014, 0.26, SX + dx, 2.2, 0.0, M["alu"])
# tray below with a pocket calculator and a pocket radio
on_back("StkTray", 1.84, 0.02, 0.3, SX, 0.82, 0.0, M["alu"], 0.003)
on_back("Calculator", 0.08, 0.012, 0.14, SX - 0.3, 0.836, 0.08, M["anthracite"], 0.004)
for i in range(4):
    for j in range(4):
        cylinder(f"CalcKey{i}{j}", 0.006, 0.006, 0.004, SX - 0.327 + j * 0.018, 0.844, ZB - 0.12 - i * 0.022,
                 M["ramsOrange"] if (i, j) == (0, 3) else M["braunGrille"], 12)
on_back("PocketRadio", 0.16, 0.1, 0.045, SX + 0.35, 0.88, 0.1, M["ramsWhite"], 0.006)

# ---------------------------------------------------------------- back wall, right: steel sheets leant on the wall
# for the moodboard, in three sizes (the paper on them is drawn live by fashion/paper-board.js,
# on whichever sheet the project fits). Mirrored in scene/walls.js (SHEETS).
SHEETS = [dict(x=2.85, w=1.6, h=1.3), dict(x=4.4, w=1.0, h=1.9), dict(x=5.75, w=0.8, h=1.1)]
SHEET_T, SHEET_LEAN = 0.008, math.radians(8)
M["sheet"] = material("SteelSheet", "#86857f", 0.45)
for k, sh in enumerate(SHEETS):
    _sy = sh["h"] / 2 * math.cos(SHEET_LEAN)
    _sz = ZB - sh["h"] / 2 * math.sin(SHEET_LEAN) - SHEET_T / 2 / math.cos(SHEET_LEAN) - 0.004
    box(f"MoodSheet{k}", sh["w"], sh["h"], SHEET_T, sh["x"], _sy, _sz, M["sheet"], 0.002, rot=(SHEET_LEAN, 0, 0))

# ---------------------------------------------------------------- right wall: a closed door towards the back
DZ, DW, DH = 7.9, 1.0, 2.25
M["door"] = material("DoorPanel", "#e4e1da", 0.45)
on_wall("R", "DoorReveal", DW + 0.02, DH + 0.01, 0.004, DZ, (DH + 0.01) / 2, 0.0, M["black"])
on_wall("R", "DoorLeaf", DW - 0.01, DH - 0.005, 0.035, DZ, (DH - 0.005) / 2 + 0.004, 0.0, M["door"], 0.003)
for k, dz in enumerate((-(DW / 2 + 0.035), DW / 2 + 0.035)):
    on_wall("R", f"DoorJamb{k}", 0.05, DH + 0.06, 0.022, DZ + dz, (DH + 0.06) / 2, 0.0, M["alu"], 0.003)
on_wall("R", "DoorHead", DW + 0.12, 0.05, 0.022, DZ, DH + 0.035, 0.0, M["alu"], 0.003)
on_wall("R", "DoorKick", DW - 0.05, 0.16, 0.004, DZ, 0.1, 0.035, M["brushed"])
# long vertical bar handle on two stand-offs, on the side away from the hinges
HZ = DZ - DW / 2 + 0.11
on_wall("R", "DoorHandle", 0.022, 0.6, 0.022, HZ, 1.05, 0.085, M["alu"], 0.008)
for k, dy in enumerate((-0.22, 0.22)):
    on_wall("R", f"DoorStandoff{k}", 0.012, 0.012, 0.05, HZ, 1.05 + dy, 0.035, M["alu"])
# light switch beside the door, on the handle side: a square Braun style plate. The rocker
# is a live object in the web scene (scene/main.js) so it can be clicked and flip.
SWZ, SWY = DZ - DW / 2 - 0.2, 1.1
on_wall("R", "SwitchPlate", 0.086, 0.086, 0.008, SWZ, SWY, 0.0, M["ramsWhite"], 0.003)
on_wall("R", "SwitchRocker", 0.05, 0.05, 0.008, SWZ, SWY, 0.008, M["ramsWhite"], 0.003)  # preview only: removed below

# ---------------------------------------------------------------- ceiling light strips and downlights
box("StripWin", 12.0, 0.03, 0.14, 0, H - 0.015, Z0 + 0.55, M["strip"])
box("StripBack", 12.0, 0.03, 0.14, 0, H - 0.015, Z1 - 0.6, M["strip"])
for x in (-3.5, 0, 3.5):
    cylinder(f"Down{x}", 0.16, 0.16, 0.02, x, H - 0.01, 4.5, M["strip"], 32)

# ---------------------------------------------------------------- model previews (no bake)
# --models: render quick Cycles previews of the wall stations and stop, so the
# models can be reviewed before the slow bake.
if "--models" in args:
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = int(args[args.index("--samples") + 1]) if "--samples" in args else 48
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x, scene.render.resolution_y = 1440, 900
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 1.0
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (*lin("#eef2ff"), 1)
    NIGHT = "--night" in args
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.02 if NIGHT else 2.0
    fills = [(-3.5, 4.5), (0, 4.5), (3.5, 4.5)] if NIGHT else [(-3.5, 1.5), (0, 1.5), (3.5, 1.5), (-3.5, 5.0), (0, 5.0), (3.5, 5.0), (-5.5, 4.0), (5.5, 4.6)]
    for i, (x, z) in enumerate(fills):
        ld = bpy.data.lights.new(f"Fill{i}", "AREA")
        ld.energy = 220 if NIGHT else 260
        ld.size = 0.6 if NIGHT else 1.2
        ld.color = lin("#ffcf9a" if NIGHT else "#ffe2c0")
        lo = bpy.data.objects.new(f"Fill{i}", ld)
        lo.location = T(x, H - 0.05, z)
        coll.objects.link(lo)
    shots = {
        "trackers": ((-4.9, 1.6, 4.0), (-6.875, 1.6, 4.0), 52),
        "food": ((-4.9, 1.5, 7.07), (-6.875, 1.4, 7.07), 56),
        "food-wide": ((-2.6, 1.7, 4.2), (-7.0, 1.2, 7.6), 58),
        "mail": ((5.07, 1.65, 4.6), (6.875, 1.65, 4.6), 52),
        "hifi": ((5.75, 2.32, 4.6), (6.875, 2.32, 4.6), 50),
        "left-wide": ((-2.0, 1.7, 7.4), (-7.0, 1.3, 4.0), 58),
        "right-wide": ((2.0, 1.7, 7.4), (7.0, 1.4, 4.4), 58),
        "fashion": ((0.0, 1.65, 6.5), (0.0, 1.65, 9.2), 52),
        "stocks": ((-4.4, 1.6, 7.39), (-4.4, 1.6, 9.2), 52),
        "back-wide": ((1.5, 1.7, 3.2), (-1.8, 1.3, 9.2), 62),
        "home": ((0.0, 1.7, 3.9), (0.0, 1.75, -2.0), 70),
        "corner": ((-1.2, 1.7, 3.9), (-7.0, 1.6, -1.2), 70),
        "door": ((1.8, 1.65, 5.6), (6.875, 1.2, 8.0), 62),
        "sheet": ((4.3, 1.6, 5.6), (4.3, 0.8, 9.2), 62),
        "switch": ((5.9, 1.35, 6.6), (6.875, 1.05, 7.3), 50),
    }
    only = args[args.index("--shots") + 1].split(",") if "--shots" in args else list(shots)
    cd = bpy.data.cameras.new("Cam")
    cd.sensor_fit = "VERTICAL"
    cam = bpy.data.objects.new("Cam", cd)
    coll.objects.link(cam)
    scene.camera = cam
    for name in only:
        eye, at, fov = shots[name]
        cd.angle = math.radians(fov)
        cam.location = T(*eye)
        cam.rotation_euler = (T(*at) - T(*eye)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(OUT, f"model-{name}{'-night' if NIGHT else ''}.png")
        t = time.time()
        bpy.ops.render.render(write_still=True)
        print(f"rendered {name} in {time.time() - t:.0f}s")
    sys.exit(0)

# ---------------------------------------------------------------- finalize geometry
for ob in [o for o in OBJECTS if o.name == "SwitchRocker"]:
    OBJECTS.remove(ob)
    bpy.data.objects.remove(ob)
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
