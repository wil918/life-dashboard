// Run: node stocks/test_dca.js
const assert = require("assert");
const { sharesToReach, afterBuying } = require("./dca.js");

// The user's example: 6 at 150, now 140, want to be even at 145 -> buy 6 more.
let r = sharesToReach({ qty: 6, avg: 150, buyAt: 140, target: 145 });
assert.strictEqual(r.kind, "ok"); assert.strictEqual(r.shares, 6); assert.strictEqual(r.spend, 840); assert.strictEqual(r.newAvg, 145);

// Not a whole number: round up, and the new average lands at or below the target.
r = sharesToReach({ qty: 10, avg: 100, buyAt: 80, target: 93 });
assert.ok(Math.abs(r.exact - 70 / 13) < 1e-9); assert.strictEqual(r.shares, 6); assert.ok(r.newAvg <= 93);

assert.strictEqual(sharesToReach({ qty: 6, avg: 150, buyAt: 140, target: 150 }).kind, "already");
assert.strictEqual(sharesToReach({ qty: 6, avg: 150, buyAt: 140, target: 140 }).kind, "impossible");
assert.strictEqual(sharesToReach({ qty: 6, avg: 150, buyAt: 140, target: 120 }).kind, "impossible");
assert.strictEqual(sharesToReach({ qty: 0, avg: 150, buyAt: 140, target: 145 }).kind, "invalid");

const a = afterBuying({ qty: 6, avg: 150, buyAt: 140, extra: 4 });
assert.strictEqual(a.newAvg, 146); assert.strictEqual(a.spend, 560);
console.log("dca: all tests passed");
