// Shared actions used by several pages: sessions, task status (with the unblocking flow), new records.
import { h, act, api, store, by, refresh, toast, formDialog, LABEL, opts, localIso, linked } from "./ui.js";
import { openCompanion } from "./companion.js";

const list = (arr, label = (x) => x.name || x.title) => arr.map((x) => ({ value: x.id, label: label(x) }));
const liveInterests = () => store.s.interests.filter((i) => i.status !== "archived");
const liveProjects = () => store.s.projects.filter((p) => !["completed", "abandoned"].includes(p.status));

/** Start an activity right now (no scheduling needed). */
export async function startActivity(a) {
  const ref = a.ref || {};
  const kind = ref.task_id ? "project" : a.minutes <= 20 ? "micro" : "development";
  const body = { activity: a.title, kind, interest_id: ref.interest_id || null, project_id: ref.project_id || null,
    task_id: ref.task_id || null, skill_id: ref.skill_id || null, exercise_id: ref.exercise_id || null };
  if (ref.exercise_id && by.exercises[ref.exercise_id]?.status === "not_started") await api("PUT", "exercises/" + ref.exercise_id, { status: "in_progress" });
  if (ref.resource_id) {
    const r = by.resources[ref.resource_id];
    body.interest_id = body.interest_id || linked("resource_interests", r.id)[0] || null;
  }
  await act("POST", "sessions/start", body, "Session started. Finish it from the bar at the top.");
}

/** Log a session (or finish the running one). Every field but the activity is optional. */
export function logSession(prefill = {}, running = null) {
  const s = running || prefill;
  const task = s.task_id && by.tasks[s.task_id];
  const skill = s.skill_id && by.skills[s.skill_id];
  const ex = s.exercise_id && by.exercises[s.exercise_id];
  const fields = [
    { name: "activity", label: "What did you do?", required: true },
    { name: "kind", label: "Type", type: "select", options: opts(LABEL.session) },
    { name: "interest_id", label: "Interest", type: "select", blank: "—", options: list(liveInterests()) },
    { name: "project_id", label: "Project", type: "select", blank: "—", options: list(liveProjects()) },
    { name: "skill_id", label: "Skill practised", type: "select", blank: "—", options: list(store.s.skills) },
    running ? { name: "duration_min", label: "Minutes", type: "number", min: 0, max: 1440, hint: "Leave empty to use the time since you started" }
      : { name: "duration_min", label: "Minutes", type: "number", min: 0, max: 1440 },
    !running && { name: "date", label: "Date", type: "date" },
    { name: "outcome", label: "Outcome", type: "textarea", rows: 2 },
    { name: "difficulty", label: "How hard was it?", type: "select", blank: "—", options: [1, 2, 3, 4, 5].map((n) => ({ value: n, label: ["", "Easy", "Comfortable", "Some stretch", "Hard", "Very hard"][n] })) },
    { name: "reflection", label: "Reflection", type: "textarea", rows: 2 },
    { name: "next_step", label: "Next step", placeholder: "What you'd do next time" },
    skill && { name: "skill_level", label: `Has ${skill.name} moved on? (now ${LABEL.level[skill.level]})`, type: "select", blank: "No change", options: opts(LABEL.level) },
    task && task.status !== "completed" && { name: "task_done", label: `Task finished: ${task.title}`, type: "check" },
    ex && ex.status !== "done" && { name: "exercise_done", label: `${ex.kind === "concept" ? "Concept understood" : "Exercise done"}: ${ex.title}`, type: "check" },
  ].filter(Boolean);
  const values = { kind: "development", date: localIso(), ...s, difficulty: s.difficulty ?? "", duration_min: running ? "" : s.duration_min };
  formDialog({
    title: running ? "Finish session" : "Log a session", fields, values, save: running ? "Finish" : "Save",
    onSave: async (v) => {
      for (const k of ["interest_id", "project_id", "skill_id"]) v[k] = v[k] || null;
      v.difficulty = v.difficulty ? Number(v.difficulty) : null;
      if (!v.skill_level) delete v.skill_level;
      const exDone = v.exercise_done; delete v.exercise_done;
      if (running) await api("POST", `sessions/${running.id}/finish`, v);
      else {
        const lvl = v.skill_level; delete v.skill_level; delete v.task_done;
        await api("POST", "sessions", { ...v, task_id: s.task_id || null, exercise_id: s.exercise_id || null, status: "done" });
        if (lvl && v.skill_id) await api("PUT", "skills/" + v.skill_id, { level: lvl });
      }
      if (exDone && ex) await api("PUT", "exercises/" + ex.id, { status: "done" });
      await refresh();
      toast("Session recorded");
    },
  });
}

/** Change a task's status. Blocked / learning required open the unblocking flow. */
export async function setTaskStatus(task, status) {
  if (status === "blocked" || status === "learning_required") return blockFlow(task, status);
  await act("PUT", "tasks/" + task.id, { status });
}

export function blockFlow(task, status = "blocked") {
  const open = store.s.blockers.find((b) => b.task_id === task.id && !b.resolved_at);
  formDialog({
    title: status === "blocked" ? "What's got you stuck?" : "What do you need to learn first?",
    fields: [
      { name: "summary", label: "In your own words", type: "textarea", rows: 3, placeholder: "e.g. I've never attached handles to a leather bag and don't know which method holds up." },
      { name: "status", label: "", type: "select", options: [{ value: "blocked", label: "Blocked: hit a problem, can't proceed" }, { value: "learning_required", label: "Learning required: need to understand or practise something first" }] },
      { name: "talk", label: "Work through it with the companion now", type: "check" },
    ],
    values: { summary: open?.summary || "", status, talk: true },
    save: "Continue",
    onSave: async (v) => {
      const b = await api("POST", `tasks/${task.id}/block`, { summary: v.summary, status: v.status });
      await refresh();
      if (v.talk) openCompanion({ role: "unblock", entity_type: "blocker", entity_id: b.id,
        prompt: v.summary ? `I'm stuck on "${task.title}". ${v.summary}` : `I'm stuck on "${task.title}".` });
    },
  });
}

export function newProject(prefill = {}) {
  formDialog({
    title: "New project",
    fields: [
      { name: "title", label: "Title", required: true },
      { name: "kind", label: "Type", type: "select", options: opts(LABEL.kind), hint: "Skill exercise: one technique. Small: a few techniques. Ambitious: several stages and skills." },
      { name: "description", label: "Description", type: "textarea", rows: 2 },
      { name: "outcome", label: "Intended outcome", type: "textarea", rows: 2 },
      { name: "interests", label: "Interests", type: "checks", options: list(liveInterests()) },
    ],
    values: { kind: "small", ...prefill },
    save: "Create",
    onSave: async (v) => {
      const { interests, ...rest } = v;
      const p = await api("POST", "projects", { ...rest, status: "planning" });
      if (interests.length) await api("PUT", `projects/${p.id}/links/interests`, { ids: interests });
      await refresh();
      location.hash = "#project/" + p.id;
    },
  });
}

export function newSkill(prefill = {}, then) {
  formDialog({
    title: "New skill",
    fields: [
      { name: "name", label: "Skill", required: true, placeholder: "e.g. Saddle stitching" },
      { name: "description", label: "Description", type: "textarea", rows: 2 },
      { name: "level", label: "Where you are now", type: "select", options: opts(LABEL.level) },
      { name: "interests", label: "Interests", type: "checks", options: list(liveInterests()), hint: "A skill can belong to several interests." },
    ],
    values: { level: "not_started", ...prefill },
    save: "Add",
    onSave: async (v) => {
      const { interests, ...rest } = v;
      const s = await api("POST", "skills", rest);
      if (interests.length) await api("PUT", `skills/${s.id}/links/interests`, { ids: interests });
      await refresh();
      then && then(s);
    },
  });
}

export function newResource(prefill = {}) {
  formDialog({
    title: "Add to the library",
    fields: [
      { name: "title", label: "Title", required: true },
      { name: "kind", label: "Type", type: "select", options: opts(LABEL.resource) },
      { name: "author", label: "Author / maker" },
      { name: "url", label: "Link or file reference", placeholder: "https://…" },
      { name: "subject", label: "Genre or subject" },
      { name: "description", label: "Description", type: "textarea", rows: 2 },
      { name: "status", label: "Status", type: "select", options: opts(LABEL.rstatus).filter((o) => o.value !== "archived") },
      { name: "reading_status", label: "Reading status (books)", type: "select", blank: "—", options: opts(LABEL.reading) },
      { name: "interests", label: "Interests", type: "checks", options: list(liveInterests()) },
    ],
    values: { kind: "website", status: "saved", ...prefill },
    save: "Add",
    onSave: async (v) => {
      const { interests, ...rest } = v;
      rest.reading_status = rest.reading_status || null;
      const r = await api("POST", "resources", rest);
      if (interests.length) await api("PUT", `resources/${r.id}/links/interests`, { ids: interests });
      await refresh();
      location.hash = "#resource/" + r.id;
    },
  });
}

export function newPathway(prefill = {}) {
  formDialog({
    title: "New learning pathway",
    fields: [
      { name: "title", label: "What do you want to learn?", required: true, placeholder: "e.g. Electronics fundamentals" },
      { name: "objective", label: "Objective", type: "textarea", rows: 2, placeholder: "What you'd like to be able to do" },
      { name: "interest_id", label: "Interest", type: "select", blank: "—", options: list(liveInterests()) },
      { name: "default", label: "Start with the four stages: foundations, first attempt, application, refinement", type: "check" },
    ],
    values: { default: true, ...prefill },
    save: "Create",
    onSave: async (v) => {
      const pw = await api("POST", "pathways", { title: v.title, objective: v.objective, interest_id: v.interest_id || null });
      if (v.default) {
        const stages = [["foundations", "Foundations", "Essential knowledge and terms. Keep it small."],
          ["first_attempt", "First attempt", "A small exercise to try it. Familiarity, not perfection."],
          ["application", "Application", "Use it in a real project."],
          ["refinement", "Refinement", "What's weak? Decide whether more practice is worth it."]];
        for (const [kind, title, description] of stages) await api("POST", "stages", { pathway_id: pw.id, kind, title, description });
      }
      await refresh();
      location.hash = "#pathway/" + pw.id;
    },
  });
}

/** Text that links to a record. */
export function link(type, x, label) {
  if (!x) return null;
  return h("a.ref", { href: `#${type}/${x.id}` }, label || x.title || x.name || x.text?.slice(0, 60));
}
