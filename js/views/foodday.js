// The Food screen (1.22, redesigned in 1.23, finished in 1.24.1): #/food/YYYY-MM-DD. Top to bottom:
//   1. the title row: back, "Food", and a ⋯ menu (Copy yesterday, Copy day to…, Edit targets: each only when it applies)
//   2. the summary: the date pill with arrows, a calorie ring with what's left in the middle, and Eaten / Target /
//      Remaining beside it (over the target: the ring completes, amber, "120 over")
//   3. the macro row: Protein (with its low–high range marked and labelled), Carbs and Fat, each "98 / 155 g" and a bar
//   4. at most one insight card (local rules, foodui.js), dismissible for the day
//   5. the meals: Breakfast, Lunch, Snacks, Dinner. One-line headers (dot, name, kcal, +); an empty one is one quiet row.
//      Each entry: its category tile, name (2 lines at most), "1 serving, 250 kcal", macro chips, kcal, a −/+ stepper and ⋯
//   6. this week: slim bars, today outlined, over-target bars amber AND outlined, the dashed target line, one caption
//   7. a floating + (above the bottom nav) that opens the add sheet (foodpicker.js), where quick add and Frequent now live
import { h, icon, toast, sheet, fill, countUp } from '../ui.js';
import * as store from '../store.js';
import {
  dayTotals, entryTotals, lineText, normalizeEntry, groupBySection, sectionOf, sectionAt, SECTIONS, SECTION_LABELS,
  weekStrip, weekCaption, ingredientFromLine, lineFromIngredient, qtyText,
} from '../food.js';
import { ringState, stepServings, canStep, withServings, foodInsight } from '../foodui.js';
import { dayLabel, int, one, po, ring, foodTile, macroChips } from './food.js';
import { quickAddSheet, mealSheet, dateSheet, targetSheet, qtySheet } from './foodsheets.js';
import { openPicker } from './foodpicker.js';
import { loggedToast } from './foodcard.js';
import { todayISO, addDays, isValidISODate, formatDayTitle, formatShort, parseISODate } from '../dates.js';

const weekday = (d) => parseISODate(d).toLocaleDateString(undefined, { weekday: 'short' });
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

export function renderFood(root, dateArg) {
  const date = isValidISODate(dateArg) ? dateArg : todayISO();
  const view = h('div', { class: 'view food-view' });
  root.append(view);
  const backTo = h('a', { class: 'icon-btn', href: `#/day/${date}`, 'aria-label': 'Back to the day' }, icon('chevL'));
  if (!store.foodOn()) {
    view.append(h('header', { class: 'topbar' }, backTo, h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Food'))),
      h('section', { class: 'card' }, h('p', {}, 'The food log is off.'), h('a', { class: 'btn primary', href: '#/settings/food' }, 'Turn it on in Settings')));
    return undefined;
  }
  const open = new Set(); // entries showing their ingredient lines
  let firstDraw = true; // the ring draws in once, on arrival
  const go = (d) => location.replace(`#/food/${d}`);
  const slot = (id) => h('div', { class: 'food-slot', id });
  const s = { band: slot('food-band-slot'), macros: slot('food-macros-slot'), insight: slot('food-insight-slot'), secs: slot('food-secs-slot'), strip: slot('food-strip-slot') };
  const menuBtn = h('button', { class: 'icon-btn', type: 'button', id: 'food-menu', 'aria-label': 'More: copy a day, targets', 'aria-haspopup': 'dialog', dataset: { fkey: 'menu' }, onclick: () => menu() }, icon('more'));
  const fab = h('button', { class: 'food-fab', type: 'button', id: 'food-fab', 'aria-label': 'Add food', dataset: { fkey: 'fab' }, onclick: () => pick(sectionAt()) }, icon('plus'));
  view.append(
    h('header', { class: 'topbar food-top' }, backTo, h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Food')), menuBtn),
    s.band, s.macros, s.insight, s.secs, s.strip, fab);

  function draw(focusSel = null) {
    const keep = focusSel ?? (document.activeElement?.dataset?.fkey ? `[data-fkey="${CSS.escape(document.activeElement.dataset.fkey)}"]` : null);
    fill(s.band, band());
    fill(s.macros, macroRow());
    fill(s.insight, insight());
    fill(s.secs, sections());
    fill(s.strip, strip());
    firstDraw = false;
    if (keep) view.querySelector(keep)?.focus({ preventScroll: true });
  }
  const pick = async (section) => { await openPicker({ date, section }); draw(); };

  // ---------- 1. the ⋯ menu ----------
  function menu() {
    const y = addDays(date, -1);
    const hasY = store.entriesOn(y).length > 0;
    const has = store.entriesOn(date).length > 0;
    return sheet({
      title: 'Food',
      build: (close) => h('div', { class: 'menu', id: 'food-menu-list' },
        hasY ? h('button', { class: 'menu-item', type: 'button', id: 'food-copy-y', onclick: () => { close(); copyYesterday(); } }, icon('copy'), h('span', {}, date === todayISO() ? 'Copy yesterday' : `Copy ${formatDayTitle(y)}`)) : null,
        has ? h('button', { class: 'menu-item', type: 'button', id: 'food-copy-to', onclick: () => { close(); copyTo(); } }, icon('calendar'), h('span', {}, 'Copy day to…')) : null,
        h('button', { class: 'menu-item', type: 'button', id: 'food-edit-targets', onclick: () => { close(); editTargets(); } }, icon('target'), h('span', {}, 'Edit targets'))),
    });
  }
  const editTargets = async () => { if (await targetSheet()) { draw('#food-target'); toast('Targets saved'); } };

  // ---------- 2. the summary ----------
  function band() {
    const t = dayTotals(store.entriesOn(date));
    const tg = store.foodTargetsNow();
    const proteinOnly = po();
    // Protein-only mode: the ring is protein against the low end of its range.
    const eaten = proteinOnly ? t.protein : t.kcal;
    const target = proteinOnly ? tg.protein?.lo ?? null : tg.kcal;
    const unit = proteinOnly ? 'g' : 'kcal';
    const fmt = (n) => (proteinOnly ? one.format(n) : int.format(n));
    const st = ringState(eaten, target);
    const shown = st ? (st.over ? st.by : st.remaining) : eaten;
    const centre = h('span', { class: 'ring-num food-ring-num', id: 'food-left', 'aria-hidden': 'true' },
      firstDraw ? countUp(h('strong', { class: 'num' }, fmt(shown)), shown, (v) => fmt(Math.round(v)), `food-ring-${date}`) : h('strong', { class: 'num' }, fmt(shown)),
      h('small', {}, `${unit} ${st ? (st.over ? 'over' : 'left') : 'eaten'}`));
    const said = st
      ? `${fmt(eaten)} of ${fmt(target)} ${unit}${proteinOnly ? ' protein' : ''}: ${st.over ? `${fmt(st.by)} over` : `${fmt(st.remaining)} left`}`
      : `${fmt(eaten)} ${unit}${proteinOnly ? ' protein' : ''} eaten, no target`;
    const stat = (id, label, value) => h('div', { class: 'food-stat', id }, h('dt', {}, label), h('dd', { class: 'num' }, value));
    return h('section', { class: 'card hero food-band', id: 'food-band', 'aria-label': `Food on ${formatDayTitle(date)}` },
      h('nav', { class: 'food-datenav', 'aria-label': 'Day' },
        h('button', { class: 'icon-btn food-day-step', type: 'button', 'aria-label': `Previous day, ${formatDayTitle(addDays(date, -1))}`, dataset: { fkey: 'prev' }, onclick: () => go(addDays(date, -1)) }, icon('chevL')),
        h('button', {
          class: 'food-date', type: 'button', id: 'food-date', dataset: { fkey: 'date' },
          onclick: async () => { const d = await dateSheet({ title: 'Go to a day', value: date }); if (d) go(d); },
        }, h('span', {}, dayLabel(date))),
        h('button', { class: 'icon-btn food-day-step', type: 'button', 'aria-label': `Next day, ${formatDayTitle(addDays(date, 1))}`, dataset: { fkey: 'next' }, onclick: () => go(addDays(date, 1)) }, icon('chevR'))),
      h('div', { class: `food-sum${st?.over ? ' over' : ''}` },
        h('span', { class: 'food-sum-ring', role: 'img', 'aria-label': said },
          ring(st ? st.frac : 0, { size: 112, stroke: 12, over: !!st?.over, animate: firstDraw }), centre),
        h('dl', { class: 'food-stats' },
          stat('food-eaten', 'Eaten', `${fmt(eaten)} ${unit}`),
          h('div', { class: 'food-stat', id: 'food-target-stat' }, h('dt', {}, 'Target'),
            h('dd', { class: 'num' }, h('button', {
              class: 'food-stat-btn', type: 'button', id: 'food-target', dataset: { fkey: 'target' }, onclick: editTargets,
              'aria-label': target ? `Target ${fmt(target)} ${unit}, edit` : 'Set a target',
            }, target ? `${fmt(target)} ${unit}` : 'Set'))),
          stat('food-remaining', st?.over ? 'Over' : 'Remaining', st ? `${fmt(st.over ? st.by : st.remaining)} ${unit}` : '–'))),
      tg.floorNote ? h('p', { class: 'food-band-note', id: 'food-floor' }, icon('info'), ' ', tg.floorNote) : null,
      !tg.kcal && !tg.protein ? h('p', { class: 'food-band-note', id: 'food-no-target' }, 'No targets yet: tap Set, or switch on Nutrition in Settings for an estimate.') : null);
  }

  // ---------- 3. the macro row ----------
  function macroRow() {
    const t = dayTotals(store.entriesOn(date));
    const tg = store.foodTargetsNow();
    const mt = store.macroTargetsNow();
    const proteinOnly = po();
    const g0 = (v) => int.format(Math.round(v));
    const head = (label) => h('p', { class: 'food-mcard-head' }, h('span', { class: 'food-mdot', 'aria-hidden': 'true' }), label);
    const value = (v, target) => h('p', { class: 'food-mcard-v num' }, h('strong', {}, g0(v)), h('span', {}, target ? ` / ${int.format(target)} g` : ' g'));
    const card = (key, label, v, target) => h('div', { class: `food-mcard m-${key}`, id: `food-${key}`, dataset: { macro: key } },
      head(label), value(v, target),
      target
        ? h('div', { class: 'food-mbar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(target), 'aria-valuenow': String(Math.min(Math.round(v), target)), 'aria-valuetext': `${g0(v)} of ${int.format(target)} g` },
          h('span', { class: 'food-mbar-fill', style: `width:${Math.min(100, (v / target) * 100)}%` }))
        : h('p', { class: 'food-mcard-none' }, 'no target'));
    // Protein: the bar runs past the high end; the range is shaded, marked at both ends and labelled ("140–180").
    function protein() {
      const p = t.protein;
      if (!tg.protein) return card('protein', 'Protein', p, null);
      const { lo, hi } = tg.protein;
      const max = Math.max(hi * 1.15, p, 1);
      const pc = (v) => Math.min(100, (v / max) * 100);
      const range = hi !== lo ? `${int.format(lo)}–${int.format(hi)}` : null;
      return h('div', { class: 'food-mcard m-protein', id: 'food-protein', dataset: { macro: 'protein' } },
        head('Protein'),
        h('p', { class: 'food-mcard-v num', id: 'food-protein-text' }, h('strong', {}, g0(p)), h('span', {}, ` / ${int.format(lo)} g`)),
        h('div', {
          class: 'food-mbar', role: 'progressbar', 'aria-label': 'Protein', 'aria-valuemin': '0', 'aria-valuemax': String(lo), 'aria-valuenow': String(Math.min(Math.round(p), lo)),
          'aria-valuetext': `${g0(p)} of ${int.format(lo)} g${range ? `, target range ${lo} to ${hi} g` : ''}`,
        },
        range ? h('span', { class: 'food-mbar-band', style: `left:${pc(lo)}%;width:${pc(hi) - pc(lo)}%` }) : null,
        h('span', { class: 'food-mbar-fill', style: `width:${pc(p)}%` }),
        h('span', { class: 'food-mbar-mark', style: `left:${pc(lo)}%` }),
        range ? h('span', { class: 'food-mbar-mark', style: `left:${pc(hi)}%` }) : null),
        h('p', { class: 'food-mbar-label num', id: 'food-protein-range', 'aria-hidden': 'true' }, range ?? int.format(lo)));
    }
    return h('div', { class: `food-macro-row${proteinOnly ? ' protein-only' : ''}`, id: 'food-macros' },
      protein(),
      proteinOnly ? null : [card('carbs', 'Carbs', t.carbs, mt.carbs), card('fat', 'Fat', t.fat, mt.fat)]);
  }

  // ---------- 4. the insight card ----------
  function insight() {
    const x = foodInsight({
      date, today: todayISO(), minutes: nowMinutes(), totals: dayTotals(store.entriesOn(date)), targets: store.foodTargetsNow(), proteinOnly: po(),
      meals: store.state.meals, foods: store.foods(), dismissed: store.insightDismissed(date),
    });
    if (!x) return null;
    const dismiss = h('button', {
      class: 'icon-btn subtle food-insight-x', type: 'button', id: 'food-insight-x', 'aria-label': 'Dismiss for today',
      onclick: () => { store.dismissInsight(date, x.kind); draw('#food-menu'); },
    }, icon('x'));
    const card = (title, body, action = null) => h('section', { class: 'card food-insight', id: 'food-insight', dataset: { kind: x.kind }, 'aria-labelledby': 'food-insight-h' },
      h('div', { class: 'food-insight-row' }, icon(x.kind === 'over' ? 'info' : 'bulb', 'food-insight-ic'),
        h('div', { class: 'food-insight-text' }, h('h2', { id: 'food-insight-h' }, title), h('p', { id: 'food-insight-msg' }, body)),
        dismiss),
      action);
    if (x.kind === 'over') return card(`${int.format(x.by)} kcal over target`, 'One day over is normal. The weekly average tells you more than any single day.');
    const sug = x.suggest;
    if (!sug) return card('Protein is behind', `About ${int.format(x.behind)} g behind for this time of day.`);
    const name = sug.kind === 'meal' ? sug.item.title : sug.item.name;
    const amount = sug.kind === 'meal' ? '1 serving' : qtyText(sug.qty, sug.item.unit);
    return card('Protein is behind', `About ${int.format(x.behind)} g behind for this time of day. ${name} (${amount}) adds about ${int.format(Math.round(sug.protein))} g.`,
      h('button', {
        class: 'btn small primary food-insight-log', type: 'button', id: 'food-insight-log', 'aria-label': `Log ${name}, ${amount}`,
        onclick: async () => {
          const section = sectionAt();
          let r;
          try { r = sug.kind === 'meal' ? await store.logMeal(date, sug.item, 1, section) : await store.logFood(date, sug.item, sug.qty, section); } catch (err) { toast(err.message); return; }
          draw('#food-fab');
          loggedToast(`Logged ${name} to ${SECTION_LABELS[section]}`, r.undo, () => draw());
        },
      }, icon('plus'), 'Log'));
  }

  // ---------- 5. the meals ----------
  function sections() {
    const groups = groupBySection(store.entriesOn(date));
    const proteinOnly = po();
    return h('section', { class: 'card food-secs', id: 'food-entries', 'aria-label': 'Meals' }, groups.map((gp) => {
      const label = SECTION_LABELS[gp.section];
      if (!gp.entries.length) {
        return h('button', {
          class: 'food-sec-empty', type: 'button', dataset: { section: gp.section, fkey: `sec-${gp.section}` },
          onclick: () => pick(gp.section),
        }, icon('plus'), h('span', {}, `Add ${label.toLowerCase()}`));
      }
      const total = proteinOnly ? `${one.format(gp.totals.protein ?? 0)} g` : `${int.format(gp.totals.kcal ?? 0)} kcal`;
      return h('div', { class: 'food-sec', dataset: { section: gp.section }, role: 'group', 'aria-labelledby': `food-sec-${gp.section}` },
        h('div', { class: 'food-sec-head' },
          h('span', { class: `food-sec-dot s-${gp.section}`, 'aria-hidden': 'true' }),
          h('h2', { id: `food-sec-${gp.section}` }, label),
          h('span', { class: 'food-sec-total num' }, total),
          h('button', { class: 'icon-btn food-sec-add', type: 'button', 'aria-label': `Add to ${label}`, dataset: { fkey: `sec-${gp.section}`, sectionAdd: gp.section }, onclick: () => pick(gp.section) }, icon('plus'))),
        h('ul', { class: 'food-list' }, gp.entries.map(entryRow)));
    }));
  }

  /** What one serving is: "150 g, 195 kcal" (a food: its amount) or "1 serving, 520 kcal". */
  function servingText(e) {
    const lines = e.ingredients ?? [];
    const amount = lines.length === 1 && e.foodId ? qtyText(lines[0].qty, lines[0].unit) : '1 serving';
    const per = po() ? `${one.format(e.protein ?? 0)} g protein` : e.kcal == null ? null : `${int.format(Math.round(e.kcal))} kcal`;
    return [amount, per].filter(Boolean).join(', ');
  }

  function entryRow(e) {
    const t = entryTotals(e);
    const name = e.name || 'Food';
    const expanded = open.has(e.id);
    const lines = e.ingredients ?? [];
    const single = lines.length === 1 && !!e.foodId;
    const expandable = lines.length > 1 || (lines.length === 1 && !single);
    const proteinOnly = po();
    const step = (dir) => {
      const key = `${e.id}:${dir > 0 ? 'plus' : 'minus'}`;
      return h('button', {
        type: 'button', class: 'food-step-btn', dataset: { step: dir > 0 ? 'plus' : 'minus', fkey: key },
        'aria-label': `${dir > 0 ? 'Half a serving more' : 'Half a serving less'}: ${name}`, disabled: !canStep(e.servings, dir),
        onclick: async () => {
          await store.updateEntry(date, withServings(e, stepServings(e.servings, dir)));
          draw(`[data-fkey="${CSS.escape(key)}"]`);
        },
      }, icon(dir > 0 ? 'plus' : 'minus'));
    };
    return h('li', { class: `food-entry${expanded ? ' open' : ''}`, dataset: { entry: e.id } },
      h('div', { class: 'food-entry-row' },
        foodTile(e),
        h('div', { class: 'food-entry-body' },
          h('div', { class: 'food-entry-top' },
            h('button', {
              class: 'food-entry-main', type: 'button', 'aria-expanded': expandable ? String(expanded) : null, dataset: { fkey: `${e.id}:open` },
              onclick: () => { if (!expandable) { editEntry(e); return; } if (expanded) open.delete(e.id); else open.add(e.id); draw(); },
            }, h('span', { class: 'food-entry-name' }, name), expandable ? icon(expanded ? 'chevU' : 'chevD', 'food-chev') : null),
            h('span', { class: 'food-entry-kcal num' }, proteinOnly ? `${one.format(t.protein ?? 0)} g` : t.kcal == null ? '–' : int.format(t.kcal), proteinOnly ? null : h('small', {}, ' kcal')),
            h('button', { class: 'icon-btn subtle food-entry-more', type: 'button', 'aria-label': `${name} options`, 'aria-haspopup': 'dialog', dataset: { fkey: `${e.id}:more` }, onclick: () => entryMenu(e) }, icon('more'))),
          h('p', { class: 'food-entry-sub num' }, servingText(e), e.kcalCalc && !proteinOnly ? h('span', { class: 'calc-tag' }, 'calculated') : null),
          h('div', { class: 'food-entry-foot' },
            macroChips(t, proteinOnly),
            e.servings !== 1 ? h('span', { class: 'food-xchip num', 'aria-label': `${one.format(e.servings)} servings` }, `×${one.format(e.servings)}`) : null,
            h('div', { class: 'food-stepper-mini', role: 'group', 'aria-label': `Servings of ${name}` },
              step(-1), h('span', { class: 'food-step-n num' }, one.format(e.servings)), step(1))))),
      expanded && expandable ? h('ul', { class: 'food-lines-view' }, lines.map((l) => h('li', { class: 'num' }, lineText(l, { proteinOnly })))) : null);
  }

  function entryMenu(e) {
    const cur = sectionOf(e);
    sheet({
      title: e.name || 'Food',
      build: (close) => h('div', { class: 'stack' },
        h('div', { class: 'menu' },
          h('button', { class: 'menu-item', type: 'button', id: 'em-edit', onclick: () => { close(); editEntry(e); } }, icon('note'), h('span', {}, 'Edit')),
          h('button', { class: 'menu-item', type: 'button', id: 'em-dup', onclick: () => { close(); duplicate(e); } }, icon('copy'), h('span', {}, 'Duplicate')),
          h('button', { class: 'menu-item danger', type: 'button', id: 'em-delete', onclick: () => { close(); removeEntry(e); } }, icon('trash'), h('span', {}, 'Delete'))),
        h('div', { class: 'food-field wide' }, h('span', { class: 'label', id: 'em-move-l' }, 'Move to'),
          h('div', { class: 'seg food-sections-seg', role: 'group', 'aria-labelledby': 'em-move-l', id: 'em-move' }, SECTIONS.map((x) => h('button', {
            type: 'button', class: 'seg-btn', 'aria-pressed': String(x === cur), dataset: { moveTo: x },
            onclick: async () => { close(); if (x === cur) return; await store.updateEntry(date, normalizeEntry({ ...e, section: x })); draw(); toast(`Moved to ${SECTION_LABELS[x]}`); },
          }, SECTION_LABELS[x]))))),
    });
  }

  async function duplicate(e) {
    let r;
    try { r = await store.duplicateEntry(date, e.id); } catch (err) { toast(err.message); return; }
    if (!r) return;
    draw(`[data-fkey="${CSS.escape(`${r.entry.id}:more`)}"]`);
    loggedToast(`Duplicated ${e.name || 'the entry'}`, r.undo, () => draw());
  }

  async function editEntry(e) {
    const lines = e.ingredients ?? [];
    if (lines.length === 1 && e.foodId) {
      // A food: change its amount (its numbers scale with it).
      const saved = store.findFood(e.foodId);
      const per = { ...ingredientFromLine(lines[0], 'x'), ...(saved?.serving ? { serving: saved.serving } : {}) };
      const n = await qtySheet({ title: e.name || 'Food', food: per, initial: lines[0].qty * e.servings });
      if (!n) return;
      const l = { ...lineFromIngredient(per, n), name: lines[0].name };
      await store.updateEntry(date, normalizeEntry({ ...e, kcal: l.kcal, protein: l.protein, carbs: l.carbs, fat: l.fat, servings: 1, ingredients: [l] }));
    } else if (lines.length) {
      const r = await mealSheet({ meal: { title: e.name, ingredients: lines }, mode: 'entry', servings: e.servings });
      if (!r) return;
      const next = normalizeEntry({ ...e, name: r.title, ...r.totals, kcalCalc: false, servings: r.servings, ingredients: r.lines });
      if (next) await store.updateEntry(date, next);
    } else {
      const r = await quickAddSheet({ entry: e });
      if (!r) return;
      const next = normalizeEntry({ ...e, ...r.values });
      if (next) await store.updateEntry(date, next);
    }
    draw(`[data-fkey="${CSS.escape(`${e.id}:more`)}"]`);
    toast('Entry saved');
  }

  async function removeEntry(e) {
    const gone = await store.deleteEntry(date, e.id);
    draw(`[data-fkey="sec-${sectionOf(e)}"]`);
    if (gone) toast(`Deleted ${e.name || 'entry'}`, { timeout: 6000, action: { label: 'Undo', run: async () => { await store.restoreEntry(date, gone); draw(); } } });
  }

  // ---------- 6. this week ----------
  function strip() {
    const tg = store.foodTargetsNow();
    const today = todayISO();
    const proteinOnly = po();
    const w = weekStrip(store.state.foodLog, date, { weekStartsOn: store.state.settings.weekStartsOn, today, target: proteinOnly ? null : tg.kcal });
    const pmax = Math.max(tg.protein?.hi ?? 0, ...w.days.map((d) => d.protein ?? 0)) * 1.1 || 1;
    const targetFrac = proteinOnly ? (tg.protein ? tg.protein.lo / pmax : null) : w.targetFrac;
    const targetText = targetFrac == null ? null : proteinOnly ? `Target ${int.format(tg.protein.lo)} g` : `Target ${int.format(tg.kcal)}`;
    return h('section', { class: 'card food-strip', id: 'food-strip', 'aria-labelledby': 'food-strip-h' },
      h('div', { class: 'food-strip-head' },
        h('h2', { id: 'food-strip-h' }, w.thisWeek ? 'This week' : `Week of ${formatShort(w.start, today)}`),
        targetText ? h('span', { class: 'food-strip-key num', id: 'food-strip-key' }, h('span', { class: 'food-strip-key-line', 'aria-hidden': 'true' }), targetText) : null),
      h('div', { class: 'food-strip-plot' },
        // The dashed target line sits behind the bars (it never covers one) and inside the plot: the scale reaches past
        // the target and the tallest day (weekStrip), so no bar is ever cut off at the top. Its label is in the heading.
        targetFrac != null ? h('span', { class: 'food-strip-target', id: 'food-strip-target', 'aria-hidden': 'true', style: `top:calc(6px + 56px * ${(1 - Math.min(1, targetFrac)).toFixed(4)})` }) : null,
        h('div', { class: 'food-strip-cols', role: 'list' }, w.days.map((d) => {
          const frac = proteinOnly ? (d.logged ? d.protein / pmax : null) : d.frac;
          const over = !proteinOnly && d.over;
          const v = proteinOnly ? (d.logged ? `${one.format(d.protein)} g protein` : null) : (d.logged ? `${int.format(d.kcal)} kcal${over ? ', over target' : ''}, ${one.format(d.protein)} g protein` : null);
          return h('div', { role: 'listitem', class: 'food-strip-item' }, h('button', {
            type: 'button', class: `food-strip-day${d.isToday ? ' today' : ''}${d.selected ? ' selected' : ''}${d.logged ? '' : ' none'}`,
            'aria-current': d.selected ? 'date' : null, dataset: { day: d.date, fkey: `strip-${d.date}` },
            'aria-label': `${formatDayTitle(d.date)}${d.isToday ? ', today' : ''}: ${v ?? 'not logged'}`,
            onclick: () => { if (d.date !== date) go(d.date); },
          },
          h('span', { class: 'food-strip-box', 'aria-hidden': 'true' },
            frac != null ? h('span', { class: `food-strip-bar${over ? ' over' : ''}`, style: `height:${Math.max(4, Math.min(100, frac * 100))}%` }) : h('span', { class: 'food-strip-empty' })),
          h('span', { class: 'food-strip-label', 'aria-hidden': 'true' }, weekday(d.date).slice(0, 3)),
          h('span', { class: 'food-strip-num num', 'aria-hidden': 'true' }, d.logged ? (proteinOnly ? one.format(d.protein) : (d.kcal >= 1000 ? `${one.format(d.kcal / 1000)}k` : int.format(d.kcal))) : '–')));
        }))),
      h('p', { class: 'fine num', id: 'food-strip-cap' }, weekCaption(w, { proteinOnly, int: (n) => int.format(n), one: (n) => one.format(n) })));
  }

  // ---------- copying a day (from the ⋯ menu) ----------
  async function copyYesterday() {
    const from = addDays(date, -1);
    let copies;
    try { copies = await store.copyDay(from, date); } catch (err) { toast(err.message); return; }
    draw();
    toast(`Copied ${copies.length} from ${formatDayTitle(from)}`, { timeout: 6000, action: { label: 'Undo', run: async () => { await undoCopy(date, copies); draw(); } } });
  }
  async function copyTo() {
    const to = await dateSheet({ title: 'Copy this day to…', value: addDays(date, 1), confirm: 'Copy' });
    if (!to) return;
    if (to === date) { toast('Pick another day.'); return; }
    let copies;
    try { copies = await store.copyDay(date, to); } catch (err) { toast(err.message); return; }
    toast(`Copied ${copies.length} to ${formatDayTitle(to)}`, { timeout: 6000, action: { label: 'Undo', run: () => undoCopy(to, copies) } });
  }
  const undoCopy = async (day, copies) => {
    const ids = new Set(copies.map((c) => c.id));
    await store.setDayEntries(day, store.entriesOn(day).filter((e) => !ids.has(e.id)));
  };

  draw();
  return undefined;
}
