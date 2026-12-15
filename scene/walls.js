// Wall screens: the sub-pages (trackers, mail) live on screens mounted on the
// side walls. The positions match the bezels modelled in tools/build_room.py.
import * as THREE from "three";
import { CSS3DObject } from "three/addons/renderers/CSS3DRenderer.js";

// Each page is drawn straight onto a surface of the room: trackers on the steel
// pinboard (left wall), mail on a module of the hi-fi wall unit (right wall),
// fashion references on the gallery board and markets on the dark instrument
// module (both on the back wall).
// `wall` is passed to the page (?wall=...) so it drops its own background and
// lets the lit surface show through.
export const STATIONS = {
  trackers: {
    url: "trackers/index.html?wall=pinboard", label: "Trackers",
    screen: new THREE.Vector3(-6.853, 1.55, 4.0), rotY: Math.PI / 2, pxW: 1120, pxH: 739, metresW: 2.0,
    eye: new THREE.Vector3(-4.9, 1.6, 4.0), yaw: Math.PI / 2,
  },
  // left wall towards the back: white enamel planner board (tools/build_room.py FOOD)
  food: {
    url: "food/index.html?wall=planner", label: "Food & gym",
    screen: new THREE.Vector3(-6.842, 1.55, 7.07), rotY: Math.PI / 2, pxW: 1440, pxH: 840, metresW: 1.8,
    eye: new THREE.Vector3(-5.3, 1.6, 7.07), yaw: Math.PI / 2,
  },
  mail: {
    url: "mail/?wall=braun", label: "Mail",
    screen: new THREE.Vector3(6.823, 1.55, 4.6), rotY: -Math.PI / 2, pxW: 1120, pxH: 710, metresW: 1.64,
    eye: new THREE.Vector3(5.07, 1.65, 4.6), yaw: -Math.PI / 2,
  },
  fashion: {
    url: "fashion/index.html?wall=gallery", label: "References",
    screen: new THREE.Vector3(0, 1.65, 9.143), rotY: Math.PI, pxW: 1600, pxH: 900, metresW: 3.2,
    eye: new THREE.Vector3(0, 1.65, 6.5), yaw: Math.PI,
  },
  stocks: {
    url: "stocks/index.html?wall=braun", label: "Markets",
    screen: new THREE.Vector3(-4.4, 1.55, 9.123), rotY: Math.PI, pxW: 1120, pxH: 710, metresW: 1.64,
    eye: new THREE.Vector3(-4.4, 1.6, 7.37), yaw: Math.PI,
  },
  // the moodboard is real paper on a steel sheet (fashion/paper-board.js), not a page
  moodboard: { label: "Moodboard", eye: new THREE.Vector3(4.4, 1.25, 6.75), yaw: Math.PI, pitch: -0.08 },
};

// Steel sheets leant on the back wall for the moodboard, in three sizes (tools/build_room.py
// SHEETS, same numbers): each project goes on the sheet its canvas fits best. 8 mm thick,
// tilted 8 degrees with the top against the wall. sheetPose() is a sheet's front face:
// origin at the face's centre, +x to the viewer's right, +y up the sheet, +z out.
const SHEET_T = 0.008, SHEET_LEAN = THREE.MathUtils.degToRad(8), BACK_Z = 9.175;
export const SHEETS = [
  { id: "wide", x: 2.85, w: 1.6, h: 1.3 },
  { id: "tall", x: 4.4, w: 1.0, h: 1.9 },
  { id: "small", x: 5.75, w: 0.8, h: 1.1 },
];
export function sheetPose({ x, h }) {
  const t = SHEET_T, lean = SHEET_LEAN, wallZ = BACK_Z;
  const cy = (h / 2) * Math.cos(lean), cz = wallZ - (h / 2) * Math.sin(lean) - t / 2 / Math.cos(lean) - 0.004;
  const ax = new THREE.Vector3(-1, 0, 0), ay = new THREE.Vector3(0, Math.cos(lean), Math.sin(lean)), az = new THREE.Vector3(0, Math.sin(lean), -Math.cos(lean));
  const m = new THREE.Matrix4().makeBasis(ax, ay, az);
  m.setPosition(new THREE.Vector3(x, cy, cz).addScaledVector(az, t / 2));
  return m;
}
// where to stand to see a sheet whole
export function sheetView({ x, w, h }) {
  const d = Math.max(h * 1.25, w * 0.95) + 0.5, cy = (h / 2) * Math.cos(SHEET_LEAN);
  const eye = new THREE.Vector3(x, Math.min(1.6, cy + 0.3), BACK_Z - d);
  return { eye, pitch: Math.atan2(cy - eye.y, d) };
}

// The light switch beside the door on the right wall (build_room.py SWZ, SWY).
export const SWITCH = { x: 6.875, y: 1.1, z: 7.2 };

export function createWallScreens(cssScene, S) {
  const screens = {};
  for (const [id, st] of Object.entries(STATIONS)) {
    if (!st.url) continue;
    const el = document.createElement("div");
    el.className = "wall-screen wall-" + id;
    el.dataset.station = id;
    el.style.width = st.pxW + "px";
    el.style.height = st.pxH + "px";
    const standby = document.createElement("div");
    standby.className = "wall-standby";
    standby.innerHTML = `<span class="dot"></span><span>${st.label}</span>`;
    el.append(standby);
    const obj = new CSS3DObject(el);
    obj.position.copy(st.screen).multiplyScalar(S);
    obj.rotation.y = st.rotY;
    obj.scale.setScalar((st.metresW / st.pxW) * S);
    cssScene.add(obj);
    screens[id] = { el, obj, frame: null };
  }
  function load(id, hash = "") {
    const s = screens[id];
    if (!s) return;
    if (!s.frame) {
      s.frame = document.createElement("iframe");
      s.frame.title = STATIONS[id].label;
      s.frame.setAttribute("allowtransparency", "true");
      s.frame.addEventListener("load", () => { const sb = s.el.querySelector(".wall-standby"); if (sb) sb.hidden = true; });
      s.el.append(s.frame);
    }
    const src = STATIONS[id].url + hash;
    if (!s.frame.src || !s.frame.src.endsWith(src)) s.frame.src = src;
  }
  function setActive(id) {
    for (const [k, s] of Object.entries(screens)) s.el.classList.toggle("active", k === id);
  }
  return { screens, load, setActive };
}

// Live hands for the wall clock above the mail screen.
export function createWallClock() {
  const group = new THREE.Group();
  group.position.set(6.842, 3.1, 4.6);
  const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 });
  const hand = (len, w, color, x) => {
    const g = new THREE.BoxGeometry(0.004, len + 0.04, w);
    g.translate(0, len / 2 - 0.02, 0);
    const m = new THREE.Mesh(g, mat(color));
    m.position.x = x;
    const pivot = new THREE.Group();
    pivot.add(m);
    group.add(pivot);
    return pivot;
  };
  const h = hand(0.14, 0.018, 0x2a2a2a, 0.0);
  const m = hand(0.22, 0.012, 0x2a2a2a, -0.005);
  const s = hand(0.25, 0.004, 0xe2561c, -0.01);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 24), mat(0xe2561c));
  cap.rotation.z = Math.PI / 2; cap.position.x = -0.014;
  group.add(cap);
  function update() {
    const d = new Date();
    const sec = d.getSeconds() + d.getMilliseconds() / 1000;
    const min = d.getMinutes() + sec / 60;
    const hr = (d.getHours() % 12) + min / 60;
    h.rotation.x = (hr / 12) * Math.PI * 2;
    m.rotation.x = (min / 60) * Math.PI * 2;
    s.rotation.x = (Math.floor(sec) / 60) * Math.PI * 2; // ticks once a second
  }
  return { group, update };
}
