// Ideas noted on the phone: links, names, what's shown and what's still to send. No DOM.
// Explore uses the link helpers too. Tests: node food/test_ideas.mjs

/** "Look at this https://youtu.be/x, wow" -> {url, rest}. Shared text often has words around the link. */
export function splitLink(s) {
  s = String(s || "").trim();
  const m = s.match(/https?:\/\/[^\s<>"]+/i) || s.match(/^(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"]*)?$/i);
  if (!m) return { url: "", rest: s };
  const raw = m[0].replace(/[.,;:!?'’”]+$/, "").replace(/\)+$/, (x) => (m[0].includes("(") ? x : ""));
  const url = /^https?:/i.test(raw) ? raw : "https://" + raw;
  try { new URL(url); } catch { return { url: "", rest: s }; }
  return { url, rest: (s.slice(0, m.index) + s.slice(m.index + raw.length)).replace(/\s+/g, " ").trim() };
}

const SITES = { "youtube.com": "YouTube", "youtu.be": "YouTube", "tiktok.com": "TikTok", "instagram.com": "Instagram", "pinterest.com": "Pinterest", "pin.it": "Pinterest", "vimeo.com": "Vimeo", "reddit.com": "Reddit" };
export function siteOf(url) {
  let host;
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
  const k = Object.keys(SITES).find((x) => host === x || host.endsWith("." + x));
  return k ? SITES[k] : host;
}
/** YouTube is the only one whose picture can be worked out from the link. */
export function thumbOf(url) {
  if (siteOf(url) !== "YouTube") return "";
  const u = new URL(url), first = u.pathname.split("/").filter(Boolean);
  const id = u.hostname.endsWith("youtu.be") ? first[0] : u.searchParams.get("v") || (["shorts", "embed", "live"].includes(first[0]) ? first[1] : "");
  return /^[\w-]{11}$/.test(id || "") ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : "";
}

/** The link, opened at a moment in the video, on the sites that can. */
export function atTime(url, seconds) {
  const site = siteOf(url), u = new URL(url), t = Math.floor(seconds);
  if (site === "YouTube" && !u.pathname.startsWith("/shorts/")) u.searchParams.set("t", t + "s");
  else if (site === "Vimeo") u.hash = "t=" + t + "s";
  else return "";
  return u.href;
}
export const clockOf = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}` : Math.floor(s / 60)) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
/** One line on where the Mac is with an idea's video, or what its write-up was made from. */
export function videoLine(v) {
  if (v.status === "failed") return v.problem;
  if (v.status === "offer") return "";
  if (v.status === "waiting") {
    if (v.stuck) return v.stuck;
    const seen = v.looked && v.looked[1] ? ` ${v.looked[0]} of ${v.looked[1]} stills looked at so far.` : "";
    if (v.busy) return "The Mac is working on it." + seen;
    return (v.asked ? "Next in line." : v.problem ? v.problem + " It will try again later." : "Waiting for a quiet moment on the Mac, with the dashboard open.") + seen;
  }
  const n = v.stills || 0, pics = n ? `${n} still${n === 1 ? "" : "s"}` : "", heard = { captions: "its captions", listened: "what's said in it" }[v.spoken];
  const from = [heard, pics].filter(Boolean).join(" and ");
  return `Written by the local model from ${from}${v.spoken === "none" ? " (nothing is said in it)" : v.spoken === "unheard" ? " (it couldn't listen to it)" : ""}. It can miss quick steps or get things wrong.`;
}

/** What to press to have the video looked at now, or "" when that's under way or done. */
export const videoAsk = (v) => (v.status === "failed" ? "Try again" : v.status === "offer" || (v.status === "waiting" && !v.busy && (!v.asked || v.stuck)) ? "Analyse the video now" : "");

/** What to call an idea: its name, or the start of the note, or where the link goes. */
export function nameOf(i) {
  const t = i.title || (i.text === i.url ? "" : i.text.split("\n")[0]);
  return t ? (t.length > 90 ? t.slice(0, 88).trimEnd() + "…" : t) : i.url ? "From " + siteOf(i.url) : "Idea";
}
/** The note, when it says more than the name does. */
export const noteOf = (i) => (i.text === i.url || i.text === nameOf(i) ? "" : i.text);

const EMPTY = { ideas: [], interests: [], projects: [], tags: [] };
/** The same change the Mac will make, made to the copy here. */
export function applyOp(base, op) {
  let ideas = base.ideas;
  const old = ideas.find((i) => i.id === op.id);
  if (!old && !op.new) return base;
  const next = { text: "", title: "", body: "", url: "", status: "captured", project_id: null, created_at: op.at, interests: [], projects: [], tags: [], ...old, ...op.set, id: op.id };
  if (old && next.url !== old.url) next.video = null; // the write-up was of the old link
  if (op.analyse && next.url) next.video = { status: "waiting", asked: true };
  if (op.convert) next.status = "converted";
  ideas = op.archive ? ideas.filter((i) => i !== old) : old ? ideas.map((i) => (i === old ? next : i)) : [next, ...ideas];
  const tags = [...base.tags];
  for (const t of next.tags) if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  return { ...base, ideas, tags };
}

/** The groups that have ideas in them, for the filter row: [{key, label, n}]. */
export function groupsOf(s) {
  const out = [];
  for (const [kind, list] of [["projects", s.projects], ["interests", s.interests], ["tags", s.tags.map((t) => ({ id: t, name: t }))]]) {
    for (const x of list) {
      const n = s.ideas.filter((i) => i[kind].includes(x.id)).length;
      if (n) out.push({ key: kind + ":" + x.id, label: x.name, n });
    }
  }
  return out;
}
const videoText = (v) => (v?.summary ? [v.title, v.summary.technique, v.summary.about, ...v.summary.steps.map((x) => x.text), ...v.summary.needs] : []);
const plain = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Ideas in a group, with every typed word somewhere in them or in what they're for. */
export function filterIdeas(s, group = "", find = "") {
  const at = group.indexOf(":"), kind = group.slice(0, at), id = group.slice(at + 1), words = plain(find).split(/\s+/).filter(Boolean);
  const name = (list, ids) => ids.map((x) => list.find((y) => y.id === x)?.name);
  return s.ideas.filter((i) => (!group || i[kind].includes(id)) && (!words.length || ((t) => words.every((w) => t.includes(w)))(
    plain([i.title, i.text, i.body, i.url, siteOf(i.url), ...videoText(i.video), ...i.tags, ...name(s.interests, i.interests), ...name(s.projects, i.projects)].join(" ")))));
}

export const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The ideas on this phone: the Mac's copy, with the changes it hasn't had yet on top. */
export function createIdeas(key, storage, onChange, send = fetch) {
  const read = (k, d) => { try { return JSON.parse(storage.getItem(k)) || d; } catch { return d; } };
  let base = { ...EMPTY, ...read(key, {}) }, pend = read(key + ".pending", {}), busy = false, again = false, trouble = "";
  const keep = () => { storage.setItem(key + ".pending", JSON.stringify(pend)); storage.setItem(key, JSON.stringify(base)); };
  const get = () => Object.values(pend).reduce(applyOp, base);
  const answer = async (opts) => {
    const r = await send("/api/phone/ideas", { cache: "no-store", signal: AbortSignal.timeout(10000), ...opts });
    return { ok: r.ok, status: r.status, data: await r.json() }; // not JSON: a proxy's page, not the Mac
  };
  async function sync() {
    if (busy) { again = true; return; }
    busy = true;
    const was = JSON.stringify([get(), Object.keys(pend).length, trouble]);
    try {
      do {
        again = false; let refused = "";
        for (const op of Object.values(pend)) {
          const r = await answer({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op }) });
          if (r.ok && r.data.ok) {
            base = applyOp(base, op); // until the next full copy arrives
            if (pend[op.id] === op) delete pend[op.id]; // else changed meanwhile: goes again
            keep();
          } else if (r.status === 400 || r.status === 413) refused = r.data.error || "refused"; // kept here, so nothing written is lost
          else throw new Error("no answer");
        }
        trouble = refused;
        const r = await answer({});
        if (!r.ok || !Array.isArray(r.data.ideas)) throw new Error("no answer");
        base = { ...EMPTY, ...r.data }; keep();
      } while (again);
    } catch { /* not connected: the copy here is used */ } finally { busy = false; }
    if (JSON.stringify([get(), Object.keys(pend).length, trouble]) !== was) onChange();
  }
  return {
    get, sync,
    get waiting() { return Object.keys(pend).length; },
    get trouble() { return trouble; },
    /** Change an idea ({set, archive, convert}), or note a new one (id null). Returns its id. */
    put(id, change) {
      const old = id && pend[id], op = id ? { ...old, id } : { id: newId(), new: true, at: new Date().toISOString().slice(0, 19) + "Z" };
      pend = { ...pend, [op.id]: { ...op, ...change, set: { ...op.set, ...change.set } } };
      keep(); onChange(); sync();
      return op.id;
    },
  };
}
