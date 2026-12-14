import sys, math
sys.path.insert(0, "/home/user/fly")
import fly
from fly import *
import frames as FR
from mathutils import Vector
shot, out = sys.argv[1], sys.argv[2]
sc = fly.reset(); fly.materials(); fly.COL = sc.collection
R = math.radians
if shot in ("ring", "deck", "joint"):   # Mk I..V lineup
    fn = {"ring": FR.ring, "deck": FR.deck, "joint": FR.joint}[shot]
    gap, scl, dist, rot, pitch = {"ring": (3.4, 1.0, 46, (0, R(-90), 0), 24), "deck": (4.6, 0.5, 56, (0, 0, R(-24)), 26), "joint": (2.3, 1.5, 30, (0, 0, 0), 20)}[shot]
    for i in range(5):
        fn(i + 1, at=Vector(((i - 2) * gap, 0, 0.2 if shot == "ring" else 0)), scale=scl, rot=rot)
    cam = studio(sc, target=Vector((0, 0, 0)), dist=dist, lens=85, yaw=-42 if shot == "joint" else -6, pitch=pitch, floor_z=-1.6 if shot != "joint" else -1.0)
elif shot == "plain":   # strut and foot at S, M, L, XL
    for i, (z, k) in enumerate((("S", 0.7), ("M", 1.0), ("L", 1.6), ("XL", 2.5))):
        x = [-9.5, -5.0, 0.0, 6.5][i]
        FR.strut(at=Vector((x - 1.4 * k, -4.0, 0.3 * k + 0.1)), scale=k * 0.5, rot=(0, 0, 0))
        FR.foot(at=Vector((x, 0.4, 0.45 * k)), scale=k * 0.5)
    cam = studio(sc, target=Vector((-2.5, -1.5, 0.9)), dist=38, lens=85, yaw=-8, pitch=22, floor_z=-0.1)
elif shot in ("stand", "ringstand"):
    L = 0.8
    def leg(hip, d, k=L, mk=3):
        d = Vector(d).normalized(); q = lambda: d.to_track_quat('X', 'Z').to_euler()
        p = Vector(hip)
        FR.strut(at=p, rot=q(), scale=k); p = p + d * FR.STRUT_L * k
        FR.joint(mk, at=p, rot=q(), scale=k); p = p + d * FR.JOINT_L * k
        FR.strut(at=p, rot=q(), scale=k); p = p + d * FR.STRUT_L * k
        FR.foot(at=p + Vector((0, 0, 0.88 * k)), scale=k)
        return p
    def clay_gun(at, yaw, k=1.0):
        fly.flywheel(3, at=at, scale=0.9 * k, yaw=yaw)
        import math as m
        box(0.5 * k, 0.5 * k, 0.5 * k, at - Vector((m.cos(yaw), m.sin(yaw), 0)) * 1.5 * k, "clayd", bevel=0.05)
        box(5.5 * k, 0.5 * k, 0.5 * k, at + Vector((m.cos(yaw), m.sin(yaw), 0)) * 3.4 * k, "clay", rot=(0, 0, yaw), bevel=0.05)
    if shot == "stand":
        top = 7.6
        FR.deck(3, at=Vector((0, 0, top)))
        for (x, y) in FR.HIPS:
            ang = math.atan2(y, x); d = Vector((math.cos(ang) * math.sin(R(24)), math.sin(ang) * math.sin(R(24)), -math.cos(R(24))))
            leg(Vector((x, y, top - 0.76)), d)
        for (x, y) in FR.MOUNTS[:2]:
            clay_gun(Vector((x, y, top + 0.95)), 0.0, 0.8)
        cam = studio(sc, target=Vector((0, 0, 4.2)), dist=44, lens=70, yaw=-34, pitch=14, floor_z=-0.25)
    else:
        top = 7.0
        FR.ring(3, at=Vector((0, 0, top)), rot=(0, R(-90), 0), scale=1.0)
        for i in range(3):
            ang = R(90 + 120 * i); r = FR.RING_R * 0.95
            d = Vector((math.cos(ang) * math.sin(R(24)), math.sin(ang) * math.sin(R(24)), -math.cos(R(24))))
            leg(Vector((math.cos(ang) * r, math.sin(ang) * r, top - 0.4)), d, 0.95)
        clay_gun(Vector((0.55, 0, top + 0.95)), 0.0, 0.85)
        cam = studio(sc, target=Vector((0, 0, 4.0)), dist=40, lens=70, yaw=-34, pitch=14, floor_z=-0.25)
if shot in ("plain", "deck"):   # a straight comparison: no perspective
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 27 if shot == "plain" else 25
fly.render(sc, out)
