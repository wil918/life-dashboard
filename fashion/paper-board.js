// The moodboard as real paper in the 3D room: every piece a lit mesh that takes the room's
// light, casts a soft shadow on the steel and curls a little away from where it is stuck.
// Only the steel sheet is baked; everything here is built at runtime from the chosen
// project's canvas, so switching project just rebuilds this group.
//
//   const board = createPaperBoard({ width: 1.0, height: 1.9, renderer });
//   sheetMesh.add(board.group);            // group is in sheet space: origin at the sheet's
//                                          // centre, +x right, +y up, +z out of the steel face
//   await board.init();                    // picks ?project=, the last choice, or the first
//   board.projects  -> [{ id, title }]     board.current -> id
//   await board.setProject(id);            // remembers the choice (dash.board.project)
//   board.dispose();
import * as THREE from "three";
import { listProjects, chooseProject, rememberProject, layoutBoard, hash } from "./board-layout.js";

const PAPER = 0xf3f1eb, NOTE = "#efe6a3", TAPE = 0xe2d6b4;
const LAYER = 0.0007; // metres between stacked pieces, enough to avoid z-fighting at room distance

export function createPaperBoard({ width = 1.0, height = 1.9, renderer = null } = {}) {
  const group = new THREE.Group();
  group.name = "paperBoard";
  const loader = new THREE.TextureLoader();
  const aniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;
  let owned = [];      // geometries, materials, textures to free on rebuild
  let token = 0;
  const api = { group, projects: [], current: null, title: "", init, setProject, dispose, onChange: null };

  async function init() {
    api.projects = await listProjects();
    if (!api.projects.length) return;
    await setProject(chooseProject(api.projects, location.search), false);
  }

  async function setProject(id, remember = true) {
    const mine = ++token;
    api.current = id;
    if (remember) rememberProject(id);
    const board = await layoutBoard(id, width / height);
    if (mine !== token) return;
    clear();
    api.title = board.title;
    board.pieces.forEach((p, i) => group.add(buildPiece(p, i)));
    api.onChange?.(api);
  }

  // Sheet units (u, v from the top-left) to metres in sheet space.
  function place(obj, p, i) {
    const w = p.w * width, h = p.h * height;
    obj.position.set(-width / 2 + (p.u * width) + w / 2, height / 2 - (p.v * height) - h / 2, 0.0015 + i * LAYER);
    obj.rotation.z = -p.rot;
    return { w, h };
  }

  function buildPiece(p, i) {
    const piece = new THREE.Group();
    const { w, h } = place(piece, p, i);
    const r = hash(p.id + "c");
    // Every layer of a piece (backing, photo) bends along the same curve, measured in the
    // piece's own frame, or the backing would show through where the photo lifts less.
    const frame = { w, h, corner: hash(p.id + "k") < 0.5 ? -1 : 1 };
    if (p.kind === "note") {
      // A sticky note is held along its top edge, so the bottom lifts the most.
      piece.add(sheetMesh(w, h, noteTexture(p.text, w, h), 0.035 + r * 0.04, 0.9, null, frame));
    } else if (p.kind === "scrap") {
      const mesh = sheetMesh(w, h, null, 0.01 + r * 0.01, 0.95, new THREE.Color(p.colour), frame);
      if (p.ellipse) mesh.material.alphaMap = ellipseMask(), mesh.material.transparent = true;
      piece.add(mesh);
    } else {
      const curl = 0.012 + r * 0.02;
      if (!p.bare) piece.add(sheetMesh(w, h, null, curl, 0.92, new THREE.Color(PAPER), frame));
      const inset = p.bare ? 1 : 0.92;
      const photo = sheetMesh(w * inset, h * (1 - (1 - inset) * w / h), null, curl, 0.6, new THREE.Color(0xffffff), frame);
      photo.position.z = 0.0003;
      photo.visible = false; // until its image has loaded, so no white squares flash up
      loader.load(p.src, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso;
        cover(tex, (w * inset) / (h * (1 - (1 - inset) * w / h)));
        photo.material.map = tex; photo.material.needsUpdate = true; photo.visible = true;
        owned.push(tex);
      });
      piece.add(photo);
    }
    if (p.taped) piece.add(tape(w, h, p.tapeRot));
    return piece;
  }

  // A plane that curls away from its top edge: z grows with the square of the distance down
  // the piece, a touch more at one corner, which is how paper stuck along one edge sits.
  function sheetMesh(w, h, map, curl, roughness, color, frame) {
    const geo = new THREE.PlaneGeometry(w, h, 6, 8);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const t = (frame.h / 2 - pos.getY(k)) / frame.h;   // 0 at the piece's top edge, 1 at the bottom
      const s = pos.getX(k) / frame.w + 0.5;             // 0 left, 1 right
      pos.setZ(k, curl * Math.min(frame.h, 0.25) * (t * t) * (1 + 0.6 * (frame.corner > 0 ? s : 1 - s)));
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map, color: color || 0xffffff, roughness, metalness: 0, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    owned.push(geo, mat);
    if (map) owned.push(map);
    return mesh;
  }

  function tape(w, h, rot) {
    const tw = Math.max(0.025, w * 0.38), th = 0.022;
    const geo = new THREE.PlaneGeometry(tw, th);
    const mat = new THREE.MeshStandardMaterial({ color: TAPE, roughness: 0.55, transparent: true, opacity: 0.82, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, h / 2 - th * 0.2, 0.0006);
    m.rotation.z = -rot;
    m.castShadow = true;
    owned.push(geo, mat);
    return m;
  }

  // object-fit: cover for a texture on a plane of the given aspect.
  function cover(tex, planeAspect) {
    const img = tex.image, a = img.width / img.height;
    if (a > planeAspect) { tex.repeat.set(planeAspect / a, 1); tex.offset.set((1 - planeAspect / a) / 2, 0); }
    else { tex.repeat.set(1, a / planeAspect); tex.offset.set(0, (1 - a / planeAspect) / 2); }
  }

  function noteTexture(text, w, h) {
    const px = 512, c = document.createElement("canvas");
    c.width = px; c.height = Math.round(px * h / w);
    const g = c.getContext("2d");
    g.fillStyle = NOTE; g.fillRect(0, 0, c.width, c.height);
    // a slightly darker band where the glue strip is
    g.fillStyle = "rgba(120,100,20,.06)"; g.fillRect(0, 0, c.width, c.height * 0.14);
    g.fillStyle = "#3a3720";
    let size = 54;
    const font = (s) => `italic ${s}px "Bradley Hand", "Segoe Print", "Marker Felt", cursive`;
    let lines;
    do { g.font = font(size); lines = wrap(g, text, c.width * 0.84); size -= 4; }
    while (lines.length * size * 1.3 > c.height * 0.78 && size > 18);
    lines.forEach((line, i) => g.fillText(line, c.width * 0.08, c.height * 0.2 + (i + 0.8) * (size + 4) * 1.3));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso;
    return tex;
  }
  function wrap(g, text, maxW) {
    const out = [];
    for (const para of String(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? line + " " + word : word;
        if (g.measureText(next).width > maxW && line) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  }
  let ellipseTex = null;
  function ellipseMask() {
    if (ellipseTex) return ellipseTex;
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#fff"; g.beginPath(); g.ellipse(64, 64, 63, 63, 0, 0, Math.PI * 2); g.fill();
    return (ellipseTex = new THREE.CanvasTexture(c));
  }

  function clear() {
    group.clear();
    for (const o of owned) o.dispose?.();
    owned = [];
  }
  function dispose() { token++; clear(); ellipseTex?.dispose(); }
  return api;
}
