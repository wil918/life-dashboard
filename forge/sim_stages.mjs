// The stage gate (mech plan): bots that skip a stage's parts stall soon after its mark, and a bot
// that uses them reaches the next mark. Runs sim_full's bots side by side over 30 days (a few minutes).
// node forge/sim_stages.mjs [days]
import { spawn } from "node:child_process";
import { STAGE_AT } from "./core.js";
const DAYS = +process.argv[2] || 30, here = new URL(".", import.meta.url).pathname;
const run = (bot) => new Promise((done) => {
  const p = spawn(process.execPath, [here + "sim_full.mjs", String(DAYS)], { env: { ...process.env, BOT: bot } });
  let out = ""; p.stdout.on("data", (d) => { out += d; });
  p.on("close", () => { const days = [...out.matchAll(/^day (\d+): all-time best (\d+)/gm)].map((m) => [+m[1], +m[2]]); done({ bot, days, best: days.length ? days[days.length - 1][1] : 0 }); });
});
// [bot, the stages whose parts it uses, what it should do]
const BOTS = [["base", 0], ["sizes", 0], ["mount", 1], ["frame", 2], ["legs", 3]];
const res = await Promise.all([...BOTS.map(([b]) => run(b)), run("arms")]);
let pass = true;
for (const [i, [bot, uses]] of BOTS.entries()) {
  const r = res[i], wall = STAGE_AT[uses], next = STAGE_AT[uses + 1];
  const day = (w) => (r.days.find(([, b]) => b >= w) || [])[0];
  const stall = r.best <= wall * 1.2, reach = uses === 0 || r.best >= wall;
  const ok = stall && reach; pass &&= ok;
  console.log(`${bot.padEnd(6)} uses stage ${uses} parts: best ${r.best} (${day(wall) ? `passed ${wall} on day ${day(wall)}` : `never passed ${wall}`}) ${ok ? "ok" : "FAIL"}: should stall within 20% past ${wall}`);
}
const fr = res[BOTS.length], at = (w) => (fr.days.find(([, b]) => b >= w) || [])[0];
const okF = !!at(STAGE_AT[3]); pass &&= okF;
console.log(`arms   uses stage 4 parts: best ${fr.best}, passed ${STAGE_AT[3]} on day ${at(STAGE_AT[3]) ?? "never"}, ${STAGE_AT[4]} on day ${at(STAGE_AT[4]) ?? "never"} ${okF ? "ok" : "FAIL"}: should pass the stage 4 mark (stage 5 has no traits yet, so it runs on)`);

console.log(`\ngate: ${pass ? "pass" : "FAIL"}`);
process.exit(pass ? 0 : 1);
