// Progress → Food (1.22, redesigned in 1.23, 1.24.1): #/progress/~food. A Day / Week / Month toggle (today, the last 7
// or 30 days); tiles: kcal a day (averaged over logged days), protein, the weekly bodyweight change (only with enough
// weigh-ins) and the days-logged streak; for a week or month, four stacked charts on one date axis (calories with the
// target, over-target days amber and striped, and a 7-day average; protein with its target range; bodyweight's 7-day
// average; days logged) with a table twin; the macro split as a donut with its percentages in words; the Cut check.
import { h, icon } from '../ui.js';
import * as store from '../store.js';
import { chartDays, weightAvgSeries, weeklyWeightChange, cutCheck, MIN_WEIGH_INS, dayTotals, groupBySection, SECTION_LABELS } from '../food.js';
import { loggedStreak, macroSplit } from '../foodui.js';
import { exerciseUsage, exerciseHistory } from '../stats.js';
import { foodCharts, macroDonut } from '../foodchart.js';
import { exName } from '../library.js';
import { fmtW, fmtWU, toShownW, wUnit } from '../units.js';
import { todayISO, addDays } from '../dates.js';
import { int, one, po } from './food.js';

const signed = (n, f) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${f(Math.abs(n))}`;
let range = 'week'; // kept while the app is open

export function renderFoodWeek(view) {
  const today = todayISO();
  if (!store.foodOn()) {
    view.append(h('section', { class: 'card' }, h('p', {}, 'The food log is off.'), h('a', { class: 'btn primary', href: '#/settings/food' }, 'Turn it on in Settings')));
    return undefined;
  }
  const holder = h('div', { class: 'stack food-progress', id: 'food-progress' });
  view.append(holder);

  function draw() {
    const proteinOnly = po();
    const tg = store.foodTargetsNow();
    const days = range === 'day' ? 1 : range === 'week' ? 7 : 30;
    const from = addDays(today, -(days - 1));
    const rows = chartDays(store.state.foodLog, from, today);
    const body = store.bodyEntries().filter((e) => e.weight != null);
    const weights = weightAvgSeries(body, from, today);
    const logged = rows.filter((r) => r.logged);
    const avg = (k) => (logged.length ? logged.reduce((n, r) => n + r[k], 0) / logged.length : null);
    const kAvg = avg('kcal');
    const pAvg = avg('protein');
    const streak = loggedStreak(store.state.foodLog, today);
    const shownKg = (kg) => `${fmtW(kg, 1)} ${wUnit()}`;
    const change = weeklyWeightChange(body, addDays(today, -6), today);
    const span = { day: 'Today', week: 'Last 7 days', month: 'Last 30 days' }[range];
    const perDay = range === 'day' ? 'kcal today' : 'kcal a day';

    const seg = h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': 'Range' },
      [['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([id, label]) => h('button', {
        type: 'button', class: 'seg-btn', 'aria-pressed': String(range === id), dataset: { range: id },
        onclick: () => { range = id; draw(); holder.querySelector(`[data-range="${id}"]`)?.focus(); },
      }, label)));
    const tile = (id, v, l) => h('div', { class: 'food-tile', id }, h('span', { class: 'food-tile-v num' }, v), h('span', { class: 'food-tile-l' }, l));
    const summary = h('section', { class: 'card food-sum-card', id: 'food-sum', 'aria-labelledby': 'fsum-h' },
      h('h2', { id: 'fsum-h' }, span),
      seg,
      h('div', { class: 'food-tiles' },
        proteinOnly ? null : tile('fsum-kcal', logged.length ? int.format(Math.round(kAvg)) : '–', `${perDay}${tg.kcal ? `, target ${int.format(tg.kcal)}` : ''}`),
        tile('fsum-protein', logged.length ? `${one.format(pAvg)} g` : '–', `protein${range === 'day' ? ' today' : ' a day'}${tg.protein ? `, target ${tg.protein.lo}${tg.protein.hi !== tg.protein.lo ? `–${tg.protein.hi}` : ''} g` : ''}`),
        change ? tile('fsum-weight', signed(change.change, shownKg), 'bodyweight this week (7-day average)') : null,
        tile('fsum-streak', `${streak.days} ${streak.days === 1 ? 'day' : 'days'}`, streak.days && !streak.throughToday ? 'logged in a row (log today to keep it going)' : 'logged in a row')),
      range === 'day' ? null : h('p', { class: 'fine', id: 'fsum-logged' }, logged.length ? `Averages count logged days only: ${logged.length} of ${days} days logged.` : `Nothing logged in the ${span.toLowerCase()}.`),
      change ? null : h('p', { class: 'fine', id: 'fwt-change' }, `The weekly bodyweight change shows once there are at least ${MIN_WEIGH_INS} weigh-ins this week and ${MIN_WEIGH_INS} the week before.`));

    // The macro split over the range's logged days (its own card: a donut, with every number as text too).
    const sums = logged.reduce((t, r) => { const d = dayTotals(store.entriesOn(r.date)); return { protein: t.protein + d.protein, carbs: t.carbs + d.carbs, fat: t.fat + d.fat }; }, { protein: 0, carbs: 0, fat: 0 });
    const split = proteinOnly ? null : macroSplit(sums);
    const n = Math.max(1, logged.length);
    const perDayG = { protein: sums.protein / n, carbs: sums.carbs / n, fat: sums.fat / n };
    const donut = proteinOnly || !logged.length ? null : h('section', { class: 'card food-split-card', id: 'food-split', 'aria-labelledby': 'fsplit-h' },
      h('h2', { id: 'fsplit-h' }, 'Where the calories came from'),
      split
        ? [macroDonut(split, perDayG, { fmt: (v) => `${one.format(v)} g${range === 'day' ? '' : ' a day'}`, label: `Macro split, ${span.toLowerCase()}` }),
          h('p', { class: 'fine' }, 'Share of calories from protein, carbs and fat (4, 4 and 9 kcal a gram), from the grams you logged.')]
        : h('p', { class: 'muted', id: 'fsplit-none' }, 'Log protein, carbs or fat with your food to see the split here.'));

    let charts;
    if (!logged.length) {
      charts = h('section', { class: 'card food-empty', id: 'food-charts-empty' },
        icon('bowl'),
        h('h2', {}, range === 'day' ? 'Nothing logged today yet' : `Nothing logged in the ${span.toLowerCase()}`),
        h('p', { class: 'muted' }, 'Log what you eat on the Food screen and your calories, protein and bodyweight trend show up here, day by day.'),
        h('a', { class: 'btn primary', href: `#/food/${today}`, id: 'food-charts-go' }, icon('plus'), 'Log today’s food'));
    } else if (range === 'day') {
      // One day: no date axis to draw, so the day's meals as a table instead.
      const groups = groupBySection(store.entriesOn(today)).filter((gp) => gp.entries.length);
      charts = h('section', { class: 'card food-charts-card', id: 'food-day-table', 'aria-labelledby': 'fday-h' },
        h('h2', { id: 'fday-h' }, 'Today by meal'),
        h('table', { class: 'data-table', id: 'food-day-rows' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Meal'), proteinOnly ? null : h('th', { scope: 'col', class: 'n' }, 'kcal'), h('th', { scope: 'col', class: 'n' }, 'Protein'))),
          h('tbody', {}, groups.map((gp) => h('tr', {}, h('th', { scope: 'row' }, SECTION_LABELS[gp.section]),
            proteinOnly ? null : h('td', { class: 'n num' }, int.format(gp.totals.kcal ?? 0)), h('td', { class: 'n num' }, `${one.format(gp.totals.protein ?? 0)} g`))))),
        h('a', { class: 'btn small soft', href: `#/food/${today}` }, icon('bowl'), 'Open today’s food'));
    } else {
      charts = h('section', { class: 'card food-charts-card', id: 'food-charts', 'aria-labelledby': 'fch-h' },
        h('h2', { id: 'fch-h' }, 'Day by day'),
        foodCharts(rows.map((r, i) => ({ ...r, weight: weights[i].avg == null ? null : Math.round(toShownW(weights[i].avg) * 10) / 10, weighed: weights[i].weighed })), {
          target: tg.kcal, protein: tg.protein, proteinOnly, label: `Food, ${span.toLowerCase()}`,
          kcal: (v) => `${int.format(v)} kcal`, g: (v) => `${one.format(v)} g`, w: (v) => `${one.format(v)} ${wUnit()}`,
        }));
    }

    // ---- cut check ----
    const usage = [...exerciseUsage(store.allSessions(), today).values()]
      .filter((u) => u.lastDate >= addDays(today, -27) && store.mechanicFor(u.name) === 'compound')
      .sort((a, b) => b.count - a.count).slice(0, 3);
    const lifts = usage.map((u) => ({ name: u.name, history: exerciseHistory(store.allSessions(), u.key, { today }) }));
    const cc = cutCheck(body, lifts, today);
    const pct = (p) => `${p > 0 ? '+' : p < 0 ? '−' : '±'}${Math.abs(p)}%`;
    const cut = h('section', { class: 'card food-cut', id: 'food-cut', 'aria-labelledby': 'fcut-h' },
      h('h2', { id: 'fcut-h' }, 'Cut check', h('span', { class: 'tag-guide' }, 'A guide')),
      cc ? [
        h('div', { class: 'food-tiles', id: 'fcut-line' },
          h('div', { class: 'food-tile' }, h('span', { class: 'food-tile-v num' }, signed(cc.weightChange, shownKg)), h('span', { class: 'food-tile-l' }, 'bodyweight, 4 weeks')),
          h('div', { class: 'food-tile' }, h('span', { class: 'food-tile-v num' }, pct(cc.strengthPct)), h('span', { class: 'food-tile-l' }, 'strength (best est. 1RM)'))),
        h('ul', { class: 'rows food-cut-lifts' }, cc.lifts.map((l) => h('li', { class: 'num' }, `${exName(l.name)}: ${fmtWU(l.before)} → ${fmtWU(l.after)} (${pct(l.pct)})`))),
        h('p', { class: 'fine' }, 'The change in your 7-day average bodyweight over 4 weeks, beside your best est. 1RM in the last 2 weeks against the 2 before. Weight and strength both move for many reasons (sleep, water, how a session went): look at the trend over weeks, not one number.'),
      ] : [
        h('p', { class: 'muted', id: 'fcut-wait' }, 'Not enough data yet. This compares your bodyweight with your strength while you eat less, so it needs a few weeks of both:'),
        h('ul', { class: 'food-cut-needs' },
          h('li', {}, `${MIN_WEIGH_INS}+ weigh-ins in the last 7 days, and in the 7 days four weeks ago`),
          h('li', {}, 'A compound lift (squat, bench, row …) logged in both halves of those 4 weeks')),
        h('a', { class: 'btn small soft', href: `#/progress/~body/${today}` }, icon('scale'), 'Log a weigh-in'),
      ]);
    holder.replaceChildren(...[summary, charts, donut, cut].filter(Boolean));
  }
  draw();
  return undefined;
}
