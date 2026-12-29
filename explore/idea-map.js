// The map of ideas: each idea beside what it could be used for (projects, interests, your own groups),
// joined by lines, and to the ideas it is related to. graphOf and layout are plain sums, tested by test_idea_map.mjs.
import { h, linked, tagsOf, by } from "./ui.js";
import { createViewport } from "./canvas/viewport.js";
import { nameOf, noteOf, siteOf, thumbOf } from "../food/ideas.js";

const CARD = { w: 210, h: 82, thumb: 118 }, GAP = 26;

/** s: {ideas, interests, projects, tags: {ideaId: [..]}, links: {interests, projects, ideas: [[a, b]]}} -> {nodes, edges} */
export function graphOf(s) {
  const nodes = [], edges = [], at = new Map();
  const add = (n) => { nodes.push(n); at.set(n.id, n); return n; };
  for (const i of s.ideas) if (i.status !== "archived") add({ id: "idea:" + i.id, kind: "idea", ref: i.id, w: CARD.w, h: CARD.h + (thumbOf(i.url) ? CARD.thumb : 0) });
  const join = (idea, kind, ref, name) => {
    const a = "idea:" + idea, b = kind + ":" + (kind === "tag" ? ref.toLowerCase() : ref);
    if (!at.has(a) || !name || edges.some((e) => e.a === a && e.b === b)) return;
    if (!at.has(b)) add({ id: b, kind, ref, name, w: Math.min(280, Math.max(90, name.length * 12 + 36)), h: name.length * 12 > 244 ? 66 : 40 });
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

const hits = (a, b, gap) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + gap;

/** Gives every node an x and y (its middle). The same ideas always land in the same places. */
export function layout({ nodes, edges }) {
  const deg = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) { deg.set(e.a, deg.get(e.a) + 1); deg.set(e.b, deg.get(e.b) + 1); }
  const tied = nodes.filter((n) => deg.get(n.id)).sort((a, b) => deg.get(b.id) - deg.get(a.id) || (a.id < b.id ? -1 : 1));
  const loose = nodes.filter((n) => !deg.get(n.id)), at = new Map(nodes.map((n) => [n.id, n]));
  tied.forEach((n, i) => { const r = 110 * Math.sqrt(i), t = i * 2.39996; n.x = r * Math.cos(t) * 1.8; n.y = r * Math.sin(t); });
  // springs along the lines, everything else pushed apart, a slight pull to the middle; settles as it cools
  for (let step = 0, N = 300; step < N; step++) {
    const cool = 1 - step / N;
    for (const n of tied) { n.fx = -n.x * 0.006; n.fy = -n.y * 0.035; }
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
  const box = boundsOf(tied) || { x: 0, y: 0, w: 0, h: 0 }, per = Math.max(4, Math.min(8, Math.floor(box.w / (CARD.w + GAP)))), rows = [];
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

let current = null; // kept between redraws, so saving something doesn't lose your place on the map
export function closeIdeaMap() { current?.viewport.destroy(); current = null; }

export function ideaMap(s) {
  const data = { ideas: s.ideas, interests: s.interests, projects: s.projects, tags: Object.fromEntries(s.ideas.map((i) => [i.id, tagsOf("idea", i.id)])),
    links: { interests: s.links.idea_interests, projects: s.links.idea_projects, ideas: s.links.idea_links } };
  const key = JSON.stringify([data.ideas, data.tags, data.links, s.interests.map((x) => x.name), s.projects.map((p) => p.title)]);
  if (current?.key === key) return current.el;
  closeIdeaMap();
  const surface = h("div"), viewport = createViewport(surface), g = layout(graphOf(data)), els = new Map();
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), at = new Map(g.nodes.map((n) => [n.id, n]));
  svg.setAttribute("class", "map-lines");
  const lines = g.edges.map((e) => {
    const l = document.createElementNS(NS, "line"), a = at.get(e.a), b = at.get(e.b);
    for (const [k, v] of [["x1", a.x], ["y1", a.y], ["x2", b.x], ["y2", b.y]]) l.setAttribute(k, v);
    if (e.related) l.setAttribute("class", "related");
    svg.append(l); return l;
  });
  viewport.world.append(svg);
  let held = null;
  /** Bring out one thing and what it is joined to; null shows everything alike. */
  function light(id) {
    const near = new Set(id ? [id] : []);
    g.edges.forEach((e, i) => { const on = !!id && (e.a === id || e.b === id); lines[i].classList.toggle("on", on); if (on) { near.add(e.a); near.add(e.b); } });
    surface.classList.toggle("is-lit", !!id);
    for (const [k, el] of els) el.classList.toggle("near", near.has(k));
  }
  for (const n of g.nodes) {
    const i = n.kind === "idea" && by.ideas[n.ref], img = i && thumbOf(i.url), attrs = { draggable: "false", onpointerenter: () => light(n.id), onpointerleave: () => light(held), onfocus: () => light(n.id), onblur: () => light(held) };
    const el = i ? h("a.map-idea", { ...attrs, href: "#idea/" + i.id }, img ? h("img", { src: img, alt: "", draggable: "false", referrerpolicy: "no-referrer", onerror: (e) => e.target.classList.add("gone") }) : null,
        h("span.map-words", {}, h("span.map-name", {}, nameOf(i)), h("span.soft", {}, noteOf(i) || (i.url ? siteOf(i.url) : ""))))
      : n.kind === "tag" ? h("button.map-hub.tag", { ...attrs, type: "button", title: "Keep these lit", onclick: () => { held = held === n.id ? null : n.id; light(held); } }, n.name)
      : h("a.map-hub." + n.kind, { ...attrs, href: `#${n.kind}/${n.ref}` }, n.name);
    Object.assign(el.style, { width: n.w + "px", height: n.h + "px", transform: `translate(${n.x - n.w / 2}px, ${n.y - n.h / 2}px)` });
    els.set(n.id, el); viewport.world.append(el);
  }
  if (g.loose) viewport.world.append(h("p.map-loose.soft", { style: { transform: `translate(${g.loose.x}px, ${g.loose.y}px)` } }, "Not joined to anything yet"));
  const btn = (text, label, onclick) => h("button.icon", { type: "button", title: label, "aria-label": label, onclick }, text), all = () => viewport.fit(boundsOf(g.nodes), 40);
  const el = h("div.idea-map", {}, surface, h("div.canvas-view", {}, btn("−", "Zoom out", () => viewport.zoomBy(0.8)), btn("+", "Zoom in", () => viewport.zoomBy(1.25)), btn("Show all", "Show everything", all)));
  current = { key, el, viewport };
  requestAnimationFrame(all);
  return el;
}
