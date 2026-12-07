/* Assistant chat panel. Mount anywhere:
     <link rel="stylesheet" href="assistant/panel.css">
     <script src="assistant/panel.js"></script>
     AssistantPanel.mount(element, { onOpenSite(site) {...} })
   The model can look things up by itself but only *suggests* actions. Each suggestion
   is a card with Confirm / Not now; nothing changes until Confirm is pressed.
   Series progress is written to localStorage "dash.trackers" here in the page (the trackers
   page picks the change up live). Tasks, drafts and opening apps go to the server.
   Replies stream in as the model writes them. */
(function () {
  const TRACKERS = "dash.trackers";
  const SITES = "dash.sites";
  const HISTORY = "dash.assistant.chat";   // sessionStorage: cleared when the browser closes
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const readJSON = (store, k, d) => { try { return JSON.parse(store.getItem(k) || "null") ?? d; } catch { return d; } };

  function snapshot() {
    const t = readJSON(localStorage, TRACKERS, {}) || {};
    return { settings: t.settings || {}, subs: t.subs || [],
             series: t.series || [], sites: readJSON(localStorage, SITES, []) || [],
             stocks: (readJSON(localStorage, "dash.stocks", {}) || {}).list || [] };
  }

  function editTrackers(fn) {
    const db = readJSON(localStorage, TRACKERS, null);
    if (!db) throw new Error("Open the Trackers page once first, so it can set up your lists.");
    const msg = fn(db);
    localStorage.setItem(TRACKERS, JSON.stringify(db));
    return msg;
  }

  // Actions that run in the page. The server already checked the arguments.
  const LOCAL = {
    set_series_progress(a) {
      return editTrackers((db) => {
        const s = db.series.find((x) => x.id === a.id);
        if (!s) throw new Error("That series is gone");
        s.current = a.current; s.updated = Date.now();
        if (s.total && a.current >= s.total) s.status = "done";
        return "Updated";
      });
    },
  };

  function mount(root, opts = {}) {
    root.classList.add("asst");
    root.innerHTML = `
      <div class="asst-head">
        <span class="asst-lamp" title="Model status"></span>
        <span class="asst-title">Assistant</span>
        <select class="asst-model" title="Model. Smaller ones answer faster." hidden></select>
        <button class="asst-brief" type="button" title="Today's timetable, tasks, mail, messages and markets">Morning brief</button>
        <button class="asst-clear" type="button" title="Start a new conversation">Clear</button>
      </div>
      <div class="asst-sources" aria-label="What the assistant can read"></div>
      <div class="asst-log" aria-live="polite"></div>
      <form class="asst-form">
        <textarea rows="1" placeholder="Ask about your mail, to-dos, subscriptions, series…" aria-label="Message"></textarea>
        <button type="button" class="asst-mic" title="Talk: hold the right Option key, or click to start and stop" aria-label="Talk" hidden>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>
        </button>
        <button type="submit">Send</button>
      </form>`;
    const log = root.querySelector(".asst-log");
    const form = root.querySelector(".asst-form");
    const input = form.querySelector("textarea");
    const lamp = root.querySelector(".asst-lamp");
    const PLACEHOLDER = input.placeholder;
    let messages = readJSON(sessionStorage, HISTORY, []);
    let busy = false;

    const save = () => sessionStorage.setItem(HISTORY, JSON.stringify(messages.slice(-40)));
    const scroll = () => { log.scrollTop = log.scrollHeight; };

    function bubble(m) {
      const d = document.createElement("div");
      d.className = "asst-msg asst-" + (m.role === "user" ? "you" : m.role === "note" ? "note" : "bot");
      d.innerHTML = esc(m.content).replace(/\n/g, "<br>");
      if (m.looked_at?.length) d.insertAdjacentHTML("beforeend", `<div class="asst-meta">Looked at ${esc(m.looked_at.join(", "))}</div>`);
      log.append(d);
      return d;
    }

    function card(p) {
      const d = document.createElement("div");
      d.className = "asst-card";
      let detail = "";
      if (p.tool === "save_draft") {
        detail = `<div class="asst-draft">${p.args.to ? `<div><b>To</b> ${esc(p.args.to)}</div>` : ""}
          <div><b>Subject</b> ${esc(p.args.subject)}</div><pre>${esc(p.args.body)}</pre></div>`;
      }
      d.innerHTML = `<div class="asst-card-what">${esc(p.summary)}</div>${detail}
        <div class="asst-card-btns"><button type="button" class="asst-yes">Confirm</button>
        <button type="button" class="asst-no">Not now</button>
        ${p.tool === "save_draft" ? `<button type="button" class="asst-copy">Copy text</button>` : ""}</div>`;
      const show = () => { d.querySelector(".asst-card-btns").outerHTML = `<div class="asst-card-result ${p.ok ? "ok" : p.ok === false ? "err" : ""}">${esc(p.result)}</div>`; };
      const done = (text, ok) => {
        p.result = text; p.ok = ok; show();
        messages.push({ role: "note", content: `${ok ? "Confirmed" : ok === false ? "Failed" : "Skipped"}: ${p.summary}. ${text}` });
        save();
      };
      d.querySelector(".asst-no").onclick = () => done("Skipped", null);
      const copy = d.querySelector(".asst-copy");
      if (copy) copy.onclick = () => navigator.clipboard.writeText(p.args.body).then(() => { copy.textContent = "Copied"; });
      d.querySelector(".asst-yes").onclick = async (e) => {
        e.target.disabled = true;
        try {
          if (p.tool === "open_site" || p.tool === "open_fashion") {
            const site = (p.tool === "open_site" && snapshot().sites.find((s) => s.id === p.args.id)) || p.args;
            if (opts.onOpenSite) opts.onOpenSite(site);
            else if (window.parent !== window) window.parent.postMessage({ type: "dash:open-site", id: site.id, url: site.url }, location.origin);
            else window.open(new URL(site.url, location.origin + "/").href, "_blank", "noopener");
            done("Opened", true);
          } else if (LOCAL[p.tool]) {
            done(LOCAL[p.tool](p.args), true);
          } else {
            const r = await fetch("/api/assistant/run", { method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ tool: p.tool, args: p.args }) });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error || r.statusText);
            done(j.done, true);
            // Let the homepage's Today list (and anything else showing tasks) refresh.
            if (p.tool === "add_task" || p.tool === "complete_task") try { window.top.dispatchEvent(new CustomEvent("dash:tasks")); } catch { /* */ }
          }
        } catch (err) { done(err.message, false); }
      };
      if (p.result) show();
      log.append(d);
    }

    function render() {
      log.innerHTML = "";
      if (!messages.length) {
        log.innerHTML = `<div class="asst-empty">Runs on this Mac. It reads your mail, tasks, timetable, messages and trackers
          (lit dots above show what it can reach now) and suggests changes for you to confirm.<div class="asst-try">
          <button type="button">Morning brief</button><button type="button">What needs a reply?</button><button type="button">What renews this month?</button>
          <button type="button">What's due before Friday?</button></div></div>`;
        log.querySelectorAll(".asst-try button").forEach((b) => { b.onclick = () => send(b.textContent); });
      }
      for (const m of messages) {
        bubble(m);
        for (const p of m.proposals || []) card(p);
      }
      scroll();
    }

    async function send(text, spoken = false) {
      text = text.trim();
      if (!text || busy) return;
      busy = true; root.classList.add("asst-busy");
      if (!messages.length) log.innerHTML = "";
      messages.push({ role: "user", content: text }); save(); bubble({ role: "user", content: text });
      const wait = bubble({ role: "assistant", content: "Thinking…" }); wait.classList.add("asst-wait"); scroll();
      // The model sees confirmed/skipped notes as part of the conversation.
      const history = messages.map((m) => m.role === "note" ? { role: "user", content: "(" + m.content + ")" } : { role: m.role, content: m.content });
      try {
        const r = await fetch("/api/assistant/chat", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: history, snapshot: snapshot() }) });
        if (!r.ok || !r.body) throw new Error(r.status === 404 ? "restart the dashboard server" : r.statusText);
        const reader = r.body.getReader(), dec = new TextDecoder();
        let buf = "", text = "", end = null;
        const onEvent = (ev) => {
          if (ev.type === "status") { text = ""; wait.textContent = ev.text; wait.classList.add("asst-wait"); }
          else if (ev.type === "delta") { text += ev.text; wait.classList.remove("asst-wait"); wait.innerHTML = esc(text.replace(/<think>[\s\S]*?(<\/think>|$)/, "").trimStart()).replace(/\n/g, "<br>"); }
          else if (ev.type === "error") throw new Error(ev.error);
          else if (ev.type === "done") end = ev;
          scroll();
        };
        for (;;) {
          const { value, done } = await reader.read();
          if (value) buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) onEvent(JSON.parse(line)); }
          if (done) break;
        }
        if (!end) throw new Error("the reply was cut off");
        const m = { role: "assistant", content: end.reply || (end.proposals.length ? "Here's what I suggest:" : "…"), looked_at: end.looked_at, proposals: end.proposals };
        messages.push(m); save(); wait.remove(); bubble(m);
        for (const p of end.proposals) card(p);
        if (spoken && localStorage.getItem("dash.assistant.speak") !== "off")
          speak(m.content + (end.proposals.length ? " I've put a card on screen for you to confirm." : ""));
      } catch (err) {
        wait.remove(); bubble({ role: "note", content: "Could not reach the assistant: " + err.message });
      }
      busy = false; root.classList.remove("asst-busy"); scroll();
    }

    form.onsubmit = (e) => { e.preventDefault(); const t = input.value; input.value = ""; input.style.height = ""; send(t); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    input.addEventListener("input", () => { input.style.height = ""; input.style.height = Math.min(input.scrollHeight, 140) + "px"; });
    root.querySelector(".asst-brief").onclick = () => send("Morning brief");
    root.querySelector(".asst-clear").onclick = () => { messages = []; save(); render(); };

    const pick = root.querySelector(".asst-model");
    pick.onchange = async () => {
      const r = await fetch("/api/assistant/model", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: pick.value }) });
      if (r.ok) fetch("/api/assistant/warm");
    };
    fetch("/api/assistant/status").then((r) => r.json()).then((s) => {
      const names = [...new Set([s.model.model, ...(s.installed || [])])];
      pick.innerHTML = names.map((n) => `<option ${n === s.model.model ? "selected" : ""}>${esc(n)}</option>`).join("");
      pick.hidden = false;
      if (s.model.ok) fetch("/api/assistant/warm");   // load the model while you type
      // One dot per source: filled when the assistant can read it. Hover for the reason, click when it can't.
      const box = root.querySelector(".asst-sources");
      const LABEL = { mail: "Mail", tasks: "Tasks", messages: "Messages", instagram: "Instagram" };
      box.innerHTML = Object.entries(s.sources || {}).map(([k, v]) => {
        const on = v.ok && (k !== "instagram" || v.instagram);
        const tip = on && k === "instagram" ? "Reading Instagram notification previews" : !on && v.problem ? v.problem : v.ok ? (k === "messages" ? `Reading Messages (${v.chats} conversations)` : k === "mail" ? `${v.inboxes} inbox${v.inboxes === 1 ? "" : "es"}` : "Connected") : v.problem;
        return `<span class="asst-src ${on ? "on" : ""}" data-k="${k}" title="${esc(tip)}"><i></i>${LABEL[k] || k}</span>`;
      }).join("");
      box.onclick = (e) => {
        const k = e.target.closest(".asst-src")?.dataset.k; const v = k && s.sources[k];
        if (v && v.problem) bubble({ role: "note", content: v.problem }), scroll();
      };
      const m = s.sources?.messages;
      if (m && !m.ok && !messages.length) bubble({ role: "note", content: m.problem });
      lamp.classList.toggle("on", s.model.ok);
      lamp.title = s.model.ok ? "Model ready" : s.model.problem;
      if (!s.model.ok) bubble({ role: "note", content: s.model.problem });
    }).catch(() => { lamp.title = "Dashboard server not reachable"; });

    // ---------- voice: speech to text on this Mac (assistant/voice.py), replies read aloud ----------
    const mic = form.querySelector(".asst-mic");
    let voice = { ready: false, problem: null }, rec = null;
    fetch("/api/assistant/voice/status").then((r) => r.json()).then((v) => {
      voice = v; mic.hidden = false;
      mic.classList.toggle("off", !v.ready);
      if (v.ready) fetch("/api/assistant/voice/warm");
    }).catch(() => {});

    function speak(text) {
      if (!window.speechSynthesis) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, ""));
      const voices = speechSynthesis.getVoices();
      u.voice = voices.find((v) => v.lang === "en-GB" && /premium|enhanced/i.test(v.name))
        || voices.find((v) => v.lang === "en-GB") || null;
      speechSynthesis.speak(u);
    }

    let starting = null, stopWanted = false, audioCtx = null;
    // One audio context, made and unpaused on a click or key press: browsers keep a context made outside one
    // paused, and pressing Option alone may not count as one. So the first click anywhere prepares it.
    const audio = () => { if (!audioCtx || audioCtx.state === "closed") audioCtx = new AudioContext(); if (audioCtx.state !== "running") audioCtx.resume(); return audioCtx; };
    ["pointerdown", "keydown"].forEach((t) => document.addEventListener(t, () => { if (voice.ready) audio(); }, { capture: true, passive: true }));
    async function startListening() {
      if (rec || starting || busy) return;
      if (!voice.ready) { bubble({ role: "note", content: voice.problem || "Voice isn't available. Restart the dashboard server." }); scroll(); return; }
      window.speechSynthesis?.cancel();
      stopWanted = false;
      const ctx = audio();
      starting = (async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: {
            // Raw sound: the browser's call-quality processing (gain control, noise suppression, echo
            // cancellation) clipped and smeared speech in tests, which is what made Whisper mishear.
            channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
          if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 800))]);
          if (ctx.state !== "running") throw new Error("the browser kept audio paused; click the mic button once, then the key works too");
          const src = ctx.createMediaStreamSource(stream);
          const node = ctx.createScriptProcessor(4096, 1, 1);
          const chunks = [];
          let peak = 0;
          node.onaudioprocess = (e) => {
            const d = e.inputBuffer.getChannelData(0);
            chunks.push(new Float32Array(d));
            let sum = 0, top = 0;
            for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); sum += v * v; if (v > top) top = v; }
            peak = Math.max(peak, top);
            root.style.setProperty("--asst-level", Math.min(1, Math.sqrt(sum / d.length) * 8).toFixed(2));
          };
          src.connect(node); node.connect(ctx.destination);
          rec = { stream, ctx, src, node, chunks, at: performance.now(), get peak() { return peak; } };
          root.classList.add("asst-listening");
          input.placeholder = "Listening… click the mic or let go of ⌥ to send";
        } catch (err) {
          bubble({ role: "note", content: "The microphone isn't available: " + err.message + ". Allow it for this page in the browser, and for the browser in System Settings › Privacy & Security › Microphone." }); scroll();
        } finally {
          starting = null;
        }
        if (stopWanted && rec) stopListening();   // let go before the microphone was ready
      })();
    }

    async function stopListening(cancel = false) {
      if (!rec) { if (starting) stopWanted = true; return; }
      const { stream, ctx, src, node, chunks } = rec, peak = rec.peak, held = performance.now() - rec.at;
      rec = null;
      root.classList.remove("asst-listening");
      input.placeholder = PLACEHOLDER;
      src.disconnect(); node.disconnect(); stream.getTracks().forEach((t) => t.stop());
      const rate = ctx.sampleRate;
      if (cancel) return;
      const len = chunks.reduce((n, c) => n + c.length, 0);
      root.style.removeProperty("--asst-level");
      if (!chunks.length && held < 700) { bubble({ role: "note", content: "That was too short. Hold the key (or leave the mic on) while you speak." }); scroll(); return; }
      if (!chunks.length) { bubble({ role: "note", content: "No sound reached the page. In System Settings › Privacy & Security › Microphone, switch on your browser, then reload." }); scroll(); return; }
      if (len < rate * 0.3) { bubble({ role: "note", content: "That was too short. Hold the key (or leave the mic on) while you speak." }); scroll(); return; }
      if (peak < 0.003) { bubble({ role: "note", content: "It only heard silence. Check the input in System Settings › Sound › Input, and that the Mac's microphone isn't muted." }); scroll(); return; }
      // Downsample to 16 kHz mono 16-bit (averaging each step), which is what Whisper wants.
      const all = new Float32Array(len); let o = 0;
      for (const c of chunks) { all.set(c, o); o += c.length; }
      const step = rate / 16000, out = new Int16Array(Math.floor(len / step));
      for (let i = 0; i < out.length; i++) {
        const a = Math.floor(i * step), b = Math.min(len, Math.floor((i + 1) * step));
        let sum = 0; for (let j = a; j < b; j++) sum += all[j];
        const v = sum / Math.max(1, b - a);
        out[i] = Math.max(-32768, Math.min(32767, v * 32767));
      }
      input.placeholder = "Transcribing…"; root.classList.add("asst-busy");
      try {
        const r = await fetch("/api/assistant/voice/transcribe", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: out.buffer });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || r.statusText);
        root.classList.remove("asst-busy"); input.placeholder = PLACEHOLDER;
        input.focus();
        if (j.text) send(j.text, true); else { bubble({ role: "note", content: "I didn't catch that." }); scroll(); }
      } catch (err) {
        root.classList.remove("asst-busy"); input.placeholder = PLACEHOLDER;
        bubble({ role: "note", content: "Couldn't turn speech into text: " + err.message }); scroll();
      }
    }

    mic.onclick = () => (rec || starting ? stopListening() : startListening());
    // Keep the cursor in the message box: if the mic button kept focus, typing went nowhere and
    // Space or Enter pressed the mic again instead of sending.
    mic.addEventListener("mousedown", (e) => e.preventDefault());
    // Hold the right Option key to talk. Pressing another key while holding it cancels (it was a shortcut).
    const visible = () => root.offsetParent !== null || root.getClientRects().length > 0;
    document.addEventListener("keydown", (e) => {
      if (e.code === "AltRight" && !e.repeat && visible()) { e.preventDefault(); startListening(); }
      else if (rec && e.code !== "AltRight") stopListening(true);
    });
    document.addEventListener("keyup", (e) => { if (e.code === "AltRight" && (rec || starting)) stopListening(); });

    render();
    // Morning brief by itself: the first time the panel opens on a day, before noon, with an empty chat.
    // Turn off with localStorage "dash.assistant.autobrief" = "off".
    const day = new Date().toLocaleDateString("en-CA");
    if (!messages.length && new Date().getHours() < 12 && opts.autoBrief !== false
        && localStorage.getItem("dash.assistant.autobrief") !== "off" && localStorage.getItem("dash.assistant.briefDay") !== day) {
      localStorage.setItem("dash.assistant.briefDay", day);
      send("Morning brief");
    }
    return { send, focus: () => input.focus(), startListening, stopListening };
  }

  window.AssistantPanel = { mount };
})();
