// The vision reel: the distilled ideal life played as a short film over the window.
// It plays once, slow and dim, when sleep mode settles (after the music and alarm prompts),
// and it loops, bright, while an alarm rings; the sum that stops the alarm sits at its foot
// (sleep/panel.js renders it into ringHost()). Once the alarm is silenced it turns into the
// morning page: today's goals, written out in the present tense.
// Content and media come from /api/vision/state (vision/visionsvc.py).
(function () {
  const API = "/api/vision/";
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
  // night: once, slow and dim, at bedtime; wake: loops while the alarm rings; day: once, played from the Vision page
  const PACE = { night: { line: 6.5, media: 7 }, wake: { line: 4.2, media: 5 }, day: { line: 4.8, media: 5.5 } };

  let root = null, mode = null, data = null, timers = [], chapterIdx = 0, ringSlot = null, onEnd = null, layerFlip = 0;

  async function load() {
    const res = await fetch(API + "state");
    if (!res.ok) throw new Error("vision state " + res.status);
    data = await res.json();
    return data;
  }
  const later = (fn, s) => { const t = setTimeout(fn, s * 1000); timers.push(t); return t; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

  function build() {
    root = h("div", { className: "vreel", id: "visionReel" });
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Vision");
    const layers = [h("div", { className: "vr-layer" }), h("div", { className: "vr-layer" })];
    const close = h("button", { type: "button", className: "vr-close", title: "Close (Esc)", textContent: "×" });
    close.addEventListener("click", () => stop());
    ringSlot = h("div", { className: "vr-ring" });
    root.append(
      h("div", { className: "vr-media" }, ...layers),
      h("div", { className: "vr-shade" }),
      h("div", { className: "vr-head" }, h("span", { className: "vr-time" }), h("span", { className: "vr-title" })),
      h("div", { className: "vr-lines" }),
      h("div", { className: "vr-foot" }, ringSlot, h("div", { className: "vr-progress" })),
      close,
    );
    document.body.append(root);
    requestAnimationFrame(() => root.classList.add("on"));
  }

  const chapters = () => (data?.chapters || []).filter((c) => c.lines?.length || data.media?.[c.id]?.length);

  function progress() {
    const bar = root.querySelector(".vr-progress");
    bar.replaceChildren(...chapters().map((c, i) => h("i", { className: i < chapterIdx ? "done" : i === chapterIdx ? "now" : "" })));
  }

  // a picture (slow push-in) or a clip (muted) on the back layer, then cross-fade to it
  function showMedia(item, tint) {
    const layers = root.querySelectorAll(".vr-layer");
    const next = layers[layerFlip ^= 1], prev = layers[layerFlip ^ 1];
    next.replaceChildren();
    next.style.background = "";
    if (!item) {
      next.style.background = `radial-gradient(120% 90% at 50% 35%, ${tint}cc 0%, ${tint}66 45%, #000000e6 100%)`;
    } else if (item.kind === "video") {
      const v = h("video", { src: item.url, muted: true, playsInline: true, autoplay: true, loop: true, preload: "auto" });
      v.muted = true;
      v.play?.().catch(() => {});
      next.append(v);
    } else {
      const img = h("img", { src: item.url, alt: "", decoding: "async" });
      next.append(img);
      requestAnimationFrame(() => img.classList.add("push"));
    }
    next.classList.add("show");
    prev.classList.remove("show");
    later(() => { if (!prev.classList.contains("show")) prev.replaceChildren(); }, 2.2);
  }

  function playChapter() {
    const list = chapters();
    if (!list.length) return finish();
    if (chapterIdx >= list.length) {
      if (mode === "wake") chapterIdx = 0;   // loops until the alarm is silenced
      else return finish();
    }
    const c = list[chapterIdx], pace = PACE[mode];
    const media = data.media?.[c.id] || [];
    const dur = Math.max(c.lines.length * pace.line + 1.5, Math.min(media.length, 4) * pace.media);
    root.querySelector(".vr-time").textContent = c.time || "";
    root.querySelector(".vr-title").textContent = c.title || "";
    root.classList.toggle("vr-final", !c.title);
    progress();
    // media: cycle what the chapter has, or its colour field over the room
    if (!media.length) showMedia(null, c.tint || "#202020");
    else {
      const n = Math.max(1, Math.round(dur / pace.media));
      for (let i = 0; i < n; i++) later(() => showMedia(media[i % media.length], c.tint), i * (dur / n));
    }
    // lines: one at a time
    const box = root.querySelector(".vr-lines");
    c.lines.forEach((text, i) => later(() => {
      const p = h("p", { className: "vr-line", textContent: text });
      box.replaceChildren(p);
      requestAnimationFrame(() => p.classList.add("in"));
      later(() => p.classList.remove("in"), pace.line - 0.9);
    }, 0.8 + i * pace.line));
    later(() => { chapterIdx++; playChapter(); }, dur);
  }

  function finish() {
    clearTimers();
    if (mode === "wake") return;          // the morning page takes over when the alarm stops
    stop();
  }

  async function play(m = "night", opts = {}) {
    if (root && mode === m) return;
    if (root) stop({ quiet: true });
    mode = m; onEnd = opts.onEnd || null; chapterIdx = 0;
    try { await load(); } catch { mode = null; return; }
    // the switches on the Vision page: bedtime and alarm can each be turned off (a manual play still plays)
    const off = !opts.manual && ((m === "night" && data.settings?.play_bedtime === false) || (m === "wake" && data.settings?.play_alarm === false));
    if (off || !chapters().length) { mode = null; return; }
    build();
    root.classList.add(m);
    playChapter();
    document.dispatchEvent(new CustomEvent("dash:reel", { detail: { open: true, mode } }));
  }

  function stop({ quiet = false } = {}) {
    clearTimers();
    if (!root) return;
    const el = root;
    root = null; ringSlot = null; mode = null;
    el.classList.remove("on");
    setTimeout(() => el.remove(), 1600);
    if (!quiet) document.dispatchEvent(new CustomEvent("dash:reel", { detail: { open: false } }));
    onEnd?.(); onEnd = null;
  }

  // ---------- morning page: after the alarm is silenced ----------
  async function morning() {
    clearTimers();
    try { await load(); } catch {}
    if (!root) { build(); }
    mode = "morning";
    root.className = "vreel on morning";
    ringSlot?.replaceChildren();   // the alarm's sum is done
    const layers = root.querySelectorAll(".vr-layer");
    layers.forEach((l) => { l.classList.remove("show"); });
    root.querySelector(".vr-head").replaceChildren(h("span", { className: "vr-time", textContent: new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }) }), h("span", { className: "vr-title", textContent: "Today" }));
    const area = h("textarea", { className: "vm-write", rows: 9, spellcheck: true, value: data?.entry || "", placeholder: "Write your goals as if they are already true.\nI train every morning.\nI write every day.\n…" });
    area.setAttribute("aria-label", "Today's goals");
    const msg = h("p", { className: "vm-msg" });
    const streakText = (n) => n ? `${n} day${n === 1 ? "" : "s"} in a row` : "Day one";
    const streak = h("p", { className: "vm-streak", textContent: streakText(data?.streak || 0) });
    const save = h("button", { type: "button", className: "vm-btn primary", textContent: "Save" });
    const done = h("button", { type: "button", className: "vm-btn", textContent: "Done" });
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        const res = await fetch(API + "entry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: area.value }) });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error || "Couldn't save");
        data = out; streak.textContent = streakText(out.streak); msg.textContent = "Written.";
      } catch (e) { msg.textContent = e.message || "Can't reach the dashboard server"; }
      save.disabled = false;
    });
    done.addEventListener("click", () => stop());
    const goals = h("ol", { className: "vm-goals" }, ...(data?.goals || []).map((g) => h("li", { textContent: g })));
    root.querySelector(".vr-lines").replaceChildren(h("div", { className: "vm" },
      h("div", { className: "vm-col" }, h("p", { className: "vm-label", textContent: "Who I am" }), goals),
      h("div", { className: "vm-col" }, h("p", { className: "vm-label", textContent: "Write them out" }), area,
        h("div", { className: "vm-actions" }, save, done, streak), msg)));
    root.querySelector(".vr-progress").replaceChildren();
    setTimeout(() => area.focus({ preventScroll: true }), 300);
  }

  // ---------- hooks from sleep mode ----------
  document.addEventListener("dash:sleep-settled", () => { if (!root) setTimeout(() => { if (document.body.classList.contains("sleep-mode")) play("night"); }, 1800); });
  document.addEventListener("dash:sleep", (e) => { if (!e.detail.on && mode === "night") stop(); });
  document.addEventListener("dash:alarm", (e) => {
    if (e.detail.ringing) play("wake");
    else if (mode === "wake" || !root) morning();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && root && mode !== "wake") stop(); });

  window.VisionReel = {
    play, stop, morning,
    isOpen: () => !!root,
    // where sleep/panel.js puts the "solve this to stop the alarm" form while the reel plays
    ringHost: () => (root && mode === "wake" ? ringSlot : null),
  };
})();
