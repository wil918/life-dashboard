# Stage 3 example: stationary legs. The same deck and twin turrets as the stage 2 platform, now standing on four
# full leg chains (hip actuator, thigh strut L, knee actuator, calf strut L, ankle actuator, foot, with their armour),
# repeated on a radial x4 socket and braced wide like a crab, knees out.
# python3 mech_legs.py <out.png> [scale] [yaw] [pitch]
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
def nz(v): return V(v).normalized()
ZD = 7.0
Mp = kit.place_rest("pelvis", frame((0, -1.4, ZD), FWD, UP), J["waist"])

# four legs from the deck's corners, aimed out along the diagonals
for cx, cy in ((1, -1), (-1, -1), (1, 1), (-1, 1)):
    t = "L" if cx > 0 else "R"
    hip = V((cx * 1.0, 0.15 + cy * 1.0, ZD - 0.35))
    o = nz((cx * 1.0, cy * 0.8, 0))
    d1 = nz(o * 0.72 - UP * 0.69); d2 = nz(o * 0.1 - UP * 0.99); d3 = nz(o * 0.12 - UP)
    kit.limb(["thigh" + t, "shin" + t, "foot" + t], hip, [d1, d2, d3], [o + UP, o, o])

# twin turrets on mirror sockets, as on the platform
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
                                 ("mod", "flywheel", 5, []),
                                 ("head", "rifle", 5, 1.0)], "M")

core = Mp @ V((0, -0.35, 8.7))
for j in range(2):
    kit.wmod("capacitor", 5, frame(core + UP * (0.55 + 0.42 * j) + FWD * 0.2, V((1, 0, 0)), UP), 0.55)
kit.field(frame(core + UP * 1.0, FWD, UP), "prism", 5, 0.45, 1.6)

kit.shoot(out, scale, yaw, pitch)
