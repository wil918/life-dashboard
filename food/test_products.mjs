// node food/test_products.mjs
import assert from "node:assert/strict";
import { barcode, parseProduct, looksOff, createProducts, food } from "./products.js";

const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);
const memory = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

{ // only whole barcodes with a right check digit
  assert.equal(barcode("5449000000996"), "5449000000996");
  assert.equal(barcode("5449 0000-00996"), "5449000000996");
  for (const bad of ["5449000000997", "544900000099", "abc", "", null]) assert.equal(barcode(bad), "");
  assert.equal(barcode("96385074"), "96385074"); // EAN-8
  assert.equal(barcode("036000291452"), "036000291452"); // UPC-A
}
{ // per 100 g becomes per gram, the brand goes in front once
  const { food: f } = parseProduct("1", { product_name: "Greek Style Yogurt", brands: "Milbona, Lidl", quantity: "500 g", product_quantity: "500", serving_quantity: 150,
    nutriments: { "energy-kcal_100g": 53, proteins_100g: "10", carbohydrates_100g: 3.5, fat_100g: 0 } });
  assert.equal(f.name, "Milbona Greek Style Yogurt");
  assert.deepEqual([f.unit, f.serving, f.pack, f.fibre], ["g", 150, 500, 0]);
  near(f.kcal * 150, 79.5); near(f.protein * 150, 15);
  assert.equal(looksOff(f), false);
}
{ // drinks in ml, with their alcohol units; kJ when there are no kcal
  const { food: f } = parseProduct("2", { product_name: "Lager", quantity: "440 ml", nutriments: { energy_100g: 180, alcohol_100g: 5, carbohydrates_100g: 3.5 } });
  assert.equal(f.unit, "ml"); near(f.kcal * 100, 43.02, 0.01); near(f.units * 440, 2.2);
  assert.equal(parseProduct("2", { product_name: "Tea", quantity: "80 bags, 250g", nutriments: { "energy-kcal_100g": 1 } }).food.unit, "g");
}
{ // the English name, without a company's legal name
  const name = (p) => parseProduct("4", p).name;
  assert.equal(name({ product_name: "Glace", product_name_en: "Ice cream", brands: "Twix" }), "Twix Ice cream");
  assert.equal(name({ product_name: "Coca-Cola Original", brands: "COCA-COLA SERVICES SA/NV" }), "Coca-Cola Original");
}
{ // no calories, or impossible ones: only the name is used
  assert.deepEqual(parseProduct("3", { product_name: "Mystery", nutriments: {} }), { name: "Mystery" });
  assert.equal(parseProduct("3", { product_name: "Typo", nutriments: { "energy-kcal_100g": 2100 } }).food, undefined);
  assert.equal(looksOff(food({ code: "3", name: "x", per100: { kcal: 60, protein: 20, carbs: 50, fat: 10 } })), true);
}
{ // looked up once, then kept; what you entered yourself wins
  const store = memory();
  let calls = 0, answer = () => ({ ok: true, status: 200, json: async () => ({ product: { product_name: "Oats", nutriments: { "energy-kcal_100g": 370 } } }) });
  const p = createProducts("k", store, async () => { calls++; return answer(); });
  assert.equal((await p.lookup("5449000000996")).food.name, "Oats");
  answer = () => { throw new Error("offline"); };
  assert.equal((await createProducts("k", store, async () => answer()).lookup("5449000000996")).state, "found");
  assert.equal(calls, 1);
  assert.equal((await p.lookup("96385074")).state, "offline");
  answer = () => ({ ok: false, status: 404, json: async () => ({ status: 0 }) });
  assert.equal((await p.lookup("96385074")).state, "missing");
  answer = () => ({ ok: false, status: 429, json: async () => ({}) });
  assert.equal((await p.lookup("96385074")).state, "busy");
  p.save(food({ code: "96385074", name: "Mine", per100: { kcal: 100 }, own: true }));
  assert.equal((await p.lookup("96385074")).food.name, "Mine");
}
console.log("ok");
