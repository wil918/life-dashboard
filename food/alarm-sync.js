// Loaded by the homepage: if "Every evening at 9" is on in the food planner, sets
// tomorrow's alarm (sleep mode, /api/sleep/alarm) from the planner once each evening, even
// when the planner page isn't open. The same plan the page shows: timetable, term time,
// busy week, nights out and busy time, morning gym.
import { planWeek, weekStartOf, isoDate, addDays, hm, DEFAULT_SETTINGS } from "./planner.js";

const KEY = "dash.food";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

async function tick() {
  const db = read();
  const settings = { ...DEFAULT_SETTINGS, ...(db.settings || {}) };
  if (!settings.autoAlarm || !db.library) return;
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < settings.autoAlarmAt) return;
  const tom = addDays(now, 1), date = isoDate(tom);
  if (db.alarmSet && db.alarmSet.date === date) return; // once a night; a manual change wins
  let commitments = [];
  try {
    const r = await fetch("/api/fashion/commitments");
    if (r.ok) commitments = (await r.json()).filter((c) => c.source !== "dashboard-food");
  } catch { /* plan without the timetable */ }
  const start = weekStartOf(tom);
  const week = (db.weeks || {})[isoDate(start)] || { busy: false, meals: {}, have: {} };
  const plan = planWeek({ start, week, library: db.library, commitments, settings });
  const sl = plan.sleep.find((x) => x.day === tom.getDay());
  if (!sl) return;
  const time = hm(sl.alarm);
  const r = await fetch("/api/sleep/alarm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ alarms: [{ time }] }) }).catch(() => null);
  if (!r || !r.ok) return;
  const fresh = read();
  fresh.alarmSet = { date, time, auto: true };
  localStorage.setItem(KEY, JSON.stringify(fresh));
}

tick();
setInterval(tick, 5 * 60 * 1000);
