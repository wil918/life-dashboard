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
  // Patrons and mastery are a guess at how a player would have placed them by then.
  late:    { wave: 200, lvl: 150, grade: 25, oc: 3, scrap: 1e20, ws: { closes: 1, patentsEver: 8, bestEver: 135, patentBank: 3, patents: { start: 1, joint: 1, twin: 1 },
    patrons: { kestrel: 2, oskar: 2 }, patronSpent: 5, mastery: { flywheel: 210 } } },
  endgame: { wave: 390, lvl: 300, grade: 30, oc: 8, scrap: 1e40, ws: { closes: 4, patentsEver: 79, bestEver: 390, patentBank: 6, patents: { start: 3, joint: 3, twin: 4, rework: 1 },
    patrons: { ottilie: 3, kestrel: 4, bram: 2, isak: 3, ludo: 2, hedda: 2, oskar: 5 }, patronSpent: 41, mastery: { flywheel: 820, lens: 820, capacitor: 480, coil: 210 } } },
};
// The mech stages: the Endgame numbers, with a frame built (all stages open in test mode).
STAGES.mount = { ...STAGES.endgame, frame: 1 };
STAGES.platform = { ...STAGES.endgame, frame: 2 };
STAGES.legs = { ...STAGES.endgame, wave: 5200, frame: 3 };
STAGES.arms = { ...STAGES.endgame, wave: 10200, frame: 4, shape: "strider" }; // stage 4 as in the lineup render: a strider, a spine body on spider legs with sabre arms
STAGES.biped = { ...STAGES.endgame, wave: 20200, frame: 5, shape: "biped" }; // the figure: a torso on its own two legs, arms, a head, a gun on its back
STAGES.boom = { ...STAGES.endgame, wave: 10200, frame: 4, shape: "boom" }; // a deck with a boom out of each side, and a torso on a mount
STAGES.strider = { ...STAGES.endgame, wave: 20200, frame: 5, shape: "strider" }; // a weapon spine as the body: a flywheel hub on four legs with arms and a lance
STAGES.head = { ...STAGES.endgame, wave: 20200, frame: 5, shape: "biped" }; // stage 5: the figure
const STARTER = ["standard", "blade", "flywheel", "capacitor", "coil", "lens", "ratchet"];
// An example frame: a braced ring with one weapon, or a deck on four legs with two rings and a third weapon.
function frameBuild(s, stage, shape) {
  s.build = []; s.points = 999;
  const bare = new URLSearchParams(location.search).get("bare") === "1"; // ?bare=1: the frame alone (small weapons only), for looking at it
  const gun = (at, head, z = "L") => { if (bare) z = { XL: "L", L: "M", M: "S", S: "S" }[z]; /* one size down, so it still fits on its part */ const n = s.build.length; C.add(s, "flywheel", at, z); C.add(s, head, { p: n, k: "end" }, z); };
  if (shape === "biped") {
    const X = bare ? "L" : "XL";
    C.add(s, "torso", null, "XL");
    for (const k of ["leg1", "leg2"]) { C.add(s, "strut", { p: 0, k }, "L"); C.add(s, "joint", null, "L"); C.add(s, "strut", null, "L"); C.add(s, "joint", null, "L"); C.add(s, "foot", null, "L"); }
    for (const k of ["arm1", "arm2"]) { const a = s.build.length; C.add(s, "strut", { p: 0, k }, "L"); C.add(s, "joint", { p: a, k: "end" }, "L"); C.add(s, "strut", { p: a + 1, k: "end" }, "M"); gun({ p: a + 2, k: "end" }, k === "arm1" ? "blade" : "barrel", "M"); }
    if (!bare) { const n = s.build.length; C.add(s, "flywheel", { p: 0, k: "back1" }, X); C.add(s, "barrel", { p: n, k: "end" }, X); } /* ?bare=1 leaves the figure uncluttered */
    if (stage >= 5) C.add(s, "head", { p: 0, k: "neck" }, "XL");
    s.build.forEach((m) => { if (m.id === "joint") m.lvl = 60; });
  } else if (shape === "strider") { // like the render: a long spine of two flywheel hubs with a coil between, a lance out the front, spider legs on both hubs, arm chains ending in sabres
    const X = bare ? "L" : "XL", leg = (hub, k) => { const a = s.build.length; C.add(s, "strut", { p: hub, k }, X); C.add(s, "joint", { p: a, k: "end" }, X); C.add(s, "strut", { p: a + 1, k: "end" }, X); C.add(s, "foot", { p: a + 2, k: "end" }, X); }; /* legs as big as the body, like the render */
    C.add(s, "flywheel", null, X); C.add(s, "coil", { p: 0, k: "end" }, X); C.add(s, "flywheel", { p: 1, k: "end" }, X); C.add(s, "blade", { p: 2, k: "end" }, X);
    for (const k of ["leg1", "leg2"]) { leg(0, k); leg(2, k); }
    for (const k of ["near", "far"]) { const a = s.build.length; C.add(s, "strut", { p: 0, k }, "L"); C.add(s, "joint", { p: a, k: "end" }, "L"); C.add(s, "strut", { p: a + 1, k: "end" }, "M"); gun({ p: a + 2, k: "end" }, "blade", "M"); }
    { const a = s.build.length; C.add(s, "strut", { p: 2, k: "near" }, "L"); C.add(s, "joint", { p: a, k: "end" }, "L"); C.add(s, "strut", { p: a + 1, k: "end" }, "M"); gun({ p: a + 2, k: "end" }, "barrel", "M"); } // the tail: a limb off the rear body ending in a barrel
    s.build.forEach((m) => { if (m.id === "joint") m.lvl = 60; });
  } else if (shape === "boom") {
    C.add(s, "deck", null, "XL");
    for (let i = 0; i < 4; i++) { C.add(s, "strut", null, "L"); C.add(s, "joint", null, "L"); C.add(s, "foot", null, "L"); }
    for (const k of ["side1", "side2"]) { const a = s.build.length; C.add(s, "strut", { p: 0, k }, "L"); C.add(s, "strut", { p: a, k: "end" }, "L"); gun({ p: a + 1, k: "end" }, k === "side1" ? "blade" : "barrel", "L"); }
    C.add(s, "torso", { p: 0, k: "mount1" }, "XL");
    s.build.forEach((m) => { if (m.id === "joint") m.lvl = 60; });
  } else if (stage >= 4) { // stage 4: a torso on the deck with two arms, each ending in a weapon, and a gun on another mount
    C.add(s, "deck", null, "XL");
    for (let i = 0; i < 4; i++) { C.add(s, "strut", null, "L"); C.add(s, "joint", null, "L"); C.add(s, "foot", null, "L"); }
    C.add(s, "torso", { p: 0, k: "mount1" }, "XL");
    const t = s.build.length - 1;
    for (const k of ["arm1", "arm2"]) {
      const a = s.build.length; C.add(s, "strut", { p: t, k }, "L"); C.add(s, "joint", { p: a, k: "end" }, "L"); C.add(s, "strut", { p: a + 1, k: "end" }, "M");
      gun({ p: a + 2, k: "end" }, k === "arm1" ? "blade" : "barrel", "M");
    }
    for (const k of ["mount2", "mount3"]) { const n = s.build.length; const X = bare ? "L" : "XL"; C.add(s, "flywheel", { p: 0, k }, X); C.add(s, k === "mount2" ? "barrel" : "blade", { p: n, k: "end" }, X); }
    if (stage >= 5) C.add(s, "head", { p: t, k: "neck" }, "XL"); // stage 5: a head on the neck
    s.build.forEach((m) => { if (m.id === "joint") m.lvl = 60; });
  } else if (stage >= 3) { // stage 3 as in the render: the deck on four leg chains, one long gun spine on top
    C.add(s, "deck", null, "XL");
    for (let i = 0; i < 4; i++) { C.add(s, "strut", null, "L"); C.add(s, "joint", null, "L"); C.add(s, "strut", null, "L"); C.add(s, "foot", null, "L"); }
    const X = bare ? "L" : "XL", a = s.build.length;
    C.add(s, "flywheel", { p: 0, k: "mount1" }, X); C.add(s, "coil", { p: a, k: "end" }, X); C.add(s, "flywheel", { p: a + 1, k: "end" }, X); C.add(s, "barrel", { p: a + 2, k: "end" }, X);
    s.build.forEach((m) => { if (m.id === "joint") m.lvl = 60; });
  } else if (stage >= 2) {
    C.add(s, "deck", null, "XL"); C.add(s, "ring", { p: 0, k: "mount1" }, "L"); C.add(s, "ring", { p: 0, k: "mount2" }, "L");
    for (let i = 0; i < 4; i++) C.add(s, "strut", null, "L"); for (let i = 0; i < 4; i++) C.add(s, "foot", null, "L");
    gun({ p: 1, k: "end" }, "blade"); gun({ p: 2, k: "end" }, "barrel"); gun({ p: 0, k: "mount3" }, "barrel");
  } else {
    C.add(s, "ring", null, "L"); for (let i = 0; i < 3; i++) C.add(s, "strut"); for (let i = 0; i < 3; i++) C.add(s, "foot");
    gun({ p: 0, k: "end" }, "blade");
  }
  if (!bare) for (const id of ["capacitor", "lens", "coil", "ratchet", "capacitor", "lens"]) C.add(s, id);
}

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
    <div class="row"><button class="btn" id="tApply">Apply</button><button class="btn" id="tUnlock" title="Every prestige node at its top rank, hybrids, every module size and the frame parts included">Unlock everything</button><button class="btn" id="tRich" title="10^600 scrap and build points to spare">Free scrap and points</button></div>
    <div class="row"><button class="btn" id="tPat">+20 Patents</button><button class="btn" id="tAttune" title="Every module at Mk V and attuned, ready to evolve">Ready to evolve</button><button class="btn" id="tMastery" title="Every type at mastery 5">Mastery 5 for all</button><button class="btn" id="tEvo" title="Evolve (or un-evolve) every module that has an evolution">Toggle evolved</button></div>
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
  const setLevels = (lvl) => { for (const m of s.build.filter(C.levels)) { m.lvl = lvl; m.ms = C.milestonesOpen(lvl); } }; // every milestone its level allows, so the Mark shows
  const setOc = (n) => { for (const m of s.build) { if (n > 0) s.oc[m.id] = n; else delete s.oc[m.id]; s.ocSeen[C.ocFamily(m.id)] = true; } };
  const setWave = (w) => { s.wave = Math.max(1, w | 0); s.best = Math.max(s.best, s.wave); s.bossBest = Math.max(s.bossBest || 0, s.wave); };
  const unlock = () => { for (const [k, n] of Object.entries(C.TREE)) s.perks[k] = n.max === 99 ? Math.max(s.perks[k] || 0, 10) : n.max; s.marks = Math.max(s.marks, 1e6); s.marksEver = Math.max(s.marksEver || 0, 1e6); s.allStages = true; };
  const rich = () => { s.scrap = s.scrap.max(C.Big.fromLog(600)); s.points = Math.max(s.points, 999); };
  const done = () => { restat(); save(); fill(); };
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.stage) {
      const S = STAGES[b.dataset.stage];
      if (b.dataset.stage === "fresh") { Object.assign(s, C.newState()); toBench(); done(); return; }
      unlock(); rich();
      Object.assign(s, { closes: 0, patentsEver: 0, patents: {}, patentBank: 0, patrons: {}, patronSpent: 0, pacts: {}, mastery: {} }, S.ws ? JSON.parse(JSON.stringify(S.ws)) : {});
      if (S.frame) frameBuild(s, S.frame, S.shape);
      else if (!s.build.length || C.hasFrame(s.build)) { s.build = []; s.points = 999; for (const id of STARTER) C.add(s, id); }
      setLevels(S.lvl); setOc(S.oc); s.grade = s.peak = S.grade; s.scrap = s.scrap.max(C.Big.of(S.scrap)); setWave(S.wave); s.wave = S.wave;
      if (S.ws?.patrons?.ottilie && !s.rack[0]?.dmg) { const st = C.stats(s); s.rack.unshift({ name: "Test echo", kind: "Sword", parts: [], grade: s.grade, best: s.wave, at: Date.now(), dmg: st.dmg * 0.6, dmgExp: st.dmgExp, rate: st.rate, crit: st.crit, critX: st.critX }); }
      toFight(); done(); return;
    }
    if (b.id === "tPat") { s.patentBank += 20; done(); }
    if (b.id === "tAttune") { for (const m of s.build) if (C.EVOLVE[m.id]) { m.lvl = Math.max(m.lvl, C.EVOLVE_AT); m.ms = Math.max(m.ms || 0, C.milestonesOpen(m.lvl)); m.att = Math.max(m.att || 0, C.attuneNeed(s, m.id)); } done(); }
    if (b.id === "tMastery") { for (const id in C.EVOLVE) s.mastery[id] = Math.max(s.mastery[id] || 0, C.masteryNeed(5)); done(); }
    if (b.id === "tApply") { setWave(+$("tWave").value); s.grade = Math.max(0, +$("tGrade").value | 0); s.peak = Math.max(s.peak, s.grade); setLevels(Math.max(0, +$("tLvl").value | 0)); setOc(Math.max(0, +$("tOc").value | 0)); if (s.phase === "fight") toFight(); done(); }
    if (b.id === "tEvo") { const on = !s.build.some((m) => m.evo); for (const m of s.build) if (C.EVOLVE[m.id]) m.evo = on; done(); }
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
