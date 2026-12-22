// Scanned products: Open Food Facts' record turned into something the log can add, and a
// copy of every product used, so a pack you've had before needs no connection.
// No DOM: node food/test_products.mjs runs it. Data: openfoodfacts.org, ODbL.

const API = "https://world.openfoodfacts.org/api/v2/product/";
const FIELDS = "product_name,product_name_en,brands,quantity,product_quantity,product_quantity_unit,serving_size,serving_quantity,nutriments";
const KEEP = 400; // products kept on the phone
const pos = (v) => { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) && n >= 0 ? n : null; };
const r5 = (n) => Math.round(n * 1e5) / 1e5;

/** The digits of a shop barcode (EAN-13, EAN-8, UPC-A, GTIN-14) if its check digit is right, else "". */
export function barcode(text) {
  const s = String(text || "").replace(/[\s-]/g, "");
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return "";
  const sum = [...s.slice(0, -1)].reverse().reduce((a, d, i) => a + d * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === +s.at(-1) ? s : "";
}

/** A product from its numbers per 100 g (or ml): kcal and the rest are kept per 1 g, as the log counts them. */
export function food({ code, name, unit = "g", per100, serving = null, pack = null, own = false }) {
  const per = Object.fromEntries(["kcal", "protein", "carbs", "fat", "fibre"].map((k) => [k, r5((pos(per100[k]) || 0) / 100)]));
  const abv = pos(per100.alcohol) || 0; // % by volume, so per 100 ml
  return { code, name: String(name || "").trim().slice(0, 80) || `Barcode ${code}`, unit, ...per, ...(abv > 0.5 ? { units: r5(abv / 1000) } : {}), serving, pack, ...(own ? { own: true } : {}) };
}

/** Open Food Facts' product: { food } when it has calories, else { name } to fill in by hand. */
export function parseProduct(code, p) {
  const n = (p && p.nutriments) || {}, v = (k) => pos(n[`${k}_100g`]);
  const title = String((p && (p.product_name_en || p.product_name)) || "").trim();
  let brand = String((p && p.brands) || "").split(",")[0].trim();
  if (/\b(ltd|limited|plc|company|gmbh|inc|sa|nv|srl)\b/i.test(brand)) brand = ""; // the maker's legal name, not what's on the pack
  const name = brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${title}`.trim() : title;
  const kj = v("energy-kj") ?? v("energy");
  const kcal = v("energy-kcal") ?? (kj == null ? null : kj / 4.184);
  if (kcal == null || kcal > 950) return { name };
  const liquid = /^(ml|cl|l)$/i.test(p.product_quantity_unit || "") || /\d\s*(ml|cl|l|litres?)\b/i.test(p.quantity || "");
  const amount = (x) => { const q = pos(x); return q > 0 && q < 10000 ? q : null; };
  return { name, food: food({ code, name, unit: liquid ? "ml" : "g", serving: amount(p.serving_quantity), pack: amount(p.product_quantity),
    per100: { kcal, protein: v("proteins"), carbs: v("carbohydrates"), fat: v("fat"), fibre: v("fiber"), alcohol: v("alcohol") } }) };
}

/** True when the calories don't follow from the rest, which in a public database usually is a typo. */
export function looksOff(f) {
  const sum = 4 * f.protein + 4 * f.carbs + 9 * f.fat + 2 * f.fibre + (f.units || 0) * 1000 / 100 * 0.789 * 7;
  return Math.abs(sum - f.kcal) > Math.max(0.35, f.kcal * 0.25);
}

/** Products kept in this browser. store: localStorage or anything like it. */
export function createProducts(key, store, get = (...a) => fetch(...a)) {
  let all = {};
  try { all = JSON.parse(store.getItem(key)) || {}; } catch { /* starts empty */ }
  function save(f) {
    all[f.code] = { ...f, at: Date.now() };
    for (const old of Object.values(all).sort((a, b) => b.at - a.at).slice(KEEP)) delete all[old.code];
    try { store.setItem(key, JSON.stringify(all)); } catch { /* full: still usable now */ }
    return all[f.code];
  }
  return {
    save,
    /** { state: "found", food } | { state: "missing", name } | { state: "offline" | "busy" } */
    async lookup(code) {
      if (all[code]) return { state: "found", food: save(all[code]) };
      let r, j;
      try { r = await get(`${API}${code}.json?fields=${FIELDS}`, { signal: AbortSignal.timeout(10000), credentials: "omit", referrerPolicy: "no-referrer" }); } catch { return { state: "offline" }; }
      if (!r.ok && r.status !== 404) return { state: "busy" };
      try { j = await r.json(); } catch { return { state: r.status === 404 ? "missing" : "busy" }; }
      const x = j.product ? parseProduct(code, j.product) : {};
      return x.food ? { state: "found", food: save(x.food) } : { state: "missing", name: x.name || "" };
    },
  };
}
