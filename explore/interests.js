// Interests (ongoing areas of curiosity) and ideas (possibilities, until you decide otherwise).
import { h, store, by, act, api, refresh, toast, linked, ideaLinks, tagsOf, notesOf, LABEL, opts, ago, fmtDate, fmtMin,
  section, empty, bar, titleInput, pageHead, cols, inlineText, submit, select, formDialog, confirmDialog, pickImages } from "./ui.js";
import { newSkill, newProject, newResource, newPathway, startActivity, link } from "./actions.js";
import { openCompanion } from "./companion.js";
import { picture } from "./viewer.js";
import { ideaMaps, closeIdeaMap } from "./idea-map.js";
import { splitLink, siteOf, atTime, clockOf, videoLine, videoAsk } from "../food/ideas.js";

let showArchived = false;
let ideaFilter = "open";
const rerender = () => { for (const f of store.listeners) f(); };
/** Links under one another, for a column of a list. */
export const linkList = (type, ids, map) => ids.map((x) => map[x]).filter(Boolean).map((x) => h("p", {}, link(type, x)));
const topicsOf = (i) => (i.topics || "").split(";").map((t) => t.trim()).filter(Boolean);

export function interestsPage() {
  const s = store.s, archived = s.interests.some((i) => i.status === "archived");
  return [
    pageHead("Interests", h("button.key", { type: "button", onclick: addInterest }, "Add interest"),
      archived ? h("button.key", { type: "button", onclick: () => { showArchived = !showArchived; rerender(); } }, showArchived ? "Hide archived" : "Show archived") : null),
    cols("Interest", "Status", "About", "Projects"),
    s.interests.filter((i) => showArchived || i.status !== "archived").map((i) => h("div.r4", {}, h("p", {}, link("interest", i)), h("span.soft", {}, LABEL.interest[i.status]),
      h("div", {}, i.description ? h("p", {}, i.description) : null, topicsOf(i).length ? h("p.soft", {}, topicsOf(i).join(", ")) : null),
      h("div", {}, linkList("project", linked("project_interests", i.id, 1), by.projects)))),
  ];
}

const MODE = "dash.explore.ideas.view"; // as last left
const MODES = { both: "Both maps", mine: "Your map", model: "The model's map", list: "List" };
let ideaMode = MODES[localStorage.getItem(MODE)] ? localStorage.getItem(MODE) : "both";
const setIdeaMode = (m) => { ideaMode = m; localStorage.setItem(MODE, m); rerender(); };
/** Where an idea came from, as a link out. */
const source = (i, text = siteOf(i.url)) => (i.url ? h("a.act", { href: i.url, target: "_blank", rel: "noopener noreferrer" }, text) : null);
const IDEA_VIEWS = { open: "Open", converted: "Became projects", archived: "Archived" };
const inView = (v) => (i) => (v === "open" ? !["converted", "archived"].includes(i.status) : i.status === v);
// ---------- analysing what's new ----------
let queue = null, watching = null; // what's left of the videos, as last heard
/** Look again while something is being done, and redraw when an idea has been gone through. */
function watchQueue(el) {
  clearInterval(watching);
  watching = setInterval(async () => {
    if (!el.isConnected) return clearInterval(watching);
    if (document.hidden) return;
    try {
      const was = JSON.stringify(queue), first = !queue;
      queue = await api("GET", "videos");
      if (JSON.stringify(queue) === was) return;
      if (first) el.replaceWith(analyseLine()); else await refresh();
    } catch { /* next time */ }
  }, 5000);
}
/** "Analyse new ideas", or how far it has got. */
function analyseLine() {
  const s = store.s, todo = s.ideas.filter((i) => i.status !== "archived" && s.videos[i.id]?.status === "waiting"), asked = todo.filter((i) => s.videos[i.id].asked).length;
  const el = h("span.analyse", {}), n = (k) => `${k} video${k === 1 ? "" : "s"}`;
  const start = async () => { try { queue = await api("POST", "videos"); await refresh(); } catch (e) { toast(e.message, true); } };
  if (asked) el.append(h("span.soft", {}, queue?.stuck || `Analysing: ${n(asked)} to go, then sorting`));
  else if (todo.length) el.append(h("button.key", { type: "button", onclick: start, title: "Watches the new videos, then sorts your ideas" }, "Analyse new ideas"), " ", h("span.soft", {}, `${n(todo.length)} waiting`));
  else if (s.idea_sort.status === "waiting" && !s.idea_sort.asked && !s.idea_sort.busy) el.append(h("button.key", { type: "button", onclick: start, title: "Sorts your ideas again with the new ones" }, "Analyse new ideas"));
  if (todo.length) watchQueue(el);
  return el;
}

export function ideasPage() {
  const s = store.s, any = s.ideas.some((i) => i.status !== "archived"), map = any && ideaMode !== "list";
  const mode = (m, label) => h("button.t", { type: "button", "aria-pressed": String(ideaMode === m), onclick: () => setIdeaMode(m) }, label);
  const head = pageHead("Ideas", h("button.key", { type: "button", onclick: () => document.dispatchEvent(new Event("explore:capture")) }, "Add idea"), any ? analyseLine() : null, any ? Object.entries(MODES).map(([m, label]) => mode(m, label)) : null);
  if (map) return [head, ideaMaps(s, ideaMode)];
  closeIdeaMap();
  const views = Object.keys(IDEA_VIEWS).filter((v) => v === "open" || s.ideas.some(inView(v)));
  if (!views.includes(ideaFilter)) ideaFilter = "open";
  const ideas = s.ideas.filter(inView(ideaFilter));
  return [
    head,
    views.length > 1 ? h("div.filters", {}, views.map((v) => h("button.t", { type: "button", "aria-pressed": String(v === ideaFilter), onclick: () => { ideaFilter = v; rerender(); } }, IDEA_VIEWS[v]))) : null,
    ideas.length ? [cols("Noted", "Status", "Idea", "Project"), ideas.map(ideaRow)] : empty("No open ideas. Press N anywhere to write one down, or note one on the phone."),
  ];
}

function ideaRow(i) {
  const tags = tagsOf("idea", i.id), ints = linked("idea_interests", i.id).map((x) => by.interests[x]?.name).filter(Boolean);
  return h("div.r4", {}, h("span.num.soft", {}, fmtDate(i.created_at, { day: "numeric", month: "short" })), h("span.soft", {}, i.status === "converted" ? "" : LABEL.idea[i.status]),
    h("div", {}, h("p", {}, link("idea", i, i.title || i.text)), i.title ? h("p.soft", {}, i.text) : null, ints.length || tags.length ? h("p.soft", {}, [...ints, ...tags.map((t) => "#" + t)].join(", ")) : null, i.url ? h("p", {}, source(i)) : null),
    h("div", {}, linkList("project", [...new Set([i.project_id, ...linked("idea_projects", i.id)])], by.projects)));
}

function addInterest() {
  formDialog({
    title: "Add an interest",
    fields: [
      { name: "name", label: "Name", required: true },
      { name: "description", label: "What draws you to it?", type: "textarea", rows: 3 },
      { name: "status", label: "Status", type: "select", options: opts(LABEL.interest).filter((o) => o.value !== "archived") },
      { name: "topics", label: "Possible topics", type: "textarea", rows: 2, hint: "Separate with semicolons" },
    ],
    values: { status: "exploring" },
    save: "Add",
    onSave: async (v) => { const i = await api("POST", "interests", v); await refresh(); location.hash = "#interest/" + i.id; },
  });
}

/** Tag editor for any record. */
export function tagEditor(type, api_, id) {
  const tags = tagsOf(type, id);
  const input = h("input.tag-input", { placeholder: "Add a tag", "aria-label": "Add a tag" });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && input.value.trim()) { e.preventDefault(); act("PUT", `${api_}/${id}/tags`, { tags: [...tags, input.value.trim()] }); }
  });
  return h("div.tags", {}, tags.map((t) => h("span.tag", {}, "#" + t, " ", h("button.tool", { type: "button", "aria-label": "Remove " + t,
    onclick: () => act("PUT", `${api_}/${id}/tags`, { tags: tags.filter((x) => x !== t) }) }, "Remove"))), input);
}

/** Pick links to other records (checkbox dialog). */
export function linkPicker(title, items, chosen, save) {
  formDialog({ title, fields: [{ name: "ids", label: "", type: "checks", options: items.map((x) => ({ value: x.id, label: x.name || x.title || x.text?.slice(0, 80) })) }],
    values: { ids: chosen }, save: "Save", onSave: async (v) => { await save(v.ids); } });
}

/** Notes list with an add box. */
export function notesBlock(type, id, { title = "Notes", kinds = ["note", "reflection", "ai"], placeholder = "Add a note" } = {}) {
  const list = notesOf(type, id).filter((n) => kinds.includes(n.kind)).slice().reverse();
  const ta = h("textarea", { id: "newNote", rows: 3, placeholder, "aria-label": "New note" });
  let kind = kinds[0];
  const add = () => submit(ta, (body) => act("POST", "notes", { entity_type: type, entity_id: id, kind, body }));
  return section(h("h2", {}, title), ta,
    h("div.row-line", {}, kinds.includes("reflection") ? select({ note: "Note", reflection: "Reflection" }, kind, (v) => { kind = v; }) : null,
      h("button.key", { type: "button", onclick: add }, "Add note")),
    list.map((n) => h("div.note", {},
      h("p.soft", {}, n.kind === "ai" ? "Companion's explanation, " : n.kind === "reflection" ? "Reflection, " : "", fmtDate(n.created_at, { day: "numeric", month: "short", year: "numeric" }), " ",
        h("button.tool", { type: "button", onclick: async () => { if (await confirmDialog("Delete this note?", "Delete")) act("DELETE", "notes/" + n.id); } }, "Delete")),
      h("p.note-body", {}, n.kind === "ai" ? n.body.replaceAll("**", "") : n.body))));
}

/** A titled group with an Edit/Add action, for the side of a page. Its items are links. */
export const linkedBlock = (title, items, edit) => section([h("h2", {}, title), edit ? h("button.act", { type: "button", onclick: edit }, items.length ? "Edit" : "Add") : null], items);

export function interestPage(id) {
  const i = by.interests[id];
  if (!i) return empty("That interest doesn't exist any more.", h("a.key", { href: "#interests" }, "All interests"));
  const s = store.s;
  const projects = linked("project_interests", id, 1).map((x) => by.projects[x]).filter(Boolean);
  const skills = linked("interest_skills", id).map((x) => by.skills[x]).filter(Boolean);
  const ideas = linked("idea_interests", id, 1).map((x) => by.ideas[x]).filter(Boolean);
  const resources = linked("resource_interests", id, 1).map((x) => by.resources[x]).filter((r) => r && r.status !== "archived");
  const pathways = s.pathways.filter((p) => p.interest_id === id && p.status !== "archived");
  const sessions = s.sessions.filter((x) => x.interest_id === id && x.status === "done");
  const images = s.media.filter((m) => m.interest_id === id);
  const skillNames = new Set(s.skills.map((k) => k.name.toLowerCase()));
  const topics = topicsOf(i).filter((t) => !skillNames.has(t.toLowerCase()));
  const put = (k) => (v) => act("PUT", "interests/" + id, { [k]: v });
  return [
    bar("#interests", "Back to interests", titleInput(i.name, put("name")),
      h("div.next", {}, h("button.act", { type: "button", onclick: () => startActivity({ title: `A short ${i.name.toLowerCase()} session`, minutes: 15, ref: { interest_id: id } }) }, "Start a short session"))),
    h("div.split", {},
      h("div", {},
        section(h("h2", {}, "About"), inlineText(i.description, put("description"), { multiline: true, placeholder: "What draws you to it?" })),
        section(h("h2", {}, "Topics"), inlineText(i.topics, put("topics"), { multiline: true, placeholder: "Topics, separated by semicolons" }),
          topics.length ? h("p", {}, h("span.soft", {}, "Add as a skill: "), topics.map((t, n) => [n ? ", " : "", h("button.act", { type: "button", onclick: () => newSkill({ name: t, interests: [id] }) }, t)])) : null),
        section([h("h2", {}, "Projects"), h("button.act", { type: "button", onclick: () => newProject({ interests: [id] }) }, "New project")],
          projects.map((p) => h("p.pair", {}, link("project", p), h("span.soft", {}, LABEL.project[p.status])))),
        section([h("h2", {}, "Learning"), h("button.act", { type: "button", onclick: () => newPathway({ interest_id: id }) }, "New pathway")],
          pathways.map((p) => h("p.pair", {}, link("pathway", p), h("span.soft", {}, p.status === "active" ? "" : p.status)))),
        section([h("h2", {}, "Images"), h("button.act", { type: "button", onclick: async () => { for (const d of await pickImages(true)) await api("POST", "media", { data_url: d, interest_id: id, kind: "inspiration" }).catch((e) => toast(e.message, true)); refresh(); } }, "Add images")],
          images.length ? h("div.contact", {}, images.map((m) => h("div", {}, picture(m, images, i.name),
            h("button.tool", { type: "button", onclick: async () => { if (await confirmDialog("Remove this image?", "Remove")) act("DELETE", "media/" + m.id); } }, "Remove")))) : null),
        notesBlock("interest", id)),
      h("div", {},
        section(h("h2", {}, "Status"), select(LABEL.interest, i.status, (v) => act("PUT", "interests/" + id, { status: v }, v === "archived" ? "Archived. Its history is kept." : undefined))),
        linkedBlock("Skills", skills.map((k) => h("p.pair", {}, link("skill", k), h("span.soft", {}, LABEL.level[k.level]))),
          () => linkPicker("Skills for " + i.name, s.skills, skills.map((k) => k.id), (ids) => act("PUT", `interests/${id}/links/skills`, { ids }))),
        ideas.length ? linkedBlock("Ideas", ideas.map((x) => h("p", {}, link("idea", x, x.title || x.text.slice(0, 70))))) : null,
        section([h("h2", {}, "References"), h("button.act", { type: "button", onclick: () => newResource({ interests: [id] }) }, "Add")],
          resources.map((r) => h("p.pair", {}, link("resource", r), h("span.soft", {}, LABEL.resource[r.kind])))),
        sessions.length ? section(h("h2", {}, "Practice"), h("p", {}, `${sessions.length} session${sessions.length === 1 ? "" : "s"}, ${fmtMin(sessions.reduce((a, x) => a + (x.duration_min || 0), 0))}. Last one ${ago(sessions[0].date)}.`)) : null,
        section(h("h2", {}, "Tags"), tagEditor("interest", "interests", id)),
        section(h("h2", {}, "Companion"), h("button.act", { type: "button", onclick: () => openCompanion({ role: "general", entity_type: "interest", entity_id: id }) }, "Talk about " + i.name)))),
  ];
}

/** What the linked video shows, written by the local models, or where they are with it. It keeps itself up to
 * date while it's on the page, without redrawing the rest, where you may be typing. */
function videoBlock(i) {
  const box = h("div");
  let shown = "";
  const look = () => api("POST", "videos/" + i.id).then((r) => draw(r.video)).catch((e) => toast(e.message, true));
  function draw(v) {
    if (JSON.stringify(v) === shown) return;
    shown = JSON.stringify(v);
    const s = v.summary, go = (text) => h("button.act", { type: "button", onclick: look }, text);
    const again = videoAsk(v) ? go(videoAsk(v)) : null;
    const when = (x) => { if (x.at == null) return ""; const to = atTime(i.url, x.at); return to ? h("a.num", { href: to, target: "_blank", rel: "noopener noreferrer" }, clockOf(x.at)) : clockOf(x.at); };
    box.replaceChildren(section([h("h2", {}, "In the video"), again],
      s ? [s.technique ? h("p", {}, s.technique) : null, s.about === i.text ? null : h("p.note-body", {}, s.about),
        s.steps.length ? h("div.video-steps", {}, s.steps.map((x) => h("div", {}, h("span.num.soft", {}, when(x)), h("span", {}, x.text)))) : null,
        s.needs.length ? h("p", {}, h("span.soft", {}, "Uses "), s.needs.join(", ")) : null,
        s.unclear ? h("p", {}, h("span.soft", {}, "Not clear from it: "), s.unclear) : null] : null,
      h("p.soft", {}, videoLine(v)), s ? h("p", {}, h("button.tool", { type: "button", onclick: look }, "Write it up again")) : null));
  }
  draw(store.s.videos[i.id]);
  const timer = setInterval(async () => {
    if (!box.isConnected) return clearInterval(timer);
    if (document.hidden || JSON.parse(shown).status !== "waiting") return;
    try { const { video } = await api("GET", "videos/" + i.id); if (!video) return;
      store.s.videos[i.id] = video; draw(video);
      // it may have been given its title and description too; not while you're typing, as a redraw would lose that
      if (video.status === "done" && !document.activeElement?.matches("input, textarea")) refresh(); } catch { /* next time */ }
  }, 5000);
  return box;
}

export function ideaPage(id) {
  const i = by.ideas[id];
  if (!i) return empty("That idea doesn't exist any more.", h("a.key", { href: "#ideas" }, "All ideas"));
  const s = store.s;
  const ints = linked("idea_interests", id);
  const sks = linked("idea_skills", id);
  const uses = linked("idea_projects", id).filter((x) => by.projects[x]);
  const rel = ideaLinks(id);
  const ask = (prompt, label) => h("p", {}, h("button.act", { type: "button", onclick: () => openCompanion({ role: "idea", entity_type: "idea", entity_id: id, prompt }) }, label));
  const proj = i.project_id && by.projects[i.project_id];
  return [
    bar("#ideas", "Back to ideas", titleInput(i.title, (v) => act("PUT", "ideas/" + id, { title: v }), "Give it a title"),
      proj ? h("div.next", {}, h("p.soft", {}, "Became ", link("project", proj))) : h("div.next", {}, h("button.act", { type: "button", onclick: () => convert(i) }, "Make it a project"))),
    h("div.split", {},
      h("div", {},
        section(h("h2", {}, (s.videos[id]?.summary?.about === i.text ? "Description from the video, " : "Original thought, ") + fmtDate(i.created_at, { day: "numeric", month: "short", year: "numeric" })), i.text === i.url ? null : h("p.note-body", {}, i.text)),
        section([h("h2", {}, "Link"), source(i, "Open on " + siteOf(i.url))], inlineText(i.url, (v) => act("PUT", "ideas/" + id, { url: splitLink(v).url || v.trim() }).catch(() => {}), { placeholder: "A video, post or page it came from" })),
        s.videos[id] ? videoBlock(i) : null,
        section(h("h2", {}, "Developed version"), inlineText(i.body, (v) => act("PUT", "ideas/" + id, { body: v }), { multiline: true, cls: "boxed", placeholder: "Write it out as it develops. The original thought stays as it was." })),
        notesBlock("idea", id)),
      h("div", {},
        section(h("h2", {}, "Develop it with the companion"),
          ask("Expand this idea with me.", "Expand this idea with me"), ask("Which of my interests does this relate to?", "Which interests does it relate to?"),
          ask("What skills would this need, and which do I have?", "What skills would it need?"), ask("Suggest a few possible approaches.", "Suggest a few possible approaches"),
          ask("What materials and equipment might this need?", "What materials might it need?"), ask("Suggest a small, manageable first experiment.", "Suggest a small first experiment")),
        section(h("h2", {}, "Status"), select(proj ? LABEL.idea : { ...LABEL.idea, converted: undefined }, i.status, (v) => act("PUT", "ideas/" + id, { status: v }))),
        linkedBlock("Interests", linkList("interest", ints, by.interests), () => linkPicker("Interests", s.interests.filter((x) => x.status !== "archived"), ints, (ids) => act("PUT", `ideas/${id}/links/interests`, { ids }))),
        linkedBlock("Use it in", linkList("project", uses, by.projects), () => linkPicker("Use it in", s.projects.filter((p) => uses.includes(p.id) || !["completed", "abandoned"].includes(p.status)), uses, (ids) => act("PUT", `ideas/${id}/links/projects`, { ids }))),
        linkedBlock("Skills it needs", sks.map((x) => by.skills[x]).filter(Boolean).map((k) => h("p.pair", {}, link("skill", k), h("span.soft", {}, LABEL.level[k.level]))), () => linkPicker("Skills", s.skills, sks, (ids) => act("PUT", `ideas/${id}/links/skills`, { ids }))),
        linkedBlock("Related ideas", rel.map((x) => by.ideas[x]).filter(Boolean).map((x) => h("p", {}, link("idea", x, x.title || x.text.slice(0, 70)))), () => linkPicker("Related ideas", s.ideas.filter((x) => x.id !== id), rel, (ids) => act("PUT", `ideas/${id}/links/ideas`, { ids }))),
        section(h("h2", {}, "Tags"), tagEditor("idea", "ideas", id)))),
  ];
}

function convert(i) {
  formDialog({
    title: "Make this a project?",
    fields: [
      { name: "title", label: "Project title", required: true },
      { name: "kind", label: "Type", type: "select", options: opts(LABEL.kind) },
      { name: "description", label: "Description", type: "textarea", rows: 3 },
    ],
    values: { title: i.title || i.text.slice(0, 80), kind: "small", description: i.body || i.text },
    save: "Create project",
    onSave: async (v) => { const p = await api("POST", `ideas/${i.id}/convert`, v); await refresh(); location.hash = "#project/" + p.id; toast("Project created; the idea keeps a link to it."); },
  });
}
