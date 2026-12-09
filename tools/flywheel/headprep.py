# Prepare the user's head sculpt as a base: join the split chunks, weld, decimate, face -Y, save as headbase.glb
import bpy, sys
from mathutils import Vector, Matrix
import math
src, out, ratio = sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 0.05
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
bpy.context.view_layer.update()
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.data.materials and o.data.materials[0].name == 'Material']
for o in bpy.data.objects:
    if o.type == 'MESH' and o not in meshes: print("drop", o.name, [m.name for m in o.data.materials])
for o in meshes:
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.join()
ob = bpy.context.object
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.0005); bpy.ops.object.mode_set(mode='OBJECT')
print("joined", len(ob.data.vertices), len(ob.data.polygons))
d = ob.modifiers.new("d", 'DECIMATE'); d.ratio = ratio
bpy.ops.object.modifier_apply(modifier="d")
print("decimated", len(ob.data.polygons))
for o in list(bpy.data.objects):
    if o != ob: bpy.data.objects.remove(o)
ws = [v.co for v in ob.data.vertices]
mn = Vector([min(v[i] for v in ws) for i in range(3)]); mx = Vector([max(v[i] for v in ws) for i in range(3)])
print("bbox", tuple(round(x, 3) for x in mn), tuple(round(x, 3) for x in mx))
ob.name = "headbase"
bpy.ops.export_scene.gltf(filepath=out, use_selection=False, export_materials='NONE')
