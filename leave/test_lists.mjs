// node leave/test_lists.mjs
import assert from "node:assert/strict";
import { DEFAULTS, merge, key, alternatives, title, minutesOut, wear, normalise, expireTicks } from "./lists.js";

const A = DEFAULTS.activities;
const texts = (sel, always) => merge(A, sel, always).map((i) => i.text);

assert.equal(key("Water bottles "), "water bottle");
assert.deepEqual(alternatives("Wallet / keycard"), ["wallet", "keycard"]);
assert.deepEqual(alternatives("wallet or keycard"), ["wallet", "keycard"]);
assert.equal(alternatives("Shopping bags"), null);

// one list is itself
assert.deepEqual(texts(["gym"]), ["Straps", "Water bottle", "Earphones"]);
// shops + gym: earphones once, and it's marked for both
const sg = merge(A, ["shops", "gym"]);
assert.deepEqual(sg.map((i) => i.text), ["Shopping bags", "Wallet", "Earphones", "Straps", "Water bottle"]);
assert.deepEqual(sg.find((i) => i.key === "earphone").from, ["shops", "gym"]);
// laundry on its own keeps the either/or
assert.deepEqual(texts(["laundry"]), ["Laundry", "Washing pod", "Earphones", "Wallet / keycard"]);
// laundry + shops: the wallet covers it
const ls = merge(A, ["laundry", "shops"]);
assert.deepEqual(ls.map((i) => i.text), ["Laundry", "Washing pod", "Earphones", "Shopping bags", "Wallet"]);
assert.deepEqual(ls.find((i) => i.key === "wallet").from, ["shops", "laundry"]);
// laundry + bins: the keycard covers it
assert.deepEqual(texts(["laundry", "bins"]), ["Laundry", "Washing pod", "Earphones", "Keycard", "Bins"]);
// all four
assert.deepEqual(texts(["shops", "gym", "laundry", "bins"]),
  ["Shopping bags", "Wallet", "Earphones", "Straps", "Water bottle", "Laundry", "Washing pod", "Keycard", "Bins"]);
// every-time items come first and are not repeated
assert.deepEqual(texts(["bins"], ["Phone", "keycard"]), ["Phone", "keycard", "Bins"]);
assert.deepEqual(texts([]), []);

assert.equal(title(A, ["shops"]), "Shops");
assert.equal(title(A, ["shops", "gym"]), "Shops + Gym");
assert.equal(title(A, ["shops", "gym", "bins"]), "Shops, Gym + Bins");
assert.equal(minutesOut(A, ["laundry", "bins"]), 15);

const wx = { now: { feels: 4, sky: "Cloudy" }, later: { feels_min: -1, until: "05:00", rain_chance: 20 },
  layers: { count: 4, items: ["thermal base", "T-shirt", "knit", "insulated coat"], extras: ["scarf and gloves"] },
  quick: { count: 3, items: ["T-shirt", "knit", "warm coat"], extras: [] } };
assert.equal(wear(wx, 5).quick, true);
assert.equal(wear(wx, 5).count, 3);
assert.equal(wear(wx, 60).count, 4);
assert.equal(wear({ ...wx, quick: undefined }, 5).count, 4);  // older server without `quick`
assert.equal(wear(null, 5), null);

const st = normalise({ selected: ["gym", "nope"], activities: undefined });
assert.deepEqual(st.selected, ["gym"]);
assert.equal(st.activities.length, 4);
assert.equal(normalise({ activities: [{ id: "x", name: "X", colour: "pink", items: ["a", " "] }] }).activities[0].colour, "grey");
const old = { ...st, ticked: { wallet: true }, tickedAt: 1 };
assert.deepEqual(expireTicks(old, 4 * 3600e3).ticked, {});
assert.deepEqual(expireTicks(old, 3600e3).ticked, { wallet: true });

// the phone is on every list, and older saves get it once
assert.deepEqual(normalise(undefined).always, ["Phone"]);
assert.deepEqual(normalise({ always: [] }).always, ["Phone"]);
assert.deepEqual(normalise({ always: ["phone", "Keys"] }).always, ["phone", "Keys"]);
assert.deepEqual(normalise({ v: 2, always: [] }).always, []);  // removed on purpose stays removed
assert.deepEqual(merge(A, ["gym"], normalise(undefined).always).map((i) => i.text), ["Phone", "Straps", "Water bottle", "Earphones"]);

console.log("leave lists ok");
