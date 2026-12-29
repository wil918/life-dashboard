// Tells the dashboard's server that a page is open, and how long since it was last touched. The idea videos
// (explore/ideavideos.py) are only worked through while the dashboard is open and nobody is busy.
// A page shown inside another one leaves this to the outer one.
(function () {
  if (window.top !== window) return;
  let touched = Date.now();
  for (const e of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) addEventListener(e, () => { touched = Date.now(); }, { passive: true, capture: true });
  const beat = () => fetch("/api/explore/videos/beat", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quiet: Math.round((Date.now() - touched) / 1000) }) }).catch(() => {});
  beat(); setInterval(beat, 30000);
})();
