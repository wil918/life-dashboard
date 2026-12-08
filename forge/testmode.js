// Testing mode (?test=1): a separate save ("dash.forge.test") with a panel for jumping to any stage
// of a run. Nothing here touches the real save. Offline progress is off in test mode.
import * as C from "./core.js";

export const TEST = new URLSearchParams(location.search).get("test") === "1";
export const testOpts = { speed: 1, noCd: false };

// A stage of a run: where the waves are, how far the weapon has been pushed. Builds are kept;
// with no build yet, a stage also fits a standard weapon so there is something to look at.
const STAGES = {
  fresh:   { wave: 1,   lvl: 0,   grade: 0,  oc: 0, scrap: 0 },
  early:   { wave: 12,  lvl: 15,  grade: 3,  oc: 0, scrap: 5e3 },
  mid:     { wave: 60,  lvl: 60,  grade: 12, oc: 1, scrap: 1e9 },
  // Late and Endgame come after closing the workshop: the Patents a sim player has by then
  // in forge/sim_close.mjs: one close for Late, four for Endgame.
  late:    { wave: 180, lvl: 150, grade: 25, oc: 3, scrap: 1e20, ws: { closes: 1, patentsEver: 8, bestEver: 135, patents: { start: 1, joint: 1, twin: 1 } } },
  endgame: { wave: 350, lvl: 300, grade: 40, oc: 8, scrap: 1e40, ws: { closes: 4, patentsEver: 58, bestEver: 275, patents: { start: 3, joint: 3, twin: 4, rework: 1 } } },
};
const STARTER = ["standard", "blade", "flywheel", "capacitor", "coil", "lens", "ratchet"];

export function mountTest(api) {
  const { s, restat, save, toFight, toBench, $ } = api;
  document.body.classList.add("testing");
  const el = document.createElement("section");
  el.className = "panel test"; el.id = "testPanel";
  el.innerHTML = `
    <h3>Testing <span class="hint">a separate save; your run is untouched</span></h3>
    <h4>Jump to a stage</h4>
    <div class="row">${Object.keys(STAGES).map((k) => `<button class="btn" data-stage="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>
    <h4>Set</h4>
    <div class="grid">
      <label>Wave <input type="number" id="tWave" min="1" step="1"></label>
      <label>Grade <input type="number" id="tGrade" min="0" step="1"></label>
      <label>Module level <input type="number" id="tLvl" min="0" step="1"></label>
      <label>Overclocks each <input type="number" id="tOc" min="0" step="1"></label>
    </div>
    <div class="row"><button class="btn" id="tApply">Apply</button><button class="btn" id="tUnlock" title="Every prestige node at its top rank, hybrids included">Unlock everything</button><button class="btn" id="tRich" title="Scrap and build points to spare">Free scrap and points</button></div>
    <h4>Play</h4>
    <div class="row">
      <label>Speed <select id="tSpeed">${[1, 2, 4, 10].map((x) => `<option value="${x}">${x}×</option>`).join("")}</select></label>
      <label><input type="checkbox" id="tNoCd"> No ability cooldowns</label>
    </div>
    <div class="row"><button class="btn" id="tBench" title="Back to the bench with this build: add, remove, fuse">To the bench</button><button class="btn" id="tFight">Fight this wave</button><button class="btn" id="tReset">Reset test save</button></div>`;
  $("bench").before(el);
  const fill = () => {
    $("tWave").value = s.wave; $("tGrade").value = s.grade;
    $("tLvl").value = s.build.length ? Math.max(...s.build.map((m) => m.lvl || 0)) : 0;
    $("tOc").value = s.build.length ? Math.max(0, ...s.build.map((m) => C.ocOf(s, m.id))) : 0;
  };
  const setLevels = (lvl) => { for (const m of s.build) { m.lvl = lvl; m.ms = C.milestonesOpen(lvl); } }; // every milestone its level allows, so the Mark shows
  const setOc = (n) => { for (const m of s.build) { if (n > 0) s.oc[m.id] = n; else delete s.oc[m.id]; s.ocSeen[C.ocFamily(m.id)] = true; } };
  const setWave = (w) => { s.wave = Math.max(1, w | 0); s.best = Math.max(s.best, s.wave); s.bossBest = Math.max(s.bossBest || 0, s.wave); };
  const unlock = () => { for (const [k, n] of Object.entries(C.TREE)) s.perks[k] = n.max === 99 ? Math.max(s.perks[k] || 0, 10) : n.max; s.marks = Math.max(s.marks, 1e6); s.marksEver = Math.max(s.marksEver || 0, 1e6); };
  const rich = () => { s.scrap = Math.max(s.scrap, 1e40); s.points = Math.max(s.points, 999); };
  const done = () => { restat(); save(); fill(); };
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.stage) {
      const S = STAGES[b.dataset.stage];
      if (b.dataset.stage === "fresh") { Object.assign(s, C.newState()); toBench(); done(); return; }
      unlock(); rich();
      Object.assign(s, { closes: 0, patentsEver: 0, patents: {}, patentBank: 0 }, S.ws ? JSON.parse(JSON.stringify(S.ws)) : {});
      if (!s.build.length) { s.points = 999; for (const id of STARTER) C.add(s, id); }
      setLevels(S.lvl); setOc(S.oc); s.grade = s.peak = S.grade; s.scrap = Math.max(s.scrap, S.scrap); setWave(S.wave); s.wave = S.wave;
      toFight(); done(); return;
    }
    if (b.id === "tApply") { setWave(+$("tWave").value); s.grade = Math.max(0, +$("tGrade").value | 0); s.peak = Math.max(s.peak, s.grade); setLevels(Math.max(0, +$("tLvl").value | 0)); setOc(Math.max(0, +$("tOc").value | 0)); if (s.phase === "fight") toFight(); done(); }
    if (b.id === "tUnlock") { unlock(); done(); }
    if (b.id === "tRich") { rich(); done(); }
    if (b.id === "tBench") { toBench(); done(); }
    if (b.id === "tFight") { if (!C.headOf(s)) return; toFight(); done(); }
    if (b.id === "tReset") { Object.assign(s, C.newState()); toBench(); done(); }
  });
  $("tSpeed").addEventListener("change", (e) => { testOpts.speed = +e.target.value; });
  $("tNoCd").addEventListener("change", (e) => { testOpts.noCd = e.target.checked; });
  fill();
  return { fill };
}
