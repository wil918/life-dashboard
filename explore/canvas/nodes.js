// What is on the canvas and what you can do to it: drag, resize, lock, connect, box-select, draw
// shapes, write, undo. From the fashion tool. Positions are world coordinates, and each item's
// element is built once: moving it writes a transform, nothing re-renders.
import { h } from "../ui.js";
import { isTyping } from "./viewport.js";
import { createEdges } from "./edges.js";
import { edgePanel, shapePanel, SHAPE_STYLE } from "./style-panels.js";

export const SIZE = { image: { w: 240, h: 240 }, text: { w: 240, h: 120 }, shape: { w: 160, h: 120 }, card: { w: 230, h: 96 } };
const MIN_W = 80, MIN_H = 50;
const DRAG_THRESHOLD = 3;
const UNDO_LIMIT = 50;
const KEEPS_RATIO = { shape: true, image: true }; // Shift stretches one side instead

const icon = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
  connect: icon('<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="12" r="2.5"/><path d="M8.5 12h7"/>'),
  locked: icon('<rect x="5" y="11" width="14" height="9"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  unlocked: icon('<rect x="5" y="11" width="14" height="9"/><path d="M8 11V7a4 4 0 0 1 8 0"/>'),
  front: icon('<rect x="4" y="4" width="11" height="11" opacity=".45"/><rect x="9" y="9" width="11" height="11" fill="currentColor" fill-opacity=".2"/>'),
  back: icon('<rect x="9" y="9" width="11" height="11" opacity=".45"/><rect x="4" y="4" width="11" height="11" fill="currentColor" fill-opacity=".2"/>'),
};

const centreOf = (n) => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 });
/** Where the line from this box's centre towards `to` leaves the box, so arrowheads aren't hidden under it. */
function exitPoint(n, to) {
  const c = centreOf(n), dx = to.x - c.x, dy = to.y - c.y;
  if (!dx && !dy) return c;
  const k = 1 / Math.max(Math.abs(dx) / (n.w / 2), Math.abs(dy) / (n.h / 2));
  return { x: c.x + dx * k, y: c.y + dy * k };
}
const endsOf = (a, b) => [exitPoint(a, centreOf(b)), exitPoint(b, centreOf(a))];
/** The plan's line to a card further right (the next stage) goes side to side, so it doesn't run under the cards between. */
const planEnds = (a, b) => (b.x - a.x - a.w < 40 ? endsOf(a, b) : [{ x: a.x + a.w, y: a.y + a.h / 2, across: true }, { x: b.x, y: b.y + b.h / 2 }]);
function insertPlain(text) {
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const r = sel.getRangeAt(0), node = document.createTextNode(text);
  r.deleteContents(); r.insertNode(node); r.setStartAfter(node); r.collapse(true);
  sel.removeAllRanges(); sel.addRange(r);
}

/** draw(node) returns the body of an image or card; open(node) is a double-click on one. */
export function createNodes({ viewport, store, draw, open, onStatus, onCount }) {
  const { world, container } = viewport;
  const entries = new Map(); // id -> { node, el, body, text, lockBtn }
  let selected = new Set(), selectedEdge = null;
  let topZ = 0;
  let gesture = null; // the one drag, resize, connection, box selection or drawing in progress
  let tool = null;
  const toolListeners = new Set();
  let undoStack = [];

  const edges = createEdges(world, selectEdge);
  const linePanel = edgePanel(container, (id, patch) => { const st = edges.setStyle(id, patch); if (st) store.saveEdge(id, st); });
  const boxPanel = shapePanel(container, (id, patch) => {
    const en = entries.get(id); if (!en) return;
    en.node.config = { ...en.node.config, ...patch }; paintShape(en); store.saveNode(id, { config: en.node.config });
  });
  viewport.onChange(placePanels);

  function pushUndo(a) { undoStack.push(a); if (undoStack.length > UNDO_LIMIT) undoStack.shift(); }

  // ---------- geometry ----------
  const place = (en) => { en.el.style.transform = `translate(${en.node.x}px, ${en.node.y}px)`; };
  const size = (en) => { en.el.style.width = en.node.w + "px"; en.el.style.height = en.node.h + "px"; };
  const edgesOf = (id) => edges.all().filter((e) => e.source_id === id || e.target_id === id);
  const lineOf = (e) => (e.style?.plan ? planEnds : endsOf)(entries.get(e.source_id).node, entries.get(e.target_id).node);
  function moveEdges(id) {
    for (const e of edgesOf(id)) edges.move(e.id, ...lineOf(e));
  }
  const boxOf = ({ node: { x, y, w, h: hh } }) => ({ x, y, w, h: hh });
  function setBox(en, box) { Object.assign(en.node, box); place(en); size(en); moveEdges(en.node.id); placePanels(); }

  // ---------- selection ----------
  function placePanels() {
    if (selectedEdge) {
      const e = edges.get(selectedEdge), [a, b] = lineOf(e);
      linePanel.place(viewport.toScreen((a.x + b.x) / 2, (a.y + b.y) / 2));
    }
    const en = onlyShape();
    if (en) boxPanel.place(shapeAnchor(en));
  }
  function onlyShape() { const en = selected.size === 1 ? entries.get([...selected][0]) : null; return en?.node.kind === "shape" ? en : null; }
  // Above the shape's own buttons, which stay 22px on screen at any zoom.
  function shapeAnchor(en) { const p = viewport.toScreen(en.node.x + en.node.w / 2, en.node.y); return { x: p.x, y: p.y - 30 }; }
  function setSelection(ids) {
    for (const id of selected) entries.get(id)?.el.classList.remove("is-selected");
    selected = new Set(ids);
    for (const id of selected) entries.get(id)?.el.classList.add("is-selected");
    if (selected.size && selectedEdge) selectEdge(null);
    const en = onlyShape();
    if (en) boxPanel.show(en.node.id, en.node.config, shapeAnchor(en)); else boxPanel.hide();
  }
  function selectEdge(id) {
    selectedEdge = id; edges.select(id);
    if (!id) return linePanel.hide();
    setSelection([]);
    linePanel.show(id, edges.get(id).style);
    placePanels();
  }
  function clearSelection() { setSelection([]); selectEdge(null); }
  function setZ(en, z) { en.node.z_index = z; en.el.style.zIndex = String(z + 1); store.saveNode(en.node.id, { z_index: z }); } // lines are at 0
  function toFront(en) { if (en.node.z_index < topZ || topZ === 0) setZ(en, ++topZ); }
  function toBack(en) { setZ(en, Math.min(0, ...[...entries.values()].filter((o) => o !== en).map((o) => o.node.z_index)) - 1); }

  // ---------- building ----------
  function button(cls, label, content, onclick) {
    return h("button.canvas-ctl" + cls, { type: "button", title: label, "aria-label": label, html: content, onclick: onclick && ((e) => { e.stopPropagation(); onclick(); }) });
  }
  function chrome(en) {
    const { node } = en;
    const link = button(".canvas-btn", "Drag to another item to connect them", ICON.connect);
    link.addEventListener("pointerdown", (e) => beginConnect(e, en));
    en.lockBtn = button(".canvas-btn.canvas-lock", "Lock", ICON.unlocked, () => { node.locked = !node.locked; showLock(en); store.saveNode(node.id, { locked: node.locked }); });
    return h("div.canvas-chrome", {}, h("div.canvas-chrome-row", {},
      button(".canvas-grip", "Move", "⠿"),
      node.kind === "shape" ? [button(".canvas-btn", "Send to back", ICON.back, () => toBack(en)), button(".canvas-btn", "Bring to front", ICON.front, () => toFront(en))] : null,
      link, en.lockBtn, button(".canvas-btn.canvas-del", "Take off the canvas", "×", () => removeNodes([node.id]))));
  }
  function showLock(en) {
    const on = en.node.locked, label = on ? "Unlock" : "Lock";
    en.el.classList.toggle("is-locked", on);
    en.lockBtn.innerHTML = on ? ICON.locked : ICON.unlocked;
    en.lockBtn.title = label; en.lockBtn.setAttribute("aria-label", label); en.lockBtn.classList.toggle("on", on);
  }
  function paintShape(en) {
    const c = en.node.config;
    Object.assign(en.el.style, { borderRadius: c.shape === "ellipse" ? "50%" : "0", background: c.fill || "transparent", border: c.stroke ? `${c.strokeWidth || SHAPE_STYLE.strokeWidth}px solid ${c.stroke}` : "none" });
  }
  function textBody(en) {
    // Plain text both ways (textContent, never HTML).
    const t = h("div.canvas-write", { "data-placeholder": "Double-click to write…" });
    t.textContent = en.node.content;
    t.addEventListener("paste", (e) => { e.preventDefault(); insertPlain(e.clipboardData.getData("text/plain")); });
    t.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); t.blur(); }
      if (e.key === "Enter") { e.preventDefault(); insertPlain("\n"); }
    });
    // Saved as it is written, so closing Explore mid-sentence keeps it.
    const save = () => { if (entries.has(en.node.id) && t.textContent !== en.node.content) { en.node.content = t.textContent; store.saveNode(en.node.id, { content: en.node.content }); } };
    t.addEventListener("input", save);
    t.addEventListener("blur", () => { t.contentEditable = "false"; en.el.classList.remove("is-editing"); save(); });
    en.text = t;
    return t;
  }
  function editText(en) {
    en.text.contentEditable = "true"; en.el.classList.add("is-editing"); en.text.focus();
    const r = document.createRange(); r.selectNodeContents(en.text); r.collapse(false);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  }
  function mount(node) {
    const en = { node, el: null, body: h("div.canvas-body"), text: null, lockBtn: null };
    en.el = h("div.canvas-node.canvas-" + node.kind + (node.config?.stage ? ".is-stage" : ""), { "data-id": node.id }, en.body, chrome(en));
    en.el.style.zIndex = String(node.z_index + 1);
    if (node.kind === "text") en.body.append(textBody(en));
    else if (node.kind === "shape") paintShape(en);
    else en.body.append(draw(node));
    const nub = h("div.canvas-resize", { "aria-hidden": "true" });
    nub.addEventListener("pointerdown", (e) => beginResize(e, en));
    en.el.append(nub);
    en.el.addEventListener("pointerdown", (e) => beginDrag(e, en));
    en.el.addEventListener("dblclick", (e) => { if (e.target.closest(".canvas-ctl, .canvas-live")) return; if (en.text) editText(en); else if (node.kind !== "shape") open(node); });
    place(en); size(en); showLock(en);
    world.append(en.el); entries.set(node.id, en);
    topZ = Math.max(topZ, node.z_index);
    return en;
  }
  const mountEdge = (e) => edges.add(e, ...lineOf(e));

  // ---------- gestures ----------
  function begin(e, g, captureEl) {
    gesture = { id: e.pointerId, x0: e.clientX, y0: e.clientY, on: false, captureEl, ...g };
    try { captureEl.setPointerCapture(e.pointerId); } catch { /* the window listeners still follow it */ }
  }
  function beginDrag(e, en) {
    if (!e.isPrimary || e.button !== 0 || gesture || e.shiftKey || e.target.closest(".canvas-btn")) return;
    // Pressing one of several selected items keeps the group and drags all of it.
    const group = selected.has(en.node.id) && selected.size > 1;
    if (!group) setSelection([en.node.id]);
    if (en.node.kind !== "shape") toFront(en); // shapes are usually grounds: they only move in the stack when asked
    if (en.node.locked && !group) return;
    if (e.target.closest('[contenteditable="true"], .canvas-live')) return;
    const movers = (group ? [...selected].map((id) => entries.get(id)) : [en]).filter((m) => !m.node.locked);
    if (movers.length) begin(e, { kind: "drag", start: viewport.toWorld(e.clientX, e.clientY), movers, from: movers.map(boxOf) }, en.el);
  }
  function beginResize(e, en) {
    const ratio = KEEPS_RATIO[en.node.kind];
    if (!e.isPrimary || e.button !== 0 || gesture || en.node.locked || (e.shiftKey && !ratio)) return;
    e.stopPropagation(); setSelection([en.node.id]);
    begin(e, { kind: "resize", start: viewport.toWorld(e.clientX, e.clientY), movers: [en], from: [boxOf(en)] }, e.currentTarget);
  }
  function beginConnect(e, en) {
    if (!e.isPrimary || e.button !== 0 || gesture) return;
    e.stopPropagation(); setSelection([en.node.id]);
    begin(e, { kind: "connect", en }, e.currentTarget);
  }
  function beginMarquee(e) {
    if (gesture) return;
    const box = h("div.canvas-marquee", { hidden: true }); container.append(box);
    begin(e, { kind: "marquee", box }, container);
  }
  function beginDraw(e) {
    if (!tool || gesture) return false;
    const box = h("div.canvas-draw", { hidden: true }); box.style.borderRadius = tool === "ellipse" ? "50%" : "0"; world.append(box);
    begin(e, { kind: "draw", shape: tool, box, start: viewport.toWorld(e.clientX, e.clientY) }, container);
    return true;
  }
  const spanOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

  function move(e) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture;
    if (!g.on) {
      if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < DRAG_THRESHOLD) return;
      g.on = true;
      if (g.box) g.box.hidden = false;
      if (g.kind === "marquee") clearSelection();
      container.classList.add("is-busy");
      for (const m of g.movers || []) m.el.classList.add("is-active");
    }
    const at = viewport.toWorld(e.clientX, e.clientY);
    if (g.kind === "drag") {
      g.movers.forEach((m, i) => setBox(m, { x: g.from[i].x + at.x - g.start.x, y: g.from[i].y + at.y - g.start.y }));
    } else if (g.kind === "resize") {
      const [m] = g.movers, [b] = g.from;
      let w = Math.max(MIN_W, b.w + at.x - g.start.x), hh = Math.max(MIN_H, b.h + at.y - g.start.y);
      if (KEEPS_RATIO[m.node.kind]) {
        const wide = Math.abs(w / b.w - 1) >= Math.abs(hh / b.h - 1);
        if (e.shiftKey) { if (wide) hh = b.h; else w = b.w; }
        else { const k = Math.max(wide ? w / b.w : hh / b.h, Math.min(1, Math.max(MIN_W / b.w, MIN_H / b.h))); w = b.w * k; hh = b.h * k; }
      }
      setBox(m, { w, h: hh });
    } else if (g.kind === "connect") {
      edges.showDraft(centreOf(g.en.node), at);
    } else if (g.kind === "marquee") {
      const r = container.getBoundingClientRect(), s = spanOf({ x: g.x0, y: g.y0 }, { x: e.clientX, y: e.clientY });
      Object.assign(g.box.style, { left: s.x - r.left + "px", top: s.y - r.top + "px", width: s.w + "px", height: s.h + "px" });
      const b = spanOf(viewport.toWorld(g.x0, g.y0), at);
      setSelection([...entries.values()].filter(({ node: n }) => n.x < b.x + b.w && n.x + n.w > b.x && n.y < b.y + b.h && n.y + n.h > b.y).map((en) => en.node.id));
    } else if (g.kind === "draw") {
      let dx = at.x - g.start.x, dy = at.y - g.start.y;
      if (e.shiftKey) { const s = Math.max(Math.abs(dx), Math.abs(dy)); dx = dx < 0 ? -s : s; dy = dy < 0 ? -s : s; } // a square or a circle
      g.rect = spanOf(g.start, { x: g.start.x + dx, y: g.start.y + dy });
      Object.assign(g.box.style, { transform: `translate(${g.rect.x}px, ${g.rect.y}px)`, width: g.rect.w + "px", height: g.rect.h + "px" });
    }
  }
  function end(e) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture, done = e.type === "pointerup";
    if (done) move(e); // a quick flick can end between frames
    gesture = null;
    container.classList.remove("is-busy"); edges.hideDraft(); g.box?.remove();
    for (const m of g.movers || []) m.el.classList.remove("is-active");
    if (g.captureEl.hasPointerCapture(g.id)) g.captureEl.releasePointerCapture(g.id);
    if (!g.on) return;
    if (g.movers) {
      if (!done) return g.movers.forEach((m, i) => setBox(m, g.from[i]));
      for (const m of g.movers) store.saveNode(m.node.id, boxOf(m));
      pushUndo({ type: "box", items: g.movers.map((m, i) => ({ id: m.node.id, box: g.from[i] })) });
    } else if (done && g.kind === "connect") {
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest(".canvas-node")?.dataset.id;
      if (target && target !== g.en.node.id) connect(g.en.node.id, target);
    } else if (done && g.kind === "draw") {
      addNode({ kind: "shape", ...g.rect, w: Math.max(MIN_W, g.rect.w), h: Math.max(MIN_H, g.rect.h), config: { shape: g.shape, ...SHAPE_STYLE } });
    }
  }

  function setTool(next) { if (next === tool) return; tool = next; container.classList.toggle("is-drawing", !!tool); for (const f of toolListeners) f(tool); }

  // ---------- adding, removing, undo ----------
  // record: false is undo putting something back, which must not become an undo step itself.
  async function addNode(fields, { record = true, select = true } = {}) {
    try {
      const en = mount(await store.addNode({ ...SIZE[fields.kind], z_index: ++topZ, ...fields }));
      if (select) setSelection([en.node.id]);
      onCount(entries.size);
      if (record) pushUndo({ type: "add", id: en.node.id });
      return en.node;
    } catch (e) { onStatus(e.message); return null; }
  }
  function unmount(id) { entries.get(id).el.remove(); for (const e of edgesOf(id)) dropEdge(e.id); entries.delete(id); }
  function dropEdge(id) { if (selectedEdge === id) selectEdge(null); edges.remove(id); }
  async function removeNodes(ids, { record = true } = {}) {
    ids = ids.filter((id) => entries.has(id));
    const nodes = ids.map((id) => ({ ...entries.get(id).node }));
    const lost = edges.all().filter((e) => ids.includes(e.source_id) || ids.includes(e.target_id));
    setSelection([...selected].filter((id) => !ids.includes(id)));
    ids.forEach(unmount); onCount(entries.size);
    if (record && nodes.length) pushUndo({ type: "delete", nodes, edges: lost });
    for (const id of ids) await store.deleteNode(id).catch((e) => onStatus(e.message));
  }
  async function connect(a, b, { record = true, style = {} } = {}) {
    if (edgesOf(a).some((e) => e.source_id === b || e.target_id === b)) return;
    try {
      const e = await store.addEdge(a, b, style);
      if (!entries.has(a) || !entries.has(b)) return;
      mountEdge(e);
      if (record) pushUndo({ type: "connect", id: e.id });
      else return e.id;
    } catch (x) { onStatus(x.message); }
  }
  async function removeEdge(id, { record = true } = {}) {
    const e = edges.get(id); if (!e) return;
    dropEdge(id);
    if (record) pushUndo({ type: "delete", nodes: [], edges: [e] });
    await store.deleteEdge(id).catch((x) => onStatus(x.message));
  }
  /** Several additions, moves and connections as one undo step. link and the returned map use the keys in add. */
  async function addGroup({ add, link, unlink = [], move: moves = [], style }) {
    if (undoing) return null;
    undoing = true; // no undo halfway through
    const ids = {}, lines = [];
    const from = moves.map(({ id }) => ({ id, box: boxOf(entries.get(id)) }));
    let whole = true;
    try {
      for (const e of unlink) await removeEdge(e.id, { record: false });
      for (const { id, box } of moves) moveTo(id, box);
      for (const { key, fields } of add) {
        const n = await addNode(fields, { record: false, select: false });
        if (n) ids[key] = n.id; else { whole = false; break; }
      }
      for (const [a, b] of link) {
        const s = ids[a] || a, t = ids[b] || b;
        if (!entries.has(s) || !entries.has(t)) continue;
        const id = await connect(s, t, { record: false, style });
        if (id) lines.push(id);
      }
    } finally {
      undoing = false;
      if (unlink.length || moves.length || lines.length || Object.keys(ids).length) pushUndo({ type: "group", nodes: Object.values(ids), edges: lines, lost: unlink, items: from });
    }
    return whole ? ids : null;
  }
  // Something put back gets a new id; earlier undo steps have to follow it.
  function rename(from, to) { undoStack = JSON.parse(JSON.stringify(undoStack).replaceAll(`"${from}"`, `"${to}"`)); }
  function moveTo(id, box) { const en = entries.get(id); if (en) { setBox(en, box); store.saveNode(id, box); } }
  async function restoreEdges(lost, ids = {}) {
    for (const e of lost) {
      const s = ids[e.source_id] || e.source_id, t = ids[e.target_id] || e.target_id;
      if (!entries.has(s) || !entries.has(t)) continue;
      const id = await connect(s, t, { record: false, style: e.style });
      if (id) rename(e.id, id);
    }
  }
  let undoing = false;
  async function undo() {
    const a = undoing ? null : undoStack.pop();
    if (!a) return;
    undoing = true;
    try {
      if (a.type === "add") await removeNodes([a.id], { record: false });
      else if (a.type === "connect") await removeEdge(a.id, { record: false });
      else if (a.type === "group") {
        for (const id of a.edges) await removeEdge(id, { record: false });
        await removeNodes(a.nodes, { record: false });
        for (const { id, box } of a.items) moveTo(id, box);
        await restoreEdges(a.lost);
      } else if (a.type === "box") {
        for (const { id, box } of a.items) moveTo(id, box);
      } else {
        const ids = {};
        for (const n of a.nodes) { const back = await addNode(n, { record: false }); if (back) { ids[n.id] = back.id; rename(n.id, back.id); } }
        await restoreEdges(a.edges, ids);
        setSelection(Object.values(ids));
      }
    } finally { undoing = false; }
  }

  // Capture phase: a key the canvas uses must not also reach the page (Esc there closes Explore).
  function keydown(e) {
    if (isTyping(e.target) || document.querySelector("dialog[open]")) return;
    const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === "Escape") {
      if (tool) { take(); setTool(null); } else if (selected.size || selectedEdge) { take(); clearSelection(); }
    } else if (e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey) && !e.shiftKey) { take(); undo(); }
    else if (e.key === "Delete" || e.key === "Backspace") {
      if (selectedEdge) { take(); removeEdge(selectedEdge); } else if (selected.size) { take(); removeNodes([...selected]); }
    }
  }
  function pressEmpty(e) { if ((e.target === world || e.target === container) && !e.shiftKey) clearSelection(); }

  addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  addEventListener("keydown", keydown, true);
  container.addEventListener("pointerdown", pressEmpty);
  viewport.onMarquee(beginMarquee); viewport.onDraw(beginDraw);

  return {
    load({ nodes, edges: lines }) { nodes.forEach(mount); lines.filter((e) => entries.has(e.source_id) && entries.has(e.target_id)).forEach(mountEdge); onCount(entries.size); },
    addNode, addGroup, undo, setTool,
    items: () => ({ nodes: [...entries.values()].map((en) => en.node), edges: edges.all() }),
    onTool(f) { toolListeners.add(f); },
    count: () => entries.size,
    /** Explore's data changed elsewhere: redraw images and cards, drop what no longer exists. */
    refresh(exists) {
      const gone = [...entries.values()].filter((en) => !exists(en.node)).map((en) => en.node.id);
      if (gone.length) { setSelection([...selected].filter((id) => !gone.includes(id))); gone.forEach(unmount); onCount(entries.size); }
      for (const en of entries.values()) if (en.node.kind === "card") en.body.replaceChildren(draw(en.node));
    },
    /** The box round everything, or round the items with these ids. */
    bounds(ids) {
      const all = [...entries.values()].map((en) => en.node).filter((n) => !ids || ids.includes(n.id));
      if (!all.length) return null;
      const x = Math.min(...all.map((n) => n.x)), y = Math.min(...all.map((n) => n.y));
      return { x, y, w: Math.max(...all.map((n) => n.x + n.w)) - x, h: Math.max(...all.map((n) => n.y + n.h)) - y };
    },
    destroy() {
      if (world.contains(document.activeElement)) document.activeElement.blur(); // saves text being written
      removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      removeEventListener("keydown", keydown, true);
    },
  };
}
