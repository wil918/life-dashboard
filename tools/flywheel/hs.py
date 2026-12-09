# Hard-surface kit for the organic limb shells (2026-12-09, refs: mecha figure kit, side view,
# illustration, white bust with chrome pipes). Everything is laid out in the shell's own (angle, z)
# coordinates, so cuts and plates follow the sculpted form:
#   gap      - a panel split: a narrow cut with dark walls (boolean, materials transferred)
#   pocket   - a recessed area with a dark floor
#   panel    - a plate set into its own pocket, with a gap round it
#   plate    - a crisp raised plate standing on the surface
#   flutes   - a row of rounded grooves (the bust's ribbed waist)
#   port     - a round socket: chrome bezel, dark well, light ring (also the module socket points)
#   bolt     - a square boss with a chrome diamond
#   slot     - a small cut with a light bar sunk in it
#   pipe     - a chrome tube on clamps
import math, bmesh, bpy
from mathutils import Vector, Matrix
import fly
from fly import link, smooth
from mech7 import surf

SOLVER = 'MANIFOLD'

def mats():
    if "hsDark" in fly.M: return
    fly.mat("armW", (0.8, 0.81, 0.82), 0.22, coat=0.85)
    fly.mat("hsDark", (0.02, 0.022, 0.026), 0.42, metal=0.35)
    fly.mat("hsGraph", (0.12, 0.125, 0.135), 0.34, coat=0.4)
    fly.mat("hsLight", (0.7, 0.85, 1.0), 0.3, emit=(0.55, 0.78, 1.0), estr=10)
    fly.mat("hsBrush", (0.75, 0.76, 0.78), 0.22, metal=1.0)
    for n in ("shellL", "whiteS", "hsGraph", "hsDark", "hsBrush", "armW"):
        if n in fly.M: soften(fly.M[n], 0.005)

def soften(m, r):
    """Rounded-looking edges at render time: a bevel shader node on the normal."""
    nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    if any(n.type == 'BEVEL' for n in nt.nodes): return
    b = nt.nodes.new("ShaderNodeBevel"); b.inputs["Radius"].default_value = r; b.samples = 8
    nt.links.new(b.outputs["Normal"], p.inputs["Normal"])

def _obj(name, verts, faces, m, flat=False):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); fly.COL.objects.link(ob); link(ob, m)
    for q in me.polygons: q.use_smooth = not flat
    return ob

def _box(c, x, y, z, sx, sy, sz, m, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=c); o = bpy.context.object
    o.matrix_world = Matrix((
        (x.x * sx, y.x * sy, z.x * sz, c.x), (x.y * sx, y.y * sy, z.y * sz, c.y),
        (x.z * sx, y.z * sy, z.z * sz, c.z), (0, 0, 0, 1)))
    link(o, m)
    if bevel: smooth(o, bevel, seg=2, angle=30)
    return o

class Shell:
    """A rows/bumps sculpt shell. Angles in degrees (0 = front, + toward +x); z in the shell's own frame."""
    def __init__(self, ob, rows, bumps, m="shellL"):
        self.ob, self.rows, self.bumps, self.m = ob, rows, bumps, m
        self.cuts = []      # (target object, cutter)

    def p(self, a, z, off=0.0): return surf(self.rows, self.bumps, z, a, off)

    def n(self, a, z):
        da = self.p(a + 0.4, z) - self.p(a - 0.4, z); dz = self.p(a, z + 0.01) - self.p(a, z - 0.01)
        n = da.cross(dz).normalized()
        if n.dot(self.p(a, z, 0.05) - self.p(a, z)) < 0: n = -n
        return n

    def frame(self, a, z):
        n = self.n(a, z); up = self.p(a, z + 0.01) - self.p(a, z - 0.01); up = (up - n * up.dot(n)).normalized()
        return n, up, up.cross(n).normalized()

    def deg(self, length, z, a=0.0):
        """An arc length on the surface at height z, as degrees."""
        r = (self.p(a + 5, z) - self.p(a - 5, z)).length / math.radians(10)
        return math.degrees(length / max(r, 1e-3))

    # ---------- solids ----------
    def _patch(self, lo, hi, z0, z1, off_in, off_out, step=0.02, dstep=1.5):
        nz = max(2, int(abs(z1 - z0) / step))
        zs = [z0 + (z1 - z0) * i / nz for i in range(nz + 1)]
        wmax = max(abs(hi(z) - lo(z)) for z in zs)
        na = max(2, int(wmax / dstep))
        V_, F = [], []
        def idx(l, i, j): return l * (nz + 1) * (na + 1) + i * (na + 1) + j
        for l, off in enumerate((off_in, off_out)):
            for z in zs:
                a0, a1 = lo(z), hi(z)
                if a1 - a0 < 0.6: m_ = (a0 + a1) / 2; a0, a1 = m_ - 0.3, m_ + 0.3
                o = off(z) if callable(off) else off
                for j in range(na + 1): V_.append(self.p(a0 + (a1 - a0) * j / na, z, o))
        for i in range(nz):
            for j in range(na):
                F.append((idx(1, i, j), idx(1, i, j + 1), idx(1, i + 1, j + 1), idx(1, i + 1, j)))
                F.append((idx(0, i, j), idx(0, i + 1, j), idx(0, i + 1, j + 1), idx(0, i, j + 1)))
        loop = [(0, j) for j in range(na)] + [(i, na) for i in range(nz)] + [(nz, j) for j in range(na, 0, -1)] + [(i, 0) for i in range(nz, 0, -1)]
        for k in range(len(loop)):
            (i0, j0), (i1, j1) = loop[k], loop[(k + 1) % len(loop)]
            F.append((idx(0, i0, j0), idx(0, i1, j1), idx(1, i1, j1), idx(1, i0, j0)))
        return V_, F

    def _path(self, pts, w, d_in, d_out, round_=False, closed=False, step=0.012, wfn=None):
        samp = []
        seq = pts + [pts[0]] if closed else pts
        for (a0, z0), (a1, z1) in zip(seq, seq[1:]):
            L = (self.p(a1, z1) - self.p(a0, z0)).length; n = max(1, int(L / step))
            for i in range(n): t = i / n; samp.append((a0 + (a1 - a0) * t, z0 + (z1 - z0) * t))
        if not closed: samp.append(pts[-1])
        P = [self.p(a, z) for a, z in samp]; N = [self.n(a, z) for a, z in samp]
        nP = len(P); V_, F = [], []
        for i, (p, n) in enumerate(zip(P, N)):
            if closed: tg = P[(i + 1) % nP] - P[(i - 1) % nP]
            else: tg = P[min(i + 1, nP - 1)] - P[max(i - 1, 0)]
            tg = (tg - n * tg.dot(n)).normalized(); sd = tg.cross(n).normalized()
            ww = w * (wfn(i / max(nP - 1, 1)) if wfn else 1.0)
            if round_:
                prof = [(-ww / 2, d_out)] + [(-ww / 2 * math.cos(math.pi * k / 8), -d_in * math.sin(math.pi * k / 8)) for k in range(9)] + [(ww / 2, d_out)]
            else:
                prof = [(-ww / 2, d_out), (-ww / 2, -d_in), (ww / 2, -d_in), (ww / 2, d_out)]
            for x, y in prof: V_.append(p + sd * x + n * y)
        K = len(prof); segs = nP if closed else nP - 1
        for i in range(segs):
            i2 = (i + 1) % nP
            for k in range(K):
                k2 = (k + 1) % K; F.append((i * K + k, i * K + k2, i2 * K + k2, i2 * K + k))
        if not closed:
            F.append(tuple(range(K))[::-1]); F.append(tuple((nP - 1) * K + k for k in range(K)))
        return V_, F

    def _cutter(self, V_, F, m="hsDark", into=None):
        c = _obj("hs_cut", V_, F, m, flat=True); c.hide_render = True; c.hide_viewport = True
        for t in (into if isinstance(into, (list, tuple)) else [into or self.ob]): self.cuts.append((t, c))
        return c

    # ---------- features ----------
    def gap(self, pts, w=0.024, depth=0.05, closed=False, m="hsDark", into=None, at=0.0):
        return self._cutter(*self._path(pts, w, depth - at, 0.1 + at, closed=closed), m=m, into=into)

    def pocket(self, lo, hi, z0, z1, depth=0.035, m="hsDark", into=None, at=0.0):
        return self._cutter(*self._patch(lo, hi, z0, z1, at - depth, at + 0.12), m=m, into=into)

    def circle(self, a, z, r, w=0.012, depth=0.02, into=None, at=0.0):
        """An engraved ring mark."""
        da = self.deg(r, z, a); pts = [(a + da * math.cos(math.radians(t)), z + r * math.sin(math.radians(t))) for t in range(0, 360, 12)]
        return self.gap(pts, w=w, depth=depth, closed=True, into=into, at=at)

    def vent(self, a0, a1, z0, z1, n, w=0.018, depth=0.03, into=None, at=0.0):
        """Short parallel slots stacked up: a grille."""
        for k in range(n):
            z = z0 + (z1 - z0) * k / max(n - 1, 1); self.gap([(a0, z), (a1, z)], w=w, depth=depth, into=into, at=at)

    def hole(self, a, z, r, into, at=0.0, depth=0.2):
        """A round cut along the surface normal, e.g. a window in armour over a port."""
        n = self.n(a, z); p = self.p(a, z, at)
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=depth, location=p)
        c = bpy.context.object; c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = n.to_track_quat('Z', 'Y'); link(c, "hsDark")
        c.hide_render = True; c.hide_viewport = True
        for t in (into if isinstance(into, (list, tuple)) else [into]): self.cuts.append((t, c))
        return c

    # ---------- armour: separate plates standing off the shell ----------
    def armour(self, lo, hi, z0, z1, off, th, cols=4, ridge=None, m="armW", bevel=0.006, step=0.03):
        """A plate over the shell: faceted across (cols straight columns), flowing along z,
        `off` (number or f(z)) clear of the surface, `ridge(a)` raising it along a crease."""
        nz = max(2, int(abs(z1 - z0) / step)); zs = [z0 + (z1 - z0) * i / nz for i in range(nz + 1)]
        V_, F = [], []
        def idx(l, i, j): return l * (nz + 1) * (cols + 1) + i * (cols + 1) + j
        for l in (0, 1):
            for z in zs:
                a0, a1 = lo(z), hi(z)
                if a1 - a0 < 0.6: m_ = (a0 + a1) / 2; a0, a1 = m_ - 0.3, m_ + 0.3
                o = off(z) if callable(off) else off
                for j in range(cols + 1):
                    a = a0 + (a1 - a0) * j / cols; r = ridge(a, z) if ridge else 0.0
                    V_.append(self.p(a, z, o + r - (th if l == 0 else 0.0)))
        for i in range(nz):
            for j in range(cols):
                F.append((idx(1, i, j), idx(1, i, j + 1), idx(1, i + 1, j + 1), idx(1, i + 1, j)))
                F.append((idx(0, i, j), idx(0, i + 1, j), idx(0, i + 1, j + 1), idx(0, i, j + 1)))
        loop = [(0, j) for j in range(cols)] + [(i, cols) for i in range(nz)] + [(nz, j) for j in range(cols, 0, -1)] + [(i, 0) for i in range(nz, 0, -1)]
        for k in range(len(loop)):
            (i0, j0), (i1, j1) = loop[k], loop[(k + 1) % len(loop)]
            F.append((idx(0, i0, j0), idx(0, i1, j1), idx(1, i1, j1), idx(1, i0, j0)))
        o = _obj("armour", V_, F, m)
        b = o.modifiers.new("b", 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(16)
        es = o.modifiers.new("es", 'EDGE_SPLIT'); es.split_angle = math.radians(14)
        return o

    def hinge(self, a, z, off, length=0.08, r=0.02):
        """A knuckle joining an armour plate's edge to the shell: graphite barrel, chrome caps."""
        n, up, rt = self.frame(a, z); c = self.p(a, z, off * 0.5)
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=r, depth=length, location=c)
        o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = rt.to_track_quat('Z', 'Y'); smooth(link(o, "hsGraph"), 0.004)
        for q in (-1, 1):
            bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=r * 0.8, depth=0.012, location=c + rt * q * (length / 2 + 0.006))
            e = bpy.context.object; e.rotation_mode = 'QUATERNION'; e.rotation_quaternion = rt.to_track_quat('Z', 'Y'); smooth(link(e, "chrome"))
        _box(self.p(a, z, off * 0.25), rt, up, n, length * 0.5, 0.03, off * 0.6, "hsDark")

    def plate(self, lo, hi, z0, z1, th=0.02, sink=0.03, m=None, bevel=0.005):
        o = _obj("hs_plate", *self._patch(lo, hi, z0, z1, -sink, th), m or self.m)
        smooth(o, bevel, seg=2, angle=30); return o

    def panel(self, lo, hi, z0, z1, gap=0.016, depth=0.04, raise_=0.008, m=None):
        """A plate set into its own pocket: the gap round it reads as a separate part."""
        zm = (z0 + z1) / 2; g = self.deg(gap, zm, (lo(zm) + hi(zm)) / 2)
        self.pocket(lambda z: lo(z) - g, lambda z: hi(z) + g, z0 - gap, z1 + gap, depth)
        return self.plate(lo, hi, z0, z1, th=raise_, sink=depth - 0.006, m=m)

    def flutes(self, a0, a1, z0, z1, n, w=0.03, depth=0.016, m=None):
        """Rounded grooves side by side, walls in the shell's own colour so they read as ribs;
        z0, z1 may be functions of the angle."""
        made = []
        for k in range(n):
            a = a0 + (a1 - a0) * (k + 0.5) / n
            za, zb = (z0(a) if callable(z0) else z0), (z1(a) if callable(z1) else z1)
            made.append(self._cutter(*self._path([(a, za), (a, zb)], w, depth, 0.1, round_=True), m=m or self.m))
        return made

    def port(self, a, z, r, depth=0.04, light=True, bezel="chrome"):
        n, up, rt = self.frame(a, z); p = self.p(a, z)
        q = n.to_track_quat('Z', 'Y')
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=depth + 0.1, location=p + n * ((0.1 - depth) / 2))
        c = bpy.context.object; c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = q; link(c, "hsDark")
        c.hide_render = True; c.hide_viewport = True; self.cuts.append((self.ob, c))
        bpy.ops.mesh.primitive_torus_add(major_radius=r - 0.004, minor_radius=0.011, location=p - n * 0.006, major_segments=48, minor_segments=10)
        o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = q; o.scale = (1, 1, 0.7); smooth(link(o, bezel))
        bpy.ops.mesh.primitive_torus_add(major_radius=r * 0.55, minor_radius=0.008, location=p - n * (depth - 0.006), major_segments=40, minor_segments=8)
        o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = q; smooth(link(o, "chrome"))
        if light:
            bpy.ops.mesh.primitive_torus_add(major_radius=r * 0.32, minor_radius=0.006, location=p - n * (depth - 0.004), major_segments=32, minor_segments=6)
            o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = q; link(o, "hsLight")
        return p, n

    def bolt(self, a, z, size=0.032, diamond=True, m=None):
        n, up, rt = self.frame(a, z); p = self.p(a, z)
        _box(p + n * 0.002, rt, up, n, size, size, 0.016, m or self.m, bevel=0.002)
        if diamond:
            d1, d2 = (rt + up).normalized(), (up - rt).normalized()
            _box(p + n * 0.011, d1, d2, n, size * 0.42, size * 0.42, 0.006, "chrome", bevel=0.0015)

    def slot(self, pts, w=0.022, depth=0.02, into=None):
        self._cutter(*self._path(pts, w, depth, 0.1), into=into)
        return _obj("hs_light", *self._path(pts, w * 0.7, depth * 0.85, -depth * 0.45), "hsLight")

    def pipe(self, pts, r=0.018, off=0.04, clamps=(), m="chrome"):
        """pts: (a, z) or (a, z, off) on the surface; clamps: indexes of points that get a clamp."""
        P = [self.p(q[0], q[1], q[2] if len(q) > 2 else off) for q in pts]
        fly.cable(P, r, m)
        for i in clamps:
            q = pts[i]; n, up, rt = self.frame(q[0], q[1]); p = self.p(q[0], q[1])
            o = q[2] if len(q) > 2 else off
            tg = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            sd = n.cross(tg).normalized()
            _box(p + n * (o / 2 + 0.005), tg, sd, n, 0.035, r * 2.6, o + 0.01, "hsGraph", bevel=0.003)

    def finish(self, split_self=True):
        done = []
        for t, c in self.cuts:          # edge split leaves the mesh open, so it has to come after the booleans
            if t not in done and "es" in t.modifiers: t.modifiers.remove(t.modifiers["es"])
            if t not in done: done.append(t)
        done = []
        for t, c in self.cuts:
            md = t.modifiers.new("hs", 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = c
            md.solver = SOLVER; md.material_mode = 'TRANSFER'
            if t not in done: done.append(t)
        for t in done + ([self.ob] if self.ob not in done and split_self else []):
            es = t.modifiers.new("es", 'EDGE_SPLIT'); es.split_angle = math.radians(32)
        return self.ob

class LoftShell(Shell):
    """A mech3.loft limb (centre line a->b, ellipse radii per t) in the same (angle, z) terms:
    z is t along the axis, angle 0 = front, + toward +x. k allows for the subsurf shrinking it."""
    def __init__(self, ob, a, b, radii, side=(1, 0, 0), k=0.9, m="shellL"):
        self.ob, self.m, self.cuts = ob, m, []
        self.a, self.b, self.radii, self.k = Vector(a), Vector(b), radii, k
        ax = (self.b - self.a).normalized(); self.ax = ax
        self.u = (Vector(side) - ax * Vector(side).dot(ax)).normalized(); self.w = ax.cross(self.u)
    def _r(self, t):
        R = self.radii
        if t <= R[0][0]: return R[0][1:]
        for p, q in zip(R, R[1:]):
            if t <= q[0]:
                f = (t - p[0]) / (q[0] - p[0]); return tuple(p[i] + (q[i] - p[i]) * f for i in (1, 2, 3))
        return R[-1][1:]
    def p(self, a, z, off=0.0):
        rx, ry, dy = self._r(z); th = math.radians(90 - a)
        c = self.a + (self.b - self.a) * z + Vector((0, dy, 0))
        return c + self.u * ((rx * self.k + off) * math.cos(th)) + self.w * ((ry * self.k + off) * math.sin(th))
    def deg(self, length, z, a=0.0):
        r = (self.p(a + 5, z) - self.p(a - 5, z)).length / math.radians(10)
        return math.degrees(length / max(r, 1e-3))

def pw(tab, z):
    """Piecewise-linear lookup in [(z, value)]."""
    if z <= tab[0][0]: return tab[0][1]
    for (z0, v0), (z1, v1) in zip(tab, tab[1:]):
        if z <= z1: return v0 + (v1 - v0) * (z - z0) / (z1 - z0)
    return tab[-1][1]
