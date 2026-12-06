// Idle fly-through: after a while with no input, the camera leaves the room through the
// window and glides over the cloud sea, weaving between towers. The towers are generated
// from the cell they stand in (seeded by its coordinates), so the city never repeats, and
// cells are built ahead of the camera and freed behind it.
import * as THREE from "three";
import { CLOUD_Y } from "./clouds.js";
import { glowSprite } from "./city.js";

const CELL = 520;          // metres per city cell
const RADIUS = 3300;       // build cells this far from the camera
const DROP = RADIUS + 500; // free them beyond this
const KEEP_CLEAR = 1300;   // no new towers this close to the room (the window's own skyline is there)
const BASE = -760;         // towers start well below the clouds
const SPEED = 82;          // cruising speed, m/s
const INTRO_T = 5;         // seconds from the room out to the glide

// small, fast, seedable random numbers
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const cellSeed = (ix, iz) => (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ 0x5bd1e995) >>> 0;
// smooth 1D value noise for wandering
function noise1(x, seed) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const h = (n) => { const s = Math.sin((n + seed * 17.13) * 127.1) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  return h(i) * (1 - u) + h(i + 1) * u;
}

// Geometry with UVs in "facade units" so one shared material keeps windows the same size
// on every tower: one texture repeat is 60 m across and 260 m up.
function boxGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4); // px, nx, py, ny, pz, nz
    const su = face < 2 ? d / 60 : w / 60, sv = face === 2 || face === 3 ? d / 260 : h / 260;
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  return g;
}
function cylGeo(rTop, rBot, h, seg, open = true) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  const uv = g.attributes.uv, su = (Math.PI * (rTop + rBot)) / 60, sv = h / 260;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

export function createFlight({ scene, camera, city, clouds, sky }) {
  const group = new THREE.Group();
  group.name = "flightCity";
  group.visible = false;
  scene.add(group);
  // a few shared facade materials (tint and window pattern vary); their night glow is
  // driven by city.update, like the window skyline
  const tints = [0xb8c0cc, 0xc9c3b6, 0x9aa6b8, 0xd0d4da, 0x8f97a3, 0xbcb3c4];
  const facades = tints.map((t) => {
    const m = city.kit.facadeMat(60, 260, t);
    m.map.offset.set(Math.random(), Math.random()); m.emissiveMap.offset.copy(m.map.offset);
    return m;
  });
  const trim = city.kit.trimMat;
  const beaconMats = [0, 1, 2].map(() => glowSprite(0xff3b2f));
  const cells = new Map(); // key -> { group, towers: [{ x, z, r, top }] }
  const towers = [];       // flat list of live towers for steering

  function buildTower(r, x, z) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = r() * Math.PI * 2;
    const giant = r() < 0.08;
    const top = CLOUD_Y + 70 + Math.pow(r(), 1.7) * (giant ? 2600 : 900) + (giant ? 600 : 0);
    const w = (giant ? 150 : 45) + r() * (giant ? 160 : 110);
    const h = top - BASE;
    const mat = facades[Math.floor(r() * facades.length)];
    const type = Math.floor(r() * 7);
    let reach = w * 0.6; // horizontal radius to keep clear of
    const add = (mesh, y) => { mesh.position.y = y; g.add(mesh); return mesh; };
    if (type === 0) { // stepped spire
      let y = BASE, ww = w, dd = w * (0.6 + r() * 0.5);
      const tiers = 3 + Math.floor(r() * 4);
      for (let i = 0; i < tiers; i++) {
        const th = h * (i === 0 ? 0.5 + r() * 0.15 : (0.5 - 0.1) / (tiers - 1));
        add(new THREE.Mesh(boxGeo(ww, th, dd), mat), y + th / 2);
        add(new THREE.Mesh(new THREE.BoxGeometry(ww * 1.05, 3, dd * 1.05), trim), y + th);
        y += th; ww *= 0.68 + r() * 0.12; dd *= 0.68 + r() * 0.12;
      }
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.4, h * 0.1, 6), trim), y + h * 0.05);
      reach = Math.hypot(w, w) * 0.55;
    } else if (type === 1) { // ringed cylinder
      const rad = w * 0.45;
      add(new THREE.Mesh(cylGeo(rad * 0.9, rad, h, 28), mat), BASE + h / 2);
      const gap = 60 + r() * 90;
      for (let y = top - 25; y > CLOUD_Y - 30; y -= gap) add(new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.3, rad * 1.3, 2.5, 36), trim), y);
      const cap = add(new THREE.Mesh(new THREE.SphereGeometry(rad * 0.9, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), trim), top);
      cap.scale.y = 0.35;
      reach = rad * 1.35;
    } else if (type === 2) { // tapered obelisk
      const m = add(new THREE.Mesh(cylGeo(w * 0.16, w * 0.72, h, 4, false), mat), BASE + h / 2);
      m.rotation.y = Math.PI / 4;
      reach = w * 0.75;
    } else if (type === 3) { // slab with a crown and fins
      const d = w * (0.28 + r() * 0.15);
      add(new THREE.Mesh(boxGeo(w, h, d), mat), BASE + h / 2);
      add(new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, h * 0.07, d * 1.6), trim), top + h * 0.035).position.x = w * (r() - 0.5) * 0.7;
      for (let y = top - 14; y > CLOUD_Y; y -= 120 + r() * 160) add(new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, 2.5, d * 1.3), trim), y);
      reach = Math.hypot(w, d) * 0.55;
    } else if (type === 4) { // twisting stack of floors
      const n = 7 + Math.floor(r() * 6), bh = (top - CLOUD_Y + 60) / n, twist = (r() < 0.5 ? -1 : 1) * (0.06 + r() * 0.08);
      add(new THREE.Mesh(boxGeo(w * 0.8, CLOUD_Y - 60 - BASE, w * 0.8), mat), (BASE + CLOUD_Y - 60) / 2);
      for (let i = 0; i < n; i++) {
        const m = add(new THREE.Mesh(boxGeo(w * 0.8, bh - 3, w * 0.8), mat), CLOUD_Y - 60 + bh * (i + 0.5));
        m.rotation.y = twist * i;
        add(new THREE.Mesh(new THREE.BoxGeometry(w * 0.84, 2, w * 0.84), trim), CLOUD_Y - 60 + bh * (i + 1) - 1).rotation.y = twist * i;
      }
      reach = w * 0.6;
    } else if (type === 5) { // twin shafts joined by sky bridges
      const ww = w * 0.42, gap = w * (0.55 + r() * 0.3), h2 = h * (0.7 + r() * 0.25);
      add(new THREE.Mesh(boxGeo(ww, h, ww), mat), BASE + h / 2).position.x = -gap / 2;
      add(new THREE.Mesh(boxGeo(ww, h2, ww), mat), BASE + h2 / 2).position.x = gap / 2;
      for (let y = CLOUD_Y + 50 + r() * 60; y < BASE + h2 - 20; y += 90 + r() * 140) {
        add(new THREE.Mesh(boxGeo(gap, 9, ww * 0.35), mat), y);
        add(new THREE.Mesh(new THREE.BoxGeometry(gap, 1.5, ww * 0.4), trim), y + 5.5);
      }
      reach = (gap + ww) * 0.6;
    } else { // shaft with wide discs (Syd Mead)
      const rad = w * 0.22;
      add(new THREE.Mesh(cylGeo(rad, rad * 1.1, h, 20), mat), BASE + h / 2);
      const discs = 2 + Math.floor(r() * 3);
      for (let i = 0; i < discs; i++) {
        const y = top - 20 - i * (50 + r() * 120), R = w * (0.5 + r() * 0.35);
        add(new THREE.Mesh(cylGeo(R, R * 0.92, 14, 40, false), mat), y);
        add(new THREE.Mesh(new THREE.CylinderGeometry(R * 1.02, R * 1.02, 1.8, 40), trim), y + 7.5);
      }
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.2, 60, 6), trim), top + 30);
      reach = w * 0.85;
    }
    const b = new THREE.Sprite(beaconMats[Math.floor(r() * 3)]);
    b.position.set(0, top + (type === 6 ? 62 : 8), 0); b.scale.setScalar(Math.max(10, w * 0.2));
    g.add(b);
    return { g, x, z, reach, top };
  }

  function buildCell(ix, iz) {
    const r = mulberry(cellSeed(ix, iz));
    const cell = { group: new THREE.Group(), towers: [] };
    const n = r() < 0.42 ? 1 : r() < 0.85 ? 0 : 2; // about 0.6 towers a cell
    for (let i = 0; i < n; i++) {
      const x = (ix + 0.15 + r() * 0.7) * CELL, z = (iz + 0.15 + r() * 0.7) * CELL;
      if (Math.hypot(x, z) < KEEP_CLEAR) continue;
      if (cell.towers.some((t) => Math.hypot(t.x - x, t.z - z) < 200)) continue;
      const t = buildTower(r, x, z);
      cell.group.add(t.g); cell.towers.push(t); towers.push(t);
    }
    group.add(cell.group);
    return cell;
  }
  function freeCell(key) {
    const cell = cells.get(key);
    cell.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    group.remove(cell.group);
    for (const t of cell.towers) towers.splice(towers.indexOf(t), 1);
    cells.delete(key);
  }
  let lastCellCheck = -1;
  function updateCells(pos, t) {
    if (t - lastCellCheck < 0.3) return;
    lastCellCheck = t;
    const cx = Math.floor(pos.x / CELL), cz = Math.floor(pos.z / CELL), n = Math.ceil(RADIUS / CELL);
    let built = 0;
    for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
      const ix = cx + dx, iz = cz + dz, key = ix + "," + iz;
      if (cells.has(key)) continue;
      if (Math.hypot((ix + 0.5) * CELL - pos.x, (iz + 0.5) * CELL - pos.z) > RADIUS) continue;
      cells.set(key, buildCell(ix, iz));
      if (++built > 14) return; // spread the work over a few frames
    }
    for (const key of [...cells.keys()]) {
      const [ix, iz] = key.split(",").map(Number);
      if (Math.hypot((ix + 0.5) * CELL - pos.x, (iz + 0.5) * CELL - pos.z) > DROP) freeCell(key);
    }
  }

  // ---- the flight itself ----
  const st = { active: false, t: 0, phase: "", pos: new THREE.Vector3(), heading: 0, turn: 0, climb: 0, way: null, seed: 1, intro: null, introT: 0 };
  const tmp = new THREE.Vector3(), fwd = new THREE.Vector3();

  function start() {
    st.active = true; st.t = 0; st.seed = Math.random() * 1000;
    st.phase = "intro";
    // out through the middle pane of the window, then down towards the cloud tops
    const from = camera.position.clone();
    st.intro = new THREE.CatmullRomCurve3([
      from, new THREE.Vector3(0, 1.8, 1.2), new THREE.Vector3(0, 1.6, -2.6), new THREE.Vector3(0, -6, -40),
      new THREE.Vector3(0, -40, -170), new THREE.Vector3(0, -75, -340),
    ], false, "centripetal");
    st.introLen = st.intro.getLength();
    st.introT = 0;
    st.fromRot = { pitch: camera.rotation.x, yaw: camera.rotation.y };
    st.pos.set(0, -75, -340); st.heading = 0; st.turn = 0; st.climb = 0; st.way = null;
    group.visible = true;
    updateCells(new THREE.Vector3(0, 0, -1500), -10); lastCellCheck = -10;
  }
  function stop() {
    st.active = false;
    for (const key of [...cells.keys()]) freeCell(key);
    group.visible = false;
    clouds.group.position.set(0, 0, 0);
    sky.mesh.position.set(0, 0, 0);
  }

  // pick the next tower to glide past: the nearest one in a cone ahead, passed on the side
  // that turns least
  function pickWaypoint() {
    fwd.set(-Math.sin(st.heading), 0, -Math.cos(st.heading));
    let best = null, bestScore = Infinity;
    for (const t of towers) {
      tmp.set(t.x - st.pos.x, 0, t.z - st.pos.z);
      const ahead = tmp.dot(fwd), d = tmp.length();
      if (ahead < 350 || d > 2200 || ahead / d < 0.8) continue;
      const score = d * (1.6 - ahead / d) + (t.top < st.pos.y + 30 ? 600 : 0);
      if (score < bestScore) { bestScore = score; best = t; }
    }
    if (!best) return null;
    const side = (fwd.x * (best.z - st.pos.z) - fwd.z * (best.x - st.pos.x)) > 0 ? -1 : 1;
    const nx = -fwd.z * side, nz = fwd.x * side, off = best.reach + 55 + Math.random() * 60;
    return { tower: best, x: best.x + nx * off, z: best.z + nz * off };
  }

  function cruise(dt) {
    const t = st.t;
    fwd.set(-Math.sin(st.heading), 0, -Math.cos(st.heading));
    // waypoint: aim beside a tower ahead; choose another once it is passed
    if (!st.way || (st.way.x - st.pos.x) * fwd.x + (st.way.z - st.pos.z) * fwd.z < 40) st.way = pickWaypoint();
    let want = noise1(t * 0.05, st.seed) * 0.12; // gentle wander when nothing is near
    if (st.way) {
      const target = Math.atan2(-(st.way.x - st.pos.x), -(st.way.z - st.pos.z));
      let d = target - st.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
      want = THREE.MathUtils.clamp(d * 0.9, -0.32, 0.32);
    }
    // never fly into a tower: push away from anything close ahead
    for (const tw of towers) {
      const dx = tw.x - st.pos.x, dz = tw.z - st.pos.z, ahead = dx * fwd.x + dz * fwd.z;
      if (ahead < 0 || ahead > 420 || tw.top < st.pos.y - 15) continue;
      const lateral = fwd.x * dz - fwd.z * dx; // > 0: the tower is to the right
      const clear = tw.reach + 45;
      if (Math.abs(lateral) < clear) want += (lateral >= 0 ? 1 : -1) * 0.9 * (1 - ahead / 420) * (1 - Math.abs(lateral) / clear); // turn away (positive = left)
    }
    want = THREE.MathUtils.clamp(want, -0.4, 0.4);
    st.turn += (want - st.turn) * Math.min(1, dt * 1.2);
    st.heading += st.turn * dt;
    // altitude: skim the cloud tops, rise now and then
    const alt = CLOUD_Y + 22 + (noise1(t * 0.03, st.seed + 5) * 0.5 + 0.5) * 150 + Math.max(0, noise1(t * 0.011, st.seed + 9)) * 260;
    const climb = THREE.MathUtils.clamp((alt - st.pos.y) * 0.25, -14, 14);
    st.climb += (climb - st.climb) * Math.min(1, dt * 0.8);
    fwd.set(-Math.sin(st.heading), 0, -Math.cos(st.heading));
    st.pos.addScaledVector(fwd, SPEED * dt);
    st.pos.y += st.climb * dt;
    camera.position.copy(st.pos);
    camera.rotation.set(Math.atan2(st.climb, SPEED) * 0.8 - 0.03, st.heading, -st.turn * 0.55, "YXZ");
  }

  function update(dt) {
    if (!st.active) return;
    st.t += dt;
    if (st.phase === "intro") {
      // speed up from rest and arrive at cruising speed: distance s(t) = a t^2 + b t^3 with
      // s(T) = path length and s'(T) = SPEED, so the hand-over to the glide is seamless
      st.introT += dt;
      const T = INTRO_T, L = st.introLen;
      const b = (SPEED * T - 2 * L) / (T * T * T), a = (L - b * T * T * T) / (T * T);
      const tt = Math.min(T, st.introT), k = Math.min(1, st.introT / T);
      const e = Math.min(1, Math.max(0, (a * tt * tt + b * tt * tt * tt) / L));
      st.intro.getPointAt(e, camera.position);
      const ahead = st.intro.getPointAt(Math.min(1, e + 0.02), tmp);
      const dir = ahead.sub(camera.position);
      const yaw = Math.atan2(-dir.x, -dir.z), pitch = Math.atan2(dir.y, Math.hypot(dir.x, dir.z));
      const turnIn = Math.min(1, st.introT / 1.6);
      camera.rotation.set(THREE.MathUtils.lerp(st.fromRot.pitch, THREE.MathUtils.lerp(pitch * 0.7, Math.atan2(THREE.MathUtils.clamp(st.slope ?? 0, -14 / SPEED, 14 / SPEED) * SPEED, SPEED) * 0.8 - 0.03, k * k), turnIn), THREE.MathUtils.lerp(st.fromRot.yaw, yaw, turnIn), 0, "YXZ");
      st.slope = dir.y / Math.max(1e-3, Math.hypot(dir.x, dir.z));
      if (k >= 1) { st.phase = "cruise"; st.pos.copy(camera.position); st.climb = THREE.MathUtils.clamp(st.slope * SPEED, -14, 14); }
    } else cruise(dt);
    for (let i = 0; i < 3; i++) beaconMats[i].opacity = Math.sin(st.t * 2.2 + i * 2.1) > 0.2 ? 1 : 0.1;
    updateCells(camera.position, st.t);
    // the cloud sea and the sky go with the camera (the cloud noise is in world space,
    // so moving them is seamless)
    clouds.group.position.set(camera.position.x, 0, camera.position.z);
    sky.mesh.position.copy(camera.position);
  }

  return { start, stop, update, towers, get active() { return st.active; }, get outside() { return st.active && (st.phase === "cruise" || camera.position.z < -2.2); } };
}
