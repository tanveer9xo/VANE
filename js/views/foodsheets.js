// Food log sheets (1.22): quick add / edit an entry, a saved meal (new, edit, or "change for this time" before logging),
// a saved ingredient, servings and a date. Each returns a promise for what was chosen (null = closed).
// Numbers use inputmode=decimal; Enter submits; every user string goes in with textContent (h()).
import { h, icon, toast, sheet } from '../ui.js';
import * as store from '../store.js';
import {
  readQuickAdd, SERVINGS, FOOD_LIMITS, normalizeLine, scaleLine, lineFromIngredient, ingredientFromLine, sumLines,
  readNum, kcalFromMacros, newId, normalizeIngredient, normalizeMeal, mealTotals, SECTIONS, SECTION_LABELS, isWeightUnit, baseQty,
  qtyStep, qtyChoices, qtyText, perText, isPortionFood,
} from '../food.js';
import { searchAll, PACK_SHORT, DISH_PACKS } from '../foodpacks.js';
import { int, one, po } from './food.js';
import { todayISO, isValidISODate } from '../dates.js';

let uidN = 0;
const fid = (p) => `${p}-${++uidN}`;
const shown = (v) => (v == null ? '' : String(v));

/** A labelled numeric field (decimal keypad). */
function numField(label, value, { id = fid('n'), unit = '', required = false, placeholder = '–' } = {}) {
  const input = h('input', {
    id, class: 'food-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', placeholder,
    value: shown(value), 'aria-required': required ? 'true' : null,
  });
  const wrap = h('div', { class: 'food-field' }, h('label', { for: id }, label, unit ? h('span', { class: 'muted' }, ` ${unit}`) : null), input);
  return { wrap, input };
}
function textField(label, value, { id = fid('t'), max = FOOD_LIMITS.name, placeholder = '', required = false } = {}) {
  const input = h('input', { id, class: 'food-text', type: 'text', maxlength: String(max), autocomplete: 'off', enterkeyhint: 'next', placeholder, value: value ?? '', 'aria-required': required ? 'true' : null });
  return { wrap: h('div', { class: 'food-field wide' }, h('label', { for: id }, label), input), input };
}
const flag = (input, bad) => input.setAttribute('aria-invalid', bad ? 'true' : 'false');

/** Servings: 0.5, 1, 1.5, 2 or any other amount. → { wrap, value() } */
function servingsField(initial = 1) {
  let value = initial;
  const id = fid('sv');
  const custom = h('input', {
    id, class: 'food-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Other', 'aria-label': 'Other number of servings',
    value: SERVINGS.includes(initial) ? '' : shown(initial),
    oninput: () => { const n = readNum(custom.value, FOOD_LIMITS.servings, 0.1); if (n) { value = n; paint(); } },
  });
  const btns = SERVINGS.map((n) => h('button', {
    type: 'button', class: 'seg-btn', dataset: { servings: String(n) }, onclick: () => { value = n; custom.value = ''; paint(); },
  }, one.format(n)));
  function paint() { btns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.servings) === value))); }
  paint();
  return {
    wrap: h('div', { class: 'food-field wide' }, h('span', { class: 'label', id: `${id}-l` }, 'Servings'),
      h('div', { class: 'food-servings' }, h('div', { class: 'seg', role: 'group', 'aria-labelledby': `${id}-l` }, btns), custom)),
    value: () => (custom.value.trim() ? readNum(custom.value, FOOD_LIMITS.servings, 0.1) : value),
  };
}

/**
 * Quick add, or edit a one-off entry. `entry` given = edit. → { values, saveAsMeal } | null
 * kcal is required (protein-only mode: protein is); blank kcal with macros given is worked out 4/4/9 ("calculated").
 */
export function quickAddSheet({ entry = null, title = entry ? 'Edit entry' : 'Add food' } = {}) {
  const proteinOnly = po();
  return sheet({
    title,
    build: (close) => {
      const name = textField('Name (optional)', entry?.name, { id: 'fa-name', placeholder: 'e.g. Banana' });
      const kcal = numField('Calories', entry && !entry.kcalCalc ? entry.kcal : null, { id: 'fa-kcal', unit: 'kcal', required: !proteinOnly });
      const protein = numField('Protein', entry?.protein, { id: 'fa-protein', unit: 'g', required: proteinOnly });
      const carbs = numField('Carbs', entry?.carbs, { id: 'fa-carbs', unit: 'g' });
      const fat = numField('Fat', entry?.fat, { id: 'fa-fat', unit: 'g' });
      const servings = servingsField(entry?.servings ?? 1);
      const calc = h('p', { class: 'fine food-calc', id: 'fa-calc', hidden: true });
      const err = h('p', { class: 'food-err', id: 'fa-err', role: 'alert', hidden: true });
      const asMeal = h('input', { id: 'fa-meal', type: 'checkbox', class: 'switch' });
      const more = h('details', { class: 'food-more', open: entry?.carbs != null || entry?.fat != null ? true : null },
        h('summary', {}, 'More (carbs, fat)'), h('div', { class: 'food-grid' }, carbs.wrap, fat.wrap));
      const read = () => readQuickAdd({ name: name.input.value, kcal: proteinOnly ? '' : kcal.input.value, protein: protein.input.value, carbs: carbs.input.value, fat: fat.input.value, servings: servings.value() }, { proteinOnly });
      const live = () => {
        const kBlank = proteinOnly || !kcal.input.value.trim();
        const m = ['protein', 'carbs', 'fat'].map((k) => readNum({ protein, carbs, fat }[k].input.value, FOOD_LIMITS.macro));
        const any = m.some((x) => x != null && x !== undefined);
        calc.hidden = proteinOnly || !kBlank || !any || m.some((x) => x === undefined);
        if (!calc.hidden) calc.textContent = `Calories calculated from protein, carbs and fat: ${int.format(kcalFromMacros({ protein: m[0], carbs: m[1], fat: m[2] }))} kcal`;
      };
      [kcal, protein, carbs, fat].forEach((f) => f.input.addEventListener('input', () => { flag(f.input, false); live(); }));
      live();
      const form = h('form', {
        class: 'stack food-form', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const r = read();
          [kcal, protein, carbs, fat].forEach((f) => flag(f.input, false));
          if (r.error) {
            err.hidden = false;
            err.textContent = r.error;
            const f = { kcal, protein, carbs, fat }[r.field];
            if (f) { flag(f.input, true); f.input.focus(); }
            return;
          }
          if (asMeal.checked && !r.values.name) { err.hidden = false; err.textContent = 'Give it a name to save it as a meal.'; name.input.focus(); return; }
          close({ values: r.values, saveAsMeal: asMeal.checked });
        },
      },
      name.wrap,
      h('div', { class: 'food-grid' }, proteinOnly ? null : kcal.wrap, protein.wrap),
      calc, more, servings.wrap,
      entry ? null : h('div', { class: 'field-row food-asmeal' }, h('label', { for: 'fa-meal' }, 'Save as a meal', h('small', {}, 'Keep it in your saved meals for one tap next time')), asMeal),
      err,
      h('button', { class: 'btn primary block', type: 'submit', id: 'fa-submit' }, entry ? 'Save' : 'Add'));
      requestAnimationFrame(() => (proteinOnly ? protein.input : kcal.input).focus());
      return form;
    },
  });
}

/** Pick a saved ingredient (with search), or a blank line. → a line | 'blank' | null */
function ingredientPicker() {
  return sheet({
    title: 'Add ingredient',
    build: (close) => {
      const q = h('input', { type: 'search', id: 'ip-search', class: 'food-text', placeholder: 'Search foods', 'aria-label': 'Search foods', autocomplete: 'off' });
      const list = h('ul', { class: 'food-list', id: 'ip-list' });
      let cat = store.catalogNow();
      // 1.24: your foods first, then the food packs (a line is a snapshot: using a pack food here copies nothing).
      const draw = () => {
        const found = q.value.trim()
          ? searchAll(q.value, { foods: store.pickableFoods(), cat, packsOff: store.packsOff(), skip: store.copiedIds() }).map((x) => x.item)
          : store.pickableFoods();
        list.replaceChildren(...found.slice(0, 50).map((i) => h('li', {}, h('button', {
          type: 'button', class: 'menu-item', dataset: { ingredient: i.id }, onclick: () => close(lineFromIngredient(i, baseQty(i))),
        }, h('span', { class: 'row-text' }, h('strong', {}, i.name, i.pack && !store.isMine(i.id) ? h('span', { class: 'pick-pack' }, PACK_SHORT[i.pack]) : null), h('small', { class: 'num' }, perUnitText(i)))))));
        if (!found.length) list.append(h('li', { class: 'muted' }, q.value.trim() ? 'No match. Add it as a new ingredient.' : 'Type to search your foods and the food packs.'));
      };
      if (!cat) store.loadPacks().then((c) => { cat = c; if (list.isConnected) draw(); }, () => {});
      q.addEventListener('input', draw);
      draw();
      return h('div', { class: 'stack' },
        h('button', { type: 'button', class: 'btn block', id: 'ip-blank', onclick: () => close('blank') }, icon('plus'), 'New ingredient'),
        q, list);
    },
  });
}

/** "1 egg = 78 kcal, 6 g protein", "100 g = 265 kcal, 18 g protein". */
export const perUnitText = (i) => perText(i, { proteinOnly: po() });

/**
 * A meal: new, edit, "change for this time" before logging (mode 'log'), or a logged meal entry (mode 'entry').
 *   meal: the saved meal (or, for 'entry', { title, ingredients, kcal, protein, … } from the entry)
 * → for 'new' / 'edit': the meal to save; for 'log' / 'entry': { title, lines, totals, servings }; null = closed.
 * Changes in 'log' mode are for this time only: the saved meal is never changed here.
 */
export function mealSheet({ meal = null, mode = 'new', servings: initialServings = 1 } = {}) {
  const proteinOnly = po();
  const lines = structuredClone(meal?.ingredients ?? []);
  const titles = { new: 'New meal', edit: 'Edit meal', log: `Log ${meal?.title ?? 'meal'}`, entry: 'Edit entry' };
  return sheet({
    title: titles[mode],
    build: (close) => {
      const title = textField(mode === 'log' ? 'Title' : 'Title', meal?.title, { id: 'ms-title', required: true, placeholder: 'e.g. Egg breakfast' });
      const linesBox = h('div', { class: 'food-lines', id: 'ms-lines' });
      const direct = h('div', { class: 'food-grid', id: 'ms-direct' });
      const d = {
        kcal: numField('Calories', meal?.kcal, { id: 'ms-kcal', unit: 'kcal' }), protein: numField('Protein', meal?.protein, { id: 'ms-protein', unit: 'g' }),
        carbs: numField('Carbs', meal?.carbs, { id: 'ms-carbs', unit: 'g' }), fat: numField('Fat', meal?.fat, { id: 'ms-fat', unit: 'g' }),
      };
      direct.append(...(proteinOnly ? [d.protein.wrap, d.carbs.wrap, d.fat.wrap] : [d.kcal.wrap, d.protein.wrap, d.carbs.wrap, d.fat.wrap]));
      const total = h('p', { class: 'food-meal-total num', id: 'ms-total', 'aria-live': 'polite' });
      const err = h('p', { class: 'food-err', id: 'ms-err', role: 'alert', hidden: true });
      const servings = mode === 'log' || mode === 'entry' ? servingsField(initialServings) : null;
      const addBtn = h('button', { type: 'button', class: 'btn block', id: 'ms-add-ing', onclick: addLine }, icon('plus'), 'Add ingredient');

      function totals() {
        if (lines.length) return sumLines(lines.map(normalizeLine).filter(Boolean));
        const v = (k, max) => readNum(d[k].input.value, max);
        const t = { kcal: v('kcal', FOOD_LIMITS.kcal), protein: v('protein', FOOD_LIMITS.macro), carbs: v('carbs', FOOD_LIMITS.macro), fat: v('fat', FOOD_LIMITS.macro) };
        if (t.kcal == null && [t.protein, t.carbs, t.fat].some((x) => x != null && x !== undefined)) t.kcal = kcalFromMacros(t);
        return t;
      }
      function paintTotal() {
        const t = totals();
        const bad = Object.values(t).some((x) => x === undefined);
        total.textContent = bad ? 'Check the numbers.' : `${lines.length ? 'Total' : 'Per serving'}: ${[proteinOnly ? null : `${int.format(t.kcal ?? 0)} kcal`, `${one.format(t.protein ?? 0)} g protein`].filter(Boolean).join(', ')}`;
        direct.hidden = lines.length > 0;
        addBtn.disabled = lines.length >= FOOD_LIMITS.ingredients;
      }
      Object.values(d).forEach((f) => f.input.addEventListener('input', paintTotal));

      function lineCard(line, i) {
        const name = textField('Ingredient', line.name, { id: fid('ln') });
        const qty = numField('Quantity', line.qty, { id: fid('lq') });
        const unit = textField('Unit', line.unit, { id: fid('lu'), max: FOOD_LIMITS.unit, placeholder: 'egg, roti, 100 g' });
        const f = {
          kcal: numField('Calories', line.kcal, { id: fid('lk'), unit: 'kcal' }), protein: numField('Protein', line.protein, { id: fid('lp'), unit: 'g' }),
          carbs: numField('Carbs', line.carbs, { id: fid('lc'), unit: 'g' }), fat: numField('Fat', line.fat, { id: fid('lf'), unit: 'g' }),
        };
        name.input.addEventListener('input', () => { line.name = name.input.value; });
        unit.input.addEventListener('input', () => { line.unit = unit.input.value; });
        // A new quantity scales this line's numbers (they're for its quantity).
        qty.input.addEventListener('change', () => {
          const q = readNum(qty.input.value, FOOD_LIMITS.qty, 0.01);
          flag(qty.input, !q);
          if (!q) return;
          Object.assign(line, scaleLine(normalizeLine(line) ?? line, q));
          for (const k of Object.keys(f)) f[k].input.value = shown(line[k]);
          paintTotal();
        });
        for (const [k, fld] of Object.entries(f)) {
          fld.input.addEventListener('input', () => {
            const v = readNum(fld.input.value, k === 'kcal' ? FOOD_LIMITS.kcal : FOOD_LIMITS.macro);
            flag(fld.input, v === undefined);
            if (v !== undefined) line[k] = v ?? (k === 'kcal' ? 0 : null);
            paintTotal();
          });
        }
        return h('div', { class: 'food-line card-inner', dataset: { line: String(i) } },
          h('div', { class: 'food-grid' }, name.wrap, qty.wrap, unit.wrap, proteinOnly ? null : f.kcal.wrap, f.protein.wrap),
          h('details', { class: 'food-more' }, h('summary', {}, 'More (carbs, fat)'), h('div', { class: 'food-grid' }, f.carbs.wrap, f.fat.wrap)),
          h('div', { class: 'food-line-tools' },
            h('button', {
              type: 'button', class: 'btn small subtle', dataset: { saveIng: String(i) },
              onclick: async () => {
                const l = normalizeLine(line);
                if (!l) { toast('Give it a name and a quantity first.'); return; }
                await store.saveIngredient(ingredientFromLine(l));
                toast(`${l.name} saved to your foods`);
              },
            }, icon('star'), 'Save to Foods'),
            h('button', {
              type: 'button', class: 'btn small subtle', 'aria-label': `Remove ${line.name || 'ingredient'}`, dataset: { removeLine: String(i) },
              onclick: () => { lines.splice(i, 1); drawLines(); },
            }, icon('x'), 'Remove')));
      }
      function drawLines() {
        linesBox.replaceChildren(...lines.map(lineCard));
        paintTotal();
      }
      async function addLine() {
        const pick = await ingredientPicker();
        if (!pick) return;
        lines.push(pick === 'blank' ? { name: '', qty: 1, unit: '', kcal: 0, protein: null, carbs: null, fat: null } : pick);
        drawLines();
        // A saved ingredient only needs its quantity; a blank one starts at its name.
        const last = linesBox.lastElementChild;
        last?.querySelector(pick === 'blank' ? '.food-text' : '.food-num')?.focus();
        last?.scrollIntoView({ block: 'nearest' });
      }
      drawLines();

      const form = h('form', {
        class: 'stack food-form', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          err.hidden = true;
          const t = title.input.value.replace(/\s+/g, ' ').trim();
          if (!t) { err.hidden = false; err.textContent = 'Give the meal a title.'; flag(title.input, true); title.input.focus(); return; }
          const clean = lines.map(normalizeLine);
          const badAt = clean.findIndex((l) => !l);
          if (badAt >= 0) { err.hidden = false; err.textContent = `Ingredient ${badAt + 1} needs a name and a quantity above 0.`; linesBox.children[badAt]?.querySelector('input')?.focus(); return; }
          const tt = totals();
          if (Object.values(tt).some((x) => x === undefined)) { err.hidden = false; err.textContent = `Calories 0–${int.format(FOOD_LIMITS.kcal)}, protein, carbs and fat 0–${FOOD_LIMITS.macro} g.`; return; }
          if (!clean.length && tt.kcal == null && tt.protein == null) { err.hidden = false; err.textContent = 'Add an ingredient, or type its calories or protein.'; return; }
          if ((tt.kcal ?? 0) > FOOD_LIMITS.kcal) { err.hidden = false; err.textContent = `That’s over ${int.format(FOOD_LIMITS.kcal)} kcal for one serving.`; return; }
          if (mode === 'new' || mode === 'edit') {
            const now = Date.now();
            close(normalizeMeal({ ...(meal ?? {}), id: meal?.id ?? newId('m'), title: t, ingredients: clean, ...(clean.length ? {} : tt), createdAt: meal?.createdAt || now, uses: meal?.uses ?? 0, lastUsed: meal?.lastUsed ?? 0 }));
            return;
          }
          const sv = servings.value();
          if (!sv) { err.hidden = false; err.textContent = 'Servings must be more than 0 (up to 20).'; return; }
          close({ title: t, lines: clean, totals: tt, servings: sv });
        },
      },
      title.wrap,
      h('h3', { class: 'food-sub' }, 'Ingredients', h('small', { class: 'muted' }, ` up to ${FOOD_LIMITS.ingredients}`)),
      linesBox, addBtn,
      direct,
      total,
      servings?.wrap ?? null,
      mode === 'log' ? h('p', { class: 'fine' }, 'Changes here are for this time only. The saved meal stays as it is.') : null,
      err,
      h('button', { class: 'btn primary block', type: 'submit', id: 'ms-submit' }, { new: 'Save meal', edit: 'Save meal', log: 'Log', entry: 'Save' }[mode]));
      requestAnimationFrame(() => (meal ? (mode === 'log' ? form.querySelector('#ms-submit') : title.input) : title.input).focus());
      return form;
    },
  });
}

/**
 * A saved food: name, unit and its numbers for ONE unit, or for 100 g / 100 ml when the unit is g or ml (stored per
 * gram), with the usual amount. Starter foods say their numbers are approximate. → the food | null
 */
export function foodSheet({ food = null, copy = false } = {}) {
  const proteinOnly = po();
  const weight = (u) => isWeightUnit(u);
  const k = food && weight(food.unit) ? 100 : 1;
  const shownNum = (v) => (v == null ? null : Math.round(v * k * 10) / 10);
  return sheet({
    title: food && !copy ? 'Edit food' : 'New food',
    build: (close) => {
      const name = textField('Name', copy ? `${food.name} (copy)` : food?.name, { id: 'is-name', required: true, placeholder: 'e.g. Paneer tikka' });
      const unit = textField('Unit', food?.unit ?? 'serving', { id: 'is-unit', max: FOOD_LIMITS.unit, placeholder: 'roti, katori, g, ml' });
      const f = {
        kcal: numField('Calories', shownNum(food?.kcal), { id: 'is-kcal', unit: 'kcal' }), protein: numField('Protein', shownNum(food?.protein), { id: 'is-protein', unit: 'g' }),
        carbs: numField('Carbs', shownNum(food?.carbs), { id: 'is-carbs', unit: 'g' }), fat: numField('Fat', shownNum(food?.fat), { id: 'is-fat', unit: 'g' }),
      };
      const serving = numField('Usual amount', food?.serving ?? (food && weight(food.unit) ? 100 : null), { id: 'is-serving', unit: '' });
      const per = h('p', { class: 'fine', id: 'is-per' });
      const paint = () => {
        const u = unit.input.value.trim();
        per.textContent = weight(u) ? `Numbers for 100 ${u.toLowerCase()}.` : `Numbers for 1 ${u || 'serving'}.`;
        serving.wrap.hidden = !weight(u);
        serving.wrap.querySelector('label .muted')?.replaceChildren(` ${u.toLowerCase()}`);
      };
      serving.wrap.querySelector('label').append(h('span', { class: 'muted' }, ''));
      unit.input.addEventListener('input', paint);
      paint();
      const err = h('p', { class: 'food-err', role: 'alert', hidden: true });
      const form = h('form', {
        class: 'stack food-form', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const u = unit.input.value.trim();
          const div = weight(u) ? 100 : 1;
          const vals = Object.fromEntries(Object.entries(f).map(([key, x]) => [key, readNum(x.input.value, key === 'kcal' ? FOOD_LIMITS.kcal * div : FOOD_LIMITS.macro * div, 0, 3)]));
          const bad = Object.entries(vals).find(([, v]) => v === undefined);
          if (bad) { err.hidden = false; err.textContent = `Calories 0–${int.format(FOOD_LIMITS.kcal)}, protein, carbs and fat 0–${FOOD_LIMITS.macro} g${div === 100 ? ' (for 100 g, up to 100 times that)' : ''}.`; flag(f[bad[0]].input, true); f[bad[0]].input.focus(); return; }
          const sv = weight(u) ? readNum(serving.input.value, FOOD_LIMITS.qty, 0.01) : null;
          if (sv === undefined) { err.hidden = false; err.textContent = `The usual amount is 1 to ${FOOD_LIMITS.qty}.`; flag(serving.input, true); return; }
          const per1 = (v) => (v == null ? null : Math.round((v / div) * 1000) / 1000);
          const keep = food && !copy ? { uses: food.uses, lastUsed: food.lastUsed, lastQty: weight(u) === weight(food.unit) ? food.lastQty : undefined, auto: food.auto } : {};
          const out = normalizeIngredient({ ...keep, pack: food && !copy ? food.pack : undefined, id: food && !copy ? food.id : newId('i'), name: name.input.value, unit: u, kcal: per1(vals.kcal), protein: per1(vals.protein), carbs: per1(vals.carbs), fat: per1(vals.fat), serving: sv, createdAt: food?.createdAt || Date.now() });
          if (!out) { err.hidden = false; err.textContent = 'Give the food a name.'; flag(name.input, true); name.input.focus(); return; }
          close(out);
        },
      },
      (food?.starter || DISH_PACKS.has(food?.pack)) && !copy ? h('p', { class: 'fine food-approx', id: 'is-approx' }, icon('info'), food.starter ? ' A starter food: approximate, edit to match yours.' : ' A pack dish: approximate, edit to match yours.') : null,
      food?.pack && !copy && !store.isMine(food.id) ? h('p', { class: 'fine', id: 'is-copy' }, 'Saving puts your version in your foods; the pack stays as it is.') : null,
      h('div', { class: 'food-grid' }, name.wrap, unit.wrap), per,
      h('div', { class: 'food-grid' }, proteinOnly ? null : f.kcal.wrap, f.protein.wrap, f.carbs.wrap, f.fat.wrap, serving.wrap),
      err,
      h('button', { class: 'btn primary block', type: 'submit', id: 'is-submit' }, 'Save food'));
      requestAnimationFrame(() => name.input.focus());
      return form;
    },
  });
}
export const ingredientSheet = ({ ingredient, copy } = {}) => foodSheet({ food: ingredient, copy });

/**
 * An amount control: − and + (half steps for units, 10 g for weight foods), ½–2 presets and a number field.
 *   food: { unit, serving? } ({ unit: 'serving' } for meals and servings) → { wrap, value(), set(n) }
 */
export function qtyControl(food, initial, onChange = () => {}) {
  const weight = isWeightUnit(food.unit);
  const step = qtyStep(food);
  const max = weight ? FOOD_LIMITS.qty : FOOD_LIMITS.servings;
  const id = fid('qty');
  let value = initial;
  const label = weight ? `Amount (${String(food.unit).trim().toLowerCase()})` : food.unit && food.unit !== 'serving' ? `How many (${food.unit})` : 'Servings';
  const input = h('input', {
    id, class: 'food-num food-qty-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', value: shown(initial),
    oninput: () => { const n = readNum(input.value, max, 0.01, 2); flag(input, n === undefined || n === null); if (n) { value = n; paint(); onChange(n); } },
  });
  const presets = qtyChoices(food).map(({ qty: n, label: text }) => h('button', {
    type: 'button', class: 'seg-btn', dataset: { qty: String(n) }, onclick: () => set(n),
  }, text));
  const bump = (d) => set(Math.max(step, Math.min(max, Math.round((value + d) / step) * step)));
  function set(n) { value = Math.round(n * 100) / 100; input.value = shown(value); flag(input, false); paint(); onChange(value); }
  function paint() { presets.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.qty) === value))); }
  paint();
  const wrap = h('div', { class: 'food-qty' },
    h('label', { for: id, class: 'label' }, label),
    h('div', { class: 'food-stepper' },
      h('button', { type: 'button', class: 'icon-btn food-step', 'aria-label': `Less, by ${one.format(step)}`, onclick: () => bump(-step), dataset: { step: 'minus' } }, icon('minus')),
      input,
      h('button', { type: 'button', class: 'icon-btn food-step', 'aria-label': `More, by ${one.format(step)}`, onclick: () => bump(step), dataset: { step: 'plus' } }, icon('plus'))),
    h('div', { class: 'seg food-presets', role: 'group', 'aria-label': weight ? 'Usual amounts' : isPortionFood(food) ? 'Small, regular or large' : 'Half, one, one and a half or two' }, presets));
  return { wrap, value: () => { const n = readNum(input.value, max, 0.01, 2); return n || null; }, set, input };
}

/** Change the amount of a logged food entry. → qty | null */
export function qtySheet({ title, food, initial }) {
  return sheet({
    title,
    build: (close) => {
      const total = h('p', { class: 'food-meal-total num', 'aria-live': 'polite' });
      const paint = (n) => { const l = lineFromIngredient(food, n); total.textContent = [po() ? null : `${int.format(l.kcal)} kcal`, `${one.format(l.protein ?? 0)} g protein`].filter(Boolean).join(', '); };
      const q = qtyControl(food, initial, paint);
      paint(initial);
      requestAnimationFrame(() => { q.input.focus(); q.input.select(); });
      return h('form', { class: 'stack food-form', novalidate: true, onsubmit: (e) => { e.preventDefault(); const n = q.value(); if (n) close(n); } },
        q.wrap, total, h('button', { class: 'btn primary block', type: 'submit', id: 'qs-submit' }, 'Save'));
    },
  });
}

/** The section control: Breakfast, Lunch, Snacks, Dinner. → { wrap, value() } */
export function sectionField(initial, { id = fid('sec'), label = 'Meal' } = {}) {
  let value = initial;
  const btns = SECTIONS.map((sec) => h('button', { type: 'button', class: 'seg-btn', dataset: { section: sec }, onclick: () => { value = sec; paint(); } }, SECTION_LABELS[sec]));
  function paint() { btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.section === value))); }
  paint();
  return {
    wrap: h('div', { class: 'food-field wide' }, h('span', { class: 'label', id: `${id}-l` }, label),
      h('div', { class: 'seg food-sections-seg', id, role: 'group', 'aria-labelledby': `${id}-l` }, btns)),
    value: () => value,
  };
}

/** The target, right from the Food screen: set or clear your own (blank = from your profile). → true when saved */
export function targetSheet() {
  const f = store.foodSettings();
  const est = store.nutritionEstimate();
  const minor = store.isMinorNow?.() ?? false;
  return sheet({
    title: 'Daily target',
    build: (close) => {
      const kcal = numField('Calories', f.kcal, { id: 'ts-kcal', unit: 'kcal a day', placeholder: est ? int.format(est.calories.target) : '–' });
      const protein = numField('Protein', f.protein, { id: 'ts-protein', unit: 'g a day', placeholder: est ? `${est.protein.lo}–${est.protein.hi}` : '–' });
      const err = h('p', { class: 'food-err', role: 'alert', hidden: true });
      const from = h('p', { class: 'fine', id: 'ts-from' }, est && !minor
        ? `From your profile: ${int.format(est.calories.target)} kcal, ${est.protein.lo}–${est.protein.hi} g protein. Leave a box blank to use it.`
        : 'No estimate from your profile yet (Settings → Nutrition). Type your own, or leave it blank.');
      const read = (x, max) => { const v = x.input.value.trim(); if (!v) return null; const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n >= 1 && n <= max ? Math.round(n) : undefined; };
      requestAnimationFrame(() => { const i = f.proteinOnly ? protein.input : kcal.input; i.focus(); i.select(); });
      return h('form', {
        class: 'stack food-form', novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          const k = f.proteinOnly ? f.kcal : read(kcal, 10000);
          const p = read(protein, 1000);
          if (k === undefined || p === undefined) { err.hidden = false; err.textContent = 'Calories 1 to 10,000 kcal, protein 1 to 1,000 g, or leave it blank.'; flag(k === undefined ? kcal.input : protein.input, true); return; }
          await store.saveFoodSettings({ kcal: k, protein: p });
          close(true);
        },
      },
      h('div', { class: 'food-grid' }, f.proteinOnly ? null : kcal.wrap, protein.wrap),
      from, err,
      h('div', { class: 'food-sheet-actions' },
        f.kcal != null || f.protein != null ? h('button', {
          class: 'btn soft', type: 'button', id: 'ts-clear',
          onclick: async () => { await store.saveFoodSettings({ kcal: null, protein: null }); close(true); },
        }, 'Use my profile') : null,
        h('button', { class: 'btn primary', type: 'submit', id: 'ts-save' }, 'Save')));
    },
  });
}
/** How much: a number (servings or units). → number | null */
export function amountSheet({ title, label = 'Servings', max = FOOD_LIMITS.servings, initial = 1 }) {
  return sheet({
    title,
    build: (close) => {
      const f = numField(label, initial, { id: 'am-n' });
      const err = h('p', { class: 'food-err', role: 'alert', hidden: true });
      requestAnimationFrame(() => { f.input.focus(); f.input.select(); });
      return h('form', {
        class: 'stack food-form', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const n = readNum(f.input.value, max, 0.01);
          if (!n) { err.hidden = false; err.textContent = `Enter more than 0, up to ${max}.`; flag(f.input, true); return; }
          close(n);
        },
      }, f.wrap, err, h('button', { class: 'btn primary block', type: 'submit', id: 'am-submit' }, 'Log'));
    },
  });
}

/** Pick a date. → 'YYYY-MM-DD' | null */
export function dateSheet({ title, value = todayISO(), confirm = 'Go' }) {
  return sheet({
    title,
    build: (close) => {
      const input = h('input', { id: 'fd-date', type: 'date', value, required: true });
      return h('form', {
        class: 'stack', onsubmit: (e) => { e.preventDefault(); if (isValidISODate(input.value)) close(input.value); },
      }, h('div', { class: 'field' }, h('label', { for: 'fd-date', class: 'label' }, 'Date'), input),
      h('button', { class: 'btn primary block', type: 'submit', id: 'fd-submit' }, confirm));
    },
  });
}

export { mealTotals };
