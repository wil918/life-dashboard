# The figure rebuilt from the kit (every part in its home socket), for side-by-side sheets with the free builds.
# python3 mech_figure_kit.py <out.png> [scale] [yaw] [pitch] [pose]
import sys, os; sys.path.insert(0, "/home/user/fly")
import kit
from mathutils import Matrix
out = sys.argv[1]; scale = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
yaw = float(sys.argv[3]) if len(sys.argv) > 3 else -35; pitch = float(sys.argv[4]) if len(sys.argv) > 4 else 12
pose = sys.argv[5] if len(sys.argv) > 5 else "stand"
kit.load(cache=os.environ.get("KITCACHE", "/tmp/kit.blend"))
kit.chain(list(kit.SEGS), Matrix.Identity(4), kit.M.POSES.get(pose, {}))
kit.shoot(out, scale, yaw, pitch)
