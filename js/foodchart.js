// Food charts (1.23, Progress → Food): four stacked inline-SVG panels on ONE date axis (never a dual axis):
//   1) calories per day as bars, the target as a labelled dashed line, the 7-day average as a line
//   2) protein per day as bars, the target range as a labelled band
//   3) bodyweight, 7-day average (its own panel and scale)
//   4) a "days logged" dot row
// Tap (or arrow keys on) any panel to read that day in all four; "View as table" gives every number as text.
// Theme colours come from CSS (light and dark); no inline style attributes (the CSP forbids them).
import { h } from './ui.js';
import { withTable } from './chart.js';
import { formatShort, parseISODate } from './dates.js';

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, text = null) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text != null) el.textContent = text;
  return el;
}
function niceStep(raw) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}
const short = (v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v * 10) / 10));

/**
 * rows: [{ date, logged, kcal, protein, avg7, weight (shown units) | null, weighed }] oldest first.
 * opts: { target (kcal) | null, protein: { lo, hi } | null, proteinOnly, kcal(v), g(v), w(v), label }
 */
export function foodCharts(rows, { target = null, protein = null, proteinOnly = false, kcal = String, g = String, w = String, label = 'Food' } = {}) {
  const panels = [];
  const hasWeight = rows.some((r) => r.weight != null);
  if (!proteinOnly) panels.push({ id: 'kcal', title: 'Calories', H: 150 });
  panels.push({ id: 'protein', title: 'Protein', H: 130 });
  panels.push({ id: 'weight', title: 'Bodyweight, 7-day average', H: 110 });
  panels.push({ id: 'dots', title: 'Days logged', H: 40 });

  const readout = h('p', { class: 'fc-readout num', id: 'fc-readout', 'aria-live': 'polite' }, 'Tap a day to read it.');
  const holders = panels.map((p) => h('div', { class: `fc-panel fc-${p.id}`, dataset: { panel: p.id } },
    h('h3', { class: 'fc-title' }, p.title),
    h('div', { class: 'chart-svg fc-svg', role: 'img', 'aria-label': `${p.title}. The table has every value.` }),
    p.id === 'weight' && !hasWeight ? h('p', { class: 'muted fc-empty' }, 'Weigh in on a few days (Progress → Body) to see the trend here.') : null));
  const legend = h('ul', { class: 'legend fc-legend' },
    h('li', {}, h('span', { class: 'key-box fc-key-bar', 'aria-hidden': 'true' }), 'Each day'),
    !proteinOnly && target && rows.some((r) => r.kcal > target) ? h('li', { id: 'fc-key-over' }, h('span', { class: 'key-box fc-key-over', 'aria-hidden': 'true' }), 'Over target') : null,
    proteinOnly ? null : h('li', {}, h('span', { class: 'key-line fc-key-avg', 'aria-hidden': 'true' }), '7-day average'),
    (!proteinOnly && target) || protein ? h('li', {}, h('span', { class: 'key-line dash', 'aria-hidden': 'true' }), 'Target') : null,
    h('li', {}, h('span', { class: 'key-dot fc-key-off', 'aria-hidden': 'true' }), 'Not logged'));
  const stage = h('div', { class: 'fc-stage', tabindex: '0', 'aria-label': `${label}. Use the left and right arrows to read each day.` }, ...holders);
  const fig = h('figure', { class: 'chart food-chart', id: 'food-chart' }, legend, readout, stage);
  let selected = null;
  let geo = null; // { W, padL, slot }

  function draw() {
    const W = Math.max(260, Math.round(stage.clientWidth || 320));
    const padL = 40;
    const padR = 12;
    const n = rows.length;
    const slot = (W - padL - padR) / Math.max(1, n);
    const cx = (i) => padL + slot * (i + 0.5);
    const bw = Math.max(2, Math.min(18, slot * 0.66));
    geo = { W, padL, slot, n };
    panels.forEach((p, k) => {
      const holder = holders[k].querySelector('.fc-svg');
      if (p.id === 'weight' && !hasWeight) { holder.replaceChildren(); holder.hidden = true; return; }
      const H = p.H;
      const pad = { t: 14, b: p.id === 'dots' ? 18 : 6 };
      const ih = H - pad.t - pad.b;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' });
      const axis = (lo, hi) => {
        const step = niceStep((hi - lo) / 3);
        const y = (v) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
        for (let v = lo; v <= hi + step / 2; v += step) {
          svg.append(s('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: 'grid' }));
          svg.append(s('text', { x: padL - 6, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, short(v)));
        }
        return y;
      };
      if (p.id === 'kcal') {
        const top = Math.max(1, target ?? 0, ...rows.map((r) => Math.max(r.kcal ?? 0, r.avg7 ?? 0))) * 1.12;
        const y = axis(0, top);
        // 1.24.1: a day past the target is amber AND striped (with an outline), so it never relies on colour.
        if (target && rows.some((r) => r.kcal > target)) {
          const pat = s('pattern', { id: 'fc-over-pat', patternUnits: 'userSpaceOnUse', width: 6, height: 6, patternTransform: 'rotate(45)' });
          pat.append(s('rect', { width: 6, height: 6, class: 'fc-over-bg' }), s('line', { x1: 1.5, y1: 0, x2: 1.5, y2: 6, class: 'fc-over-line' }));
          const defs = s('defs');
          defs.append(pat);
          svg.append(defs);
        }
        rows.forEach((r, i) => { if (r.kcal != null) svg.append(s('rect', { x: cx(i) - bw / 2, y: y(r.kcal), width: bw, height: Math.max(0, y(0) - y(r.kcal)), rx: 2, class: `fc-bar${target && r.kcal > target ? ' over' : ''}` })); });
        const pts = rows.map((r, i) => (r.avg7 == null ? null : `${cx(i).toFixed(1)},${y(r.avg7).toFixed(1)}`));
        const runs = pts.reduce((acc, p2) => { if (p2) (acc.at(-1)?.open ? acc.at(-1).pts : (acc.push({ open: true, pts: [] }), acc.at(-1).pts)).push(p2); else if (acc.length) acc.at(-1).open = false; return acc; }, []);
        runs.forEach((r) => svg.append(s('path', { d: `M${r.pts.join('L')}`, class: 'fc-avg' })));
        if (target) {
          svg.append(s('line', { x1: padL, x2: W - padR, y1: y(target), y2: y(target), class: 'target-line' }));
          svg.append(s('text', { x: W - padR, y: y(target) - 4, class: 'fc-label', 'text-anchor': 'end' }, `Target ${kcal(target)}`));
        }
      } else if (p.id === 'protein') {
        const top = Math.max(1, protein?.hi ?? 0, ...rows.map((r) => r.protein ?? 0)) * 1.15;
        const y = axis(0, top);
        if (protein) {
          svg.append(s('rect', { x: padL, width: W - padL - padR, y: y(protein.hi), height: Math.max(1, y(protein.lo) - y(protein.hi)), class: 'fc-band' }));
          svg.append(s('line', { x1: padL, x2: W - padR, y1: y(protein.lo), y2: y(protein.lo), class: 'target-line' }));
          if (protein.hi !== protein.lo) svg.append(s('line', { x1: padL, x2: W - padR, y1: y(protein.hi), y2: y(protein.hi), class: 'target-line' }));
        }
        rows.forEach((r, i) => { if (r.protein != null) svg.append(s('rect', { x: cx(i) - bw / 2, y: y(r.protein), width: bw, height: Math.max(0, y(0) - y(r.protein)), rx: 2, class: 'fc-bar' })); });
        if (protein) svg.append(s('text', { x: W - padR, y: y(protein.hi) - 4, class: 'fc-label', 'text-anchor': 'end' }, protein.hi !== protein.lo ? `Target ${g(protein.lo)}–${g(protein.hi)}` : `Target ${g(protein.lo)}`));
      } else if (p.id === 'weight') {
        const vals = rows.map((r) => r.weight).filter((v) => v != null);
        let lo = Math.min(...vals);
        let hi = Math.max(...vals);
        if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
        const step = niceStep((hi - lo) / 3);
        lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
        const y = axis(lo, hi);
        let path = '';
        rows.forEach((r, i) => { if (r.weight == null) { path += ' '; return; } path += `${path.endsWith(' ') || !path ? 'M' : 'L'}${cx(i).toFixed(1)},${y(r.weight).toFixed(1)}`; });
        path.trim().split(' ').filter(Boolean).forEach((d) => svg.append(s('path', { d, class: 'fc-wline' })));
        rows.forEach((r, i) => { if (r.weighed && r.weight != null) svg.append(s('circle', { cx: cx(i), cy: y(r.weight), r: 3.5, class: 'fc-wdot' })); });
        const last = rows.map((r, i) => [r, i]).filter(([r]) => r.weight != null).at(-1);
        if (last) svg.append(s('text', { x: Math.min(cx(last[1]), W - padR), y: y(last[0].weight) - 8, class: 'fc-label', 'text-anchor': 'end' }, w(last[0].weight)));
      } else {
        rows.forEach((r, i) => svg.append(s('circle', { cx: cx(i), cy: pad.t + 2, r: Math.max(2.5, Math.min(5, slot * 0.3)), class: `fc-dot ${r.logged ? 'on' : 'off'}` })));
        const labels = n <= 7 ? rows.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
        labels.forEach((i) => svg.append(s('text', { x: cx(i), y: H - 4, class: 'tick', 'text-anchor': n <= 7 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' },
          n <= 7 ? parseISODate(rows[i].date).toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3) : formatShort(rows[i].date))));
      }
      svg.append(s('line', { y1: 0, y2: H, class: 'cursor fc-cursor', visibility: 'hidden' }));
      svg.addEventListener('pointerdown', (e) => select(nearest(e, svg)));
      holder.hidden = false;
      holder.replaceChildren(svg);
    });
    if (selected != null) select(selected);
  }

  function nearest(e, svg) {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * geo.W;
    return Math.max(0, Math.min(geo.n - 1, Math.floor((px - geo.padL) / geo.slot)));
  }
  function select(i) {
    selected = i;
    const r = rows[i];
    const x = geo.padL + geo.slot * (i + 0.5);
    fig.querySelectorAll('.fc-cursor').forEach((c) => { c.setAttribute('x1', x); c.setAttribute('x2', x); c.setAttribute('visibility', 'visible'); });
    const parts = r.logged
      ? [proteinOnly ? null : `${kcal(r.kcal)}${target && r.kcal > target ? ', over target' : ''}${r.avg7 != null ? ` (7-day avg ${kcal(r.avg7)})` : ''}`, `${g(r.protein)} protein`]
      : ['Not logged'];
    if (r.weight != null) parts.push(`bodyweight avg ${w(r.weight)}`);
    readout.textContent = `${formatShort(r.date)}: ${parts.filter(Boolean).join(', ')}`;
  }
  stage.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const cur = selected ?? (e.key === 'ArrowLeft' ? rows.length : -1);
    select(Math.max(0, Math.min(rows.length - 1, cur + (e.key === 'ArrowRight' ? 1 : -1))));
  });
  new ResizeObserver(() => draw()).observe(stage);
  requestAnimationFrame(draw);

  const table = h('table', { class: 'data-table food-chart-table', id: 'food-chart-table' },
    h('caption', { class: 'sr-only' }, label),
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col' }, 'Date'),
      proteinOnly ? null : h('th', { scope: 'col', class: 'n' }, 'kcal'),
      proteinOnly ? null : h('th', { scope: 'col', class: 'n' }, '7-day avg'),
      h('th', { scope: 'col', class: 'n' }, 'Protein'),
      h('th', { scope: 'col', class: 'n' }, 'Weight avg'))),
    h('tbody', {}, [...rows].reverse().map((r) => h('tr', {},
      h('th', { scope: 'row' }, formatShort(r.date)),
      proteinOnly ? null : h('td', { class: 'n num' }, r.logged ? `${kcal(r.kcal)}${target && r.kcal > target ? ' (over)' : ''}` : 'Not logged'),
      proteinOnly ? null : h('td', { class: 'n num' }, r.avg7 != null ? kcal(r.avg7) : '–'),
      h('td', { class: 'n num' }, r.logged ? g(r.protein) : (proteinOnly ? 'Not logged' : '–')),
      h('td', { class: 'n num' }, r.weight != null ? w(r.weight) : '–')))));
  return withTable(fig, table, label);
}

/**
 * 1.24.1: the macro split as a donut: the share of calories from protein, carbs and fat (macroSplit, foodui.js), each
 * segment in its macro's colour, with the same numbers as text beside it (the text is the table equivalent: every value
 * is there in words). Tap a segment (or its line) to read it.
 *   split: { protein, carbs, fat } in %; grams: { protein, carbs, fat }; fmt(g) for grams
 */
export function macroDonut(split, grams, { fmt = String, label = 'Macro split' } = {}) {
  const parts = [['protein', 'Protein'], ['carbs', 'Carbs'], ['fat', 'Fat']];
  const size = 120;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const svg = s('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, 'aria-hidden': 'true', focusable: 'false' });
  svg.append(s('circle', { cx: size / 2, cy: size / 2, r, class: 'fd-track', 'stroke-width': stroke, fill: 'none' }));
  const readout = h('p', { class: 'fd-readout num', id: 'fd-readout', 'aria-live': 'polite' }, 'Tap a part to read it.');
  const say = (k, name) => { readout.textContent = `${name}: ${split[k]}% of calories, ${fmt(grams[k] ?? 0)}`; };
  let at = 0;
  for (const [k, name] of parts) {
    const v = split[k];
    if (v > 0) {
      // A 1-unit gap between segments (of 100), so they read as separate even where colours are close.
      const len = Math.max(0.5, v - (v < 100 ? 1 : 0));
      const seg = s('circle', {
        cx: size / 2, cy: size / 2, r, class: `fd-seg m-${k}`, 'stroke-width': stroke, fill: 'none', pathLength: 100,
        'stroke-dasharray': `${len.toFixed(2)} ${(100 - len).toFixed(2)}`, 'stroke-dashoffset': (-at).toFixed(2), transform: `rotate(-90 ${size / 2} ${size / 2})`,
      });
      seg.addEventListener('pointerdown', () => say(k, name));
      svg.append(seg);
    }
    at += v;
  }
  const list = h('ul', { class: 'fd-list', id: 'fd-list' }, parts.map(([k, name]) => h('li', { dataset: { macro: k } },
    h('button', { type: 'button', class: 'fd-item', onclick: () => say(k, name) },
      h('span', { class: `food-mdot m-${k}`, 'aria-hidden': 'true' }), h('span', {}, name), h('strong', { class: 'num' }, `${split[k]}%`), h('small', { class: 'num' }, fmt(grams[k] ?? 0))))));
  return h('figure', { class: 'food-donut', id: 'food-donut', 'aria-label': label },
    h('div', { class: 'fd-ring' }, svg), h('div', { class: 'fd-side' }, list, readout));
}
