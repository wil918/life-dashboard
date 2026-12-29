// The Ideas tab of the phone page: the list, and the sheet to note, read and change one.
import { splitLink, siteOf, thumbOf, nameOf, noteOf, groupsOf, filterIdeas, atTime, clockOf, videoLine, videoAsk } from "./ideas.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const picture = (i) => { const src = thumbOf(i.url); return src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""; };
const DRAFTS = "food.phone.ideas.drafts";

/** o: { ideas: createIdeas(), main: the page, box: the sheet's inside, show(), close() } */
export function createIdeasUI(o) {
  let group = "", find = "", view = null; // {id, form?: {set...}, converting?}
  const drafts = () => { try { return JSON.parse(localStorage.getItem(DRAFTS)) || {}; } catch { return {}; } };
  const keepDraft = (k, v) => { const d = drafts(); if (v) d[k] = v; else delete d[k]; try { localStorage.setItem(DRAFTS, JSON.stringify(d)); } catch { /* it still shows until the sheet closes */ } };
  const one = (id) => o.ideas.get().ideas.find((i) => i.id === id);
  const uses = (i, s = o.ideas.get()) => [...["projects", "interests"].flatMap((k) => i[k].map((x) => s[k].find((y) => y.id === x)?.name).filter(Boolean)), ...i.tags.map((t) => "#" + t)];

  // ---------- the list ----------
  function listHtml() {
    const s = o.ideas.get(), list = filterIdeas(s, group, find);
    if (!s.ideas.length) return `<p class="note">Nothing noted yet.<br>Seen a technique you like? Copy its link, press Add idea, and write what you could use it for.</p>`;
    if (!list.length) return `<p class="note">Nothing with “${esc(find.trim())}”.</p>`;
    return `<div class="card">${list.map((i) => {
      const note = noteOf(i), meta = [i.status === "converted" ? "became a project" : "", ...uses(i, s)].filter(Boolean).join(" · ");
      return `<button type="button" class="idea" data-idea="${i.id}"><span><b>${esc(nameOf(i))}</b>${note ? `<em>${esc(note)}</em>` : ""}${meta ? `<small>${esc(meta)}</small>` : ""}</span>${picture(i)}</button>`;
    }).join("")}</div>`;
  }
  function draw() {
    // a refresh while you're typing only redraws the list, so the keyboard stays up
    if (document.activeElement?.id === "ideaFind") { o.main.querySelector("#ideaList").innerHTML = listHtml(); return; }
    const s = o.ideas.get(), groups = groupsOf(s), left = o.main.querySelector(".days")?.scrollLeft || 0;
    if (!groups.some((g) => g.key === group)) group = "";
    o.main.innerHTML = `${s.ideas.length ? `<input class="find" id="ideaFind" type="search" placeholder="Search your ideas" aria-label="Search your ideas" autocomplete="off" autocorrect="off" enterkeyhint="search" value="${esc(find)}">` : ""}
      ${groups.length ? `<div class="days" style="padding-top:6px">${[{ key: "", label: "All", n: s.ideas.length }, ...groups].map((g) => `<button type="button" data-group="${esc(g.key)}" aria-pressed="${g.key === group}">${g.key.startsWith("tags:") ? "#" : ""}${esc(g.label)} ${g.n}</button>`).join("")}</div>` : ""}<div id="ideaList">${listHtml()}</div>`;
    const row = o.main.querySelector(".days"); if (row) row.scrollLeft = left;
  }

  // ---------- one idea ----------
  /** What the Mac made of the linked video, or where it is with it. */
  function videoHtml(i) {
    const v = i.video, s = v?.summary, line = v ? videoLine(v) : "";
    if (!v) return "";
    if (!s) return `<h2>In the video</h2>${line ? `<p>${esc(line)}</p>` : ""}${videoAsk(v) ? `<div class="acts"><button type="button" data-do="analyse">${videoAsk(v)}</button></div>` : ""}`;
    const at = (x) => { const to = x.at != null && atTime(i.url, x.at); return to ? `<a href="${esc(to)}" target="_blank" rel="noopener noreferrer">${clockOf(x.at)}</a> ` : x.at != null ? clockOf(x.at) + " " : ""; };
    return `<h2>In the video</h2>${s.technique ? `<p><b>${esc(s.technique)}</b></p>` : ""}${s.about === i.text ? "" : `<p>${esc(s.about)}</p>`}
      ${s.steps.length ? `<ol>${s.steps.map((x) => `<li>${at(x)}${esc(x.text)}</li>`).join("")}</ol>` : ""}
      ${s.needs.length ? `<p>Uses: ${esc(s.needs.join(", "))}</p>` : ""}${s.unclear ? `<p>Not clear from it: ${esc(s.unclear)}</p>` : ""}<p class="when">${esc(line)}</p>`;
  }
  function read() {
    const i = one(view.id), s = o.ideas.get();
    if (!i) { close(); return; }
    const u = uses(i, s), proj = i.project_id && s.projects.find((p) => p.id === i.project_id);
    o.box.innerHTML = `<h3><span>${esc(nameOf(i))}</span><button type="button" data-do="close">Done</button></h3>
      ${i.url ? `<a class="open" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${picture(i)}<span>Open on ${esc(siteOf(i.url))}</span></a>` : ""}
      ${i.text !== i.url && (i.title || noteOf(i)) ? `<p class="words">${esc(i.text)}</p>` : ""}
      ${i.body ? `<h2>Developed</h2><p class="words">${esc(i.body)}</p>` : ""}
      ${videoHtml(i)}
      ${u.length ? `<h2>Could be used for</h2><p>${esc(u.join(" · "))}</p>` : ""}
      <p class="when">Noted ${day(i.created_at)}${i.status === "converted" ? `. Became the project ${esc(proj ? proj.name : nameOf(i))}` : ""}</p>
      ${view.converting ? `<h2>Make it a project</h2><label class="fl">Project name<input class="lg-in" id="projName" maxlength="200" value="${esc(nameOf(i))}"></label><p>It's set up in Explore on the Mac, ready to plan. The idea stays here too.</p>
        <button type="button" class="weigh" data-do="convert">Create project</button><div class="acts"><button type="button" data-do="noconvert">Not now</button></div>`
      : `<button type="button" class="weigh" data-do="edit">${i.body ? "Edit" : "Edit or develop it"}</button><div class="acts">${i.status === "converted" ? "" : `<button type="button" data-do="ask">Make it a project</button>`}<button type="button" data-do="archive">${view.sure ? "Press again to archive" : "Archive"}</button></div>`}`;
  }

  // ---------- the form ----------
  const chips = (kind, list, on) => list.map((x) => `<button type="button" data-chip="${kind}" data-id="${esc(x.id)}" aria-pressed="${on.includes(x.id)}">${kind === "tags" ? "#" : ""}${esc(x.name)}</button>`).join("");
  function form() {
    const s = o.ideas.get(), f = view.form, pick = (k) => s[k].filter((x) => !x.old || f[k].includes(x.id));
    const tags = [...new Set([...s.tags, ...f.tags])].map((t) => ({ id: t, name: t }));
    o.box.innerHTML = `<h3><span>${view.id ? "Edit idea" : "New idea"}</span><button type="button" data-do="cancel">Cancel</button></h3>
      <label class="fl" for="iUrl">Link</label><div class="paste"><input class="lg-in" id="iUrl" inputmode="url" autocapitalize="off" autocorrect="off" autocomplete="off" maxlength="2000" placeholder="A video, post or page, if there is one" value="${esc(f.url)}">${navigator.clipboard?.readText ? `<button type="button" data-do="paste">Paste</button>` : ""}</div>
      <label class="fl">What you like, and what you could use it for<textarea class="lg-in" id="iText" rows="4" maxlength="4000">${esc(f.text)}</textarea></label>
      <label class="fl">Name, if you want one<input class="lg-in" id="iTitle" maxlength="200" value="${esc(f.title)}"></label>
      ${view.id ? `<label class="fl">Develop it<textarea class="lg-in" id="iBody" rows="6" maxlength="20000" placeholder="Write it out as it grows. The first note stays as it was.">${esc(f.body)}</textarea></label>` : ""}
      ${pick("projects").length ? `<div class="fl">For a project</div><div class="lg-chips">${chips("projects", pick("projects"), f.projects)}</div>` : ""}
      ${pick("interests").length ? `<div class="fl">Interests</div><div class="lg-chips">${chips("interests", pick("interests"), f.interests)}</div>` : ""}
      <div class="fl">Your own groups</div>${tags.length ? `<div class="lg-chips">${chips("tags", tags, f.tags)}</div>` : ""}<div class="paste"><input class="lg-in" id="iTag" maxlength="40" placeholder="e.g. stitching" aria-label="New group" enterkeyhint="done"><button type="button" data-do="tag">Add</button></div>
      <p class="bad" id="iBad" role="alert"></p><button type="button" class="weigh" data-do="save">Save idea</button>`;
  }
  const el = (id) => o.box.querySelector("#" + id);
  /** What's typed, into the form and the draft: iOS may close the app while you fetch the link. */
  function take() {
    const f = view.form;
    f.url = el("iUrl").value; f.text = el("iText").value; f.title = el("iTitle").value; if (el("iBody")) f.body = el("iBody").value;
    keepDraft(view.id || "new", f);
  }
  function edit(id) {
    const i = id && one(id);
    view = { id, form: { url: "", text: "", title: "", body: "", projects: [], interests: [], tags: [],
      ...(i ? { url: i.url, text: i.text === i.url ? "" : i.text, title: i.title, body: i.body, projects: [...i.projects], interests: [...i.interests], tags: [...i.tags] } : /^(projects|interests|tags):/.test(group) ? { [group.split(":")[0]]: [group.slice(group.indexOf(":") + 1)] } : {}),
      ...drafts()[id || "new"] } };
    form(); o.show(); o.box.scrollTop = 0;
  }
  function putLink(text) {
    const { url, rest } = splitLink(text), t = el("iText");
    el("iUrl").value = url || text.trim().slice(0, 2000);
    if (url && rest && !t.value.trim()) t.value = rest.slice(0, 4000); // words shared with the link
    take();
  }
  function addTag() {
    const t = el("iTag").value.replace(/\s+/g, " ").trim().replace(/^#+/, ""), f = view.form;
    if (!t) return;
    const known = [...o.ideas.get().tags, ...f.tags].find((x) => x.toLowerCase() === t.toLowerCase()) || t;
    if (!f.tags.includes(known)) f.tags.push(known);
    redraw();
  }
  function redraw() { take(); const y = o.box.scrollTop; form(); o.box.scrollTop = y; }
  function save() {
    if (el("iTag").value.trim()) addTag();
    take();
    const f = view.form, link = splitLink(f.url), bad = (t) => { el("iBad").textContent = t; };
    if (f.url.trim() && !link.url) return bad("That link doesn't look like a web address.");
    const text = f.text.trim() || f.title.trim() || link.url;
    if (!text) return bad("Add a link or write a few words first.");
    const set = { url: link.url, text, title: f.title.trim(), body: f.body.trim(), projects: f.projects, interests: f.interests, tags: f.tags };
    const i = view.id && one(view.id); // only what changed goes, so the Mac's own changes to the rest stay
    if (i) for (const k of Object.keys(set)) if (JSON.stringify(set[k]) === JSON.stringify(i[k])) delete set[k];
    keepDraft(view.id || "new", null);
    if (!i || Object.keys(set).length) o.ideas.put(view.id, { set });
    if (i) { view = { id: i.id }; read(); } else close();
  }
  function close() { view = null; o.close(); }

  o.box.addEventListener("click", async (e) => {
    if (!view) return;
    const c = e.target.closest("[data-chip]");
    if (c) {
      const l = view.form[c.dataset.chip], k = l.indexOf(c.dataset.id);
      if (k < 0) l.push(c.dataset.id); else l.splice(k, 1);
      c.setAttribute("aria-pressed", String(k < 0)); take(); return;
    }
    const act = e.target.closest("[data-do]")?.dataset.do;
    if (act === "close") close();
    else if (act === "cancel") { keepDraft(view.id || "new", null); if (view.id) { view = { id: view.id }; read(); } else close(); }
    else if (act === "paste") { try { const t = await navigator.clipboard.readText(); if (t && view?.form) putLink(t); } catch { el("iUrl")?.focus(); } }
    else if (act === "tag") addTag();
    else if (act === "save") save();
    else if (act === "edit") edit(view.id);
    else if (act === "analyse") { o.ideas.put(view.id, { analyse: true }); read(); }
    else if (act === "ask") { view.converting = true; read(); }
    else if (act === "noconvert") { view.converting = false; read(); }
    else if (act === "convert") { o.ideas.put(view.id, { convert: { title: el("projName").value.trim() } }); view.converting = false; read(); }
    else if (act === "archive") { if (!view.sure) { view.sure = true; read(); } else { const id = view.id; close(); o.ideas.put(id, { archive: true }); } }
  });
  o.box.addEventListener("input", (e) => { if (view?.form && e.target.id !== "iTag") take(); });
  o.box.addEventListener("paste", (e) => {
    if (e.target.id !== "iUrl" || e.target.value) return;
    e.preventDefault(); putLink(e.clipboardData.getData("text/plain"));
  });
  o.box.addEventListener("keydown", (e) => { if (e.target.id === "iTag" && e.key === "Enter") { e.preventDefault(); addTag(); } });
  o.main.addEventListener("click", (e) => {
    const g = e.target.closest("[data-group]"), i = e.target.closest("[data-idea]");
    if (g) { group = g.dataset.group; draw(); } else if (i) { view = { id: i.dataset.idea }; read(); o.show(); o.box.scrollTop = 0; }
  });
  o.main.addEventListener("input", (e) => { if (e.target.id === "ideaFind") { find = e.target.value; o.main.querySelector("#ideaList").innerHTML = listHtml(); } });
  o.main.addEventListener("keydown", (e) => { if (e.target.id === "ideaFind" && e.key === "Enter") e.target.blur(); });

  return { draw, add: () => edit(null),
    /** Is a form open? Then a tap beside the sheet mustn't throw it away. */
    get writing() { return !!view?.form; },
    get open() { return !!view; }, closed() { view = null; } };
}
