// The map of ideas: each idea beside what it could be used for (projects, interests, your own groups),
// joined by lines, and to the ideas it is related to. graphOf and layout are plain sums, tested by test_idea_map.mjs.
import { h, tagsOf, by, store, api, act, ago } from "./ui.js";
import { createViewport } from "./canvas/viewport.js";
import { nameOf, noteOf, siteOf, thumbOf } from "../food/ideas.js";

const hubSize = (name) => ({ w: Math.min(280, Math.max(90, name.length * 12 + 36)), h: name.length * 12 > 244 ? 66 : 40 });
const CARD = { w: 210, h: 82, thumb: 118 }, GAP = 26;

/** s: {ideas, interests, projects, tags: {ideaId: [..]}, links: {interests, projects, ideas: [[a, b]]}} -> {nodes, edges} */
export function graphOf(s) {
  const nodes = [], edges = [], at = new Map();
  const add = (n) => { nodes.push(n); at.set(n.id, n); return n; };
  for (const i of s.ideas) if (i.status !== "archived") add({ id: "idea:" + i.id, kind: "idea", ref: i.id, w: CARD.w, h: CARD.h + (thumbOf(i.url) ? CARD.thumb : 0) });
  const join = (idea, kind, ref, name) => {
    const a = "idea:" + idea, b = kind + ":" + (kind === "tag" ? ref.toLowerCase() : ref);
    if (!at.has(a) || !name || edges.some((e) => e.a === a && e.b === b)) return;
    if (!at.has(b)) add({ id: b, kind, ref, name, ...hubSize(name) });
    edges.push({ a, b });
  };
  const live = Object.fromEntries(s.projects.map((p) => [p.id, p.title])), ints = Object.fromEntries(s.interests.map((x) => [x.id, x.name]));
  for (const [i, p] of s.links.projects) join(i, "project", p, live[p]);
  for (const i of s.ideas) if (i.project_id) join(i.id, "project", i.project_id, live[i.project_id]); // what it became
  for (const [i, x] of s.links.interests) join(i, "interest", x, ints[x]);
  for (const i of s.ideas) for (const t of s.tags[i.id] || []) join(i.id, "tag", t, "#" + t);
  for (const [a, b] of s.links.ideas) if (at.has("idea:" + a) && at.has("idea:" + b)) edges.push({ a: "idea:" + a, b: "idea:" + b, related: true });
  return { nodes, edges };
}

/** The model's map: the same ideas, beside its own categories (ideasort.py) and joined where it sees a link. */
export function modelGraph(ideas, sort) {
  const nodes = ideas.filter((i) => i.status !== "archived").map((i) => ({ id: "idea:" + i.id, kind: "idea", ref: i.id, w: CARD.w, h: CARD.h + (thumbOf(i.url) ? CARD.thumb : 0) }));
  const here = new Set(nodes.map((n) => n.id)), edges = [];
  sort.categories.forEach((c, k) => {
    const mine = c.ideas.map((i) => "idea:" + i).filter((i) => here.has(i));
    if (!mine.length) return;
    nodes.push({ id: "category:" + k, kind: "category", name: c.name, why: c.why, ...hubSize(c.name) });
    for (const a of mine) edges.push({ a, b: "category:" + k });
  });
  for (const l of sort.links) if (here.has("idea:" + l.a) && here.has("idea:" + l.b)) edges.push({ a: "idea:" + l.a, b: "idea:" + l.b, related: true, why: l.why });
  return { nodes, edges };
}

const hits = (a, b, gap) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + gap;

/** Gives every node an x and y (its middle). The same ideas always land in the same places.
 *  wide: 1 for the whole page, 0 for half of it. */
export function layout({ nodes, edges }, wide = 1) {
  const deg = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) { deg.set(e.a, deg.get(e.a) + 1); deg.set(e.b, deg.get(e.b) + 1); }
  const tied = nodes.filter((n) => deg.get(n.id)).sort((a, b) => deg.get(b.id) - deg.get(a.id) || (a.id < b.id ? -1 : 1));
  const loose = nodes.filter((n) => !deg.get(n.id)), at = new Map(nodes.map((n) => [n.id, n]));
  tied.forEach((n, i) => { const r = 110 * Math.sqrt(i), t = i * 2.39996; n.x = r * Math.cos(t) * (1.2 + 0.6 * wide); n.y = r * Math.sin(t); });
  // springs along the lines, everything else pushed apart, a slight pull to the middle; settles as it cools
  for (let step = 0, N = 300; step < N; step++) {
    const cool = 1 - step / N;
    for (const n of tied) { n.fx = -n.x * (0.02 - 0.014 * wide); n.fy = -n.y * (0.02 + 0.015 * wide); }
    for (let i = 0; i < tied.length; i++) for (let j = i + 1; j < tied.length; j++) {
      const a = tied[i], b = tied[j], dx = a.x - b.x || 0.1, dy = a.y - b.y || 0.1, d2 = Math.max(400, dx * dx + dy * dy), f = 60000 / d2 / Math.sqrt(d2);
      a.fx += dx * f; a.fy += dy * f; b.fx -= dx * f; b.fy -= dy * f;
    }
    for (const e of edges) {
      const a = at.get(e.a), b = at.get(e.b), dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = ((d - 210) / d) * 0.09;
      a.fx += dx * f; a.fy += dy * f; b.fx -= dx * f; b.fy -= dy * f;
    }
    for (const n of tied) { const m = Math.hypot(n.fx, n.fy) || 1, k = Math.min(m, 60 * cool + 1) / m; n.x += n.fx * k; n.y += n.fy * k; }
  }
  // no card over another: push each overlapping pair apart the short way
  for (let pass = 0, moved = true; moved && pass < 600; pass++) {
    moved = false;
    for (let i = 0; i < tied.length; i++) for (let j = i + 1; j < tied.length; j++) {
      const a = tied[i], b = tied[j];
      if (!hits(a, b, GAP - 1)) continue;
      moved = true;
      const ox = (a.w + b.w) / 2 + GAP - Math.abs(a.x - b.x), oy = (a.h + b.h) / 2 + GAP - Math.abs(a.y - b.y);
      if (ox < oy) { const d = (a.x < b.x ? -ox : ox) / 2; a.x += d; b.x -= d; } else { const d = (a.y < b.y ? -oy : oy) / 2; a.y += d; b.y -= d; }
    }
  }
  // ideas with nothing in common yet wait in rows underneath
  const box = boundsOf(tied) || { x: 0, y: 0, w: 0, h: 0 }, per = Math.max(wide ? 4 : 3, Math.min(8, Math.floor(box.w / (CARD.w + GAP)))), rows = [];
  loose.forEach((n, i) => { (rows[Math.floor(i / per)] ||= []).push(n); });
  let y = tied.length ? box.y + box.h + 110 : 0;
  const left = box.x + box.w / 2 - (Math.min(per, loose.length) * (CARD.w + GAP) - GAP) / 2;
  for (const row of rows) {
    row.forEach((n, k) => { n.x = left + k * (CARD.w + GAP) + n.w / 2; n.y = y + n.h / 2; });
    y += Math.max(...row.map((n) => n.h)) + GAP;
  }
  return { nodes, edges, loose: loose.length && tied.length ? { x: left, y: box.y + box.h + 78 } : null };
}
export function boundsOf(nodes) {
  if (!nodes.length) return null;
  const x = Math.min(...nodes.map((n) => n.x - n.w / 2)), y = Math.min(...nodes.map((n) => n.y - n.h / 2));
  return { x, y, w: Math.max(...nodes.map((n) => n.x + n.w / 2)) - x, h: Math.max(...nodes.map((n) => n.y + n.h / 2)) - y };
}

const shown = { mine: null, model: null }; // kept between redraws, so saving something doesn't lose your place on a map
const close = (which) => { shown[which]?.viewport.destroy(); shown[which] = null; };
export function closeIdeaMap() { close("mine"); close("model"); }

const SVG = "http://www.w3.org/2000/svg";
/** One map. Lighting an idea lights it on the other map too, when both are up. */
function drawMap(which, key, graph, wide, looseText) {
  if (shown[which]?.key === key) return shown[which].el;
  close(which);
  const surface = h("div"), viewport = createViewport(surface), g = layout(graph, wide), els = new Map();
  const svg = document.createElementNS(SVG, "svg"), at = new Map(g.nodes.map((n) => [n.id, n]));
  svg.setAttribute("class", "map-lines");
  const lines = g.edges.map((e) => {
    const l = document.createElementNS(SVG, "line"), a = at.get(e.a), b = at.get(e.b);
    for (const [k, v] of [["x1", a.x], ["y1", a.y], ["x2", b.x], ["y2", b.y]]) l.setAttribute(k, v);
    if (e.related) l.setAttribute("class", "related");
    svg.append(l); return l;
  });
  viewport.world.append(svg);
  const says = h("div.map-says", { hidden: true });
  let held = null;
  /** Bring out one thing and what it is joined to; null shows everything alike. */
  function light(id) {
    if (!at.has(id)) id = null;
    const near = new Set(id ? [id] : []), why = id && at.get(id).why ? [at.get(id).why] : [];
    g.edges.forEach((e, i) => {
      const on = !!id && (e.a === id || e.b === id), other = by.ideas[at.get(e.a === id ? e.b : e.a).ref];
      lines[i].classList.toggle("on", on);
      if (on) { near.add(e.a); near.add(e.b); if (e.why && other) why.push(`With “${nameOf(other)}”: ${e.why}`); }
    });
    surface.classList.toggle("is-lit", !!id);
    for (const [k, el] of els) el.classList.toggle("near", near.has(k));
    says.hidden = !why.length; says.replaceChildren(...why.map((x) => h("p", {}, x)));
  }
  const point = (id) => { light(id ?? held); shown[which === "mine" ? "model" : "mine"]?.light(id?.startsWith("idea:") ? id : undefined); };
  for (const n of g.nodes) {
    const i = n.kind === "idea" && by.ideas[n.ref], img = i && thumbOf(i.url), attrs = { draggable: "false", onpointerenter: () => point(n.id), onpointerleave: () => point(null), onfocus: () => point(n.id), onblur: () => point(null) };
    const el = i ? h("a.map-idea", { ...attrs, href: "#idea/" + i.id }, img ? h("img", { src: img, alt: "", draggable: "false", referrerpolicy: "no-referrer", onerror: (e) => e.target.classList.add("gone") }) : null,
        h("span.map-words", {}, h("span.map-name", {}, nameOf(i)), h("span.soft", {}, noteOf(i) || (i.url ? siteOf(i.url) : ""))))
      : n.kind === "tag" || n.kind === "category" ? h("button.map-hub." + n.kind, { ...attrs, type: "button", title: "Keep these lit", onclick: () => { held = held === n.id ? null : n.id; light(held); } }, n.name)
      : h("a.map-hub." + n.kind, { ...attrs, href: `#${n.kind}/${n.ref}` }, n.name);
    Object.assign(el.style, { width: n.w + "px", height: n.h + "px", transform: `translate(${n.x - n.w / 2}px, ${n.y - n.h / 2}px)` });
    els.set(n.id, el); viewport.world.append(el);
  }
  if (g.loose) viewport.world.append(h("p.map-loose.soft", { style: { transform: `translate(${g.loose.x}px, ${g.loose.y}px)` } }, looseText));
  const btn = (text, label, onclick) => h("button.icon", { type: "button", title: label, "aria-label": label, onclick }, text), all = () => viewport.fit(boundsOf(g.nodes), 40);
  const el = h("div.idea-map", {}, surface, says, h("div.canvas-view", {}, btn("−", "Zoom out", () => viewport.zoomBy(0.8)), btn("+", "Zoom in", () => viewport.zoomBy(1.25)), btn("Show all", "Show everything", all)));
  shown[which] = { key, el, viewport, light: (id) => light(id ?? held) };
  requestAnimationFrame(all);
  return el;
}

function myMap(s, wide) {
  const data = { ideas: s.ideas, interests: s.interests, projects: s.projects, tags: Object.fromEntries(s.ideas.map((i) => [i.id, tagsOf("idea", i.id)])),
    links: { interests: s.links.idea_interests, projects: s.links.idea_projects, ideas: s.links.idea_links } };
  const key = JSON.stringify([wide, data.ideas, data.tags, data.links, s.interests.map((x) => x.name), s.projects.map((p) => p.title)]);
  return drawMap("mine", key, graphOf(data), wide, "Not joined to anything yet");
}

// ---------- the model's map ----------
const sortNow = (fresh) => act("POST", "sort", { fresh }).catch(() => {});
let asking = null;
/** Look again while the model has something to do, and redraw when it's done. */
function watch(el) {
  clearInterval(asking);
  asking = setInterval(async () => {
    if (!el.isConnected) return clearInterval(asking);
    if (document.hidden) return;
    try {
      const { sort } = await api("GET", "sort");
      if (JSON.stringify(sort) === JSON.stringify(store.s.idea_sort)) return;
      store.s.idea_sort = sort;
      for (const f of store.listeners) f();
    } catch { /* next time */ }
  }, 5000);
}
function modelLine(v) {
  const when = v.made_at ? "Sorted " + ago(v.made_at) + ". " : "";
  if (v.busy) return "The model is sorting your ideas now. This can take a few minutes.";
  if (v.asked) return when + "It starts in a moment, once it isn't busy with something else.";
  if (v.problem) return when + "The last try didn't work: " + v.problem;
  if (v.status === "few") return "It needs at least three ideas with a few words in them.";
  return v.status === "waiting" ? when + (v.made_at ? "Your ideas have changed since; it sorts" : "It sorts them") + " when the Mac is quiet." : when.trim();
}
function modelMap(s, wide) {
  const v = s.idea_sort, idle = !v.busy && !v.asked && v.status !== "few", go = (text, fresh, title) => h("button.act", { type: "button", title, onclick: () => sortNow(fresh) }, text);
  const pane = h("div.map-pane", {}, h("div.map-top", {}, h("h2", {}, "The model's map"), h("p.soft", {}, modelLine(v)),
    idle ? go(v.made_at ? "Sort again" : "Sort them now", false, "Keeps the categories that still fit") : null, idle && v.made_at ? go("Start afresh", true, "Forgets its earlier categories") : null));
  if (v.categories.length) pane.append(drawMap("model", JSON.stringify([wide, s.ideas, v.categories, v.links]), modelGraph(s.ideas, v), wide, "Not in a category"));
  else { close("model"); pane.append(h("div.idea-map.empty", {}, h("p.soft", {}, "The local model reads your ideas and what their videos show, and sorts them into categories of its own. Your map stays as it is."))); }
  if (v.status !== "few" || v.busy) watch(pane);
  return pane;
}

/** view: "both" side by side, "mine" or "model". */
export function ideaMaps(s, view) {
  const wide = view === "both" ? 0 : 1;
  if (view === "mine") close("model");
  if (view === "model") close("mine");
  return h("div.map-panes", {}, view === "model" ? null : h("div.map-pane", {}, view === "both" ? h("div.map-top", {}, h("h2", {}, "Your map")) : null, myMap(s, wide)), view === "mine" ? null : modelMap(s, wide));
}
