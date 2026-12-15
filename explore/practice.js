// Practice: log sessions, reserve time, see what you've put in. No streaks, nothing overdue.
import { h, store, by, act, api, refresh, toast, LABEL, opts, fmtDate, fmtMin, localIso, section, empty, formDialog, confirmDialog } from "./ui.js";
import { practiceStats } from "./suggest.js";
import { logSession } from "./actions.js";
import { today, hm } from "./timetable.js";
import { commitmentsToBlocks, weekStartOf } from "../food/planner.js";
import { timetable } from "./timetable.js";

const rerender = () => { for (const f of store.listeners) f(); };

export function practicePage(sub) {
  const s = store.s;
  const since = localIso(new Date(Date.now() - 30 * 86400000));
  const month = practiceStats(s, since), all = practiceStats(s, null);
  const done = s.sessions.filter((x) => x.status === "done");
  const planned = s.sessions.filter((x) => x.status === "planned").sort((a, b) => (a.scheduled_for || "").localeCompare(b.scheduled_for || ""));
  const byMonth = {};
  for (const x of done) (byMonth[(x.date || x.created_at).slice(0, 7)] ||= []).push(x);
  const page = [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, "Explore"), h("h1", {}, "Practice")),
      h("div.actions", {},
        h("button.key", { type: "button", onclick: reserve }, "Reserve time"),
        h("button.key.dark", { type: "button", onclick: () => logSession({ kind: "micro" }) }, "Log a session"))),
    h("p.sub", {}, "Micro sessions (about 5–20 min), development sessions (30–90 min) and project sessions (longer). Rough guides, not rules. A quiet week is just a quiet week."),
    h("div.stats", {},
      stat("Last 30 days", [[month.sessions, "sessions"], [fmtMin(month.minutes) || "0 min", "invested"], [month.skills, "skills practised"], [month.techniques, "techniques learned"], [month.projects, "projects moved on"]]),
      stat("Since you started", [[all.sessions, "sessions"], [fmtMin(all.minutes) || "0 min", "invested"], [all.skills, "skills"], [all.interests, "interests"]])),
    timeByInterest(s, since),
    planned.length ? section(h("h2", {}, "Reserved time"), h("ul.sessions", {}, planned.map((x) => sessionRow(x, true)))) : null,
    section(h("h2", {}, "Sessions"),
      done.length ? Object.entries(byMonth).sort((a, b) => b[0].localeCompare(a[0])).map(([m, list]) =>
        h("div.month", {}, h("h3", {}, fmtDate(m + "-15", { month: "long", year: "numeric" }), h("span.muted", {}, ` · ${list.length} · ${fmtMin(list.reduce((a, x) => a + (x.duration_min || 0), 0))}`)),
          h("ul.sessions", {}, list.map((x) => sessionRow(x)))))
        : empty("No sessions yet. Start one from the overview, a task or an exercise, or log one you've already done.")),
    settings(s, sub === "settings"),
  ];
  if (sub === "settings") requestAnimationFrame(() => document.getElementById("settings")?.scrollIntoView({ behavior: "smooth" }));
  return page;
}

function stat(title, items) {
  return h("div.stat", {}, h("p.lbl", {}, title), h("div.stat-items", {}, items.map(([v, l]) => h("div.si", {}, h("b", {}, String(v)), h("span", {}, l)))));
}

function timeByInterest(s, since) {
  const mins = {};
  for (const x of s.sessions) if (x.status === "done" && (x.date || "") >= since && x.interest_id) mins[x.interest_id] = (mins[x.interest_id] || 0) + (x.duration_min || 0);
  const rows = Object.entries(mins).filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  const max = rows[0][1];
  return section(h("h2", {}, "Where the time went (30 days)"), h("ul.bars", {}, rows.map(([id, m]) => h("li", {},
    h("span.bar-name", {}, by.interests[id]?.name || "—"), h("span.bar", {}, h("i", { style: { width: Math.max(2, (m / max) * 100) + "%" } })), h("span.bar-val", {}, fmtMin(m))))));
}

function sessionRow(x, planned = false) {
  const ref = [x.project_id && by.projects[x.project_id]?.title, x.skill_id && by.skills[x.skill_id]?.name, x.interest_id && by.interests[x.interest_id]?.name].filter(Boolean);
  return h("li.session", {},
    h("span.when", {}, planned ? fmtDate(x.scheduled_for, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : fmtDate(x.date)),
    h("div", {},
      h("p", {}, h("b", {}, x.activity || "Session"), h("span.muted", {}, " · " + LABEL.session[x.kind] + (x.duration_min ? " · " + fmtMin(x.duration_min) : ""))),
      ref.length ? h("p.small.muted", {}, ref.join(" · ")) : null,
      x.outcome ? h("p.small", {}, x.outcome) : null,
      x.reflection ? h("p.small.reflect", {}, x.reflection) : null,
      x.next_step ? h("p.small", {}, "Next: " + x.next_step) : null),
    h("span.item-tools", {},
      planned ? h("button.link", { type: "button", onclick: async () => { await api("POST", "sessions/start", { activity: x.activity, kind: x.kind, interest_id: x.interest_id, project_id: x.project_id, task_id: x.task_id, skill_id: x.skill_id, exercise_id: x.exercise_id }); await act("DELETE", "sessions/" + x.id); } }, "Start now") : null,
      !planned ? h("button.link", { type: "button", onclick: () => edit(x) }, "Edit") : null,
      h("button.link", { type: "button", onclick: async () => { if (await confirmDialog(planned ? "Cancel this reserved time?" : "Delete this session?", "Yes")) act("DELETE", "sessions/" + x.id); } }, planned ? "Cancel" : "Delete")));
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
function reserve() {
  const s = store.s;
  const list = (arr, l = (x) => x.name || x.title) => arr.map((x) => ({ value: x.id, label: l(x) }));
  formDialog({
    title: "Reserve time",
    fields: [
      { name: "activity", label: "What for?", required: true },
      { name: "scheduled_for", label: "When", type: "datetime", required: true },
      { name: "duration_min", label: "Minutes", type: "number", min: 5, max: 1440 },
      { name: "kind", label: "Type", type: "select", options: opts(LABEL.session) },
      { name: "interest_id", label: "Interest", type: "select", blank: "—", options: list(s.interests.filter((i) => i.status !== "archived")) },
      { name: "project_id", label: "Project", type: "select", blank: "—", options: list(s.projects.filter((p) => !["completed", "abandoned"].includes(p.status))) },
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

function settings(s, focus) {
  const p = s.prefs;
  const c = p.custom, av = p.availability;
  const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || lo));
  const t = today();
  return h("section.block.settings" + (focus ? ".focus" : ""), { id: "settings" },
    h("div.block-head", {}, h("h2", {}, "Modes and availability")),
    h("div.mode-cards", {},
      modeCard("break", "Break", "Development: longer sessions, learning pathways, ambitious projects, new interests.", p.mode),
      modeCard("term", "Term", "Maintenance: one or two light practices, optional project sessions up to an hour; ambitious projects rest with their place kept.", p.mode),
      modeCard("custom", "Custom", "You set how much Explore suggests.", p.mode)),
    p.mode === "custom" ? h("div.row.settings-row", {},
      h("label.field", {}, h("span.lbl", {}, "Longest suggestion (min)"), h("input", { type: "number", min: 5, max: 480, value: c.max_minutes, onchange: (e) => act("PUT", "prefs", { custom: { ...c, max_minutes: num(e.target.value, 5, 480) } }) })),
      h("label.field", {}, h("span.lbl", {}, "Suggestions shown"), h("input", { type: "number", min: 1, max: 20, value: c.suggestions, onchange: (e) => act("PUT", "prefs", { custom: { ...c, suggestions: num(e.target.value, 1, 20) } }) })),
      h("label.field.inline", {}, h("input", { type: "checkbox", checked: c.ambitious, onchange: (e) => act("PUT", "prefs", { custom: { ...c, ambitious: e.target.checked } }) }), h("span", {}, "Include ambitious projects"))) : null,
    h("div.row.settings-row", {},
      h("label.field", {}, h("span.lbl", {}, "Suggest from"), h("input", { type: "time", value: av.day_start, onchange: (e) => act("PUT", "prefs", { availability: { ...av, day_start: e.target.value } }) })),
      h("label.field", {}, h("span.lbl", {}, "until"), h("input", { type: "time", value: av.day_end, onchange: (e) => act("PUT", "prefs", { availability: { ...av, day_end: e.target.value } }) })),
      h("label.field", {}, h("span.lbl", {}, "Shortest free gap (min)"), h("input", { type: "number", min: 5, max: 120, value: av.min_gap, onchange: (e) => act("PUT", "prefs", { availability: { ...av, min_gap: num(e.target.value, 5, 120) } }) })),
      h("label.field.inline", {}, h("input", { type: "checkbox", checked: av.weekend, onchange: (e) => act("PUT", "prefs", { availability: { ...av, weekend: e.target.checked } }) }), h("span", {}, "Weekends too")),
      h("label.field", {}, h("span.lbl", {}, "Offer a gentle recap after (days quiet)"), h("input", { type: "number", min: 3, max: 365, value: p.reactivate_days, onchange: (e) => act("PUT", "prefs", { reactivate_days: num(e.target.value, 3, 365) }) }))),
    h("p.sub", {}, t ? (t.error && !t.count ? "The timetable isn't reachable right now (it comes from the fashion tool). " :
      `Free time today comes from your timetable (${t.count} entries read, never changed): ${t.windows.map((w) => hm(w.start) + "–" + hm(w.end)).join(", ") || "none"}.`) : "Reading the timetable…"));
}
function modeCard(k, title, text, cur) {
  return h("button.mode-card" + (k === cur ? ".on" : ""), { type: "button", onclick: () => act("PUT", "prefs", { mode: k }, title + " mode") }, h("b", {}, title), h("span", {}, text));
}
