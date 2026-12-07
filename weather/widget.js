// Weather line under the greeting on the main hologram: temperature, feels like, and how
// many layers to wear. Data from /api/weather (weather/weathersvc.py), refreshed every
// 10 minutes and when the page comes back into view. Hidden when the server can't reach it.
(function () {
  const el = document.getElementById("weather");
  if (!el) return;
  const deg = (n) => (Object.is(n, -0) ? 0 : n) + "°";

  function pips(count) {
    const wrap = document.createElement("span");
    wrap.className = "wx-pips";
    wrap.title = count + (count === 1 ? " layer" : " layers");
    for (let i = 0; i < 4; i++) {
      const p = document.createElement("i");
      if (i < count) p.className = "on";
      wrap.append(p);
    }
    return wrap;
  }

  function span(cls, text) {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = text;
    return s;
  }

  function render(d) {
    const now = d.now, later = d.later, l = d.layers;
    const top = document.createElement("span");
    top.className = "wx-now";
    top.append(span("wx-temp", deg(now.temp)), span("wx-feels", "feels " + deg(now.feels)));
    if (now.sky) top.append(span("wx-sky", now.sky));
    if (later.feels_min < now.feels - 1) top.append(span("wx-later", "low " + deg(later.feels_min) + (later.until ? " by " + later.until : "")));
    else if (later.rain_chance >= 40) top.append(span("wx-later", later.rain_chance + "% rain"));
    const advice = document.createElement("span");
    advice.className = "wx-layers";
    advice.append(pips(l.count), span("wx-line", l.line));
    el.replaceChildren(top, advice);
    el.title = (d.place || "") + (d.stale ? " · last known, couldn't refresh" : "") +
      (later.rain_chance != null ? ` · rain chance ${later.rain_chance}% in the next hours` : "");
    el.hidden = false;
  }

  let last = 0;
  async function load() {
    last = Date.now();
    try {
      const r = await fetch("/api/weather");
      if (!r.ok) throw new Error(r.status);
      render(await r.json());
    } catch {
      if (!el.childElementCount) el.hidden = true;  // keep the last reading if there was one
    }
  }

  load();
  setInterval(load, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - last > 5 * 60 * 1000) load();
  });
  window.DashWeather = { reload: load };
})();
