// Food log (1.22): the Food screen (#/food/YYYY-MM-DD), its sheets, the Day screen's Food card and Settings → Food log
// (#/settings/food). Off until switched on. All text you type is shown with textContent (h() never sets innerHTML).
// The logic lives in js/food.js; this file only draws it.
import { h, icon, toast, sheet, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import {
  readQuickAdd, SERVINGS, FOOD_LIMITS, dayTotals, entryTotals, quickEntry, mealEntry, mealFromEntry, mealTotals, normalizeLine,
  scaleLine, lineFromIngredient, ingredientFromLine, sumLines, searchFood, duplicateMeal, proteinLeft, lineText, newId,
  normalizeIngredient, readNum, foodRows, FOOD_CSV_HEADER, kcalFromMacros,
} from '../food.js';
import { csvField } from '../csv.js';
import { todayISO, addDays, formatDayTitle, relativeDay, isValidISODate } from '../dates.js';

const int = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const g = (n) => `${one.format(n ?? 0)} g`;
const kcalText = (n) => `${int.format(n ?? 0)} kcal`;
const po = () => store.foodSettings().proteinOnly;

/** "420 kcal · 32 g protein" (protein only: "32 g protein"). */
export function totalsText(t, proteinOnly = po()) {
  return [proteinOnly ? null : (t.kcal == null ? null : kcalText(t.kcal)), t.protein != null ? `${g(t.protein)} protein` : null].filter(Boolean).join(' · ') || 'No numbers';
}

/** The Day screen's compact card: "1,420 / 2,150 kcal, protein 98 / 140 g". Nothing when the food log is off. */
export function foodDayCard(date) {
  if (!store.foodOn()) return null;
  const t = dayTotals(store.entriesOn(date));
  const tg = store.foodTargetsNow();
  const kcalPart = po() ? null : `${int.format(t.kcal)}${tg.kcal ? ` / ${int.format(tg.kcal)}` : ''} kcal`;
  const proteinPart = `${kcalPart ? 'protein' : 'Protein'} ${one.format(t.protein)}${tg.protein ? ` / ${int.format(tg.protein.lo)}` : ''} g`;
  return h('a', { class: 'card row-link food-day-card', href: `#/food/${date}`, id: 'food-day-card' },
    icon('bowl'),
    h('span', { class: 'row-text' }, h('strong', {}, 'Food'),
      h('small', { class: 'num', id: 'food-day-sum' }, t.entries ? [kcalPart, proteinPart].filter(Boolean).join(', ') : 'Nothing logged yet. Tap to add.')),
    icon('chevR', 'end'));
}

/**
 * A progress bar with its value as text (never colour alone). For protein, the track runs to the high end of the range
 * and the low end (the target) and high end are marked; the fill and the percent are measured against the low end.
 */
function targetBar({ label, value, unit, lo, hi = lo, id }) {
  const max = Math.max(hi, value, 1);
  const pctOfLo = lo ? Math.round((value / lo) * 100) : null;
  const head = lo
    ? `${unit === 'kcal' ? int.format(value) : one.format(value)} of ${int.format(lo)}${hi !== lo ? `–${int.format(hi)}` : ''} ${unit}`
    : `${unit === 'kcal' ? int.format(value) : one.format(value)} ${unit}`;
  return h('div', { class: 'food-bar', id },
    h('div', { class: 'food-bar-head' }, h('span', {}, label), h('span', { class: 'num' }, head)),
    lo ? h('div', {
      class: 'food-track', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(lo), 'aria-valuenow': String(Math.min(value, lo)),
      'aria-valuetext': `${head}, ${pctOfLo}% of the ${hi !== lo ? 'low end' : 'target'}`,
    },
    h('span', { class: 'food-fill', style: `width:${Math.min(100, (value / max) * 100)}%` }),
    hi !== lo ? h('span', { class: 'food-mark lo', style: `left:${(lo / max) * 100}%`, title: 'Low end' }) : null,
    h('span', { class: 'food-mark hi', style: `left:${Math.min(100, (hi / max) * 100)}%`, title: hi !== lo ? 'High end' : 'Target' })) : null);
}

/** Totals against targets, "Protein left: 42 g" and the floor note. */
export function totalsCard(date) {
  const t = dayTotals(store.entriesOn(date));
  const tg = store.foodTargetsNow();
  const left = proteinLeft(t.protein, tg);
  return h('section', { class: 'card food-totals', id: 'food-totals', 'aria-labelledby': 'food-tot-h' },
    h('h2', { id: 'food-tot-h', class: 'sr-only' }, 'Totals'),
    po() ? null : targetBar({ label: 'Calories', value: t.kcal, unit: 'kcal', lo: tg.kcal, id: 'food-bar-kcal' }),
    targetBar({ label: 'Protein', value: t.protein, unit: 'g', lo: tg.protein?.lo, hi: tg.protein?.hi, id: 'food-bar-protein' }),
    left != null ? h('p', { class: 'food-left', id: 'food-left' }, left > 0 ? `Protein left: ${g(left)}` : 'Protein target reached') : null,
    !tg.kcal && !tg.protein ? h('p', { class: 'fine' }, 'No targets yet. Set them in ', h('a', { href: '#/settings/food' }, 'Settings → Food log'), ', or switch on Nutrition estimates.') : null,
    tg.floorNote ? h('p', { class: 'fine food-floor', id: 'food-floor' }, icon('info'), ' ', tg.floorNote) : null);
}

/** "Thu 24 Dec, today". */
const dayLabel = (date) => `${formatDayTitle(date)}, ${relativeDay(date, todayISO()).toLowerCase()}`;

/** Download the food log as CSV (one row per entry, ingredients as text). */
export function downloadFoodCSV() {
  const rows = [FOOD_CSV_HEADER, ...foodRows(store.state.foodLog, store.state.meals)];
  const text = `${rows.map((r) => r.map(csvField).join(',')).join('\r\n')}\r\n`;
  const file = new File([text], `food-log-${todayISO()}.csv`, { type: 'text/csv' });
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export { dayLabel, int, one, g, kcalText, po };

/** Settings row summary. */
export function foodSummary() {
  const f = store.foodSettings();
  if (!f.enabled) return 'Off';
  return f.proteinOnly ? 'On, protein only' : 'On';
}

/** Settings → Food log (#/settings/food): the master switch, protein only, target overrides, Food CSV. */
export function renderFoodSettings(root) {
  const view = h('div', { class: 'view food-settings-view' });
  root.append(view);
  function draw() {
    const f = store.foodSettings();
    const est = store.nutritionEstimate();
    const tg = store.foodTargetsNow();
    const save = async (patch) => { await store.saveFoodSettings(patch); draw(); };
    const sw = (id, label, sub, checked, onchange) => h('div', { class: 'field-row food-switch' },
      h('label', { for: id }, label, h('small', {}, sub)),
      h('input', { id, type: 'checkbox', class: 'switch', checked, onchange }));
    const override = (id, label, unit, value, placeholder, max) => {
      const input = h('input', {
        id, class: 'food-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: value ?? '', placeholder,
        onchange: async (e) => {
          const v = e.target.value.trim();
          const n = v ? Number(v.replace(',', '.')) : null;
          if (v && !(Number.isFinite(n) && n >= 1 && n <= max)) { e.target.setAttribute('aria-invalid', 'true'); toast(`Enter 1 to ${int.format(max)} ${unit}, or leave it blank.`); return; }
          await save({ [id === 'fs-kcal' ? 'kcal' : 'protein']: n == null ? null : Math.round(n) });
        },
      });
      return h('div', { class: 'field-row' }, h('label', { for: id }, label, h('small', {}, unit)), input);
    };
    view.replaceChildren(
      h('header', { class: 'topbar' },
        h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': 'Back to Settings' }, icon('chevL')),
        h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Food log'))),
      h('p', { class: 'fine' }, icon('lock'), ' Optional. Everything you log stays on this phone.'),
      h('section', { class: 'card' },
        sw('fs-on', 'Food log', 'Log calories and protein, with saved meals', f.enabled, (e) => save({ enabled: e.target.checked })),
        f.enabled ? sw('fs-protein-only', 'Protein only', 'Hide calorie numbers everywhere', f.proteinOnly, (e) => save({ proteinOnly: e.target.checked })) : null),
      f.enabled ? h('section', { class: 'card', 'aria-labelledby': 'fs-t-h' },
        h('h2', { id: 'fs-t-h' }, 'Targets'),
        h('p', { class: 'fine' }, est
          ? `From Settings → Nutrition: about ${int.format(est.calories.target)} kcal and ${est.protein.lo}–${est.protein.hi} g protein a day. Type your own to use it instead, or leave it blank.`
          : 'Type your own targets, or leave them blank. Switch on Nutrition in Settings for estimates.'),
        f.proteinOnly ? null : override('fs-kcal', 'Calories', 'kcal a day', f.kcal, est ? int.format(est.calories.target) : '–', 10000),
        override('fs-protein', 'Protein', 'g a day', f.protein, est ? `${est.protein.lo}–${est.protein.hi}` : '–', 1000),
        tg.floorNote ? h('p', { class: 'fine food-floor', id: 'fs-floor' }, icon('info'), ' ', tg.floorNote) : null,
        h('p', { class: 'fine' }, 'A guide, not a rule: some days are higher, some lower, and the weekly pattern matters more. If you have a health condition, check with a doctor before changing how you eat.')) : null,
      f.enabled ? h('section', { class: 'card', 'aria-labelledby': 'fs-x-h' },
        h('h2', { id: 'fs-x-h' }, 'Your food data'),
        h('p', { class: 'fine' }, 'Saved meals, ingredients and every entry are in the JSON backup (Settings → Backup). This file is one row per entry, for a spreadsheet.'),
        h('button', { class: 'btn block', type: 'button', id: 'fs-csv', onclick: () => { downloadFoodCSV(); toast('Food CSV downloaded'); } }, icon('csv'), 'Export food as CSV'),
        h('a', { class: 'btn block subtle', href: `#/food/${todayISO()}`, id: 'fs-open' }, icon('bowl'), 'Open today’s food')) : null);
  }
  draw();
  return undefined;
}
