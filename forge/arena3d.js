// Forge: the 3D arena. A blockout pass: every module has a simple shape, one of
// a few shared materials (white panel, near-black mechanics, metal, frosted
// shell, glass) and a blue light. Good enough to play with; the real models
// replace the shapes later without touching the rules.
// Cost: one shadowed directional light, a tiny baked environment for
// reflections, half-resolution bloom for the lights, and the page only renders
// when game.js asks (at most 30 times a second, never while hidden).
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { openSockets, mainChain, HEADS, synergies, baseOf, markOf, physics, fusionOf, SIZES, sizeOf, FRAME, hasFrame, weaponsOf, stanceOf, MODULE_HUBS, STYLES, styleOf } from "./core.js";

const BG = 0xeff0f2;
const BLUE = new THREE.Color(0x4d74ff);
const FOE_EYE = new THREE.Color(0xdfe6ff);

// ---------- shared materials ----------
const MAT = {
  panel: new THREE.MeshStandardMaterial({ color: 0xf2f3f4, roughness: 0.36, metalness: 0 }),
  panel2: new THREE.MeshStandardMaterial({ color: 0xd6d8dc, roughness: 0.4, metalness: 0 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x25272c, roughness: 0.42, metalness: 0.35 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.24, metalness: 1 }),
  satin: new THREE.MeshStandardMaterial({ color: 0xb9bcc1, roughness: 0.5, metalness: 0.9 }),
  frost: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0, transparent: true, opacity: 0.36, depthWrite: false, clearcoat: 0.6 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xdfe7f7, roughness: 0.04, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.8 }),
  preview: new THREE.MeshBasicMaterial({ color: 0x5b8cff, transparent: true, opacity: 0.32, depthWrite: false }), // the builder's ghost: what a part would look like there
  ghost: new THREE.LineBasicMaterial({ color: 0xa9adb4, transparent: true, opacity: 0.8 }),
  echo: new THREE.MeshStandardMaterial({ color: 0xdfe8f4, roughness: 0.35, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, emissive: 0x4d74ff, emissiveIntensity: 0.12 }), // Ottilie's echo: frosted, see-through
  // overclocked parts: graphite panels and clear windows (phase 3b)
  graphite: new THREE.MeshStandardMaterial({ color: 0x1f2125, roughness: 0.32, metalness: 0.1 }),
  graphite2: new THREE.MeshStandardMaterial({ color: 0x33363b, roughness: 0.38, metalness: 0.1 }),
  smoke: new THREE.MeshPhysicalMaterial({ color: 0x8fa6d0, roughness: 0.05, metalness: 0.35, transparent: true, opacity: 0.55, depthWrite: false, clearcoat: 1, emissive: 0x1a3a7a, emissiveIntensity: 0.12 }), // the figure's smoke glass: its belly core and eyes, lit blue from inside
  clear: new THREE.MeshPhysicalMaterial({ color: 0xf2f6ff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, clearcoat: 1 }),
  // ×100: the clear windows fill with light
  core: new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(2.2), toneMapped: false, transparent: true, opacity: 0.55, depthWrite: false }),
};
// Overclock looks by stack count: ×1 graphite skin and two bands, ×5 paired bands, ×10 light seams
// along the module, ×25 a floating halo, ×100 a glowing core and crossed halos with motes, ×1000 a hologram.
export const OC_TIERS = [1, 5, 10, 25, 100, 1000];
// Skins: graphite by default, white once overclocked, frosted glass while evolved, and at ×1000 the
// whole part turns to light, a hologram.
const SKIN = {
  base: { panel: MAT.graphite, panel2: MAT.graphite2, frost: MAT.frost },
  oc: { panel: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 }),
    panel2: new THREE.MeshPhysicalMaterial({ color: 0xeef1f6, roughness: 0.22, metalness: 0, clearcoat: 0.8 }), frost: MAT.clear },
  evo: { panel: new THREE.MeshPhysicalMaterial({ color: 0xf4f7fb, roughness: 0.42, metalness: 0, transmission: 0.85, thickness: 0.35, ior: 1.4, transparent: true }),
    panel2: new THREE.MeshPhysicalMaterial({ color: 0xe6ecf5, roughness: 0.5, metalness: 0, transmission: 0.7, thickness: 0.3, ior: 1.4, transparent: true }), frost: MAT.clear },
};
const HOLO = new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(0.45), toneMapped: false, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const HOLO_EDGE = new THREE.LineBasicMaterial({ color: BLUE.clone().multiplyScalar(1.1), toneMapped: false, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
const ocTier = (n) => OC_TIERS.filter((x) => (n || 0) >= x).length;

// ---------- the real models (phase 4) ----------
// models/modules.glb holds every module at every Mark ("<id>_<mk>"), each with named socket
// empties ("<id>_<mk>_s_start|end|top|bottom|near|far") cast onto its own surface in Blender, and
// the joint kit ("joint_<kind>", built at radius 0.3, its length in extras). Parts keep their own
// proportions at one shared scale and meet socket to socket. Until it loads (or with ?blockout=1)
// the blockout shapes stand in.
const WEAPON_ON_FRAME = 0.2, SPINE_ON_FRAME = 0.62, DECK_K = 1; // a weapon standing on the floor as the body (the strider's spine) keeps the bigger scale; // weapons on a frame to the body's scale: a small sword is about a forearm long (user, 2026-12-14); // the pelvis at its true size: the figure is built from its own parts
const DARK = new URLSearchParams(location.search).get("dark") !== "0";
const KIT_FRAME = new URLSearchParams(location.search).get("kit") !== "0"; // the figure kit's parts are the default; ?kit=0 shows the old blockouts
const KIT_DECK = { w: 1.2, d: 2.0, h: 0.22 }; // with the kit models the platform is cut down to the figure's own proportions (legs 1.25 long, torso 1.4 tall at M)
// The figure kit was baked part by part at its own size letter (pelvis and chest XL, legs and head L, arms M), so the same
// letter drew the pelvis 2.5 times smaller than the arm. Every kit part is now grown to the figure's own size at M: a
// figure built all at M has the figure's proportions, and a bigger letter is a bigger part.
const NATIVE_K = { deck: 2.5, torso: 2.5, joint_waist: 2.5, head: 1.6, foot: 1.6, strut_thigh: 1.6, strut_shin: 1.6, joint_hip: 1.6, joint_knee: 1.6, joint_ankle: 1.6 };
const nativeK = (k) => NATIVE_K[k] || 1;
function nativeInfo(j) {
  const mul = (o, k) => { const r = {}; for (const [n, v] of Object.entries(o || {})) r[n] = typeof v === "number" ? v * k : v; return r; };
  return { ...j, deck: mul(j.deck, 2.5), torso: mul(j.torso, 2.5), head: mul(j.head, 1.6), bones: { ...j.bones, thigh: j.bones.thigh * 1.6, shin: j.bones.shin * 1.6 } };
}
let FINFO = null; // models/frame.json: the kit parts' own sizes and joints (shoulder height, neck), at M size
const MODELS = new Map(), JOINTS = new Map(), FRAMEMODELS = new Map(); // FRAMEMODELS: the figure kit's own parts as frame parts (models/frame.glb)
const K = 1.2; // model units to arena units
let modelsReady = null;
function loadModels(onReady) {
  if (new URLSearchParams(location.search).get("blockout") === "1") return;
  new GLTFLoader().load(new URL("./models/modules.glb", import.meta.url).href, (gl) => {
    gl.scene.updateMatrixWorld(true);
    gl.scene.traverse((o) => {
      if (/^[a-z]+_[1-5]$/.test(o.name)) MODELS.set(o.name, o);
      else if (/^joint_[a-z]+$/.test(o.name)) JOINTS.set(o.name.slice(6), o);
    });
    for (const o of [...MODELS.values(), ...JOINTS.values()]) {
      o.removeFromParent(); o.position.set(0, 0, 0); o.updateMatrixWorld(true);
      const sock = {};
      for (const c of [...o.children]) { const m = c.name.match(/_s_([a-z]+)$/); if (m) { sock[m[1]] = c.position.clone(); o.remove(c); } }
      o.userData.box = new THREE.Box3().setFromObject(o); o.userData.sock = sock;
      o.traverse((m) => { m.userData.shared = true; });
    }
    modelsReady = true; onReady();
  }, undefined, () => { modelsReady = false; });
  fetch(new URL("./models/frame.json", import.meta.url)).then((r) => r.json()).then((j) => { FINFO = nativeInfo(j); if (j.deck) Object.assign(KIT_DECK, { w: j.deck.d * 1.4 * DECK_K, d: j.deck.w * 1.15 * DECK_K, h: j.deck.h * 0.7 * DECK_K }); /* the platform is the pelvis itself: legs and mounts sit on it */ onReady(); }).catch(() => {});
  new GLTFLoader().load(new URL("./models/frame.glb", import.meta.url).href, (gl) => { // deck = pelvis, torso = chest, strut = thigh, joint = knee, foot, head
    gl.scene.traverse((o) => { if (/^frame_[a-z_]+$/.test(o.name)) FRAMEMODELS.set(o.name.slice(6), o); });
    for (const [k, o] of [...FRAMEMODELS]) { // each kit part was baked at its own size letter (the pelvis at XL, the thigh at L): grow it so that M is the figure's own size, for every part alike
      o.removeFromParent(); o.position.set(0, 0, 0); o.traverse((m) => { m.userData.shared = true; });
      const w = new THREE.Group(); w.name = o.name; o.scale.setScalar(nativeK(k)); w.add(o); w.updateMatrixWorld(true); FRAMEMODELS.set(k, w);
    }
    onReady();
  }, undefined, () => {});
}
// A module's extent from its model: start socket at x = 0, everything scaled by K.
function modelExt(id, mk) {
  const src = MODELS.get(`${id}_${mk}`);
  if (!src) return null;
  const S = src.userData.sock, st = S.start || new THREE.Vector3(src.userData.box.min.x, 0, 0), en = S.end || new THREE.Vector3(src.userData.box.max.x, 0, 0);
  const off = new THREE.Vector3(-st.x, 0, 0), f = (v) => v.clone().add(off).multiplyScalar(K);
  const sock = {};
  for (const k of ["top", "bottom", "near", "far"]) if (S[k]) sock[k] = f(S[k]);
  return { b: src.userData.box.clone().translate(off).applyMatrix4(new THREE.Matrix4().makeScale(K, K, K)), len: (en.x - st.x) * K, x0: -st.x * K, sock, model: true };
}
const skin = (o, light, oc, evo) => {
  const sk = evo ? SKIN.evo : oc ? SKIN.oc : SKIN.base, edges = [];
  o.traverse((m) => {
    if (!m.isMesh) return;
    const n = (m.material?.name || "").split(".")[0];
    let mat = n === "light" ? light : n === "clayd" ? MAT.dark : MAT[n] || MAT.panel;
    mat = n === "panel" || !MAT[n] && n !== "light" && n !== "clayd" ? sk.panel : n === "panel2" ? sk.panel2 : n === "frost" ? (oc >= 5 ? MAT.core : sk.frost) : mat;
    if (oc >= 6 && mat !== light) { mat = HOLO; edges.push(m); } // ×1000: all light
    m.material = mat; m.castShadow = mat !== MAT.frost && mat !== MAT.clear && mat !== light && mat !== HOLO && mat !== MAT.core; m.receiveShadow = mat !== HOLO;
  });
  for (const m of edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), HOLO_EDGE));
};
// The overclock bands, where the Blender skin puts them on each core (radius, x from the centre); others get two at 20/80%.
const BANDS = { flywheel: [1.0, [-0.36, 0.36]], coil: [0.7, [-0.62, 0.62]], ratchet: [0.62, [-0.5, 0.5]], ballast: [0.68, [-0.55, 0.55]],
  capacitor: [0.4, [-0.5, 0.5]], lens: [0.4, [-0.3, 0.1]], prism: [0.5, [-0.45, 0.45]], magnet: [0.42, [-0.3, 0.3]] };
// The figure kit's materials, mapped onto the game's: white shells and plates, frosted and clear glass, chrome, dark mechanics, blue lights.
const FRAME_MAT = { whiteS: "panel", shellL: "panel", frostS: "frost", glassS: "frost", smoke: "smoke", chrome: "metal", metal: "metal", dark: "dark", hsDark: "dark", hsGraph: "graphite", cablek: "dark" };
function frameSkin(o, light) {
  o.traverse((m) => {
    if (!m.isMesh) return;
    const n = (m.material?.name || "").split(".")[0], k = FRAME_MAT[n];
    const mat = n === "light" || n === "hsLight" ? light : MAT[k] || MAT.panel;
    m.material = mat; m.castShadow = mat !== MAT.frost && mat !== MAT.clear && mat !== light; m.receiveShadow = true;
  });
}
function realPart(id, mk, ext, light, ocN, evo, f = 1) { // f: the module's size scale (ext is already scaled)
  const src = MODELS.get(`${id}_${mk}`);
  if (!src || !ext.model) return null;
  const tier = ocTier(ocN), g = new THREE.Group(), m = src.clone(true);
  skin(m, light, tier, evo);
  m.scale.setScalar(K * f); m.position.x = ext.x0;
  g.add(m);
  if (!tier) return g;
  const B = BANDS[id], rOut = Math.min(ext.b.max.y, -ext.b.min.y, ext.b.max.z, -ext.b.min.z) * 0.9 + 0.02;
  const r = B ? B[0] * K * f : rOut, xs = B ? B[1].map((x) => ext.x0 + x * K * f) : [0.2, 0.8].map((u) => ext.len * u);
  for (const x of xs) {
    g.add(ring(r, 0.034, light, x, 0, 0, "x"));
    if (tier >= 2) for (const d of [-0.11, 0.11]) g.add(ring(r * 0.98, 0.016, light, x + d, 0, 0, "x")); // ×5: each band gets a pair of thin ones
  }
  const cx = ext.b.getCenter(new THREE.Vector3()).x, sx = ext.b.max.x - ext.b.min.x, R = Math.max(r, rOut);
  if (tier >= 3) for (let k = 0; k < 4; k++) { // ×10: light seams running the length of the module
    const a = Math.PI / 4 + k * Math.PI / 2, seam = box(sx * 0.62, 0.028, 0.028, light, cx, Math.cos(a) * R * 1.01, Math.sin(a) * R * 1.01, 0.01);
    seam.castShadow = false; g.add(seam);
  }
  if (tier >= 4) { // ×25: a halo floating round it, turning
    const h = new THREE.Group(); h.position.x = cx; h.userData.halo = 0.9;
    const hr = ring(R * 1.5, 0.022, light, 0, 0, 0, "x"); hr.castShadow = false; h.add(hr); h.rotation.z = 0.35; g.add(h);
  }
  if (tier >= 5) { // ×100: a second, crossed halo and motes of light circling
    const h = new THREE.Group(); h.position.x = cx; h.userData.halo = -1.3;
    const hr = ring(R * 1.7, 0.018, light, 0, 0, 0, "y"); hr.castShadow = false; h.add(hr); g.add(h);
    const motes = new THREE.Group(); motes.position.x = cx; motes.userData.halo = 2.2;
    for (let k = 0; k < 5; k++) { const a = k * Math.PI * 2 / 5, d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), light); d.position.set(0, Math.cos(a) * R * 1.85, Math.sin(a) * R * 1.85); motes.add(d); }
    g.add(motes);
  }
  return g;
}
// Which joint goes between two spine parts: flex at the hand, rigid behind the head and between
// heavy parts, a field link next to a coil now and then, cables by heavy parts, bellows elsewhere.
const HEAVY = new Set(["ballast", "flywheel", "ratchet"]);
function pickJoint(prev, next, i) {
  if (GRIP_LEN[prev]) return "long";
  if (HEADS[next]) return "collar";
  if (HEAVY.has(prev) && HEAVY.has(next)) return "collar";
  if ((prev === "coil" || next === "coil") && i % 5 < 3) return "field";
  return HEAVY.has(prev) || HEAVY.has(next) ? "cable" : "bellows";
}
// A joint sized to the thinner of the two parts it joins (the kit is built at radius 0.3).
function realJoint(kind, r, light, holo, f = 1) { // f: the smaller size scale of the two parts it joins
  const src = JOINTS.get(kind);
  if (!src) return null;
  const g = src.clone(true); skin(g, light, holo ? 6 : 0); // a joint next to a ×1000 part is light too
  const s = Math.max(0.6, Math.min(1.6 * f, r / 0.3));
  g.scale.set(K * f, s * K, s * K);
  return { g, len: (src.userData.len ?? 0.4) * K * f };
}
const radiusOf = (b) => Math.max(0.12, Math.min(b.max.y, -b.min.y, b.max.z, -b.min.z));

// ---------- geometry helpers (everything is built along +x) ----------
const along = (g) => g.rotateZ(-Math.PI / 2); // cylinders/capsules: y axis -> x axis
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = mat !== MAT.frost && !mat.isMeshBasicMaterial; m.receiveShadow = true; return m;
}
const box = (w, h, d, mat, x, y, z, r = 0.06) => mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)), mat, x, y, z);
const cyl = (r, len, mat, x, y = 0, z = 0, seg = 20, r2 = r) => mesh(along(new THREE.CylinderGeometry(r, r2, len, seg)), mat, x, y, z);
const cap = (r, len, mat, x, y = 0, z = 0) => mesh(along(new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 6, 18)), mat, x, y, z);
function ring(r, tube, mat, x, y = 0, z = 0, axis = "x", arc = Math.PI * 2) {
  const g = new THREE.TorusGeometry(r, tube, 8, 40, arc);
  if (axis === "x") g.rotateY(Math.PI / 2);
  else if (axis === "y") g.rotateX(Math.PI / 2);
  return mesh(g, mat, x, y, z);
}
function lathe(profile, mat, x) { // profile: [radius, along] pairs, turned around the x axis
  const g = new THREE.LatheGeometry(profile.map(([r, a]) => new THREE.Vector2(r, a)), 24);
  return mesh(along(g), mat, x);
}
function plate(points, depth, mat, x = 0, y = 0, z = 0) { // flat shape in the x-y plane, extruded along z
  const sh = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return mesh(g, mat, x, y, z);
}
const spine = (len, x = 0) => cyl(0.09, len, MAT.metal, x + len / 2);
function clamp(x, dir) { // split ring on the spine with a short neck towards dir (y or z sign)
  const g = new THREE.Group();
  g.add(box(0.34, 0.34, 0.34, MAT.metal, x, 0, 0, 0.05));
  const n = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 12), MAT.metal);
  if (dir.z) { n.rotation.x = Math.PI / 2; n.position.set(x, 0, 0.3 * dir.z); }
  else n.position.set(x, 0.3 * dir.y, 0);
  g.add(n);
  return g;
}

// ---------- modules ----------
const THICK = 1.45; // cross-sections are drawn slim and thickened here, so the weapon isn't a needle

// Each returns { len, g, light: [meshes], spin, float }.
const GRIP_LEN = { standard: 2.0, long: 2.9, damped: 2.2, servo: 2.0 };
function grip(id, L) {
  const len = GRIP_LEN[id], g = new THREE.Group(), lights = [];
  g.add(cyl(0.16, len - 0.1, MAT.metal, len / 2));
  const step = id === "damped" ? 0.42 : 0.26, thick = id === "damped" ? 0.14 : 0.04;
  for (let x = 0.35; x < len - 0.3; x += step) g.add(cyl(0.2, thick, MAT.dark, x, 0, 0, 16));
  g.add(cap(0.3, len - 0.2, MAT.frost, len / 2));
  g.add(cyl(0.27, 0.14, MAT.metal, 0.07)); g.add(cyl(0.27, 0.14, MAT.metal, len - 0.07));
  if (id === "long") g.add(cyl(0.2, 0.3, MAT.dark, -0.12));
  if (id === "servo") lights.push(ring(0.31, 0.022, L, len * 0.55));
  else lights.push(box(0.6, 0.05, 0.04, L, len * 0.55, -0.31, 0.06, 0.01));
  lights.forEach((m) => g.add(m));
  return { len, g };
}
function bellows() {
  const g = new THREE.Group(), prof = [[0.01, 0]];
  for (let i = 0; i <= 8; i++) prof.push([i % 2 ? 0.27 : 0.21, 0.04 + i * 0.04]);
  prof.push([0.01, 0.4]);
  g.add(cyl(0.3, 0.06, MAT.metal, 0.03)); g.add(cyl(0.3, 0.06, MAT.metal, 0.43));
  const b = lathe(prof.map(([r, a]) => [r, a]), MAT.dark, 0.03); g.add(b);
  return { len: 0.46, g, bend: 0.012 };
}
const CORE = {
  flywheel(L) { // inline: white housing, spinning dark disc behind a frosted cover
    const g = new THREE.Group(), len = 1.4;
    g.add(spine(len));
    g.add(box(1.2, 1.5, 0.5, MAT.panel, 0.7, 0, 0, 0.12));
    const spin = new THREE.Group(); spin.position.set(0.7, 0, 0);
    const d = mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.6, 32).rotateX(Math.PI / 2), MAT.dark); spin.add(d);
    for (let i = 0; i < 3; i++) { const s = box(0.9, 0.06, 0.64, MAT.panel2, 0, 0, 0, 0.02); s.rotation.z = (i * Math.PI) / 3; spin.add(s); }
    g.add(spin);
    g.add(mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.66, 32).rotateX(Math.PI / 2), MAT.frost, 0.7));
    const arc = ring(0.6, 0.02, L, 0.7, 0, 0.34, "z", Math.PI / 3); arc.rotation.z = 2.1; g.add(arc);
    return { len, g, spin };
  },
  ballast(L) { // inline: heavy dark block with metal bands
    const g = new THREE.Group(), len = 1.2;
    g.add(spine(len)); g.add(box(1.0, 1.3, 0.9, MAT.dark, 0.6, 0, 0, 0.1));
    g.add(box(0.1, 1.36, 0.96, MAT.metal, 0.3, 0, 0, 0.03)); g.add(box(0.1, 1.36, 0.96, MAT.metal, 0.9, 0, 0, 0.03));
    g.add(box(0.3, 0.04, 0.02, L, 0.6, 0.45, 0.46, 0.01));
    return { len, g };
  },
  capacitor(L) { // mounted under: frosted pod with dark cells and a charge light
    const g = new THREE.Group(), len = 1.1;
    g.add(spine(len)); g.add(clamp(0.55, { y: -1 }));
    g.add(cap(0.24, 0.9, MAT.panel, 0.55, -0.72)); g.add(cap(0.3, 1.0, MAT.frost, 0.55, -0.72));
    for (let i = 0; i < 4; i++) g.add(box(0.1, 0.22, 0.22, MAT.dark, 0.31 + i * 0.16, -0.72, 0.14, 0.02));
    g.add(box(0.6, 0.05, 0.04, L, 0.55, -1.03, 0.08, 0.01));
    return { len, g };
  },
  ratchet(L) { // inline: toothed collar with a light ring
    const g = new THREE.Group(), len = 0.8;
    g.add(spine(len)); g.add(cyl(0.42, 0.6, MAT.panel, 0.4, 0, 0, 28));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, t = mesh(new THREE.ConeGeometry(0.08, 0.18, 6), MAT.dark);
      t.position.set(0.4, Math.cos(a) * 0.48, Math.sin(a) * 0.48); t.rotation.x = a; g.add(t);
    }
    g.add(ring(0.43, 0.02, L, 0.4));
    return { len, g };
  },
  lens(L) { // mounted on top: dark housing, glass eye, light ring
    const g = new THREE.Group(), len = 1.0;
    g.add(spine(len)); g.add(clamp(0.5, { y: 1 }));
    const h = mesh(new THREE.CylinderGeometry(0.3, 0.44, 0.5, 4).rotateY(Math.PI / 4), MAT.dark, 0.5, 0.72); g.add(h);
    g.add(box(0.5, 0.08, 0.5, MAT.panel, 0.5, 1.0, 0, 0.03));
    g.add(mesh(new THREE.SphereGeometry(0.17, 24, 16), MAT.glass, 0.5, 0.72, 0.3));
    g.add(ring(0.22, 0.02, L, 0.5, 0.72, 0.3, "z"));
    return { len, g };
  },
  prism(L) { // field link: a glass prism floats off the spine, held by an emitter ring
    const g = new THREE.Group(), len = 1.0;
    g.add(spine(len)); g.add(cyl(0.22, 0.3, MAT.dark, 0.5));
    g.add(ring(0.24, 0.025, L, 0.5));
    const f = new THREE.Group(); f.position.set(0.5, 0.25, 0.85);
    f.add(mesh(new THREE.OctahedronGeometry(0.32), MAT.glass));
    f.add(ring(0.42, 0.015, L, 0, 0, 0, "y"));
    g.add(f);
    for (let i = 1; i <= 2; i++) { const r = ring(0.1 + i * 0.05, 0.008, L, 0.5, 0.08 * i, 0.28 * i, "z"); r.material = L; g.add(r); }
    return { len, g, float: f };
  },
  coil(L) { // inline: dark windings in three white bands
    const g = new THREE.Group(), len = 1.1;
    g.add(spine(len)); g.add(cyl(0.36, 1.0, MAT.dark, 0.55, 0, 0, 24));
    for (const x of [0.08, 0.55, 1.02]) g.add(cyl(0.41, 0.12, MAT.panel, x, 0, 0, 24));
    g.add(box(0.06, 0.06, 0.04, L, 0.55, 0.42, 0, 0.01));
    return { len, g };
  },
  magnet(L) { // mounted on top: two fins swept back, with light ticks
    const g = new THREE.Group(), len = 0.9;
    g.add(spine(len)); g.add(clamp(0.45, { y: 1 }));
    for (const [k, z, a] of [[1.6, 0.12, 0.75], [2.0, -0.12, 0.55]]) {
      const fin = new THREE.Group(); fin.position.set(0.45, 0.45, z); fin.rotation.z = a;
      fin.add(box(0.06, k, 0.3, MAT.panel, 0, k / 2, 0, 0.02));
      fin.add(box(0.07, k * 0.6, 0.08, MAT.dark, 0.01, k * 0.5, 0.08, 0.02));
      fin.add(box(0.08, 0.1, 0.02, L, 0.02, k * 0.82, 0.16, 0.005));
      fin.add(box(0.08, 0.1, 0.02, L, 0.02, k * 0.7, 0.16, 0.005));
      g.add(fin);
    }
    return { len, g };
  },
};
const HEAD = {
  blade(L) {
    const g = new THREE.Group(), len = 5.6;
    g.add(box(0.9, 0.7, 0.46, MAT.panel, 0.45, 0, 0, 0.08));
    g.add(plate([[0.8, -0.3], [4.4, -0.26], [5.6, 0.02], [4.6, 0.3], [0.8, 0.3]], 0.1, MAT.dark));
    g.add(plate([[0.9, 0.24], [4.5, 0.24], [4.9, 0.18], [4.5, 0.32], [0.9, 0.34]], 0.14, MAT.panel));
    g.add(plate([[1.0, -0.36], [4.3, -0.33], [4.6, -0.27], [1.0, -0.27]], 0.04, MAT.frost));
    g.add(box(2.6, 0.06, 0.13, L, 2.9, 0.0, 0, 0.01));
    return { len, g, tip: 5.6 };
  },
  barrel(L) {
    const g = new THREE.Group(), len = 4.6;
    g.add(cyl(0.26, 4.3, MAT.satin, 2.15, 0, 0, 24));
    for (const s of [1, -1]) g.add(plate([[0.8, 0], [3.4, 0.05 * s], [2.6, 0.42 * s], [1.2, 0.36 * s]].map(([a, b]) => [a, b + 0.2 * s]), 0.03, MAT.frost));
    for (let i = 0; i < 8; i++) g.add(box(0.08, 0.03, 0.08, L, 1.4 + i * 0.28, 0.26, 0, 0.01));
    g.add(cyl(0.33, 0.32, MAT.dark, 4.44, 0, 0, 24));
    g.add(ring(0.27, 0.02, L, 4.61));
    g.add(box(0.12, 0.54, 0.54, MAT.panel, 0.1, 0, 0, 0.04));
    return { len, g, tip: 4.62 };
  },
  point(L) {
    const g = new THREE.Group(), len = 5.4;
    g.add(cyl(0.09, 4.0, MAT.metal, 2.0, 0, 0, 14));
    g.add(cyl(0.2, 0.3, MAT.dark, 3.8, 0, 0, 18));
    g.add(lathe([[0.01, 0], [0.32, 0.25], [0.4, 0.6], [0.3, 1.1], [0.01, 1.55]], MAT.panel, 3.9));
    g.add(ring(0.21, 0.02, L, 3.96));
    g.add(box(0.6, 0.04, 0.03, L, 4.6, 0.1, 0.33, 0.01));
    return { len, g, tip: 5.45 };
  },
  weight(L) {
    const g = new THREE.Group(), len = 4.6;
    g.add(cyl(0.12, 2.6, MAT.metal, 1.3, 0, 0, 14));
    g.add(box(2.2, 2.7, 1.2, MAT.panel, 3.5, 0, 0, 0.16));
    for (const x of [2.7, 3.5, 4.3]) g.add(box(0.14, 2.74, 1.24, MAT.dark, x, 0, 0, 0.03));
    g.add(box(0.05, 1.8, 0.03, L, 4.58, 0, 0.6, 0.01));
    return { len, g, tip: 4.6 };
  },
};

// variants: the same family of parts, a different stance
Object.assign(HEAD, {
  sabre(L) { // a narrow, slightly swept blade with a light guard
    const g = new THREE.Group();
    g.add(box(0.6, 0.5, 0.36, MAT.panel, 0.3, 0, 0, 0.06));
    g.add(plate([[0.6, -0.18], [4.2, -0.1], [6.0, 0.28], [4.4, 0.2], [0.6, 0.18]], 0.07, MAT.dark));
    g.add(plate([[0.7, 0.14], [4.3, 0.18], [4.5, 0.24], [0.7, 0.22]], 0.1, MAT.panel));
    g.add(box(2.8, 0.04, 0.09, L, 2.6, 0.02, 0, 0.01));
    return { len: 6.0, g, tip: 6.0 };
  },
  cleaver(L) { // a deep slab with a squared end
    const g = new THREE.Group();
    g.add(box(0.9, 0.8, 0.5, MAT.panel, 0.45, 0, 0, 0.08));
    g.add(plate([[0.8, -0.35], [4.4, -0.35], [4.6, 1.3], [1.4, 1.1], [0.8, 0.35]], 0.14, MAT.dark));
    g.add(plate([[1.0, 0.9], [4.3, 1.08], [4.4, 1.22], [1.0, 1.02]], 0.17, MAT.panel));
    g.add(box(0.05, 1.3, 0.16, L, 4.45, 0.45, 0, 0.01));
    return { len: 4.6, g, tip: 4.6 };
  },
  rifle(L) { // a long thin barrel with a sight on top
    const g = new THREE.Group();
    g.add(cyl(0.17, 5.8, MAT.satin, 2.9, 0, 0, 20));
    g.add(box(1.4, 0.5, 0.44, MAT.panel, 0.7, 0, 0, 0.06));
    g.add(cap(0.14, 1.1, MAT.dark, 1.6, 0.42, 0)); g.add(ring(0.1, 0.015, L, 2.16, 0.42, 0));
    for (const x of [1.25, 1.95]) g.add(box(0.1, 0.22, 0.1, MAT.metal, x, 0.3, 0, 0.02)); // the sight's posts
    g.add(cyl(0.22, 0.4, MAT.dark, 5.7, 0, 0, 20));
    for (let i = 0; i < 4; i++) g.add(box(0.06, 0.03, 0.06, L, 3.0 + i * 0.5, 0.18, 0, 0.01));
    return { len: 5.9, g, tip: 5.92 };
  },
  scatter(L) { // a short, wide block with three bores
    const g = new THREE.Group();
    g.add(box(2.8, 0.9, 0.9, MAT.satin, 1.6, 0, 0, 0.12));
    for (const [y, z] of [[0.2, 0.2], [0.2, -0.2], [-0.2, 0]]) { g.add(cyl(0.14, 0.4, MAT.dark, 3.1, y, z, 16)); g.add(ring(0.12, 0.015, L, 3.31, y, z)); }
    g.add(box(0.14, 1.0, 1.0, MAT.panel, 0.1, 0, 0, 0.04));
    return { len: 3.3, g, tip: 3.32 };
  },
});

// ---------- foes ----------
function foeMesh(type, r) {
  const g = new THREE.Group(), body = MAT.dark.clone(), shell = MAT.panel2.clone(), eye = new THREE.MeshBasicMaterial({ color: FOE_EYE.clone().multiplyScalar(1.5), toneMapped: false });
  const mats = [body, shell];
  switch (type) {
    case "crawler":
      g.add(box(2 * r, 1.2 * r, 1.4 * r, body, 0, 1.1 * r, 0, 0.25 * r));
      for (const [x, z] of [[-0.6, 0.5], [0.6, 0.5], [-0.6, -0.5], [0.6, -0.5]]) { const l = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6 * r, 6), MAT.metal, x * r, 0.3 * r, z * r); l.rotation.z = x * 0.5; g.add(l); }
      g.add(mesh(new THREE.SphereGeometry(0.13 * r, 12, 8), eye, -0.9 * r, 1.25 * r, 0.4 * r));
      break;
    case "shell":
      for (let i = 0; i < 3; i++) g.add(box((2.3 - i * 0.35) * r, 0.62 * r, (1.8 - i * 0.3) * r, shell, 0, (0.32 + i * 0.6) * r, 0, 0.12 * r));
      g.add(box(0.7 * r, 0.1 * r, 0.06, eye, -0.5 * r, 1.0 * r, 0.9 * r, 0.02));
      break;
    case "mite":
      g.add(mesh(new THREE.SphereGeometry(r, 18, 12), body, 0, r, 0));
      g.add(mesh(new THREE.SphereGeometry(0.2 * r, 10, 8), eye, -0.6 * r, 1.25 * r, 0.6 * r));
      break;
    case "brute":
      g.add(box(2.3 * r, 1.9 * r, 1.7 * r, body, 0, 1.05 * r, 0, 0.45 * r));
      g.add(box(0.5 * r, 0.08 * r, 0.06, eye, -0.7 * r, 1.4 * r, 0.86 * r, 0.02));
      break;
    case "bulwark": {
      g.add(box(1.7 * r, 2.0 * r, 1.3 * r, body, 0, 1.0 * r, 0, 0.15 * r));
      const sh = box(0.18 * r, 2.3 * r, 1.8 * r, shell, -1.15 * r, 1.15 * r, 0, 0.06 * r); g.add(sh); g.userData.shield = sh;
      g.add(box(0.06, 1.6 * r, 0.06, eye, -1.26 * r, 1.15 * r, 0.6 * r, 0.01));
      break;
    }
    case "warden":
      g.add(box(2.0 * r, 2.3 * r, 1.4 * r, shell, 0, 1.15 * r, 0, 0.18 * r));
      g.add(box(2.06 * r, 0.16 * r, 1.46 * r, body, 0, 0.4 * r, 0, 0.04 * r));
      g.add(box(1.4 * r, 0.5 * r, 0.1, MAT.frost, -0.1 * r, 1.7 * r, 0.72 * r, 0.04));
      g.add(ring(0.24 * r, 0.04 * r, eye, -0.45 * r, 1.7 * r, 0.74 * r, "z"));
      break;
  }
  return { g, mats };
}

// A small studio for reflections: a white room with a few soft boxes.
function studioEnv(renderer) {
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.BoxGeometry(20, 10, 20), new THREE.MeshBasicMaterial({ color: 0x8a8d92, side: THREE.BackSide })));
  const soft = (w, h, x, y, z, ry, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.y = ry; m.lookAt(0, 0, 0); sc.add(m); };
  soft(8, 3, 0, 4.9, 0, 0, 1.7); soft(4, 6, -9.5, 1, 2, 0, 1.3); soft(4, 6, 9.5, 1, -2, 0, 1.0); soft(10, 2, 0, -1, 9.5, 0, 0.7);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(sc, 0.03).texture;
  pm.dispose();
  return tex;
}

// ---------- quality ----------
// "high": ambient occlusion, depth of field at the bench, a sharper reflection probe and shadows, up to
// 1.75x pixels. "low": none of the costly passes, 1x pixels. ?q=low|high wins, then the saved choice.
const QKEY = "dash.forge.quality";
export function getQuality() {
  const q = new URLSearchParams(location.search).get("q");
  if (q === "low" || q === "high") return q;
  try { return localStorage.getItem(QKEY) === "low" ? "low" : "high"; } catch { return "high"; }
}

// ---------- the studio ----------
// tools/build_forge_studio.py bakes the room's light (the low sun through the left window, the
// overhead light box and their bounce) into studio.png, stored as sqrt(value / RANGE). The room is
// drawn unlit with that light; the weapon and foes stay live and cast their shadows onto it.
const STUDIO_RANGE = 4.0; // must match build_forge_studio.py
const STUDIO_GAIN = 0.85;
const ROOM_MAX = 1.0; // the room is clamped under the bloom threshold, so only the weapon's lights glow
function loadStudio(scene, onReady) {
  if (new URLSearchParams(location.search).get("room") === "0") return;
  const base = new URL("./models/", import.meta.url).href;
  Promise.all([new GLTFLoader().loadAsync(base + "studio.glb"), new THREE.TextureLoader().loadAsync(base + "studio.png")]).then(([gl, lm]) => {
    lm.flipY = false; lm.colorSpace = THREE.NoColorSpace; lm.channel = 0; lm.anisotropy = 4;
    const made = new Map();
    const bake = (m) => {
      if (made.has(m)) return made.get(m);
      let b;
      if (/^LightBox/.test(m.name)) b = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.98, 0.95) });
      else if (/^WindowGlass/.test(m.name)) b = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false });
      else {
        b = new THREE.MeshBasicMaterial({ color: m.color, lightMap: lm });
        b.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace(/reflectedLight\.indirectDiffuse \+= lightMapTexel\.rgb \* lightMapIntensity \* RECIPROCAL_PI;/,
            `reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapTexel.rgb * ${(STUDIO_RANGE * STUDIO_GAIN).toFixed(2)};`)
            .replace("#include <tonemapping_fragment>", `gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(${ROOM_MAX.toFixed(2)}));\n#include <tonemapping_fragment>`);
        };
      }
      b.name = m.name; made.set(m, b); return b;
    };
    gl.scene.traverse((o) => { if (o.isMesh) { o.material = Array.isArray(o.material) ? o.material.map(bake) : bake(o.material); o.receiveShadow = false; o.castShadow = false; } });
    onReady(gl.scene);
  }).catch(() => { /* no baked room yet: the plain floor stays */ });
}

// ---------- the arena ----------
export function createArena(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 30, 60);
  scene.environment = studioEnv(renderer);
  scene.environmentIntensity = 0.55;

  const cam = new THREE.PerspectiveCamera(30, 2, 0.5, 120);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9ccd2, 0.45));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(-4, 12, 7); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 8, bottom: -6, near: 1, far: 40 });
  scene.add(sun);
  // What the reflection probe sees besides the arena: the studio's light box overhead and the long window
  // on the left, as bright panels on layer 1 (the main camera never draws them).
  const PROBE = 1;
  for (const [w, h, x, y, z, k] of [[20, 10, 0, 9, 1, 2.2], [16, 4.3, -22, 3, 1, 1.6], [44, 9, 0, 4.5, -9, 0.55], [44, 9, 0, 4.5, 28, 0.6]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.98, 0.95).multiplyScalar(k), side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, y, z); if (y === 9) m.rotation.x = Math.PI / 2; else if (x === -22) m.rotation.y = Math.PI / 2;
    m.layers.set(PROBE); scene.add(m);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0xe1e3e6, roughness: 0.6, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const benchBox = new THREE.Box3();
  let studioRoom = null, catcherM = null, darkFloor = null, darkOn = false;
  { // a dark stage for frames, as in the lineup render: a black backdrop and a pool of light on the floor
    const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, "rgba(120,124,132,1)"); gr.addColorStop(0.55, "rgba(40,42,46,1)"); gr.addColorStop(1, "rgba(8,9,11,1)"); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    darkFloor = new THREE.Mesh(new THREE.CircleGeometry(16, 48), new THREE.MeshBasicMaterial({ map: tex })); darkFloor.rotation.x = -Math.PI / 2; darkFloor.position.y = 0.005; darkFloor.visible = false; scene.add(darkFloor);
  }
  const probePanels = scene.children.filter((o) => o.layers.mask === 1 << PROBE);
  loadStudio(scene, (room) => { // the baked studio replaces the plain floor, the fog and the stand-in light panels
    scene.add(room); studioRoom = room;
    ground.visible = false; probePanels.forEach((m) => { m.visible = false; });
    scene.fog = null; scene.background = new THREE.Color(0xdfe8f2); // the sky outside the window
    const catcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ opacity: 0.35 })); // live shadows of the weapon and foes on the baked floor
    catcher.rotation.x = -Math.PI / 2; catcher.position.y = 0.012; catcher.receiveShadow = true; scene.add(catcher); catcherM = catcher;
    scene.environmentIntensity = 0.38; // the probe now sees a bright white room
    probeDirty = true; studio = true;
  });

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, cam));
  let quality = getQuality();
  const gtao = new GTAOPass(scene, cam, 512, 512); // contact shadows where parts meet and under foes
  gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.5, thickness: 1, scale: 1 });
  gtao.blendIntensity = 0.85;
  composer.addPass(gtao);
  const bokeh = new BokehPass(scene, cam, { focus: 18, aperture: 0.0005, maxblur: 0.004 }); // the bench only: the room softens behind the weapon
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 128), 0.75, 0.35, 1.25); // threshold above 1 (the room is clamped to 1): only the blue lights bloom
  composer.addPass(bloom);
  composer.addPass(bokeh); // after bloom: its buffer is 8-bit, so it would clip the lights before they bloom
  composer.addPass(new OutputPass());
  // Live reflections: a cube camera at the weapon renders the arena (and the light panels above) whenever
  // the weapon or the quality changes, prefiltered into the scene's environment. Never every frame.
  const pmrem = new THREE.PMREMGenerator(renderer);
  let cubeRT = null, cubeCam = null, envRT = null, probeDirty = true, studio = false;
  function probe() {
    const size = quality === "high" ? 256 : 64;
    if (!cubeRT || cubeRT.width !== size) {
      cubeRT?.dispose(); cubeRT = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
      cubeCam = new THREE.CubeCamera(0.3, 80, cubeRT); cubeCam.layers.enable(PROBE); scene.add(cubeCam);
    }
    root.updateMatrixWorld(true);
    cubeCam.position.copy(new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3()));
    const was = root.visible; root.visible = false; const fog = scene.fog; scene.fog = null;
    cubeCam.update(renderer, scene);
    root.visible = was; scene.fog = fog;
    const next = pmrem.fromCubemap(cubeRT.texture);
    envRT?.dispose(); envRT = next;
    scene.environment = envRT.texture;
    probeDirty = false;
  }
  function applyQuality() {
    const hi = quality === "high";
    gtao.enabled = hi; bokeh.enabled = false;
    sun.shadow.mapSize.set(hi ? 2048 : 1024, hi ? 2048 : 1024); sun.shadow.map?.dispose(); sun.shadow.map = null;
    probeDirty = true;
    if (W > 1) resize(W, H, lastDpr);
  }

  // weapon
  const light = new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(2.6), toneMapped: false });
  const glow = new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(8), toneMapped: false }); // the models' lights: bright enough to bloom, pulsing with each hit
  // One light per overclock tier: ×100 burns as bright as the lights always have; each tier below
  // it is dimmer (less bloom), so the glow builds up stack by stack. Index 0: not overclocked.
  const GLOW_T = [0.32, 0.42, 0.55, 0.7, 0.85, 1, 1]; // ×100 and ×1000 share the full glow
  const glows = GLOW_T.map((k, i) => (k === 1 ? glow : new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(8 * k), toneMapped: false })));
  const markMat = new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(1.4), toneMapped: false, transparent: true, opacity: 0.55, depthWrite: false });
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); scene.add(root);
  let echo = null; // a frosted copy of the weapon that fights beside it (Ottilie)
  let wkey = "", parts = { spins: [], rotors: [], floats: [], tip: new THREE.Object3D(), tip2: new THREE.Object3D(), size: new THREE.Vector3(1, 1, 1), center: new THREE.Vector3() }, markers = [], slots = [], ghostHolders = [];
  const withoutGhosts = (f) => { const ps = ghostHolders.map((g) => g.parent); ghostHolders.forEach((g, i) => ps[i]?.remove(g)); const r = f(); ghostHolders.forEach((g, i) => ps[i]?.add(g)); return r; };
  // the gun's beam: a hot core inside a soft sheath, a flash at the muzzle and one where it lands,
  // and a light at the muzzle that throws blue onto the weapon while it fires
  const tracer = new THREE.Group();
  const beamCore = mesh(along(new THREE.CylinderGeometry(0.045, 0.045, 1, 8)), new THREE.MeshBasicMaterial({ color: BLUE.clone().lerp(new THREE.Color(1, 1, 1), 0.35).multiplyScalar(14), toneMapped: false, transparent: true, depthWrite: false }));
  const beamSheath = mesh(along(new THREE.CylinderGeometry(0.13, 0.13, 1, 12, 1, true)), new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(2.2), toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  for (const b of [beamCore, beamSheath]) { b.castShadow = false; b.receiveShadow = false; tracer.add(b); }
  tracer.visible = false; scene.add(tracer);
  const flashTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const x = c.getContext("2d"), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,0.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  })();
  const flash = (k, w) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: BLUE.clone().lerp(new THREE.Color(1, 1, 1), w).multiplyScalar(k), toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); sp.visible = false; scene.add(sp); return sp; };
  const muzzle = flash(4, 0.3), impact = flash(2.5, 0.08);
  const muzzleLight = new THREE.PointLight(BLUE, 0, 6, 1.6); scene.add(muzzleLight); // always present (intensity 0 when idle), so no shader rebuilds
  const hideAO = gtao._overrideVisibility.bind(gtao); // the beam and flashes are light, not surfaces: keep them out of the occlusion pass
  gtao._overrideVisibility = () => { hideAO(); for (const x of [tracer, muzzle, impact]) if (x.visible) { x.visible = false; gtao._visibilityCache.push(x); } };
  let laserEdge = null, rails = null;
  // Where each hybrid model's gun fires from, in model units (x from its start socket, height); null: its tip.
  const MUZZLE = { gunblade: [3.51, 0.45], breacher: [2.41, 0], laser: null, bayonet: null, railspear: null };
  const RAIL = { dx: 1.5, dz: 0.24, tip: 0.55 }; // the railspear's Transform; must match hybrids.py RAIL_DX/DZ, TIP_DX
  let lastShots = 0, lastAlt = 0, muzzleAt = 0, lastShotT = -1, heat = 0, spool = 0, ratchetGo = 0;

  function disposeTree(o) { o.traverse((m) => { if (m.geometry && !m.userData.shared) m.geometry.dispose(); }); }
  loadModels(() => { wkey = ""; extCache.clear(); }); // a part measured before its model or the kit's bone lengths arrived is measured again
  const makePart = (id) => (FRAME[id.split(":")[0]] ? framePart(id) : HEAD[id] ? HEAD[id](light) : GRIP_LEN[id] ? grip(id, light) : CORE[id](light));
  // Frame parts, blockout shapes until the phase 4 models: at M, scaled with their size. A ring and a deck
  // have their origin at the middle of their top face; a strut runs along x from 0 to len; a foot hangs below 0.
  const FR = { ring: { r: 0.62, h: 0.24 }, deck: { w: 2.4, d: 3.6, h: 0.32 }, strut: 1.25 };
  function framePart(id) {
    const g = new THREE.Group();
    const [base, st] = id.split(":"); id = base; // "strut:shin": a strut drawn as the figure's shin (core STYLES)
    const fm = KIT_FRAME && id !== "deck" ? FRAMEMODELS.get(st ? id + "_" + st : id) || FRAMEMODELS.get(id) || FRAMEMODELS.get({ strut: "strut_thigh", joint: "joint_knee" }[id]) : null; // a kit part: the figure's own model (?kit=1 while its sockets are being fitted)
    if (fm) { const m = fm.clone(true); frameSkin(m, light); g.add(m); return { g, len: id === "strut" ? FINFO?.bones?.[st || "thigh"] ?? FR.strut : 0 }; } // a strut is as long as the figure's bone; an actuator sits on its pivot
    if (id === "ring") { // a slewing ring: the flywheel model laid flat as the turntable (as in the renders), else a dark race under a white turntable
      const { r, h } = FR.ring;
      const fe = KIT_FRAME && MODELS.has("flywheel_1") ? extOf("flywheel", 1) : null;
      const fw = fe ? realPart("flywheel", 1, fe, light, 0, false, 1) : null;
      if (fw) {
        const bb = new THREE.Box3().setFromObject(fw), R = Math.max(bb.max.y, -bb.min.y, bb.max.z, -bb.min.z), k = r * 1.15 / R, cx = (bb.min.x + bb.max.x) / 2;
        const pivot = new THREE.Group(); pivot.add(fw); fw.position.x = -cx; pivot.rotation.z = Math.PI / 2; pivot.scale.setScalar(k); pivot.position.y = -h * 0.3;
        g.add(pivot);
        return { g, len: 0 };
      }
      g.add(mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.1, h * 0.45, 40), MAT.dark, 0, -h * 0.78, 0));
      g.add(mesh(new THREE.CylinderGeometry(r, r, h * 0.55, 40), MAT.panel, 0, -h * 0.28, 0));
      g.add(ring(r * 1.03, 0.022, light, 0, -h * 0.55, 0, "y"));
      g.add(box(r * 0.9, 0.1, r * 0.5, MAT.metal, -r * 0.25, 0.04, 0, 0.03)); // the saddle the weapon sits in
      return { g, len: 0 };
    }
    if (id === "deck") { // a flat platform: white top, dark under-tray, a light line down each side
      const { w, d, h } = KIT_FRAME ? KIT_DECK : FR.deck;
      const hub = KIT_FRAME ? FRAMEMODELS.get("deck") : null; // the kit's pelvis alone, true size, top face at the origin: no slab on it
      if (hub) { const m = hub.clone(true); m.scale.setScalar(DECK_K); frameSkin(m, light); g.add(m); return { g, len: 0 }; } // a body big enough to carry the spine
      g.add(box(w, h * 0.6, d, MAT.panel, 0, -h * 0.3, 0, 0.08));
      g.add(box(w * 0.92, h * 0.4, d * 0.92, MAT.dark, 0, -h * 0.8, 0, 0.05));
      for (const z of [-1, 1]) g.add(box(w * 0.7, 0.03, 0.03, light, 0, -h * 0.3, z * (d / 2 + 0.005), 0.01));
      g.add(box(w * 0.3, h * 0.25, d * 0.3, MAT.metal, 0, -h * 1.05, 0, 0.04)); // the reactor's housing underneath
      return { g, len: 0 };
    }
    if (id === "torso") { // a torso shell stood on a mount: a dark waist, a white chest with a light band, a reactor housing at the back
      g.add(box(0.8, 0.5, 0.9, MAT.dark, 0, 0.25, 0, 0.05));
      g.add(box(0.95, 0.95, 1.5, MAT.panel, 0, 0.95, 0, 0.1));
      g.add(box(0.5, 0.5, 0.9, MAT.metal, -0.62, 0.95, 0, 0.04));
      g.add(box(0.02, 0.05, 1.2, light, 0.48, 1.15, 0, 0.005));
      g.add(mesh(new THREE.SphereGeometry(0.16, 16, 12), MAT.frost, 0.1, 1.55, 0)); // a head-like sensor bulb
      return { g, len: 0 };
    }
    if (id === "head") { // a head on a short neck: a dark collar, a frosted dome, a light visor band
      g.add(mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.22, 12), MAT.dark, 0, 0.11, 0));
      g.add(mesh(new THREE.SphereGeometry(0.3, 20, 14), MAT.panel, 0, 0.42, 0));
      g.add(box(0.12, 0.07, 0.4, light, 0.26, 0.45, 0, 0.01));
      return { g, len: 0 };
    }
    if (id === "strut") { // a plain leg segment: a satin tube between two dark collars
      const L = FR.strut;
      g.add(cyl(0.075, L, MAT.satin, L / 2));
      g.add(cyl(0.12, 0.14, MAT.dark, 0.07)); g.add(cyl(0.12, 0.14, MAT.dark, L - 0.07));
      return { g, len: L };
    }
    if (id === "joint") { // an actuator: a dark barrel across the leg with a light band, a small guard on top
      const J = 0.3;
      g.add(cyl(0.16, J, MAT.dark, J / 2)); g.add(cyl(0.17, 0.05, light, J / 2));
      g.add(box(0.2, 0.1, 0.34, MAT.panel, J * 0.35, 0.1, 0, 0.03));
      return { g, len: J };
    }
    g.add(mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.16, 16), MAT.dark, 0, -0.08, 0)); // foot: an ankle and a flat pad
    g.add(mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.08, 24), MAT.panel, 0, -0.2, 0));
    return { g, len: 0 };
  }
  // Where things sit on a frame part, in its own frame (before its size): the weapon or ring a hold
  // socket carries, and where a leg starts and which way it runs (down and out from the middle).
  function frameSock(id, k, turn = 0) {
    if (id === "ring") {
      if (k === "end") return { at: new THREE.Vector3(-FR.ring.r * 0.45, 0.1, 0) };
      const n = +k.slice(3) - 1, a = Math.PI / 2 + n * Math.PI * 2 / 3 + turn * Math.PI / 12, r = FR.ring.r * 0.8; // a ring turns its legs in 15° steps
      return { at: new THREE.Vector3(Math.cos(a) * r, -FR.ring.h, Math.sin(a) * r), out: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)) };
    }
    if (id === "deck") {
      const { w, d, h } = KIT_FRAME ? KIT_DECK : FR.deck;
      if (k.startsWith("side")) { const sz = k === "side1" ? 1 : -1; return { at: new THREE.Vector3(0, -h * 0.4, sz * d * 0.5), out: new THREE.Vector3(0, 0, sz), limb: true }; } // a side: an arm or a boom
      if (k.startsWith("hip") && FINFO) { const D = FINFO.deck, sz = k === "hip1" ? 1 : -1; return { at: new THREE.Vector3(D.hipX, D.hipY, sz * D.hipZ), out: new THREE.Vector3(0, 0, sz), hip: true }; } // the figure's own hips
      if (k === "waist" && FINFO) return { at: new THREE.Vector3(FINFO.deck.waistX, FINFO.deck.waistY, 0), waist: true }; // the chest stands on the pelvis as in the figure
      if (k.startsWith("mount")) return { at: new THREE.Vector3(-w * 0.12, 0, (KIT_FRAME ? [0.75, -0.75, 0.3, -0.3] : [0.16, -0.16, 0.47, -0.47])[+k.slice(5) - 1] * d) }; // on the kit pelvis the first two sit out at its sides, as the twin turrets do in the render // in a row across the deck, all facing the foes
      const n = +k.slice(3) - 1, sx = n < 2 ? 1 : -1, sz = n % 2 ? -1 : 1;
      return { at: new THREE.Vector3(sx * w * 0.4, -h, sz * d * 0.4), out: new THREE.Vector3(sx, 0, sz).normalize() };
    }
    const T = KIT_FRAME && FINFO ? FINFO.torso : null; // the kit chest: shoulders and neck where the figure has them
    if (id === "torso" && k === "neck") return { at: new THREE.Vector3(T?.neckX ?? 0, T ? T.neckY ?? T.h : 1.62, 0) };
    if (id === "torso" && k.startsWith("leg")) { const sz = k === "leg1" ? 1 : -1; return { at: new THREE.Vector3(0, 0, sz * (T ? T.shoulderZ * 0.7 : 0.5)), out: new THREE.Vector3(0, 0, sz) }; } // a hip: the torso stands on its own legs
    if (id === "torso" && k.startsWith("back")) return { at: new THREE.Vector3(T ? -0.25 : -0.3, T ? T.shoulderY * 0.8 : 1.0, (k === "back1" ? 1 : -1) * 0.18) }; // a mount on the back
    if (id === "torso") return { at: new THREE.Vector3(T ? T.shoulderX : 0, T ? T.shoulderY : 1.3, (k === "arm1" ? 1 : -1) * (T ? T.shoulderZ : 0.78)), out: new THREE.Vector3(0, 0, k === "arm1" ? 1 : -1), limb: true }; // a shoulder
    return null;
  }
  const extCache = new Map();
  function extOf(id, mk = 1) { // a module's bounds in its own frame: from its model at this Mark, else the blockout's (thickness included)
    const me = FRAME[id.split(":")[0]] ? null : modelExt(id, mk);
    if (me) return me;
    if (!extCache.has(id)) {
      const p = makePart(id); if (!FRAME[id.split(":")[0]]) p.g.scale.set(1, THICK, THICK); p.g.updateMatrixWorld(true);
      extCache.set(id, { b: new THREE.Box3().setFromObject(p.g), len: p.len }); disposeTree(p.g);
    }
    return extCache.get(id);
  }
  // A module at its size: the same model scaled about its start socket, sockets and all.
  function sizedExt(ext, f) {
    if (f === 1) return ext;
    const sock = {};
    for (const k in ext.sock || {}) sock[k] = ext.sock[k].clone().multiplyScalar(f);
    return { ...ext, b: ext.b.clone().applyMatrix4(new THREE.Matrix4().makeScale(f, f, f)), len: ext.len * f, x0: (ext.x0 || 0) * f, sock };
  }
  const BUTT = { len: 0, f: 1, b: new THREE.Box3(new THREE.Vector3(-0.36, -0.36, -0.36), new THREE.Vector3(0, 0.36, 0.36)) };
  const GAP0 = 0.28, FIELD0 = 0.75, BEND = 0.012;
  const DIR = { top: [0, 1, 0], bottom: [0, -1, 0], near: [0, 0, 1], far: [0, 0, -1], field: [0, 0.6, 0.8] };
  // Where a child sits in its parent's frame.
  const OPP = { top: "bottom", bottom: "top", near: "far", far: "near" };
  function seat(par, k, ext, onMain, jl = 0.46, bend = BEND, f = 1) {
    if (k === "end") return { pos: new THREE.Vector3(par.len + (par === BUTT ? 0 : jl), 0, 0), bend: onMain ? bend : 0 };
    const ps = par.sock?.[k], cs = ext.sock?.[OPP[k]], GAP = GAP0 * Math.min(f, par.f || 1), FIELD = FIELD0 * Math.min(f, par.f || 1);
    if (ps && cs && k !== "field") { // socket to socket: the child's facing surface sits GAP out from the parent's
      const [dx, dy, dz] = DIR[k];
      return { pos: new THREE.Vector3(ps.x - cs.x, ps.y + dy * GAP - cs.y, ps.z + dz * GAP - cs.z), bend: 0 };
    }
    const pb = par.b, cb = ext.b, x = par.len / 2 - ext.len / 2, pos = new THREE.Vector3(x, 0, 0);
    if (k === "top") pos.y = pb.max.y + GAP - cb.min.y;
    if (k === "bottom") pos.y = pb.min.y - GAP - cb.max.y;
    if (k === "near") pos.z = pb.max.z + GAP - cb.min.z;
    if (k === "far") pos.z = pb.min.z - GAP - cb.max.z;
    if (k === "field") { pos.y = (pb.max.y + FIELD - cb.min.y) * 0.6; pos.z = (pb.max.z + FIELD - cb.min.z) * 0.8; }
    return { pos, bend: 0 };
  }
  function neck(holder, par, k, on, f = 1) { // the physical link from the parent's surface out to the child
    const [dx, dy, dz] = DIR[k], ps = par.sock?.[k], x = ps ? ps.x : par.len / 2, nf = Math.min(f, par.f || 1), GAP = GAP0 * nf;
    const surf = ps ? Math.abs(dy ? ps.y : ps.z) : dy > 0 ? par.b.max.y : dy < 0 ? -par.b.min.y : dz > 0 ? par.b.max.z : -par.b.min.z;
    if (k === "field") { // emitter ring on the parent, field rings towards the floating module
      const e = ring(0.2, 0.03, light, x, par.b.max.y * 0.6, par.b.max.z * 0.8, "z"); e.lookAt(new THREE.Vector3(x, 10, 13)); holder.add(e);
      for (let i = 1; i <= 2; i++) { const r = ring(0.14 + i * 0.05, 0.012, light, x, (par.b.max.y + i * 0.22) * 0.6, (par.b.max.z + i * 0.22) * 0.8, "z"); r.lookAt(new THREE.Vector3(x, 10, 13)); holder.add(r); }
      return;
    }
    const n = mesh(new THREE.CylinderGeometry(0.08 * nf, 0.08 * nf, GAP + 0.1 * nf, 12), MAT.metal);
    const c = box(0.3 * nf, 0.3 * nf, 0.3 * nf, MAT.metal, 0, 0, 0, 0.05);
    if (dy) { n.position.set(x, dy * (surf + GAP / 2), 0); c.position.set(x, dy * surf, 0); }
    else { n.rotation.x = Math.PI / 2; n.position.set(x, 0, dz * (surf + GAP / 2)); c.position.set(x, 0, dz * surf); }
    holder.add(n, c);
    if (on) { const r = ring(0.2 * nf, 0.03, light, 0, 0, 0, dy ? "y" : "z"); r.position.copy(n.position); holder.add(r); }
  }

  // A child on a frame part: { pos, q } in the parent's frame, and fq, the way its legs run (so a foot can sit flat).
  const X = new THREE.Vector3(1, 0, 0), DOWN = new THREE.Vector3(0, -1, 0);
  function frameSeat(pid, cid, par, k, ext, f, armed = true, cr = 0) {
    const pf = par.f || 1, fq = par.fq || new THREE.Quaternion();
    if (!FRAME[pid] && MODULE_HUBS[pid]) { // a weapon module as a hub (the strider's render): legs out of its sides, thighs up and out like a spider's; arms up and forward; a tail up and back
      const R = Math.max(par.b.max.y, -par.b.min.y, par.b.max.z, -par.b.min.z), cx = par.len / 2, n = +k.replace("leg", "");
      if (!Number.isNaN(n) && k.startsWith("leg")) {
        const sd = n % 2 ? 1 : -1, fore = n > 2 ? 0.55 : -0.55; // leg1/leg2 reach back, leg3/leg4 forward
        const d = new THREE.Vector3(fore, Math.sin(THREE.MathUtils.degToRad(28)), sd * Math.cos(THREE.MathUtils.degToRad(28))).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(X, d);
        return { pos: new THREE.Vector3(cx, 0, sd * R * 0.85), q, fq: q.clone(), leg: true };
      }
      if (k === "top") { const q = new THREE.Quaternion().setFromUnitVectors(X, new THREE.Vector3(-0.42, 0.91, 0).normalize()); return { pos: new THREE.Vector3(cx, R * 0.9, 0), q, fq: q.clone(), arm: true }; }
      const sd = k === "far" ? -1 : 1, q = new THREE.Quaternion().setFromUnitVectors(X, new THREE.Vector3(0.35, 0.9, sd * 0.3).normalize());
      return { pos: new THREE.Vector3(cx, 0, sd * R * 0.9), q, fq: q.clone(), arm: true };
    }
    if (pid === "strut" || pid === "joint") { // along the leg: another strut carries on, a foot turns flat to the floor
      if (pid === "joint" && cid === "strut" && par.leg) { // a knee: the lower leg bends down, so a leg splays out and then drops, like the render's spider legs
        const dir = X.clone().applyQuaternion(fq), nd = dir.multiplyScalar(0.8).add(DOWN.clone().multiplyScalar(1.3)).normalize().applyQuaternion(fq.clone().invert());
        const q = new THREE.Quaternion().setFromUnitVectors(X, nd);
        return { pos: new THREE.Vector3(par.len, 0, 0), q, fq: fq.clone().multiply(q) };
      }
      if (pid === "joint" && cid === "strut" && par.arm && armed) { // an elbow: the forearm folds forward and down, as the renders hold their weapons
        const out = X.clone().applyQuaternion(fq); out.x = 0; out.y = 0; // keep a little of the arm's sideways lean
        const nd = new THREE.Vector3(0.72, -0.68, 0).add(out.multiplyScalar(0.1)).normalize().applyQuaternion(fq.clone().invert());
        const q = new THREE.Quaternion().setFromUnitVectors(X, nd);
        return { pos: new THREE.Vector3(par.len, 0, 0), q, fq: fq.clone().multiply(q) };
      }
      const flat = cid === "foot" || !FRAME[cid]; // a foot lies flat; an arm's weapon turns back to face the foes
      const q = flat ? fq.clone().invert() : new THREE.Quaternion();
      return { pos: new THREE.Vector3(par.len, 0, 0), q, fq: flat ? new THREE.Quaternion() : fq.clone() };
    }
    const s = frameSock(pid, k, par.r || 0); if (!s) return null;
    const at = s.at.clone().multiplyScalar(pf), hq = fq, W = (v) => v.clone().applyQuaternion(hq);
    const aim = (d, extra) => { const q = new THREE.Quaternion().setFromUnitVectors(X, d.clone().normalize().applyQuaternion(hq.clone().invert())); return { pos: at, q, fq: hq.clone().multiply(q), ...extra }; }; // limbs aim in the world, however the hub is turned (a torso lying flat still hangs its arms down)
    if (s.out && s.limb) return aim(pid === "torso" ? W(s.out).multiplyScalar(0.15).add(DOWN) : W(s.out).add(new THREE.Vector3(0, -0.45, 0)), { arm: pid === "torso" }); // a torso's arms hang at its sides; a deck's booms reach out
    if (s.hip) return aim(DOWN, { leg: true }); // a hip: the leg hangs straight down
    if (s.out) { // a leg socket: down and a little out
      if (cid === "foot") return { pos: at, q: hq.clone().invert(), fq: new THREE.Quaternion() };
      return aim(W(s.out).multiplyScalar(pid === "deck" || pid === "ring" ? 1.1 : 0.45).add(DOWN), { leg: true }); // a deck or ring splays its legs wide, like the render
    }
    if (s.waist || cid === "torso") { // a chest on the pelvis or a mount; turned (↻) it tips forward to lie flat, bust down, as the gunship's does
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -cr * Math.PI / 12);
      return { pos: s.waist ? at : at.add(new THREE.Vector3(0, 0.02, 0)), q, fq: hq.clone().multiply(q), waist: s.waist };
    }
    if (cid === "head") return { pos: at, q: new THREE.Quaternion() }; // the head on the neck, as on the figure
    if (cid === "ring") return { pos: at.add(new THREE.Vector3(0, FR.ring.h * f, 0)), q: new THREE.Quaternion() }; // a ring on a deck: its turntable on top
    const lift = 0.16 * Math.min(pf, f); // a weapon: on a short post, its underside clear of the top, aimed at the foes whichever way its hub is turned
    return { pos: at.add(new THREE.Vector3(0, lift - ext.b.min.y * (KIT_FRAME ? WEAPON_ON_FRAME : 1), 0)), q: hq.clone().invert(), fq: new THREE.Quaternion(), post: lift, at: s.at.clone().multiplyScalar(pf) };
  }

  // The joints an active link runs through: a child's joint when its parent is in the same link.
  function linkJoints(build, only) {
    const out = new Set();
    synergies(build).forEach((x, n) => {
      if (x.rule.cost || (only != null && n !== only)) return; // costs don't light up
      const ms = new Set(x.members);
      for (const i of x.members) if (ms.size === 1 || ms.has(build[i].p)) out.add(i);
    });
    return out;
  }
  function buildWeapon(build, peak, held, hl, oc = {}, heldZ = "M", scan = null, ghostI = []) {
    // A gentle droop: each spine joint tilts up to 6 degrees, more for a heavy, tip-heavy weapon; spears run nearly straight.
    const W = hasFrame(build) ? weaponsOf(build) : null;
    const ph = W ? (W[0] ? physics(W[0].sub) : null) : build.length ? physics(build) : null, hd = build.find((m) => HEADS[m.id]);
    const droop = ph ? -THREE.MathUtils.degToRad(6) * THREE.MathUtils.clamp((ph.balance - 0.3) / 0.5, 0, 1) * Math.min(1, ph.mass / 12) * (hd && baseOf(hd.id) === "point" ? 0.3 : 1) : 0;
    const lit = held ? new Set() : linkJoints(build, hl);
    disposeTree(body); body.clear(); markers = [];
    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1); body.position.set(0, 0, 0);
    laserEdge = null;
    const spins = [], rotors = [], floats = [], nodes = new Map(), boxes = [], tips = [];
    const main = new Set(W ? W.flatMap((w) => mainChain(w.sub).map((j) => w.idx[j])) : mainChain(build)); // each weapon's own spine
    const butt = new THREE.Group(); body.add(butt);
    if (!build.some((m) => m.p < 0 && FRAME[m.id])) { butt.add(box(0.4, 0.5, 0.5, MAT.dark, -0.14, 0, 0, 0.1)); butt.add(box(0.05, 0.05, 0.03, light, -0.14, 0, 0.26, 0.01)); } // a grip end, unless it stands on a frame
    nodes.set(-1, { holder: butt, ...BUTT });
    const tip = new THREE.Object3D(), tip2 = new THREE.Object3D(); butt.add(tip); butt.add(tip2);
    const fu = fusionOf(build), hyb = fu && MODELS.has(fu.id + "_1") ? fu.id : null, hi = build.findIndex((m) => HEADS[m.id]);
    rails = null;
    const pending = build.map((m, i) => i);
    const armedSet = new Set(); // limb parts with a weapon further down: their elbows bend to hold it
    build.forEach((m, i) => { if (FRAME[m.id]) return; for (let j = m.p, g = 0; j >= 0 && g < 60; j = build[j].p, g++) armedSet.add(j); });
    for (let guard = 0; pending.length && guard < 200; guard++) { // parents before children
      const j = pending.findIndex((i) => nodes.has(build[i].p));
      if (j < 0) break;
      const i = pending.splice(j, 1)[0], m = build[i], par = nodes.get(m.p);
      if (hyb && HEADS[m.id] && HEADS[build[m.p]?.id]) continue; // fused: the second head is part of the hybrid model
      const f = SIZES[sizeOf(m)].scale, vid = hyb && i === hi ? hyb : STYLES[m.id] ? m.id + ":" + styleOf(build, i) : m.id, ext = sizedExt(extOf(vid, markOf(m.lvl || 0)), f); // two fused heads draw as one hybrid head
      const jf = Math.min(f, par.f || 1), pid = build[m.p]?.id, onFrame = !!FRAME[pid] || (!!MODULE_HUBS[pid] && !!FRAME[m.id]), isFrame = !!FRAME[m.id];
      let jl = 0.46 * jf;
      if (onFrame) {} // frame sockets need no joint: legs and posts are drawn by frameSeat's caller
      else if (m.k === "end" && m.p >= 0) {
        const rj = ext.model && par.model ? realJoint(pickJoint(build[m.p].id, m.id, i), Math.min(radiusOf(par.b), radiusOf(ext.b)) * 0.8, glows[0], ocTier(oc?.[m.id]) >= 6 || ocTier(oc?.[build[m.p].id]) >= 6, jf) : null;
        if (rj) { rj.g.position.x = par.len; par.holder.add(rj.g); jl = rj.len; }
        else { const b = bellows(); b.g.position.x = par.len; b.g.scale.set(jf, THICK * jf, THICK * jf); par.holder.add(b.g); }
        if (lit.has(i)) par.holder.add(ring(Math.max(0.3 * jf, Math.min(radiusOf(par.b), radiusOf(ext.b))), 0.03, light, par.len + jl / 2)); // a lit band: a link runs through this joint
      } else if (m.k !== "end") neck(par.holder, par, m.k, lit.has(i), f);
      const fs = onFrame ? frameSeat(pid, m.id, par, m.k, ext, f, armedSet.has(i), m.r || 0) : null;
      const st = fs || seat(par, m.k, ext, main.has(i), jl, ext.model ? droop : BEND, f);
      const holder = new THREE.Group(); holder.position.copy(st.pos); holder.rotation.z = st.bend || 0;
      if (fs?.q) holder.quaternion.copy(fs.q);
      const mir = fs && pid !== "strut" && pid !== "joint" && Math.abs(fs.pos.z) > 0.01 ? fs.pos.z > 0 : !!par.mir; // the kit's limbs are its left side: a limb on the other side (+z) is mirrored, cables and all
      if (fs?.waist && FRAMEMODELS.has("joint_waist")) { const w = FRAMEMODELS.get("joint_waist").clone(true); frameSkin(w, glows[0]); w.scale.setScalar(par.f || 1); w.position.set(FINFO.deck.waistJX * (par.f || 1), FINFO.deck.waistJY * (par.f || 1), 0); w.quaternion.setFromUnitVectors(X, new THREE.Vector3(0, 1, 0)); par.holder.add(w); } // the waist actuator between pelvis and chest
      if (KIT_FRAME && W && !isFrame && (onFrame || pid === "strut" || pid === "joint" || m.p < 0)) holder.scale.setScalar(m.p < 0 ? SPINE_ON_FRAME : WEAPON_ON_FRAME); // weapons sized to the figure, as in the renders (0.62 of the module size), a spine body too
      else if (KIT_FRAME && W && isFrame && m.p >= 0 && !FRAME[pid]) holder.scale.setScalar(1 / SPINE_ON_FRAME); // legs and arms off a spine body keep their own size
      if (fs?.post) { const w = Math.min(0.34 * f, ext.len * 0.5) * (KIT_FRAME ? WEAPON_ON_FRAME / 0.62 : 1), post = box(w, fs.post + 0.04, w, MAT.metal, fs.at.x + Math.min(ext.len * 0.5 * (KIT_FRAME ? WEAPON_ON_FRAME : 1), 0.5 * f), fs.at.y + fs.post / 2, fs.at.z, 0.03); par.holder.add(post); }
      if (m.r && m.k !== "end" && !onFrame) { // spun on its socket in 15 degree steps, about the axis out of the parent through the attach point
        const [dx, dy, dz] = DIR[m.k], axis = new THREE.Vector3(dx, dy, dz).normalize(), q = new THREE.Quaternion().setFromAxisAngle(axis, m.r * Math.PI / 12);
        const a = st.pos.clone().add(ext.sock?.[OPP[m.k]] || ext.b.getCenter(new THREE.Vector3()));
        holder.position.copy(a).add(st.pos.clone().sub(a).applyQuaternion(q)); holder.quaternion.copy(q);
      }
      let mount = holder;
      if (m.k === "field") { mount = new THREE.Group(); holder.add(mount); floats.push(mount); }
      par.holder.add(holder);
      const p = makePart(isFrame ? vid : m.id), real = isFrame ? null : realPart(vid, markOf(m.lvl || 0), ext, glows[ocTier(oc[m.id]) >= 6 ? 2 : ocTier(oc[m.id])], oc[m.id] || 0, !!m.evo, f);
      if (real) {
        mount.add(real); disposeTree(p.g);
        real.traverse((c) => {
          if (/_rotor$/.test(c.name)) rotors.push({ o: c, kind: c.name.split("_")[0] === "bayonet" ? "barrel" : c.name.split("_")[0], a: 0 });
          const rp = c.name.match(/_(rail_up|rail_dn|tip|field)$/); if (rp) (rails ||= { k: 0 })[rp[1]] = c;
        });
      }
      else { p.g.scale.set(f, isFrame ? f : THICK * f, isFrame ? f : THICK * f); if (isFrame && mir) p.g.scale.z *= -1; mount.add(p.g); if (p.spin) spins.push(p.spin); }
      if (p.float) floats.push(p.float);
      if (HEADS[m.id] && HEADS[build[m.p]?.id]) { tip2.removeFromParent(); tip2.position.set(p.tip * f, 0, 0); holder.add(tip2); tip2.userData.on = true; } // a hybrid's second head
      else if (HEADS[m.id] && tips.length) { const tp = new THREE.Object3D(); tp.position.set(hyb && ext.model ? ext.len : p.tip * f, 0, 0); holder.add(tp); tips.push(tp); } // another weapon's head on the frame: its own muzzle
      else if (HEADS[m.id]) {
        tips.push(tip); tip.removeFromParent(); tip.position.set(hyb && ext.model ? ext.len : p.tip * f, 0, 0); holder.add(tip);
        if (hyb) { const mz = MUZZLE[hyb]; tip2.removeFromParent(); holder.add(tip2); tip2.position.set(mz ? ext.x0 + mz[0] * K * f : tip.position.x, mz ? mz[1] * K * f : 0, 0); } // where the hybrid's gun fires from
        if (fu?.id === "laser") { // the light blade: a light sheath along it, stretched out by Full beam
          const L = ext.len, ey = hyb ? 0 : ext.b.min.y - 0.03, edge = cap(0.045, L * 1.15, light, L * 0.6, ey, 0); edge.castShadow = false; holder.add(edge);
          const halo = cap(0.14, L * 1.2, new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }), L * 0.6, ey, 0);
          halo.castShadow = false; holder.add(halo); laserEdge = [edge, halo];
        }
        const ticks = Math.min(15, Math.floor(peak / 2)); // a light for every two grades ever reached
        if (!real) for (let t = 0; t < ticks; t++) p.g.add(box(0.06, 0.16, 0.03, light, 0.2 + t * 0.12 + (baseOf(m.id) === "blade" ? 0.9 : 0.4), -0.12, m.id === "weight" ? 0.62 : m.id === "cleaver" ? 0.4 : 0.26, 0.01));
      }
      nodes.set(i, { holder, mount, len: ext.len, b: ext.b, sock: ext.sock, model: !!ext.model, f, fq: fs?.fq || par.fq, leg: fs?.leg ?? par.leg, arm: fs?.arm ?? par.arm, mir, r: m.r || 0 });
    }
    let plan = null;
    if (W && build.some((m) => m.p < 0 && FRAME[m.id])) { // the stance on the floor: the outline of the feet, and where the weight leans
      root.updateMatrixWorld(true);
      const st = stanceOf({ build, perks: {} }, W), CM = 1 / 48; // core works in cm; a strut at M is 60 cm and 1.25 units here
      const feetY = [...nodes].filter(([i]) => i >= 0 && build[i].id === "foot").map(([, n]) => body.worldToLocal(n.holder.getWorldPosition(new THREE.Vector3())).y - 0.24 * n.f);
      if (st && feetY.length && feetY.every(Number.isFinite) && Number.isFinite(st.com.x) && Number.isFinite(st.com.z)) { // (a bad number here once hid the whole model)
        plan = new THREE.Group(); plan.position.y = Math.min(...feetY) + 0.01; body.add(plan);
        const ok = st.braced >= 1, col = new THREE.LineBasicMaterial({ color: ok ? 0x3b6fd8 : 0xc8462c, transparent: true, opacity: 0.8 });
        if (st.hull.length >= 3) plan.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(st.hull.map(([x, z]) => new THREE.Vector3(x * CM, 0, z * CM))), col));
        const fill = new THREE.MeshBasicMaterial({ color: ok ? 0x3b6fd8 : 0xc8462c, transparent: true, opacity: 0.85, depthWrite: false });
        const dot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 24), fill); dot.rotation.x = -Math.PI / 2; dot.position.set(st.com.x * CM, 0.002, st.com.z * CM); plan.add(dot);
        plan.add(ring(0.2, 0.012, fill, st.com.x * CM, 0.002, st.com.z * CM, "y"));
      }
    }
    if (hl != null) { // the hovered link: outline the modules it runs through
      const x = synergies(build)[hl];
      for (const i of x ? x.members : []) {
        const n = nodes.get(i); if (!n) continue;
        const c = n.b.getCenter(new THREE.Vector3()), sz = n.b.getSize(new THREE.Vector3()).addScalar(0.18);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sz.x, sz.y, sz.z)), MAT.ghost); e.position.copy(c); n.mount.add(e);
      }
    }
    const ghosts = new Set([].concat(ghostI).filter((i) => i >= 0 && nodes.has(i))); // the parts being tried (one, or one and its mirrors)
    ghostHolders = [];
    if (ghosts.size) { // see-through blue, and left out of the framing and the floor contact
      const others = new Set([...nodes].filter(([i]) => !ghosts.has(i)).map(([, n]) => n.holder));
      const skin = (o) => { for (const c of o.children) { if (others.has(c)) continue; if (c.isMesh) { c.material = MAT.preview; c.castShadow = c.receiveShadow = false; } if (c.isLight) c.visible = false; skin(c); } };
      for (const i of ghosts) { const g = nodes.get(i).holder; skin(g); ghostHolders.push(g); }
    }
    root.updateMatrixWorld(true);
    const all = withoutGhosts(() => new THREE.Box3().setFromObject(body));
    for (const [i, n] of nodes) if (i >= 0 && !ghosts.has(i)) { const bx = n.b.clone().applyMatrix4(n.holder.matrixWorld).expandByScalar(-0.06); bx.frame = !!FRAME[build[i].id]; boxes.push(bx); }
    if (!build.length) all.set(new THREE.Vector3(-0.4, -0.4, -0.4), new THREE.Vector3(0.4, 0.4, 0.4));
    // open sockets for the module in hand: a glowing marker where it would sit
    if (held) {
      const hf = SIZES[heldZ]?.scale || 1, ext = sizedExt(extOf(held, 1), hf);
      for (const o of openSockets(build, held, heldZ)) {
        const par = nodes.get(o.p); if (!par) continue;
        const pid = build[o.p]?.id, fs = FRAME[pid] ? frameSeat(pid, held, par, o.k, ext, hf) : null;
        const st = fs || seat(par, o.k, ext, o.p === -1 || main.has(o.p), 0.46 * Math.min(hf, par.f || 1), ext.model ? droop : BEND, hf);
        const mat = par.holder.matrixWorld.clone().multiply(new THREE.Matrix4().compose(st.pos, fs?.q || new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, st.bend)), new THREE.Vector3(1, 1, 1)));
        const wb = ext.b.clone().applyMatrix4(mat);
        if (!o.insert && boxes.some((b) => !(b.frame && (FRAME[held] || FRAME[pid])) && b.intersectsBox(wb))) continue; // it would run into another module (frame parts overlap each other, as the figure's shells do)
        const g = new THREE.Group(); g.applyMatrix4(mat);
        const c = ext.b.getCenter(new THREE.Vector3()), sz = ext.b.getSize(new THREE.Vector3());
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sz.x, sz.y, sz.z)), MAT.ghost); e.position.copy(c); e.visible = false; g.add(e);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), markMat); dot.position.copy(c); g.add(dot);
        const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.45, Math.min(sz.y, sz.z) * 0.5), 10, 8), hitMat); hit.position.copy(c); g.add(hit);
        hit.userData.sock = o; hit.userData.dot = dot; hit.userData.edge = e;
        body.add(g); markers.push(hit);
        all.union(wb);
      }
    }
    slots = [];
    if (scan && !held) { // the builder: every open spot that something in the shop fits, one box per spot (the smallest part that fits it)
      const at = new Map();
      for (const id of scan.ids) {
        const hf = SIZES[scan.z]?.scale || 1, ext = sizedExt(extOf(id, 1), hf);
        for (const o of openSockets(build, id, scan.z)) {
          if (o.insert) continue;
          const par = nodes.get(o.p); if (!par) continue;
          const pid = build[o.p]?.id, fs = FRAME[pid] ? frameSeat(pid, id, par, o.k, ext, hf) : null;
          const st = fs || seat(par, o.k, ext, o.p === -1 || main.has(o.p), 0.46 * Math.min(hf, par.f || 1), ext.model ? droop : BEND, hf);
          const mat = par.holder.matrixWorld.clone().multiply(new THREE.Matrix4().compose(st.pos, fs?.q || new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, st.bend)), new THREE.Vector3(1, 1, 1)));
          const wb = ext.b.clone().applyMatrix4(mat);
          if (boxes.some((b) => !(b.frame && (FRAME[id] || FRAME[pid])) && b.intersectsBox(wb))) continue; // a weapon in a hand may touch the arm
          const key = o.p + ":" + o.k, v = wb.getSize(new THREE.Vector3()), vol = v.x * v.y * v.z;
          const cur = at.get(key) || { sock: { p: o.p, k: o.k }, ids: [], vol: Infinity };
          cur.ids.push(id); const rank = FRAME[id] ? 0 : 1; if (rank < (cur.rank ?? 2) || (rank === cur.rank && vol < cur.vol)) Object.assign(cur, { vol, mat, b: ext.b, rank }); at.set(key, cur); // the box shows the smallest frame part that fits, else the smallest module
        }
      }
      for (const sl of at.values()) {
        const g = new THREE.Group(); g.applyMatrix4(sl.mat); const a = new THREE.Object3D(); g.add(a); body.add(g);
        slots.push({ sock: sl.sock, ids: sl.ids, b: sl.b, anchor: a });
        all.union(sl.b.clone().applyMatrix4(sl.mat)); // the view takes in every open spot, so the legs you could fit are on screen
      }
    }
    const halos = []; body.traverse((c) => { if (c.userData.halo) halos.push(c); });
    parts = { spins, rotors, floats, halos, tip, tip2, tips, plan, framed: !!W, minY: all.min.y, size: all.getSize(new THREE.Vector3()), center: all.getCenter(new THREE.Vector3()) };
  }

  // turning the weapon at the bench, and picking sockets
    let yaw = -0.35, pitch = 0.22, drag = null, touched = -1e9, hover = null, onSocket = null;
    let zoom = 1, elev = 0, panX = 0, panY = 0; // bench view: zoom, orbit height (camera tilt) and pan, on top of the turn (yaw)
    function view(cmd) { if (cmd === "in") zoom = Math.min(5, zoom * 1.2); else if (cmd === "out") zoom = Math.max(0.35, zoom / 1.2); else if (cmd === "reset") { zoom = 1; elev = 0; panX = panY = 0; yaw = -0.35; pitch = 0.22; } touched = performance.now(); }
  function pick(x, y) { // the socket marker nearest the pointer on screen, within reach
    let best = null, bd = 30 * 30;
    for (const m of markers) {
      const v = m.getWorldPosition(new THREE.Vector3()), [sx, sy] = screen(v.x, v.y, v.z), d = (sx - x) ** 2 + (sy - y) ** 2;
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  function pointer(type, x, y, now, pan = false) {
    if (type === "down") { drag = { x, y, moved: false, pan }; return; }
    if (type === "wheel") { zoom = Math.max(0.35, Math.min(5, zoom * Math.exp(-y * 0.0015))); touched = now; return; } // y: the wheel's delta
    if (type === "move") {
      if (drag) {
        const dx = x - drag.x, dy = y - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved && drag.pan) { const k = 0.012 / zoom; panX -= dx * k; panY += dy * k; drag.x = x; drag.y = y; touched = now; } // right-drag or shift-drag slides the view
        else if (drag.moved) { yaw += dx * 0.01; pitch = Math.max(-0.6, Math.min(0.6, pitch + dy * 0.005)); elev = Math.max(-0.35, Math.min(1.3, elev + dy * 0.006)); drag.x = x; drag.y = y; touched = now; }
      }
      const h = pick(x, y);
      if (h !== hover) { if (hover) { hover.userData.dot.scale.setScalar(1); hover.userData.edge.visible = false; } hover = h; if (h) { h.userData.dot.scale.setScalar(1.6); h.userData.edge.visible = true; } }
      return h ? "pointer" : drag?.moved ? "grabbing" : "grab";
    }
    if (type === "up") {
      const was = drag; drag = null;
      if (was && !was.moved) { const h = pick(x, y); if (h && onSocket) onSocket(h.userData.sock); }
    }
  }

  // foes
  const foes = new Map(); // view entry -> { wx, r, type }
  // Foes are instanced: one InstancedMesh per part of each foe kind, shared by every foe of that kind.
  // A hit flash brightens that instance's colour; a spent guard scales its shield to nothing.
  const kits = new Map(), CAP = 48, white = new THREE.Color(1, 1, 1), tmpC = new THREE.Color(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  function kitOf(type, r) {
    const key = type + r.toFixed(3);
    if (!kits.has(key)) {
      const { g } = foeMesh(type, r), parts = [];
      g.updateMatrixWorld(true);
      g.traverse((m) => {
        if (!m.isMesh) return;
        const im = new THREE.InstancedMesh(m.geometry, m.material, CAP);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false;
        for (let i = 0; i < CAP; i++) im.setColorAt(i, white);
        im.castShadow = m.material !== MAT.frost; im.receiveShadow = true; im.count = 0;
        im.userData.local = m.matrixWorld.clone(); im.userData.shield = m === g.userData.shield;
        const c = m.material.color; im.userData.flashK = c && (c.r + c.g + c.b) / 3 < 0.2 ? 5 : 0.35; // a dark body needs a lot to read as a flash; a white shell almost none
        scene.add(im); parts.push(im);
      });
      kits.set(key, parts);
    }
    return kits.get(key);
  }
  const fm = new THREE.Matrix4(), fq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.25, 0)), fp = new THREE.Vector3(), fs = new THREE.Vector3(), pm = new THREE.Matrix4();
  function drawFoes(list) { // list: [{ f, bob, fl, guard }]
    for (const parts of kits.values()) for (const im of parts) im.count = 0;
    for (const { f, bob, fl, guard } of list) {
      fp.set(f.wx, bob, 0); fs.set(1 + fl * 0.05, 1 - fl * 0.08, 1); fm.compose(fp, fq, fs);
      for (const im of kitOf(f.type, f.r)) {
        if (im.count >= CAP) continue;
        im.setMatrixAt(im.count, im.userData.shield && !guard ? zero : pm.multiplyMatrices(fm, im.userData.local));
        im.setColorAt(im.count, tmpC.setScalar(1 + fl * im.userData.flashK)); im.count++;
      }
    }
    for (const parts of kits.values()) for (const im of parts) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  }
  const K = 0.034; // foe radius (2D units) -> world units

  let W = 1, H = 1, lastDpr = 1, camZ0 = 12, camY0 = 2.2;
  function resize(w, h, dpr) {
    W = w; H = h; lastDpr = dpr;
    const pr = quality === "high" ? Math.min(1.75, dpr) : 1;
    renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
    composer.setPixelRatio(pr); composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    gtao.setSize(Math.round(w * pr / 2), Math.round(h * pr / 2));
    cam.aspect = w / h;
    // keep about 19 units of floor in view across the width
    const halfW = 8.6, z = halfW / (Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
    camZ0 = Math.max(12, z); camY0 = 2.2 + z * 0.08;
    cam.position.set(0, camY0, camZ0);
    cam.lookAt(0, 1.6, 0);
    if (scene.fog) { scene.fog.near = cam.position.z + 6; scene.fog.far = cam.position.z + 40; }
    cam.updateProjectionMatrix();
  }

  const v3 = new THREE.Vector3();
  function screen(x, y, z) { v3.set(x, y, z).project(cam); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H]; }

  // One frame. o: { phase, L, peak, ghost, view, dt, t, swing, swingDur, tracer, glow, grade, melee }
  function frame(o) {
    const held = o.phase === "build" ? o.held : null;
    const heldZ = held ? o.heldZ || "M" : null;
    const scan = o.phase === "build" && o.scan ? o.scan : null;
    const key = JSON.stringify([o.build.map((m) => [m.id, m.p, m.k, markOf(m.lvl || 0), ocTier((o.oc || {})[m.id]), m.r || 0, !!m.evo, sizeOf(m), m.v || ""]), Math.min(15, Math.floor(o.peak / 2)), held, heldZ, o.hl ?? null, MODELS.size, FRAMEMODELS.size, scan, o.ghostI ?? []]);
    if (key !== wkey) { wkey = key; if (echo) { root.remove(echo); echo = null; } buildWeapon(o.build, o.peak, held, o.hl ?? null, o.oc, heldZ || "M", scan, o.ghostI ?? []); probeDirty = true; }
    const wantEcho = o.phase === "fight" && !!o.echo;
    if (wantEcho && !echo) {
      echo = body.clone(true);
      echo.traverse((c) => { if (c.isMesh) { c.material = MAT.echo; c.castShadow = c.receiveShadow = false; c.layers.set(0); } if (c.isLight) c.visible = false; });
      echo.scale.setScalar(0.85); root.add(echo);
    } else if (!wantEcho && echo) { root.remove(echo); echo = null; }
    const t = o.t;
    for (const sp of parts.spins) sp.rotation.z -= o.dt * (o.phase === "fight" ? 6 : 1.5);
    for (const h of parts.halos || []) h.rotation.x += o.dt * h.userData.halo; // overclock halos and motes
    const ht = performance.now() / 1000; HOLO.opacity = 0.15 + 0.03 * Math.sin(ht * 7.3) + (Math.sin(ht * 23.1) > 0.97 ? -0.07 : 0); // a hologram's flicker
    // the moving parts: the flywheel runs with the weapon's rate, the ratchet clicks round a tooth a
    // strike, the barrels spool up while firing and run down after
    const fight = o.phase === "fight", rate = Math.max(0.2, o.rate || 1);
    const struck = fight && (o.shots || 0) !== lastShots; lastShots = o.shots || 0;
    const altStruck = fight && !!o.alt && (o.alt.shots || 0) !== lastAlt; lastAlt = o.alt?.shots || 0;
    // whichever head is the gun draws the beam: the main head, or a hybrid's second head (gunblade, railspear)
    if (struck && parts.tips.length > 1) muzzleAt = (muzzleAt + 1) % parts.tips.length; // on a frame the weapons take turns at the beam
    const gun = !o.melee ? { tip: parts.tips[muzzleAt % Math.max(1, parts.tips.length)] || parts.tip, tracer: o.tracer, struck, rate } : o.alt?.head === "barrel" ? { tip: parts.tip2, tracer: o.alt.tracer, struck: altStruck, rate: Math.max(0.2, o.alt.rate || 1) } : null;
    const firing = fight && o.view.some((v) => v.foe.hp > 0);
    heat += ((firing ? 1 : 0) - heat) * Math.min(1, o.dt * (firing ? 3 : 1.2));
    spool += ((firing ? 1 : 0) - spool) * Math.min(1, o.dt * (firing ? 1.5 : 0.6));
    if (struck) ratchetGo += Math.min(4, Math.max(1, rate / 12)); // past ~12 hits/s it skips teeth rather than lag behind
    const fly = fight ? Math.min(26, 2.5 + rate * 0.9) * (0.35 + 0.65 * heat) : 0.5;
    const bar = fight ? Math.min(34, 4 + (gun ? gun.rate : rate) * 1.4) * spool : 0;
    const tooth = Math.PI * 2 / 24, click = Math.min(ratchetGo, o.dt * 30);
    for (const r of parts.rotors) {
      if (r.kind === "flywheel") r.o.rotation.x -= o.dt * fly;
      else if (r.kind === "ratchet") r.o.rotation.x -= click * tooth;
      else r.o.rotation.x += o.dt * bar;
    }
    ratchetGo -= click;
    if (!fight) ratchetGo = 0;
    const abOn = o.phase === "fight" && o.ab?.on > 0;
    glow.color.copy(BLUE).multiplyScalar(6.5 + o.glow * 4 + Math.min(2, o.grade * 0.07) + (abOn ? 5 + 2 * Math.sin(t * 20) : 0)); // an ability running: the weapon's lights burn hotter
    glows.forEach((g, i) => { if (g !== glow) g.color.copy(glow.color).multiplyScalar(GLOW_T[i]); });
    if (rails) { // the railspear: rails slide out and forward, the tip moves up between them, the field lights
      const want = o.ab?.form === "rail" ? 1 : 0; rails.k += (want - rails.k) * Math.min(1, o.dt * 6);
      const k = rails.k;
      if (rails.rail_up) rails.rail_up.position.set(RAIL.dx * k, RAIL.dz * k, 0);
      if (rails.rail_dn) rails.rail_dn.position.set(RAIL.dx * k, -RAIL.dz * k, 0);
      if (rails.tip) rails.tip.position.x = RAIL.tip * k;
      if (rails.field) { rails.field.visible = k > 0.6; rails.field.scale.set(1, Math.max(0.01, (k - 0.6) / 0.4), 1); }
    }
    if (laserEdge) { const k = abOn && o.ab.id === "laser" ? 3 : 1; for (const e of laserEdge) { e.userData.x0 ??= e.position.x; e.userData.sx ??= 1; e.userData.sx += (k - e.userData.sx) * Math.min(1, o.dt * 10); e.scale.x = e.userData.sx; e.position.x = e.userData.x0 * e.userData.sx; } } // Full beam: the light blade runs out along the line
    parts.floats.forEach((f, i) => { f.position.y = (f.userData.y0 ??= f.position.y) + Math.sin(t * 2.1 + i) * 0.06; if (f.userData.spin !== false && f.children.length === 2) f.rotation.y += o.dt * 0.8; });
    for (const m of markers) m.userData.dot.material.opacity = 0.35 + 0.25 * Math.sin(t * 4);
    light.color.copy(BLUE).multiplyScalar(12 + o.glow * 10 + Math.min(4, o.grade * 0.12)); // well above the lit room, so only these bloom

    if (parts.plan) parts.plan.visible = o.phase === "build"; // the stance plan shows at the bench only
    const wantDark = DARK && o.phase === "build" && (parts.framed || o.dark) && studio; // a frame at the bench stands on a dark stage like the lineup render
    if (wantDark !== darkOn) { darkOn = wantDark; if (studioRoom) studioRoom.visible = !darkOn; darkFloor.visible = darkOn; scene.background = new THREE.Color(darkOn ? 0x07080a : 0xdfe8f2); if (catcherM) catcherM.material.opacity = darkOn ? 0.5 : 0.35; scene.environmentIntensity = darkOn ? 0.8 : 0.38; }
    const wide = o.phase === "build" && parts.framed; // a frame at the bench gets room: the camera steps back and up
    if (o.phase === "build") { // the bench camera orbits its target: tilt (elev), distance (zoom), slide (pan)
      const ty = (wide ? 2.4 : 1.6) + panY, off = new THREE.Vector3(0, (wide ? camY0 + 0.9 : camY0) - (wide ? 2.4 : 1.6), camZ0).applyAxisAngle(new THREE.Vector3(1, 0, 0), parts.framed ? -elev : 0).multiplyScalar(1 / zoom);
      cam.position.set(panX, ty, 0).add(off); cam.lookAt(panX, ty, 0);
    } else { cam.position.set(0, camY0, camZ0); cam.lookAt(0, 1.6, 0); }
    if (o.phase === "build") {
      let s = Math.min(1.3, 6.2 / Math.max(1, parts.size.length() / 2)); // fits however it is turned
      body.position.copy(parts.center).negate();
      if (parts.framed) s = Math.min(9 / Math.max(1, parts.size.length() / 2), 6.6 / Math.max(1, parts.size.y), 10 / Math.max(1, Math.hypot(parts.size.x, parts.size.z))); // a frame fills the view, as the lineup render does // a frame stands on the floor: its whole height in view, feet above the ground
      root.scale.setScalar(s);
      root.position.set(0, parts.framed ? (parts.center.y - parts.minY) * s + 0.03 : 2.2, 0); // body sits at minus its centre, so its lowest point is the centre height below the root
      const idle = !o.still && o.now - touched > 6000 ? Math.sin(t * 0.35) * 0.25 : 0; // the builder holds still
      root.rotation.set(parts.framed ? 0 : pitch, yaw + idle + (parts.framed ? -0.45 : 0), 0, "XYZ"); // a frame stands upright, seen three-quarters from the front as in the renders
      if (parts.framed) { root.updateMatrixWorld(true); withoutGhosts(() => benchBox.setFromObject(body)); if (Number.isFinite(benchBox.min.y) && Math.abs(benchBox.min.y) < 200) root.position.y += 0.03 - benchBox.min.y; }
      if (![root.position.x, root.position.y, root.position.z, root.scale.x].every(Number.isFinite)) { console.warn("Forge: bench view lost (non-finite), reset"); root.position.set(0, 2.2, 0); root.scale.setScalar(1); zoom = 1; elev = 0; panX = panY = 0; } // never lose the model to a bad number // however it is turned, its lowest point rests on the floor
      tracer.visible = muzzle.visible = impact.visible = false; muzzleLight.intensity = 0;
      foes.clear(); drawFoes([]);
    } else {
      const z = parts.size, s = Math.min(1.1, 9 / Math.max(z.x, 1), 4.2 / Math.max(z.y, 1));
      body.position.set(0, 0, 0);
      root.scale.setScalar(s);
      const p = o.swing > 0 ? 1 - o.swing / o.swingDur : 1;
      let rz = 0, dx = 0, shake = 0;
      if (o.L.head === "point") dx = Math.sin(p * Math.PI) * 1.0;
      else if (o.melee) { const raise = o.L.head === "weight" ? 0.5 : 0.32; rz = o.swing > 0 ? raise + (-0.1 - raise) * Math.sin(p * Math.PI * 0.5) : raise * 0.6 + Math.sin(t * 1.5) * 0.02; }
      else dx = -Math.sin(p * Math.PI) * 0.3 * Math.min(1, 6 / rate); // single shots kick; past ~6/s the sustained shake below takes over
      if (!o.melee || o.L.head === "point") { // a fast weapon never settles: it chatters against the hand
        const amp = heat * 0.05 * (1 - Math.exp(-rate / 40)) * (1 - (o.calm || 0)), n = Math.sin(t * 23.1) * 0.6 + Math.sin(t * 31.7) * 0.4; // levels off: a hum at 600/s, not a seizure; a gel core soaks it up
        dx -= amp * (1.2 + 0.8 * n); rz += amp * 0.15 * Math.sin(t * 27.3 + 1.7); shake = amp * 0.3 * Math.sin(t * 29.9);
      }
      const back = Math.max(0, z.x / 2 - parts.center.x) * s; // anything hanging behind the butt stays on screen
      if (parts.framed) rz = 0; // a frame stands: only the kick moves it
      root.position.set(-7.7 + dx + Math.min(back, 1.6), parts.framed ? -parts.minY * s + 0.02 + shake : 1.9 + shake, 0.6);
      root.rotation.set(0, -0.16, rz, "XYZ");
    }
    if (echo) { echo.position.copy(body.position).add(v3.set(-0.8 + (o.echoHit || 0) * 0.5, 1.5 + Math.sin(t * 1.3) * 0.1, -2.4)); echo.rotation.z = 0.05 + Math.sin(t * 0.9) * 0.03; }
    root.updateMatrixWorld(true);
    const tipW = parts.tips.length > 1 ? parts.tips.map((p) => p.getWorldPosition(new THREE.Vector3())).reduce((a, b) => (b.x > a.x ? b : a)) : parts.tip.getWorldPosition(new THREE.Vector3()); // foes line up past the furthest muzzle

    if (o.phase === "fight") {
      // foes line up in front of the weapon, nearest first
      const live = new Set(), draw = [];
      let x = tipW.x + (o.melee ? 0.5 : 2.6); // guns keep a beam's length of air between the muzzle and the first foe
      for (const v of o.view) {
        if (v.foe.hp <= 0) continue;
        live.add(v);
        const r = (o.foes[v.foe.type]?.r || 17) * K;
        let f = foes.get(v);
        if (!f) { f = { wx: 12 + v.i * 1.6, r, type: v.foe.type }; foes.set(v, f); }
        const target = x + r * 1.1;
        f.wx += (target - f.wx) * Math.min(1, o.dt * 5);
        x += r * 2.2 + 0.15;
        const bob = v.foe.type === "warden" ? 0 : Math.abs(Math.sin(t * 6 + v.bob)) * 0.08;
        draw.push({ f, bob, fl: Math.min(1, v.flash * 8), guard: v.foe.guard > 0 }); // the guard drops once spent
        const top = screen(f.wx, (v.foe.type === "warden" ? 2.4 : 2.2) * r + 0.35, 0);
        v.x = top[0]; v.sy = top[1]; v.sr = r;
        v.base = screen(f.wx, 0.2, 0)[1];
      }
      for (const v of foes.keys()) if (!live.has(v)) foes.delete(v);
      drawFoes(draw);
      // tracer for guns
      const tv = o.view.find((v) => v.foe.hp > 0 && foes.get(v));
      if (gun?.struck) lastShotT = t;
      const burst = Math.min(1, (o.ab?.burst || 0) / 0.2); // Breach round
      const a = gun ? Math.max(Math.min(1, gun.tracer * 16), 1 - (t - lastShotT) / 0.15, burst) : 0; // every shot shows for at least a frame, however slow the frame
      const gW = gun ? gun.tip.getWorldPosition(new THREE.Vector3()) : null;
      if (gun && a > 0 && tv && foes.get(tv).wx - foes.get(tv).r * 0.9 > gW.x + 0.1) {
        const f = foes.get(tv), fx = f.wx - f.r * 0.9, len = Math.max(0.1, fx - gW.x);
        const pulse = 0.8 + 0.2 * Math.sin(t * 97) * Math.sin(t * 41), w = Math.min(1.6, 0.8 + Math.log2(1 + gun.rate) * 0.12) * (1 + 2.5 * burst);
        tracer.visible = true; tracer.position.set(gW.x + len / 2, gW.y, gW.z);
        beamCore.scale.set(len, w * pulse, w * pulse); beamSheath.scale.set(len, w, w);
        beamCore.material.opacity = a; beamSheath.material.opacity = a * 0.55 * pulse;
        muzzle.visible = impact.visible = true;
        muzzle.position.set(gW.x + 0.1, gW.y, gW.z + 0.05); muzzle.scale.setScalar((0.45 + Math.random() * 0.3) * w * a);
        impact.position.set(fx, gW.y, gW.z + 0.3); impact.scale.setScalar((0.4 + Math.random() * 0.25) * w * a);
        muzzle.material.opacity = impact.material.opacity = a;
        muzzleLight.position.set(gW.x + 0.6, gW.y + 0.3, gW.z + 0.8); muzzleLight.intensity = 6 * a * pulse;
      } else { tracer.visible = muzzle.visible = impact.visible = false; muzzleLight.intensity = 0; }
    }
    if (probeDirty) probe();
    bokeh.enabled = quality === "high" && o.phase === "build";
    if (bokeh.enabled) bokeh.uniforms.focus.value = cam.position.distanceTo(new THREE.Box3().setFromObject(root).getCenter(v3)); // sharp across the weapon, softer behind it
    composer.render();
    return { tip: screen(tipW.x, tipW.y, tipW.z) };
  }

  // screen positions of the open sockets (used by tests and for hints)
  // the builder's open spots on screen: each one's rectangle round where its part would sit, and what fits there
  const slotRects = () => slots.map((sl) => {
    const m = sl.anchor.matrixWorld, b = sl.b; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(m), [sx, sy] = screen(v.x, v.y, v.z);
      x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
    }
    return { sock: sl.sock, ids: sl.ids, rect: [x0, y0, x1, y1] };
  });
  const sockets = () => markers.map((m) => { const v = m.getWorldPosition(new THREE.Vector3()); return { ...m.userData.sock, xy: screen(v.x, v.y, v.z) }; });
  function setQuality(q) {
    quality = q === "low" ? "low" : "high";
    try { localStorage.setItem(QKEY, quality); } catch { /* storage blocked */ }
    applyQuality();
  }
  applyQuality();
  return { resize, frame, screen, pointer, view, sockets, slotRects, setQuality, get quality() { return quality; }, set onSocket(f) { onSocket = f; }, dispose: () => renderer.dispose(), get debug() { return { scene, body }; } };
}
