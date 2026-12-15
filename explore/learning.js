// Learning & Skills: project-led pathways (foundations → first attempt → application → refinement) and reusable skills.
import { h, store, by, act, api, refresh, linked, notesOf, LABEL, opts, ago, fmtDate, fmtMin, progress,
  section, empty, chips, inlineText, select, formDialog, confirmDialog } from "./ui.js";
import { newPathway, newSkill, startActivity, link } from "./actions.js";
import { openCompanion } from "./companion.js";
import { linkPicker, notesBlock } from "./interests.js";

const rerender = () => { for (const f of store.listeners) f(); };
const LEVELS = Object.keys(LABEL.level);
let showDonePaths = false;

export function learningPage() {
  const s = store.s;
  const paths = s.pathways.filter((p) => showDonePaths || ["active", "paused"].includes(p.status));
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, "Explore"), h("h1", {}, "Learning & Skills")),
      h("div.actions", {},
        h("button.key", { type: "button", onclick: () => openCompanion({ role: "learning", prompt: "Help me plan a learning pathway. Ask what I want to learn and what I already know." }) }, "Plan with the companion"),
        h("button.key.dark", { type: "button", onclick: () => newPathway() }, "New pathway"))),
    section([h("h2", {}, "Learning pathways"), h("label.check.small", {}, h("input", { type: "checkbox", checked: showDonePaths, onchange: (e) => { showDonePaths = e.target.checked; rerender(); } }), " Show finished")],
      h("p.sub", {}, "Foundations → first attempt → application → refinement. Enough knowledge to try something real, not mastery first."),
      paths.length ? h("div.cards", {}, paths.map(pathwayCard)) : empty("No pathways yet. You said you'd like to start with basic electronics and leatherwork fundamentals; either is a good first pathway.",
        h("button.key", { type: "button", onclick: () => newPathway({ title: "Electronics fundamentals", interest_id: s.interests.find((i) => i.name === "Electronics")?.id || "" }) }, "Electronics fundamentals"),
        h("button.key", { type: "button", onclick: () => newPathway({ title: "Leatherwork fundamentals", interest_id: s.interests.find((i) => i.name === "Leatherwork")?.id || "" }) }, "Leatherwork fundamentals"))),
    section([h("h2", {}, "Skills"), h("button.link", { type: "button", onclick: () => newSkill() }, "Add a skill")],
      h("p.sub", {}, "Skills are shared across interests and projects. Levels change only when you change them."),
      s.skills.length ? skillTable(s) : empty("No skills yet. Add them from an interest's topics, or here.")),
  ];
}

function pathwayCard(p) {
  const s = store.s;
  const stages = s.stages.filter((x) => x.pathway_id === p.id);
  const items = s.exercises.filter((e) => stages.some((x) => x.id === e.stage_id));
  const cur = stages.find((x) => !x.done_at);
  return h("a.card", { href: "#pathway/" + p.id },
    h("p.eyebrow", {}, by.interests[p.interest_id]?.name || "Learning", p.status !== "active" ? " · " + p.status : ""),
    h("h3", {}, p.title),
    p.objective ? h("p.desc", {}, p.objective.slice(0, 140)) : null,
    h("ol.stage-dots", {}, stages.map((x) => h("li", { class: x.done_at ? "done" : x === cur ? "now" : "", title: x.title }, LABEL.stage[x.kind]))),
    h("p.small.muted", {}, `${items.filter((e) => e.status === "done").length} of ${items.length} items done` + (cur ? ` · now: ${cur.title}` : "")));
}

function skillTable(s) {
  const usedIn = (id) => linked("project_skills", id, 1).length + s.tasks.filter((t) => t.skill_id === id).length;
  return h("table.skills", {}, h("thead", {}, h("tr", {}, ["Skill", "Level", "Interests", "Used in", "Sessions", ""].map((x) => h("th", {}, x)))),
    h("tbody", {}, s.skills.map((k) => h("tr", {},
      h("td", {}, link("skill", k)),
      h("td", {}, levelMeter(k)),
      h("td.small", {}, linked("interest_skills", k.id, 1).map((i) => by.interests[i]?.name).filter(Boolean).join(", ")),
      h("td.small", {}, usedIn(k.id) || "—"),
      h("td.small", {}, s.sessions.filter((x) => x.skill_id === k.id && x.status === "done").length || "—"),
      h("td", {}, select(LABEL.level, k.level, (v) => act("PUT", "skills/" + k.id, { level: v }, "Level updated")))))));
}

export function levelMeter(k) {
  const i = LEVELS.indexOf(k.level);
  return h("span.level", { title: LABEL.level[k.level] }, LEVELS.slice(1).map((_, n) => h("i", { class: n < i ? "on" : "" })), h("span", {}, LABEL.level[k.level]));
}

export function pathwayPage(id) {
  const p = by.pathways[id];
  if (!p) return empty("That pathway doesn't exist any more.", h("a.key", { href: "#learning" }, "Learning"));
  const s = store.s;
  const stages = s.stages.filter((x) => x.pathway_id === id).sort((a, b) => a.position - b.position);
  const sks = linked("pathway_skills", id), projs = linked("pathway_projects", id), res = linked("pathway_resources", id);
  const put = (k) => (v) => act("PUT", "pathways/" + id, { [k]: v });
  const addStage = h("input.add", { placeholder: "+ Add a stage" });
  addStage.addEventListener("keydown", (e) => { if (e.key === "Enter" && addStage.value.trim()) act("POST", "stages", { pathway_id: id, title: addStage.value.trim(), kind: stages.length ? "refinement" : "foundations" }); });
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, h("a", { href: "#learning" }, "Learning"), p.interest_id ? [" / ", link("interest", by.interests[p.interest_id])] : null),
      h("h1", {}, inlineText(p.title, put("title"), { cls: "h1-input" })),
      h("div.row", {}, select({ active: "Active", paused: "Paused", completed: "Completed", archived: "Archived" }, p.status, put("status")),
        h("select", { onchange: (e) => put("interest_id")(e.target.value || null) }, h("option", { value: "" }, "No interest"),
          s.interests.filter((i) => i.status !== "archived").map((i) => h("option", { value: i.id, selected: i.id === p.interest_id }, i.name))))),
      h("div.actions", {}, h("button.key.dark", { type: "button", onclick: () => openCompanion({ role: "learning", entity_type: "pathway", entity_id: id }) }, "Companion"),
        h("button.key", { type: "button", title: "Delete this pathway", onclick: () => deletePathway(p, stages) }, "Delete"))),
    section(h("h2", {}, "Objective"), inlineText(p.objective, put("objective"), { multiline: true, placeholder: "What you'd like to be able to do" })),
    h("div.pathway", {}, stages.map((st) => stageBlock(st, p)), h("div.stage-add", {}, addStage,
      h("button.link", { type: "button", onclick: () => openCompanion({ role: "learning", entity_type: "pathway", entity_id: id, prompt: "Suggest concepts and exercises for these stages. Ask me what I already know first." }) }, "Fill stages with the companion"))),
    h("div.two-col", {},
      h("div", {},
        section(h("h2", {}, "Notes"), inlineText(p.notes, put("notes"), { multiline: true })),
        section(h("h2", {}, "Reflection"), inlineText(p.reflection, put("reflection"), { multiline: true, placeholder: "What worked, what's still weak, is more practice worth it?" })),
        stages.some((x) => x.kind === "refinement" && x.done_at) && !stages.some((x) => x.kind === "practice")
          ? h("button.key", { type: "button", onclick: () => act("POST", "stages", { pathway_id: id, kind: "practice", title: "Practice programme", description: "Regular, deliberate practice to build proficiency." }) }, "Turn this into a regular practice programme") : null),
      h("aside", {},
        section([h("h2", {}, "Skills"), h("button.link", { type: "button", onclick: () => linkPicker("Skills", s.skills, sks, (ids) => act("PUT", `pathways/${id}/links/skills`, { ids })) }, "Edit")],
          sks.length ? h("ul.plain", {}, sks.map((x) => h("li", {}, link("skill", by.skills[x]), " ", levelMeter(by.skills[x])))) : h("p.muted", {}, "None.")),
        section([h("h2", {}, "Applied in projects"), h("button.link", { type: "button", onclick: () => linkPicker("Projects", s.projects, projs, (ids) => act("PUT", `pathways/${id}/links/projects`, { ids })) }, "Edit")],
          projs.length ? h("ul.plain", {}, projs.map((x) => h("li", {}, link("project", by.projects[x])))) : h("p.muted", {}, "None yet.")),
        section([h("h2", {}, "Resources"), h("button.link", { type: "button", onclick: () => linkPicker("Resources", s.resources.filter((r) => r.status !== "archived"), res, (ids) => act("PUT", `pathways/${id}/links/resources`, { ids })) }, "Edit")],
          res.length ? h("ul.plain", {}, res.map((x) => h("li", {}, link("resource", by.resources[x])))) : h("p.muted", {}, "None.")))),
  ];
}

function stageBlock(st, p) {
  const s = store.s;
  const items = s.exercises.filter((e) => e.stage_id === st.id).sort((a, b) => a.position - b.position);
  const add = h("input.add", { placeholder: "+ Add a concept or exercise" });
  add.addEventListener("keydown", (e) => { if (e.key === "Enter" && add.value.trim()) act("POST", "exercises", { title: add.value.trim(), stage_id: st.id, kind: st.kind === "foundations" ? "concept" : "exercise" }); });
  return h("section.stage.pstage" + (st.done_at ? ".done" : ""), {},
    h("div.stage-head", {},
      h("input", { type: "checkbox", checked: !!st.done_at, title: "Stage done", onchange: (e) => act("PUT", "stages/" + st.id, { done: e.target.checked }) }),
      select(LABEL.stage, st.kind, (v) => act("PUT", "stages/" + st.id, { kind: v }), "stage-kind"),
      inlineText(st.title, (v) => act("PUT", "stages/" + st.id, { title: v }), { cls: "stage-title" }),
      h("button.icon", { type: "button", title: "Delete stage", onclick: async () => { if (await confirmDialog(`Delete “${st.title}”? Its items stay in your learning but lose their stage.`, "Delete")) act("DELETE", "stages/" + st.id); } }, "×")),
    inlineText(st.description, (v) => act("PUT", "stages/" + st.id, { description: v }), { multiline: true, placeholder: "What this stage is for", cls: "stage-desc" }),
    h("ul.items", {}, items.map((e) => h("li.item.st-" + e.status, {},
      h("input", { type: "checkbox", checked: e.status === "done", title: "Done", onchange: (x) => act("PUT", "exercises/" + e.id, { status: x.target.checked ? "done" : "not_started" }) }),
      h("span.item-kind", {}, e.kind === "concept" ? "Concept" : "Exercise"),
      h("span.item-title", {}, inlineText(e.title, (v) => act("PUT", "exercises/" + e.id, { title: v }))),
      h("span.task-meta", {},
        e.skill_id ? h("span", {}, by.skills[e.skill_id]?.name) : null,
        e.project_id ? link("project", by.projects[e.project_id]) : null,
        e.estimate_min ? h("span", {}, fmtMin(e.estimate_min)) : null),
      h("span.item-tools", {},
        e.status !== "done" ? h("button.link", { type: "button", onclick: () => startActivity({ title: e.title, minutes: e.estimate_min || 30, ref: { exercise_id: e.id, skill_id: e.skill_id, project_id: e.project_id, interest_id: p.interest_id } }) }, "Start") : null,
        h("button.link", { type: "button", onclick: () => editItem(e) }, "Edit"))))),
    add);
}

function editItem(e) {
  const s = store.s;
  formDialog({
    title: e.kind === "concept" ? "Concept" : "Exercise",
    fields: [
      { name: "title", label: "Title", required: true },
      { name: "kind", label: "Type", type: "select", options: [{ value: "concept", label: "Concept or lesson" }, { value: "exercise", label: "Exercise" }] },
      { name: "description", label: "Description", type: "textarea", rows: 3 },
      { name: "estimate_min", label: "Minutes", type: "number", min: 1, max: 6000 },
      { name: "skill_id", label: "Skill", type: "select", blank: "—", options: s.skills.map((k) => ({ value: k.id, label: k.name })) },
      { name: "project_id", label: "Project", type: "select", blank: "—", options: s.projects.map((k) => ({ value: k.id, label: k.title })) },
      { name: "notes", label: "Notes", type: "textarea", rows: 2 },
    ],
    values: { ...e, skill_id: e.skill_id || "", project_id: e.project_id || "" },
    extra: h("p", {}, h("button.link.small", { type: "button", onclick: async (x) => { x.target.closest("dialog").close(); if (await confirmDialog("Delete this item?", "Delete")) act("DELETE", "exercises/" + e.id); } }, "Delete")),
    onSave: async (v) => { await act("PUT", "exercises/" + e.id, { ...v, skill_id: v.skill_id || null, project_id: v.project_id || null }); },
  });
}

export function skillPage(id) {
  const k = by.skills[id];
  if (!k) return empty("That skill doesn't exist any more.", h("a.key", { href: "#learning" }, "Learning"));
  const s = store.s;
  const ints = linked("interest_skills", id, 1);
  const projects = [...new Set([...linked("project_skills", id, 1), ...s.tasks.filter((t) => t.skill_id === id).map((t) => t.project_id)])].map((x) => by.projects[x]).filter(Boolean);
  const paths = linked("pathway_skills", id, 1).map((x) => by.pathways[x]).filter(Boolean);
  const sessions = s.sessions.filter((x) => x.skill_id === id && x.status === "done");
  const exercises = s.exercises.filter((e) => e.skill_id === id);
  const hist = s.skill_history.filter((x) => x.skill_id === id).slice().reverse();
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, h("a", { href: "#learning" }, "Skills")),
      h("h1", {}, inlineText(k.name, (v) => act("PUT", "skills/" + id, { name: v }), { cls: "h1-input" })),
      h("div.row", {}, levelMeter(k), select(LABEL.level, k.level, (v) => act("PUT", "skills/" + id, { level: v }, "Level updated")))),
      h("div.actions", {}, h("button.key", { type: "button", onclick: () => openCompanion({ role: "review", prompt: `Looking at my practice with ${k.name}, where do you think I am? Only suggest a level change if my sessions show it.` }) }, "Review with the companion"))),
    h("div.two-col", {},
      h("div", {},
        section(h("h2", {}, "Description"), inlineText(k.description, (v) => act("PUT", "skills/" + id, { description: v }), { multiline: true })),
        section(h("h2", {}, "Progression"), hist.length ? h("ol.timeline", {}, hist.map((x) => h("li", {}, h("span.when", {}, fmtDate(x.created_at)),
          h("span", {}, `${LABEL.level[x.from_level] || "—"} → ${LABEL.level[x.to_level]}`, x.source !== "user" ? h("span.muted", {}, ` (${x.source})`) : null, x.note ? " — " + x.note : ""))))
          : h("p.muted", {}, "No changes yet. Levels move only when you say so.")),
        section(h("h2", {}, `Practice (${sessions.length} sessions, ${fmtMin(sessions.reduce((a, x) => a + (x.duration_min || 0), 0)) || "0 min"})`),
          sessions.length ? h("ul.plain", {}, sessions.slice(0, 12).map((x) => h("li", {}, fmtDate(x.date), " · ", x.activity || "Session", x.outcome ? h("span.muted", {}, " — " + x.outcome) : null))) : h("p.muted", {}, "None yet.")),
        notesBlock("skill", id)),
      h("aside", {},
        section([h("h2", {}, "Interests"), h("button.link", { type: "button", onclick: () => linkPicker("Interests", s.interests.filter((x) => x.status !== "archived"), ints, (ids) => act("PUT", `skills/${id}/links/interests`, { ids })) }, "Edit")],
          chips(ints.map((x) => by.interests[x]?.name).filter(Boolean)) || h("p.muted", {}, "None.")),
        section(h("h2", {}, "Projects"), projects.length ? h("ul.plain", {}, projects.map((x) => h("li", {}, link("project", x)))) : h("p.muted", {}, "None.")),
        section(h("h2", {}, "Pathways"), paths.length ? h("ul.plain", {}, paths.map((x) => h("li", {}, link("pathway", x)))) : h("p.muted", {}, "None.")),
        section(h("h2", {}, "Exercises"), exercises.length ? h("ul.plain", {}, exercises.map((x) => h("li", {}, x.title, x.status === "done" ? " ✓" : ""))) : h("p.muted", {}, "None.")),
        h("p", {}, h("button.link.small", { type: "button", onclick: async () => { if (await confirmDialog(`Delete the skill “${k.name}”? Tasks and sessions keep their records but lose the link.`, "Delete")) { await act("DELETE", "skills/" + id); location.hash = "#learning"; } } }, "Delete skill")))),
  ];
}

async function deletePathway(p, stages) {
  const items = store.s.exercises.filter((e) => stages.some((st) => st.id === e.stage_id)).length;
  const parts = [stages.length && `${stages.length} stage${stages.length === 1 ? "" : "s"}`, items && `${items} concept${items === 1 ? "" : "s"} and exercise${items === 1 ? "" : "s"}`].filter(Boolean);
  const what = `Delete the pathway “${p.title}”${parts.length ? " with its " + parts.join(" and ") : ""}? Your practice history stays. This can't be undone. (Setting it to Archived hides it and keeps everything.)`;
  if (await confirmDialog(what, "Delete")) {
    await act("DELETE", `pathways/${p.id}/forever`, undefined, "Deleted");
    location.hash = "#learning";
  }
}
