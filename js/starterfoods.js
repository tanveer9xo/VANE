// Starter foods (1.23): a small list of everyday foods so nobody starts from zero. Rounded, typical numbers written
// for this app (not taken from any database), shown as "approximate, edit to match yours".
//
// 1.24: they are part of the food packs (js/foodpacks.js): each one belongs to a pack (Indian, American and global, or
// Basic ingredients), shows first in it, and goes when that pack is turned off. Like every pack food it is only copied
// into your Foods (under the same id, flagged starter) when you log it, edit it, add it to your foods or hide it.
// 1.24 also gives every one carbs and fat, so all four numbers are there.
//   Unit foods: numbers for ONE unit ("1 roti = 110 kcal").
//   Weight foods (unit g or ml): numbers for 100 g or 100 ml here, stored per gram; `serving` is the usual amount.

/** [id, name, unit, kcal, protein, carbs, fat, pack, serving?] — g/ml rows give their numbers per 100. */
const ROWS = [
  ['s-egg', 'Egg (boiled)', 'egg', 78, 6, 0.6, 5.3, 'basic'],
  ['s-egg-white', 'Egg white', 'egg white', 17, 3.5, 0.2, 0.1, 'basic'],
  ['s-omelette', 'Omelette (2 eggs)', 'omelette', 190, 13, 1.5, 14.5, 'global'],
  ['s-roti', 'Roti', 'roti', 110, 3, 18, 3, 'indian'],
  ['s-paratha', 'Paratha (plain)', 'paratha', 260, 5, 33, 12, 'indian'],
  ['s-aloo-paratha', 'Aloo paratha', 'paratha', 300, 6, 40, 13, 'indian'],
  ['s-rice', 'Cooked rice', 'katori', 195, 4, 43, 0.4, 'indian'],
  ['s-brown-rice', 'Brown rice (cooked)', 'katori', 165, 4, 34, 1.3, 'indian'],
  ['s-dal', 'Dal', 'katori', 150, 8, 20, 4.5, 'indian'],
  ['s-rajma', 'Rajma', 'katori', 200, 9, 28, 6, 'indian'],
  ['s-chole', 'Chole', 'katori', 230, 10, 30, 8, 'indian'],
  ['s-sambar', 'Sambar', 'katori', 110, 5, 15, 3.5, 'indian'],
  ['s-khichdi', 'Khichdi', 'katori', 200, 7, 32, 5, 'indian'],
  ['s-sabzi', 'Vegetable sabzi (dry)', 'katori', 150, 3, 14, 9.5, 'indian'],
  ['s-palak-paneer', 'Palak paneer', 'katori', 250, 12, 9, 19, 'indian'],
  ['s-chicken-curry', 'Chicken curry', 'katori', 240, 20, 8, 14.5, 'indian'],
  ['s-idli', 'Idli', 'idli', 40, 2, 8, 0.2, 'indian'],
  ['s-dosa', 'Plain dosa', 'dosa', 135, 3, 20, 5, 'indian'],
  ['s-masala-dosa', 'Masala dosa', 'dosa', 300, 6, 42, 12, 'indian'],
  ['s-poha', 'Poha', 'plate', 250, 5, 40, 8, 'indian'],
  ['s-upma', 'Upma', 'plate', 250, 6, 36, 9, 'indian'],
  ['s-chilla', 'Moong dal chilla', 'chilla', 120, 7, 15, 3.5, 'indian'],
  ['s-sprouts', 'Moong sprouts', 'katori', 80, 6, 13, 0.4, 'indian'],
  ['s-salad', 'Green salad', 'bowl', 30, 1, 6, 0.2, 'global'],
  ['s-bread', 'Bread (white)', 'slice', 70, 2.5, 13, 0.9, 'basic'],
  ['s-brown-bread', 'Bread (brown)', 'slice', 70, 3, 12, 1, 'basic'],
  ['s-potato', 'Boiled potato', 'potato', 130, 3, 30, 0.2, 'basic'],
  ['s-sweet-potato', 'Sweet potato (boiled)', 'sweet potato', 100, 2, 23, 0.2, 'basic'],
  ['s-banana', 'Banana', 'banana', 105, 1, 27, 0.4, 'basic'],
  ['s-apple', 'Apple', 'apple', 95, 0.5, 25, 0.3, 'basic'],
  ['s-orange', 'Orange', 'orange', 60, 1, 15, 0.2, 'basic'],
  ['s-mango', 'Mango (sliced)', 'cup', 100, 1.5, 25, 0.6, 'basic'],
  ['s-peanut-butter', 'Peanut butter', 'tbsp', 95, 4, 3.5, 8, 'basic'],
  ['s-ghee', 'Ghee', 'tsp', 45, 0, 0, 5, 'basic'],
  ['s-oil', 'Cooking oil', 'tsp', 40, 0, 0, 4.5, 'basic'],
  ['s-sugar', 'Sugar', 'tsp', 16, 0, 4, 0, 'basic'],
  ['s-tea', 'Tea with milk and sugar', 'cup', 70, 2, 10, 2.3, 'indian'],
  ['s-buttermilk', 'Buttermilk (chaas)', 'glass', 50, 3, 5, 2, 'indian'],
  ['s-protein-bar', 'Protein bar', 'bar', 200, 20, 18, 6, 'global'],
  ['s-whey', 'Whey protein', 'scoop', 120, 24, 3, 1.5, 'global'],
  ['s-samosa', 'Samosa', 'samosa', 260, 4, 30, 14, 'indian'],
  ['s-biryani', 'Chicken biryani', 'plate', 500, 25, 60, 17, 'indian'],
  ['s-paneer', 'Paneer', 'g', 265, 18, 1.2, 20.8, 'basic', 100],
  ['s-tofu', 'Tofu (firm)', 'g', 145, 16, 2.8, 8.7, 'basic', 100],
  ['s-soya', 'Soya chunks (dry)', 'g', 345, 52, 33, 0.5, 'basic', 30],
  ['s-chicken', 'Chicken breast (cooked)', 'g', 165, 31, 0, 3.6, 'basic', 100],
  ['s-fish', 'Fish (cooked)', 'g', 130, 23, 0, 4, 'basic', 100],
  ['s-curd', 'Curd (dahi)', 'g', 60, 3.5, 4.7, 3.3, 'basic', 100],
  ['s-greek-yogurt', 'Greek yogurt (plain)', 'g', 75, 10, 3.6, 2, 'basic', 100],
  ['s-milk', 'Milk (toned)', 'ml', 58, 3.1, 4.7, 3, 'basic', 250],
  ['s-oats', 'Oats (dry)', 'g', 380, 13, 67.7, 6.5, 'basic', 40],
  ['s-peanuts', 'Peanuts (roasted)', 'g', 585, 24, 21.5, 49.7, 'basic', 30],
  ['s-almonds', 'Almonds', 'g', 580, 21, 21.6, 49.9, 'basic', 20],
  ['s-chana', 'Roasted chana', 'g', 370, 20, 58, 5.5, 'indian', 30],
  ['s-makhana', 'Makhana (roasted)', 'g', 350, 10, 77, 0.1, 'indian', 30],
];

const r3 = (n) => Math.round(n * 1000) / 1000;

/** The starter foods as saved-food records (numbers per one unit; per gram or ml for weight foods). */
export const STARTER_FOODS = Object.freeze(ROWS.map(([id, name, unit, kcal, protein, carbs, fat, pack, serving]) => Object.freeze(serving
  ? { id, name, unit, kcal: r3(kcal / 100), protein: r3(protein / 100), carbs: r3(carbs / 100), fat: r3(fat / 100), createdAt: 0, starter: true, pack, serving }
  : { id, name, unit, kcal, protein, carbs, fat, createdAt: 0, starter: true, pack })));

export const STARTER_IDS = new Set(STARTER_FOODS.map((f) => f.id));
/** id → pack, so a saved copy of a starter food knows its pack without the catalog loaded. */
export const STARTER_PACK = Object.freeze(Object.fromEntries(ROWS.map((r) => [r[0], r[7]])));

/** The table as written (per unit, or per 100 g / 100 ml with the usual serving): for the README and the tests. */
export const STARTER_TABLE = ROWS.map(([id, name, unit, kcal, protein, carbs, fat, pack, serving]) => ({ id, name, unit, kcal, protein, carbs, fat, pack, serving: serving ?? null }));
