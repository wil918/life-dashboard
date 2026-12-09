# Late-stage mech: the body is the weapon. A railspear spine at L is the torso; two flywheel hubs at XL on it
# carry four legs (thigh + calf + foot struts L, with their armour) splayed out like a spider's; a pair of arm
# chains (upper arm + forearm struts M) fold forward from the neck coil and end in cleaver heads, not hands.
# python3 strider.py <out.png> [scale] [yaw] [pitch]
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector as V
import fly, kit
from kit import T, R, S, frame
out = sys.argv[1]; scale = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
yaw = float(sys.argv[3]) if len(sys.argv) > 3 else -40; pitch = float(sys.argv[4]) if len(sys.argv) > 4 else 16
kit.load(cache=os.environ.get("KITCACHE", "/tmp/kit.blend"))
J = kit.J

H = 4.0                                    # spine height before grounding
FWD = V((0, -1, 0)); UP = V((0, 0, 1))
F = frame((0, 3.2 * 3.4, H), FWD, UP)       # the butt sits far back; +x of F runs forward
body = kit.spine(F, [
    ("mod", "ballast", 5, [("near", "magnet", 5, 0.5, 0.72), ("far", "magnet", 5, 0.5, 0.72), ("top", "lens", 5, 0.5, 0.62)]),
    ("mod", "flywheel", 5, [], "XL"),                                                # rear hip hub
    ("mod", "coil", 5, [("top", "lens", 5, 0.6, 0.66), ("bottom", "capacitor", 5, 0.45, 0.62)]),
    ("mod", "ratchet", 5, [("near", "capacitor", 5, 0.4, 0.75), ("far", "capacitor", 5, 0.4, 0.75), ("top", "prism", 5, 0.5, 0.72)]),
    ("mod", "flywheel", 5, [], "XL"),                                                # front hip hub
    ("mod", "coil", 5, [("top", "lens", 5, 0.6, 0.66)]),                             # neck: the arms hang off its sides
    ("head", "railspear", 5, 1.0),
], "L")
rear, front, neck = body["mods"][1], body["mods"][4], body["mods"][5]

# tail: a second weapon spine (M) bent up and back off the butt, a knee actuator as the bend, then forward over
# the back like a sting, ending in a barrel: the secondary gun
def bend(p, size="M", key="j:kneeL"):
    c0, _ = kit.centre(key)
    kit.inst(key, T(p) @ S(kit.scale_of(key, size)) @ T(-c0))
up_back = V((0, 0.42, 0.91)).normalized()
ta = kit.spine(frame(F.translation, up_back, V((0, -1, 0.3))), [
    ("mod", "coil", 5, [("far", "capacitor", 5, 0.4, 0.72), ("near", "capacitor", 5, 0.4, 0.72)]),
    ("mod", "ratchet", 5, []), ("gap", 0.25), ("hook", "end")], "M")
p = ta["hooks"]["end"].translation; bend(p)
fwd_up = V((0, -0.9, 0.42)).normalized()
kit.spine(frame(p + fwd_up * 0.25, fwd_up, UP), [
    ("mod", "flywheel", 5, []),
    ("head", "barrel", 5, 1.0)], "M")

def pos(Mx, x=0, y=0, z=0): return (Mx @ T((x, y, z))).translation

# legs: hip pivots on the hub's sides, thighs up and out, calves down and out, pointed feet as the ground spikes
def leg(hub, s, fore):
    t = "L" if s > 0 else "R"
    hip = pos(hub, 0, s * 1.15, 0)          # hub frame: x forward, y = -s*world x ... use world below
    hip = hub.translation + V((s * 1.15, 0, 0))
    out = V((s, 0, 0))
    thigh = (out * math.cos(math.radians(28)) + UP * math.sin(math.radians(28)) + FWD * fore).normalized()
    shin = (out * math.sin(math.radians(20)) - UP * math.cos(math.radians(20)) + FWD * fore * 0.4).normalized()
    foot = (out * 0.12 - UP + FWD * fore * 0.2).normalized()
    kit.limb(["thigh" + t, "shin" + t, "foot" + t], hip,
             [thigh, shin, foot], [FWD - UP * 0.3, FWD, out])
for s in (1, -1):
    leg(rear, s, -0.65)      # rear legs reach back
    leg(front, s, 0.7)       # front legs reach forward

# arms: shoulder on the neck coil's sides, upper arm up and forward, forearm folded down, a cleaver in place of a hand
for s in (1, -1):
    t = "L" if s > 0 else "R"
    sh = neck.translation + V((s * 0.95, 0, 0.15))
    u1 = (FWD * 0.35 + UP * 0.9 + V((s * 0.3, 0, 0))).normalized()
    u2 = (FWD * 0.7 - UP * 0.7 + V((s * 0.05, 0, 0))).normalized()
    f1 = (u2 - u1 * u2.dot(u1)).normalized(); f2 = (-u1 - u2 * (-u1).dot(u2)).normalized()
    W = kit.limb(["uarm" + t, "farm" + t], sh, [u1, u2], [f1, f2], k=1.0)
    wrist = W["farm" + t] @ J["wrist" + t]
    bd = (FWD * 0.88 - UP * 0.3 + V((s * 0.06, 0, 0))).normalized()     # blades point forward beside the lance
    kit.wmod("sabre", 5, frame(wrist, bd, V((s * 0.3, 0, 1))), 0.8)

# a flywheel floating over the middle on a field link, rings of light under it
kit.field(body["mods"][2], "flywheel", 5, 0.62, 2.6)

lo, hi = kit.ground(0.0)
c = (lo + hi) / 2; size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
print("bounds", lo, hi)
sc = bpy.context.scene
import mech11 as M
fly.studio(sc, target=c, dist=size * float(os.environ.get("DK", "2.3")), lens=70, yaw=yaw, pitch=pitch, floor_z=0.0)
M.dark_studio(sc, c)
sc.cycles.samples = int(96 * scale) or 8
sc.cycles.max_bounces = 12; sc.cycles.transmission_bounces = 12; sc.cycles.glossy_bounces = 6
fly.render(sc, out, int(1600 * scale), int(1000 * scale))
