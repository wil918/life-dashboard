// Reads the shared timetable (fashion tool commitments, via the dashboard's proxy) for free time.
// Read-only: Explore never writes to the timetable, so university, gym and meal entries are untouched.
import { store } from "./ui.js";
import { freeWindows, freeNow, termToday } from "./suggest.js";

let cache = { at: 0, list: null, error: null, pending: null };

export function timetable() {
  if (Date.now() - cache.at > 5 * 60 * 1000 && !cache.pending) {
    cache.pending = fetch("/api/fashion/commitments")
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "timetable unavailable");
        const list = await r.json();
        cache.list = Array.isArray(list) ? list : list.commitments || list.items || [];
        cache.error = null;
      })
      .catch((e) => { cache.error = e.message; })
      .finally(() => { cache.at = Date.now(); cache.pending = null; document.dispatchEvent(new Event("explore:timetable")); });
  }
  return cache;
}

/** Today's free time and term status, or null while loading. */
export function today() {
  const t = timetable();
  if (!t.list && !t.error) return null;
  const now = new Date();
  const avail = store.s.prefs.availability;
  const windows = freeWindows(t.list || [], now, avail);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return { windows, free: freeNow(windows, nowMin), term: t.list ? termToday(t.list, now) : { inTerm: false }, error: t.error, count: (t.list || []).length };
}

export const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
