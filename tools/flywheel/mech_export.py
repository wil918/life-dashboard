# Export the mech figure (stand pose by default) as .glb, .usdz and .blend for review in a viewer.
import sys, os; sys.path.insert(0, "/home/user/fly")
import bpy
import fly, importlib
mech10 = importlib.import_module(os.environ.get("MECH", "mech10"))
out = sys.argv[1]   # path without extension
sc = fly.reset(); fly.materials(); fly.COL = sc.collection
mech10.build()
mech10.pose(mech10.POSES[os.environ["POSE"]] if os.environ.get("POSE") else {})
dg = bpy.context.evaluated_depsgraph_get()
# curves (cables) -> meshes so every viewer shows them
for ob in list(bpy.data.objects):
    if ob.type == 'CURVE' and ob.visible_get():
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); mo = bpy.data.objects.new(ob.name, me)
        mo.matrix_world = ob.matrix_world.copy(); fly.COL.objects.link(mo); bpy.data.objects.remove(ob)
# drop hidden helpers (boolean cutters) from the export; their modifiers get applied by the exporter
bpy.ops.object.select_all(action='DESELECT')
for ob in bpy.data.objects:
    if ob.type == 'MESH' and ob.visible_get(): ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=out + ".glb", use_selection=True, export_apply=True)
try:
    bpy.ops.wm.usd_export(filepath=out + ".usdz", selected_objects_only=True, export_materials=True)
except Exception as e: print("usdz failed", e)
bpy.ops.wm.save_as_mainfile(filepath=out + ".blend")
