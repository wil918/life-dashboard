// node explore/test_idea_map.mjs
import assert from "node:assert/strict";
import { graphOf, modelGraph, layout, boundsOf } from "./idea-map.js";

const n = 60, ideas = Array.from({ length: n }, (_, i) => ({ id: "i" + i, status: i === 5 ? "archived" : "captured", url: i % 3 ? "" : "https://youtu.be/dQw4w9WgXcQ", project_id: i === 7 ? "p1" : null }));
const s = { ideas, interests: [{ id: "a", name: "Leatherwork" }, { id: "b", name: "Electroplating" }, { id: "c", name: "Unused" }], projects: [{ id: "p1", title: "Cardholder" }],
  tags: { i1: ["Stitching"], i2: ["stitching"] },
  links: { interests: ideas.slice(0, 50).map((i, k) => [i.id, k % 2 ? "a" : "b"]).concat([["i4", "a"], ["i1", "gone"]]), projects: [["i7", "p1"], ["i8", "p1"]], ideas: [["i1", "i2"], ["i5", "i6"]] } };
const g = graphOf(s);
assert.ok(!g.nodes.some((x) => x.ref === "i5" || x.ref === "c" || x.ref === "gone"));
assert.equal(g.nodes.filter((x) => x.kind === "tag").length, 1, "one group, however it's typed");
assert.equal(g.edges.filter((e) => e.b === "project:p1").length, 2, "used in and became: one line");
assert.equal(g.edges.filter((e) => e.related).length, 1);
const t = Date.now(), a = layout(g);
assert.ok(Date.now() - t < 1500);
for (const x of a.nodes) assert.ok(Number.isFinite(x.x + x.y));
a.nodes.forEach((p, i) => a.nodes.slice(i + 1).forEach((q) => assert.ok(Math.abs(p.x - q.x) >= (p.w + q.w) / 2 || Math.abs(p.y - q.y) >= (p.h + q.h) / 2, `${p.id} over ${q.id}`)));
assert.deepEqual(layout(graphOf(s)).nodes.map((x) => [x.x, x.y]), a.nodes.map((x) => [x.x, x.y]), "the same every time");
assert.equal(boundsOf([]), null);
assert.ok(a.loose);
const m = modelGraph(ideas, { categories: [{ name: "Forming", why: "w", ideas: ["i1", "i2", "i5", "gone"] }, { name: "Empty", why: "", ideas: ["i5"] }], links: [{ a: "i1", b: "i9", why: "x" }, { a: "i1", b: "i5", why: "y" }] });
assert.deepEqual(m.nodes.filter((x) => x.kind === "category").map((x) => x.name), ["Forming"]);
assert.deepEqual(m.edges.map((e) => e.b), ["category:0", "category:0", "idea:i9"], "nothing archived or gone");
for (const x of layout(m, 0).nodes) assert.ok(Number.isFinite(x.x + x.y));
console.log("idea map ok", Date.now() - t, "ms");
