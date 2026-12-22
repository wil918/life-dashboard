// Sessions (shown in History), reserving time, and the settings for modes and free time. No streaks, nothing overdue.
import { h, store, by, act, api, LABEL, opts, fmtDate, fmtMin, bar, section, formDialog, confirmDialog } from "./ui.js";
import { today, hm, timetable } from "./timetable.js";
import { commitmentsToBlocks, weekStartOf } from "../food/planner.js";

/** One session as a row: a done one can be changed, a reserved one started or cancelled. */
export function sessionRow(x) {
  const planned = x.status === "planned";
  const about = [x.project_id && by.projects[x.project_id]?.title, x.skill_id && by.skills[x.skill_id]?.name, x.interest_id && by.interests[x.interest_id]?.name].filter(Boolean);
  return h("div.r4", {},
    h("span.num.soft", {}, planned ? fmtDate(x.scheduled_for, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : fmtDate(x.date, { day: "numeric", month: "short" })),
    h("span.soft", {}, planned ? "Reserved" : "Session", x.duration_min ? ", " + fmtMin(x.duration_min) : ""),
    h("div", {}, h("p", {}, x.activity || "Session"), about.length ? h("p.soft", {}, about.join(", ")) : null, x.outcome ? h("p", {}, x.outcome) : null, x.reflection ? h("p", {}, x.reflection) : null, x.next_step ? h("p", {}, "Next: " + x.next_step) : null),
    h("div.row-tools", {},
      planned ? h("button.act", { type: "button", onclick: async () => { await api("POST", "sessions/start", { activity: x.activity, kind: x.kind, interest_id: x.interest_id, project_id: x.project_id, task_id: x.task_id, skill_id: x.skill_id, exercise_id: x.exercise_id }); await act("DELETE", "sessions/" + x.id); } }, "Start now")
        : h("button.tool", { type: "button", onclick: () => edit(x) }, "Edit"),
      h("button.tool", { type: "button", onclick: async () => { if (await confirmDialog(planned ? "Cancel this reserved time?" : "Delete this session?", "Yes")) act("DELETE", "sessions/" + x.id); } }, planned ? "Cancel" : "Delete")));
}

function edit(x) {
  formDialog({
    title: "Edit session",
    fields: [
      { name: "activity", label: "Activity", required: true },
      { name: "kind", label: "Type", type: "select", options: opts(LABEL.session) },
      { name: "duration_min", label: "Minutes", type: "number", min: 0, max: 1440 },
      { name: "date", label: "Date", type: "date" },
      { name: "outcome", label: "Outcome", type: "textarea", rows: 2 },
      { name: "reflection", label: "Reflection", type: "textarea", rows: 2 },
      { name: "next_step", label: "Next step" },
    ],
    values: x,
    onSave: (v) => act("PUT", "sessions/" + x.id, v, "Saved"),
  });
}

/** Reserve time: a deliberate session at a set time. Explore keeps it; the shared timetable is not changed. */
export function reserve() {
  const s = store.s;
  const list = (arr, l = (x) => x.name || x.title) => arr.map((x) => ({ value: x.id, label: l(x) }));
  formDialog({
    title: "Reserve time",
    fields: [
      { name: "activity", label: "What for?", required: true },
      { name: "scheduled_for", label: "When", type: "datetime", required: true },
      { name: "duration_min", label: "Minutes", type: "number", min: 5, max: 1440 },
      { name: "kind", label: "Type", type: "select", options: opts(LABEL.session) },
      { name: "interest_id", label: "Interest", type: "select", blank: "None", options: list(s.interests.filter((i) => i.status !== "archived")) },
      { name: "project_id", label: "Project", type: "select", blank: "None", options: list(s.projects.filter((p) => !["completed", "abandoned"].includes(p.status))) },
    ],
    values: { kind: "development", duration_min: 60 },
    save: "Reserve",
    onSave: async (v) => {
      const clash = clashes(v.scheduled_for, v.duration_min || 60);
      if (clash && !v._ok) {
        if (!(await confirmDialog(`That overlaps “${clash}” in your timetable. Reserve it anyway?`, "Reserve anyway"))) throw new Error("Pick another time.");
      }
      await act("POST", "sessions", { ...v, status: "planned", interest_id: v.interest_id || null, project_id: v.project_id || null }, "Reserved");
    },
  });
}

function clashes(when, mins) {
  const t = timetable();
  if (!t.list) return null;
  const d = new Date(when);
  const blocks = commitmentsToBlocks(t.list, weekStartOf(d)).filter((b) => b.day === d.getDay());
  const a = d.getHours() * 60 + d.getMinutes(), b = a + mins;
  return blocks.find((x) => x.start < b && x.end > a)?.title || null;
}

export function settingsPage() {
  const s = store.s, p = s.prefs, c = p.custom, av = p.availability, t = today();
  const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || lo));
  const time = (k, label) => h("label.field", {}, h("span.lbl", {}, label), h("input", { type: "time", value: av[k], onchange: (e) => act("PUT", "prefs", { availability: { ...av, [k]: e.target.value } }) }));
  const MODES = { break: "Break: everything is open.", term: "Term: ambitious projects rest and keep their place.", custom: "Custom: you choose." };
  return [
    bar("#projects", "Back to projects", "Mode and free time"),
    h("div.narrow", {},
      section(h("h2", {}, "Mode"), Object.entries(MODES).map(([k, text]) => h("label.check", {}, h("input", { type: "radio", name: "mode", checked: p.mode === k, onchange: () => act("PUT", "prefs", { mode: k }) }), text)),
        p.mode === "custom" ? h("label.check.inset", {}, h("input", { type: "checkbox", checked: c.ambitious, onchange: (e) => act("PUT", "prefs", { custom: { ...c, ambitious: e.target.checked } }) }), "Keep ambitious projects going") : null),
      section(h("h2", {}, "Hours you're free to use"), h("div.row-line", {}, time("day_start", "From"), time("day_end", "Until"),
        h("label.field", {}, h("span.lbl", {}, "Shortest gap (min)"), h("input", { type: "number", min: 5, max: 120, value: av.min_gap, onchange: (e) => act("PUT", "prefs", { availability: { ...av, min_gap: num(e.target.value, 5, 120) } }) }))),
        h("label.check", {}, h("input", { type: "checkbox", checked: av.weekend, onchange: (e) => act("PUT", "prefs", { availability: { ...av, weekend: e.target.checked } }) }), "Weekends too")),
      section(h("h2", {}, "Free today"), h("p", {}, !t ? "Reading the timetable…" : t.error && !t.count ? "The timetable isn't reachable right now. It comes from the fashion tool."
        : t.windows.map((w) => hm(w.start) + " to " + hm(w.end)).join(", ") || "Nothing inside those hours."),
      h("p.soft", {}, "Read from your timetable, which Explore never changes."))),
  ];
}
