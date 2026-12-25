// Sleep mode for the homepage.
// On: the room lamps go down to a glow and the picture dims (scene/main.js listens for
// "dash:sleep"), everything work related leaves the glass, and the central hologram keeps
// only the clock. It then asks about music (Spotify sleep playlist + sleep timer, with
// caffeinate keeping the Mac awake until the timer ends) and about an alarm.
// The Mac side is sleep/sleepsvc.py (/api/sleep/*).
(function () {
  const KEY = "dash.sleep";
  const API = "/api/sleep/";
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
  const fmt = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const MINUTES = [15, 30, 45, 60, 90];

  let box, btn, status = { settings: {}, alarms: [] }, step = null, note = "", pollTimer = null, busy = false;
  // the vision reel (vision/reel.js) listens for these: it plays when sleep settles and while an alarm rings
  let settled = false, wasRinging = false;

  async function api(path, body) {
    const opts = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    let res;
    try { res = await fetch(API + path, opts); } catch { throw new Error("Start server.py to use music and alarms"); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.error) throw new Error(data.error);
      // a plain 404/501 page means the running server.py predates sleep mode
      if (res.status === 404 || res.status === 501) throw new Error("The dashboard server needs a restart to pick up sleep mode: close its window and open start.command again.");
      throw new Error(`The server hit an error (${res.status}). Check the server window for details.`);
    }
    return data;
  }
  async function refresh() {
    try { const s = await api("status"); status = s; } catch { status = { settings: status.settings || {}, alarms: [], offline: true }; }
    if (status.ringing && isOn()) setOn(false, { quiet: true });
    if (!!status.ringing !== wasRinging) {
      wasRinging = !!status.ringing;
      document.dispatchEvent(new CustomEvent("dash:alarm", { detail: { ringing: wasRinging } }));
    }
    render();
    schedulePoll();
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (isOn() || status.timer || status.alarms?.length) pollTimer = setTimeout(refresh, status.ringing ? 5000 : 20000);
  }

  const isOn = () => document.body.classList.contains("sleep-mode");
  function setOn(on, { quiet = false } = {}) {
    document.body.classList.toggle("sleep-mode", on);
    btn?.setAttribute("aria-pressed", String(on));
    try { on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY); } catch {}
    document.dispatchEvent(new CustomEvent("dash:sleep", { detail: { on } }));
    if (on) {
      // close an open email or the assistant, so only the clock is left
      for (const id of ["#holoEmail", "#holoAsk"]) { const p = $(id); if (p && !p.hidden) p.querySelector(".holo-close")?.click(); }
      if ($("#viewer") && !$("#viewer").hidden) $("#homeBtn")?.click();
      step = quiet ? null : "music";
      settled = quiet;   // a reload in sleep mode doesn't replay the reel
      draftAlarms = null;
      note = "";
    } else step = null;
    render();
    if (!quiet) refresh();
  }

  async function act(fn) {
    if (busy) return;
    busy = true; note = ""; render();
    try { await fn(); } catch (err) { note = err.message; }
    busy = false;
    await refresh();
  }

  // ---------- views ----------
  function choiceButtons(...btns) { return h("div", { className: "sl-actions" }, ...btns); }
  function button(label, onClick, primary) { const b = h("button", { type: "button", className: "sl-btn" + (primary ? " primary" : ""), textContent: label, disabled: busy }); b.addEventListener("click", onClick); return b; }

  function playlistField(key, placeholder, after) {
    const form = h("form", { className: "sl-field" });
    const input = h("input", { type: "url", placeholder, value: "", spellcheck: false, autocomplete: "off" });
    input.setAttribute("aria-label", placeholder);
    form.append(input, button("Save", () => form.requestSubmit(), true));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      act(async () => { status.settings = (await api("settings", { [key]: input.value })).settings; after?.(); });
    });
    setTimeout(() => input.focus(), 30);
    return form;
  }

  function presetChips() {
    const s = status.settings, list = s.presets || [];
    if (!list.length) return null;
    const row = h("div", { className: "sl-chips sl-presets", role: "radiogroup", ariaLabel: "Preset" });
    for (const p of list) {
      const c = h("button", { type: "button", textContent: p.name });
      c.setAttribute("role", "radio");
      c.setAttribute("aria-checked", String(p.id === s.preset));
      c.addEventListener("click", () => act(async () => { status.settings = (await api("presets/apply", { id: p.id })).settings; draftAlarms = null; }));
      row.append(c);
    }
    return row;
  }

  function musicStep() {
    const s = status.settings;
    const wrap = h("div", { className: "sl-step" }, presetChips(), h("p", { className: "sl-q", textContent: "Music to fall asleep to?" }));
    if (!s.playlist || step === "music-edit") {
      wrap.append(h("p", { className: "sl-sub", textContent: "Paste the link to your sleep playlist (Spotify: Share › Copy link to playlist)." }),
        playlistField("playlist", "open.spotify.com/playlist/…", () => { step = "music"; }));
      wrap.append(choiceButtons(button(s.playlist ? "Back" : "No music", () => { step = s.playlist ? "music" : "alarm"; render(); })));
      return wrap;
    }
    const name = h("button", { type: "button", className: "sl-playlist", title: "Change playlist", textContent: s.playlist_name || "Your sleep playlist" });
    name.addEventListener("click", () => { step = "music-edit"; render(); });
    const chips = h("div", { className: "sl-chips", role: "radiogroup", ariaLabel: "Sleep timer" });
    for (const m of MINUTES) {
      const c = h("button", { type: "button", textContent: m + " min" });
      c.setAttribute("role", "radio");
      c.setAttribute("aria-checked", String(m === s.minutes));
      c.addEventListener("click", () => { s.minutes = m; render(); });
      chips.append(c);
    }
    wrap.append(name, chips, choiceButtons(
      button(busy ? "Starting Spotify…" : "Play", () => act(async () => { await api("music", { minutes: s.minutes }); step = "alarm"; }), true),
      button("No music", () => { step = "alarm"; note = ""; render(); }),
    ));
    return wrap;
  }

  // ---------- alarms ----------
  const HOURS = [6, 7, 7.5, 8, 8.5, 9, 10, 11, 12];
  const addHours = (hrs) => new Date(Date.now() + hrs * 3600e3).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  // An editable list of alarms, each a clock time or "in N hours". Edits the array in place.
  function alarmsEditor(list, onChange) {
    const box = h("div", { className: "sl-alarms" });
    const draw = () => {
      onChange?.();
      box.replaceChildren();
      list.forEach((a, i) => {
        const row = h("div", { className: "sl-alarm" });
        const mode = h("select", { className: "sl-mode" }, h("option", { value: "time", textContent: "At" }), h("option", { value: "in", textContent: "In" }));
        mode.value = "in_hours" in a ? "in" : "time";
        mode.setAttribute("aria-label", "Alarm type");
        mode.addEventListener("change", () => { list[i] = mode.value === "in" ? { in_hours: 8 } : { time: status.settings.alarm_time || "07:30" }; draw(); });
        row.append(mode);
        if ("in_hours" in a) {
          const sel = h("select", { className: "sl-hours" });
          for (const n of new Set([...HOURS, a.in_hours].sort((x, y) => x - y))) sel.append(h("option", { value: n, textContent: n + (n === 1 ? " hour" : " hours"), selected: n === a.in_hours }));
          sel.setAttribute("aria-label", "Hours from now");
          const at = h("span", { className: "sl-at", textContent: "≈ " + addHours(a.in_hours) });
          sel.addEventListener("change", () => { a.in_hours = +sel.value; at.textContent = "≈ " + addHours(a.in_hours); });
          row.append(sel, at);
        } else {
          const t = h("input", { type: "time", value: a.time || "07:30", className: "sl-time" });
          t.setAttribute("aria-label", "Alarm time");
          t.addEventListener("change", () => { a.time = t.value; });
          row.append(t);
        }
        const x = h("button", { type: "button", className: "sl-x", title: "Remove this alarm", textContent: "×" });
        x.addEventListener("click", () => { list.splice(i, 1); draw(); });
        row.append(x);
        box.append(row);
      });
      if (list.length < 8) {
        const add = h("button", { type: "button", className: "sl-add", textContent: "+ Add alarm" });
        add.addEventListener("click", () => {
          const last = list[list.length - 1];
          // a new clock alarm 10 minutes after the last one, as a backup
          let next = { time: "07:30" };
          if (last?.time) { const [hh, mm] = last.time.split(":").map(Number); const m = (hh * 60 + mm + 10) % 1440; next = { time: String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0") }; }
          else if (last?.in_hours) next = { in_hours: last.in_hours + 0.25 };
          list.push(next); draw();
        });
        box.append(add);
      }
    };
    draw();
    return box;
  }

  let draftAlarms = null;
  function alarmStep() {
    const s = status.settings;
    if (!draftAlarms) draftAlarms = JSON.parse(JSON.stringify(s.alarms?.length ? s.alarms : [{ time: s.alarm_time || "07:30" }]));
    const set = (status.alarms || []).filter((a) => !a.ringing);
    const q = set.length ? `${set.length === 1 ? "An alarm is" : set.length + " alarms are"} set. Change ${set.length === 1 ? "it" : "them"}?` : "Set an alarm?";
    const label = () => { const n = draftAlarms.length; return n ? (n === 1 ? "Set alarm" : `Set ${n} alarms`) : "Clear alarms"; };
    const go = button(label(), () => act(async () => {
      if (draftAlarms.length) await api("alarm", { alarms: draftAlarms }); else await api("alarm/stop", {});
      step = null; draftAlarms = null;
    }), true);
    const wrap = h("div", { className: "sl-step" }, h("p", { className: "sl-q", textContent: q }), alarmsEditor(draftAlarms, () => { go.textContent = label(); }));
    wrap.append(choiceButtons(
      go,
      button(set.length ? "Keep as is" : "No alarm", () => { step = null; draftAlarms = null; note = ""; render(); }),
    ));
    wrap.append(h("p", { className: "sl-sub", textContent: "If you don't press Stop, it rings again every 5 minutes for an hour." + (s.wake_playlist ? "" : " Add a wake playlist in Settings to wake to music.") }));
    return wrap;
  }

  // ---------- settings and presets ----------
  function settingsStep() {
    const s = status.settings;
    const wrap = h("div", { className: "sl-step" }, h("p", { className: "sl-q", textContent: "Sleep settings" }));
    const row = (label, ...kids) => h("div", { className: "sl-row" }, h("span", { textContent: label }), ...kids);
    const pl = (key, label) => {
      const b = h("button", { type: "button", className: "sl-playlist", textContent: s[key] ? s[key + "_name"] || "Spotify playlist" : "None" });
      b.addEventListener("click", () => { step = "edit-" + key; render(); });
      return row(label, b);
    };
    const vol = h("input", { type: "range", min: 10, max: 100, step: 5, value: s.alarm_volume ?? 100 });
    vol.addEventListener("change", () => act(async () => { status.settings = (await api("settings", { alarm_volume: +vol.value })).settings; }));
    const fade = h("input", { type: "checkbox", checked: !!s.fade });
    fade.addEventListener("change", () => act(async () => { status.settings = (await api("settings", { fade: fade.checked })).settings; }));
    const shuf = h("input", { type: "checkbox", checked: !!s.shuffle });
    shuf.addEventListener("change", () => act(async () => { status.settings = (await api("settings", { shuffle: shuf.checked })).settings; }));
    const presets = h("div", { className: "sl-preset-list" });
    for (const p of s.presets || []) {
      const b = h("button", { type: "button", className: "sl-playlist", textContent: p.name });
      b.addEventListener("click", () => { editing = JSON.parse(JSON.stringify(p)); step = "preset"; render(); });
      presets.append(b);
    }
    const add = h("button", { type: "button", className: "sl-add", textContent: "+ New preset" });
    add.addEventListener("click", () => {
      editing = { name: "", playlist: s.playlist, playlist_name: s.playlist_name, wake_playlist: s.wake_playlist, wake_playlist_name: s.wake_playlist_name,
        minutes: s.minutes, alarm_volume: s.alarm_volume, alarms: JSON.parse(JSON.stringify(s.alarms || [])) };
      step = "preset"; render();
    });
    presets.append(add);
    // the external monitor's own speakers, set over DDC when the alarm rings (sleep/ddc.py)
    const mon = h("span", { className: "sl-mon", textContent: monitor ? monitorText(monitor) : "Checking…" });
    if (!monitor) api("monitor").then((m) => { monitor = m; mon.textContent = monitorText(m); }).catch(() => { mon.textContent = "Unknown"; });
    wrap.append(row("Presets", presets), pl("playlist", "Sleep playlist"), pl("wake_playlist", "Wake playlist"),
      row("Alarm volume", vol), row("Monitor speakers", mon),
      row("Wake the Mac from sleep", wakeRow()),
      row("Test the alarm", button("Ring in 1 minute", () => act(async () => {
        const r = await api("alarm/test", {});
        const t = r.alarms.filter((a) => a.id).sort((a, b) => b.at - a.at)[0];
        note = `Test alarm at ${t ? fmt(t.at) : "in a minute"}, for 45 seconds. Turn the screen off before then to check you hear it with the monitor asleep.`;
      }))),
      row("What alarms did", logLink()), row("Shuffle", shuf), row("Fade out at the end", fade),
      choiceButtons(button("Done", () => { step = null; render(); })));
    return wrap;
  }

  // Alarms can wake a sleeping Mac only after a one-time Terminal command (sleep/wake.py)
  function wakeRow() {
    const box = h("div", { className: "sl-wake-row", textContent: "Checking…" });
    api("wake").then((w) => {
      if (w.ready) { box.textContent = "Ready: the Mac wakes a minute before each alarm"; return; }
      const copy = h("button", { type: "button", className: "sl-btn", textContent: "Copy setup command" });
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(w.setup); copy.textContent = "Copied"; } catch { copy.textContent = "Select the command and copy it"; }
      });
      box.replaceChildren(
        h("span", { textContent: "Needs a one-time setup. Paste this into Terminal, enter your password, then reopen Settings:" }),
        h("code", { className: "sl-code", textContent: w.setup }), copy);
    }).catch(() => { box.textContent = "Unknown"; });
    return box;
  }

  function logLink() {
    const b = h("button", { type: "button", className: "sl-playlist", textContent: "Show alarm log" });
    b.addEventListener("click", async () => {
      try {
        const r = await api("log");
        const pre = h("pre", { className: "sl-log", textContent: r.lines.length ? r.lines.join("\n") : "Nothing logged yet." });
        b.replaceWith(pre);
        pre.scrollTop = pre.scrollHeight;
      } catch (err) { b.textContent = err.message; }
    });
    return b;
  }

  let monitor = null;
  function monitorText(m) {
    if (!m.installed) return "Install m1ddc to set them: brew install m1ddc";
    if (!m.displays?.length) return "No external monitor found";
    const raw = (m.displays[0] || "").trim();
    const name = !raw || /unknown|null/i.test(raw) ? "Your monitor" : raw;
    if (m.volume != null) return `${name}: set with the alarm (now ${m.volume})`;
    // many monitors take the volume command but can't report it back
    if (m.last_alarm_accepted > 0) return `${name}: set to the alarm volume when it rings (it can't report its volume back)`;
    if (m.last_alarm_accepted === 0) return `${name} didn't take the volume command at the last alarm`;
    return `${name} can't report its volume. The alarm log will show whether the alarm sets it.`;
  }

  const spotifyLink = (uri) => { const m = /^spotify:(\w+):(\w+)$/.exec(uri || ""); return m ? `https://open.spotify.com/${m[1]}/${m[2]}` : ""; };
  let editing = null;
  function presetStep() {
    const p = editing;
    const wrap = h("div", { className: "sl-step sl-preset" }, h("p", { className: "sl-q", textContent: p.id ? "Edit preset" : "New preset" }));
    const row = (label, ...kids) => h("label", { className: "sl-row" }, h("span", { textContent: label }), ...kids);
    const name = h("input", { type: "text", value: p.name || "", placeholder: "Uni days", maxLength: 40, className: "sl-input" });
    name.addEventListener("input", () => { p.name = name.value; });
    const link = (key) => {
      const i = h("input", { type: "url", value: spotifyLink(p[key]), placeholder: "Spotify playlist link (optional)", className: "sl-input", spellcheck: false });
      i.addEventListener("input", () => { p[key] = i.value; });
      return i;
    };
    const chips = h("div", { className: "sl-chips" });
    const drawChips = () => {
      chips.replaceChildren();
      for (const m of MINUTES) {
        const c = h("button", { type: "button", textContent: m + " min" });
        c.setAttribute("aria-checked", String(m === p.minutes));
        c.addEventListener("click", () => { p.minutes = m; drawChips(); });
        chips.append(c);
      }
    };
    drawChips();
    const vol = h("input", { type: "range", min: 10, max: 100, step: 5, value: p.alarm_volume ?? 100 });
    vol.addEventListener("input", () => { p.alarm_volume = +vol.value; });
    p.alarms = p.alarms || [];
    wrap.append(row("Name", name), row("Sleep playlist", link("playlist")), row("Wake playlist", link("wake_playlist")),
      row("Sleep timer", chips), row("Alarm volume", vol), h("div", { className: "sl-row sl-row-top" }, h("span", { textContent: "Alarms" }), alarmsEditor(p.alarms)));
    const btns = [
      button("Save", () => act(async () => {
        const r = await api("presets", { preset: p });
        status.settings = r.settings; step = "settings"; editing = null;
      }), true),
      button("Back", () => { step = "settings"; editing = null; note = ""; render(); }),
    ];
    if (p.id) btns.splice(1, 0, button("Delete", () => act(async () => { status.settings = (await api("presets/delete", { id: p.id })).settings; step = "settings"; editing = null; })));
    wrap.append(choiceButtons(...btns));
    setTimeout(() => { if (!p.name) name.focus(); }, 30);
    return wrap;
  }

  function editStep(key) {
    const label = key === "playlist" ? "Sleep playlist" : "Wake playlist";
    const wrap = h("div", { className: "sl-step" }, h("p", { className: "sl-q", textContent: label }),
      playlistField(key, "open.spotify.com/playlist/…", () => { step = "settings"; }));
    const btns = [button("Back", () => { step = "settings"; render(); })];
    if (status.settings[key]) btns.unshift(button("Remove", () => act(async () => { status.settings = (await api("settings", { [key]: "" })).settings; step = "settings"; })));
    wrap.append(choiceButtons(...btns));
    return wrap;
  }

  function statusLine() {
    const parts = [];
    if (status.timer) {
      const x = h("button", { type: "button", className: "sl-x", title: "Stop the music now", textContent: "×" });
      x.addEventListener("click", () => act(() => api("music/stop", {})));
      parts.push(h("span", {}, "Music off at " + fmt(status.timer.ends), x));
    }
    for (const a of status.alarms || []) {
      if (a.ringing) continue;
      const x = h("button", { type: "button", className: "sl-x", title: "Cancel this alarm", textContent: "×" });
      x.addEventListener("click", () => act(() => api("alarm/stop", { id: a.id })));
      parts.push(h("span", {}, "Alarm " + fmt(a.at), x));
    }
    return parts.length ? h("p", { className: "sl-status" }, ...parts) : null;
  }

  // ---------- a ringing alarm: solve the sum to stop it ----------
  let ringEl = null, ringInput = null, challenge = null;
  function ringView() {
    if (ringEl) return ringEl;
    const q = h("p", { className: "sl-sum", textContent: "…" });
    const msg = h("p", { className: "sl-note" });
    const input = h("input", { type: "text", inputMode: "numeric", autocomplete: "off", className: "sl-time sl-answer", placeholder: "?" });
    input.setAttribute("aria-label", "Answer");
    const form = h("form", { className: "sl-field sl-sum-form" }, input, button("Stop alarm", () => form.requestSubmit(), true));
    const ask = (c) => { challenge = c; q.textContent = c.question + " ="; input.value = ""; input.focus({ preventScroll: true }); };
    api("alarm/challenge", {}).then(ask).catch((e) => { msg.textContent = e.message; });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!challenge || !input.value.trim()) return;
      try {
        const res = await fetch(API + "alarm/silence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ challenge: challenge.id, answer: input.value }) });
        const data = await res.json().catch(() => ({}));
        if (res.ok) { ringEl = null; await refresh(); return; }
        msg.textContent = data.error || "Try again";
        if (data.challenge) ask(data.challenge); else api("alarm/challenge", {}).then(ask);
      } catch { msg.textContent = "Can't reach the dashboard server"; }
    });
    ringEl = h("div", { className: "sl-step" }, h("p", { className: "sl-q", textContent: "Good morning. Solve this to stop the alarm" }), q, form, msg);
    ringInput = input;
    return ringEl;
  }

  function render() {
    if (!box) return;
    if (!status.ringing) box.replaceChildren();
    if (status.ringing) {
      // over the vision reel when it plays, else under the clock
      const host = window.VisionReel?.ringHost?.() || box;
      box.hidden = host !== box;
      if (host !== box) box.replaceChildren();
      host.replaceChildren(ringView());   // kept between polls, so a half-typed answer stays
      ringInput?.focus({ preventScroll: true });
      return;
    }
    ringEl = null;
    box.hidden = !isOn() && !status.timer && !status.alarms?.length;
    if (box.hidden) return;
    if (isOn()) {
      if (step === "music" || step === "music-edit") box.append(musicStep());
      else if (step === "alarm") box.append(alarmStep());
      else if (step === "settings") box.append(settingsStep());
      else if (step === "preset" && editing) box.append(presetStep());
      else if (step?.startsWith("edit-")) box.append(editStep(step.slice(5)));
    }
    if (note) box.append(h("p", { className: "sl-note", textContent: note }));
    if (isOn() && !step && !settled) {
      settled = true;
      document.dispatchEvent(new CustomEvent("dash:sleep-settled"));
    }
    if (!step || !isOn()) {
      box.append(statusLine() || "");
      if (isOn()) {
        const links = h("p", { className: "sl-links" });
        const music = h("button", { type: "button", textContent: status.timer ? "Music" : "Play music" });
        music.addEventListener("click", () => { step = "music"; note = ""; render(); });
        const alarm = h("button", { type: "button", textContent: status.alarms?.length ? "Alarms" : "Set alarm" });
        alarm.addEventListener("click", () => { step = "alarm"; draftAlarms = null; note = ""; render(); });
        const set = h("button", { type: "button", textContent: "Settings" });
        set.addEventListener("click", () => { step = "settings"; note = ""; render(); });
        const wake = h("button", { type: "button", textContent: "Wake up", className: "sl-wake" });
        wake.addEventListener("click", () => setOn(false));
        const vision = h("button", { type: "button", textContent: "Vision" });
        vision.addEventListener("click", () => window.VisionReel?.play("night", { manual: true }));
        links.append(music, alarm, set, ...(window.VisionReel ? [vision] : []), wake);
        box.append(links);
      }
    }
  }

  function mount() {
    box = $("#holoSleep");
    btn = $("#sleepBtn");
    if (!box) return;
    btn?.addEventListener("click", () => setOn(!isOn()));
    document.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() !== "z" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) || document.querySelector("dialog[open]")) return;
      setOn(!isOn());
    });
    let saved = false;
    try { saved = localStorage.getItem(KEY) === "1"; } catch {}
    if (saved) setOn(true, { quiet: true });
    document.addEventListener("dash:reel", () => { if (status.ringing) render(); });
    refresh();
  }

  window.SleepMode = { on: () => setOn(true), off: () => setOn(false), isOn };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();
