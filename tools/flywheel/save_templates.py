# Save the limb shells (thigh, calf, foot, upper arm, forearm; both sides) as template meshes, posed standing.
import sys, os; sys.path.insert(0, "/home/user/fly")
import bpy
import fly, mech10
out = sys.argv[1]
sc = fly.reset(); fly.materials(); fly.COL = sc.collection
mech10.build(); mech10.pose({})
dg = bpy.context.evaluated_depsgraph_get()
keep = []
for (part, s), ob in mech10.SHELLS.items():
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    mo = bpy.data.objects.new(f"{part}_{'L' if s > 0 else 'R'}", me); mo.matrix_world = ob.matrix_world.copy()
    keep.append(mo)
for ob in [o for o in bpy.data.objects if o not in keep]: bpy.data.objects.remove(ob)
for mo in keep: sc.collection.objects.link(mo); mo.select_set(True)
bpy.ops.export_scene.gltf(filepath=out + ".glb", use_selection=True)
bpy.ops.wm.save_as_mainfile(filepath=out + ".blend")
print("saved", [m.name for m in keep], [len(m.data.polygons) for m in keep])
