// Moodboard data: a fashion-tool project's canvas laid out on a sheet, with no DOM and no
// Three.js, so the flat page (board.html) and the room's live paper (paper-board.js) share it.
// Read-only, through the dashboard's proxy (/api/fashion/*). No AI.
//
// layoutBoard(projectId) -> { title, pieces } where every piece is in sheet units:
// u, v (top-left, 0..1 across and down the sheet), w, h (fractions of sheet width/height),
// plus rot (radians), taped, z (stacking order) and one of:
//   { kind: "print", src }     a reference image or a spread's first page
//   { kind: "note", text }     simple text, or a non-image reference's title
//   { kind: "scrap", colour, ellipse }  a filled shape
// Widgets and edges have no paper equivalent and are left off.
export const API = "/api/fashion/";
export const PROJECT_KEY = "dash.board.project";
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff", ".heic", ".avif", ".pdf"]);

async function get(path) {
  const r = await fetch(API + path);
  if (!r.ok) { let m = r.status + ""; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
  return r.json();
}

// Stable per-node wobble, so a piece doesn't jump about on every reload.
export function hash(s) { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; }

const thumbFor = (ref) => `${API}media/${encodeURIComponent(ref.id)}/thumb?v=${encodeURIComponent(ref.content_hash || "")}`;

export async function listProjects() {
  return (await get("projects")).map((p) => ({ id: p.id, title: p.title }));
}

// The project to show: ?project= wins, then the last one chosen, then the first.
export function chooseProject(projects, search = "") {
  let saved = null;
  try { saved = localStorage.getItem(PROJECT_KEY); } catch {}
  const wanted = new URLSearchParams(search).get("project") || saved;
  return projects.some((p) => p.id === wanted) ? wanted : projects[0]?.id;
}
export function rememberProject(id) { try { localStorage.setItem(PROJECT_KEY, id); } catch {} }

// aspect = sheet width / height, so the canvas keeps its proportions on the sheet.
export async function layoutBoard(projectId, aspect, { margin = 0.06 } = {}) {
  const id = encodeURIComponent(projectId);
  const [canvas, project] = await Promise.all([get(`projects/${id}/canvas`), get(`projects/${id}`)]);
  const refs = new Map((project.references || []).map((r) => [r.id, r]));
  const nodes = canvas.nodes
    .map((n) => ({ n, look: lookOf(n, refs) }))
    .filter((x) => x.look)
    .map(({ n, look }) => ({ ...look, id: n.id, z: +n.z_index || 0,
      x: +n.x || 0, y: +n.y || 0, w: +n.w || (look.kind === "note" ? 200 : 240), h: +n.h || (look.kind === "note" ? 160 : 240) }));
  if (!nodes.length) return { title: project.title, pieces: [] };

  // Fit the canvas's bounding box inside the sheet's margins, keeping proportions.
  const minX = Math.min(...nodes.map((n) => n.x)), minY = Math.min(...nodes.map((n) => n.y));
  const bw = Math.max(...nodes.map((n) => n.x + n.w)) - minX, bh = Math.max(...nodes.map((n) => n.y + n.h)) - minY;
  const availW = 1 - 2 * margin, availH = 1 - 2 * margin * aspect; // same margin in metres on all sides
  const k = Math.min(availW / bw, (availH / bh) / aspect);         // sheet-widths per canvas unit
  const offU = (1 - bw * k) / 2, offV = (1 - bh * k * aspect) / 2;
  const pieces = nodes.sort((a, b) => a.z - b.z).map((n, i) => ({
    ...n, z: i,
    u: offU + (n.x - minX) * k, v: offV + (n.y - minY) * k * aspect,
    w: n.w * k, h: n.h * k * aspect,
    rot: (hash(n.id) - 0.5) * 0.07,                    // about ±2°
    taped: n.kind !== "note" && hash(n.id + "p") < 0.75, // most prints taped, a few pressed on
    tapeRot: (hash(n.id + "t") - 0.5) * 0.14,
  }));
  return { title: project.title, pieces, scale: k };
}

function lookOf(n, refs) {
  if (n.kind === "reference") {
    const ref = refs.get(n.reference_id);
    if (!ref) return null;
    return IMAGE_EXT.has(ref.ext) ? { kind: "print", src: thumbFor(ref), title: ref.title } : { kind: "note", text: ref.title };
  }
  if (n.kind === "text") return (n.content || "").trim() ? { kind: "note", text: n.content } : null;
  if (n.kind === "shape") {
    const fill = n.config?.fill;
    return fill && fill !== "transparent" ? { kind: "scrap", colour: fill, ellipse: n.config?.shape === "ellipse" } : null;
  }
  if (n.kind === "pages") {
    const first = (n.config?.pages || []).find((p) => p.page_id || p.reference_id);
    if (first?.page_id) return { kind: "print", src: `${API}portfolio/pages/${encodeURIComponent(first.page_id)}/thumb?v=1`, bare: true };
    const ref = first && refs.get(first.reference_id);
    return ref ? { kind: "print", src: thumbFor(ref), bare: true } : null;
  }
  return null;
}
