// The Add panel: text, images, shapes, the whole plan, and things from the project (its images,
// tasks, resources and ideas) or from the fashion tool's archive.
// Everything can be clicked (lands in the middle of the view) or dragged to an exact spot. The drag
// is pointer events, not HTML drag-and-drop, like moving things already on the canvas.
import { h } from "../ui.js";
import { loadArchive, loadFolder, matches, thumbSrc, refKind } from "./archive.js";
const DRAG_THRESHOLD = 4, STEP = 26;
const PAGE = 60; // archive references shown at a time

/** items(query) -> { images: [{ fields, src, label }], cards: [{ fields, label, kind }] }, read again on refresh(). */
export function createPalette({ root, viewport, nodes, items, pickFiles, addPlan, addReference }) {
  let n = 0;
  /** Where a clicked item goes: the middle of the view, stepping down so repeats don't stack exactly. */
  function nextPoint() {
    const c = viewport.centre(), p = viewport.toWorld(c.x, c.y), off = (n++ % 6) * STEP;
    return { x: p.x - 110 + off, y: p.y - 80 + off };
  }
  const overCanvas = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY); return !!el && viewport.container.contains(el); };

  function draggable(el, add) {
    el.addEventListener("dragstart", (e) => e.preventDefault()); // or the browser drags the picture itself
    el.addEventListener("click", (e) => { if (e.detail === 0) add(nextPoint()); }); // keyboard
    el.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      let ghost = null;
      const move = (m) => {
        if (!ghost) {
          if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < DRAG_THRESHOLD) return;
          ghost = h("div.canvas-ghost", {}, el.cloneNode(true)); document.body.append(ghost);
        }
        ghost.style.transform = `translate(${m.clientX}px, ${m.clientY}px)`;
        viewport.container.classList.toggle("is-drop-target", overCanvas(m));
      };
      const stop = (u) => {
        removeEventListener("pointermove", move); removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop);
        viewport.container.classList.remove("is-drop-target"); ghost?.remove();
        if (u.type !== "pointerup") return;
        if (!ghost) add(nextPoint());
        else if (overCanvas(u)) add(viewport.toWorld(u.clientX, u.clientY)); // let go over the panel to cancel
      };
      addEventListener("pointermove", move); addEventListener("pointerup", stop); addEventListener("pointercancel", stop);
    });
    return el;
  }

  const textBtn = draggable(h("button.key", { type: "button" }, "Text"), (at) => nodes.addNode({ kind: "text", ...at }));
  const tools = Object.fromEntries([["rect", "Rectangle"], ["ellipse", "Ellipse"]].map(([k, label]) => {
    const b = h("button.key", { type: "button", "aria-pressed": "false", title: "Then drag on the canvas. Shift draws it square.", onclick: () => { nodes.setTool(b.classList.contains("dark") ? null : k); } }, label);
    return [k, b];
  }));
  nodes.onTool((tool) => {
    for (const [k, b] of Object.entries(tools)) { b.classList.toggle("dark", k === tool); b.setAttribute("aria-pressed", k === tool); }
    if (tool) toggle(false); // out of the way of the drawing
  });

  const planBtn = h("button.key", { type: "button", title: "The tasks of this project's plan, in order and connected", onclick: async () => {
    planBtn.disabled = true;
    try { if (await addPlan()) toggle(false); } finally { planBtn.disabled = false; }
  } }, "Plan");

  let from = "project";
  const PLACEHOLDER = { project: "Find an image, task, resource or idea", archive: "Filter by title, tag or description" };
  const tabs = Object.fromEntries([["project", "This project"], ["archive", "Fashion archive"]].map(([k, label]) =>
    [k, h("button", { type: "button", onclick: () => { from = k; search.value = ""; showFrom(); } }, label)]));
  function showFrom() {
    for (const [k, b] of Object.entries(tabs)) { b.classList.toggle("on", k === from); b.setAttribute("aria-pressed", String(k === from)); }
    search.placeholder = PLACEHOLDER[from]; folderPick.hidden = true;
    if (from === "archive") openArchive(); else list();
  }

  const search = h("input", { type: "search", placeholder: "Find an image, task, resource or idea", "aria-label": "Find something to add", oninput: () => { archive.shown = PAGE; list(); } });
  const found = h("div");

  // ---------- the archive ----------
  const archive = { refs: null, folders: [], folder: "", inFolder: null, error: "", shown: PAGE };
  const folderPick = h("select", { hidden: true, "aria-label": "Folder", onchange: () => { archive.folder = folderPick.value; openFolder(); } });
  // Read again each time it is opened, so what was just added in the fashion tool is there.
  async function openArchive() {
    archive.error = ""; list();
    try { Object.assign(archive, await loadArchive()); } catch (e) { archive.refs = null; archive.error = e.message; return list(); }
    if (!archive.folders.some((f) => f.name === archive.folder)) archive.folder = "";
    folderPick.replaceChildren(h("option", { value: "" }, `Everything (${archive.refs.length})`), ...archive.folders.map((f) => h("option", { value: f.name, selected: f.name === archive.folder }, `${f.name} (${f.reference_count})`)));
    return openFolder();
  }
  async function openFolder() {
    const name = archive.folder;
    archive.shown = PAGE; archive.inFolder = null; list();
    if (!name) return;
    const refs = await loadFolder(name).catch((e) => { archive.error = e.message; return []; });
    if (archive.folder === name) { archive.inFolder = refs; list(); }
  }
  function plate(ref) {
    const words = refKind(ref) === "text";
    const img = words ? null : h("img", { src: thumbSrc(ref), alt: "", loading: "lazy", onerror: () => {
      if (img.dataset.retried) return; // the fashion tool can be busy making thumbnails: one more try
      img.dataset.retried = "1"; setTimeout(() => { img.src = thumbSrc(ref) + "&retry=1"; }, 1500);
    } });
    return draggable(h("button", { type: "button", title: ref.title, "aria-label": ref.title }, words ? h("span.canvas-dock-words", {}, ref.title) : img), (at) => addReference(ref, at));
  }
  function archiveList() {
    const all = archive.folder ? archive.inFolder : archive.refs, q = search.value.trim().toLowerCase();
    folderPick.hidden = !archive.refs || !archive.folders.length;
    if (archive.error) return [h("p.muted.small", {}, archive.error), h("button.key", { type: "button", onclick: openArchive }, "Try again")];
    if (!all) return [h("p.muted.small", {}, "Reading the archive…")];
    const hits = q ? all.filter((r) => matches(r, q)) : all;
    if (!hits.length) return [h("p.muted.small", {}, q ? "Nothing in the archive matches that." : "The archive is empty.")];
    return [h("div.canvas-dock-images", {}, hits.slice(0, archive.shown).map(plate)),
      hits.length > archive.shown ? h("button.key", { type: "button", onclick: () => { archive.shown += PAGE; list(); } }, `Show more (${hits.length - archive.shown} left)`) : ""];
  }

  const panel = h("div.canvas-dock", { id: "canvasDock", hidden: true },
    h("p.lbl", {}, "Add"), h("div.actions", {}, textBtn, h("button.key", { type: "button", onclick: () => pickFiles(nextPoint()) }, "Images…"), tools.rect, tools.ellipse, planBtn),
    h("div.seg", {}, Object.values(tabs)), folderPick, search, found);
  const fab = h("button.key.orange.canvas-add", { type: "button", "aria-expanded": "false", "aria-controls": "canvasDock", onclick: () => toggle(panel.hidden) }, "+ Add");
  function toggle(on) { panel.hidden = !on; fab.setAttribute("aria-expanded", on); if (on) showFrom(); }
  function list() {
    if (from === "archive") return found.replaceChildren(...archiveList());
    const { images, cards } = items(search.value.trim().toLowerCase());
    found.replaceChildren(
      ...(images.length ? [h("div.canvas-dock-images", {}, images.map((i) => draggable(h("button", { type: "button", title: i.label, "aria-label": i.label }, h("img", { src: i.src, alt: "", loading: "lazy" })), (at) => nodes.addNode({ ...i.fields, ...at }))))] : []),
      ...(cards.length ? [h("div.canvas-dock-cards", {}, cards.map((c) => draggable(h("button", { type: "button" }, h("span.muted.small", {}, c.kind), " ", c.label), (at) => nodes.addNode({ ...c.fields, ...at }))))] : []),
      ...(images.length || cards.length ? [] : [h("p.muted.small", {}, search.value ? "Nothing matches that." : "No images, tasks or resources in this project yet. Images you add here also go in its journal.")]));
  }
  function escape(e) { if (e.key === "Escape" && !panel.hidden && !document.querySelector("dialog[open]")) { e.stopImmediatePropagation(); toggle(false); fab.focus(); } }
  addEventListener("keydown", escape, true);
  root.append(panel, fab);
  // Explore's data has nothing to do with the archive, and redrawing it would lose the place in it.
  return { refresh() { if (!panel.hidden && from === "project") list(); }, destroy() { removeEventListener("keydown", escape, true); } };
}
