// A project's canvas (#canvas/<project id>): a free-form board next to its plan and journal. This
// assembles the parts and knows about Explore's data; viewport/nodes/edges only know the canvas.
import { h, store as data, by, act, api, refresh, linked, mediaSrc, LABEL, empty } from "../ui.js";
import { projectTabs, showTask } from "../projects.js";
import { createViewport, isTyping } from "./viewport.js";
import { createStore } from "./store.js";
import { createNodes, SIZE } from "./nodes.js";
import { createPalette } from "./palette.js";
import { planChanges } from "./plan.js";
import { imageOf, textOf, refKind, sourceOf } from "./archive.js";

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_BYTES = 12e6; // what the server takes
const TABLE = { task: "tasks", resource: "resources", idea: "ideas" };
const ideaTitle = (i) => i.title || i.text;

let current = null; // { id, el, refresh, destroy }

/** The page for the router. The same element comes back on every redraw, so a drag or half-written note survives it. */
export function canvasPage(id) {
  if (!by.projects[id]) { closeCanvas(); return empty("That project doesn't exist any more.", h("a.key", { href: "#projects" }, "All projects")); }
  if (current?.id !== id) { closeCanvas(); current = build(id); } else current.refresh();
  return current.el;
}
export function closeCanvas() { const c = current; current = null; c?.destroy(); }

function build(id) {
  const surface = h("div"), status = h("p.canvas-status", { role: "status" });
  const hint = h("div.canvas-hint", { hidden: true }, h("p", {}, "Nothing here yet. Drop or paste images, or press Add for text, shapes, this project's plan or references from the fashion archive."),
    h("p.small", {}, "Drag to pan · scroll to zoom · Shift-drag to select several · ⌘Z to undo"));
  const root = h("div.canvas-root", {}, surface, hint, status);
  const title = h("h1"), tabs = h("div");
  const el = h("div.canvas-page", {}, h("header.canvas-head", {}, h("p.eyebrow", {}, h("a", { href: "#projects" }, "Projects"), " /"), title, tabs), root);
  let gone = false, nodes = null, palette = null, timer = null;
  function say(text) { status.textContent = text; clearTimeout(timer); if (text) timer = setTimeout(() => { status.textContent = ""; }, 7000); }

  const viewport = createViewport(surface);
  const zoom = h("span");
  const viewBtn = (text, label, onclick) => h("button.icon", { type: "button", title: label, "aria-label": label, onclick }, text);
  root.append(h("div.canvas-view", {}, viewBtn("−", "Zoom out", () => viewport.zoomBy(0.8)), zoom, viewBtn("+", "Zoom in", () => viewport.zoomBy(1.25)),
    viewBtn("Show all", "Show everything", () => viewport.fit(nodes?.bounds())), viewBtn("Undo", "Undo (⌘Z)", () => nodes?.undo())));
  viewport.onChange((k) => { zoom.textContent = Math.round(k * 100) + "%"; });
  const store = createStore(id, say);

  // ---------- what images and cards look like ----------
  const thing = (n) => (n.kind === "image" ? by.media[n.media_id] : by[TABLE[n.entity_type]][n.entity_id]);
  const exists = (n) => n.kind === "text" || n.kind === "shape" || !!thing(n);
  function draw(n) {
    const x = thing(n);
    if (n.kind === "image") return h("img", { src: mediaSrc(x), alt: x.caption || LABEL.media[x.kind], title: x.caption || "", draggable: "false" });
    if (n.entity_type === "task") {
      const done = x.status === "completed";
      return h("div.canvas-card-in" + (done ? ".done" : ""), {}, h("p.lbl", {}, "Task · " + LABEL.task[x.status]),
        h("label", {}, h("input.canvas-live", { type: "checkbox", checked: done, "aria-label": "Done: " + x.title, onchange: (e) => act("PUT", "tasks/" + x.id, { status: e.target.checked ? "completed" : "ready" }).catch(() => {}) })), h("p", {}, x.title));
    }
    if (n.entity_type === "resource") return h("div.canvas-card-in", {}, h("p.lbl", {}, LABEL.resource[x.kind]), h("p", {}, x.title),
      x.url ? h("a.small.canvas-live", { href: x.url, target: "_blank", rel: "noopener" }, "Open") : null);
    return h("div.canvas-card-in", {}, h("p.lbl", {}, "Idea"), h("p", {}, ideaTitle(x)));
  }
  function open(n) {
    if (n.kind === "image") return lightbox(thing(n));
    if (n.entity_type === "task") { showTask(n.entity_id); location.hash = "#project/" + id; } else location.hash = `#${n.entity_type}/${n.entity_id}`;
  }
  function lightbox(m) {
    const dlg = h("dialog.canvas-lightbox", { onclick: () => dlg.close(), onclose: () => dlg.remove() }, h("img", { src: mediaSrc(m), alt: m.caption || "" }), m.caption ? h("p", {}, m.caption) : null);
    document.body.append(dlg); dlg.showModal();
  }

  // ---------- the Add panel's lists ----------
  function items(q) {
    const s = data.s, p = by.projects[id], hit = (...t) => !q || t.join(" ").toLowerCase().includes(q);
    const mine = new Set(linked("resource_projects", id, 1));
    const card = (type, x, label, kind) => ({ fields: { kind: "card", entity_type: type, entity_id: x.id }, label, kind });
    return {
      images: s.media.filter((m) => m.project_id === id && hit(m.caption, LABEL.media[m.kind])).map((m) => ({ fields: { kind: "image", media_id: m.id }, src: mediaSrc(m), label: m.caption || LABEL.media[m.kind] })),
      cards: [
        ...s.tasks.filter((t) => t.project_id === id && hit(t.title)).map((t) => card("task", t, t.title, "Task")),
        // The rest of the library and the ideas turn up when searched for.
        ...s.resources.filter((r) => r.status !== "archived" && (q || mine.has(r.id)) && hit(r.title, r.author)).map((r) => card("resource", r, r.title, LABEL.resource[r.kind])),
        ...s.ideas.filter((i) => i.status !== "archived" && (q || i.id === p.idea_id) && hit(i.title, i.text)).map((i) => card("idea", i, ideaTitle(i).slice(0, 80), "Idea")),
      ],
    };
  }

  // ---------- the plan ----------
  /** True once the plan is on the canvas and in view. */
  async function addPlan() {
    const mine = (x) => x.project_id === id, tasks = data.s.tasks.filter(mine);
    if (!tasks.length) { say("This project has no tasks yet. Add some on the Plan tab first."); return false; }
    const { add, link, unlink, move, cards } = planChanges({ stages: data.s.milestones.filter(mine), tasks, ...nodes.items(), card: SIZE.card });
    const ids = await nodes.addGroup({ add, link, unlink, move, style: { arrowhead: "target", shape: "curved", plan: true } });
    if (gone || !ids) return false;
    viewport.fit(nodes.bounds([...cards.map((c) => ids[c] || c), ...Object.values(ids)]));
    if (!add.length && !link.length && !unlink.length) say("The plan is already here, in order.");
    return true;
  }

  // ---------- references from the fashion archive ----------
  async function addReference(ref, at) {
    try {
      if (refKind(ref) === "text") return await nodes.addNode({ kind: "text", content: await textOf(ref), h: 200, ...at });
      let m = data.s.media.find((x) => x.project_id === id && x.url === sourceOf(ref));
      if (!m) {
        say(`Copying ${ref.title}…`);
        const picture = await imageOf(ref, { types: TYPES, maxBytes: MAX_BYTES });
        m = await api("POST", "media", { data_url: await readFile(picture), project_id: id, kind: "inspiration", caption: (ref.title || "").slice(0, 1000), url: sourceOf(ref) });
        await refresh();
        if (gone) return null;
        say("");
      }
      return await addNode({ kind: "image", media_id: m.id, ...at });
    } catch (e) { say(`${ref.title} wasn't added: ${e.message}`); return null; }
  }

  // ---------- images from files and the clipboard ----------
  const readFile = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error("couldn't be read")); r.readAsDataURL(f); });
  /** 240 wide (or tall, for portraits) in the picture's own proportions. */
  const shapeOf = (src) => new Promise((res) => {
    const i = new Image();
    i.onload = () => { const k = SIZE.image.w / Math.max(i.naturalWidth, i.naturalHeight, 1); res({ w: Math.max(80, i.naturalWidth * k), h: Math.max(50, i.naturalHeight * k) }); };
    i.onerror = () => res(SIZE.image);
    i.src = src;
  });
  async function addFiles(files, at) {
    let k = 0;
    for (const f of files) {
      const name = f.name || "That image";
      if (!TYPES.includes(f.type)) { say(`${name} can't go on the canvas: JPEG, PNG, WebP or GIF images only.`); continue; }
      if (f.size > MAX_BYTES) { say(`${name} is too large (12 MB at most).`); continue; }
      const off = (k++ % 6) * 26;
      try {
        say(`Adding ${name}…`);
        const m = await api("POST", "media", { data_url: await readFile(f), project_id: id, kind: "inspiration" });
        await refresh(); // so the image is known before it is drawn
        if (gone) return;
        await addNode({ kind: "image", media_id: m.id, x: at.x + off, y: at.y + off });
        say("");
      } catch (e) { say(`${name} wasn't added: ${e.message}`); }
    }
  }
  /** Every way of adding goes through here, so an image from the panel gets its own proportions too. */
  async function addNode(fields) {
    const box = fields.kind === "image" ? await shapeOf(mediaSrc(by.media[fields.media_id])) : {};
    return gone ? null : nodes.addNode({ ...box, ...fields });
  }
  function pickFiles(at) {
    const i = h("input", { type: "file", accept: TYPES.join(","), multiple: true, onchange: () => addFiles([...i.files], at) });
    i.click();
  }
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  let depth = 0;
  const lit = (on) => surface.classList.toggle("is-drop-target", on);
  surface.addEventListener("dragenter", (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; lit(true); } });
  surface.addEventListener("dragover", (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
  surface.addEventListener("dragleave", (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; lit(false); } });
  surface.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; lit(false);
    if (nodes) addFiles([...e.dataTransfer.files], viewport.toWorld(e.clientX, e.clientY));
  });
  function paste(e) {
    if (!nodes || isTyping(e.target) || document.querySelector("dialog[open]")) return;
    const c = viewport.centre(), at = viewport.toWorld(c.x, c.y), files = [...e.clipboardData.files], text = e.clipboardData.getData("text/plain").trim();
    if (files.length) { e.preventDefault(); addFiles(files, { x: at.x - 120, y: at.y - 120 }); }
    else if (text) { e.preventDefault(); nodes.addNode({ kind: "text", content: text.slice(0, 20000), x: at.x - 120, y: at.y - 60 }); }
  }
  addEventListener("paste", paste);

  // ---------- frame ----------
  function fitHeight() { if (el.isConnected) el.style.height = Math.max(320, innerHeight - el.getBoundingClientRect().top) + "px"; }
  addEventListener("resize", fitHeight);
  function head() { title.textContent = by.projects[id].title; tabs.replaceChildren(projectTabs(id, "canvas")); }
  head();

  requestAnimationFrame(async () => {
    fitHeight();
    let saved;
    try { saved = await store.load(); } catch (e) { status.textContent = "The canvas couldn't be loaded: " + e.message; return; }
    if (gone) return;
    nodes = createNodes({ viewport, store, draw, open, onStatus: say, onCount: (n) => { hint.hidden = n > 0; } });
    nodes.load({ nodes: saved.nodes.filter(exists), edges: saved.edges });
    viewport.fit(nodes.bounds());
    palette = createPalette({ root, viewport, nodes: { ...nodes, addNode }, items, pickFiles, addPlan, addReference });
  });

  return {
    id, el,
    refresh() { head(); requestAnimationFrame(fitHeight); nodes?.refresh(exists); palette?.refresh(); },
    destroy() {
      gone = true; clearTimeout(timer);
      nodes?.destroy(); palette?.destroy(); viewport.destroy(); store.destroy();
      removeEventListener("paste", paste); removeEventListener("resize", fitHeight);
    },
  };
}
