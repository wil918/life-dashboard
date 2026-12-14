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
// The mech stages, built as in the stage lineup render (screenshots/forge/mech-stages-lineup-01.png, tools/flywheel/turret.py,
// mech_platform.py, mech_legs.py, strider.py, endgame.py): the Endgame numbers, with a frame (all stages open in test mode).
STAGES.mount = { ...STAGES.endgame, frame: 1, shape: "turret" };      // 1: a turret, calf legs under a flywheel laid flat
STAGES.platform = { ...STAGES.endgame, frame: 2, shape: "platform" }; // 2: the hip deck on calf legs, twin turrets
STAGES.legs = { ...STAGES.endgame, wave: 5200, frame: 3, shape: "legs" }; // 3: the same deck on four whole leg chains
STAGES.arms = { ...STAGES.endgame, wave: 10200, frame: 4, shape: "strider" }; // 4: the strider, a spine body on spider legs, sabre arms
STAGES.head = { ...STAGES.endgame, wave: 20200, frame: 5, shape: "biped" }; // 5: the figure
STAGES.gunship = { ...STAGES.endgame, wave: 20200, frame: 5, shape: "gunship" }; // 5: the endgame gunship, every figure part
STAGES.boom = { ...STAGES.endgame, wave: 10200, frame: 4, shape: "boom" }; // a freeform example: a deck with a boom out of each side
const STARTER = ["standard", "blade", "flywheel", "capacitor", "coil", "lens", "ratchet"];
// The example frames. add() logs what doesn't fit, so a preset that drifts from the rules shows in the console.
function frameBuild(s, stage, shape) {
  s.build = []; s.points = 999;
  const bare = new URLSearchParams(location.search).get("bare") === "1"; // ?bare=1: the frame alone (small weapons only), for looking at it
  const add = (id, at, z, v) => { const n = s.build.length; if (!C.add(s, id, at, z)) { console.warn("preset: no room for", id, z, JSON.stringify(at)); return -1; } if (v) s.build[n].v = v; return n; };
  // a weapon line: [id, { socket: id, ... }] modules then a head; fuse: [socket, head] on the head
  const line = (at, z, mods, head, fuse) => {
    let p = null, first = -1;
    for (const [id, sides, mz] of mods) {
      const i = add(id, p == null ? at : { p, k: "end" }, mz || z); if (i < 0) return first; if (first < 0) first = i; p = i;
      if (!bare) for (const [k, sid] of Object.entries(sides || {})) add(sid, { p: i, k }, C.SIZES[z] && z === "XL" ? "L" : z === "L" ? "M" : "S");
    }
    const h = add(head, p == null ? at : { p, k: "end" }, z);
    if (h >= 0 && fuse) add(fuse[1], { p: h, k: fuse[0] }, z === "L" ? "M" : z === "XL" ? "L" : "S");
    return first;
  };
  const chain = (hub, k, parts) => { let p = hub, kk = k; for (const [id, z, v] of parts) { const i = add(id, { p, k: kk }, z, v); if (i < 0) return -1; p = i; kk = "end"; } return p; };
  const gunZ = "M"; // weapons on a frame are drawn at 0.62 of their size, as in the renders
  const turret = (hub, k) => { const r = add("ring", { p: hub, k }, "L"); if (r >= 0) line({ p: r, k: "end" }, gunZ, [["servo"], ["ratchet", { top: "lens" }], ["coil", { near: "capacitor" }]], "rifle"); };
  if (shape === "turret") { // turret.py: knee actuator, calf strut, ankle and foot under a flywheel ring; the gun is a spine M
    const r = add("ring", null, "L");
    for (const k of ["leg1", "leg2", "leg3"]) chain(r, k, [["joint", "L", "knee"], ["strut", "L", "shin"], ["joint", "L", "ankle"], ["foot", "L"]]);
    line({ p: r, k: "end" }, gunZ, [["servo"], ["ratchet"], ["coil", { top: "lens", near: "capacitor", far: "capacitor" }], ["flywheel", { bottom: "capacitor" }], ["coil", { top: "prism", near: "magnet", far: "magnet" }]], "rifle");
  } else if (shape === "platform" || shape === "legs") { // mech_platform.py / mech_legs.py: the pelvis on four legs, a turret each side
    const d = add("deck", null, "XL");
    for (const k of ["leg1", "leg2", "leg3", "leg4"]) chain(d, k, shape === "legs" ? [["strut", "L", "thigh"], ["joint", "L", "knee"], ["strut", "L", "shin"], ["foot", "L"]] : [["joint", "L", "knee"], ["strut", "L", "shin"], ["foot", "L"]]);
    turret(d, "mount1"); turret(d, "mount2");
  } else if (shape === "strider") { // strider.py: the railspear spine is the body, two flywheel hubs carry the legs, arms off the neck coil, a tail off the rear hub
    const Z = "L", H = "XL";
    const p = add("ballast", null, Z); // (the render's side magnets and capacitors don't fit the slots, so only the lens rides along)
    const rear = add("flywheel", { p, k: "end" }, H);
    const c1 = add("coil", { p: rear, k: "end" }, Z); if (!bare) add("lens", { p: c1, k: "top" }, "M");
    const rt = add("ratchet", { p: c1, k: "end" }, Z);
    const front = add("flywheel", { p: rt, k: "end" }, H);
    const neck = add("coil", { p: front, k: "end" }, Z);
    const hd = add("point", { p: neck, k: "end" }, Z); if (hd >= 0) add("barrel", { p: hd, k: "near" }, "M"); // the railspear
    const leg = [["strut", "XL", "thigh"], ["joint", "L", "knee"], ["strut", "L", "shin"], ["foot", "L"]]; // the render's spider legs are as big as the hubs
    chain(rear, "leg1", leg); chain(rear, "leg2", leg); chain(front, "leg3", leg); chain(front, "leg4", leg);
    for (const k of ["near", "far"]) { const e = chain(neck, k, [["joint", Z, "shoulder"], ["strut", Z, "uarm"], ["joint", Z, "elbow"], ["strut", "M", "farm"]]); if (e >= 0) line({ p: e, k: "end" }, "S", [], "sabre"); }
    const t = chain(rear, "top", [["strut", Z, "uarm"], ["joint", Z, "knee"], ["strut", "M", "farm"]]); if (t >= 0) line({ p: t, k: "end" }, "S", [["flywheel"]], "barrel"); // the tail, a sting ending in a barrel
  } else if (shape === "biped") { // the figure (mech11 / the lineup's fifth): pelvis, waist, chest, head; hip, thigh, knee, shin, ankle, foot; shoulder, upper arm, elbow, forearm, wrist; each at the figure's own size
    const d = add("deck", null, "XL");
    for (const k of ["hip1", "hip2"]) chain(d, k, [["joint", "L", "hip"], ["strut", "L", "thigh"], ["joint", "L", "knee"], ["strut", "L", "shin"], ["joint", "L", "ankle"], ["foot", "L"]]);
    const t = add("torso", { p: d, k: "waist" }, "XL");
    for (const k of ["arm1", "arm2"]) { const e = chain(t, k, [["joint", "M", "shoulder"], ["strut", "M", "uarm"], ["joint", "M", "elbow"], ["strut", "M", "farm"], ["joint", "M", "wrist"]]); if (e >= 0 && k === "arm1" && !bare) line({ p: e, k: "end" }, "S", [["flywheel"]], "rifle"); /* a small gun in the hand, to the figure's scale */ }
    if (stage >= 5) add("head", { p: t, k: "neck" }, "L");
  } else if (shape === "gunship") { // endgame.py: hips on two bird legs, the torso over them, rifle arms, a sabre pair off the hips, a laser out of the back, the head on the neck
    const d = add("deck", null, "XL");
    for (const k of ["leg1", "leg2"]) chain(d, k, [["strut", "L", "thigh"], ["joint", "L", "knee"], ["strut", "L", "shin"], ["foot", "L"]]);
    const t = add("torso", { p: d, k: "mount3" }, "XL");
    for (const k of ["arm1", "arm2"]) { const e = chain(t, k, [["joint", "L", "shoulder"], ["strut", "L", "uarm"], ["joint", "L", "elbow"], ["strut", "M", "farm"]]); if (e >= 0) line({ p: e, k: "end" }, gunZ, [["flywheel"], ["coil"]], "rifle"); }
    for (const k of ["side1", "side2"]) { const e = chain(d, k, [["strut", "L", "farm"]]); if (e >= 0) line({ p: e, k: "end" }, "M", [], "sabre"); }
    line({ p: d, k: "mount4" }, "L", [["coil", { near: "magnet", far: "magnet" }], ["ratchet"], ["coil", { near: "lens", far: "lens" }]], "blade", ["field", "barrel"]); // the laser
    add("head", { p: t, k: "neck" }, "XL");
  } else if (shape === "boom") {
    const d = add("deck", null, "XL");
    for (const k of ["leg1", "leg2", "leg3", "leg4"]) chain(d, k, [["strut", "L", "thigh"], ["joint", "L", "knee"], ["foot", "L"]]);
    for (const k of ["side1", "side2"]) { const e = chain(d, k, [["strut", "L", "uarm"], ["strut", "L", "farm"]]); if (e >= 0) line({ p: e, k: "end" }, "L", [["flywheel"]], k === "side1" ? "blade" : "barrel"); }
    add("torso", { p: d, k: "mount1" }, "XL");
  }
  s.build.forEach((m) => { if (m.id === "joint") m.lvl = 60; });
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
