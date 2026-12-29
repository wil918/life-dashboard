// node food/test_ideas.mjs
import assert from "node:assert/strict";
import { splitLink, siteOf, thumbOf, nameOf, noteOf, groupsOf, filterIdeas, createIdeas, atTime, clockOf, videoLine, applyOp } from "./ideas.js";

assert.deepEqual(splitLink("Check this out! https://vm.tiktok.com/ZMabc/ #leather"), { url: "https://vm.tiktok.com/ZMabc/", rest: "Check this out! #leather" });
assert.equal(splitLink("youtube.com/watch?v=dQw4w9WgXcQ").url, "https://youtube.com/watch?v=dQw4w9WgXcQ");
assert.equal(splitLink("see https://a.com/b.").url, "https://a.com/b");
assert.deepEqual(splitLink("wet moulding over a block. nice"), { url: "", rest: "wet moulding over a block. nice" });
assert.equal(splitLink("javascript:alert(1)").url, "");
assert.equal(siteOf("https://m.youtube.com/x"), "YouTube");
assert.equal(siteOf("https://notyoutube.com/x"), "notyoutube.com");
for (const u of ["https://youtu.be/dQw4w9WgXcQ?si=1", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "https://youtube.com/shorts/dQw4w9WgXcQ"]) assert.equal(thumbOf(u), "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
assert.equal(thumbOf("https://youtube.com/@someone"), "");
assert.equal(nameOf({ title: "", text: "https://youtu.be/x", url: "https://youtu.be/x" }), "From YouTube");
assert.equal(noteOf({ title: "", text: "Short one", url: "" }), "");
assert.equal(noteOf({ title: "Burnishing", text: "Glass edge", url: "" }), "Glass edge");

assert.equal(atTime("https://youtu.be/dQw4w9WgXcQ?si=1", 83.4), "https://youtu.be/dQw4w9WgXcQ?si=1&t=83s");
assert.equal(atTime("https://www.tiktok.com/@a/video/1", 5), "");
assert.deepEqual([5, 83, 3723].map(clockOf), ["0:05", "1:23", "1:02:03"]);
assert.match(videoLine({ status: "waiting", looked: [3, 9] }), /quiet moment.* 3 of 9 stills/);
assert.match(videoLine({ status: "done", spoken: "none", stills: 1 }), /from 1 still \(nothing is said in it\)\./);
{ // found by what's in its video, until it gets another link
  const s = { interests: [], projects: [], tags: [], ideas: [{ id: "a", text: "x", title: "", body: "", url: "https://youtu.be/dQw4w9WgXcQ", interests: [], projects: [], tags: [],
    video: { status: "done", title: "t", summary: { technique: "Skiving", about: "", steps: [{ at: 1, text: "Thin the edge" }], needs: ["bell knife"] } } }] };
  assert.equal(filterIdeas(s, "", "skiving knife edge").length, 1);
  assert.equal(filterIdeas(applyOp(s, { id: "a", set: { title: "n" } }), "", "skiving").length, 1);
  assert.equal(filterIdeas(applyOp(s, { id: "a", set: { url: "" } }), "", "skiving").length, 0);
}

const mem = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const wait = () => new Promise((r) => setTimeout(r, 5));
let mac = null, posts = [], hold = null; // null: out of reach
const send = async (_, o) => {
  if (!mac) throw new Error("offline");
  if (o.method !== "POST") return { ok: true, status: 200, json: async () => structuredClone(mac) };
  const { op } = JSON.parse(o.body); posts.push(op);
  if (hold) await hold;
  if (op.set.text === "bad") return { ok: false, status: 400, json: async () => ({ error: "no" }) };
  if (op.new && !mac.ideas.some((i) => i.id === op.id)) mac.ideas.unshift({ id: op.id, body: "", url: "", title: "", interests: [], projects: [], tags: [], status: "captured", created_at: op.at });
  Object.assign(mac.ideas.find((i) => i.id === op.id), op.set);
  return { ok: true, status: 200, json: async () => ({ ok: true }) };
};
const st = mem();
let c = createIdeas("t", st, () => {}, send);
const id = c.put(null, { set: { text: "Saddle stitch trick", interests: ["l"], tags: ["stitching"] } });
await wait();
assert.equal(c.waiting, 1);
c = createIdeas("t", st, () => {}, send); // the app was closed in between
assert.equal(c.get().ideas[0].text, "Saddle stitch trick");
c.put(id, { set: { title: "Stitch" } });
await wait();
mac = { ideas: [], interests: [{ id: "l", name: "Leatherwork" }], projects: [], tags: ["stitching"] };
await c.sync();
assert.equal(c.waiting, 0);
assert.equal(posts.length, 1, "one idea, one change");
assert.ok(posts[0].new && posts[0].set.title === "Stitch" && posts[0].set.text);
assert.deepEqual(groupsOf(c.get()).map((g) => g.key), ["interests:l", "tags:stitching"]);
assert.equal(filterIdeas(c.get(), "tags:stitching", "léather stitch").length, 1);
assert.equal(filterIdeas(c.get(), "", "metal").length, 0);
// changed while the last change was on its way: neither is lost
let go; hold = new Promise((r) => { go = r; });
c.put(id, { set: { title: "A" } }); await wait();
c.put(id, { set: { body: "B" } }); hold = null; go(); await wait();
assert.equal(c.waiting, 0);
assert.deepEqual([mac.ideas[0].title, mac.ideas[0].body], ["A", "B"]);
// one the Mac won't take stays here and doesn't hold up the others
c.put(null, { set: { text: "bad" } }); c.put(null, { set: { text: "good" } }); await wait();
assert.equal(c.waiting, 1); assert.equal(c.trouble, "no");
assert.equal(c.get().ideas.length, 3);
c.put(id, { archive: true });
assert.ok(!c.get().ideas.some((i) => i.id === id));
console.log("ideas ok");
