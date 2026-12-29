// Food log (1.22, redesigned in 1.23): shared pieces (number formats, the ring, the CSV) and Settings → Food log
// (#/settings/food). The Food screen is foodday.js, the picker foodpicker.js, the Day card foodcard.js. Off until switched
// on. All text you type is shown with textContent (h() never sets innerHTML). The logic lives in js/food.js.
import { h, icon, toast, confirmDialog } from '../ui.js';
import * as store from '../store.js';
import { foodRows, FOOD_CSV_HEADER } from '../food.js';
import { PACKS, USDA_CREDIT } from '../foodpacks.js';
import { foodCategory, categoryIcon } from '../foodui.js';
import { csvField } from '../csv.js';
import { todayISO, formatDayTitle, relativeDay } from '../dates.js';

const int = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const g = (n) => `${one.format(n ?? 0)} g`;
const kcalText = (n) => `${int.format(n ?? 0)} kcal`;
const po = () => store.foodSettings().proteinOnly;

/** "420 kcal · 32 g protein" (protein only: "32 g protein"). */
export function totalsText(t, proteinOnly = po()) {
  return [proteinOnly ? null : (t.kcal == null ? null : kcalText(t.kcal)), t.protein != null ? `${g(t.protein)} protein` : null].filter(Boolean).join(' · ') || 'No numbers';
}

/**
 * 1.24: every number a food row shows: "180 kcal · P 9 g · C 22 g · F 6.5 g" (a dash for one that isn't known; no kcal
 * in protein-only mode).
 */
export function macroText(t, proteinOnly = po()) {
  // Each number stays with its letter and unit (no-break spaces), so a narrow row wraps only between them.
  const m = (k, v) => `${k}\u00A0${v == null ? '–' : `${one.format(v)}\u00A0g`}`;
  return [proteinOnly ? null : `${int.format(t.kcal ?? 0)}\u00A0kcal`, m('P', t.protein), m('C', t.carbs), m('F', t.fat)].filter(Boolean).join(' · ');
}

/**
 * A ring: how much of a target is eaten, with the number beside it as text (the ring is decoration). 1.24.1: rounded
 * ends; past the target the ring is complete and amber (the words "120 over" beside it say so too, not colour alone).
 * `animate` draws it in once (none under reduced motion).  → <span class="food-ring">
 */
export function ring(frac, { size = 64, stroke = 7, cls = '', over = false, animate = false } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
  const r = (size - stroke) / 2;
  const f = over ? 1 : Math.max(0, Math.min(1, frac ?? 0));
  const svg = mk('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, 'aria-hidden': 'true', focusable: 'false' });
  svg.append(mk('circle', { cx: size / 2, cy: size / 2, r, class: 'ring-track', 'stroke-width': stroke, fill: 'none' }));
  if (f > 0) {
    svg.append(mk('circle', {
      cx: size / 2, cy: size / 2, r, class: `ring-arc${over ? ' over' : ''}${animate ? ' draw' : ''}`, 'stroke-width': stroke, fill: 'none', 'stroke-linecap': f >= 1 ? 'butt' : 'round',
      pathLength: 100, 'stroke-dasharray': f >= 1 ? '100 0' : `${(f * 100).toFixed(2)} 100`, transform: `rotate(-90 ${size / 2} ${size / 2})`,
    }));
  }
  return h('span', { class: `food-ring ${cls}`.trim(), style: `width:${size}px;height:${size}px` }, svg);
}

/** 1.24.1: a food's small rounded icon tile (its category glyph; decoration, the name says what it is). */
export const foodTile = (item) => h('span', { class: 'food-tile-ic', dataset: { cat: foodCategory(item) }, 'aria-hidden': 'true' }, icon(categoryIcon(item)));

/**
 * 1.24.1: macro chips, "4P 28C 12F": each in its macro's colour AND with its letter (so never colour only); one read as
 * words for screen readers. Only the numbers that are known; protein only in protein-only mode.
 */
export function macroChips(t, proteinOnly = po()) {
  const parts = [['p', 'P', 'protein', t.protein], ...(proteinOnly ? [] : [['c', 'C', 'carbs', t.carbs], ['f', 'F', 'fat', t.fat]])].filter(([, , , v]) => v != null);
  if (!parts.length) return null;
  return h('span', { class: 'food-mchips num', role: 'img', 'aria-label': parts.map(([, , name, v]) => `${name} ${one.format(v)} g`).join(', ') },
    parts.map(([k, letter, , v]) => h('span', { class: `food-mchip m-${k}`, 'aria-hidden': 'true' }, `${v > 0 && v < 1 ? one.format(v) : int.format(Math.round(v))}${letter}`)));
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

/** Section label for a time-based default: "Breakfast". */
export { SECTION_LABELS } from '../food.js';

function packState() {
  const { edited, hidden } = store.packChanges();
  if (!hidden && !edited) return 'Pack foods are as they shipped.';
  return [edited ? `${edited} edited` : null, hidden ? `${hidden} hidden` : null].filter(Boolean).join(', ') + '.';
}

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
  let cat = store.catalogNow();
  if (!cat) store.loadPacks().then((c) => { cat = c; if (view.isConnected) draw(); }, () => {});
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
      f.enabled ? h('section', { class: 'card', 'aria-labelledby': 'fs-sf-h', id: 'fs-packs' },
        h('h2', { id: 'fs-sf-h' }, 'Food packs'),
        h('p', { class: 'fine' }, 'Ready-made foods to search and log in two taps. They stay in the app, not in your data: a food is copied into your foods only when you log it, edit it or add it. Turning a pack off takes it out of search; foods already in your foods stay.'),
        PACKS.map((p) => {
          const n = cat?.counts[p.id];
          return sw(`fs-pack-${p.id}`, p.name, `${n ? `${int.format(n)} foods. ` : ''}${p.about}`, !(f.packsOff ?? []).includes(p.id), async (e) => { await store.setPackOn(p.id, e.target.checked); draw(); });
        }),
        h('p', { class: 'fine' }, 'Dishes and starter foods are rounded typical values, approximate: edit any of them to match yours. ', USDA_CREDIT),
        h('p', { class: 'fine', id: 'fs-sf-state' }, packState()),
        store.packChanges().edited || store.packChanges().hidden ? h('button', {
          class: 'btn block', type: 'button', id: 'fs-reset-packs',
          onclick: async () => {
            const ok = await confirmDialog({ title: 'Reset pack foods?', message: 'Every pack food you edited goes back to the pack’s numbers, and hidden ones show again. Your own foods, saved meals and everything you logged stay as they are.', confirmLabel: 'Reset' });
            if (!ok) return;
            await store.resetPackFoods();
            draw();
            toast('Pack foods reset');
          },
        }, icon('reset'), 'Reset pack foods') : null) : null,
      f.enabled ? h('section', { class: 'card', 'aria-labelledby': 'fs-x-h' },
        h('h2', { id: 'fs-x-h' }, 'Your food data'),
        h('p', { class: 'fine' }, 'Saved meals, ingredients and every entry are in the JSON backup (Settings → Backup). This file is one row per entry, for a spreadsheet.'),
        h('button', { class: 'btn block', type: 'button', id: 'fs-csv', onclick: () => { downloadFoodCSV(); toast('Food CSV downloaded'); } }, icon('csv'), 'Export food as CSV'),
        h('a', { class: 'btn block subtle', href: `#/food/${todayISO()}`, id: 'fs-open' }, icon('bowl'), 'Open today’s food')) : null);
  }
  draw();
  return undefined;
}
