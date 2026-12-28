// Starter foods (1.23): a small list of everyday foods so nobody starts from zero. Rounded, typical numbers written
// for this app (not taken from any database), shown as "approximate, edit to match yours".
//
// Each one is laid over your saved foods (food.js foodList): it shows until you edit it (your copy is saved under the
// same id, flagged starter), hide it (your copy flagged hidden), or reset them all (Settings → Food log).
//   Unit foods: numbers for ONE unit ("1 roti = 110 kcal").
//   Weight foods (unit g or ml): numbers for 100 g or 100 ml here, stored per gram; `serving` is the usual amount.

/** [id, name, unit, kcal, protein, serving?] — g/ml rows give kcal and protein per 100. */
const ROWS = [
  ['s-egg', 'Egg (boiled)', 'egg', 78, 6],
  ['s-egg-white', 'Egg white', 'egg white', 17, 3.5],
  ['s-omelette', 'Omelette (2 eggs)', 'omelette', 190, 13],
  ['s-roti', 'Roti', 'roti', 110, 3],
  ['s-paratha', 'Paratha (plain)', 'paratha', 260, 5],
  ['s-aloo-paratha', 'Aloo paratha', 'paratha', 300, 6],
  ['s-rice', 'Cooked rice', 'katori', 195, 4],
  ['s-brown-rice', 'Brown rice (cooked)', 'katori', 165, 4],
  ['s-dal', 'Dal', 'katori', 150, 8],
  ['s-rajma', 'Rajma', 'katori', 200, 9],
  ['s-chole', 'Chole', 'katori', 230, 10],
  ['s-sambar', 'Sambar', 'katori', 110, 5],
  ['s-khichdi', 'Khichdi', 'katori', 200, 7],
  ['s-sabzi', 'Vegetable sabzi (dry)', 'katori', 150, 3],
  ['s-palak-paneer', 'Palak paneer', 'katori', 250, 12],
  ['s-chicken-curry', 'Chicken curry', 'katori', 240, 20],
  ['s-idli', 'Idli', 'idli', 40, 2],
  ['s-dosa', 'Plain dosa', 'dosa', 135, 3],
  ['s-masala-dosa', 'Masala dosa', 'dosa', 300, 6],
  ['s-poha', 'Poha', 'plate', 250, 5],
  ['s-upma', 'Upma', 'plate', 250, 6],
  ['s-chilla', 'Moong dal chilla', 'chilla', 120, 7],
  ['s-sprouts', 'Moong sprouts', 'katori', 80, 6],
  ['s-salad', 'Green salad', 'bowl', 30, 1],
  ['s-bread', 'Bread (white)', 'slice', 70, 2.5],
  ['s-brown-bread', 'Bread (brown)', 'slice', 70, 3],
  ['s-potato', 'Boiled potato', 'potato', 130, 3],
  ['s-sweet-potato', 'Sweet potato (boiled)', 'sweet potato', 100, 2],
  ['s-banana', 'Banana', 'banana', 105, 1],
  ['s-apple', 'Apple', 'apple', 95, 0.5],
  ['s-orange', 'Orange', 'orange', 60, 1],
  ['s-mango', 'Mango (sliced)', 'cup', 100, 1.5],
  ['s-peanut-butter', 'Peanut butter', 'tbsp', 95, 4],
  ['s-ghee', 'Ghee', 'tsp', 45, 0],
  ['s-oil', 'Cooking oil', 'tsp', 40, 0],
  ['s-sugar', 'Sugar', 'tsp', 16, 0],
  ['s-tea', 'Tea with milk and sugar', 'cup', 70, 2],
  ['s-buttermilk', 'Buttermilk (chaas)', 'glass', 50, 3],
  ['s-protein-bar', 'Protein bar', 'bar', 200, 20],
  ['s-whey', 'Whey protein', 'scoop', 120, 24],
  ['s-samosa', 'Samosa', 'samosa', 260, 4],
  ['s-biryani', 'Chicken biryani', 'plate', 500, 25],
  ['s-paneer', 'Paneer', 'g', 265, 18, 100],
  ['s-tofu', 'Tofu (firm)', 'g', 145, 16, 100],
  ['s-soya', 'Soya chunks (dry)', 'g', 345, 52, 30],
  ['s-chicken', 'Chicken breast (cooked)', 'g', 165, 31, 100],
  ['s-fish', 'Fish (cooked)', 'g', 130, 23, 100],
  ['s-curd', 'Curd (dahi)', 'g', 60, 3.5, 100],
  ['s-greek-yogurt', 'Greek yogurt (plain)', 'g', 75, 10, 100],
  ['s-milk', 'Milk (toned)', 'ml', 58, 3.1, 250],
  ['s-oats', 'Oats (dry)', 'g', 380, 13, 40],
  ['s-peanuts', 'Peanuts (roasted)', 'g', 585, 24, 30],
  ['s-almonds', 'Almonds', 'g', 580, 21, 20],
  ['s-chana', 'Roasted chana', 'g', 370, 20, 30],
  ['s-makhana', 'Makhana (roasted)', 'g', 350, 10, 30],
];

const r3 = (n) => Math.round(n * 1000) / 1000;

/** The starter foods as saved-food records (numbers per one unit; per gram or ml for weight foods). */
export const STARTER_FOODS = Object.freeze(ROWS.map(([id, name, unit, kcal, protein, serving]) => Object.freeze(serving
  ? { id, name, unit, kcal: r3(kcal / 100), protein: r3(protein / 100), carbs: null, fat: null, createdAt: 0, starter: true, serving }
  : { id, name, unit, kcal, protein, carbs: null, fat: null, createdAt: 0, starter: true })));

export const STARTER_IDS = new Set(STARTER_FOODS.map((f) => f.id));

/** The table as written (per unit, or per 100 g / 100 ml with the usual serving): for the README and the tests. */
export const STARTER_TABLE = ROWS.map(([id, name, unit, kcal, protein, serving]) => ({ id, name, unit, kcal, protein, serving: serving ?? null }));
