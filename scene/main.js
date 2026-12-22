// Homepage 3D scene: a room high above a sea of clouds, with the dashboard
// shown as holograms on the window glass. Falls back to a flat page without WebGL.
import * as THREE from "three";
import { CSS3DRenderer, CSS3DObject } from "three/addons/renderers/CSS3DRenderer.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { sunPosition, moonPosition, moonPhase, toVector, sunTimes, palette, phaseName } from "./sun.js";
import { createSky } from "./sky.js";
import { createClouds } from "./clouds.js";
import { createCity } from "./city.js";
import { createRoom, WINDOW } from "./room.js";
import { createBakedRoom } from "./bakedRoom.js";
import { createFlight } from "./flight.js";
import { createHifi } from "./hifi.js";
import { STATIONS, SHEETS, sheetPose, sheetView, SWITCH, createWallScreens, createWallClock } from "./walls.js";

const params = new URLSearchParams(location.search);
if (params.has("flat") || !hasWebGL()) throw new Error("3D scene disabled; showing the flat page");

function hasWebGL() {
  try { const c = document.createElement("canvas"); return !!c.getContext("webgl2"); } catch { return false; }
}

// ---------- renderer, camera, scene ----------
const stage = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
stage.append(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x000000, 0.00024);
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.05, 30000);
const EYE = new THREE.Vector3(0, 1.7, 3.9);
camera.position.copy(EYE);

const sky = createSky();
const clouds = createClouds();
const city = createCity();
// The Blender-baked room loads asynchronously; the simple procedural room is
// only used if the baked files are missing.
let room = { update() {} };
scene.add(sky.mesh, clouds.group, city.group);
createBakedRoom().then((r) => { room = r; r.setSleep?.(sleepMode.on); scene.add(r.group); lastEnv = -1e9; addSwitch(); addMoodboard(); })
  .catch((err) => { console.warn("Baked room unavailable, using the simple room:", err); room = createRoom(); scene.add(room.group); });

// ---------- sleep mode (sleep/panel.js sends "dash:sleep") ----------
// Lamps down to a glow and the whole picture dimmed; the switch keeps its own state.
const sleepMode = { on: document.body.classList.contains("sleep-mode"), exposure: 1 };
document.addEventListener("dash:sleep", (e) => {
  sleepMode.on = !!e.detail?.on;
  room.setSleep?.(sleepMode.on);
  if (sleepMode.on && cam.at) goHome();
  setTimeout(() => { lastEnv = -1e9; }, 900); // refresh reflections once the lamps have faded
});

// ---------- idle fly-through ----------
// After 3 minutes with no input on the homepage the clock and date glide to the top right, the holograms fade,
// and the camera leaves through the window to glide over the clouds (scene/flight.js).
// A click on the scene or any key fades back to the room; the top-right buttons still work.
const flight = createFlight({ scene, camera, city, clouds, sky });
const qs = new URLSearchParams(location.search);
const idle = {
  enabled: localStorage.getItem("dash.flight") !== "off",
  delay: (Number(qs.get("idle")) || 180) * 1000,
  last: performance.now(), lastCheck: 0, leaving: false,
};
document.getElementById("flightLabel").textContent = idle.enabled ? "on" : "off";
const hud = document.getElementById("flightHud"), fade = document.getElementById("flightFade");
function copyHud() {
  document.getElementById("fhTime").textContent = (document.getElementById("clock")?.textContent || "").replace(/\s*([AP]M)$/i, " $1");
  document.getElementById("fhGreet").textContent = document.getElementById("greeting")?.textContent || "";
  document.getElementById("fhDate").textContent = document.getElementById("date")?.textContent || "";
}
let hudTimer = null;
function startFlight() {
  document.activeElement?.blur?.(); // e.g. the search box, so keys don't type into it
  copyHud();
  // FLIP: start the corner clock exactly over the clock on the glass, then let it glide
  const textRect = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
  const clockEl = document.getElementById("clock");
  const from = clockEl ? textRect(clockEl) : null;
  hud.hidden = false;
  hud.classList.remove("settled");
  hud.style.transform = "";
  const to = textRect(document.getElementById("fhTime")), box = hud.getBoundingClientRect();
  if (from && from.height > 0 && to.height > 0) {
    const k = from.height / to.height;
    hud.style.transformOrigin = `${to.left - box.left}px ${to.top - box.top}px`;
    hud.style.transform = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${k})`;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => { hud.classList.add("settled"); hud.style.transform = ""; }));
  document.body.classList.add("flying");
  hudTimer = setInterval(copyHud, 1000);
  flight.start();
}
function endFlight() {
  if (!flight.active || idle.leaving) return;
  idle.leaving = true;
  fade.classList.add("on");
  setTimeout(() => {
    flight.stop();
    clearInterval(hudTimer);
    hud.hidden = true; hud.classList.remove("settled");
    document.body.classList.remove("flying");
    look.yaw = look.yawT = 0; look.pitch = look.pitchT = 0.02;
    camera.position.copy(EYE); camera.rotation.set(0.02, 0, 0, "YXZ");
    lastEnv = -1e9;
    fade.classList.remove("on");
    idle.leaving = false;
    idle.last = performance.now();
  }, 380);
}
let lastPointer = null;
function poke(e) {
  if (e.type === "pointermove") {
    // Browsers send "moves" with the mouse standing still when the page changes under it
    // (the clock ticking, holograms redrawing), so only a real move counts as activity.
    const moved = !lastPointer || Math.hypot(e.screenX - lastPointer.x, e.screenY - lastPointer.y) > 3;
    lastPointer = { x: e.screenX, y: e.screenY };
    if (moved) idle.last = performance.now();
    return;
  }
  idle.last = performance.now();
  if (!flight.active) return;
  // the buttons in the top right (theme, sleep, menu) keep working during the flight
  if (e.target?.closest?.(".topbar, .menu, dialog, .toast")) return;
  if (e.type === "keydown" && (e.metaKey || e.ctrlKey || e.altKey)) return;
  e.preventDefault?.(); e.stopImmediatePropagation?.();
  endFlight();
}
for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(ev, poke, { capture: true, passive: false });
addEventListener("pointermove", poke, { capture: true, passive: true });
// Time away from the homepage (another tab or window) isn't idle time: start counting on return.
document.addEventListener("visibilitychange", () => { idle.last = performance.now(); });
addEventListener("focus", () => { idle.last = performance.now(); });
function checkIdle() {
  const now = performance.now();
  if (now - idle.lastCheck < 1000) return;
  idle.lastCheck = now;
  if (flight.active || !idle.enabled || now - idle.last < idle.delay) return;
  const busy = !viewer.hidden || cam.at || cam.fly || sleepMode.on || timelapse || document.hidden
    || document.querySelector("dialog[open]") || !document.getElementById("menu").hidden
    || (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.closest("dialog, .holo-email, .viewer"))
    || [ "holoEmail", "holoAsk" ].some((id) => { const el = document.getElementById(id); return el && !el.hidden; })
    || (document.getElementById("editHint") && !document.getElementById("editHint").hidden);
  if (busy) { idle.last = now; return; }
  startFlight();
}

// ---------- CSS layer: hide panels behind the camera ----------
// Some browsers draw a CSS 3D element that is wholly behind the viewer mirrored across the
// screen, where it catches clicks and text selection when you look round to the back.
const camFwd = new THREE.Vector3(), objPos = new THREE.Vector3();
function hideBehind() {
  camera.getWorldDirection(camFwd);
  for (const o of cssScene.children) {
    if (!o.element) continue;
    const r = (Math.max(o.element.offsetWidth, o.element.offsetHeight) * o.scale.x) / S / 2;
    o.getWorldPosition(objPos).divideScalar(S).sub(camera.position);
    const behind = objPos.dot(camFwd) < -r * 0.25; // wholly (or almost wholly) behind the viewer
    const v = behind ? "hidden" : "";
    if (o.element.style.visibility !== v) o.element.style.visibility = v;
  }
}

// ---------- quick links above each page while you look around ----------
const navMarks = document.getElementById("navMarks");
const NAV = [
  { id: "trackers", at: new THREE.Vector3(-6.8, 2.42, 4.0) },
  { id: "mail", at: new THREE.Vector3(6.78, 2.72, 4.6) },
  { id: "fashion", at: new THREE.Vector3(0, 3.02, 9.1) },
  { id: "stocks", at: new THREE.Vector3(-4.4, 2.45, 9.1) },
  { id: "moodboard", at: new THREE.Vector3(4.4, 2.05, 8.95) }, // NAV[4] is moved to the active sheet below
  { id: "food", at: new THREE.Vector3(-6.8, 2.2, 7.07) },
];
for (const n of NAV) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "nav-mark"; b.dataset.station = n.id;
  b.innerHTML = `<span class="dot"></span><span>${STATIONS[n.id].label}</span><span class="arr">→</span>`;
  b.addEventListener("click", () => goTo(n.id, n.id === "fashion" ? "#archive" : ""));
  navMarks?.append(b);
  n.el = b;
}
const ndcTmp = new THREE.Vector3();
function updateNavMarks() {
  if (!navMarks) return;
  const yawOff = Math.abs(Math.atan2(Math.sin(look.yaw), Math.cos(look.yaw)));
  const show = !flight.active && !cam.at && !cam.fly && viewer.hidden && !sleepMode.on && (yawOff > 0.5 || !!drag);
  navMarks.classList.toggle("show", show);
  if (!show) return;
  if (board.active) NAV[4].at.set(board.active.x, board.active.h * Math.cos(0.14) + 0.16, 8.95);
  camera.getWorldDirection(camFwd);
  for (const n of NAV) {
    objPos.copy(n.at).sub(camera.position);
    ndcTmp.copy(n.at).project(camera);
    const on = objPos.dot(camFwd) > 0.3 && Math.abs(ndcTmp.x) < 0.95 && Math.abs(ndcTmp.y) < 0.95;
    n.el.classList.toggle("on", on);
    if (on) n.el.style.transform = `translate(${((ndcTmp.x + 1) / 2) * innerWidth}px, ${((1 - ndcTmp.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  }
}

// ---------- the light switch by the door ----------
// The plate is baked; the rocker is live so it can flip. A larger invisible box takes clicks.
const switchParts = { rocker: null, hit: null, led: null };
function addSwitch() {
  if (!room.toggleLights) return;
  const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.05, 0.05), new THREE.MeshStandardMaterial({ color: 0xefede8, roughness: 0.5, emissive: 0xefede8, emissiveIntensity: 0 }));
  // a small orange locator light on the rocker, lit while the lamps are off
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.004, 0.01), new THREE.MeshBasicMaterial({ color: 0xff7a2e }));
  led.position.set(-0.005, -0.016, 0);
  rocker.add(led);
  rocker.position.set(SWITCH.x - 0.012, SWITCH.y, SWITCH.z);
  rocker.castShadow = false; rocker.receiveShadow = true;
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.26), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(SWITCH.x - 0.03, SWITCH.y, SWITCH.z);
  scene.add(rocker, hit);
  Object.assign(switchParts, { rocker, hit, led });
}
function flipSwitch() {
  const on = room.toggleLights();
  toast(on ? "Lights on" : "Lights off");
  setTimeout(() => { lastEnv = -1e9; }, 700); // refresh reflections once the lamps have faded
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function overSwitch(e) {
  if (!switchParts.hit) return false;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObject(switchParts.hit, false).length > 0;
}

// ---------- the moodboard: real paper on steel sheets ----------
// Three baked sheets of different sizes. fashion/paper-board.js puts each project on the
// smallest sheet its pieces stay readable on; we move the paper onto that sheet's face.
const board = { api: null, anchors: {}, active: null, spot: null };
async function addMoodboard() {
  let mod;
  try { mod = await import("../fashion/paper-board.js"); } catch (err) { console.warn("Moodboard unavailable:", err); return; }
  for (const sh of SHEETS) {
    const anchor = new THREE.Group();
    anchor.matrixAutoUpdate = false;
    anchor.matrix.copy(sheetPose(sh));
    scene.add(anchor);
    board.anchors[sh.id] = anchor;
  }
  // a warm light from the ceiling onto the sheet in use: the paper is live, so it is not in
  // the baked lamp light. It follows the room lamps (and the switch).
  const spot = new THREE.SpotLight(0xffd6a8, 0, 0, 0.5, 0.6, 2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.00005; spot.shadow.normalBias = 0.002;
  scene.add(spot, spot.target);
  board.spot = spot;
  const api = mod.createPaperBoard({ sheets: SHEETS.map((s) => ({ id: s.id, width: s.w, height: s.h })), renderer });
  api.group.position.z = 0.001;
  board.api = api;
  api.onChange = () => {
    const sheet = SHEETS.find((s) => s.id === api.sheet?.id) || SHEETS[1];
    board.anchors[sheet.id].add(api.group);
    const moved = board.active !== sheet;
    board.active = sheet;
    spot.position.set(sheet.x, 3.85, 9.175 - 1.6);
    spot.target.position.set(sheet.x, sheet.h * 0.5, 9.1);
    const view = sheetView(sheet);
    STATIONS.moodboard.eye.copy(view.eye); STATIONS.moodboard.pitch = view.pitch;
    fillBoardPick();
    if (moved && cam.at === "moodboard") goTo("moodboard");
  };
  await loadBoard();
}
// The fashion tool may still be starting (the dashboard starts it in the background), so if
// the projects can't be read yet, try again every few seconds and whenever you fly over.
let boardRetry = null;
async function loadBoard() {
  const api = board.api;
  if (!api || api.projects.length) return;
  try { await api.init(); } catch (err) { console.warn("Moodboard projects unavailable (will retry):", err.message || err); }
  fillBoardPick();
  clearTimeout(boardRetry);
  if (!api.projects.length) boardRetry = setTimeout(loadBoard, 8000);
}
const boardPick = document.getElementById("boardPick");
function fillBoardPick() {
  const sel = boardPick?.querySelector("select");
  const api = board.api;
  if (!sel || !api) return;
  if (!api.projects.length) { sel.replaceChildren(new Option("Waiting for the fashion tool…", "")); sel.disabled = true; return; }
  sel.disabled = false;
  if (sel.options.length !== api.projects.length || !sel.options[0].value) sel.replaceChildren(...api.projects.map((p) => new Option(p.title, p.id)));
  sel.value = api.current ?? "";
}
boardPick?.querySelector("select")?.addEventListener("change", (e) => board.api?.setProject(e.target.value));

// Environment (reflections) rendered from the sky and clouds only.
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(sky.mesh.geometry, sky.mesh.material).copy(sky.mesh));
envScene.add(clouds.base.clone());
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null, lastEnv = -1e9;
function updateEnvironment() {
  const rt = pmrem.fromScene(envScene, 0.02, 1, 20000);
  scene.environment = rt.texture;
  envRT?.dispose(); envRT = rt;
  // the room's own reflections (floor, metal), from a cube map of the room
  if (room?.updateReflections && quality !== "low" && !flight.active) room.updateReflections(renderer, scene, pmrem, quality === "high" ? 512 : 256);
}

// ---------- post-processing ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.55, 0.65, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uAspect; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      vec2 off = c * 0.0035;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      float v = smoothstep(1.05, 0.25, length(c * vec2(uAspect, 1.0)) * 0.95);
      col *= mix(0.72, 1.0, v);
      col += (h(vUv * 1000.0 + fract(uTime)) - 0.5) * 0.035;
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(grade);

// ---------- holograms on the glass ----------
const cssRenderer = new CSS3DRenderer();
const css = cssRenderer.domElement;
css.className = "holo-layer";
Object.assign(css.style, { position: "fixed", inset: "0", zIndex: "1", pointerEvents: "none" });
document.body.insertBefore(css, document.querySelector(".topbar"));
css.addEventListener("scroll", () => { css.scrollTop = 0; css.scrollLeft = 0; });
const cssScene = new THREE.Scene();
// The CSS layer works in millimetres (S) so the browser's 3D maths keeps its precision.
const S = 1000;
const PX = 0.0042; // metres per CSS pixel
const cssCamera = camera.clone();
const GLASS_Z = WINDOW.z + 0.12;
const panels = [];
function hologram(id, x, y) {
  const el = document.getElementById(id);
  el.style.pointerEvents = "auto";
  const obj = new CSS3DObject(el);
  obj.position.set(x, y, GLASS_Z).multiplyScalar(S);
  obj.scale.setScalar(PX * S);
  cssScene.add(obj);
  panels.push(el);
  return obj;
}
hologram("holoMain", 0, 2.0);
hologram("holoLeft", -3.45, 2.2);
hologram("holoRight", 3.5, 2.15);
document.body.classList.add("scene-on");

// ---------- wall screens (sub-pages) and the wall clock ----------
const walls = createWallScreens(cssScene, S);
const hifi = createHifi({ scene, cssScene, S });
const wallClock = createWallClock();
scene.add(wallClock.group);
setTimeout(() => { for (const id of Object.keys(STATIONS)) walls.load(id); }, 2500); // preload so the walls show live pages
// at: null (free look at the window) or a station id; fly: an active camera move
const cam = { at: null, fly: null };
const ease = (t) => t * t * (3 - 2 * t);
function currentPose() {
  return { pos: camera.position.clone(), yaw: camera.rotation.y, pitch: camera.rotation.x, fov: camera.fov };
}
function goTo(id, hash = "") {
  const st = STATIONS[id];
  if (!st) return;
  walls.load(id, hash);
  const from = currentPose();
  cam.fly = { from, to: { pos: st.eye.clone(), yaw: nearAngle(st.yaw, from.yaw), pitch: st.pitch || 0, fov: 52 }, t: 0, dur: 1.5, then: id };
  if (id === "moodboard") loadBoard();
  cam.at = null;
  walls.setActive(null);
  if (boardPick) boardPick.hidden = true;
  document.body.classList.add("at-wall");
  document.getElementById("wallBack").hidden = false;
}
function goHome() {
  if (!cam.at && !cam.fly) return;
  look.yaw = look.yawT = 0; look.pitch = look.pitchT = 0.02; look.fovT = 52;
  const from = currentPose();
  cam.fly = { from, to: { pos: EYE.clone(), yaw: nearAngle(0, from.yaw), pitch: 0.02, fov: look.base || 52 }, t: 0, dur: 1.3, then: null };
  cam.at = null;
  walls.setActive(null);
  if (boardPick) boardPick.hidden = true;
  document.getElementById("wallBack").hidden = true;
}
document.addEventListener("dash:goto", (e) => goTo(e.detail.station, e.detail.hash || ""));
addEventListener("message", (e) => { if (e.origin === location.origin && e.data?.type === "dash:home") goHome(); });
document.getElementById("wallBack").addEventListener("click", goHome);

// ---------- looking around ----------
const look = { yaw: 0, pitch: 0.02, yawT: 0, pitchT: 0.02, px: 0, py: 0, fov: 52, fovT: 52 };
const LIMIT = { up: 0.38, down: -0.5 };
// the nearest angle to `from` that points the same way as `a` (so turns take the short way round)
const nearAngle = (a, from) => a + Math.PI * 2 * Math.round((from - a) / (Math.PI * 2));
const isUi = (t) => t.closest?.(".holo, .topbar, .viewer, dialog, .toast, .wall-screen.active, .wall-back, .board-pick");
// Things you can click or select. Anywhere else (including the plain parts of the holograms)
// starts a drag to look around.
const isInteractive = (t) => t.closest?.("a, button, input, textarea, select, label, [contenteditable], .holo-email, .holo-ask, .tile, li[data-i], .mw-list, .viewer, dialog, .toast, .topbar, .menu, .wall-screen.active, .wall-back, .board-pick, .nav-mark, .hifi-now");
let drag = null;
addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || isInteractive(e.target) || !viewer.hidden || cam.at || cam.fly || flight.active) return;
  drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
  e.preventDefault(); // no text selection while dragging across the holograms
  // keep receiving moves wherever the pointer goes (over pages, outside the window)
  try { document.documentElement.setPointerCapture(e.pointerId); } catch {}
  document.body.classList.add("dragging-look");
});
addEventListener("pointermove", (e) => {
  look.px = (e.clientX / innerWidth) * 2 - 1;
  look.py = (e.clientY / innerHeight) * 2 - 1;
  if (!drag || e.pointerId !== drag.id) return;
  const k = 0.0032 * (look.fov / 52);
  look.yawT += (e.clientX - drag.x) * k;
  look.pitchT = THREE.MathUtils.clamp(look.pitchT + (e.clientY - drag.y) * k, LIMIT.down, LIMIT.up);
  drag.x = e.clientX; drag.y = e.clientY;
  document.getElementById("lookHint").classList.add("gone");
});
const endDrag = () => { drag = null; document.body.classList.remove("dragging-look"); window.getSelection?.().removeAllRanges?.(); };
addEventListener("pointerup", endDrag);
// clicking the light switch (a click, not the end of a drag)
let downAt = null;
addEventListener("pointerdown", (e) => { downAt = { x: e.clientX, y: e.clientY }; }, true);
addEventListener("click", (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return;
  if (isUi(e.target) || !viewer.hidden || cam.fly || e.target.closest?.("a, button, input, select, .wall-screen")) return;
  if (overSwitch(e)) flipSwitch();
  else hifi.press(hifi.buttonAt(e.clientX, e.clientY, camera));
});
addEventListener("pointermove", (e) => {
  if (drag || cam.fly) return;
  const on = !isUi(e.target) && (overSwitch(e) || (e.target.tagName === "CANVAS" && !!hifi.buttonAt(e.clientX, e.clientY, camera)));
  document.body.classList.toggle("over-switch", on);
});
addEventListener("pointercancel", endDrag);
addEventListener("wheel", (e) => {
  if (isUi(e.target) || !viewer.hidden || cam.at || cam.fly) return;
  look.fovT = THREE.MathUtils.clamp(look.fovT + e.deltaY * 0.02, 30, 62);
}, { passive: true });
setTimeout(() => document.getElementById("lookHint").classList.add("gone"), 9000);

// ---------- time ----------
let timelapse = false, simOffset = 0;
const fixed = params.get("t"); // e.g. ?t=16:10 to preview a time of day
// Time of day set from the ⋯ menu: live, or held at dawn / day / dusk / night (remembered).
const PRESETS = ["live", "dawn", "day", "dusk", "night"];
let preset = PRESETS.includes(localStorage.getItem("dash.timeOfDay")) ? localStorage.getItem("dash.timeOfDay") : "live";
function presetTime(d) {
  const t = sunTimes(d);
  const at = (h, m) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
  if (preset === "dawn") return t.rise ? new Date(t.rise.valueOf() - 12 * 60e3) : at(7, 30);
  if (preset === "dusk") return t.set ? new Date(t.set.valueOf() + 12 * 60e3) : at(16, 30);
  if (preset === "day") return at(13, 0);
  return at(23, 30); // night
}
function sceneTime() {
  let d = new Date();
  if (fixed && /^\d{1,2}:\d{2}$/.test(fixed)) { const [h, m] = fixed.split(":").map(Number); d.setHours(h, m, 0, 0); }
  else if (preset !== "live" && !timelapse) d = presetTime(d);
  return new Date(d.valueOf() + simOffset);
}
function setPreset(name) {
  preset = name;
  localStorage.setItem("dash.timeOfDay", name);
  if (timelapse) toggleTimelapse(false);
  for (const b of document.querySelectorAll("#menu [data-time]")) b.setAttribute("aria-pressed", String(b.dataset.time === name));
  lastEnv = -1e9; lastReadout = -1e9; // refresh the sky and readout now
  toast(name === "live" ? "Time of day: live" : `Time of day: ${name}`);
}
function toggleTimelapse(force) {
  timelapse = force ?? !timelapse;
  if (!timelapse) simOffset = 0;
  toast(timelapse ? "Time-lapse: one day per minute (T to stop)" : "Back to real time");
}
function toast(msg) {
  const t = document.getElementById("toast");
  t.replaceChildren(msg); t.style.pointerEvents = "none"; t.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove("show"), 2500);
}

// ---------- quality ----------
const QUALITY = ["auto", "high", "low"];
let quality = localStorage.getItem("dash.quality") || "auto";
let pixelRatio = 1;
function applyQuality() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  pixelRatio = quality === "high" ? dpr : quality === "low" ? 1 : Math.min(dpr, 1.5);
  renderer.setPixelRatio(pixelRatio);
  composer.setPixelRatio(pixelRatio);
  clouds.setShells(quality === "low" ? 4 : 9);
  renderer.shadowMap.enabled = quality !== "low";
  resize();
  document.getElementById("qualityLabel").textContent = quality;
}

// ---------- menu and keys ----------
document.getElementById("menu").addEventListener("click", (e) => {
  const tb = e.target.closest("[data-time]");
  if (tb) { setPreset(tb.dataset.time); return; }
  const a = e.target.closest("button")?.dataset.action;
  if (a === "timelapse") toggleTimelapse();
  else if (a === "recenter") { look.yawT = 0; look.pitchT = 0.02; look.fovT = 52; }
  else if (a === "flight") {
    idle.enabled = !idle.enabled;
    localStorage.setItem("dash.flight", idle.enabled ? "on" : "off");
    document.getElementById("flightLabel").textContent = idle.enabled ? "on" : "off";
    toast(idle.enabled ? "Fly-through after 3 minutes idle: on" : "Fly-through: off");
  }
  else if (a === "quality") {
    quality = QUALITY[(QUALITY.indexOf(quality) + 1) % QUALITY.length];
    localStorage.setItem("dash.quality", quality); applyQuality(); toast(`Graphics quality: ${quality}`);
  }
});
for (const b of document.querySelectorAll("#menu [data-time]")) b.setAttribute("aria-pressed", String(b.dataset.time === preset));
addEventListener("keydown", (e) => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (typing || e.metaKey || e.ctrlKey || e.altKey || !viewer.hidden || document.querySelector("dialog[open]")) return;
  const k = e.key.toLowerCase();
  if (e.key === "Escape" && (cam.at || cam.fly)) { e.stopImmediatePropagation(); goHome(); return; }
  if (k === "t") toggleTimelapse();
  else if (k === "c") { look.yawT = 0; look.pitchT = 0.02; look.fovT = 52; }
  else if (e.key === "ArrowLeft") look.yawT += 0.25;
  else if (e.key === "ArrowRight") look.yawT -= 0.25;
});

// ---------- pause while a site is open ----------
const viewer = document.getElementById("viewer");
let running = true;
document.addEventListener("dash:viewer", (e) => {
  css.inert = e.detail.open;
  running = !e.detail.open;
  // Input inside a section's frame never reaches this page, so the count starts again on return.
  idle.last = performance.now();
  if (running) { clock.update(); requestAnimationFrame(frame); }
});

// ---------- sky readout ----------
let readoutDay = "", times = { rise: null, set: null }, lastReadout = -1e9;
const fmt = (d) => d ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
function updateReadout(now, sunAltDeg) {
  const day = now.toDateString();
  if (day !== readoutDay) { readoutDay = day; times = sunTimes(now); }
  const rising = now.getHours() < 12;
  document.getElementById("skyPhase").textContent = phaseName(sunAltDeg, rising) + (timelapse || fixed ? ` (preview ${fmt(now)})` : preset !== "live" ? ` (set: ${preset})` : "");
  // Next sun event: sunrise before it happens, otherwise sunset, then tomorrow's sunrise.
  let label = "Sunset", t = times.set;
  if (times.rise && now < times.rise) { label = "Sunrise"; t = times.rise; }
  else if (times.set && now > times.set) { label = "Sunrise"; t = sunTimes(new Date(now.valueOf() + 864e5)).rise; }
  document.getElementById("skySunLabel").textContent = label;
  document.getElementById("skySunTime").textContent = fmt(t);
}

// ---------- frame loop ----------
const sunDir = new THREE.Vector3(), moonDir = new THREE.Vector3();
const clock = new THREE.Timer();
let elapsed = 0, frames = 0, frameTime = 0;

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  cssRenderer.setSize(innerWidth, innerHeight);
  grade.uniforms.uAspect.value = camera.aspect;
  // keep the holograms in view on narrow windows by widening the field of view
  look.base = camera.aspect < 1.5 ? 52 + (1.5 - camera.aspect) * 22 : 52;
}
addEventListener("resize", resize);

function frame() {
  if (!running) return;
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.1);
  elapsed += dt;
  if (timelapse) simOffset += dt * 1440 * 1000; // 24 h per 60 s

  // adaptive resolution in auto mode
  frameTime += dt; frames++;
  if (frames === 90) {
    const avg = frameTime / frames;
    if (quality === "auto" && avg > 1 / 40 && pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio); resize(); }
    frames = 0; frameTime = 0;
  }

  const now = sceneTime();
  const sp = sunPosition(now), mp = moonPosition(now);
  toVector(sp, sunDir); toVector(mp, moonDir);
  const altDeg = THREE.MathUtils.radToDeg(sp.altitude);
  const p = palette(altDeg);
  const moonUp = THREE.MathUtils.smoothstep(moonDir.y, -0.02, 0.1);
  const phase = moonPhase(now);
  const moonLight = moonUp * Math.sin(phase * Math.PI); // brightest at full moon
  // moonlit clouds at night
  p.lit.lerp(new THREE.Color(0x5b6a9c), p.night * moonLight * 0.6);

  const su = sky.uniforms;
  su.uSunDir.value.copy(sunDir); su.uMoonDir.value.copy(moonDir); su.uMoonPhase.value = phase;
  su.uZenith.value.copy(p.zenith); su.uHorizon.value.copy(p.horizon); su.uSunColor.value.copy(p.sun);
  su.uHaze.value = p.haze; su.uNight.value = p.night; su.uTime.value = elapsed;
  const cu = clouds.uniforms;
  cu.uSunDir.value.copy(sunDir.y > -0.05 ? sunDir : moonDir);
  cu.uLit.value.copy(p.lit); cu.uShadow.value.copy(p.shadow); cu.uSunColor.value.copy(p.sun);
  cu.uHorizon.value.copy(p.horizon); cu.uSunUp.value = THREE.MathUtils.smoothstep(sunDir.y, -0.08, 0.02);
  cu.uNight.value = p.night; cu.uTime.value = elapsed + (timelapse ? simOffset / 20000 : 0);
  scene.fog.color.copy(p.horizon);
  city.update(elapsed, dt, p);
  room.update(elapsed, sunDir, moonDir, p, moonLight);
  hifi.update(dt, p.night);
  if (board.spot) board.spot.intensity = board.active ? 9 * (room.lampLevel ? room.lampLevel() : 0) : 0;
  if (switchParts.rocker) {
    const on = room.lightsOn(), lv = room.lampLevel();
    switchParts.rocker.rotation.z = on ? -0.12 : 0.12;
    // the plate is baked; the live rocker borrows some of the lamp light so it matches it
    switchParts.rocker.material.emissiveIntensity = 0.03 + 0.3 * lv * p.night;
    switchParts.led.visible = !on && p.night > 0.3;
  }
  grade.uniforms.uTime.value = elapsed;
  // sunlit walls are far brighter than the lamps' glow: bloom only the truly bright by day
  bloom.threshold = 0.92 + 1.5 * p.daylight;
  bloom.strength = 0.55 - 0.2 * p.daylight;
  sleepMode.exposure += ((sleepMode.on ? 0.45 : 1) - sleepMode.exposure) * Math.min(1, dt * 1.5);
  renderer.toneMappingExposure = sleepMode.exposure;
  for (const el of panels) { el.style.setProperty("--holo-alpha", (0.1 + 0.26 * p.daylight).toFixed(3)); el.style.setProperty("--email-bright", (1 - 0.25 * p.night).toFixed(3)); }
  // pages drawn on the walls take the room's light: dimmer and warmer at night
  for (const s of Object.values(walls.screens)) { s.el.style.setProperty("--wall-light", (1 - 0.25 * p.night - 0.45 * p.night * (1 - (room.lampLevel ? room.lampLevel() : 1))).toFixed(3)); s.el.style.setProperty("--wall-warm", (0.2 * p.night).toFixed(3)); }

  if (elapsed - lastEnv > (timelapse ? 0.5 : 20)) { updateEnvironment(); lastEnv = elapsed; }
  if (elapsed - lastReadout > 1) { updateReadout(now, altDeg); lastReadout = elapsed; }

  // camera: smoothed look + a little parallax from the pointer
  const s = 1 - Math.exp(-dt * 6);
  // free 360° look: keep the angles near zero so "recenter" turns the short way
  if (Math.abs(look.yaw) > Math.PI && Math.abs(look.yawT) > Math.PI) { const w = Math.PI * 2 * Math.sign(look.yaw); look.yaw -= w; look.yawT -= w; }
  look.yaw += (look.yawT - look.yaw) * s;
  look.pitch += (look.pitchT - look.pitch) * s;
  look.fov += ((look.fovT - 52 + (look.base || 52)) - look.fov) * s;
  if (flight.active) {
    // the fly-through drives the camera (below)
  } else if (cam.fly) {
    const f = cam.fly;
    f.t = Math.min(1, f.t + dt / f.dur);
    const e = ease(f.t);
    // arc slightly towards the middle of the room so the turn reads as walking over
    camera.position.lerpVectors(f.from.pos, f.to.pos, e);
    camera.position.z += Math.sin(e * Math.PI) * 0.35;
    camera.rotation.set(THREE.MathUtils.lerp(f.from.pitch, f.to.pitch, e), THREE.MathUtils.lerp(f.from.yaw, f.to.yaw, e), 0, "YXZ");
    camera.fov = THREE.MathUtils.lerp(f.from.fov, f.to.fov, e); camera.updateProjectionMatrix();
    if (f.t >= 1) {
      cam.fly = null; cam.at = f.then;
      walls.setActive(cam.at);
      if (boardPick) boardPick.hidden = cam.at !== "moodboard";
      if (!cam.at) { document.body.classList.remove("at-wall"); look.fov = camera.fov; }
    }
  } else if (cam.at) {
    // settled in front of a wall screen: hold still, with a very slight breathing sway
    const st = STATIONS[cam.at];
    camera.position.copy(st.eye);
    camera.rotation.set((st.pitch || 0) + Math.sin(elapsed * 0.4) * 0.002, st.yaw + Math.sin(elapsed * 0.3) * 0.002, 0, "YXZ");
  } else {
    const par = drag ? 0 : 1;
    const yaw = look.yaw - look.px * 0.035 * par, pitch = look.pitch - look.py * 0.02 * par;
    camera.position.set(EYE.x - Math.sin(yaw) * 0.25, EYE.y, EYE.z);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    if (Math.abs(camera.fov - look.fov) > 0.01) { camera.fov = look.fov; camera.updateProjectionMatrix(); }
  }
  if (flight.active) flight.update(dt);
  // a little more haze while flying, so towers built at the edge of the city fade in
  scene.fog.density += ((flight.outside ? 0.00034 : 0.00024) - scene.fog.density) * Math.min(1, dt * 0.5);
  checkIdle();
  wallClock.update();

  updateNavMarks();
  composer.render(dt);
  hideBehind();
  cssCamera.copy(camera); cssCamera.position.multiplyScalar(S);
  cssCamera.near = camera.near * S; cssCamera.far = camera.far * S; cssCamera.updateProjectionMatrix();
  cssRenderer.render(cssScene, cssCamera);
  requestAnimationFrame(frame);
}

applyQuality();
updateEnvironment();
window.__dashScene = { renderer, scene, camera, look, sceneTime, goTo, goHome, cam, flight, setOffset: (ms) => { simOffset = ms; } };
requestAnimationFrame(frame);
