// Tiny DOM helpers, icons, dialogs and toasts.
import { TABLER } from './icons.js';
import { markSVG } from './brand.js';

/** h('button', { class: 'btn', onclick }, 'Label', childNode, [more]) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  appendChildren(el, children); // children first so <select value> works
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style') el.style.cssText = v; // CSSOM, allowed by the CSP (a style attribute isn't)
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'hidden' || k === 'disabled' || k === 'selected') el[k] = true;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  return el;
}

/** replaceChildren that skips null/false and flattens arrays, like h() (DOM's own would print "null"). */
export function fill(el, ...children) {
  el.replaceChildren();
  appendChildren(el, children);
  return el;
}

function appendChildren(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

// Short names used across the app → Tabler outline icons (js/icons.js).
const ALIAS = {
  chevL: 'chevron-left', chevR: 'chevron-right', chevU: 'chevron-up', chevD: 'chevron-down',
  plan: 'clipboard-list', chart: 'chart-line', dumbbell: 'barbell', phone: 'device-mobile', timer: 'stopwatch',
  play: 'player-play', pause: 'player-pause', more: 'dots', note: 'notes', gear: 'settings', info: 'info-circle',
  up: 'trending-up', down: 'trending-down', same: 'equal', vibrate: 'device-mobile-vibration', skip: 'player-skip-forward',
  reset: 'rotate', undo: 'arrow-back-up', appearance: 'sun-moon', csv: 'file-spreadsheet', heart: 'heart-rate-monitor',
  target: 'target-arrow', box: 'download', next: 'arrow-right', ruler: 'ruler-measure', grip: 'grip-vertical',
};

/** The VANE app icon, inline (decorative: the wordmark next to it carries the name). */
export function brandMark(size, cls = 'brand-mark') {
  const span = document.createElement('span');
  span.className = cls;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = markSVG({ size });
  return span;
}

export function iconSVG(name) {
  const body = TABLER[ALIAS[name] ?? name] ?? '';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.className = `icon ${cls}`.trim();
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = iconSVG(name);
  return span;
}

// ---- plates: the calendar's session markers ----
// done = solid disc with a centre hole; planned = outlined ring; missed = faded ring; break = short dash.
const PLATE = {
  done: '<path fill="currentColor" fill-rule="evenodd" d="M12 1.5a10.5 10.5 0 1 1 0 21a10.5 10.5 0 1 1 0-21zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z"/>',
  planned: '<circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
  missed: '<circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="2"/>',
  break: '<path d="M7 12h10" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
  rest: '<path d="M7 12h10" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M9.5 16.5l1.8 1.8 3.5-3.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
};

/** <span class="plate p-done t-red"> — decorative; the caller provides the text label. */
export function plate(state, slug = 'none', cls = '') {
  const span = document.createElement('span');
  span.className = `plate p-${state} t-${slug} ${cls}`.trim();
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24">${PLATE[state] ?? ''}</svg>`;
  return span;
}

// ---- toasts ----
// One fixed slot above the nav (and above the rest bar when it shows), one toast at a time, queued, each
// gone after 2 s. Leaving a screen clears its toasts, so a message never turns up on a screen it wasn't about;
// pass { survive: true } for one that announces the navigation itself ("Day deleted" on the way back).
// A persistent toast (timeout 0, e.g. "A new version is ready") waits behind the queue and returns after it.
export const TOAST_MS = 2000;
const queue = [];
let showing = null;
let pinned = null;

function showNext() {
  const region = document.getElementById('toasts');
  if (showing) return;
  const next = queue.shift();
  if (pinned) pinned.hidden = !!next;
  if (!next) return;
  showing = next;
  region.append(next.el);
  next.timer = setTimeout(() => dismiss(next), next.timeout);
}

function dismiss(t) {
  clearTimeout(t.timer);
  t.el.remove();
  if (showing === t) showing = null;
  const i = queue.indexOf(t);
  if (i >= 0) queue.splice(i, 1);
  showNext();
}

export function toast(message, { action, timeout, survive = false } = {}) {
  const el = h('div', { class: 'toast', role: 'status' }, h('span', {}, message));
  const t = { el, timeout: timeout ?? TOAST_MS, survive };
  if (action) {
    el.dataset.action = '';
    el.append(h('button', { class: 'toast-btn', onclick: () => { dismiss(t); action.run(); } }, action.label));
  }
  if (timeout === 0) {
    pinned?.remove();
    pinned = el;
    el.classList.add('pinned');
    document.getElementById('toasts').append(el);
    el.hidden = !!showing;
    return el;
  }
  queue.push(t);
  showNext();
  return el;
}

/** Called when the screen changes: drop every toast that belongs to the old screen. */
export function clearToasts() {
  for (const t of [...queue, ...(showing ? [showing] : [])]) {
    if (t.survive) t.survive = false; // it announced this navigation; it may stay this once
    else dismiss(t);
  }
}
export const clearActionToasts = clearToasts;

// ---- dialogs ----
/** Modal with buttons; resolves to the clicked button's value ('cancel' on Esc). */
export function dialog({ title, message, buttons }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' },
      h('form', { method: 'dialog' },
        h('h2', { id: 'dlg-title' }, title),
        message ? h('p', { class: 'dialog-msg' }, message) : null,
        h('div', { class: 'dialog-actions' },
          buttons.map((b) => h('button', { value: b.value, class: `btn ${b.kind ?? ''}` }, b.label)))));
    dlg.addEventListener('close', () => { resolve(dlg.returnValue || 'cancel'); dlg.remove(); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/**
 * Bottom sheet for richer content. build(close) returns the body nodes; close(value) resolves.
 * Resolves to the value passed to close(), or null on Esc / backdrop / Cancel.
 */
export function sheet({ title, build, label, cls = '', head = null, handle = false }) {
  return new Promise((resolve) => {
    let result = null;
    const dlg = h('dialog', { class: `dialog sheet ${cls}`.trim(), 'aria-label': label ?? title });
    const close = (v = null) => { result = v; dlg.close(); };
    // 1.24.1: `head` = a control beside the title; `handle` = a drag handle, and a swipe down on it (or the title row)
    // closes the sheet (Escape and Close still do).
    const top = h('div', { class: 'sheet-head' },
      h('h2', {}, title), head,
      h('button', { class: 'btn small subtle', type: 'button', onclick: () => close(null) }, 'Close'));
    fill(dlg,
      handle ? h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }, h('span', {})) : null,
      top,
      h('div', { class: 'sheet-body' }, build(close)));
    if (handle) swipeToClose(dlg, [dlg.firstChild, top], () => close(null));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(null); }); // tap the backdrop
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Drag a sheet down by its handle or title row: past 90 px (or a quick flick) it closes, else it springs back. */
function swipeToClose(dlg, grips, onClose) {
  let y0 = null;
  let t0 = 0;
  let dy = 0;
  const skip = (t) => t.closest('button, a, input, select, textarea, label');
  const move = (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.clientY - y0);
    dlg.style.transform = dy ? `translateY(${dy}px)` : '';
  };
  const end = () => {
    if (y0 == null) return;
    const fast = dy > 40 && dy / Math.max(1, performance.now() - t0) > 0.6;
    y0 = null;
    dlg.classList.remove('dragging');
    if (dy > 90 || fast) { onClose(); return; }
    dlg.style.transform = '';
  };
  for (const g of grips) {
    g.classList.add('sheet-grip');
    g.addEventListener('pointerdown', (e) => {
      if (skip(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      y0 = e.clientY; t0 = performance.now(); dy = 0;
      dlg.classList.add('dragging');
      try { g.setPointerCapture?.(e.pointerId); } catch { /* a pointer the page can't capture: moves still arrive here */ }
    });
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', () => { dy = 0; end(); });
  }
}

export async function confirmDialog({ title, message, confirmLabel = 'OK', danger = false }) {
  const v = await dialog({
    title,
    message,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: confirmLabel, value: 'ok', kind: danger ? 'danger' : 'primary' },
    ],
  });
  return v === 'ok';
}

// ---- 1.25.0: motion ----
export const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const counted = new Set();
/**
 * Count a hero number up from 0, once per app session for each `key` (its first view), ~0.65 s, eased. The element's
 * own text is the real value the whole time (screen readers and copy see it); the moving figure is drawn from a data
 * attribute by CSS (.counting::after). Nothing under reduced motion. → el
 */
export function countUp(el, value, fmt, key) {
  if (!(value > 0) || counted.has(key) || prefersReducedMotion()) { counted.add(key); return el; }
  counted.add(key);
  el.classList.add('counting');
  el.dataset.count = fmt(0);
  const t0 = performance.now();
  const D = 650;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / D);
    if (k < 1) { el.dataset.count = fmt(value * (1 - (1 - k) ** 3)); requestAnimationFrame(step); return; }
    el.classList.remove('counting');
    delete el.dataset.count;
  };
  requestAnimationFrame(step);
  return el;
}
