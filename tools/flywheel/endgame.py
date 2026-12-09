# Endgame mech: every part of the figure, rebuilt as a different animal, with weapon modules between and on it.
#   hips    the hip deck (XL) lies flat, its glass core on top; the legs (L) stand bird-like: knee forward, ankle back
#   body    a flywheel (L) joins the waist actuator to the torso shell (XL), which lies flat, bust down
#   neck    the main gun: a laser spine (M) out of the torso's neck; the head (sensor cluster at M) rides on top as its sight
#   arms    two pairs (repeated): upper arms rise from the shoulders and carry rifle spines over the hull,
#           lower arms fold forward from the flanks with sabres
#   tail    ballast + flywheel (L) ending in a weight head: a tail club; a flywheel floats over the hip core
# python3 endgame.py <out.png> [scale] [yaw] [pitch]
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector as V
import fly, kit
from kit import T, R, S, frame
out = sys.argv[1]; scale = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
yaw = float(sys.argv[3]) if len(sys.argv) > 3 else -40; pitch = float(sys.argv[4]) if len(sys.argv) > 4 else 14
kit.load(cache=os.environ.get("KITCACHE", "/tmp/kit.blend"))
J, SEGS = kit.J, kit.SEGS
FWD, UP, DOWN, BACK = V((0, -1, 0)), V((0, 0, 1)), V((0, 0, -1)), V((0, 1, 0))
def nz(v): return V(v).normalized()

def place(seg, Ft, origin):
    """Put a figure part so its rest frame (origin, x = its 'up', z = its front) lands on Ft."""
    Fr = frame(origin, V((0, 0, 1)), V((0, -1, 0)))
    Mx = Ft @ Fr.inverted()
    for g, o in kit.OWNER.items():
        if o == seg: kit.inst(g, Mx)
    return Mx

HB = 7.6
# hips: waist end forward, glass core up
Pw = V((0, 0, HB))
Mp = place("pelvis", frame(Pw, FWD, UP), J["waist"])
rear = Mp @ V((0, 0.02, 7.3))                     # the deck's bottom end, now pointing back

# legs, bird-like
for s in (1, -1):
    t = "L" if s > 0 else "R"
    hip = Mp @ J["hip" + ("R" if s > 0 else "L")]  # the deck lies flipped: its right socket is on our left
    hip = V((s * abs(hip.x), hip.y, hip.z))
    kit.limb(["thigh" + t, "shin" + t, "foot" + t], hip,
             [nz((s * 0.14, -0.72, -0.68)), nz((s * 0.04, 0.5, -0.87)), nz((s * 0.05, -0.35, -0.94))],
             [FWD, FWD, FWD])

# body: one flywheel (L) between the waist actuator and the torso shell (XL), which lies flat, bust down
mid = kit.spine(frame(Pw + FWD * 0.15, FWD, UP), [
    ("mod", "flywheel", 5, [("near", "capacitor", 5, 0.45, 0.8), ("far", "capacitor", 5, 0.45, 0.8), ("top", "prism", 5, 0.5, 0.8)]),
    ("hook", "chest")], "L")
Pc = mid["hooks"]["chest"].translation
Mc = place("chest", frame(Pc, FWD, DOWN), V((0, 0, 10.35)))
neck0 = Mc @ kit.M.NECK

# neck = main gun: a laser spine (M) out of the torso's neck; the head (sensor cluster, at M) rides on its ratchet
dn = nz((0, -1, 0.06))
gun = kit.spine(frame(neck0 + dn * 0.1, dn, UP), [
    ("mod", "coil", 5, [("near", "magnet", 5, 0.5, 0.72), ("far", "magnet", 5, 0.5, 0.72), ("bottom", "capacitor", 5, 0.45, 0.62)]),
    ("mod", "ratchet", 5, []),
    ("mod", "coil", 5, [("near", "lens", 5, 0.45, 0.66), ("far", "lens", 5, 0.45, 0.66)]),
    ("head", "laser", 5, 1.0)], "M")
Fr = gun["mods"][1]
kit.rod(Fr.translation + UP * 0.3, Fr.translation + UP * 0.75, 0.07, "metal")
kh = kit.scale_of("head", "M")
Fh = frame(Fr.translation + UP * 0.62, UP, dn)
Mh = Fh @ S(kh) @ frame(kit.M.NECK, V((0, 0, 1)), V((0, -1, 0))).inverted()
for g, o in kit.OWNER.items():
    if o == "head": kit.inst(g, Mh)
print("HEAD at", Mh @ kit.M.HEAD, "ratchet", Fr.translation)

# upper arms: up from the shoulders, forearms forward over the hull, guns from the wrists
def arm(t, s, sh, u1, u2, weapon):
    f1 = (u2 - u1 * u2.dot(u1)).normalized(); f2 = (-u1 - u2 * (-u1).dot(u2)).normalized()
    W = kit.limb(["uarm" + t, "farm" + t], sh, [u1, u2], [f1, f2])
    wr = W["farm" + t] @ J["wrist" + t]
    kit.spine(frame(wr + u2 * 0.15, u2, UP), weapon, "M")
for s in (1, -1):
    t = "L" if s > 0 else "R"
    arm(t, s, Mc @ J["shoulder" + t], nz((s * 0.55, 0.3, 0.78)), nz((s * 0.08, -0.98, 0.1)),
        [("mod", "coil", 5, [("top", "lens", 5, 0.5, 0.66)]), ("head", "rifle", 5, 1.0)])
# lower arms (the same modules again): from the hull's flanks, folded like a mantis, sabres forward
for s in (1, -1):
    t = "L" if s > 0 else "R"
    fl = Mc @ V((s * 0.95, 0.1, 10.9))
    arm(t, s, fl, nz((s * 0.3, -0.35, -0.89)), nz((s * 0.06, -0.9, 0.42)), [("head", "sabre", 5, 0.85)])

# tail club
kit.spine(frame(rear, nz((0, 1, 0.1)), UP), [
    ("mod", "ballast", 5, [("near", "magnet", 5, 0.5, 0.72), ("far", "magnet", 5, 0.5, 0.72)]),
    ("mod", "flywheel", 5, []),
    ("head", "weight", 5, 1.0)], "L")

# a flywheel floating over the hip deck's glass core on a field link
kit.field(frame(Mp @ V((0, -0.3, 8.7)), FWD, UP), "flywheel", 5, 0.62, 2.3)

lo, hi = kit.ground(0.0)
c = (lo + hi) / 2; size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
print("bounds", lo, hi)
sc = bpy.context.scene
import mech11 as M
fly.studio(sc, target=c, dist=size * float(os.environ.get("DK", "1.7")), lens=70, yaw=yaw, pitch=pitch, floor_z=0.0)
M.dark_studio(sc, c)
sc.cycles.samples = int(96 * scale) or 8
sc.cycles.max_bounces = 12; sc.cycles.transmission_bounces = 12; sc.cycles.glossy_bounces = 6
fly.render(sc, out, int(1600 * scale), int(1000 * scale))
