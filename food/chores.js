// Chores the planner fits round the week: water restocks and laundry day. Pure logic, no DOM.
//
// Water: how much you drink a day (more on gym days) against what you can carry. The big
// Saturday shop and the Wednesday top-up take what fits next to the food; when that doesn't
// last, a short water run goes to the nearest store, ideally on the way back from something.
//
// Laundry: every other week. Three trips down to the laundry room (load the washer, move to
// the dryer, collect), lined up with times you're heading out or coming back anyway.

/**
 * Water on sale near you (checked December 2026). Prices are what the stores' sites showed;
 * null where none was found. A pack is `count` bottles of `litres`.
 */
export const WATER_PRODUCTS = [
  { store: "Lidl", name: "Carrick Glen still spring water 2 L", litres: 2, count: 1, price: null },
  { store: "Co-op", name: "Co-op still mineral water 2 L", litres: 2, count: 1, price: 1.1 },
  { store: "Co-op", name: "Co-op still mineral water, sports cap, 6 × 500 ml", litres: 0.5, count: 6, price: 1.95 },
  { store: "Sainsbury's", name: "Sainsbury's British spring water 6 × 2 L", litres: 2, count: 6, price: 3.0 },
  { store: "Sainsbury's", name: "Sainsbury's British spring water 2 L", litres: 2, count: 1, price: null },
];

// how long a water run takes, there and back, by store (Co-op is closest)
export const RUN_MINUTES = { "Co-op": 20, "Sainsbury's": 25, Lidl: 40 };
const STORE_HOURS = { "Co-op": [420, 1320], "Sainsbury's": [360, 1380], Lidl: [480, 1320] };

export const CHORE_DEFAULTS = {
  waterPerDay: 2.0, // litres a day from bottles
  waterGym: 0.5, // extra on a gym day
  carryKg: 12, // the most you want to carry home on foot
  waterStore: "Co-op", // where a water run goes
  waterProduct: null, // a WATER_PRODUCTS name for the runs; null: the store's 2 L bottle
  laundry: true,
  laundryParity: 0, // which weeks are laundry weeks (week number % 2)
  washMin: 50, dryMin: 60, // 40 and 50 minutes, plus 10 each for when it runs over
  laundryTrip: 5, // down and back up
  laundryWait: 40, // how long it can sit once done
  laundryWaitBusy: 15, // ... when the laundry room is busy
  laundryBusy: { weekday: [1020, 1260], weekend: [600, 1080] }, // 17-21 weekdays, 10-18 weekends
  laundryFrom: 480, laundryTo: 1350, // first trip from 8:00, last back by 22:30
  binsPerWeek: 1, // taking the bins down (yours and the kitchen's)
};

const hmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const dow = (d) => ((d % 7) + 7) % 7;

/** Weight of a shopping trip's food in kg (g and ml as written, eggs at 60 g, anything else 100 g). */
export function groceryKg(items) {
  let kg = 0;
  for (const x of items) {
    if (x.have || x.staple) continue;
    const q = Number(x.packs && x.packSize ? x.packs * x.packSize : x.qty) || 0;
    kg += x.unit === "g" || x.unit === "ml" ? q / 1000 : x.unit === "egg" ? q * 0.06 : 0.1;
  }
  return Math.round(kg * 10) / 10;
}

const productFor = (store, name) =>
  WATER_PRODUCTS.find((p) => p.name === name && p.store === store) ||
  WATER_PRODUCTS.find((p) => p.store === store && p.litres === 2 && p.count === 1) ||
  WATER_PRODUCTS.find((p) => p.store === store);

/** Packs of `p` that fit in `kg` (a litre weighs a kilo). */
const packsIn = (p, kg) => Math.max(0, Math.floor(kg / (p.litres * p.count) + 1e-9));

/**
 * The week's water: need per day, what each trip buys, and the extra runs it takes.
 * trips: [{ day, store, kg (food already carried), event }] for the shops already planned.
 * Returns { needs, buys: [{day, store, product, packs, litres, price, run}], litres, cost }.
 */
export function planWater(settings, gymDays, trips, from = 0) {
  const s = { ...CHORE_DEFAULTS, ...settings };
  // days before a late start are off the plan (away, or already sorted)
  const needs = Array.from({ length: 7 }, (_, d) => (d < from ? 0 : s.waterPerDay + (gymDays.includes(d) ? s.waterGym : 0)));
  const buys = [];
  let stock = 0;
  const left = (from, to) => needs.slice(Math.max(0, from), to + 1).reduce((a, b) => a + b, 0);
  const runProduct = productFor(s.waterStore, s.waterProduct);
  // on a late start the shop that day comes before most of the day's drinking: count it a day early
  const at = (t) => (from && t.day === from ? from - 1 : t.day);
  const bday = (d) => (from ? Math.max(from, d) : d);
  for (let d = -1; d < 6; d++) {
    const trip = trips.find((t) => at(t) === d);
    if (trip) {
      const next = trips.filter((t) => at(t) > d).map((t) => at(t))[0] ?? 6;
      const want = left(d + 1, next) - stock;
      const p = productFor(trip.store);
      if (want > 0 && p) {
        const n = Math.min(packsIn(p, s.carryKg - trip.kg), Math.ceil(want / (p.litres * p.count)));
        if (n > 0) { buys.push(buy(bday(d), p, n, false)); stock += n * p.litres * p.count; }
      }
    }
    if (stock < needs[d + 1] - 1e-9 && runProduct) {
      const want = left(d + 1, 6) - stock;
      const n = Math.max(1, Math.min(packsIn(runProduct, s.carryKg), Math.ceil(want / (runProduct.litres * runProduct.count))));
      buys.push(buy(bday(d), runProduct, n, true)); stock += n * runProduct.litres * runProduct.count;
    }
    stock -= needs[d + 1];
  }
  const litres = buys.reduce((a, b) => a + b.litres, 0);
  const cost = buys.every((b) => b.price != null) ? buys.reduce((a, b) => a + b.price, 0) : null;
  return { needs, buys, litres, cost, perWeek: needs.reduce((a, b) => a + b, 0) };
}
function buy(day, p, packs, run) {
  return { day, store: p.store, product: p.name, packs, bottles: packs * p.count, litres: packs * p.count * p.litres, price: p.price == null ? null : Math.round(p.price * packs * 100) / 100, run };
}

/** When you're out of the flat: [{day, start, end}] from the week's events and timetable blocks. */
export function awayTimes(events, blocks, settings) {
  const tr = settings.gymTravel || 0;
  const out = [];
  for (const e of events) {
    if (e.kind === "gym") out.push({ day: e.day, start: e.start - tr, end: e.end + tr });
    else if (["shop", "travel", "work", "uni", "out", "water"].includes(e.kind)) out.push({ day: e.day, start: e.start, end: e.end });
  }
  for (const b of blocks) if (!b.hidden) out.push({ day: b.day, start: b.start, end: b.end });
  // merge touching pieces (travel + lessons + travel is one time out)
  out.sort((a, b) => a.day - b.day || a.start - b.start);
  const m = [];
  for (const x of out) {
    const l = m[m.length - 1];
    if (l && l.day === x.day && x.start <= l.end) l.end = Math.max(l.end, x.end);
    else m.push({ ...x });
  }
  return m;
}

/** A water run fitted to the day: on the way back from something if it can, else early evening. */
export function placeRun(day, minutes, store, taken, away) {
  const [open, close] = STORE_HOURS[store] || [480, 1320];
  const free = (a, b) => a >= open && b <= close && !taken.some((x) => x.day === day && x.start < b && x.end > a);
  for (const a of away.filter((x) => x.day === day).sort((x, y) => y.end - x.end)) {
    if (free(a.end, a.end + minutes)) return { day, start: a.end, end: a.end + minutes, onWay: true };
    if (free(a.start - minutes, a.start)) return { day, start: a.start - minutes, end: a.start, onWay: true };
  }
  for (const want of [1080, 1020, 1140, 960, 1200, 900, 600, 720]) {
    for (let t = want; t < want + 60; t += 15) if (free(t, t + minutes)) return { day, start: t, end: t + minutes, onWay: false };
  }
  return null;
}

/** Is this a laundry week? Every other week, or what was set for this week. */
export function isLaundryWeek(start, week, settings) {
  const s = { ...CHORE_DEFAULTS, ...settings };
  if (week && typeof week.laundry === "boolean") return week.laundry;
  if (!s.laundry) return false;
  return weekNo(start) % 2 === s.laundryParity;
}
export const weekNo = (start) => Math.round(Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) / (7 * 86400000));

/**
 * The laundry trips: load, move to the dryer, collect. Each trip is a few minutes at home;
 * a trip right before you head out or right after you're back costs nothing extra. On a
 * busy week it goes on Sunday, before the work days.
 */
export function planLaundry(settings, busyWeek, taken, away) {
  const s = { ...CHORE_DEFAULTS, ...settings };
  const T = s.laundryTrip;
  const days = busyWeek ? [0] : [0, 1, 2, 3, 4, 5, 6];
  const at = (d, a, b) => taken.some((x) => x.day === d && x.start < b && x.end > a);
  const roomBusy = (d, t) => {
    const [a, b] = dow(d) === 0 || dow(d) === 6 ? s.laundryBusy.weekend : s.laundryBusy.weekday;
    return t >= a && t < b;
  };
  const deps = (d) => away.filter((x) => x.day === d).map((x) => x.start);
  const arrs = (d) => away.filter((x) => x.day === d).map((x) => x.end);
  const fits = (d, t) => !at(d, t, t + T);
  const aligned = (d, t) => deps(d).some((x) => t + T <= x && x - (t + T) <= 10) || arrs(d).some((x) => t >= x && t - x <= 10);
  let best = null;
  for (const d of days) {
    for (let t0 = s.laundryFrom; t0 + T + s.washMin + s.dryMin + 2 * T <= s.laundryTo; t0 += 5) {
      if (!fits(d, t0)) continue;
      const w1 = roomBusy(d, t0 + T + s.washMin) ? s.laundryWaitBusy : s.laundryWait;
      for (let t1 = t0 + T + s.washMin; t1 <= t0 + T + s.washMin + w1; t1 += 5) {
        if (!fits(d, t1)) continue;
        const w2 = roomBusy(d, t1 + T + s.dryMin) ? s.laundryWaitBusy : s.laundryWait;
        for (let t2 = t1 + T + s.dryMin; t2 <= t1 + T + s.dryMin + w2 && t2 + T <= s.laundryTo; t2 += 5) {
          if (!fits(d, t2)) continue;
          const trips = [t0, t1, t2];
          const extra = trips.filter((t) => !aligned(d, t)).length;
          const wait = t1 - (t0 + T + s.washMin) + t2 - (t1 + T + s.dryMin);
          const busy = trips.filter((t) => roomBusy(d, t)).length;
          const score = extra * 10 + wait * 0.1 + busy * 4 + (t2 > 1290 ? 3 : 0) + d * 0.5;
          if (!best || score < best.score) best = { day: d, trips, extra, score };
        }
      }
    }
  }
  if (!best) return null;
  const names = ["Laundry in", "Laundry to dryer", "Laundry out"];
  return {
    day: best.day,
    onWay: 3 - best.extra,
    events: best.trips.map((t, i) => ({ kind: "laundry", day: best.day, start: t, end: t + T, title: names[i], step: i, onWay: aligned(best.day, t) })),
    done: best.trips[2] + T,
    text: `${hmm(best.trips[0])} wash, ${hmm(best.trips[1])} dryer, ${hmm(best.trips[2])} collect`,
  };
}

/**
 * Bins: your own and the kitchen's, a few times a week. A bin trip rides along with a
 * laundry trip that day, or goes on the way out; otherwise a few minutes in the evening.
 * Days are spread out (no two days running when it can help).
 */
export function planBins(settings, taken, away, laundryEvents) {
  const s = { ...CHORE_DEFAULTS, ...settings };
  const n = Math.max(0, Math.min(7, s.binsPerWeek | 0));
  if (!n) return [];
  const T = s.laundryTrip;
  const free = (d, a, b) => a >= s.laundryFrom && b <= s.laundryTo && !taken.some((x) => x.day === d && x.start < b && x.end > a);
  // where each day could take them: a laundry trip (free), on the way out (free), or a trip of its own
  const option = (d) => {
    const l = laundryEvents.find((e) => e.day === d);
    if (l) return { day: d, with: l, cost: 0 };
    const out = away.filter((x) => x.day === d && x.start - T >= s.laundryFrom).sort((x, y) => x.start - y.start);
    for (const a of out) if (free(d, a.start - T, a.start)) return { day: d, start: a.start - T, end: a.start, onWay: true, cost: 1 };
    for (const t of [1200, 1170, 1230, 1140, 1260, 1080]) if (free(d, t, t + T)) return { day: d, start: t, end: t + T, onWay: false, cost: 4 };
    return null;
  };
  const opts = Array.from({ length: 7 }, (_, d) => option(d));
  const days = opts.map((o, d) => (o ? d : -1)).filter((d) => d >= 0);
  let best = null;
  const pick = (from, acc) => {
    if (acc.length === n) {
      let cost = acc.reduce((t, d) => t + opts[d].cost, 0);
      const gaps = acc.map((d, i) => (i ? d - acc[i - 1] : d + 7 - acc[acc.length - 1]));
      cost += gaps.filter((g) => g === 1).length * 3 + (Math.max(...gaps) - Math.min(...gaps)) * 0.5;
      if (!best || cost < best.cost) best = { acc: acc.slice(), cost };
      return;
    }
    for (let i = from; i < days.length; i++) { acc.push(days[i]); pick(i + 1, acc); acc.pop(); }
  };
  pick(0, []);
  if (!best) return [];
  return best.acc.map((d) => opts[d]);
}
