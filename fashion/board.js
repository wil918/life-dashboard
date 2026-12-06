// The moodboard as a flat page: a preview of the room's steel sheet, and the fallback
// when the 3D room is off. The room itself draws the same layout as lit paper (paper-board.js).
import { listProjects, chooseProject, rememberProject, layoutBoard } from "./board-layout.js";
const $ = (s) => document.querySelector(s);
const sheet = $("#sheet");
function status(text) { const s = $("#status"); s.hidden = !text; s.textContent = text || ""; }

// Images are never loading="lazy": inside a 3D-transformed iframe lazy loading is unreliable.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (img.tagName !== "IMG" || img.dataset.retried) return;
  img.dataset.retried = "1";
  setTimeout(() => { img.src += "&retry=1"; }, 1500);
}, true);

let token = 0;
async function render(projectId) {
  const mine = ++token;
  sheet.innerHTML = ""; status("");
  const box = sheet.getBoundingClientRect();
  let board;
  try { board = await layoutBoard(projectId, box.width / box.height, { margin: 0 }); }
  catch (err) { return status("Couldn't read this canvas: " + err.message); }
  if (mine !== token) return;
  if (!board.pieces.length) return status(`The ${board.title} canvas is empty.`);
  const notePx = Math.max(7, Math.min(16, 15 * board.scale * box.width));
  for (const p of board.pieces) {
    const el = document.createElement("div");
    el.className = "piece " + p.kind + (p.bare ? " bare" : "") + (p.taped ? " taped" : "");
    Object.assign(el.style, { left: p.u * box.width + "px", top: p.v * box.height + "px",
      width: Math.max(18, p.w * box.width) + "px", height: Math.max(18, p.h * box.height) + "px",
      transform: `rotate(${p.rot}rad)` });
    el.style.setProperty("--tape", p.tapeRot + "rad");
    el.style.setProperty("--note-size", notePx + "px");
    // A % padding would be a share of the sheet, not of this piece.
    el.style.setProperty("--pad", (p.kind === "note" ? 0.09 : 0.04) * p.w * box.width + "px");
    if (p.kind === "print") { const img = new Image(); img.alt = ""; img.src = p.src; el.title = p.title || ""; el.append(img); }
    else if (p.kind === "note") { const t = document.createElement("p"); t.textContent = p.text; el.append(t); }
    else { el.style.background = p.colour; if (p.ellipse) el.style.borderRadius = "50%"; }
    sheet.append(el);
  }
}

async function init() {
  let projects;
  try { projects = await listProjects(); } catch (err) {
    return status(/not running/i.test(err.message) ? "Start the fashion reference tool to pin up a canvas." : "Couldn't reach the fashion tool: " + err.message);
  }
  if (!projects.length) return status("No projects in the fashion tool yet.");
  const pick = $("#projectPick");
  for (const p of projects) pick.add(new Option(p.title, p.id));
  pick.value = chooseProject(projects, location.search);
  pick.onchange = () => { rememberProject(pick.value); render(pick.value); };
  render(pick.value);
  let t; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => render(pick.value), 200); });
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && window.top !== window) window.parent.postMessage({ type: "dash:home" }, "*"); });
init();
