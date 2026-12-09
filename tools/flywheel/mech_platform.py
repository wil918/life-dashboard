# Stage 2 example: a platform. The hip deck (XL) lies flat on a base of four calf struts (L) with feet,
# on a radial x4 socket. Twin turrets sit on mirror sockets: a flywheel (M) laid flat as each ring, a gun
# spine (M) on top. A capacitor stack feeds them from the deck's core; a prism floats over it as the sight.
# python3 mech_platform.py <out.png> [scale] [yaw] [pitch]
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector as V
import kit
from kit import T, R, S, frame
out = sys.argv[1]; scale = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
yaw = float(sys.argv[3]) if len(sys.argv) > 3 else -38; pitch = float(sys.argv[4]) if len(sys.argv) > 4 else 14
kit.load(cache=os.environ.get("KITCACHE", "/tmp/kit.blend"))
J = kit.J
FWD, UP = V((0, -1, 0)), V((0, 0, 1))
ZD = 4.6
Mp = kit.place_rest("pelvis", frame((0, -1.4, ZD), FWD, UP), J["waist"])

# base: four calf struts on a radial x4 socket under the deck, splayed, feet levelled
for i in range(4):
    phi = math.radians(45 + 90 * i)
    p = V((1.0 * math.cos(phi), 1.0 * math.sin(phi) + 0.1, ZD - 0.75))
    base = T(p) @ R(0, 0, math.degrees(phi) + 90) @ T(-J["kneeL"])
    kit.chain(["shinL", "footL"], base, {"shinL": (-28, 0, 0), "footL": (22, 0, 0)})

# twin turrets on mirror sockets
for s in (1, -1):
    c = V((s * 1.25, 0.35, ZD + 0.75))
    kit.rod(c - UP * 0.7, c - UP * 0.25, 0.09, "metal")
    kit.wmod("flywheel", 5, frame(c, UP, FWD), 0.62 * 0.7)
    e = math.radians(6); d = V((0, -math.cos(e), math.sin(e)))
    g0 = c + UP * 0.75 - d * 2.2
    kit.rod(c + UP * 0.25, c + UP * 0.62, 0.08, "metal")
    kit.spine(frame(g0, d, UP), [("grip", "grip_servo", 5),
                                 ("mod", "ratchet", 5, [("top", "lens", 5, 0.5, 0.66)]),
                                 ("mod", "coil", 5, [("near" if s > 0 else "far", "capacitor", 5, 0.45, 0.78)]),
                                 ("head", "rifle", 5, 1.0)], "M")

# feed: a capacitor stack over the deck's core, a prism floating above as the sight
core = Mp @ V((0, -0.35, 8.7))
for j in range(2):
    kit.wmod("capacitor", 5, frame(core + UP * (0.55 + 0.42 * j) + FWD * 0.2, V((1, 0, 0)), UP), 0.55)
kit.field(frame(core + UP * 1.0, FWD, UP), "prism", 5, 0.45, 1.6)

kit.shoot(out, scale, yaw, pitch)
