// Builds the bundled food packs (data/foods/*.json) from the lists in this folder. Run by hand, never by the app:
//
//   node tools/foodpacks/build.mjs --usda <folder of the SR Legacy CSV files> [--csv <file.csv>]
//
// basic.txt   USDA FoodData Central, SR Legacy (April 2018), public domain (CC0 1.0): download
//             https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip and unzip it.
//             Each line names a food and a pattern for its USDA description; the numbers come from USDA (per 100 g).
// indian.txt  Indian dishes, and global.txt American and global dishes: rounded typical values written for VANE.
// --csv       also writes the complete table (every pack, the starter foods included) for review.
//
// No network access and no dependencies: plain Node.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { STARTER_TABLE } from '../../js/starterfoods.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const usda = arg('--usda');
const csvOut = arg('--csv');
if (!usda) { console.error('Give --usda <folder with food.csv and food_nutrient.csv>'); process.exit(1); }

/** RFC 4180 CSV (quoted fields, doubled quotes) → arrays of strings. */
function parseCSV(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const table = (file) => { const [head, ...rows] = parseCSV(readFileSync(join(usda, file), 'utf8')); return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };

const r0 = (n) => Math.round(n);
const r1 = (n) => Math.round(n * 10) / 10;
const lines = (file) => readFileSync(join(here, file), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('# '));

// ---- Basic ingredients (USDA) ----
const NUTRIENTS = { 1008: 'kcal', 1003: 'protein', 1005: 'carbs', 1004: 'fat' };
const foods = new Map(table('food.csv').map((r) => [r.fdc_id, { fdc: Number(r.fdc_id), desc: r.description.replace(/ \((Includes foods for USDA.s Food Distribution Program|includes USDA commodity)\)/i, '').trim() }]));
for (const r of table('food_nutrient.csv')) { const k = NUTRIENTS[r.nutrient_id]; const f = foods.get(r.fdc_id); if (k && f) f[k] = Number(r.amount); }
const all = [...foods.values()].filter((f) => ['kcal', 'protein', 'carbs', 'fat'].every((k) => Number.isFinite(f[k])));

const basic = [];
let misses = 0;
for (const l of lines('basic.txt')) {
  if (l.startsWith('## ')) continue;
  const [name, pattern, serving = '100'] = l.split(' | ').map((s) => s.trim());
  const rx = new RegExp(pattern, 'i');
  const hit = all.filter((f) => rx.test(f.desc)).sort((a, b) => a.desc.length - b.desc.length)[0];
  if (!hit) { console.error(`No USDA food for “${name}”: ${pattern}`); misses++; continue; }
  basic.push([`u-${hit.fdc}`, name, r0(hit.kcal), r1(hit.protein), r1(hit.carbs), r1(hit.fat), Number(serving), hit.fdc]);
}
if (misses) process.exit(1);

// ---- the dish packs (written for VANE) ----
function dishes(file, prefix) {
  return lines(file).filter((l) => !l.startsWith('## ')).map((l) => {
    const [slug, name, unit, kcal, protein, carbs, fat, syn = ''] = l.split('|').map((s) => s.trim());
    const row = [`${prefix}-${slug}`, name, unit, Number(kcal), Number(protein), Number(carbs), Number(fat)];
    return syn ? [...row, syn] : row;
  });
}
const indian = dishes('indian.txt', 'in');
const global = dishes('global.txt', 'gl');

// ---- checks: ids unique, names and units fit, all four numbers, dish numbers add up (4/4/9 within 15%) ----
const ids = new Set(STARTER_TABLE.map((r) => r.id));
for (const r of [...basic, ...indian, ...global]) {
  if (ids.has(r[0])) throw new Error(`Duplicate id ${r[0]}`);
  ids.add(r[0]);
  if (r[1].length > 60) throw new Error(`Name too long: ${r[1]}`);
}
for (const r of [...indian, ...global]) {
  const [id, name, unit, kcal, p, c, f] = r;
  if (unit.length > 20 || ![kcal, p, c, f].every((n) => Number.isFinite(n) && n >= 0)) throw new Error(`Bad row ${id}`);
  const k = 4 * p + 4 * c + 9 * f;
  if (Math.abs(k - kcal) / kcal > 0.15) throw new Error(`${name}: ${kcal} kcal, but the macros make ${Math.round(k)}`);
}

const SOURCE = 'USDA FoodData Central, SR Legacy (April 2018). Public domain (CC0 1.0). https://fdc.nal.usda.gov/';
const write = (file, data) => writeFileSync(join(root, 'data', 'foods', file), `${JSON.stringify(data).replace(/\],\[/g, '],\n[')}\n`);
write('basic.json', { pack: 'basic', format: 1, per: 100, unit: 'g', source: SOURCE, fields: ['id', 'name', 'kcal', 'protein', 'carbs', 'fat', 'serving', 'fdcId'], rows: basic });
const DISH_NOTE = 'Rounded typical values written for VANE (not from any database): approximate, edit to match yours. Numbers are for one regular portion.';
write('indian.json', { pack: 'indian', format: 1, source: DISH_NOTE, presets: [0.75, 1, 1.5], fields: ['id', 'name', 'unit', 'kcal', 'protein', 'carbs', 'fat', 'synonyms'], rows: indian });
write('global.json', { pack: 'global', format: 1, source: DISH_NOTE, presets: [0.75, 1, 1.5], fields: ['id', 'name', 'unit', 'kcal', 'protein', 'carbs', 'fat', 'synonyms'], rows: global });
console.log(`basic ${basic.length}, indian ${indian.length}, global ${global.length}, starter foods ${STARTER_TABLE.length}`);

if (csvOut) {
  const PACK = { basic: 'Basic ingredients', indian: 'Indian', global: 'American and global' };
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const out = [['pack', 'id', 'name', 'unit', 'amount', 'kcal', 'protein g', 'carbs g', 'fat g', 'usual serving', 'source']];
  for (const s of STARTER_TABLE) out.push([PACK[s.pack], s.id, s.name, s.unit, s.serving ? `100 ${s.unit}` : `1 ${s.unit}`, s.kcal, s.protein, s.carbs, s.fat, s.serving ? `${s.serving} ${s.unit}` : '', 'VANE starter food (approximate)']);
  for (const [id, name, kcal, p, c, f, serving, fdc] of basic) out.push([PACK.basic, id, name, 'g', '100 g', kcal, p, c, f, `${serving} g`, `USDA FDC ${fdc}`]);
  for (const [pack, rows] of [['indian', indian], ['global', global]]) for (const [id, name, unit, kcal, p, c, f] of rows) out.push([PACK[pack], id, name, unit, `1 ${unit} (regular)`, kcal, p, c, f, 'Small 0.75, Regular 1, Large 1.5', 'VANE estimate (approximate)']);
  writeFileSync(csvOut, `${out.map((r) => r.map(q).join(',')).join('\r\n')}\r\n`);
  console.log(`CSV: ${out.length - 1} rows → ${csvOut}`);
}
