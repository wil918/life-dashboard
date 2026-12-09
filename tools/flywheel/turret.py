# A turret built from the same kit as the figure and the weapons.
#   base   3 x (knee actuator L + calf strut L + ankle actuator M + foot L + greave plate), on a radial x3 socket
#   ring   flywheel L laid flat: the gyro the turret slews on; 3 capacitor pods between the legs
#   cradle 2 x (forearm strut M + bracer), hung from their elbow actuators M = the trunnions
#   gun    spine M: servo grip, ratchet (between the cheeks), coil + lens + capacitors, flywheel, coil + magnets, rifle head
#          a prism floats over the breech on a field link as the sight
# python3 turret.py <out.png> [scale] [yaw] [elevation]
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector as V, Matrix
import fly, kit
from kit import T, R, S, frame
out = sys.argv[1]; scale = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
yaw = float(sys.argv[3]) if len(sys.argv) > 3 else -38; elev = float(sys.argv[4]) if len(sys.argv) > 4 else 9
kit.load(cache=os.environ.get("KITCACHE", "/tmp/kit.blend"))
J = kit.J; L = "L"

ZR = 6.0                        # ring centre
FW = 0.62 * kit.SIZE["XL"]      # flywheel XL
ring = kit.wmod("flywheel", 5, frame((0, 0, ZR), (0, 0, 1), (0, -1, 0)), FW)
kit.lightring(T((0, 0, ZR + 1.17)), 1.18, 0.014)

# legs: knee pivots under the ring, splayed out, feet levelled
SPLAY = 34
for i in range(3):
    phi = math.radians(90 + 120 * i)                       # one leg straight back, two forward
    p = V((0.95 * math.cos(phi), 0.95 * math.sin(phi), ZR - 1.35))
    base = T(p) @ R(0, 0, math.degrees(phi) + 90) @ T(-J["kneeL"])
    kit.chain(["shinL", "footL"], base, {"shinL": (-SPLAY, 0, 0), "footL": (SPLAY - 6, 0, 0)})
    # capacitor pod between this leg and the next, on the ring's rim
    a = phi + math.radians(60)
    c = V((1.95 * math.cos(a), 1.95 * math.sin(a), ZR - 0.2))
    kit.wmod("capacitor", 5, frame(c, V((-math.sin(a), math.cos(a), 0)), V((math.cos(a), math.sin(a), 0.4))), 0.5)
    kit.rod(c * V((0.72, 0.72, 1)), c * V((0.9, 0.9, 1)), 0.06, "metal")

# cradle: forearms hang from their elbows, the elbow hinge is the gun's elevation axis
ZE = ZR + 1.16 + 1.4
CX = 0.98
for t, sx in (("L", 1), ("R", -1)):
    el = J["elbow" + t]
    kit.chain(["farm" + t], T(V((sx * CX, 0.15, ZE)) - el))
    kit.rod(V((sx * CX, 0.15, ZE)), V((sx * 0.45, 0.15, ZE)), 0.11, "metal")    # trunnion pin into the ratchet

# mantlet: the thigh armour (tasset + side plate) at size M, one each side in front of the cheeks
for t, sx in (("L", 1), ("R", -1)):
    c0, sz = kit.centre("A:thigh" + t)
    kit.inst("A:thigh" + t, T(V((sx * 1.05, -0.75, ZE - 0.55))) @ R(0, 0, -sx * 18) @ S(0.625) @ T(-c0))

# gun: spine M, ratchet centred on the trunnion line
u = kit.SIZE["M"]
e = math.radians(elev); d = V((0, -math.cos(e), math.sin(e))); up = V((0, math.sin(e), math.cos(e)))
xr = (1.8 + 0.4 + 0.85 / 2) * u
pivot = V((0, 0.15, ZE))
F = frame(pivot - d * xr, d, up)
gun = kit.spine(F, [("grip", "grip_servo", 5),
                    ("mod", "ratchet", 5, []),
                    ("mod", "coil", 5, [("top", "lens", 5, 0.6, 0.66), ("near", "capacitor", 5, 0.5, 0.78), ("far", "capacitor", 5, 0.5, 0.78)]),
                    ("mod", "flywheel", 5, [("bottom", "capacitor", 5, 0.45, 0.95)]),
                    ("mod", "coil", 5, [("top", "prism", 5, 0.5, 0.66), ("near", "magnet", 5, 0.5, 0.72), ("far", "magnet", 5, 0.5, 0.72)]),
                    ("head", "rifle", 5, 1.0)], "M")
kit.field(gun["mods"][0], "prism", 5, 0.42 * u, 1.55)

lo, hi = kit.ground(0.0)
c = (lo + hi) / 2; size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
print("bounds", lo, hi)
sc = bpy.context.scene
import mech11 as M
cam = fly.studio(sc, target=c, dist=size * 2.5, lens=70, yaw=yaw, pitch=10, floor_z=0.0)
M.dark_studio(sc, c)
sc.cycles.samples = int(96 * scale) or 8
sc.cycles.max_bounces = 12; sc.cycles.transmission_bounces = 12; sc.cycles.glossy_bounces = 6
fly.render(sc, out, int(1500 * scale), int(1100 * scale))
