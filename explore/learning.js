// Learning: project-led pathways (foundations → first attempt → application → refinement) and reusable skills.
import { h, store, by, act, linked, LABEL, fmtDate, fmtMin, section, empty, bar, titleInput, pageHead, cols,
  inlineText, addInput, select, formDialog, confirmDialog } from "./ui.js";
import { newPathway, newSkill, startActivity, link } from "./actions.js";
import { openCompanion } from "./companion.js";
import { linkPicker, linkList, linkedBlock, notesBlock } from "./interests.js";

const rerender = () => { for (const f of store.listeners) f(); };
const place = (a, b) => a.position - b.position;
const stagesOf = (id) => store.s.stages.filter((x) => x.pathway_id === id).sort(place);
const itemsOf = (st) => store.s.exercises.filter((e) => e.stage_id === st.id).sort(place);
const startItem = (e, p) => h("button.act", { type: "button", onclick: () => startActivity({ title: e.title, minutes: e.estimate_min || 30, ref: { exercise_id: e.id, skill_id: e.skill_id, project_id: e.project_id, interest_id: p.interest_id } }) }, "Start");
let showDonePaths = false;

export function learningPage() {
  const s = store.s, live = (p) => ["active", "paused"].includes(p.status);
  const paths = s.pathways.filter((p) => showDonePaths || live(p));
  return [
    pageHead("Learning", h("button.key", { type: "button", onclick: () => newPathway() }, "New pathway"),
      h("button.key", { type: "button", onclick: () => openCompanion({ role: "learning", prompt: "Help me plan a learning pathway. Ask what I want to learn and what I already know." }) }, "Plan one with the companion"),
      s.pathways.some((p) => !live(p)) ? h("button.key", { type: "button", onclick: () => { showDonePaths = !showDonePaths; rerender(); } }, showDonePaths ? "Hide finished" : "Show finished") : null),
    paths.map((p) => section([h("h2", {}, link("pathway", p)), p.status !== "active" ? h("span.soft", {}, p.status) : null], cols("Stage", "Progress", "What to do", ""), stagesOf(p.id).map((st) => stageRow(st, p)))),
    section([h("h2", {}, "Skills"), h("button.act", { type: "button", onclick: () => newSkill() }, "Add a skill")],
      s.skills.length ? [cols("Skill", "Level", "Interests", "Used in"), s.skills.map((k) => h("div.r4", {}, h("p", {}, link("skill", k)),
        h("div", {}, select(LABEL.level, k.level, (v) => act("PUT", "skills/" + k.id, { level: v }))), h("span", {}, linked("interest_skills", k.id, 1).map((i) => by.interests[i]?.name).filter(Boolean).join(", ")),
        h("div", {}, linkList("project", usedIn(k.id), by.projects))))] : null),
  ];
}
const usedIn = (id) => [...new Set([...linked("project_skills", id, 1), ...store.s.tasks.filter((t) => t.skill_id === id).map((t) => t.project_id)])].filter((x) => by.projects[x]);

function stageRow(st, p) {
  const items = itemsOf(st);
  return h("div.r4", {}, h("span", {}, st.title), h("span.soft", {}, st.done_at ? "Done" : items.length ? `${items.filter((e) => e.status === "done").length} of ${items.length} done` : ""),
    h("div.wide", {}, items.length ? items.map((e) => h("div.item-line" + (e.status === "done" ? ".done" : ""), {},
      h("input", { type: "checkbox", checked: e.status === "done", "aria-label": "Done: " + e.title, onchange: (x) => act("PUT", "exercises/" + e.id, { status: x.target.checked ? "done" : "not_started" }) }),
      h("span", {}, e.title), h("span.soft.num", {}, fmtMin(e.estimate_min)), h("span", {}, e.status !== "done" ? startItem(e, p) : null))) : h("p.soft", {}, st.description)));
}

export function pathwayPage(id) {
  const p = by.pathways[id];
  if (!p) return empty("That pathway doesn't exist any more.", h("a.key", { href: "#learning" }, "Learning"));
  const s = store.s, stages = stagesOf(id);
  const sks = linked("pathway_skills", id), projs = linked("pathway_projects", id), res = linked("pathway_resources", id);
  const put = (k) => (v) => act("PUT", "pathways/" + id, { [k]: v });
  const addStage = addInput("addStage", "Add a stage", (title) => act("POST", "stages", { pathway_id: id, title, kind: stages.length ? "refinement" : "foundations" }));
  const edit = (title, all, ids, other) => () => linkPicker(title, all, ids, (x) => act("PUT", `pathways/${id}/links/${other}`, { ids: x }));
  return [
    bar("#learning", "Back to learning", titleInput(p.title, put("title")),
      h("div.next", {}, h("button.act", { type: "button", onclick: () => openCompanion({ role: "learning", entity_type: "pathway", entity_id: id, prompt: "Suggest concepts and exercises for these stages. Ask me what I already know first." }) }, "Fill the stages with the companion"))),
    h("div.cols", {},
      h("div.facts", {},
        section(h("h2", {}, "Objective"), inlineText(p.objective, put("objective"), { multiline: true, placeholder: "What you'd like to be able to do" })),
        section(h("h2", {}, "Status"), select({ active: "Active", paused: "Paused", completed: "Completed", archived: "Archived" }, p.status, put("status"))),
        section(h("h2", {}, "Interest"), select({ "": "None", ...Object.fromEntries(s.interests.filter((i) => i.status !== "archived" || i.id === p.interest_id).map((i) => [i.id, i.name])) }, p.interest_id || "", (v) => put("interest_id")(v || null))),
        linkedBlock("Skills", linkList("skill", sks, by.skills), edit("Skills", s.skills, sks, "skills")),
        linkedBlock("Used in projects", linkList("project", projs, by.projects), edit("Projects", s.projects, projs, "projects")),
        linkedBlock("References", linkList("resource", res, by.resources), edit("References", s.resources.filter((r) => r.status !== "archived"), res, "resources")),
        section(h("h2", {}, "Notes"), inlineText(p.notes, put("notes"), { multiline: true, placeholder: "Anything to remember" })),
        section(h("h2", {}, "Reflection"), inlineText(p.reflection, put("reflection"), { multiline: true, placeholder: "What worked, and what's still weak?" })),
        h("button.key", { type: "button", onclick: () => deletePathway(p, stages) }, "Delete pathway")),
      h("div", {}, stages.map((st) => stageBlock(st, p)),
        h("section.stage", {}, addStage, stages.some((x) => x.kind === "refinement" && x.done_at) && !stages.some((x) => x.kind === "practice")
          ? h("button.act", { type: "button", onclick: () => act("POST", "stages", { pathway_id: id, kind: "practice", title: "Practice programme", description: "Regular, deliberate practice to build proficiency." }) }, "Turn this into a regular practice programme") : null))),
  ];
}

function stageBlock(st, p) {
  const add = addInput("addItem-" + st.id, "Add a concept or exercise", (title) => act("POST", "exercises", { title, stage_id: st.id, kind: st.kind === "foundations" ? "concept" : "exercise" }));
  return h("section.stage" + (st.done_at ? ".done" : ""), {},
    h("div.stage-head", {}, inlineText(st.title, (v) => act("PUT", "stages/" + st.id, { title: v }), { multiline: true, cls: "stage-title" }),
      inlineText(st.description, (v) => act("PUT", "stages/" + st.id, { description: v }), { multiline: true, placeholder: "What this stage is for", cls: "soft" }),
      h("div.stage-tools", {}, h("label.check", {}, h("input", { type: "checkbox", checked: !!st.done_at, onchange: (e) => act("PUT", "stages/" + st.id, { done: e.target.checked }) }), "Done"),
        select(LABEL.stage, st.kind, (v) => act("PUT", "stages/" + st.id, { kind: v })),
        h("button.tool", { type: "button", "aria-label": "Delete stage", onclick: async () => { if (await confirmDialog(`Delete “${st.title}”? Its items stay in your learning but lose their stage.`, "Delete")) act("DELETE", "stages/" + st.id); } }, "Delete"))),
    h("div", {}, h("ul.tasks", {}, itemsOf(st).map((e) => h("li.task" + (e.status === "done" ? ".done" : ""), {}, h("div.task-line", {},
      h("input", { type: "checkbox", checked: e.status === "done", "aria-label": "Done: " + e.title, onchange: (x) => act("PUT", "exercises/" + e.id, { status: x.target.checked ? "done" : "not_started" }) }),
      h("button.task-title", { type: "button", onclick: () => editItem(e) }, e.title), h("span.num", {}, fmtMin(e.estimate_min)), h("span", {}, e.status !== "done" ? startItem(e, p) : null))))), add));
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
      { name: "skill_id", label: "Skill", type: "select", blank: "None", options: s.skills.map((k) => ({ value: k.id, label: k.name })) },
      { name: "project_id", label: "Project", type: "select", blank: "None", options: s.projects.map((k) => ({ value: k.id, label: k.title })) },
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
  const s = store.s, put = (key) => (v) => act("PUT", "skills/" + id, { [key]: v });
  const ints = linked("interest_skills", id, 1), projects = usedIn(id), paths = linked("pathway_skills", id, 1);
  const sessions = s.sessions.filter((x) => x.skill_id === id && x.status === "done");
  const exercises = s.exercises.filter((e) => e.skill_id === id);
  const hist = s.skill_history.filter((x) => x.skill_id === id).slice().reverse();
  const when = (d) => h("span.num.soft", {}, fmtDate(d, { day: "numeric", month: "short", year: "numeric" }));
  return [
    bar("#learning", "Back to learning", titleInput(k.name, put("name")),
      h("div.next", {}, h("button.act", { type: "button", onclick: () => openCompanion({ role: "review", prompt: `Looking at my practice with ${k.name}, where do you think I am? Only suggest a level change if my sessions show it.` }) }, "Review it with the companion"))),
    h("div.split", {},
      h("div", {},
        section(h("h2", {}, "Description"), inlineText(k.description, put("description"), { multiline: true, placeholder: "What it is" })),
        sessions.length ? section(h("h2", {}, `Practice, ${fmtMin(sessions.reduce((a, x) => a + (x.duration_min || 0), 0))} in all`),
          sessions.slice(0, 12).map((x) => h("div.r2", {}, when(x.date), h("p", {}, [x.activity || "Session", x.outcome].filter(Boolean).join(". "))))) : null,
        hist.length ? section(h("h2", {}, "How it has moved"), hist.map((x) => h("div.r2", {}, when(x.created_at), h("p", {}, `${LABEL.level[x.from_level] || "Not started"} to ${LABEL.level[x.to_level]}`, x.note ? ". " + x.note : "")))) : null,
        notesBlock("skill", id)),
      h("div", {},
        section(h("h2", {}, "Level"), select(LABEL.level, k.level, put("level"))),
        linkedBlock("Interests", linkList("interest", ints, by.interests), () => linkPicker("Interests", s.interests.filter((x) => x.status !== "archived"), ints, (ids) => act("PUT", `skills/${id}/links/interests`, { ids }))),
        projects.length ? linkedBlock("Used in projects", linkList("project", projects, by.projects)) : null,
        paths.length ? linkedBlock("Pathways", linkList("pathway", paths, by.pathways)) : null,
        exercises.length ? section(h("h2", {}, "Exercises"), exercises.map((x) => h("p", {}, x.title, x.status === "done" ? h("span.soft", {}, " done") : ""))) : null,
        h("button.key", { type: "button", onclick: async () => { if (await confirmDialog(`Delete the skill “${k.name}”? Tasks and sessions keep their records but lose the link.`, "Delete")) { await act("DELETE", "skills/" + id); location.hash = "#learning"; } } }, "Delete skill"))),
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
