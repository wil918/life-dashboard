// The Add panel: text, images, shapes, and the project's own images, tasks, resources and ideas.
// Everything can be clicked (lands in the middle of the view) or dragged to an exact spot. The drag
// is pointer events, not HTML drag-and-drop, like moving things already on the canvas.
import { h } from "../ui.js";
const DRAG_THRESHOLD = 4, STEP = 26;

/** items(query) -> { images: [{ fields, src, label }], cards: [{ fields, label, kind }] }, read again on refresh(). */
export function createPalette({ root, viewport, nodes, items, pickFiles }) {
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

  const search = h("input", { type: "search", placeholder: "Find an image, task, resource or idea", "aria-label": "Find something to add", oninput: list });
  const found = h("div");
  const panel = h("div.canvas-dock", { id: "canvasDock", hidden: true },
    h("p.lbl", {}, "Add"), h("div.actions", {}, textBtn, h("button.key", { type: "button", onclick: () => pickFiles(nextPoint()) }, "Images…"), tools.rect, tools.ellipse),
    h("p.lbl", {}, "From this project"), search, found);
  const fab = h("button.key.orange.canvas-add", { type: "button", "aria-expanded": "false", "aria-controls": "canvasDock", onclick: () => toggle(panel.hidden) }, "+ Add");
  function toggle(on) { panel.hidden = !on; fab.setAttribute("aria-expanded", on); if (on) list(); }
  function list() {
    const { images, cards } = items(search.value.trim().toLowerCase());
    found.replaceChildren(
      ...(images.length ? [h("div.canvas-dock-images", {}, images.map((i) => draggable(h("button", { type: "button", title: i.label, "aria-label": i.label }, h("img", { src: i.src, alt: "", loading: "lazy" })), (at) => nodes.addNode({ ...i.fields, ...at }))))] : []),
      ...(cards.length ? [h("div.canvas-dock-cards", {}, cards.map((c) => draggable(h("button", { type: "button" }, h("span.muted.small", {}, c.kind), " ", c.label), (at) => nodes.addNode({ ...c.fields, ...at }))))] : []),
      ...(images.length || cards.length ? [] : [h("p.muted.small", {}, search.value ? "Nothing matches that." : "No images, tasks or resources in this project yet. Images you add here also go in its journal.")]));
  }
  function escape(e) { if (e.key === "Escape" && !panel.hidden && !document.querySelector("dialog[open]")) { e.stopImmediatePropagation(); toggle(false); fab.focus(); } }
  addEventListener("keydown", escape, true);
  root.append(panel, fab);
  return { refresh() { if (!panel.hidden) list(); }, destroy() { removeEventListener("keydown", escape, true); } };
}
