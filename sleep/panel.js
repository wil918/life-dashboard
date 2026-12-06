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

  let box, btn, status = { settings: {} }, step = null, note = "", pollTimer = null, busy = false;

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
    try { const s = await api("status"); status = s; } catch { status = { settings: status.settings || {}, offline: true }; }
    if (status.alarm?.ringing && isOn()) setOn(false, { quiet: true });
    render();
    schedulePoll();
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (isOn() || status.timer || status.alarm) pollTimer = setTimeout(refresh, status.alarm?.ringing ? 5000 : 20000);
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

  function musicStep() {
    const s = status.settings;
    const wrap = h("div", { className: "sl-step" }, h("p", { className: "sl-q", textContent: "Music to fall asleep to?" }));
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

  function alarmStep() {
    const s = status.settings;
    const wrap = h("div", { className: "sl-step" }, h("p", { className: "sl-q", textContent: status.alarm ? `Alarm is set for ${status.alarm.time}. Change it?` : "Set an alarm?" }));
    const time = h("input", { type: "time", value: status.alarm?.time || s.alarm_time || "07:30", className: "sl-time" });
    time.setAttribute("aria-label", "Alarm time");
    wrap.append(time, choiceButtons(
      button(status.alarm ? "Update alarm" : "Set alarm", () => act(async () => { await api("alarm", { time: time.value }); step = null; }), true),
      button(status.alarm ? "Keep it" : "No alarm", () => { step = null; note = ""; render(); }),
    ));
    if (!s.wake_playlist) wrap.append(h("p", { className: "sl-sub", textContent: "Rings with a Mac sound. To wake to music, add a wake playlist in Settings." }));
    return wrap;
  }

  function settingsStep() {
    const s = status.settings;
    const wrap = h("div", { className: "sl-step" }, h("p", { className: "sl-q", textContent: "Sleep settings" }));
    const row = (label, ...kids) => h("div", { className: "sl-row" }, h("span", { textContent: label }), ...kids);
    const pl = (key, label) => {
      const b = h("button", { type: "button", className: "sl-playlist", textContent: s[key] ? s[key + "_name"] || "Spotify playlist" : "None" });
      b.addEventListener("click", () => { step = "edit-" + key; render(); });
      return row(label, b);
    };
    const vol = h("input", { type: "range", min: 10, max: 100, step: 5, value: s.alarm_volume ?? 50 });
    vol.addEventListener("change", () => act(async () => { status.settings = (await api("settings", { alarm_volume: +vol.value })).settings; }));
    const fade = h("input", { type: "checkbox", checked: !!s.fade });
    fade.addEventListener("change", () => act(async () => { status.settings = (await api("settings", { fade: fade.checked })).settings; }));
    const shuf = h("input", { type: "checkbox", checked: !!s.shuffle });
    shuf.addEventListener("change", () => act(async () => { status.settings = (await api("settings", { shuffle: shuf.checked })).settings; }));
    wrap.append(pl("playlist", "Sleep playlist"), pl("wake_playlist", "Wake playlist"),
      row("Alarm volume", vol), row("Shuffle", shuf), row("Fade out at the end", fade),
      choiceButtons(button("Done", () => { step = null; render(); })));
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
    if (status.alarm && !status.alarm.ringing) {
      const x = h("button", { type: "button", className: "sl-x", title: "Cancel the alarm", textContent: "×" });
      x.addEventListener("click", () => act(() => api("alarm/stop", {})));
      parts.push(h("span", {}, "Alarm " + fmt(status.alarm.at), x));
    }
    return parts.length ? h("p", { className: "sl-status" }, ...parts) : null;
  }

  function render() {
    if (!box) return;
    box.replaceChildren();
    if (status.alarm?.ringing) {
      box.hidden = false;
      box.append(h("p", { className: "sl-q", textContent: "Good morning" }),
        choiceButtons(button("Stop alarm", () => act(() => api("alarm/stop", {})), true)));
      return;
    }
    box.hidden = !isOn() && !status.timer && !status.alarm;
    if (box.hidden) return;
    if (isOn()) {
      if (step === "music" || step === "music-edit") box.append(musicStep());
      else if (step === "alarm") box.append(alarmStep());
      else if (step === "settings") box.append(settingsStep());
      else if (step?.startsWith("edit-")) box.append(editStep(step.slice(5)));
    }
    if (note) box.append(h("p", { className: "sl-note", textContent: note }));
    if (!step || !isOn()) {
      box.append(statusLine() || "");
      if (isOn()) {
        const links = h("p", { className: "sl-links" });
        const music = h("button", { type: "button", textContent: status.timer ? "Music" : "Play music" });
        music.addEventListener("click", () => { step = "music"; note = ""; render(); });
        const alarm = h("button", { type: "button", textContent: status.alarm ? "Alarm" : "Set alarm" });
        alarm.addEventListener("click", () => { step = "alarm"; note = ""; render(); });
        const set = h("button", { type: "button", textContent: "Settings" });
        set.addEventListener("click", () => { step = "settings"; note = ""; render(); });
        const wake = h("button", { type: "button", textContent: "Wake up", className: "sl-wake" });
        wake.addEventListener("click", () => setOn(false));
        links.append(music, alarm, set, wake);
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
    refresh();
  }

  window.SleepMode = { on: () => setOn(true), off: () => setOn(false), isOn };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();
