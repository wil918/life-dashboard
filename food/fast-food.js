// UK fast food for "something else": single items, and orders that fit a lean bulk.
//
// Sources, per portion (update the numbers here when the menus change):
//   McDonald's  mcdonalds.com/gb product pages, Dec 2026 (from the Food project's extras file)
//   KFC         "Allergen & nutrition information, November 2026", brand-uk.assets.kfc.co.uk/nutrition-allergens.pdf
//               (KFC doesn't publish fibre; items only sold in Ireland are left out)
//   Taco Bell   its UK nutrition table, nutritionix.com/taco-bell-uk, read 2026-12-22 (undated)

const it = (name, kcal, protein, carbs, fat, fibre = 0) => ({ name, kcal, protein, carbs, fat, fibre });
export const FAST_FOOD = {
  "McDonald's UK": [
    it("Big Tasty", 568, 31, 35, 33, 2.3), it("Big Arch", 1057, 57, 54, 67, 4), it("Big Mac", 509, 27, 41, 25, 3.4),
    it("Double Quarter Pounder with Cheese", 749, 50, 36, 44, 2.5), it("Quarter Pounder with Cheese", 514, 31, 36, 27, 2.3),
    it("Double Cheeseburger", 452, 27, 31, 24, 2.2), it("Cheeseburger", 303, 16, 30, 13, 2.1), it("Hamburger", 255, 13, 29, 9.2, 2.1),
    it("McCrispy", 484, 26, 53, 18, 3.7), it("Spicy McCrispy", 486, 26, 53, 18, 3.6), it("McChicken Sandwich", 371, 17, 41, 15, 2.7),
    it("Mayo Chicken", 282, 12, 36, 9.4, 2.1), it("Filet-O-Fish", 316, 14, 36, 13, 2.2), it("Vegan McPlant", 426, 19, 40, 20, 4.2),
    it("Chicken Selects, 3 pieces", 336, 23, 22, 17, 1.4), it("Chicken Selects, 5 pieces", 560, 39, 36, 28, 2.3),
    it("Chicken McNuggets, 6", 261, 15, 21, 13, 1.4), it("Chicken McNuggets, 9", 391, 22, 31, 19, 2),
    it("Tikka Chicken One Crispy wrap", 455, 21, 50, 18, 4.8), it("Sweet Chilli Chicken One Crispy wrap", 453, 21, 53, 16, 4.7),
    it("Snack Wrap", 282, 11, 31, 12, 3.3), it("Crispy Chicken Salad", 355, 21, 24, 18, 3.5),
    it("Medium fries", 337, 3.3, 42, 17, 3.6), it("Shaker side salad", 58, 1.2, 3.8, 4, 1.2), it("Carrot sticks", 34, 0.5, 6.2, 0.2, 2.4),
    it("Pineapple stick", 40, 0.4, 8.9, 0.1, 1), it("Coca-Cola, medium", 170, 0, 42, 0), it("Diet Coke or Coke Zero, medium", 1, 0, 0, 0),
    it("Chocolate milkshake, medium", 364, 11, 61, 7.8, 2.1), it("Semi-skimmed milk 250ml", 122, 8.3, 12, 3.7),
  ],
  "KFC UK": [
    it("Original Recipe Chicken piece", 241, 22, 8.6, 13), it("Chicken tender", 125, 13.1, 5.8, 5.4), it("Hot Wing", 91, 4.9, 3.8, 6.2),
    it("Fillet Burger", 463, 28.8, 43, 18.7), it("Zinger Burger", 468, 23, 43, 22), it("Fillet Tower Burger", 604, 32.1, 55.5, 27),
    it("BBQ Fillet Stacker Burger", 814, 56.6, 59.2, 37.9), it("Zinger Stacker Burger", 813, 45.1, 60.9, 42.3), it("Mini Burger", 277, 18, 28, 10),
    it("BBQ Mini Wrap", 294, 17.6, 30.9, 10.8), it("Flamin' Mini Wrap", 325, 17.6, 28.5, 15.3),
    it("Kentucky Mayo Twister", 520, 28.4, 46.1, 24), it("Sweet Chilli Twister", 492, 28.7, 53.1, 17.6), it("Smokey BBQ Twister", 482, 28.7, 51.2, 17.4),
    it("Supercharger Twister", 548, 29.1, 47.8, 26), it("Original Ranch Rice Bowl", 558, 28.8, 62.8, 19.7), it("Zinger Ranch Rice Bowl", 543, 23, 61.6, 21.3),
    it("Popcorn Chicken, regular", 307, 18, 18, 18), it("Popcorn Chicken, large", 478, 28, 28, 28),
    it("KFC fries, regular", 261, 3.1, 38, 9.8), it("KFC fries, large", 372, 4.4, 54, 14), it("Corn Cobette", 57, 2.2, 8.1, 1.3),
    it("BBQ Beans, regular", 93, 4.7, 15.1, 0.6), it("BBQ Beans, large", 199, 10, 32, 1.4), it("Creamy Mash, regular", 124, 2.4, 20, 3.4),
    it("Cajun Dirty Rice", 217, 3.8, 43, 2.6), it("Side Salad", 56, 0.8, 4.7, 3.6), it("Coleslaw, regular", 150, 1.1, 6.1, 13), it("Gravy, regular", 73, 1.7, 8.4, 3.5),
  ],
  "Taco Bell UK": [
    it("Quesadilla, Double Grilled Chicken", 559, 34, 46, 26, 2.4), it("Quesadilla, Grilled Chicken", 514, 26, 45, 25, 2), it("Quesadilla, Beef", 535, 24, 45, 28, 1.6),
    it("Quesadilla, Double Beef", 601, 31, 47, 32, 1.7), it("Baby Quesadilla", 185, 9.7, 19, 7.8, 0.9),
    it("Soft Taco, Grilled Chicken", 165, 13, 18, 4.6, 1.2), it("Soft Taco, Beef", 185, 11, 18, 7.6, 0.9), it("Soft Taco Supreme, Grilled Chicken", 201, 13, 19, 7.7, 1.4),
    it("Crunchy Taco, Grilled Chicken", 155, 11, 12, 7.2, 1.8), it("Crunchy Taco, Beef", 176, 9.5, 12, 10, 1.4), it("Crunchy Taco Supreme, Beef", 212, 10, 13, 13, 1.6),
    it("Crispy Chicken Soft Taco", 324, 12, 27, 19, 1.6), it("Crunchwrap Supreme, Grilled Chicken", 509, 18, 63, 20, 3.3), it("Crunchwrap Supreme, Beef", 529, 16, 63, 23, 3),
    it("Volcano Burrito, Grilled Chicken", 654, 19, 67, 35, 3.6), it("Volcano Burrito, Beef", 675, 17, 67, 38, 3.3), it("Crispy Chicken Burrito", 582, 24, 62, 27, 3.8),
    it("Beefy Melt Burrito", 601, 22, 68, 27, 3.4), it("7-Layer Burrito", 458, 15, 61, 16, 10), it("Spicy Chicken Cravings Burrito", 294, 15, 40, 8, 1.9),
    it("Nachos Bell Grande", 655, 16, 65, 37, 8.6), it("Seasoned Fries, regular", 261, 4.3, 40, 10, 4.2), it("Black Beans", 83, 5.8, 6.5, 1.3, 11),
    it("Seasoned Rice", 160, 3, 31, 3.1, 2.2), it("Cinnamon Twists", 172, 1.7, 24, 7.9),
  ],
};

// Orders with the most protein for a meal's worth of calories, from a search over every
// combination above (550-950 kcal, near 800 kcal and 60 g protein, fat about 30 g), kept to
// what a person would order. The picker ranks them against the meal they replace.
const ORDERS = {
  "McDonald's UK": [
    [["Chicken Selects, 5 pieces", 1], ["Semi-skimmed milk 250ml", 2]],
    [["Chicken Selects, 5 pieces", 1], ["Semi-skimmed milk 250ml", 1]],
    [["Chicken Selects, 3 pieces", 1], ["Hamburger", 1], ["Semi-skimmed milk 250ml", 1]],
    [["McCrispy", 1], ["Chicken Selects, 3 pieces", 1]],
    [["McCrispy", 1], ["Semi-skimmed milk 250ml", 1]],
  ],
  "KFC UK": [
    [["Chicken tender", 4], ["BBQ Beans, regular", 2], ["Corn Cobette", 1]],
    [["Fillet Burger", 1], ["Chicken tender", 2], ["BBQ Beans, regular", 1]],
    [["Sweet Chilli Twister", 1], ["Chicken tender", 2]],
    [["Original Recipe Chicken piece", 2], ["BBQ Beans, regular", 1], ["Corn Cobette", 1]],
    [["Chicken tender", 3], ["BBQ Beans, regular", 1], ["Corn Cobette", 1]],
  ],
  "Taco Bell UK": [
    [["Soft Taco, Grilled Chicken", 3], ["Crunchy Taco, Grilled Chicken", 2]],
    [["Soft Taco, Grilled Chicken", 4], ["Black Beans", 1]],
    [["Quesadilla, Double Grilled Chicken", 1], ["Soft Taco, Grilled Chicken", 1]],
    [["Quesadilla, Double Grilled Chicken", 1], ["Black Beans", 1]],
    [["Soft Taco, Grilled Chicken", 3], ["Black Beans", 1]],
  ],
};

/** Every item, for the picker's search: [{name, group, kcal, ...}]. */
export const fastFoodItems = () => Object.entries(FAST_FOOD).flatMap(([group, list]) => list.map((x) => ({ ...x, group })));

/** The orders, each with its items and their total: [{name, group, of: [item with n], kcal, ...}]. */
export function fastFoodOrders() {
  return Object.entries(ORDERS).flatMap(([group, list]) => list.map((o) => {
    const of = o.map(([name, n]) => {
      const x = FAST_FOOD[group].find((y) => y.name === name);
      if (!x) throw new Error(`no ${name} at ${group}`);
      return { ...x, n };
    });
    const sum = (k) => Math.round(of.reduce((a, x) => a + x[k] * x.n, 0) * 10) / 10;
    return { group, name: of.map((x) => (x.n > 1 ? `${x.n} × ${x.name}` : x.name)).join(" + "), of, kcal: sum("kcal"), protein: sum("protein"), carbs: sum("carbs"), fat: sum("fat"), fibre: sum("fibre") };
  }));
}
