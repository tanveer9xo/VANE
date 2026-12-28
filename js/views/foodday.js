// The Food screen (1.22, redesigned in 1.23): #/food/YYYY-MM-DD. Top to bottom: a header band in the Food colour (the
// date, "1,840 kcal left" with a ring and "Target 2,150, edit", protein against its labelled range), this week's strip,
// quick add (kcal + protein + Add), Frequent chips, the day's entries by section (each with its own +), and copying a day
// when there is something to copy. Adding goes through the picker (foodpicker.js).
import { h, icon, toast, sheet, fill } from '../ui.js';
import * as store from '../store.js';
import {
  dayTotals, entryTotals, lineText, normalizeEntry, groupBySection, sectionOf, sectionAt, SECTIONS, SECTION_LABELS, kcalLeft, proteinLeft,
  weekStrip, weekCaption, frequentItems, readQuickAdd, FOOD_LIMITS, ingredientFromLine, lineFromIngredient, qtyText,
} from '../food.js';
import { totalsText, dayLabel, int, one, po, ring } from './food.js';
import { quickAddSheet, mealSheet, dateSheet, targetSheet, qtySheet } from './foodsheets.js';
import { openPicker } from './foodpicker.js';
import { chipList, loggedToast } from './foodcard.js';
import { todayISO, addDays, isValidISODate, formatDayTitle, formatShort, parseISODate } from '../dates.js';

const weekday = (d) => parseISODate(d).toLocaleDateString(undefined, { weekday: 'short' });

export function renderFood(root, dateArg) {
  const date = isValidISODate(dateArg) ? dateArg : todayISO();
  const view = h('div', { class: 'view food-view' });
  root.append(view);
  if (!store.foodOn()) {
    view.append(h('header', { class: 'topbar' }, h('a', { class: 'icon-btn', href: `#/day/${date}`, 'aria-label': 'Back to the day' }, icon('chevL')), h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Food'))),
      h('section', { class: 'card' }, h('p', {}, 'The food log is off.'), h('a', { class: 'btn primary', href: '#/settings/food' }, 'Turn it on in Settings')));
    return undefined;
  }
  const open = new Set(); // expanded entries
  const go = (d) => location.replace(`#/food/${d}`);
  // Slots, so the quick-add form (and the keyboard on it) survives every redraw.
  const slot = (id) => h('div', { class: 'food-slot', id });
  const s = { band: slot('food-band-slot'), strip: slot('food-strip-slot'), freq: slot('food-freq-slot'), secs: slot('food-secs-slot'), copy: slot('food-copy-slot') };
  const quick = quickCard();
  view.append(
    h('header', { class: 'topbar' },
      h('a', { class: 'icon-btn', href: `#/day/${date}`, 'aria-label': 'Back to the day' }, icon('chevL')),
      h('div', { class: 'topbar-title' }, h('h1', { tabindex: '-1' }, 'Food'))),
    s.band, s.strip, quick.el, s.freq, s.secs, s.copy);

  function draw(focusSel = null) {
    const keep = focusSel ?? (document.activeElement?.dataset?.fkey && !quick.el.contains(document.activeElement) ? `[data-fkey="${CSS.escape(document.activeElement.dataset.fkey)}"]` : null);
    fill(s.band, band());
    fill(s.strip, strip());
    fill(s.freq, frequent());
    fill(s.secs, sections());
    fill(s.copy, copyActions() ?? '');
    quick.paint();
    if (keep) view.querySelector(keep)?.focus({ preventScroll: true });
  }
  const pick = async (section) => { await openPicker({ date, section }); draw(); };

  // ---------- a) the header band ----------
  function band() {
    const t = dayTotals(store.entriesOn(date));
    const tg = store.foodTargetsNow();
    const proteinOnly = po();
    const left = kcalLeft(t.kcal, tg.kcal);
    const pLeft = proteinLeft(t.protein, tg);
    const editTarget = async () => { if (await targetSheet()) { draw('#food-target'); toast('Target saved'); } };
    const targetLink = (text) => h('button', { class: 'food-band-link', type: 'button', id: 'food-target', dataset: { fkey: 'target' }, onclick: editTarget }, text);
    const kcalTargetText = tg.kcal ? `Target ${int.format(tg.kcal)}, edit` : 'Set a calorie target';
    const main = proteinOnly
      ? h('div', { class: 'food-band-main' },
        h('div', { class: 'food-band-text' },
          h('p', { class: 'food-big num', id: 'food-left' }, tg.protein ? (pLeft > 0 ? `${one.format(pLeft)} g protein to go` : 'Protein target reached') : `${one.format(t.protein)} g protein`),
          h('p', { class: 'food-band-line' }, targetLink(tg.protein ? `Target ${int.format(tg.protein.lo)} g, edit` : 'Set a protein target'))))
      : h('div', { class: 'food-band-main' },
        tg.kcal ? h('span', { class: 'food-band-ring' }, ring(t.kcal / tg.kcal, { size: 84, stroke: 9, over: !!left?.over }),
          h('span', { class: 'ring-num num', 'aria-hidden': 'true' }, int.format(t.kcal), h('small', {}, 'eaten'))) : null,
        h('div', { class: 'food-band-text' },
          h('p', { class: 'food-big num', id: 'food-left' }, left ? `${int.format(left.value)} kcal ${left.over ? 'over' : 'left'}` : `${int.format(t.kcal)} kcal eaten`),
          left ? h('p', { class: 'sr-only' }, `${int.format(t.kcal)} kcal eaten`) : null,
          h('p', { class: 'food-band-line' }, targetLink(kcalTargetText))));
    return h('section', { class: 'card food-band', id: 'food-band', 'aria-label': `Food on ${formatDayTitle(date)}` },
      h('nav', { class: 'food-datenav', 'aria-label': 'Day' },
        h('button', { class: 'icon-btn food-day-step', type: 'button', 'aria-label': `Previous day, ${formatDayTitle(addDays(date, -1))}`, dataset: { fkey: 'prev' }, onclick: () => go(addDays(date, -1)) }, icon('chevL')),
        h('button', {
          class: 'food-date', type: 'button', id: 'food-date', dataset: { fkey: 'date' },
          onclick: async () => { const d = await dateSheet({ title: 'Go to a day', value: date }); if (d) go(d); },
        }, h('span', {}, dayLabel(date))),
        h('button', { class: 'icon-btn food-day-step', type: 'button', 'aria-label': `Next day, ${formatDayTitle(addDays(date, 1))}`, dataset: { fkey: 'next' }, onclick: () => go(addDays(date, 1)) }, icon('chevR'))),
      main,
      proteinBar(t.protein, tg),
      // Carbs and fat (only when logged): amber and teal, each with its label and number.
      t.carbs || t.fat ? h('p', { class: 'food-macros', id: 'food-macros' },
        [['carbs', 'Carbs', t.carbs], ['fat', 'Fat', t.fat]].filter(([, , v]) => v).map(([k, label, v]) => h('span', { class: `food-macro ${k}`, dataset: { macro: k } },
          h('span', { class: 'food-macro-dot', 'aria-hidden': 'true' }), `${label} `, h('strong', { class: 'num' }, `${one.format(v)} g`)))) : null,
      tg.floorNote ? h('p', { class: 'food-band-note', id: 'food-floor' }, icon('info'), ' ', tg.floorNote) : null,
      !tg.kcal && !tg.protein ? h('p', { class: 'food-band-note' }, 'No targets yet: set one above, or switch on Nutrition in Settings for an estimate.') : null);
  }

  /** Protein against its range: the bar runs past the high end; both ends are marked AND labelled with their numbers. */
  function proteinBar(value, tg) {
    if (!tg.protein) return h('p', { class: 'food-band-line num', id: 'food-protein' }, `Protein ${one.format(value)} g`);
    const { lo, hi } = tg.protein;
    const togo = Math.max(0, lo - value);
    const head = `${one.format(value)} of ${int.format(lo)}${hi !== lo ? `–${int.format(hi)}` : ''} g${togo > 0 ? `, ${one.format(togo)} g to go` : ''}`;
    const max = Math.max(hi * 1.15, value, 1);
    const pct = (v) => Math.min(100, (v / max) * 100);
    const close = hi !== lo && pct(hi) - pct(lo) < 14;
    const marks = hi !== lo && !close
      ? [['lo', lo, `${int.format(lo)}`], ['hi', hi, `${int.format(hi)}`]]
      : [['lo', lo, hi !== lo ? `${int.format(lo)}–${int.format(hi)}` : `${int.format(lo)}`]];
    return h('div', { class: 'food-protein', id: 'food-protein' },
      h('div', { class: 'food-protein-head' }, h('span', {}, 'Protein'), h('span', { class: 'num', id: 'food-protein-text' }, head)),
      h('div', {
        class: 'food-track', role: 'progressbar', 'aria-label': 'Protein', 'aria-valuemin': '0', 'aria-valuemax': String(lo), 'aria-valuenow': String(Math.min(value, lo)),
        'aria-valuetext': `${head}${hi !== lo ? `. Target range ${lo} to ${hi} g` : ''}`,
      },
      h('span', { class: `food-fill${value >= lo ? ' reached' : ''}`, style: `width:${pct(value)}%` }),
      h('span', { class: 'food-mark', style: `left:${pct(lo)}%` }),
      hi !== lo ? h('span', { class: 'food-mark', style: `left:${pct(hi)}%` }) : null),
      h('div', { class: 'food-mark-labels', 'aria-hidden': 'true' }, marks.map(([k, v, label]) => {
        const at = close && hi !== lo ? (pct(lo) + pct(hi)) / 2 : pct(v);
        return h('span', { class: `food-mark-label${at > 88 ? ' end' : at < 12 ? ' start' : ''}`, dataset: { mark: k }, style: `left:${at}%` }, label);
      })));
  }

  // ---------- b) this week ----------
  function strip() {
    const tg = store.foodTargetsNow();
    const today = todayISO();
    const proteinOnly = po();
    const w = weekStrip(store.state.foodLog, date, { weekStartsOn: store.state.settings.weekStartsOn, today, target: proteinOnly ? null : tg.kcal });
    const pmax = Math.max(tg.protein?.hi ?? 0, ...w.days.map((d) => d.protein ?? 0)) * 1.1 || 1;
    const targetFrac = proteinOnly ? (tg.protein ? tg.protein.lo / pmax : null) : w.targetFrac;
    return h('section', { class: 'card food-strip', id: 'food-strip', 'aria-labelledby': 'food-strip-h' },
      h('div', { class: 'food-strip-head' },
        h('h2', { id: 'food-strip-h' }, w.thisWeek ? 'This week' : `Week of ${formatShort(w.start, today)}`)),
      h('div', { class: 'food-strip-plot' },
        // One dashed target line across the plot only (first bar to last), drawn above the columns, with its label.
        targetFrac != null ? h('span', { class: 'food-strip-target', id: 'food-strip-target', 'aria-hidden': 'true', style: `top:calc(6px + 64px * ${(1 - Math.min(1, targetFrac)).toFixed(4)})` },
          h('span', { class: 'food-strip-target-label num' }, proteinOnly ? `Target ${int.format(tg.protein.lo)} g` : `Target ${int.format(tg.kcal)}`)) : null,
        h('div', { class: 'food-strip-cols', role: 'list' }, w.days.map((d) => {
          const frac = proteinOnly ? (d.logged ? d.protein / pmax : null) : d.frac;
          const v = proteinOnly ? (d.logged ? `${one.format(d.protein)} g protein` : null) : (d.logged ? `${int.format(d.kcal)} kcal, ${one.format(d.protein)} g protein` : null);
          return h('div', { role: 'listitem', class: 'food-strip-item' }, h('button', {
            type: 'button', class: `food-strip-day${d.isToday ? ' today' : ''}${d.selected ? ' selected' : ''}${d.logged ? '' : ' none'}`,
            'aria-current': d.selected ? 'date' : null, dataset: { day: d.date, fkey: `strip-${d.date}` },
            'aria-label': `${formatDayTitle(d.date)}${d.isToday ? ', today' : ''}: ${v ?? 'not logged'}`,
            onclick: () => { if (d.date !== date) go(d.date); },
          },
          h('span', { class: 'food-strip-box', 'aria-hidden': 'true' },
            frac != null ? h('span', { class: 'food-strip-bar', style: `height:${Math.max(4, Math.min(100, frac * 100))}%` }) : h('span', { class: 'food-strip-empty' })),
          h('span', { class: 'food-strip-label', 'aria-hidden': 'true' }, weekday(d.date).slice(0, 3)),
          h('span', { class: 'food-strip-num num', 'aria-hidden': 'true' }, d.logged ? (proteinOnly ? one.format(d.protein) : (d.kcal >= 1000 ? `${one.format(d.kcal / 1000)}k` : int.format(d.kcal))) : '–')));
        }))),
      h('p', { class: 'fine num', id: 'food-strip-cap' }, weekCaption(w, { proteinOnly, int: (n) => int.format(n), one: (n) => one.format(n) })));
  }

  // ---------- c) quick add ----------
  function quickCard() {
    let section = null; // chosen under More; else from the time of day
    const num = (id, placeholder, label) => h('input', { id, class: 'food-num', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', placeholder, 'aria-label': label });
    const kcal = num('fq-kcal', 'kcal', 'Calories, kcal');
    const protein = num('fq-protein', 'g', 'Protein, g');
    const carbs = num('fq-carbs', 'g', 'Carbs, g');
    const fat = num('fq-fat', 'g', 'Fat, g');
    const name = h('input', { id: 'fq-name', class: 'food-text', type: 'text', maxlength: String(FOOD_LIMITS.name), autocomplete: 'off', enterkeyhint: 'done', placeholder: 'e.g. Paneer tikka' });
    const err = h('p', { class: 'food-err', id: 'fq-err', role: 'alert', hidden: true });
    const secBtns = SECTIONS.map((x) => h('button', { type: 'button', class: 'seg-btn', dataset: { section: x }, onclick: () => { section = x; paintSec(); } }, SECTION_LABELS[x]));
    const paintSec = () => secBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.section === (section ?? sectionAt()))));
    const fields = h('div', { class: 'food-quick-row' },
      h('div', { class: 'food-field', id: 'fq-kcal-f' }, h('label', { for: 'fq-kcal' }, 'Calories'), kcal),
      h('div', { class: 'food-field' }, h('label', { for: 'fq-protein' }, 'Protein'), protein),
      h('button', { class: 'btn primary food-quick-add', type: 'submit', id: 'fq-add' }, icon('plus'), 'Add'));
    const more = h('details', { class: 'food-more', id: 'fq-more' },
      h('summary', {}, 'More: name, carbs, fat, meal'),
      h('div', { class: 'food-grid' },
        h('div', { class: 'food-field wide' }, h('label', { for: 'fq-name' }, 'Name', h('small', { class: 'muted' }, ' (saved to Foods for next time)')), name),
        h('div', { class: 'food-field' }, h('label', { for: 'fq-carbs' }, 'Carbs', h('span', { class: 'muted' }, ' g')), carbs),
        h('div', { class: 'food-field' }, h('label', { for: 'fq-fat' }, 'Fat', h('span', { class: 'muted' }, ' g')), fat),
        h('div', { class: 'food-field wide' }, h('span', { class: 'label', id: 'fq-sec-l' }, 'Meal'), h('div', { class: 'seg food-sections-seg', role: 'group', 'aria-labelledby': 'fq-sec-l' }, secBtns))));
    const form = h('form', {
      class: 'card food-quick', id: 'food-quick', novalidate: true, 'aria-labelledby': 'fq-h',
      onsubmit: async (e) => {
        e.preventDefault();
        const proteinOnly = po();
        const r = readQuickAdd({ name: name.value, kcal: proteinOnly ? '' : kcal.value, protein: protein.value, carbs: carbs.value, fat: fat.value }, { proteinOnly });
        [kcal, protein, carbs, fat].forEach((i) => i.setAttribute('aria-invalid', 'false'));
        if (r.error) {
          err.hidden = false; err.textContent = r.error;
          const f = { kcal, protein, carbs, fat }[r.field];
          if (f) { f.setAttribute('aria-invalid', 'true'); if (f === carbs || f === fat) more.open = true; f.focus(); }
          return;
        }
        err.hidden = true;
        const sec = section ?? sectionAt();
        let res;
        try { res = await store.quickLog(date, r.values, sec); } catch (x) { err.hidden = false; err.textContent = x.message; return; }
        const label = r.values.name || 'Food';
        [kcal, protein, name, carbs, fat].forEach((i) => { i.value = ''; });
        draw();
        (proteinOnly ? protein : kcal).focus({ preventScroll: true }); // the keyboard stays up for the next one
        loggedToast(`Added ${label} to ${SECTION_LABELS[sec]}${res.created ? ', saved to Foods' : ''}`, res.undo, () => draw());
      },
    },
    h('h2', { id: 'fq-h' }, 'Quick add'),
    fields, more, err);
    return {
      el: form,
      paint: () => { const p = po(); form.querySelector('#fq-kcal-f').hidden = p; fields.classList.toggle('protein-only', p); paintSec(); },
    };
  }

  // ---------- d) frequent ----------
  function frequent() {
    const items = frequentItems(store.state.meals, store.foods(), 8);
    return h('section', { class: 'card food-freq', id: 'food-freq', 'aria-labelledby': 'food-freq-h' },
      h('h2', { id: 'food-freq-h' }, 'Frequent'),
      items.length
        ? [chipList(items, { date, after: () => draw(), id: 'food-chips' }), h('p', { class: 'fine' }, 'Tap to log one serving. For another amount, tap the arrow or press and hold.')]
        : h('p', { class: 'muted', id: 'food-freq-empty' }, 'What you log most shows up here for one tap. Start with + by a meal below: everyday foods like roti, dal and eggs are ready to pick.'));
  }

  // ---------- e) the day by section ----------
  function sections() {
    const groups = groupBySection(store.entriesOn(date));
    return h('div', { class: 'food-secs', id: 'food-entries' }, groups.map((gp) => {
      const label = SECTION_LABELS[gp.section];
      if (!gp.entries.length) {
        return h('button', {
          class: 'food-sec-empty', type: 'button', dataset: { section: gp.section, fkey: `sec-${gp.section}` }, 'aria-label': `Add to ${label}`,
          onclick: () => pick(gp.section),
        }, icon('plus'), h('span', {}, label), h('small', {}, 'Add'));
      }
      return h('section', { class: 'card food-sec', dataset: { section: gp.section }, 'aria-labelledby': `food-sec-${gp.section}` },
        h('div', { class: 'food-sec-head' },
          h('h2', { id: `food-sec-${gp.section}` }, label),
          h('span', { class: 'food-sec-total num' }, totalsText(gp.totals)),
          h('button', { class: 'icon-btn food-sec-add', type: 'button', 'aria-label': `Add to ${label}`, dataset: { fkey: `sec-${gp.section}`, sectionAdd: gp.section }, onclick: () => pick(gp.section) }, icon('plus'))),
        h('ul', { class: 'food-list' }, gp.entries.map(entryRow)));
    }));
  }

  function entryRow(e) {
    const t = entryTotals(e);
    const expanded = open.has(e.id);
    const lines = e.ingredients ?? [];
    const single = lines.length === 1 && !!e.foodId;
    const amount = single ? qtyText(lines[0].qty * e.servings, lines[0].unit) : e.servings !== 1 ? `× ${one.format(e.servings)}` : null;
    const expandable = lines.length > 1 || (lines.length === 1 && !single);
    return h('li', { class: `food-entry${expanded ? ' open' : ''}`, dataset: { entry: e.id } },
      h('div', { class: 'food-entry-row' },
        h('button', {
          class: 'food-entry-main', type: 'button', 'aria-expanded': expandable ? String(expanded) : null, dataset: { fkey: `${e.id}:open` },
          onclick: () => { if (!expandable) { editEntry(e); return; } if (expanded) open.delete(e.id); else open.add(e.id); draw(); },
        },
        h('span', { class: 'food-entry-name' }, e.name || 'Food', amount ? h('span', { class: 'muted num food-entry-amt' }, ` ${amount}`) : null),
        h('span', { class: 'food-entry-sum num' }, totalsText(t), e.kcalCalc && !po() ? h('span', { class: 'calc-tag' }, 'calculated') : null),
        expandable ? icon(expanded ? 'chevU' : 'chevD', 'food-chev') : null),
        h('button', { class: 'icon-btn subtle', type: 'button', 'aria-label': `${e.name || 'Food'} options`, dataset: { fkey: `${e.id}:more` }, onclick: () => entryMenu(e) }, icon('more'))),
      expanded && expandable ? h('ul', { class: 'food-lines-view' }, lines.map((l) => h('li', { class: 'num' }, lineText(l, { proteinOnly: po() })))) : null);
  }

  function entryMenu(e) {
    const cur = sectionOf(e);
    sheet({
      title: e.name || 'Food',
      build: (close) => h('div', { class: 'stack' },
        h('div', { class: 'menu' },
          h('button', { class: 'menu-item', type: 'button', id: 'em-edit', onclick: () => { close(); editEntry(e); } }, icon('note'), h('span', {}, 'Edit')),
          h('button', { class: 'menu-item danger', type: 'button', id: 'em-delete', onclick: () => { close(); removeEntry(e); } }, icon('trash'), h('span', {}, 'Delete'))),
        h('div', { class: 'food-field wide' }, h('span', { class: 'label', id: 'em-move-l' }, 'Move to'),
          h('div', { class: 'seg food-sections-seg', role: 'group', 'aria-labelledby': 'em-move-l', id: 'em-move' }, SECTIONS.map((x) => h('button', {
            type: 'button', class: 'seg-btn', 'aria-pressed': String(x === cur), dataset: { moveTo: x },
            onclick: async () => { close(); if (x === cur) return; await store.updateEntry(date, normalizeEntry({ ...e, section: x })); draw(); toast(`Moved to ${SECTION_LABELS[x]}`); },
          }, SECTION_LABELS[x]))))),
    });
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
    draw(`[data-entry="${CSS.escape(e.id)}"] .food-entry-main`);
    toast('Entry saved');
  }

  async function removeEntry(e) {
    const gone = await store.deleteEntry(date, e.id);
    draw(`[data-fkey="sec-${sectionOf(e)}"]`);
    if (gone) toast(`Deleted ${e.name || 'entry'}`, { timeout: 6000, action: { label: 'Undo', run: async () => { await store.restoreEntry(date, gone); draw(); } } });
  }

  // ---------- f) copy (only when there is something to copy) ----------
  function copyActions() {
    const y = addDays(date, -1);
    const hasY = store.entriesOn(y).length > 0;
    const has = store.entriesOn(date).length > 0;
    if (!hasY && !has) return null;
    return h('div', { class: 'food-actions', id: 'food-copy' },
      hasY ? h('button', { class: 'btn small soft', type: 'button', id: 'food-copy-y', dataset: { fkey: 'copy-y' }, onclick: copyYesterday }, icon('copy'), date === todayISO() ? 'Copy yesterday' : `Copy ${formatDayTitle(y)}`) : null,
      has ? h('button', { class: 'btn small soft', type: 'button', id: 'food-copy-to', dataset: { fkey: 'copy-to' }, onclick: copyTo }, icon('calendar'), 'Copy day to…') : null);
  }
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
