"""Builds the Forge arena's studio in Blender: a light, Braun-style workshop. Bakes its light and exports it.

Run with Blender's Python module (pip install bpy numpy pillow):
    python build_forge_studio.py <output_dir> --preview [--samples 64]   renders previews only, no bake
    python build_forge_studio.py <output_dir> [--samples 512] [--size 2048]

Writes to <output_dir>:
    studio.glb   the room (one UV set = lightmap UVs)
    studio.png   its baked light (sun through the side window, the overhead light box, bounce),
                 stored as sqrt(value / RANGE) in 8-bit PNG like the homepage room
The weapon, foes and their shadows stay live in the game.

Coordinates are written in the game's axes (x right, y up, z towards the viewer) and
converted with T(). The fight camera sits near (0, 3.9, 21) looking at (0, 1.6, 0); the
weapon's butt is at x = -7.7 and foes walk in from the right along z = 0.
"""
import math
import os
import sys
import time

import bpy
import bmesh
from mathutils import Vector

args = sys.argv[1:]
OUT = os.path.abspath(args[0]) if args and not args[0].startswith("--") else os.path.abspath("studio_out")
SAMPLES = int(args[args.index("--samples") + 1]) if "--samples" in args else (64 if "--preview" in args else 512)
SIZE = int(args[args.index("--size") + 1]) if "--size" in args else 2048
PREVIEW = "--preview" in args
RANGE = 4.0
MODELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "forge", "models", "modules.glb")
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection


def T(x, y, z):
    return Vector((x, -z, y))


def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


MATS, EMISSIVE = {}, {}


def material(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, coat=0.0, trans=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*lin(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if coat:
        b.inputs["Coat Weight"].default_value = coat
    if trans:
        b.inputs["Transmission Weight"].default_value = trans
    if emit:
        b.inputs["Emission Color"].default_value = (*lin(emit), 1)
        b.inputs["Emission Strength"].default_value = strength
        EMISSIVE[name] = strength
    MATS[name] = m
    return m


# Warm white shell, a pale epoxy floor with a little gloss, aluminium and white for the fittings.
M = {
    "wall": material("Wall", "#ece8e1", 0.8),
    "ceiling": material("Ceiling", "#efece7", 0.9),
    "floor": material("Floor", "#d9d7d2", 0.3, coat=0.25),
    "seam": material("Seam", "#cdcac4", 0.6),
    "shadow": material("ShadowGap", "#5d5b58", 0.8),
    "alu": material("Aluminium", "#c6c8cb", 0.32, 0.8),
    "white": material("White", "#f3f2ee", 0.45),
    "grey": material("Grey", "#c9c7c1", 0.5),
    "dark": material("Dark", "#2b2c2e", 0.45),
    "steel": material("Steel", "#9a9da1", 0.45, 0.7),
    "card": material("Card", "#f6f4ef", 0.7),
    "glass": material("WindowGlass", "#e9eef2", 0.02, trans=1.0),
    "lightbox": material("LightBox", "#ffffff", 0.5, emit="#fff4e6", strength=6.0),
}
OBJECTS = []


def link(name, mesh, mat, bevel=0.0, segs=3):
    ob = bpy.data.objects.new(name, mesh)
    coll.objects.link(ob)
    if mat:
        ob.data.materials.append(mat)
    if bevel:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width, mod.segments, mod.limit_method = bevel, segs, "ANGLE"
    OBJECTS.append(ob)
    return ob


def box(name, w, h, d, x, y, z, mat, bevel=0.0, segs=3):
    """w along x, h along y (up), d along z, centred at (x, y, z) in game axes."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((w, d, h)), verts=bm.verts)
    bm.to_mesh(me)
    bm.free()
    ob = link(name, me, mat, bevel, segs)
    ob.location = T(x, y, z)
    return ob


def cyl(name, r, h, x, y, z, mat, axis="y", segs=32):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=h)
    bm.to_mesh(me)
    bm.free()
    ob = link(name, me, mat)
    ob.location = T(x, y, z)
    ob.rotation_euler = {"y": (0, 0, 0), "x": (0, math.pi / 2, 0), "z": (math.pi / 2, 0, 0)}[axis]
    return ob


# ---------------------------------------------------------------- shell
X0, X1, ZB, ZF, H = -22.0, 22.0, -9.0, 28.0, 9.0
box("Floor", X1 - X0, 0.2, ZF - ZB, 0, -0.1, (ZB + ZF) / 2, M["floor"])
for i, z in enumerate(range(-6, 27, 4)):          # panel seams in the epoxy, every 4 m
    box(f"SeamZ{i}", X1 - X0, 0.004, 0.025, 0, 0.002, z, M["seam"])
for i, x in enumerate(range(-20, 21, 4)):
    box(f"SeamX{i}", 0.025, 0.004, ZF - ZB, x, 0.002, (ZB + ZF) / 2, M["seam"])
box("BackWall", X1 - X0, H, 0.3, 0, H / 2, ZB - 0.15, M["wall"])
box("ShadowGapBack", X1 - X0, 0.06, 0.04, 0, 0.03, ZB + 0.02, M["shadow"])   # a recessed skirting line
box("RightWall", 0.3, H, ZF - ZB, X1 + 0.15, H / 2, (ZB + ZF) / 2, M["wall"])
box("Ceiling", X1 - X0, 0.3, ZF - ZB, 0, H + 0.15, (ZB + ZF) / 2, M["ceiling"])
box("FrontWall", X1 - X0, H, 0.3, 0, H / 2, ZF + 0.15, M["wall"])

# Left wall with a long low window: the sun comes in through it and lies across the floor and back wall.
WZ0, WZ1, WY0, WY1 = -7.0, 9.0, 0.9, 5.2
box("LeftWallLow", 0.3, WY0, ZF - ZB, X0 - 0.15, WY0 / 2, (ZB + ZF) / 2, M["wall"])
box("LeftWallHigh", 0.3, H - WY1, ZF - ZB, X0 - 0.15, (WY1 + H) / 2, (ZB + ZF) / 2, M["wall"])
box("LeftWallBack", 0.3, WY1 - WY0, WZ0 - ZB, X0 - 0.15, (WY0 + WY1) / 2, (ZB + WZ0) / 2, M["wall"])
box("LeftWallFront", 0.3, WY1 - WY0, ZF - WZ1, X0 - 0.15, (WY0 + WY1) / 2, (WZ1 + ZF) / 2, M["wall"])
for i, z in enumerate([WZ0 + k * (WZ1 - WZ0) / 4 for k in range(5)]):   # slim aluminium mullions
    box(f"Mullion{i}", 0.12, WY1 - WY0, 0.08, X0, (WY0 + WY1) / 2, z, M["alu"])
for i, y in enumerate((WY0, WY1)):
    box(f"Transom{i}", 0.14, 0.08, WZ1 - WZ0, X0, y, (WZ0 + WZ1) / 2, M["alu"])
box("Sill", 0.5, 0.05, WZ1 - WZ0 + 0.2, X0 + 0.2, WY0 - 0.02, (WZ0 + WZ1) / 2, M["white"])

# Overhead light box: a big soft diffuser set into the ceiling over the arena.
box("LightBoxFrame", 21.0, 0.12, 11.0, 0, H - 0.06, 1.0, M["alu"])
box("LightBox", 20.4, 0.05, 10.4, 0, H - 0.1, 1.0, M["lightbox"])

# ---------------------------------------------------------------- back wall: shelving on aluminium tracks (left)
SX, SY0, SY1 = (-15.0, -11.4, -7.8, -4.2), 1.2, 6.6
for i, x in enumerate(SX):
    box(f"Track{i}", 0.1, SY1 - SY0, 0.05, x, (SY0 + SY1) / 2, ZB + 0.03, M["alu"])
for j, y in enumerate((2.0, 3.6, 5.2)):
    for i in range(3):
        x0, x1 = SX[i], SX[i + 1]
        box(f"Shelf{i}{j}", x1 - x0 - 0.12, 0.05, 0.62, (x0 + x1) / 2, y, ZB + 0.34, M["white"], bevel=0.008)
        for k in (0, 1):   # pressed steel brackets
            box(f"Bracket{i}{j}{k}", 0.03, 0.22, 0.56, x0 + 0.1 if k == 0 else x1 - 0.1, y - 0.12, ZB + 0.32, M["alu"])
# what sits on the shelves: storage boxes, a row of tins, a few parts waiting to be fitted
for i, (x, w, h, mat) in enumerate([(-14.2, 0.9, 0.6, "white"), (-13.2, 0.9, 0.6, "white"), (-12.3, 0.6, 0.45, "grey")]):
    box(f"BoxA{i}", w, h, 0.5, x, 2.03 + h / 2, ZB + 0.36, M[mat], bevel=0.015)
for i in range(6):
    cyl(f"Tin{i}", 0.16, 0.34, -10.9 + i * 0.4, 2.2, ZB + 0.36, M["steel"])
box("Binder", 1.6, 0.8, 0.5, -6.0, 2.43, ZB + 0.36, M["grey"], bevel=0.015)
box("Case", 1.8, 0.5, 0.55, -13.4, 3.88, ZB + 0.36, M["dark"], bevel=0.03)
for i in range(3):
    cyl(f"Spool{i}", 0.28, 0.3, -10.4 + i * 0.75, 3.92, ZB + 0.36, M["alu"], axis="z")
box("BoxB", 1.1, 0.7, 0.5, -6.2, 3.98, ZB + 0.36, M["white"], bevel=0.015)
box("Lamp", 0.5, 0.5, 0.5, -14.0, 5.48, ZB + 0.36, M["white"], bevel=0.12, segs=4)
box("BoxC", 1.4, 0.4, 0.5, -9.0, 5.43, ZB + 0.36, M["grey"], bevel=0.015)

# ---------------------------------------------------------------- back wall: low cabinet and a steel pinboard (right)
box("Cabinet", 9.0, 0.78, 0.65, 8.0, 0.55, ZB + 0.33, M["white"], bevel=0.01)
for i in range(4):   # sliding doors with a grey finger pull each
    box(f"Door{i}", 2.2, 0.66, 0.02, 4.6 + i * 2.26, 0.55, ZB + 0.665, M["white"], bevel=0.004)
    box(f"Pull{i}", 0.5, 0.04, 0.02, 4.6 + i * 2.26, 0.8, ZB + 0.68, M["grey"])
for i, x in enumerate((3.8, 12.2)):
    box(f"Foot{i}", 0.08, 0.16, 0.5, x, 0.08, ZB + 0.33, M["alu"])
box("Pinboard", 7.0, 3.4, 0.03, 8.0, 3.6, ZB + 0.03, M["steel"])
for i, (x, y, w, h) in enumerate([(5.6, 4.6, 1.0, 1.3), (7.0, 4.3, 1.2, 0.8), (8.6, 4.8, 0.8, 0.9), (10.2, 4.2, 1.3, 1.0), (6.4, 2.8, 1.6, 0.7), (9.4, 2.9, 0.9, 1.2)]):
    box(f"Card{i}", w, h, 0.01, x, y, ZB + 0.055, M["card"])
box("Calipers", 1.4, 0.06, 0.03, 11.0, 2.4, ZB + 0.06, M["alu"])
box("Square", 0.06, 1.0, 0.03, 11.6, 2.6, ZB + 0.06, M["alu"])

# ---------------------------------------------------------------- preview: weapon stand-in and foes from the game's models
SUN_DIR = Vector((0.86, -0.21, -0.46))   # game axes: from the left window, low, towards the back right


def sun():
    ld = bpy.data.lights.new("Sun", "SUN")
    ld.energy, ld.angle, ld.color = 5.0, math.radians(1.2), lin("#fff1dc")
    lo = bpy.data.objects.new("Sun", ld)
    d = T(*SUN_DIR) - T(0, 0, 0)
    lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    coll.objects.link(lo)


def sky(world_strength):
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*lin("#dfe8f2"), 1)
    bg.inputs["Strength"].default_value = world_strength


if PREVIEW:
    if os.path.exists(MODELS):
        bpy.ops.import_scene.gltf(filepath=MODELS)
        imported = {o.name: o for o in bpy.context.selected_objects}
        x, K = -7.7, 1.2
        for nm in ("standard_5", "flywheel_5", "coil_5", "blade_5"):
            o = imported.get(nm)
            if not o:
                continue
            o.parent = None
            starts = [c for c in o.children if c.name.endswith("_s_start")]
            ends = [c for c in o.children if c.name.endswith("_s_end")]
            sx = starts[0].location.x if starts else 0
            ex = ends[0].location.x if ends else 1
            o.scale = (K, K, K)
            o.location = T(x - sx * K, 1.9, 0.6)
            x += (ex - sx) * K + 0.5
        for o in list(imported.values()):
            if o.name not in ("standard_5", "flywheel_5", "coil_5", "blade_5") and o.name in bpy.data.objects:
                if not (o.parent and o.parent.name in ("standard_5", "flywheel_5", "coil_5", "blade_5")):
                    bpy.data.objects.remove(o)
    for i, x in enumerate((4.0, 6.2, 8.4)):   # blockout foes, as in the game
        box(f"Foe{i}", 1.2, 1.4, 1.2, x, 0.72, 0.0, M["white"], bevel=0.22, segs=4)
    sun()
    sky(0.6)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = 1520, 1000
    cd = bpy.data.cameras.new("Cam")
    cam = bpy.data.objects.new("Cam", cd)
    coll.objects.link(cam)
    scene.camera = cam
    cd.sensor_fit = "VERTICAL"
    for name, eye, at, fov in [("fight", (0, 3.9, 21.1), (0, 1.6, 0), 30), ("overview", (-15, 8.5, 25), (-1, 2.4, -4), 44),
                               ("bench", (6, 4.4, 13), (-3, 2.0, 0), 34)]:
        cd.angle = math.radians(fov)
        cam.location = T(*eye)
        cam.rotation_euler = (T(*at) - T(*eye)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(OUT, f"studio-{name}.png")
        t = time.time()
        bpy.ops.render.render(write_still=True)
        print(f"rendered {name} in {time.time() - t:.0f}s")
    sys.exit(0)

# ---------------------------------------------------------------- bake (only after the room is approved)
import numpy as np
from PIL import Image

bpy.ops.object.select_all(action="DESELECT")
for ob in OBJECTS:
    ob.select_set(True)
bpy.context.view_layer.objects.active = OBJECTS[0]
bpy.ops.object.convert(target="MESH")
bpy.ops.object.join()
room = bpy.context.view_layer.objects.active
room.name = "Studio"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=0.0005)
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
bpy.ops.object.mode_set(mode="OBJECT")
sun()
sky(0.6)
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.max_bounces, scene.cycles.diffuse_bounces, scene.cycles.glossy_bounces = 6, 4, 2
img = bpy.data.images.new("bake", SIZE, SIZE, float_buffer=True)
for m in MATS.values():
    n = m.node_tree.nodes.new("ShaderNodeTexImage")
    n.image = img
    m.node_tree.nodes.active = n
t = time.time()
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=12, use_clear=True)
px = np.ascontiguousarray(np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)[::-1, :, :3])
try:
    import pyoidn
    px = pyoidn.denoise(px, filter_type="RTLightmap", quality="high")
except ImportError:
    pass
Image.fromarray((np.sqrt(np.clip(px / RANGE, 0, 1)) * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, "studio.png"), optimize=True)
print(f"baked in {time.time() - t:.0f}s")
for m in MATS.values():
    for n in [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]:
        m.node_tree.nodes.remove(n)
for o in [o for o in scene.objects if o.type == "LIGHT"]:
    bpy.data.objects.remove(o)
room.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "studio.glb"), export_format="GLB", use_selection=True,
                          export_apply=True, export_texcoords=True, export_normals=True, export_yup=True)
print("done", OUT)
