// Interests (ongoing areas of curiosity) and the idea library (uncommitted possibilities).
import { h, store, by, act, api, refresh, toast, linked, ideaLinks, tagsOf, notesOf, LABEL, opts, ago, fmtDate,
  section, empty, chips, inlineText, select, formDialog, confirmDialog, pickImages, mediaSrc } from "./ui.js";
import { interestChip, projectCard } from "./overview.js";
import { newSkill, newProject, newResource, newPathway, link } from "./actions.js";
import { openCompanion } from "./companion.js";

let showArchived = false;
let ideaFilter = "open";

export function interestsPage(_, name) {
  const s = store.s;
  const list = s.interests.filter((i) => showArchived || i.status !== "archived");
  const ideas = s.ideas.filter((i) => ideaFilter === "all" || (ideaFilter === "open" ? !["converted", "archived"].includes(i.status) : i.status === ideaFilter));
  const page = [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, "Explore"), h("h1", {}, "Interests & Ideas")),
      h("div.actions", {}, h("button.key.dark", { type: "button", onclick: addInterest }, "Add interest"))),
    section([h("h2", {}, "Interests"), h("label.check.small", {}, h("input", { type: "checkbox", checked: showArchived, onchange: (e) => { showArchived = e.target.checked; rerender(); } }), " Show archived")],
      h("p.sub", {}, "Ongoing areas of curiosity. An interest can exist without any projects."),
      h("div.interest-grid", {}, list.map(interestChip))),
    section([h("h2", { id: "ideas" }, "Idea library"),
      select({ open: "Open ideas", captured: "Captured", exploring: "Exploring", developed: "Developed", ready: "Ready to pursue", converted: "Became projects", archived: "Archived", all: "All" }, ideaFilter, (v) => { ideaFilter = v; rerender(); })],
      h("p.sub", {}, "Ideas don't become projects by themselves. Develop them when you feel like it, and decide."),
      captureInline(),
      ideas.length ? h("ul.idea-list", {}, ideas.map(ideaRow)) : empty("No ideas here yet.")),
  ];
  if (_ === "ideas" || name === "ideas") requestAnimationFrame(() => document.getElementById("ideas")?.scrollIntoView());
  return page;
}
const rerender = () => { for (const f of store.listeners) f(); };

function captureInline() {
  const ta = h("textarea", { id: "ideaInline", rows: 2, placeholder: "Capture a thought, unstructured is fine…" });
  const save = async () => {
    if (!ta.value.trim()) return;
    await act("POST", "ideas", { text: ta.value.trim() }, "Idea saved");
  };
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } });
  return h("div.capture-inline", {}, ta, h("button.key.dark", { type: "button", onclick: save }, "Save"));
}

function ideaRow(i) {
  const ints = linked("idea_interests", i.id).map((x) => by.interests[x]?.name).filter(Boolean);
  return h("li", {}, h("a.idea-row", { href: "#idea/" + i.id },
    h("span.idea-text", {}, i.title || i.text),
    h("span.idea-meta", {}, h("span.status.i-" + i.status, {}, LABEL.idea[i.status]), ints.length ? " · " + ints.join(", ") : "", " · " + ago(i.created_at)),
    tagsOf("idea", i.id).length ? chips(tagsOf("idea", i.id).map((t) => "#" + t)) : null));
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
  const input = h("input.tag-input", { placeholder: "+ tag", "aria-label": "Add a tag" });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && input.value.trim()) { e.preventDefault(); act("PUT", `${api_}/${id}/tags`, { tags: [...tags, input.value.trim()] }); }
  });
  return h("div.tags", {}, tags.map((t) => h("span.chip", {}, "#" + t, h("button.x", { type: "button", "aria-label": "Remove " + t,
    onclick: () => act("PUT", `${api_}/${id}/tags`, { tags: tags.filter((x) => x !== t) }) }, "×"))), input);
}

/** Pick links to other records (checkbox dialog). */
export function linkPicker(title, items, chosen, save) {
  formDialog({ title, fields: [{ name: "ids", label: "", type: "checks", options: items.map((x) => ({ value: x.id, label: x.name || x.title || x.text?.slice(0, 80) })) }],
    values: { ids: chosen }, save: "Save", onSave: async (v) => { await save(v.ids); } });
}

/** Notes list with an add box. */
export function notesBlock(type, id, { title = "Notes", kinds = ["note", "reflection", "ai"], placeholder = "Add a note…" } = {}) {
  const list = notesOf(type, id).filter((n) => kinds.includes(n.kind)).slice().reverse();
  const ta = h("textarea", { rows: 2, placeholder });
  let kind = kinds[0];
  const add = async () => { if (ta.value.trim()) await act("POST", "notes", { entity_type: type, entity_id: id, kind, body: ta.value.trim() }, "Saved"); };
  return section(h("h2", {}, title),
    h("div.note-add", {}, ta, kinds.includes("reflection") ? select({ note: "Note", reflection: "Reflection" }, kind, (v) => { kind = v; }) : null,
      h("button.key", { type: "button", onclick: add }, "Add")),
    list.length ? h("ul.notes", {}, list.map((n) => h("li.note." + n.kind, {},
      h("p.note-meta", {}, n.kind === "ai" ? "Companion (AI explanation, not a source)" : n.kind === "reflection" ? "Reflection" : n.kind === "passage" ? "Passage" : "Note",
        " · ", fmtDate(n.created_at), h("button.link.small", { type: "button", onclick: async () => { if (await confirmDialog("Delete this note?", "Delete")) act("DELETE", "notes/" + n.id); } }, "Delete")),
      h("p.note-body", {}, n.body)))) : null);
}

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
  const topics = (i.topics || "").split(";").map((t) => t.trim()).filter(Boolean);
  const skillNames = new Set(s.skills.map((k) => k.name.toLowerCase()));
  const cover = i.image_url || (images.length && mediaSrc(images[images.length - 1]));
  return [
    h("header.page-head.with-cover", {},
      cover ? h("img.cover", { src: cover, alt: "" }) : null,
      h("div", {}, h("p.eyebrow", {}, h("a", { href: "#interests" }, "Interests"), " / "),
        h("h1", {}, inlineText(i.name, (v) => act("PUT", "interests/" + id, { name: v }), { cls: "h1-input" })),
        h("div.row", {}, select(LABEL.interest, i.status, (v) => act("PUT", "interests/" + id, { status: v }, v === "archived" ? "Archived. Its history is kept." : "Status updated")),
          tagEditor("interest", "interests", id))),
      h("div.actions", {},
        h("button.key", { type: "button", onclick: async () => { for (const d of await pickImages(false)) await api("POST", "media", { data_url: d, interest_id: id, kind: "inspiration" }); refresh(); } }, "Set image"),
        h("button.key.dark", { type: "button", onclick: () => openCompanion({ role: "general", entity_type: "interest", entity_id: id }) }, "Companion"))),
    h("div.two-col", {},
      h("div", {},
        section(h("h2", {}, "About"), inlineText(i.description, (v) => act("PUT", "interests/" + id, { description: v }), { multiline: true, placeholder: "What draws you to it?" })),
        section([h("h2", {}, "Possible topics"), h("span.muted.small", {}, "Click one to add it as a skill")],
          topics.length ? h("div.topics", {}, topics.map((t) => skillNames.has(t.toLowerCase())
            ? h("span.chip.done", { title: "Already a skill" }, t)
            : h("button.chip.btn", { type: "button", onclick: () => newSkill({ name: t, interests: [id] }) }, "+ " + t))) : null,
          inlineText(i.topics, (v) => act("PUT", "interests/" + id, { topics: v }), { multiline: true, placeholder: "Topics, separated by semicolons" })),
        section([h("h2", {}, "Projects"), h("button.link", { type: "button", onclick: () => newProject({ interests: [id] }) }, "New project")],
          projects.length ? h("div.cards", {}, projects.map(projectCard)) : empty("No projects yet, and that's fine.")),
        section([h("h2", {}, "Learning pathways"), h("button.link", { type: "button", onclick: () => newPathway({ interest_id: id }) }, "New pathway")],
          pathways.length ? h("ul.plain", {}, pathways.map((p) => h("li", {}, link("pathway", p), h("span.muted", {}, " · " + p.status)))) : h("p.muted", {}, "None yet.")),
        notesBlock("interest", id),
        images.length ? section(h("h2", {}, "Images"), h("div.media-grid", {}, images.map((m) => h("figure", {}, h("img", { src: mediaSrc(m), alt: m.caption }),
          h("button.link.small", { type: "button", onclick: () => act("DELETE", "media/" + m.id) }, "Remove"))))) : null),
      h("aside", {},
        section([h("h2", {}, "Skills"), h("button.link", { type: "button", onclick: () => linkPicker("Skills for " + i.name, s.skills, skills.map((k) => k.id), (ids) => act("PUT", `interests/${id}/links/skills`, { ids })) }, "Edit")],
          skills.length ? h("ul.plain", {}, skills.map((k) => h("li", {}, link("skill", k), h("span.muted", {}, " · " + LABEL.level[k.level])))) : h("p.muted", {}, "No skills linked.")),
        section(h("h2", {}, "Ideas"), ideas.length ? h("ul.plain", {}, ideas.map((x) => h("li", {}, link("idea", x, x.title || x.text.slice(0, 70))))) : h("p.muted", {}, "No ideas linked.")),
        section([h("h2", {}, "Resources"), h("button.link", { type: "button", onclick: () => newResource({ interests: [id] }) }, "Add")],
          resources.length ? h("ul.plain", {}, resources.map((r) => h("li", {}, link("resource", r), h("span.muted", {}, " · " + LABEL.resource[r.kind])))) : h("p.muted", {}, "Nothing saved yet.")),
        section(h("h2", {}, "Practice"), h("p", {}, sessions.length ? `${sessions.length} sessions, ${Math.round(sessions.reduce((a, x) => a + (x.duration_min || 0), 0) / 60 * 10) / 10} hours` : "No sessions yet."),
          sessions[0] ? h("p.muted.small", {}, "Last: " + (sessions[0].activity || "") + " · " + ago(sessions[0].date)) : null))),
  ];
}

export function ideaPage(id) {
  const i = by.ideas[id];
  if (!i) return empty("That idea doesn't exist any more.", h("a.key", { href: "#interests" }, "Idea library"));
  const s = store.s;
  const ints = linked("idea_interests", id);
  const sks = linked("idea_skills", id);
  const rel = ideaLinks(id);
  const ask = (prompt) => openCompanion({ role: "idea", entity_type: "idea", entity_id: id, prompt });
  const proj = i.project_id && by.projects[i.project_id];
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, h("a", { href: "#interests/ideas" }, "Idea library"), " / ", fmtDate(i.created_at)),
      h("h1", {}, inlineText(i.title, (v) => act("PUT", "ideas/" + id, { title: v }), { cls: "h1-input", placeholder: "Give it a title (optional)" })),
      h("div.row", {}, select(LABEL.idea, i.status, (v) => act("PUT", "ideas/" + id, { status: v })), tagEditor("idea", "ideas", id)))),
    h("blockquote.original", {}, h("p.lbl", {}, "The original thought"), h("p", {}, i.text)),
    proj ? h("div.hint-bar", {}, "This idea became a project: ", link("project", proj)) : null,
    section(h("h2", {}, "Develop it"),
      h("p.sub", {}, "The companion explores it with you. Nothing becomes a project unless you choose to."),
      h("div.dev-actions", {},
        h("button.key", { type: "button", onclick: () => ask("Expand this idea with me.") }, "Expand the idea"),
        h("button.key", { type: "button", onclick: () => ask("Which of my interests does this relate to?") }, "Related interests"),
        h("button.key", { type: "button", onclick: () => ask("What skills would this need, and which do I have?") }, "Required skills"),
        h("button.key", { type: "button", onclick: () => ask("Suggest a few possible approaches.") }, "Possible approaches"),
        h("button.key", { type: "button", onclick: () => ask("What materials and equipment might this need?") }, "Materials & equipment"),
        h("button.key", { type: "button", onclick: () => ask("Suggest a small, manageable first experiment.") }, "A first experiment"),
        !proj ? h("button.key.dark", { type: "button", onclick: () => convert(i) }, "Convert into project") : null,
        h("button.key", { type: "button", onclick: async () => { await act("PUT", "ideas/" + id, { status: i.body ? "developed" : i.status }, "Saved for later. It stays in the library."); location.hash = "#interests/ideas"; } }, "Save for later"))),
    h("div.two-col", {},
      h("div", {},
        section(h("h2", {}, "Developed version"), inlineText(i.body, (v) => act("PUT", "ideas/" + id, { body: v }), { multiline: true, placeholder: "Your developing thinking. The original thought above is never changed." })),
        notesBlock("idea", id)),
      h("aside", {},
        section([h("h2", {}, "Interests"), h("button.link", { type: "button", onclick: () => linkPicker("Interests", s.interests.filter((x) => x.status !== "archived"), ints, (ids) => act("PUT", `ideas/${id}/links/interests`, { ids })) }, "Edit")],
          chips(ints.map((x) => by.interests[x]?.name).filter(Boolean)) || h("p.muted", {}, "None yet.")),
        section([h("h2", {}, "Skills it needs"), h("button.link", { type: "button", onclick: () => linkPicker("Skills", s.skills, sks, (ids) => act("PUT", `ideas/${id}/links/skills`, { ids })) }, "Edit")],
          sks.length ? h("ul.plain", {}, sks.map((x) => h("li", {}, link("skill", by.skills[x]), h("span.muted", {}, " · " + LABEL.level[by.skills[x].level])))) : h("p.muted", {}, "None yet.")),
        section([h("h2", {}, "Related ideas"), h("button.link", { type: "button", onclick: () => linkPicker("Related ideas", s.ideas.filter((x) => x.id !== id), rel, (ids) => act("PUT", `ideas/${id}/links/ideas`, { ids })) }, "Edit")],
          rel.length ? h("ul.plain", {}, rel.map((x) => h("li", {}, link("idea", by.ideas[x], by.ideas[x].title || by.ideas[x].text.slice(0, 70))))) : h("p.muted", {}, "None linked.")),
        h("p", {}, h("button.link.small", { type: "button", onclick: () => act("DELETE", "ideas/" + id, undefined, "Archived") }, "Archive idea")))),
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
