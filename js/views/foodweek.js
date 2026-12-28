// Progress → Food (1.22): #/progress/~food. Weekly averages over logged days, daily bars for the last 4 weeks (with a
// table twin), bodyweight from the Body log (7-day average, weekly change only with 3+ weigh-ins), and the "Cut check".
import { h, icon } from '../ui.js';
import * as store from '../store.js';
import { recentWeeks, weeklyWeightChange, weightSeries, cutCheck, MIN_WEIGH_INS } from '../food.js';
import { exerciseUsage, exerciseHistory } from '../stats.js';
import { dayBars, lineChart } from '../chart.js';
import { exName } from '../library.js';
import { fmtW, fmtWU, toShownW, wUnit } from '../units.js';
import { todayISO, addDays, formatShort } from '../dates.js';
import { int, one, po } from './food.js';

const signed = (n, f) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${f(Math.abs(n))}`;

export function renderFoodWeek(view) {
  const today = todayISO();
  if (!store.foodOn()) {
    view.append(h('section', { class: 'card' }, h('p', {}, 'The food log is off.'), h('a', { class: 'btn primary', href: '#/settings/food' }, 'Turn it on in Settings')));
    return undefined;
  }
  const proteinOnly = po();
  const tg = store.foodTargetsNow();
  const weeks = recentWeeks(store.state.foodLog, today, store.state.settings.weekStartsOn, 4);
  const now = weeks.at(-1);
  const avgLine = (w) => [proteinOnly ? null : (w.kcal != null ? `${int.format(w.kcal)}${tg.kcal ? ` / ${int.format(tg.kcal)}` : ''} kcal` : null),
    w.protein != null ? `protein ${one.format(w.protein)}${tg.protein ? ` / ${int.format(tg.protein.lo)}` : ''} g` : null].filter(Boolean).join(', ');
  const loggedText = (w) => `${w.logged} of ${w.counted < 7 ? `${w.counted} days so far` : '7 days'} logged`;

  // ---- this week and the last 4 ----
  const weekCard = h('section', { class: 'card food-week', id: 'food-week', 'aria-labelledby': 'fw-h' },
    h('h2', { id: 'fw-h' }, 'This week'),
    now.logged ? h('p', { class: 'food-week-avg num', id: 'fw-avg' }, `Average ${avgLine(now)}`) : h('p', { class: 'muted', id: 'fw-avg' }, 'Nothing logged this week yet.'),
    h('p', { class: 'fine', id: 'fw-logged' }, `${loggedText(now)}. Averages count logged days only.`),
    h('table', { class: 'data-table food-weeks', id: 'fw-table' },
      h('caption', { class: 'sr-only' }, 'Average per logged day, last 4 weeks'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Week of'), proteinOnly ? null : h('th', { scope: 'col', class: 'n' }, 'kcal'), h('th', { scope: 'col', class: 'n' }, 'Protein'), h('th', { scope: 'col', class: 'n' }, 'Logged'))),
      h('tbody', {}, [...weeks].reverse().map((w) => h('tr', {},
        h('th', { scope: 'row' }, formatShort(w.start, today)),
        proteinOnly ? null : h('td', { class: 'n num' }, w.kcal != null ? int.format(w.kcal) : '–'),
        h('td', { class: 'n num' }, w.protein != null ? `${one.format(w.protein)} g` : '–'),
        h('td', { class: 'n num' }, `${w.logged}/${w.counted}`))))));

  // ---- daily bars, last 4 weeks ----
  const days = weeks.flatMap((w) => w.days).filter((d) => !d.future);
  const charts = h('section', { class: 'card', 'aria-labelledby': 'fc-h' },
    h('h2', { id: 'fc-h' }, 'Last 4 weeks'),
    proteinOnly ? null : h('h3', { class: 'food-sub' }, 'Calories'),
    proteinOnly ? null : dayBars(days.map((d) => ({ date: d.date, value: d.kcal })), { label: 'Calories per day, last 4 weeks', valueName: 'kcal', format: (v) => `${int.format(v)} kcal`, target: tg.kcal, targetName: 'Target' }),
    h('h3', { class: 'food-sub' }, 'Protein'),
    dayBars(days.map((d) => ({ date: d.date, value: d.protein })), { label: 'Protein per day, last 4 weeks', valueName: 'Protein', format: (v) => `${one.format(v)} g`, target: tg.protein?.lo ?? null, targetName: 'Target' }));

  // ---- bodyweight (the Body log) ----
  const body = store.bodyEntries().filter((e) => e.weight != null);
  const from = weeks[0].start;
  const series = weightSeries(body, from, today);
  const change = weeklyWeightChange(body, now.start, today);
  const shownKg = (kg) => `${fmtW(kg, 1)} ${wUnit()}`;
  const weightCard = h('section', { class: 'card', id: 'food-weight', 'aria-labelledby': 'fwt-h' },
    h('div', { class: 'section-head' }, h('h2', { id: 'fwt-h' }, 'Bodyweight'), h('a', { class: 'btn small subtle', href: `#/progress/~body/${today}` }, 'Log weigh-in')),
    series.length >= 2
      ? lineChart(series.map((p) => ({ date: p.date, value: Math.round(toShownW(p.value) * 10) / 10, line: p.line == null ? null : Math.round(toShownW(p.line) * 10) / 10 })), { label: 'Bodyweight, last 4 weeks', valueName: 'Weigh-in', lineName: '7-day average', format: (v) => `${one.format(v)} ${wUnit()}` })
      : h('p', { class: 'muted' }, 'Weigh in on a few days to see the trend here (Progress → Body).'),
    h('p', { class: 'fine', id: 'fwt-change' }, change
      ? `This week: ${signed(change.change, shownKg)} on the 7-day average (${change.weighIns} weigh-ins).`
      : `A weekly change shows once there are at least ${MIN_WEIGH_INS} weigh-ins this week and ${MIN_WEIGH_INS} the week before.`));

  // ---- cut check ----
  const usage = [...exerciseUsage(store.allSessions(), today).values()]
    .filter((u) => u.lastDate >= addDays(today, -27) && store.mechanicFor(u.name) === 'compound')
    .sort((a, b) => b.count - a.count).slice(0, 3);
  const lifts = usage.map((u) => ({ name: u.name, history: exerciseHistory(store.allSessions(), u.key, { today }) }));
  const cc = cutCheck(body, lifts, today);
  const cut = h('section', { class: 'card food-cut', id: 'food-cut', 'aria-labelledby': 'fcut-h' },
    h('h2', { id: 'fcut-h' }, 'Cut check', h('span', { class: 'tag-guide' }, 'A guide')),
    cc ? [
      h('p', { class: 'food-cut-line num', id: 'fcut-line' }, `Bodyweight ${signed(cc.weightChange, shownKg)}, strength ${cc.strengthPct > 0 ? '+' : cc.strengthPct < 0 ? '−' : '±'}${Math.abs(cc.strengthPct)}%`),
      h('p', { class: 'fine' }, 'Over the last 4 weeks: the change in your 7-day average bodyweight, and in your best est. 1RM (last 2 weeks against the 2 before) for:'),
      h('ul', { class: 'rows food-cut-lifts' }, cc.lifts.map((l) => h('li', { class: 'num' }, `${exName(l.name)}: ${fmtWU(l.before)} → ${fmtWU(l.after)} (${l.pct > 0 ? '+' : l.pct < 0 ? '−' : '±'}${Math.abs(l.pct)}%)`))),
      h('p', { class: 'fine' }, 'Weight and strength both move for many reasons (sleep, water, how a session went). Look at the trend over weeks, not one number.'),
    ] : h('p', { class: 'muted', id: 'fcut-wait' }, `Shows once there are ${MIN_WEIGH_INS}+ weigh-ins in the last 7 days and in the 7 days four weeks ago, and a compound lift logged in both halves of those 4 weeks.`));

  view.append(weekCard, charts, weightCard, cut);
  return undefined;
}
