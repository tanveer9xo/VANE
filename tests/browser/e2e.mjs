// End-to-end check at phone size in headless Chrome via the DevTools protocol (no dependencies).
//   node tests/browser/e2e.mjs light|dark     (npm run test:browser runs both)
//   CHROME=/path/to/chrome to override; SHOTS=dir for screenshots (default docs/screenshots/<theme>).
// The page clock is pinned to Fri 20 Nov 2026, 09:00 local so the plan and history are deterministic.
// The theme comes from the emulated system setting (prefers-color-scheme), i.e. Appearance = System.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = fileURLToPath(new URL('../..', import.meta.url));
const THEME = process.argv[2] === 'dark' ? 'dark' : 'light';
const OUT = process.env.SHOTS ? join(process.env.SHOTS, THEME) : join(PROJECT, 'docs', 'screenshots', THEME);
const WORK = mkdtempSync(join(tmpdir(), 'wt-e2e-')); // browser profile and fixtures
const C = THEME === 'dark'
  ? { page: 'rgb(10, 12, 28)', hmDone: 'rgb(200, 200, 250)', hmExtra: 'rgb(140, 140, 240)' }
  : { page: 'rgb(244, 245, 250)', hmDone: 'rgb(63, 63, 176)', hmExtra: 'rgb(110, 110, 220)' };
const UPPER_BLOCK = 'rgb(30, 122, 87)'; // #1E7A57
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CDP = 9333;
const HTTP = 8765;
const BASE = `http://127.0.0.1:${HTTP}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const server = spawn('python3', ['-m', 'http.server', String(HTTP), '--bind', '127.0.0.1'], { cwd: PROJECT, stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${join(WORK, 'profile')}`,
  '--no-first-run', '--no-default-browser-check', '--bypass-app-banner-engagement-checks', 'about:blank',
], { stdio: 'ignore' });

let failures = 0;
let lastCheck = '(none yet)';
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}  [${Math.round((Date.now() - T0) / 1000)} s]`); if (!cond) failures++; lastCheck = msg; };
const finish = (code) => {
  try { chrome.kill(); } catch { /* */ }
  try { server.kill(); } catch { /* */ }
  setTimeout(() => { try { rmSync(WORK, { recursive: true, force: true }); } catch { /* */ } process.exit(code); }, 300);
};
process.on('unhandledRejection', (e) => { console.error('ERROR', e); finish(2); });
// Watchdog: if a run hangs (a promise that never settles), fail loudly. Each check is timestamped (relative to the
// start) in the log line, so a slow stretch shows.
const T0 = Date.now();
setTimeout(() => { console.error(`ERROR timed out after 25 minutes; last check: ${lastCheck}`); finish(3); }, 25 * 60 * 1000).unref();
process.on('uncaughtException', (e) => { console.error('ERROR', e); finish(2); });

async function getJSON(path) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${CDP}${path}`); if (r.ok) return r.json(); } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}
const target = (await getJSON('/json/list')).find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
const consoleErrors = [];
const externalRequests = []; // the app must never call out: no accounts, no analytics
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const p = pending.get(m.id); pending.delete(m.id);
    if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  } else if (m.method === 'Network.requestWillBeSent') {
    const u = m.params.request.url;
    if (!u.startsWith(BASE) && !/^(data|blob|chrome|about):/.test(u)) externalRequests.push(u);
  } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
});
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const J = JSON.stringify;
// Is a visible toast drawn over any text on the page? (text nodes outside #toasts, by their line boxes)
const TOAST_OVER_TEXT = `(()=>{
  const t = [...document.querySelectorAll('#toasts .toast')].find((x) => !x.hidden && x.getClientRects().length);
  if (!t) return null;
  const tr = t.getBoundingClientRect();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  // Buttons, links and fields count too, even without text of their own.
  for (const c of document.querySelectorAll('button, a[href], input, select, textarea, [role=button]')) {
    if (c.closest('#toasts') || !c.getClientRects().length || getComputedStyle(c).visibility === 'hidden') continue;
    const q = c.getBoundingClientRect();
    if (q.width > 1 && q.height > 1 && q.left < tr.right && q.right > tr.left && q.top < tr.bottom && q.bottom > tr.top) return '<' + c.tagName.toLowerCase() + '> ' + (c.getAttribute('aria-label') || c.textContent.trim()).slice(0, 30);
  }
  while ((n = walk.nextNode())) {
    const el = n.parentElement;
    if (!n.textContent.trim() || !el || el.closest('#toasts, .sr-only, script, style')) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const q of r.getClientRects()) {
      if (q.width > 1 && q.height > 1 && q.left < tr.right && q.right > tr.left && q.top < tr.bottom && q.bottom > tr.top) return n.textContent.trim().slice(0, 40);
    }
  }
  return '';
})()`;
/** Screenshot, but never with a toast over text: wait for such a toast to leave (they last 2 s), then check. */
const shot = async (name) => {
  for (let i = 0; i < 30 && (await ev(TOAST_OVER_TEXT)); i++) await sleep(100);
  const over = await ev(TOAST_OVER_TEXT);
  check(!over, `${THEME} ${name}: no toast over any text or control${over ? ` (covers "${over}")` : ''}`);
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, 'base64'));
};
const click = (sel) => ev(`(()=>{const el=document.querySelector(${J(sel)}); if(!el) throw new Error('missing '+${J(sel)}); if (el.click) el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true})()`);
const clickText = (sel, text) => ev(`(()=>{const el=[...document.querySelectorAll(${J(sel)})].find(e=>e.textContent.includes(${J(text)})); if(!el) throw new Error('no '+${J(sel)}+' with '+${J(text)}); el.click(); return true})()`);
const typeInto = async (sel, text) => {
  await ev(`(()=>{const el=document.querySelector(${J(sel)}); el.focus(); el.select?.(); return true})()`);
  await send('Input.insertText', { text });
};
const setValue = (sel, value) => ev(`(()=>{const el=document.querySelector(${J(sel)}); el.value=${J(value)}; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return true})()`);
const pressEnter = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
};
const go = async (hash) => { await ev(`location.hash=${J(hash)}`); await sleep(400); };
const text = (sel) => ev(`document.querySelector(${J(sel)})?.textContent ?? null`);
const exists = (sel) => ev(`!!document.querySelector(${J(sel)})`);
const visible = (sel) => ev(`(()=>{const el=document.querySelector(${J(sel)}); return !!el && getComputedStyle(el).display!=='none' && el.getClientRects().length>0})()`);
const store = (expr) => ev(`import('./js/store.js').then(m => JSON.parse(JSON.stringify(${expr})))`);
const sessionOf = (date) => store(`m.getSession(${J(date)})`);
/** Toasts are queued one at a time, so wait (up to ~5 s) for one whose text matches. */
async function waitToast(re, ms = 5000) {
  for (let t = 0; t < ms; t += 150) {
    if (await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => !t.hidden && ${re}.test(t.textContent))`)) return true;
    await sleep(150);
  }
  return false;
}

// Pin the clock: same offset on every load, so time keeps moving (timers work) from Fri 20 Nov 09:00.
const OFFSET = new Date(2026, 10, 20, 9, 0, 0).getTime() - Date.now();
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(() => { const R = Date; const off = ${OFFSET};
    class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } }
    globalThis.Date = D; })();`,
});
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: THEME }] });
console.log(`Theme: ${THEME} (system setting)`);
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Emulation.setUserAgentOverride', {
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
});
await send('Page.navigate', { url: BASE });
await sleep(2200);
const TODAY = await ev(`import('./js/dates.js').then(m => m.todayISO())`);
check(TODAY === '2026-11-20', `clock pinned to Fri 20 Nov (${TODAY})`);
const SCHEMA = await ev(`import('./js/model.js').then((m) => m.SCHEMA_VERSION)`);
await ev(`window.__vib = []; navigator.vibrate = (p) => { window.__vib.push(p); return true; }; true`);

// ---------------- first run: onboarding, the skip-everything path ----------------
const obState = () => ev(`(()=>{const v=document.querySelector('.onboard-view'); return v ? { step: v.dataset.step, h1: document.querySelector('main h1')?.textContent, dots: document.querySelector('.ob-dots')?.getAttribute('aria-label'), back: !!document.querySelector('.ob-back'), skip: !!document.querySelector('.ob-skip'), nav: getComputedStyle(document.querySelector('.tabbar')).display } : null})()`);
check((await ev('location.hash')) === '#/welcome/1', 'fresh install opens the first-run flow');
{
  const o = await obState();
  check(o?.step === '1' && o.dots === 'Step 1 of 5' && o.back && o.skip && o.nav === 'none', `welcome: progress dots, Back and Skip, no tab bar (${J(o)})`);
  check(await ev(`document.querySelector('.ob-brand .wordmark')?.textContent === 'VANE' && document.querySelector('label[for=ob-name]').textContent === 'What should we call you?'`), 'welcome: VANE wordmark and “What should we call you?”');
  check(await ev(`/Stays on this phone/.test(document.querySelector('.ob-private').textContent)`), 'privacy line: “Stays on this phone”');
  check(await ev(`document.activeElement === document.querySelector('main h1')`), 'focus starts on the screen heading (screen readers)');
}
await go('#/plan');
check((await ev('location.hash')) === '#/welcome/1', 'other screens wait until the flow is finished or skipped');
const SKIP_TITLES = ['Welcome', 'Units and goal', 'How long have you been lifting?', 'How do you split your week?', 'A starting point'];
for (let i = 1; i <= 5; i++) {
  const o = await obState();
  check(o?.step === String(i) && o.h1 === SKIP_TITLES[i - 1] && o.back && o.skip && o.dots === `Step ${i} of 5`, `skip path, screen ${i}: “${o?.h1}” with Back, Skip and dots`);
  await click('.ob-skip');
  await sleep(450);
}
check((await ev('location.hash')) === '#/' && (await exists('.cal-view')), 'skipping every screen lands on the Calendar');
{
  const p = await store('m.state.profile');
  const st = await store('m.state.settings');
  check(p.onboarding === 'done' && p.units === 'kg' && p.goal === null && p.experience === null && p.split === null && p.name === '', `skip everything: profile stays blank, kg (${J(p)})`);
  check(st.defaultRestSeconds === 90 && st.weightStep === 2.5 && st.weeklyMin === null, 'skip everything: settings unchanged (90 s rest, 2.5 kg step, plan-based good week)');
  check((await store('m.bodyEntries()')).length === 0, 'skip everything: no body entry');
  await go('#/settings');
  check((await text('#profile .row-text strong')) === 'Set up your profile', `empty profile: the Settings card says “Set up your profile” (“${await text('#profile .row-text strong')}”)`);
  await go('#/');
  check(J((await store('m.state.schedule')).at(-1).days) === J({ mon: 'Push', tue: 'Pull', wed: 'Legs', thu: 'Break', fri: 'Upper', sat: 'Lower', sun: 'Break' }), 'skip everything: the default weekly plan');
}

// ---------------- navigation ----------------
check(J(await ev(`[...document.querySelectorAll('.tabbar a')].map(a => a.querySelector('.tab-label').textContent)`))
  === J(['Calendar', 'Planner', 'Timer', 'Progress', 'Settings']), 'bottom nav: Calendar, Planner, Timer, Progress, Settings');
check(await ev(`[...document.querySelectorAll('.tabbar a')].every(a => a.querySelector('.tab-pill svg path'))`), 'every nav item has an icon');
check(await ev(`document.fonts.ready.then(() => document.fonts.check('700 16px "Plus Jakarta Sans"') && getComputedStyle(document.body).fontFamily.startsWith('"Plus Jakarta Sans"'))`), 'Plus Jakarta Sans loaded (self-hosted)');
check((await ev(`document.documentElement.dataset.theme`)) === THEME, `system appearance gives the ${THEME} theme`);
check(await ev(`getComputedStyle(document.body).backgroundColor === ${J(C.page)}`), `${THEME} page colour`);
check(await ev(`[...document.querySelectorAll('meta[name=theme-color]')].some(m => m.media.includes(${J(THEME)}) && m.content === (${J(THEME)} === 'dark' ? '#0A0C1C' : '#F4F5FA'))`), 'theme-color follows the system theme');
await go('#/body');
check((await ev('location.hash')) === '#/progress/~body' && (await exists('.body-form')), '#/body redirects to Progress → Body');
check((await ev(`document.querySelector('.tabbar a[aria-current=page]').dataset.tab`)) === 'progress', 'Progress tab is current for Body');

// ---------------- import a v3 backup (plan from Nov 1, history) ----------------
const W = (weight, reps, extra = {}) => ({ weight, reps, done: true, type: 'working', ...extra });
const backupPath = join(WORK, 'v3.json');
writeFileSync(backupPath, J({
  app: 'workout-tracker', schemaVersion: 3, exportedAt: '2026-11-12T10:00:00Z',
  schedule: [{ from: '2026-11-01', days: { mon: 'Push', tue: 'Pull', wed: 'Legs', thu: 'Break', fri: 'Upper', sat: 'Lower', sun: 'Break' } }],
  sessions: [
    // Consistency seed. Plan: Mon Push, Tue Pull, Wed Legs, Thu Break, Fri Upper, Sat Lower, Sun Break.
    // Week of 2 Nov: Mon, Tue and Fri on the day; Wed's Legs done Thu 5th (a Break day) = moved; Sat skipped → 4 of 5.
    // Week of 9 Nov: all five on the day, plus Sun 15th unplanned = extra → 5 of 5, 1 extra.
    ...[['2026-11-02', 'Push'], ['2026-11-03', 'Pull'], ['2026-11-05', 'Legs'], ['2026-11-09', 'Push'], ['2026-11-10', 'Pull'],
      ['2026-11-11', 'Legs'], ['2026-11-14', 'Lower'], ['2026-11-15', 'Full body']].map(([date, type]) => (
      { v: 3, date, type, notes: '', exercises: [{ name: 'Cable Crunch', sets: [W(20, 10)] }] })),
    { v: 3, date: '2026-11-06', type: 'Upper', notes: '', exercises: [{ name: 'DB Chest Press', sets: [W(27.5, 8), W(27.5, 8)] }] },
    { v: 3, date: '2026-11-13', type: 'Upper', notes: '', exercises: [
      { name: 'DB Chest Press', sets: [W(30, 8), W(30, 8), W(30, 8)] },
      { name: 'Barbell Row', sets: [W(40, 8), W(40, 8), W(40, 8)] },
    ] },
    { v: 3, date: '2026-11-16', type: 'Push', notes: '', exercises: [{ name: 'DB Chest Press', sets: [W(32.5, 8), W(32.5, 7)] }] },
    { v: 3, date: '2026-11-18', type: 'Legs', notes: '', exercises: [{ name: 'Squat', sets: [W(100, 5), W(100, 5)] }] },
  ],
  body: [{ date: '2026-11-13', weight: 81.2 }, { date: '2026-11-18', weight: 80.6 }],
}));
await go('#/settings');
{
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#import-file' });
  await send('DOM.setFileInputFiles', { nodeId, files: [backupPath] });
}
await sleep(600);
await click('dialog[open] button[value=replace]');
await sleep(600);
const migrated = await sessionOf('2026-11-13');
check(migrated?.v === SCHEMA && migrated.exercises[0].note === '' && migrated.finishedAt === null, `v3 backup imported and migrated to v${SCHEMA}`);
check(!(await exists('#timer-sound')) && !(await ev(`[...document.querySelectorAll('button')].some(b => /Test the timer/.test(b.textContent))`)), 'Settings has no timer sound toggle or timer test');
check((await ev(`[...document.querySelectorAll('.settings-view h2')].map(h => h.textContent).join('|')`)).replace('|App|', '|') === 'Profile|Units|Nutrition|Food log|Appearance|Stats|Backup|Preferences|Rest timer|Workout|Weekly sets per muscle|About|Erase', 'Settings sections incl. Profile, Units (near the top), Rest timer, Workout, weekly muscle targets and About (1.22: Food log after Nutrition)');
check(await ev(`[...document.querySelectorAll('#backup button')].some(b => b.textContent.includes('CSV'))`), 'CSV export next to the JSON backup');

// ---------------- calendar: plates ----------------
await go('#/');
const plateOf = (d) => ev(`(()=>{const a=document.querySelector('.cal-day[href="#/day/${d}"]'); const p=a?.querySelector('.plate'); return p ? [...p.classList].filter(c=>/^(p|t)-/.test(c)).join(' ') + '|' + (a.querySelector('.plate-label')?.textContent ?? '') : null})()`);
check((await plateOf('2026-11-16')) === 'p-done t-red|Push', `done = solid Push plate (${await plateOf('2026-11-16')})`);
check((await plateOf('2026-11-17')) === 'p-missed t-blue|Pull', `missed = faded Pull ring (${await plateOf('2026-11-17')})`);
check((await plateOf('2026-11-19')) === 'p-break t-break|Break', `break = neutral dash (${await plateOf('2026-11-19')})`);
check((await plateOf('2026-11-21')) === 'p-planned t-violet|Lower', `planned = Lower ring (${await plateOf('2026-11-21')})`);
check(await ev(`!!document.querySelector('.cal-day[href="#/day/2026-11-18"] .cal-body')`), 'weigh-in marker on the calendar');
check(await ev(`getComputedStyle(document.querySelector('.cal-day[href="#/day/2026-11-16"] .plate')).color === 'rgb(224, 88, 78)'`), 'Push plate uses the Push plate colour');
check((await text('.today-actions .btn.block')).trim() === 'Start today’s Upper', `CTA: "${(await text('.today-actions .btn.block')).trim()}"`);
check(await ev(`!!document.querySelector('.wd.today') && document.querySelector('.wd.today').tagName === 'A'`), 'week strip day is a link; today has a ring');
// 1.25.0: a one-line legend under the grid instead of a lone "Key" heading.
check(!(await exists('.legend-d')) && J(await ev(`[...document.querySelectorAll('#cal-legend li')].map(l => l.textContent)`)) === J(['Done', 'Planned', 'Missed', 'Break']) && (await ev(`document.querySelector('#cal-legend .cal-legend-list').getBoundingClientRect().height`)) < 40 && (await exists('#cal-legend a[href="#/plan"]')), 'a one-line legend (Done, Planned, Missed, Break) and Edit plan; no “Key” heading');
check(await ev(`[...document.querySelectorAll('.month-stats dt')].map(d=>d.textContent).join('|')`) === 'Workouts|Consistency|Streak', 'month summary: workouts, consistency, streak');
check((await ev(`document.querySelectorAll('.month-stats dd')[2].firstChild.textContent`)) === '1', 'streak: Wed done, Thu break skipped, Tue missed ends it → 1');
check((await ev(`document.querySelectorAll('.month-stats dd')[1].firstChild.textContent`)) === '90%'
  && (await ev(`document.querySelectorAll('.month-stats dd')[1].querySelector('small').textContent`)) === '9 of 10 planned', 'month consistency uses the shared definitions (9 of 10 = 90%)');
check(await exists('.banner a[href="#/settings/backup"]'), 'backup nudge links to Settings → Backup');
check(!(await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => /Imported/.test(t.textContent))`)), 'no stale "Imported" toast after leaving Settings');
check(await exists('.today-actions a[href="#/progress/~body/2026-11-20"]'), 'quick “Log weigh-in” action');
check(await exists('.review-card .review'), 'weekly review card');
// ---------------- VANE brand row (Calendar only) ----------------
check(await ev(`(()=>{const b=document.querySelector('.cal-view > .brand-row'); return !!b && b.nextElementSibling?.classList.contains('cal-top') && b.textContent.trim()==='VANE' && !b.querySelector('.brand-mark, svg')})()`), 'Calendar: brand row is the VANE wordmark alone, above the month title');
check(await ev(`(()=>{const w=getComputedStyle(document.querySelector('.brand-row .wordmark')); const a=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); const probe=document.createElement('i'); probe.style.color=a; document.body.append(probe); const ac=getComputedStyle(probe).color; probe.remove(); return w.color===ac && w.fontWeight==='700' && w.fontFamily.startsWith('"Plus Jakarta Sans"')})()`), 'wordmark: indigo accent, Plus Jakarta Sans 700');
check((await text('.cal-top h1')) === 'November 2026' && (await text('.cal-summary')) === '9 of 10 planned done', 'month title and "9 of 10 planned done" unchanged');
check(await ev(`(()=>{const b=document.querySelector('.brand-row'); const p=getComputedStyle(b).position; return p==='static' && !b.querySelector('h1')})()`), 'brand row is not sticky and not a heading (the month stays the h1)');
await shot('01-calendar');

// ---------------- upgrade from v5 with workouts: no flow, a one-time "Set up your profile" card ----------------
await ev(`import('./js/db.js').then(async (db) => {
  const t = await db.getMeta('templates');
  t.Push[0].weightStep = 2.5; t.Push[4].weightStep = 1; // a v5 default step, and one you chose
  await db.setMeta('templates', t);
  await db.run('meta', 'readwrite', (tx) => tx.objectStore('meta').delete('profile')); // v5 had no profile
  return true;
})`);
const sessionsBefore = await store('m.allSessions().length');
await send('Page.reload', {});
await sleep(1800);
check((await ev('location.hash')) === '#/' && !(await exists('.onboard-view')), 'v5 data with workouts: no first-run flow');
check(await ev(`(()=>{const b=document.querySelector('.banner[aria-label="Set up your profile"]'); return !!b && /Set up your profile/.test(b.textContent) && !!b.querySelector('a[href="#/settings/profile"]') && !!b.querySelector('button[aria-label^="Dismiss"]')})()`), 'one-time “Set up your profile” card with Set up and Dismiss');
check((await store('m.state.profile.onboarding')) === 'existing' && (await store('m.allSessions().length')) === sessionsBefore, 'migration keeps every session; profile marked existing');
{
  const t = await store('m.state.templates.Push');
  check(t[0].weightStep === null && t[4].weightStep === 1, 'v5 → v6: default template steps follow the setting, a chosen step stays');
}
await shot('30-profile-card');
await click('.banner[aria-label="Set up your profile"] button[aria-label^="Dismiss"]');
await sleep(300);
await send('Page.reload', {});
await sleep(1800);
check(!(await exists('.banner[aria-label="Set up your profile"]')) && (await store('m.state.profile.setupCardDismissed')) === true, 'dismissed card stays gone after a reload');
await ev(`window.__vib = []; navigator.vibrate = (p) => { window.__vib.push(p); return true; }; true`); // the reloads dropped the stub
await ev(`import('./js/store.js').then(async (m) => { const t = structuredClone(m.state.templates); t.Push[4].weightStep = null; await m.saveTemplates(t); await m.saveProfile({ onboarding: 'done' }); return true; })`);

// ---------------- day: states, tick rules, collapse ----------------
await go(`#/day/${TODAY}`);
check(await ev(`document.querySelector('.day-hero').classList.contains('t-green') && getComputedStyle(document.querySelector('.day-hero')).backgroundColor === ${J(UPPER_BLOCK)}`), 'header block in the Upper colour (#1E7A57)');
check((await text('.day-hero .hero-type')).includes('Upper'), 'Upper planned today');
check(await exists('.day-hero .hero-count') && (await exists('.day-hero .hero-bar')), 'header: big sets count and progress bar');
check(await ev(`[...document.querySelectorAll('.ex')].every(e => e.querySelector('.ex-tile svg path'))`), 'every exercise card has an icon tile');
check(await exists('.add-row') && !(await exists('.fab')), 'inline Add exercise row, no floating button');
const exNames = () => ev(`[...document.querySelectorAll('.ex .ex-name')].map(e=>e.textContent)`);
check((await exNames())[0] === 'DB Chest Press' && (await exNames())[1] === 'Barbell Row', 'Upper template loaded');
check((await text('.ex[data-exid] .last-time')).includes('32.5 × 8, 32.5 × 7'), `last time spaced: "${await text('.ex .last-time')}"`);
check((await ev(`document.querySelector('.ex:nth-child(2 of .ex) .hint-text span')?.textContent`)) === 'Last time: 8, 8, 8 reps.', `hint reason lists last time's reps ("${await ev(`document.querySelector('.ex:nth-child(2 of .ex) .hint-text span')?.textContent`)}")`);
// 1.21: the imported days are from before slots, so the last time is the latest session at similar reps (slots.js).
check((await text('.ex:nth-child(2 of .ex) .last-time')) === 'Similar reps, Fri 13 Nov: 40 × 8, 40 × 8, 40 × 8', `"Last" row shows every set, and where it's from (${await text('.ex:nth-child(2 of .ex) .last-time')})`);
const rowBg = (sel) => ev(`getComputedStyle(document.querySelector(${J(sel)})).backgroundColor`);
const tickBg = (sel) => ev(`getComputedStyle(document.querySelector(${J(sel)}).querySelector('.tick-ic')).backgroundColor`);
// Third exercise has no history → empty weight: can't be ticked.
const third = '.ex:nth-child(3 of .ex) .set-row:nth-child(1)';
check((await ev(`document.querySelector('${third} input').value`)) === '', 'first-time exercise: weight left empty');
await click(`${third} .tick`);
await sleep(150);
check((await ev(`document.querySelector('${third} .tick').getAttribute('aria-pressed')`)) === 'false', 'empty set cannot be ticked');
check(await ev(`document.querySelector('${third}').classList.contains('shake')`), 'shake on a blocked tick');
check(await waitToast(/needs a weight/), 'toast says what is missing');
check((await sessionOf(TODAY)) === null, 'a blocked tick saves nothing');
// Tick the first set of the second exercise (Barbell Row 40×8 from last time).
const row1 = '.ex:nth-child(2 of .ex) .set-row:nth-child(1)';
const row2 = '.ex:nth-child(2 of .ex) .set-row:nth-child(2)';
const undoneBg = await rowBg(row2);
const undoneTick = await tickBg(row2);
await click(`${row1} .tick`);
await sleep(300);
check((await ev(`document.querySelector('${row1} .tick').getAttribute('aria-pressed')`)) === 'true', 'set ticked');
check((await rowBg(row1)) !== undoneBg, `done row is tinted (${await rowBg(row1)} vs ${undoneBg})`);
check((await tickBg(row1)) === UPPER_BLOCK && undoneTick !== UPPER_BLOCK, `done tick is filled in the session colour, open tick is an outline (${undoneTick})`);
check(!(await exists('.ex:nth-child(2 of .ex) .hint')), 'hint hidden once a set is ticked');
check(J(await ev('window.__vib')).includes('12'), 'light haptic on tick');
const s1 = await sessionOf(TODAY);
check(s1?.startedAt > 0 && s1.exercises[1].sets[0].done === true, 'first tick saves the day and starts the clock');
check((await text('.hero-count')).startsWith('1 of '), `header count: "${await text('.hero-count')}"`);
check(await ev(`parseFloat(document.querySelector('.hero-fill').style.width) > 0`), 'progress bar fills');
check(await visible('.rest-bar'), 'rest bar appears after a tick');
check(await ev(`document.querySelector('.tabbar a[data-tab=timer]').classList.contains('running')`), 'Timer tab badge while running');
check((await text('.ex:nth-child(2 of .ex) .ex-count')).startsWith('1/3'), 'exercise header shows 1/3 sets');
check(!(await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => /finished/.test(t.textContent))`)), 'ticking a set (not the last) never says the workout is finished');
await shot('02-day-ticked');

// "Saved" on the session header: ≥ 4.5:1 against every session colour (opacity included).
{
  const ratios = await ev(`(()=>{
    const hero = document.querySelector('.day-hero'); const st = hero.querySelector('.save-status');
    const rgb = (c) => c.match(/[\\d.]+/g).map(Number);
    const L = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const out = {};
    const keep = hero.className;
    for (const slug of ['push','pull','legs','upper','lower','full','cardio','other','break','none']) {
      hero.className = 'day-hero t-' + slug;
      const bg = rgb(getComputedStyle(hero).backgroundColor);
      const fg = rgb(getComputedStyle(st).color);
      let a = fg[3] ?? 1; for (let e = st; e && e !== hero; e = e.parentElement) a *= +getComputedStyle(e).opacity;
      const mix = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
      const [hi, lo] = [L(mix), L(bg)].sort((x, y) => y - x);
      out[slug] = Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
    }
    hero.className = keep;
    return out;
  })()`);
  const low = Object.entries(ratios).filter(([, r]) => r < 4.5);
  check(!low.length && (await text('.day-hero .save-status')) === 'Saved', `${THEME}: "Saved" on the header ≥ 4.5:1 on every session colour (lowest ${Math.min(...Object.values(ratios))}:1)`);
}

// Finish the exercise → collapse and move on.
await click(`${row2} .tick`);
await click('.ex:nth-child(2 of .ex) .set-row:nth-child(3) .tick');
await sleep(900);
check(await ev(`document.querySelector('.ex:nth-child(2 of .ex)').classList.contains('collapsed')`), 'finished exercise collapses');
check((await text('.ex:nth-child(2 of .ex) .ex-summary')).startsWith('40×8 ×3'), `one-line summary: "${await text('.ex:nth-child(2 of .ex) .ex-summary')}"`);
check(await ev(`(()=>{const r=document.querySelector('.ex:nth-child(3 of .ex)').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2})()`), 'scrolled to the next unfinished exercise');
await click('.ex:nth-child(2 of .ex) .ex-toggle');
await sleep(200);
check(await ev(`!document.querySelector('.ex:nth-child(2 of .ex)').classList.contains('collapsed') && document.querySelectorAll('.ex:nth-child(2 of .ex) .set-row').length === 3`), 'tap the summary to expand');
await click('.ex:nth-child(2 of .ex) .ex-toggle');
await sleep(200);

// ---------------- timer tab: one shared timer ----------------
const barTime = await text('.rest-bar .rt-time');
await click('.rest-bar .rt-main');
await sleep(500);
check((await ev('location.hash')) === '#/timer', 'tapping the bar opens the Timer tab');
check(!(await visible('.rest-bar')), 'bar hidden on the Timer tab');
const ringTime = await text('.ring-time');
check(Math.abs(toSec(ringTime) - toSec(barTime)) <= 2, `ring shows the same timer (${ringTime} vs ${barTime})`);
function toSec(t) { const [m, s] = String(t).split(':').map(Number); return m * 60 + s; }
await clickText('.timer-controls button', '+15');
await sleep(300);
check(toSec(await text('.ring-time')) >= toSec(ringTime) + 13, `+15 on the Timer tab (${await text('.ring-time')})`);
await clickText('.timer-controls button', 'Pause');
await sleep(300);
check((await text('.ring-sub')) === 'Paused', 'paused on the Timer tab');
await shot('03-timer');
await go(`#/day/${TODAY}`);
check((await text('.rest-bar .rt-label')).startsWith('Paused'), 'the bar elsewhere shows the same paused timer');
await go('#/timer');
await clickText('.timer-controls button', 'Resume');
await clickText('.timer-extra button', 'Reset');
await sleep(300);
check((await store('m.state.settings.timerPreset')) === 90 && (await text('.ring-sub')) === 'Ready', 'reset → ready at the 90 s preset');
check(!(await ev(`document.querySelector('.tabbar a[data-tab=timer]').classList.contains('running')`)), 'badge cleared after reset');
await click('.preset[aria-label="60 seconds"]');
await sleep(200);
check((await store('m.state.settings.timerPreset')) === 60 && (await text('.ring-time')) === '1:00', 'preset chip remembered (60 s)');
check(J(await ev(`[...document.querySelectorAll('.presets > button.preset')].map(b => b.textContent)`)) === J(['0:45', '1:00', '1:30', '2:00', '3:00']), 'presets read 0:45, 1:00, 1:30, 2:00, 3:00');
check((await ev(`getComputedStyle(document.querySelector('.ring-fill')).strokeLinecap`)) === 'butt', 'ring has no cap notch at the top (butt caps)');
await setValue('.preset-input', '1:15');
await sleep(200);
check((await store('m.state.settings.timerPreset')) === 75, 'custom value 1:15 → 75 s');
check(await ev(`['t-sound','t-vibrate','t-auto'].every(id => document.getElementById(id))`) && (await ev(`[...document.querySelectorAll('.timer-settings button')].some(b => b.textContent === 'Test (5 s)')`)), 'timer settings: sound, vibration, auto-start, test');
await clickText('.timer-mode button', 'Stopwatch');
await sleep(150);
await clickText('.timer-controls button', 'Start');
await sleep(1300);
await click('.timer-controls button[aria-label="Lap"]');
await sleep(200);
check((await ev(`document.querySelectorAll('.laps li').length`)) === 1, 'stopwatch lap');
check(await ev(`document.querySelector('.tabbar a[data-tab=timer]').classList.contains('running')`), 'badge while the stopwatch runs');
await clickText('.timer-controls button', 'Pause');
await click('.timer-controls button[aria-label="Reset"]');
await sleep(200);
check((await text('.ring-time')) === '0:00.0', 'stopwatch reset');
await clickText('.timer-mode button', 'Rest timer');

// ---------------- finish workout ----------------
await go(`#/day/${TODAY}`);
// Per-exercise note on Barbell Row.
await click('.ex:nth-child(2 of .ex) .ex-head .icon-btn');
await sleep(250);
await typeInto('#ex-note', 'Grip just outside knees');
await sleep(400);
await click('dialog[open] .sheet-head button');
await sleep(300);
check((await text('.ex:nth-child(2 of .ex) .ex-note'))?.includes('Grip just outside knees') || (await sessionOf(TODAY)).exercises[1].note === 'Grip just outside knees', 'per-exercise note saved');
await click('.finish-btn');
await sleep(300);
check(await ev(`[...document.querySelectorAll('dialog[open] .summary dt')].map(d=>d.textContent).join('|')`) === 'Duration|Volume|Sets|PRs', 'finish sheet: duration, volume, sets, PRs');
check(!(await exists('dialog[open] #fin-cardio')) && (await exists('dialog[open] #fin-notes')), 'finish sheet: notes (treadmill minutes are now cardio entries)');
await typeInto('#fin-notes', 'Felt strong');
await clickText('dialog[open] button[type=submit]', 'Finish workout');
await sleep(500);
check(await ev(`[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Nice, workout finished.'))`) || await waitToast(/Nice, workout finished\./), 'toast: Nice, workout finished.');
const fin = await sessionOf(TODAY);
check(fin.finishedAt > 0 && fin.notes === 'Felt strong', 'session marked complete with notes');
check(await exists('.finished-row'), 'day shows “Workout finished”');
await shot('04-finished');

// ---------------- copy workout ----------------
await click('.day-hero .icon-btn[aria-label="Day options"]');
await sleep(250);
await clickText('dialog[open] .menu-item', 'Copy to another date');
await sleep(300);
await setValue('#copy-date', '2026-11-27');
await clickText('dialog[open] button[type=submit]', 'Copy workout');
await sleep(500);
const copy = await sessionOf('2026-11-27');
check(copy && copy.type === 'Upper' && copy.exercises.length === fin.exercises.length, 'copied to Fri 27 Nov with the same exercises');
check(copy && copy.exercises.every((e) => e.sets.every((x) => x.done === false)) && copy.finishedAt === null, 'copy is planned: nothing ticked');
check(copy?.exercises[1].sets[0].weight === 40 && copy.exercises[1].note === 'Grip just outside knees', 'copy keeps last weights and the exercise note');

// ---------------- clear day: confirm first, then Undo ----------------
await go('#/day/2026-11-27');
await click('.day-hero .icon-btn[aria-label="Day options"]');
await sleep(250);
await clickText('dialog[open] .menu-item', 'Clear this day');
await sleep(250);
check(await exists('dialog[open] button[value=ok]') && (await sessionOf('2026-11-27')) !== null, 'Clear this day asks first and changes nothing yet');
await click('dialog[open] button[value=ok]');
await sleep(500);
check((await sessionOf('2026-11-27')) === null && (await ev('location.hash')).startsWith('#/cal/'), 'confirmed: the day is cleared');
check(await waitToast(/Day cleared/, 1000), 'toast offers Undo on the calendar');
await clickText('#toasts .toast-btn', 'Undo');
await sleep(500);
check((await sessionOf('2026-11-27'))?.exercises.length === copy.exercises.length && (await ev('location.hash')) === '#/day/2026-11-27', 'Undo brings the day back');

// ---------------- calendar after finishing ----------------
await go('#/');
check((await text('.today-actions .btn.block')).includes('Today’s Upper done'), `CTA after finishing: "${await text('.today-actions .btn.block')}"`);
check((await plateOf(TODAY)) === 'p-done t-green|Upper', 'today becomes a solid Upper plate');
check((await text('.month-stats dd:nth-of-type(1)')) !== null, 'month stats render');

// ---------------- progress: charts, records, body, muscles ----------------
await go('#/progress/db%20chest%20press');
await sleep(300);
check(await ev(`[...document.querySelectorAll('.progress-view nav .seg-btn')].map(a=>a.textContent).join('|')`) === 'Charts|Records|Body map|Body|Consistency', 'Progress segments: Charts, Records, Body map, Body, Consistency');
check(await exists('.chart-svg svg') && (await exists('.chart .end-label')), 'chart with a direct end label (3 sessions)');
check((await ev(`document.querySelectorAll('.progress-view .stat-row .stat').length`)) === 4, 'charts stat grid is full: four cards, none orphaned');
check(await ev(`[...document.querySelectorAll('.filters .seg-btn')].map(b=>b.textContent).slice(0,3).join('|')`) === 'Est. 1RM|Top weight|Volume', 'metric toggle');
await clickText('.table-toggle', 'View as table');
check(await exists('.chart-holder table.data-table'), 'chart → table view');
await go('#/progress/squat');
check(await exists('.chart-empty') && !(await exists('.chart-svg svg')), 'fewer than three sessions: no chart, the list instead');
await go('#/progress/~records');
check(await exists('.rec-table tbody tr'), 'records as a compact table');
check(await ev(`[...document.querySelectorAll('.rec-table td.num')].some(td => /^\\d+(\\.\\d+)? kg × \\d+$/.test(td.textContent))`), 'records read “32.5 kg × 8”');
check(await ev(`[...document.querySelectorAll('.rec .ex-tile')].every(t => t.classList.contains('t-none') && getComputedStyle(t).backgroundColor === getComputedStyle(document.querySelector('.rec .ex-tile')).backgroundColor)`), 'records: every exercise has the same icon style');
await shot('05-records');
await go('#/progress/~body');
check((await ev(`document.getElementById('body-date').value`)) === TODAY && (await ev(`document.getElementById('body-weight').value`)) === '' && (await text('#body-last')) === 'Last: 80.6 kg', 'body form: today, weight empty with “Last: 80.6 kg” beside it (a measurement alone never re-logs an old weight)');
check(J(await ev(`[...document.querySelectorAll('.body-stats dt')].map(d => d.textContent)`)) === J(['Latest', 'Change, last 7 days', 'Since first entry', 'Weigh-ins']), `body cards: under 30 days of data the third card is “Since first entry” (${J(await ev(`[...document.querySelectorAll('.body-stats dt')].map(d => d.textContent)`))})`);
await typeInto('#body-weight', '80.2');
await clickText('.body-form button', 'Save entry');
await sleep(500);
check((await store('m.state.body.get ? [...m.state.body.values()].length : 0')) === 3, 'weigh-in saved');
check(await ev(`document.querySelector('.body-form').getBoundingClientRect().top >= 0`), 'body form not clipped under a sticky header');

// ---------------- body measurements (1.10) ----------------
const bodyOf = (d) => store(`m.state.body.get(${J(d)}) ?? null`);
check(J(await ev(`[...document.querySelectorAll('.measure-fields label')].map(l => l.textContent)`)) === J(['Chest', 'Upper arm, left', 'Upper arm, right', 'Waist', 'Hips', 'Thigh, left', 'Thigh, right']), 'default sites: chest, upper arms, waist, hips, thighs');
// A measurement-only entry for a new day: no weight needed.
await setValue('#body-date', '2026-11-15');
await typeInto('#body-m-chest', '100');
await typeInto('#body-waist', '86');
await clickText('.body-form button', 'Save entry');
await sleep(500);
check(J(await bodyOf('2026-11-15')).includes('"weight":null') && (await bodyOf('2026-11-15')).chest === 100 && (await bodyOf('2026-11-15')).waist === 86, 'a measurement-only entry saves (no weight required)');
// Adding a measurement to a day that has a weigh-in keeps the weight.
await setValue('#body-date', '2026-11-18');
check((await ev(`document.getElementById('body-weight').value`)) === '80.6', 'an existing entry loads for editing');
await typeInto('#body-m-chest', '101.5');
await clickText('.body-form button', 'Update entry');
await sleep(500);
check((await bodyOf('2026-11-18')).weight === 80.6 && (await bodyOf('2026-11-18')).chest === 101.5, 'adding a measurement keeps that day’s weight');
// Out of range: field marked, nothing saved.
await setValue('#body-date', TODAY);
await typeInto('#body-m-chest', '500');
await clickText('.body-form button', 'Update entry');
await sleep(300);
check((await ev(`document.getElementById('body-m-chest').getAttribute('aria-invalid')`)) === 'true' && (await bodyOf(TODAY)).chest === undefined, 'an out-of-range value is flagged and not saved');
await typeInto('#body-m-chest', '102');
await typeInto('#body-m-armL', '38');
await clickText('.body-form button', 'Update entry');
await sleep(600);
check((await bodyOf(TODAY)).weight === 80.2 && (await bodyOf(TODAY)).chest === 102 && (await bodyOf(TODAY)).armL === 38, 'today: weight, chest and left arm in one entry');
check((await text('.measure-row[data-site="chest"] .measure-val')) === '102 cm' && (await text('.measure-row[data-site="chest"] .measure-sub')) === '+2 cm since first · +0.5 cm since last', `chest: latest, since first, since last (“${await text('.measure-row[data-site="chest"]')}”)`);
check(/No entries yet/.test(await text('.measure-row[data-site="hips"]')), 'a tracked site with no entries says so');
for (let i = 0; i < 40 && (await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => !t.hidden && t.getClientRects().length)`)); i++) await sleep(200);
await click('.measure-row[data-site="chest"]');
await sleep(500);
check((await text('dialog[open] .sheet-head h2')) === 'Chest' && (await ev(`document.querySelector('dialog[open] .chart-svg')?.getAttribute('aria-label')`))?.startsWith('Chest trend'), 'chest trend opens in a sheet titled with the site name');
await shot('46-body-chest-sheet');
await ev(`document.querySelector('dialog[open] .sheet-head .btn').click(); true`);
await sleep(200);
// Choose sites from the Body tab.
await click('.body-form .choose-sites');
await sleep(300);
await ev(`[...document.querySelectorAll('dialog[open] .check-row input')].filter(i => ['calf', 'bodyFat'].includes(i.value)).forEach(i => i.click()); true`);
await sleep(300);
await ev(`document.querySelector('dialog[open] .sheet-head .btn').click(); true`);
await sleep(500);
check((await exists('#body-m-calf')) && (await exists('#body-fat')) && /your own estimate/.test(await text('label[for="body-fat"]')), 'calf and body fat % (“your own estimate”) added to the form');
check(J(await store('m.state.settings.measureSites')) === J(['chest', 'upperArm', 'waist', 'hips', 'thigh', 'calf', 'bodyFat']), 'tracking choice saved');
// Waist-to-height, only with a height.
check(!(await exists('#whtr')), 'no waist-to-height without a height');
await ev(`import('./js/store.js').then(async (m) => { await m.saveProfile({ heightCm: 178 }); return true; })`);
await go('#/progress/~body/x');
await go('#/progress/~body');
check((await text('#whtr')) === '0.48' && (await exists('.whtr details summary')) && !/risk|healthy|unhealthy|obes|disease|should/i.test(await text('.whtr')), `waist-to-height shows as a plain number with “How it’s counted” (${await text('#whtr')})`);
await ev(`document.getElementById('measures').scrollIntoView({ block: 'start' }); true`);
await sleep(150);
await shot('46-body-measurements');
await ev(`import('./js/store.js').then(async (m) => { await m.saveProfile({ heightCm: null }); return true; })`);


// ---------------- cardio (1.14) ----------------
const cardioCard = (name) => `.cardio-card[aria-label="${name}, cardio"]`;
// 1.18: Remove sits in the cardio card's ⋯ menu (with Move up / Move down).
const removeCardio = async (name) => {
  await click(`${cardioCard(name)} .icon-btn[aria-label="${name} options"]`);
  await sleep(250);
  await click('dialog.sheet .menu-item.danger');
};
const addCardio = async (name) => {
  await click('.add-row');
  await sleep(400);
  await clickText('dialog.picker .picker-opt', name);
  for (let i = 0; i < 20 && !(await exists(cardioCard(name))); i++) await sleep(100);
  await sleep(300);
};
await go(`#/day/${TODAY}`);
await click('.add-row');
await sleep(400);
check(J(await ev(`[...document.querySelectorAll('dialog.picker .picker-section')].slice(0, 1).map(e => e.textContent)`)) === J(['Cardio']) && J(await ev(`[...document.querySelectorAll('dialog.picker .picker-opt')].slice(0, 8).map(o => o.querySelector('.opt-name').textContent)`)) === J(['Treadmill', 'Walking', 'Running', 'Jogging', 'Cycling', 'Rowing', 'Stairs', 'Other cardio']), 'Add exercise: a Cardio group with the eight activities');
await clickText('dialog.picker .picker-opt', 'Treadmill');
await sleep(500);
check((await exists(cardioCard('Treadmill'))) && (await ev(`document.querySelector('${cardioCard('Treadmill')}').querySelectorAll('.set-row, [data-fkey$=":w"]').length`)) === 0, 'a cardio entry: one card, no sets, kg or reps');
check((await ev(`document.activeElement?.dataset.fkey ?? ''`)).endsWith(':min'), 'Time gets the focus');
await setValue(`${cardioCard('Treadmill')} [data-fkey$=":min"]`, '25');
await sleep(300);
check(await ev(`(()=>{const c=document.querySelector('${cardioCard('Treadmill')}'); const d=c.querySelector('[data-fkey$=":distanceKm"]'), sp=c.querySelector('[data-fkey$=":speedKmh"]'); return d.value === '' && sp.value === '' && [...c.querySelectorAll('.calc-tag')].every(t => t.hidden)})()`), 'Time only: Distance and Speed stay empty, nothing calculated');
await ev(`document.querySelector('${cardioCard('Treadmill')}').scrollIntoView({ block: 'center' }); true`);
await sleep(150);
await shot('51-cardio-time-only');
await click(`${cardioCard('Treadmill')} .cardio-done`);
await sleep(400);
{
  const ex = (await sessionOf(TODAY)).exercises.find((e) => e.name === 'Treadmill');
  check(ex.kind === 'cardio' && J(ex.cardio) === J({ minutes: 25, distanceKm: null, speedKmh: null, incline: null, kcal: null, done: true, timerStartedAt: null }), `Done with only Time: saved, every empty field stays null (${J(ex.cardio)})`);
}
check(/Cardio 25 min/.test(await text('#hero-cardio')), 'the day shows cardio as a small badge (still one session)');
// Live calculation both ways.
await addCardio('Running');
await setValue(`${cardioCard('Running')} [data-fkey$=":min"]`, '30');
await setValue(`${cardioCard('Running')} [data-fkey$=":distanceKm"]`, '5');
await sleep(300);
check(await ev(`(()=>{const sp=document.querySelector('${cardioCard('Running')} [data-fkey$=":speedKmh"]'); return sp.value === '10' && sp.classList.contains('calc') && !sp.closest('.cardio-field').querySelector('.calc-tag').hidden})()`), 'Time + Distance: Speed worked out live (10 km/h), marked “calculated”');
await setValue(`${cardioCard('Running')} [data-fkey$=":distanceKm"]`, '');
await sleep(200);
check((await ev(`document.querySelector('${cardioCard('Running')} [data-fkey$=":speedKmh"]').value`)) === '', 'clearing Distance clears the worked-out Speed');
await setValue(`${cardioCard('Running')} [data-fkey$=":speedKmh"]`, '8');
await sleep(300);
check(await ev(`(()=>{const d=document.querySelector('${cardioCard('Running')} [data-fkey$=":distanceKm"]'); return d.value === '4' && d.classList.contains('calc')})()`), 'Time + Speed: Distance worked out (4 km), marked “calculated”');
await click(`${cardioCard('Running')} .cardio-done`);
await sleep(300);
check(J(await ev(`import('./js/store.js').then(m => m.getSession(${J(TODAY)}).exercises.find(e => e.name === 'Running').cardio)`)) === J({ minutes: 30, distanceKm: null, speedKmh: 8, incline: null, kcal: null, done: true, timerStartedAt: null }), 'only what you typed is stored; the worked-out distance is not');
// Done needs Time and nothing else.
await addCardio('Rowing');
await click(`${cardioCard('Rowing')} .cardio-done`);
await sleep(300);
check((await ev(`document.querySelector('${cardioCard('Rowing')} .cardio-done').getAttribute('aria-pressed')`)) === 'false' && (await waitToast(/Enter the time for Rowing/)), 'Done without a time: asks for the time');
await removeCardio('Rowing');
await sleep(400);
// Start/Stop fills Time.
await addCardio('Cycling');
await click(`${cardioCard('Cycling')} .cardio-timer`);
await sleep(1300);
check(/Stop 0:0[1-9]/.test(await text(`${cardioCard('Cycling')} .cardio-timer`)), 'Start: the timer runs on the card');
await click(`${cardioCard('Cycling')} .cardio-timer`);
await sleep(300);
check((await ev(`document.querySelector('${cardioCard('Cycling')} [data-fkey$=":min"]').value`)) === '0.1', 'Stop: Time is filled in');
await removeCardio('Cycling');
await sleep(400);
for (let i = 0; i < 40 && (await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => !t.hidden && t.getClientRects().length)`)); i++) await sleep(200);
await ev(`window.scrollTo(0, 0); true`);
await sleep(150);
await shot('52-day-cardio');
// Calendar, Settings, Progress.
await go('#/');
check(await exists(`.cal-day[href="#/day/${TODAY}"] .cal-cardio`) && /with cardio/.test(await ev(`document.querySelector('.cal-day[href="#/day/${TODAY}"]').getAttribute('aria-label')`)), 'calendar: a small cardio badge on the day (and said aloud)');
check(/55 min cardio/.test(await text('#week-cardio')), `calendar: this week’s cardio minutes (“${await text('#week-cardio')}”)`);
check(/3 of 5 done/.test(await text('.week-count')) || /of \d+ done/.test(await text('.week-count')), 'cardio adds no extra session to the week');
await go('#/settings');
check(await ev(`[...document.querySelectorAll('.stat')].some(s => s.querySelector('dt')?.textContent === 'Cardio this week' && s.querySelector('.stat-v').textContent === '55 min')`), 'Settings → Stats: cardio this week');
check(!(await exists('#def-cardio')), 'the old “Default treadmill minutes” setting is gone');
await go('#/progress');
check(J(await ev(`[...document.querySelectorAll('#cardio-links a')].map(a => a.dataset.activity)`)) === J(['treadmill', 'running']), 'Progress → Charts: a link per cardio activity you’ve done');
await go('#/progress/~cardio/running');
check((await text('#cardio-history h2')) === 'Running' && J(await ev(`[...document.querySelectorAll('#cardio-history [data-metric]')].map(b => b.dataset.metric)`)) === J(['time', 'distance', 'speed']), 'Running history: Time, and Distance and Speed because it has them');
check(/4 km \(calculated\)/.test(await text('.cardio-rows')), 'a worked-out value is marked as calculated in the history');
await go('#/progress/~cardio/treadmill');
check(!(await exists('#cardio-history [data-metric]')) && /25 min/.test(await text('.cardio-rows')) && !/km/.test(await text('#cardio-history')), 'Treadmill history: time only, no distance or speed shown');
const expC = await ev(`import('./js/store.js').then(m => JSON.parse(JSON.stringify(m.exportPayload())))`);
check(J(expC.sessions.find((x) => x.date === TODAY).exercises.find((e) => e.name === 'Treadmill').cardio) === J({ minutes: 25, distanceKm: null, speedKmh: null, incline: null, kcal: null, done: true, timerStartedAt: null }), 'JSON export keeps empty cardio fields empty (null, not 0)');
const csvC = await ev(`Promise.all([import('./js/csv.js'), import('./js/store.js')]).then(([c, m]) => c.sessionsToCSV(m.allSessions(), {}, [], []))`);
check(csvC.includes(`${TODAY},Upper,Treadmill,,,,,yes,cardio,,,,,,,,25,,,,`), 'CSV: a cardio row with the empty fields left empty');
for (const width of [320, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  await go(`#/day/${TODAY}`);
  await addCardio('Walking');
  await setValue(`${cardioCard('Walking')} [data-fkey$=":min"]`, '20');
  await sleep(200);
  await ev(`document.querySelector('${cardioCard('Walking')}').scrollIntoView({ block: 'center' }); true`);
  await sleep(150);
  const over = await ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1); }).slice(0,3).map(e => e.className || e.tagName)})()`);
  const small = await ev(`[...document.querySelectorAll('.cardio-card .cardio-input, .cardio-card .cardio-timer, .cardio-card .cardio-done')].filter(b => b.getBoundingClientRect().height < 44).length`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && small === 0, `${width} px cardio card: nothing spills, every control ≥ 44 px${over.length ? ` (${J(over)})` : ''}`);
  await shot(`51-cardio-time-only-${width}`);
  await removeCardio('Walking');
  await sleep(400);
  await go('#/progress/~cardio/running');
  const over2 = await ev(`document.documentElement.scrollWidth <= innerWidth`);
  check(over2, `${width} px cardio history: nothing spills sideways`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

// ---------------- cardio in templates (1.16) ----------------
// A future day planned for a lifting type, nothing logged yet.
const planned = await ev(`Promise.all([import('./js/store.js'), import('./js/plan.js'), import('./js/dates.js'), import('./js/types.js')]).then(([m, p, d, t]) => {
  for (let i = 14; i < 70; i++) { const date = d.addDays(${J(TODAY)}, i); const type = p.scheduledFor(date, m.state.schedule); if (t.typeById(type)?.kind === 'lift' && !m.getSession(date)) return { date, type }; }
  return null; })`);
check(!!planned, `a future ${planned?.type} day to plan (${planned?.date})`);
const overflowing = () => ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1); }).slice(0,3).map(e => e.className || e.tagName)})()`);
const openTemplate = async (type) => {
  await go('#/'); await go('#/plan');
  await ev(`(()=>{const i=[...document.querySelectorAll('input[name=tpl-type]')].find(x=>x.value===${J(type)}); i.click(); return true})()`);
  await sleep(400);
};
await openTemplate(planned.type);
check(await ev(`[...document.querySelectorAll('input[name=tpl-type]')].some(x => x.value === 'Cardio')`), 'Planner: the Cardio type has a template too');
await clickText('button.add-ex', 'Add exercise to');
await sleep(400);
check(await ev(`[...document.querySelectorAll('dialog.picker .picker-section')].some(e => e.textContent === 'Cardio')`), 'template “Add exercise” has the Cardio group');
await clickText('dialog.picker .picker-opt', 'Treadmill');
await sleep(500);
check((await exists('.tpl-cardio')) && (await ev(`document.activeElement?.dataset.fkey`)) === 'min-cardio-treadmill'
  && !(await exists('.tpl-cardio [data-fkey^="sets-"], .tpl-cardio [data-fkey^="rest-"], .tpl-cardio select')), 'a cardio item: activity and default time, no sets, reps, rest or muscle');
await setValue('[data-fkey="min-cardio-treadmill"]', '10');
await sleep(700);
for (let i = 0; i < 15 && (await ev(`!!document.querySelector('[data-fkey="up-cardio-treadmill"]') && !document.querySelector('[data-fkey="up-cardio-treadmill"]').disabled`)); i++) {
  await click('[data-fkey="up-cardio-treadmill"]');
  await sleep(250);
}
const tpl = await store(`m.state.templates[${J(planned.type)}]`);
check(J(tpl[0]) === J({ name: 'Treadmill', kind: 'cardio', minutes: 10 }) && tpl.slice(1).every((i) => i.kind !== 'cardio'), `moved first in ${planned.type}, 10 min saved (${J(tpl.map((i) => i.name))})`);
check((await text('.tpl-list > li:first-child')).includes('Treadmill') && (await text('.tpl-list > li:first-child')).includes('Cardio'), 'the editor shows it first, tagged Cardio');
const tplShot = async (name) => { await ev(`document.querySelector('.tpl-cardio').scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); true`); await sleep(150); await shot(name); };
await tplShot('57-template-cardio');
// The planned day opens with Treadmill first, Time pre-filled; nothing saved yet.
const dayFirst = async () => { await go('#/'); await go(`#/day/${planned.date}`); await sleep(300); };
await dayFirst();
const firstCard = `[data-exid]`;
check((await ev(`document.querySelector('${firstCard}').matches('${cardioCard('Treadmill')}')`))
  && (await ev(`document.querySelector('${cardioCard('Treadmill')} [data-fkey$=":min"]').value`)) === '10'
  && (await ev(`document.querySelector('${cardioCard('Treadmill')} .cardio-done').getAttribute('aria-pressed')`)) === 'false',
  'the planned day opens with Treadmill first, Time 10 min filled in, not Done');
check((await sessionOf(planned.date)) == null && (await exists('.draft-note')), 'nothing is saved just by opening it');
await shot('58-day-cardio-first');
for (const width of [320, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  await openTemplate(planned.type);
  let over = await overflowing();
  const smallT = await ev(`[...document.querySelectorAll('.tpl-cardio button, .tpl-cardio input')].filter(b => b.getBoundingClientRect().height < 32).length`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && smallT === 0, `${width} px template editor with cardio: nothing spills${over.length ? ` (${J(over)})` : ''}`);
  check(await ev(`(()=>{const n=document.querySelector('.tpl-cardio-name strong'); return n.getBoundingClientRect().height < parseFloat(getComputedStyle(n).fontSize) * 2})()`), `${width} px: the activity name stays on one line`);
  await tplShot(`57-template-cardio-${width}`);
  await dayFirst();
  over = await overflowing();
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0, `${width} px day with cardio first: nothing spills${over.length ? ` (${J(over)})` : ''}`);
  await shot(`58-day-cardio-first-${width}`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await dayFirst();
check((await sessionOf(planned.date)) == null, 'still nothing saved after looking at it again');
await setValue(`${cardioCard('Treadmill')} [data-fkey$=":distanceKm"]`, '1.5');
await sleep(900);
{
  const saved = await sessionOf(planned.date);
  check(saved?.exercises[0]?.name === 'Treadmill' && J(saved.exercises[0].cardio) === J({ minutes: 10, distanceKm: 1.5, speedKmh: null, incline: null, kcal: null, done: false, timerStartedAt: null })
    && saved.exercises.slice(1).every((e) => e.kind !== 'cardio'), `saved once you change something, in template order (${J(saved?.exercises.map((e) => e.name))})`);
}
await ev(`import('./js/store.js').then(async (m) => { await m.deleteSession(${J(planned.date)}); await m.saveTemplates({ ...m.state.templates, [${J(planned.type)}]: m.state.templates[${J(planned.type)}].filter((i) => i.kind !== 'cardio') }); return true; })`);
await go('#/');

// ---------------- Round 5: exercise library, per-exercise progress, body map ----------------
const R5 = THEME === 'dark'
  ? { lvl1: 'rgb(75, 80, 174)', lvl2: 'rgb(108, 108, 214)' }
  : { lvl1: 'rgb(168, 168, 238)', lvl2: 'rgb(128, 128, 226)' };
check((await store('[...m.state.catalog.values()].find(r => r.key === "db chest press")'))?.libId === 'Dumbbell_Bench_Press', 'v5 migration linked DB Chest Press to the library (name kept)');
check((await store('m.state.library.length')) >= 800, 'library of 800+ exercises loaded from the bundle');

// Body map: hand-worked from the seed. This week: Chest 2, Back 3, Shoulders 2.5, Biceps 1.5, Quads 2, Forearms 0.
await go('#/progress/~map');
await sleep(300);
const region = (g) => ev(`(()=>{const r=document.querySelector('.bm-region[data-group="${g}"]'); return r ? { num: r.querySelector('.bm-num').textContent.replace(' ↓', ''), under: r.querySelector('.bm-num').textContent.endsWith('↓'), name: r.querySelector('.bm-name').textContent, lvl: [...r.classList].find(c=>c.startsWith('lvl-')), fill: getComputedStyle(r.querySelector('ellipse, rect, path')).fill, label: r.getAttribute('aria-label') } : null})()`);
const chest = await region('Chest');
check(chest?.num === '2' && chest.under && chest.name === 'Chest' && chest.lvl === 'lvl-1', `front map: Chest shows its name, 2 sets and the undertrained mark (${J(chest)})`);
check(chest?.fill === R5.lvl1, `${THEME}: Chest filled with ramp step 1 (${chest?.fill})`);
check((await region('Forearms'))?.num.startsWith('0') && (await region('Forearms')).lvl === 'lvl-0', 'Forearms: 0, no fill, marked undertrained');
check((await region('Quads'))?.num === '2' && (await region('Shoulders'))?.num === '2.5' && (await region('Biceps'))?.num === '1.5', 'Quads 2, Shoulders 2.5 (secondary sets count 0.5), Biceps 1.5');
check(await ev(`[...document.querySelectorAll('.bm-region')].every(r => r.querySelector('.bm-name').textContent && r.querySelector('.bm-num').textContent && r.getAttribute('aria-label').includes('target'))`), 'every region has a label, a number and a spoken description');
check(J(await ev(`[...document.querySelectorAll('.under-list .ms-name')].map(e=>e.textContent)`)) === J(['Forearms', 'Abs', 'Adductors/Abductors', 'Neck', 'Lower back', 'Triceps', 'Hamstrings', 'Glutes', 'Calves', 'Biceps', 'Chest', 'Quads', 'Shoulders', 'Back']), `undertrained list in order of gap (${J(await ev(`[...document.querySelectorAll('.under-list .ms-name')].map(e=>e.textContent)`))})`);
check(!(await ev(`/weak|lagging|fail/i.test(document.querySelector('.bodymap').innerText)`)), 'neutral wording: no “weak” or shaming copy');
await shot('21-bodymap-front');
await clickText('.bodymap .seg-btn', 'Back');
await sleep(200);
const back = await region('Back');
check(back?.num === '3' && back.lvl === 'lvl-2' && back.fill === R5.lvl2, `back map: Back 3 sets, ramp step 2 (${J(back)})`);
check((await region('Glutes'))?.num === '1' && (await region('Lower back'))?.num === '1', 'back map: Glutes 1 and Lower back 1 (from Squat, as secondary 0.5 × 2)');
await shot('22-bodymap-back');
await clickText('.bodymap .seg-btn', 'Front');
await clickText('.bodymap .seg-btn', 'Last 4 weeks');
await sleep(200);
check((await region('Abs'))?.num === '2', `last 4 weeks: Abs averages 2 per week (8 Cable Crunch sets ÷ 4) (${(await region('Abs'))?.num})`);
await clickText('.bodymap .seg-btn', 'This week');
await sleep(200);
await clickText('.bm-card .table-toggle', 'View as table');
check((await ev(`document.querySelectorAll('.bm-card table tbody tr').length`)) === 14, 'body map as a table: 14 muscle groups');
await clickText('.bm-card .table-toggle', 'View as chart');
await click('.bm-region[data-group="Chest"]');
await sleep(300);
check((await text('dialog[open] .sheet-head h2')) === 'Chest' && (await text('#ms-sets')) === '2', 'tap Chest: sheet with sets this week');
check((await text('#ms-planned')) === '10', `planned this week from workouts and plan: 10 (${await text('#ms-planned')})`);
check((await text('dialog[open] .ms-last')) === '16 Nov', 'last trained 16 Nov');
check(await ev(`[...document.querySelectorAll('dialog[open] .ms-exercises .ms-name')].map(e=>e.textContent).join('|') === 'DB Chest Press'`), 'exercises that hit it: DB Chest Press');
await shot('23-muscle-sheet');
await click('dialog[open] .sheet-head button');
await sleep(200);
await clickText('.progress-view .section-head button', 'How it’s counted');
await sleep(200);
check(await ev(`[...document.querySelectorAll('dialog[open] .defs dt')].map(d=>d.textContent).join('|').startsWith('Sets|Main and helping muscles|This week|Last 4 weeks')`), 'body map rules in a “How it’s counted” sheet');
await click('dialog[open] .sheet-head button');
await sleep(200);
// Weekly target per muscle (Settings): Chest at 4 → 2 sets is half the target, no longer undertrained.
await go('#/settings/targets');
await setValue('#target-Chest', '4');
await sleep(200);
check((await store('m.state.settings.muscleTargets')).Chest === 4, 'weekly target per muscle saved');
await go('#/progress/~map');
check(!(await ev(`[...document.querySelectorAll('.under-list .ms-name')].some(e => e.textContent === 'Chest')`)) && (await region('Chest')).lvl === 'lvl-2', 'with a target of 4, Chest leaves the undertrained list');
await go('#/settings/targets');
await setValue('#target-Chest', '');
await sleep(200);

// Per-exercise progress: trend, stall, PR badges, history; any library exercise opens.
await go('#/progress/cable%20crunch');
await sleep(300);
check((await text('#trend-chip')).trim().startsWith('Flat'), `trend chip: Flat (${await text('#trend-chip')})`);
check((await text('#stall-note'))?.trim().startsWith('Stalled: no new best est. 1RM in the last 7 sessions'), `stalled note (${await text('#stall-note')})`);
await shot('20-exercise-stalled');
await go('#/progress/db%20chest%20press');
await sleep(300);
check((await text('#trend-chip')).trim() === 'Trend after 4 sessions', 'trend waits for 4 sessions');
check((await ev(`document.querySelectorAll('.chart .pr-label').length`)) >= 1, 'PR badges on the chart');
check((await text('#recent-h')) === 'History (3)', 'per-exercise history list');
await shot('19-exercise-chart');
await click('.ex-chooser');
await sleep(300);
check(!(await exists('dialog.picker .picker-create')), 'chart search: no “Create” option');
await typeInto('#picker-q', 'barbell curl');
await sleep(250);
await click('dialog.picker .picker-opt[data-key="barbell curl"]');
await sleep(400);
check((await ev('location.hash')) === '#/progress/barbell%20curl' && (await text('.empty-state h2')) === 'No sets of Barbell Curl yet', 'any library exercise opens in Charts');
await go('#/day/2026-11-16');
check(await exists('.ex .pr-tag'), 'PR badge on the day screen when a set beat the previous best');

// The picker: library, filters, favourites, custom exercises.
await go(`#/day/${TODAY}`);
await click('.add-row');
await sleep(400);
check(/^Search [89]\d\d exercises$/.test(await ev(`document.getElementById('picker-q').placeholder`)), `picker searches the whole library (${await ev(`document.getElementById('picker-q').placeholder`)})`);
check(J(await ev(`[...document.querySelectorAll('.picker-section')].map(e=>e.textContent)`)) === J(['Cardio', 'Recent', 'All exercises']), 'the Cardio group, then recent exercises on top');
check((await ev(`document.querySelectorAll('.picker-opt').length`)) <= 60 && (await exists('.picker-more')), `only the first rows are drawn (${await ev(`document.querySelectorAll('.picker-opt').length`)}), “Show more” for the rest`);
await shot('17-picker');
await click('.fchip[data-value="Chest"]');
await click('.fchip[data-value="dumbbell"]');
await typeInto('#picker-q', 'press');
await sleep(250);
check(await ev(`(()=>{const m=[...document.querySelectorAll('.picker-opt:not([aria-disabled]) .opt-meta')].map(e=>e.textContent); return m.length > 0 && m.every(t => t.startsWith('Chest') && t.includes('Dumbbell'))})()`), 'muscle and equipment chips filter the list');
await click('.picker-opt[data-key="dumbbell bench press"] .star');
await sleep(250);
check((await store('m.catalogRecord("Dumbbell Bench Press")'))?.favourite === true, 'star saves a favourite');
check((await ev(`document.querySelector('.picker-opt[data-key="dumbbell bench press"]')?.textContent`))?.includes('Already added'), 'a library entry you log under your own name counts as that exercise (DB Chest Press is already in the workout)');
await shot('18-picker-filtered');
await click('.fchip[data-value="Chest"]');
await click('.fchip[data-value="dumbbell"]');
await setValue('#picker-q', '');
await sleep(250);
check(J(await ev(`[...document.querySelectorAll('.picker-section')].map(e=>e.textContent)`)) === J(['Cardio', 'Favourites', 'Recent', 'All exercises']), 'favourites first (after the Cardio group)');
await click('.picker-create');
await sleep(200);
await setValue('#cx-name', 'Landmine Press X');
await setValue('#cx-primary', 'Shoulders');
await setValue('#cx-secondary', 'Triceps');
await setValue('#cx-equipment', 'barbell');
await clickText('dialog.picker button[type=submit]', 'Create exercise');
await sleep(500);
const lm = await store('m.catalogRecord("Landmine Press X")');
check(lm?.custom === true && J(lm.primary) === J(['Shoulders']) && J(lm.secondary) === J(['Triceps']) && lm.equipment === 'barbell', 'custom exercise created with its muscles and equipment');
check((await exNames()).includes('Landmine Press X'), 'and added to the workout');
check(await store('m.exportPayload().exercises.some(r => r.name === "Landmine Press X" && r.custom && r.primary[0] === "Shoulders")'), 'backups carry custom exercises and muscle tags');
check(await ev(`Promise.all([import('./js/csv.js'), import('./js/store.js')]).then(([c, m]) => c.sessionsToCSV(m.allSessions(), {}, [...m.state.catalog.values()]).includes('Landmine Press X,,,,,,exercise,,Shoulders,Triceps,barbell,yes'))`), 'CSV carries custom exercises and muscle tags');

// ---------------- consistency ----------------
// Hand-worked from the seed: weeks of 2 and 9 Nov are finished with 10 planned, 9 done (8 on the day, 1 moved),
// 1 skipped (Sat 7th), 1 extra (Sun 15th). The week of 16 Nov is running: Mon, Wed and today done = 3 of 5.
await go('#/progress/~consistency');
await sleep(300);
const T = (sel) => text(sel);
check(await ev(`[...document.querySelectorAll('.progress-view nav .seg-btn')].map(a=>a.textContent).join('|')`) === 'Charts|Records|Body map|Body|Consistency', 'Progress segments: Charts, Records, Body map, Body, Consistency');
check(await ev(`(()=>{const n=document.querySelector('.progress-view nav'); const r=n.getBoundingClientRect(); const c=n.querySelector('[aria-current=page]').getBoundingClientRect(); return c.left >= r.left - 0.5 && c.right <= r.right + 0.5 && c.height >= 40})()`), 'the current Progress segment is fully in view (the bar scrolls if needed)');
check((await T('#cons-pct')) === '90%' && (await T('#cons-sub')) === '9 of 10 planned sessions', `headline: ${await T('#cons-pct')}, ${await T('#cons-sub')}`);
check((await T('#cons-ontime')) === '80%', `on-the-day rate ${await T('#cons-ontime')}`);
check((await T('#cons-sofar')).startsWith('3 of 5 planned sessions this week so far'), `this week so far: "${await T('#cons-sofar')}"`);
check(J(await ev(`['cnt-done','cnt-skipped','cnt-extra'].map(id => document.getElementById(id).textContent)`)) === J(['9', '1', '1']), 'done 9, skipped 1, extra 1');
check((await T('#streak-week')) === '1' && (await T('#streak-day')) === '2', `streaks: week ${await T('#streak-week')}, day ${await T('#streak-day')}`);
check((await ev(`document.querySelector('#streak-week').parentElement.querySelector('.stat-sub').textContent`)) === 'best 1 week'
  && (await ev(`document.querySelector('#streak-day').parentElement.querySelector('.stat-sub').textContent`)) === 'best 7 days', 'best streaks: 1 week, 7 days');
// heatmap: one cell per day, states match the hand-worked outcome
const hm = (d) => ev(`document.querySelector('.hm[data-date="${d}"]')?.dataset.state ?? null`);
const wantStates = { '2026-11-02': 'done', '2026-11-03': 'done', '2026-11-04': 'moved', '2026-11-05': 'movedin', '2026-11-06': 'done',
  '2026-11-07': 'skipped', '2026-11-08': 'none', '2026-11-12': 'none', '2026-11-15': 'extra', '2026-11-16': 'done', '2026-11-17': 'pending',
  '2026-11-18': 'done', '2026-11-19': 'none', '2026-11-20': 'done', '2026-11-21': 'upcoming' };
const gotStates = {};
for (const d of Object.keys(wantStates)) gotStates[d] = await hm(d);
check(J(gotStates) === J(wantStates), `heatmap cells match the seeded history${J(gotStates) === J(wantStates) ? '' : ` ${J(gotStates)}`}`);
check((await ev(`document.querySelectorAll('.hm').length`)) === 28, 'heatmap: 4 weeks × 7 days');
check(await ev(`(()=>{const c=n=>getComputedStyle(document.querySelector('.hm[data-date="'+n+'"]'),'::before'); return c('2026-11-02').backgroundColor===${J(C.hmDone)} && c('2026-11-15').backgroundColor===${J(C.hmExtra)} && c('2026-11-07').backgroundColor==='rgba(0, 0, 0, 0)'})()`), 'heatmap: done is the darkest step, extra the middle step, skipped an outline');
check(await ev(`[...document.querySelectorAll('.hm-legend li')].map(l=>l.textContent).join('|')`) === 'Done|Done on another day|Extra|Skipped or not done|Rest or no plan', 'heatmap legend labels every state');
check(await ev(`document.querySelector('.hm[data-date="2026-11-07"]').getBoundingClientRect().width >= 22`), 'heatmap hit area is larger than the mark');
// weekly bars
check((await ev(`document.querySelectorAll('.bar-plan').length`)) === 3 && (await ev(`document.querySelectorAll('.bar-done').length`)) === 3, 'weekly bars: outlined planned and filled done');
check((await T('.chart .end-label')) === '3/5', `latest week labelled directly (${await T('.chart .end-label')})`);
// trend: under three finished weeks with a plan → no chart
check(await ev(`document.querySelector('#trend-h').parentElement.querySelector('.chart-empty')?.textContent.includes('three finished weeks') ?? false`), 'trend: no line from two points');
// where I skip
check((await ev(`document.querySelector('#where-h').parentElement.querySelector('.bar-row .bar-name').textContent`)) === 'Lower'
  && (await ev(`document.querySelector('#where-h').parentElement.querySelector('.bar-row .bar-val').textContent`)) === '50%', 'where I skip: Lower first at 50%');
check((await ev(`[...document.querySelectorAll('#where-h ~ div .bar-row .bar-name')].map(e=>e.textContent)[0]`)) === 'Lower'
  && (await ev(`document.querySelectorAll('#where-h ~ div .bar-row').length`)) >= 5, 'by type and by weekday sorted bars');
// a table toggle on each chart
check((await ev(`document.querySelectorAll('.cons .table-toggle').length`)) === 4, 'view as table on the bars, heatmap and both skip charts');
await clickText('#bars-h ~ .chart-block .table-toggle', 'View as table');
check(await exists('#bars-h ~ .chart-block table.data-table'), 'weekly bars → table');
// range toggle and info sheet
await clickText('.cons .seg-btn', '4 weeks');
await sleep(200);
check((await T('#cons-pct')) === '90%', '4-week range keeps the same figures (only 2 finished planned weeks exist)');
await clickText('.cons .seg-btn', '12 weeks');
await clickText('.cons-top button', 'How it’s counted');
await sleep(250);
check(await ev(`[...document.querySelectorAll('dialog[open] .defs dt')].map(d=>d.textContent).slice(0,5).join('|')`) === 'Planned session|Completed|Done|Skipped|Extra', 'info sheet lists the definitions');
await click('dialog[open] .sheet-head button');
await sleep(200);
// skip reasons: one from this screen, one from the day screen
await click('.missed-row .reason[data-date="2026-11-07"][data-reason="Busy"]');
await sleep(300);
check((await store('m.state.skipReasons')).hasOwnProperty('2026-11-07') && (await store('m.state.skipReasons'))['2026-11-07'] === 'Busy', 'one-tap reason saved');
await go('#/day/2026-11-17');
await click('.skip-row .reason[data-reason="Tired"]');
await sleep(300);
check((await store('m.state.skipReasons'))['2026-11-17'] === 'Tired' && (await sessionOf('2026-11-17')) === null, 'reason from the day screen saves no workout');
await go('#/progress/~consistency');
check(await ev(`[...document.querySelectorAll('#reason-counts div')].map(d=>d.textContent).join('|')`) === 'Busy1|Tired1', 'skip reason counts');
check(await ev(`import('./js/csv.js').then(async c => { const m = await import('./js/store.js'); const csv = c.sessionsToCSV(m.allSessions(), m.state.skipReasons); return csv.includes('2026-11-07,,,,,,,,skipped,Busy') && csv.includes('record,skip reason'); })`), 'CSV carries skip reasons');
check((await store('m.exportPayload().skipReasons'))['2026-11-07'] === 'Busy', 'backup carries skip reasons');
// heatmap tap opens the day
await click('.hm[data-date="2026-11-07"]');
await sleep(300);
check((await ev('location.hash')) === '#/day/2026-11-07', 'tapping a heatmap day opens it');
// minimum sessions per week (setting) changes the weekly streak
await go('#/settings');
await setValue('#weekly-min', '3');
await sleep(150);
check(!(await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => !t.hidden)`)), 'no toast for an autosaved setting');
check(new Set(await ev(`[...document.querySelectorAll('.settings-view .card > p.muted, .settings-view .card > p.fine')].map(p => getComputedStyle(p).fontSize)`)).size === 1, 'every Settings card uses one body-text size');
await sleep(250);
await go('#/progress/~consistency');
check((await T('#streak-week')) === '3', `weekly streak with a minimum of 3 per week: ${await T('#streak-week')}`);
await go('#/settings');
await setValue('#weekly-min', '');
await sleep(250);
check((await store('m.state.settings.weeklyMin')) === null, 'weekly minimum cleared');
// a month with no finished weeks: counts, no percentage
await go('#/cal/2026-12');
check((await ev(`document.querySelectorAll('.month-stats dd')[1].firstChild.textContent`)) === '–', 'month with no finished planned weeks shows no percentage');
await go('#/progress/~consistency');
await sleep(300);
await shot('07-consistency');
await ev(`window.scrollTo(0, 700)`);
await sleep(200);
await shot('08-consistency-heatmap');

// ---------------- no overlap: toast, rest bar, nav, content ----------------
const rect = (sel) => ev(`(()=>{const e=document.querySelector(${J(sel)}); if(!e) return null; const r=e.getBoundingClientRect(); return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,h:r.height}})()`);
const showToast = (msg, opts = {}) => ev(`import('./js/ui.js').then(m => { m.toast(${J(msg)}, ${J(opts)}); return true; })`);
const visibleToasts = () => ev(`[...document.querySelectorAll('#toasts .toast')].filter(t => !t.hidden && t.getClientRects().length).map(t => t.textContent)`);
async function checkStack(where) {
  const nav = await rect('.tabbar');
  const bar = await ev(`getComputedStyle(document.querySelector('.rest-bar') ?? document.body).display !== 'none' && !!document.querySelector('.rest-bar')`) ? await rect('.rest-bar') : null;
  const t = await rect('#toasts .toast:not([hidden])');
  if (bar) check(bar.bottom <= nav.top + 0.5, `${where}: rest bar sits above the nav`);
  if (t) check(t.bottom <= (bar ? bar.top : nav.top) + 0.5, `${where}: toast sits above the ${bar ? 'rest bar' : 'nav'}`);
  // Scrolled to the very bottom, the last content is above the bar/nav, never behind it.
  await ev(`window.scrollTo(0, document.documentElement.scrollHeight)`);
  await sleep(120);
  const lastBottom = await ev(`(()=>{const els=[...document.querySelectorAll('main .view > *')].filter(e => e.getClientRects().length); return els.at(-1).getBoundingClientRect().bottom})()`);
  check(lastBottom <= (bar ? bar.top : nav.top) + 0.5, `${where}: last content (${Math.round(lastBottom)}) clears the ${bar ? 'rest bar' : 'nav'} (${Math.round(bar ? bar.top : nav.top)})`);
}
await go(`#/day/${TODAY}`);
await click('.ex:nth-child(1 of .ex) .set-row:nth-child(1) .tick'); // an open set on today's Upper → rest in the Upper colour
await sleep(300);
check(await ev(`document.querySelector('.rest-bar').classList.contains('t-green') && getComputedStyle(document.querySelector('.rest-bar')).backgroundColor === ${J(UPPER_BLOCK)}`), 'rest bar in the session colour');
check(J(await ev(`[...document.querySelectorAll('.rest-bar button')].map(b => b.textContent.trim())`)) === J(['−15', '+15', 'Skip']) && (await text('.rest-bar .rt-label')).startsWith('Rest'), `rest bar: Rest, time, −15, +15, Skip (${J(await ev(`[...document.querySelectorAll('.rest-bar button')].map(b => b.textContent)`))}, ${await text('.rest-bar .rt-label')})`);
check(await ev(`parseFloat(getComputedStyle(document.querySelector('.rest-bar .rt-time')).fontSize) >= 20`), 'rest time at 20 px');
await showToast('Copied to Fri 27 Nov');
await sleep(150);
await checkStack('day');
await shot('09-day-rest-toast');
// toast queue: one at a time, about 2 s each
await showToast('First');
await showToast('Second');
await sleep(100);
check((await visibleToasts()).length === 1, `one toast at a time (${J(await visibleToasts())})`);
await sleep(2300);
check(J(await visibleToasts()) === J(['First']) || J(await visibleToasts()) === J(['Second']), `queued toasts follow each other (${J(await visibleToasts())})`);
await sleep(4600);
check((await visibleToasts()).length === 0, 'toasts auto-dismiss');
await go('#/timer');
await ev(`window.scrollTo(0, document.documentElement.scrollHeight)`);
await showToast('Copied to Fri 27 Nov');
await sleep(150);
const tToast = await rect('#toasts .toast:not([hidden])');
const tMode = await rect('.timer-mode');
const tCtl = await rect('.timer-controls');
check(tToast && (tToast.top >= tCtl.bottom || tToast.bottom <= tCtl.top) && tToast.top >= tMode.bottom, 'timer: toast never covers the mode switch or controls');
check(tMode.top < (await rect('.ring')).top, 'timer: Rest timer / Stopwatch switch sits under the title');
await shot('10-timer-toast');
await checkStack('timer');
await go('#/');
await showToast('Copied to Fri 27 Nov');
await sleep(150);
await checkStack('calendar');
await click('.rest-bar .skip');
await sleep(200);
check(!(await exists('.rest-bar')), 'Skip closes the bar');

// ---------------- "Nice, workout finished." only for the last set or Finish ----------------
await ev(`import('./js/store.js').then(async (m) => {
  const { newSession, newExercise } = await import('./js/model.js');
  const s = newSession('2026-11-19', m.state.settings, 'Other');
  s.exercises = [newExercise('Plank Row', [{ weight: 10, reps: 10 }, { weight: 10, reps: 10 }])];
  await m.addSession(s);
  return true;
})`);
await go('#/day/2026-11-19');
await click('.set-row:nth-child(1) .tick');
await sleep(300);
check(!(await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => /finished/.test(t.textContent))`)) && !(await sessionOf('2026-11-19')).finishedAt, 'first of two sets: not finished, no toast');
await click('.set-row:nth-child(2) .tick');
await sleep(300);
check(await waitToast(/^Nice, workout finished\.$/, 1500) && (await sessionOf('2026-11-19')).finishedAt > 0, 'ticking the last set finishes the workout: "Nice, workout finished."');
await sleep(400);
await click('[data-exid] .ex-toggle');
await sleep(200);
await click('.set-row:nth-child(2) .tick');
await sleep(300);
check((await sessionOf('2026-11-19')).finishedAt === null, 'unticking that set straight away un-finishes it');
await ev(`import('./js/store.js').then((m) => m.deleteSession('2026-11-19'))`);
await sleep(2200);

// ---------------- one-time "Which muscle does this train?" ----------------
await ev(`import('./js/store.js').then(async (m) => {
  const { newSession, newExercise } = await import('./js/model.js');
  const s = newSession('2026-11-19', m.state.settings, 'Other');
  s.exercises = [newExercise('Zercher Lunge Thing', [{ weight: 40, reps: 8 }])];
  await m.addSession(s);
  await m.ensureExercise('Zercher Lunge Thing');
  return true;
})`);
await go('#/');
check((await text('.banner p'))?.includes('Zercher Lunge Thing'), 'unmatched exercise: the calendar asks which muscle it trains');
await clickText('.banner .btn', 'Choose muscles');
await sleep(300);
await setValue('dialog[open] select', 'Quads');
await clickText('dialog[open] button[type=submit]', 'Save muscles');
await sleep(400);
check(J((await store('m.catalogRecord("Zercher Lunge Thing")')).primary) === J(['Quads']) && !(await ev(`[...document.querySelectorAll('.banner p')].some(p => p.textContent.includes('Zercher'))`)), 'answered once: muscle saved, question gone');
await ev(`import('./js/store.js').then((m) => m.deleteSession('2026-11-19'))`);

// ---------------- appearance: saved on the device, applied before first paint ----------------
if (THEME === 'light') {
  await go('#/settings');
  await click('[data-appearance="dark"]');
  await sleep(200);
  check((await ev(`document.documentElement.dataset.theme`)) === 'dark' && (await ev(`localStorage.getItem('appearance')`)) === 'dark', 'Appearance → Dark applies and is saved on the device');
  check(await ev(`[...document.querySelectorAll('meta[name=theme-color]')].every(m => m.content === '#0A0C1C' && !m.media)`), 'status bar colour follows the chosen theme');
  check((await store('m.state.settings.appearance')) === 'dark', 'appearance is in settings (backups)');
  // Reload and read the theme before any module script runs: the inline head script must have set it.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `document.addEventListener('readystatechange', () => { if (!window.__firstTheme) window.__firstTheme = document.documentElement.dataset.theme + '|' + document.documentElement.style.colorScheme; }, { once: true });` });
  await send('Page.reload', {});
  await sleep(1800);
  check((await ev(`window.__firstTheme`)) === 'dark|dark', `no theme flash: dark is set before the stylesheet and modules load (${await ev('window.__firstTheme')})`);
check(await ev(`getComputedStyle(document.body).backgroundColor === 'rgb(10, 12, 28)'`), 'dark page after reload (1.23.1: a little darker)');
  await shot('16-settings-dark');
  await go('#/settings');
  await click('[data-appearance="system"]');
  await sleep(200);
  check((await ev(`document.documentElement.dataset.theme`)) === 'light' && (await ev(`localStorage.getItem('appearance')`)) === 'system', 'back to System → light (the emulated phone setting)');
}

// ---------------- splash: on at first paint, gone as soon as the first screen renders ----------------
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  window.__splash = { atStart: null, view: null, gone: null, viewAtGone: null };
  // Frame by frame until either the splash or the first screen shows: the splash must come first.
  // (A frame before the parser reaches the body paints nothing but the page colour.)
  const probe = () => {
    const sp = document.getElementById('splash');
    const v = document.getElementById('view');
    if (sp && getComputedStyle(sp).display === 'flex') { window.__splash.atStart = true; return; }
    if (v && v.children.length) { window.__splash.atStart = false; return; }
    requestAnimationFrame(probe);
  };
  requestAnimationFrame(probe);
  new MutationObserver(() => {
    const v = document.getElementById('view');
    if (window.__splash.view === null && v && v.children.length) window.__splash.view = performance.now();
    if (window.__splash.gone === null && document.readyState !== 'loading' && !document.documentElement.classList.contains('booting')) {
      window.__splash.gone = performance.now(); window.__splash.viewAtGone = !!v?.children.length;
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
})();` });
await send('Page.reload', {});
await sleep(1800);
const sp = await ev('window.__splash');
// The first frame shows the splash, or — when boot finishes before the first frame (a warm cache) — the finished
// screen. Never a blank page or a half-built one.
check(sp.atStart === true || (sp.atStart === false && sp.viewAtGone === true),
  `first paint shows the splash or the finished first screen, never a blank page ${JSON.stringify(sp)}`);
const html = await (await fetch(`${BASE}index.html`)).text();
check(/<html[^>]*class="[^"]*booting/.test(html) || /classList\.add\('booting'\)/.test(await (await fetch(`${BASE}js/boot.js`)).text()),
  'the splash is shown from the first paint while the app is booting (booting class set before paint)');
check(/<!-- splash -->[\s\S]*id="splash"[\s\S]*<!-- \/splash -->/.test(html), 'splash (icon + VANE) is in the page itself, not added by script');
check(sp.viewAtGone === true && sp.gone - sp.view < 100, `splash leaves as soon as the first screen is there (${Math.round(sp.gone - sp.view)} ms after it)`);
check(!(await exists('#splash')) && (await visible('.tabbar')), 'splash removed; nav visible');
// Put the splash back for one capture (it's normally gone too fast to see).
await ev(`import('./js/brand.js').then((m) => { document.body.insertAdjacentHTML('afterbegin', m.splashHTML()); document.documentElement.classList.add('booting'); return true; })`);
await sleep(150);
await shot('29-splash');
await ev(`document.documentElement.classList.remove('booting'); document.getElementById('splash').remove(); true`);

// ---------------- Settings → About: VANE, version, credit ----------------
await go('#/settings');
check(await ev(`(()=>{const a=document.querySelector('#about'); const v=a.querySelector('.about-version')?.textContent; return a.querySelector('.about-brand .wordmark')?.textContent==='VANE' && !!a.querySelector('.about-brand .brand-mark svg') && v==='Version '+${J(await ev(`import('./js/model.js').then(m=>m.APP_VERSION)`))} && /free-exercise-db/.test(a.querySelector('.credit').textContent) && !!a.querySelector('.credit a[href*="free-exercise-db"]')})()`), 'About: VANE, version and the free-exercise-db credit');
check(!(await exists('.settings-view .brand-row, .progress-view .brand-row')) && (await text('main h1')) === 'Settings', 'other tabs keep their own titles (no brand row)');

// ---------------- more screens for review ----------------
await go('#/progress/db%20chest%20press');
await sleep(300);
await shot('11-progress-chart');
await go('#/progress/~body');
await shot('12-body');
await go('#/settings');
await shot('13-settings');
await go('#/plan');
await shot('14-planner');

// ---------------- 320 px and 412 px ----------------
for (const width of [320, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  for (const hash of ['#/', `#/day/${TODAY}`, '#/day/2026-11-27', '#/timer', '#/progress', '#/progress/~records', '#/progress/~map', '#/progress/~consistency', '#/settings', '#/settings/profile', '#/plan']) {
    await go(hash);
    const over = await ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1) && !e.closest('.hm-scroll, .chart-svg, .seg-scroll, .filter-row'); }).slice(0,3).map(e => e.className || e.tagName)})()`);
    check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0, `${width} px ${hash}: nothing spills sideways${over.length ? ` (${J(over)})` : ''}`);
  }
  await go('#/day/2026-11-27');
  await shot(`15-day-${width}`);
  // Brand row, month header and About: no two pieces overlap.
  const OVERLAP = (sels) => `(()=>{const els=[...document.querySelectorAll(${J(sels)})].filter(e=>e.getClientRects().length); const out=[];
    for (let i=0;i<els.length;i++) for (let j=i+1;j<els.length;j++) { if (els[i].contains(els[j])||els[j].contains(els[i])) continue;
      const a=els[i].getBoundingClientRect(), b=els[j].getBoundingClientRect();
      if (a.left<b.right-0.5 && b.left<a.right-0.5 && a.top<b.bottom-0.5 && b.top<a.bottom-0.5) out.push((els[i].className||els[i].tagName)+' × '+(els[j].className||els[j].tagName)); }
    return out.slice(0,3)})()`;
  for (const hash of ['#/', '#/cal/2026-09']) {
    await go(hash);
    const o = await ev(OVERLAP('.brand-row .brand-mark, .brand-row .wordmark, .cal-top h1, .cal-summary, .cal-top .topbar-actions > *, .banner, .today-actions'));
    check(o.length === 0, `${width} px ${hash}: brand row and month header don't overlap${o.length ? ` (${J(o)})` : ''}`);
  }
  await go('#/');
  await shot(`26-calendar-${width}`);
  await go('#/settings');
  await ev(`document.querySelector('#about').scrollIntoView({ block: 'start' }); true`);
  await sleep(200);
  const oa = await ev(OVERLAP('#about h2, #about .brand-mark, #about .wordmark, #about .about-version, #about .kv > div, #about .btn, #about p'));
  check(oa.length === 0, `${width} px Settings → About: nothing overlaps${oa.length ? ` (${J(oa)})` : ''}`);
  await shot(`27-about-${width}`);
  await go('#/progress/~map');
  await shot(`24-bodymap-${width}`);
  await go('#/progress/~body');
  await ev(`document.getElementById('measures')?.scrollIntoView({ block: 'start' }); true`);
  await sleep(150);
  await shot(`46-body-measurements-${width}`);
  await go('#/day/2026-11-27');
  await click('.add-row');
  await sleep(400);
  const pOver = await ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('dialog.picker *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1) && !e.closest('.filter-row'); }).slice(0,3).map(e => e.className || e.tagName)})()`);
  check(pOver.length === 0, `${width} px picker: nothing spills sideways${pOver.length ? ` (${J(pOver)})` : ''}`);
  await shot(`25-picker-${width}`);
  await click('dialog.picker .picker-head .btn');
  await sleep(200);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

// ---------------- offline + fonts ----------------
await go('#/');
await sleep(800);
check(await ev(`navigator.serviceWorker.getRegistration().then(r => !!r?.active)`), 'service worker active');
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await send('Page.reload', { ignoreCache: true });
// It renders in about 1.1 s on an idle machine (1.17 and 1.18 alike); give a busy one up to 6 s instead of a fixed 2 s.
for (let i = 0; i < 60 && !(await ev(`!!document.querySelector('.cal-grid .cal-day')`).catch(() => false)); i++) await sleep(100);
check(await exists('.cal-grid .cal-day'), 'reload offline: app renders');
check(await ev(`document.fonts.ready.then(() => document.fonts.check('700 16px "Plus Jakarta Sans"') && [...document.fonts].some(f => f.family.includes('Plus Jakarta') && f.status === 'loaded'))`), 'font loads offline from the cache');
check(await ev(`!!document.querySelector('.tabbar svg path') && !!document.querySelector('.cal-top .icon-btn svg path')`), 'icons render offline (inline sprite)');
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

// ---------------- layout at 360 px ----------------
await go(`#/day/2026-11-27`);
check(await ev(`document.documentElement.scrollWidth <= innerWidth`), 'no horizontal scroll at 360 px');
check(await ev(`[...document.querySelectorAll('.tick, .step-btn, .add-row, .ex-toggle, .icon-btn, .hero-type, .btn')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 44)`), 'tap targets are at least 44 px tall');
await shot('06-day-360');

// No stray "null"/"undefined" text on any screen.
for (const hash of ['#/', `#/day/${TODAY}`, '#/day/2026-11-27', '#/day/2026-11-19', '#/plan', '#/timer', '#/progress', '#/progress/~records', '#/progress/~map', '#/progress/~body', '#/progress/~consistency', '#/settings', '#/settings/profile']) {
  await go(hash);
  { const m = await ev(`(document.querySelector('main').innerText.match(/.{0,30}\\b(null|undefined|NaN)\\b.{0,30}/) ?? [''])[0]`); check(!m, `no stray null/undefined text on ${hash}${m ? ` (“${m}”)` : ''}`); }
}

// ---------------- Settings → Profile: edit every answer; changes apply from now on ----------------
const pick = (name, value) => click(`input[name="${name}"][value="${value}"]`);
await go('#/settings');
check(await exists('#profile a.row-link[href="#/settings/profile"]'), 'Settings → Profile row');
await click('#profile a.row-link');
await sleep(400);
check((await text('main h1')) === 'Profile' && (await ev(`['units','goal','experience','split','sessions'].every(n => document.querySelectorAll('input[type=radio][name='+n+']').length) && !!document.querySelector('#pf-name') && !document.querySelector('#pf-ht')`)), 'Profile edits name, units, goal, experience, split and sessions (no height field)');
check(!(await ev(`/birth|\\bsex\\b|gender|medical|condition/i.test(document.querySelector('main').innerText)`)), 'no birth date, sex or medical questions');
await shot('36-profile');
const chestBefore = await sessionOf('2026-11-16');
await pick('units', 'lb');
await sleep(300);
check((await store('m.state.profile.units')) === 'lb' && Math.abs((await store('m.state.settings.weightStep')) - 2.268) < 1e-3, 'Profile → lb: the 2.5 kg step becomes 5 lb');
await go('#/day/2026-11-27');
check(await ev(`(()=>{const i=[...document.querySelectorAll('.set-row input[inputmode=decimal]')].find(x => x.value === '71.65'); return !!i && i.closest('.val').querySelector('.unit').textContent === 'lb each' && /weight in lb per dumbbell/.test(i.getAttribute('aria-label'))})()`), 'lb everywhere: 32.5 kg shows as 71.65 lb on the day screen (DB Chest Press: “lb each”, 1.21.1)');
await ev(`(()=>{const i=[...document.querySelectorAll('.set-row input[inputmode=decimal]')].find(x => x.value === '71.65'); i.closest('.set-row').querySelector('.step-btn[aria-label*="weight plus"]').click(); return true})()`);
await sleep(200);
check(await ev(`[...document.querySelectorAll('.set-row input[inputmode=decimal]')].some(x => x.value === '76.65')`) && /weight plus 5 lb/.test(await ev(`document.querySelector('.step-btn[aria-label*="weight plus"]').getAttribute('aria-label')`)), '+ adds exactly 5 lb (71.65 → 76.65)');
check(J((await sessionOf('2026-11-16')).exercises) === J(chestBefore.exercises), 'switching units rewrites no history (still stored in kg)');
await go('#/progress/~body');
check(await ev(`/ lb$/.test(document.querySelector('.body-stats .stat-v').textContent) && document.querySelector('#body-weight').placeholder === 'lb'`), 'lb on the Body log');
check((await text('.measure-row[data-site="chest"] .measure-val')) === '40.2 in' && (await ev(`document.getElementById('body-m-chest').placeholder`)) === 'in', `measurements in inches with lb (“${await text('.measure-row[data-site="chest"] .measure-val')}”), stored in cm`);
await go('#/');
check(await ev(`/ lb/.test(document.querySelector('.weigh-btn').textContent) && /lb/.test(document.querySelector('.review').textContent)`), 'lb on the Calendar weigh-in and weekly review');
await go('#/settings');
check(await ev(`[...document.querySelectorAll('#weight-step option')].map(o=>o.textContent).join('|') === '2.5 lb|5 lb|10 lb'`), 'step choices in lb');
await go('#/settings/profile');
await pick('units', 'kg');
await sleep(300);
check((await store('m.state.settings.weightStep')) === 2.5, 'back to kg: 5 lb → 2.5 kg, nothing lost');
await pick('goal', 'strength');
await sleep(300);
await go('#/day/2026-11-27');
const strengthLines = await ev(`import('./js/profile.js').then(m => Object.values(m.GOAL_HINT.strength))`);
check(await ev(`[...document.querySelectorAll('.hint-text')].some(t => ${J(strengthLines)}.some(l => t.textContent.includes(l)))`), 'goal “Get stronger” changes the hint wording');
await go('#/');
check(await ev(`/^Get stronger:/.test(document.querySelector('.review-headline')?.textContent ?? '') && document.querySelector('.review > div dt').textContent === 'PRs'`), 'goal “Get stronger” leads the weekly review with records');
await go('#/settings/profile');
await pick('experience', 'veteran');
await sleep(300);
check((await store('m.state.settings.defaultRestSeconds')) === 90 && (await store('m.state.settings.weightStep')) === 1, 'experience 3+ years: 1 kg steps (1.19: no longer sets a rest)');
check(/1 kg steps/.test(await text('.save-line')) && !/rest/.test(await text('.save-line')), `Profile says what changed (“${await text('.save-line')}”)`);
await pick('sessions', '5');
await sleep(300);
check((await store('m.state.settings.weeklyMin')) === 5, 'sessions per week → good-week minimum');
await go('#/progress/~consistency');
check((await ev(`document.querySelector('#cons-min')?.value`)) === '5', 'good-week minimum shows (and stays editable) on Consistency');
await setValue('#cons-min', '3');
await sleep(300);
check((await store('m.state.settings.weeklyMin')) === 3, 'edited on Consistency');

// ---------------- Recomp goal and nutrition targets (1.11) ----------------
await go('#/settings/profile');
check(await exists('input[name=goal][value=recomp]') && /Recomp \(lose fat, build muscle\)/.test(await text('main')), 'Profile offers the Recomp goal');
await pick('goal', 'recomp');
await sleep(300);
await go('#/');
check(/^Recomp: /.test(await text('.review-headline')) && /weight alone/.test(await text('.review-headline')) && (await ev(`document.querySelector('.review > div dt').textContent`)) === 'Waist', `Recomp review leads with waist and reads waist, strength and weight together (“${await text('.review-headline')}”)`);
await go('#/day/2026-11-27');
const recompLines = await ev(`import('./js/profile.js').then(m => Object.values(m.GOAL_HINT.recomp))`);
check(await ev(`[...document.querySelectorAll('.hint-text')].some(t => ${J(recompLines)}.some(l => t.textContent.includes(l)))`), 'Recomp hint wording');
await go('#/settings');
check((await text('#nutrition-summary')) === 'Off', 'Settings → Nutrition: off by default');
await go('#/progress/~body');
check(/Set up/.test(await text('#nutrition-card')) && /Off until you switch it on/.test(await text('#nutrition-card')), 'Body tab offers nutrition as a card');
await go('#/settings/nutrition');
check(!(await exists('#nut-targets')) && (await exists('#nut-on')), 'nothing shows until you switch it on');
await click('#nut-on');
await sleep(400);
const lastKg = await store('m.bodyEntries().filter(e => e.weight != null).at(-1).weight');
check((await ev(`document.getElementById('nut-weight').value`)) === String(lastKg), `current weight prefilled from the Body log (${lastKg} kg)`);
check(/Add your birth year, height and activity level/.test(await text('#nut-targets')), `missing answers listed (“${await text('#nut-targets')}”)`);
await pick('nut-sex', 'male');
await typeInto('#nut-year', '1996');
await ev(`document.getElementById('nut-year').dispatchEvent(new Event('change', { bubbles: true })); true`);
await sleep(300);
await typeInto('#nut-height', '178');
await ev(`document.getElementById('nut-height').dispatchEvent(new Event('change', { bubbles: true })); true`);
await sleep(300);
await pick('nut-act', 'moderate');
await sleep(300);
const expect = await ev(`import('./js/nutrition.js').then(m => m.targets({ ...${J(await store('m.state.nutrition'))}, sex: 'male', birthYear: 1996, activity: 'moderate' }, { goal: 'recomp', heightCm: 178, thisYear: 2026 }))`);
check((await text('#nut-kcal')) === `about ${expect.calories.target.toLocaleString('en-US')}` && (await text('#nut-protein')) === `about ${expect.protein.target} g`, `Recomp estimate shown (${await text('#nut-kcal')} kcal, ${await text('#nut-protein')})`);
check(/estimate\. Range/.test(await text('#nut-targets')) && /check with a doctor/.test(await text('#nut-targets')), 'ranges, “estimate” and the doctor note');
check(!/fail|bad|cheat|guilt|too much|should/i.test(await text('main')), 'plain, non-shaming copy');
await shot('47-nutrition');
await click('#nut-how');
await sleep(400);
check((await text('dialog[open] .sheet-head h2')) === 'How it’s counted' && /Mifflin-St Jeor/.test(await text('dialog[open]')), '“How it’s counted” sheet');
await shot('48-nutrition-how');
await ev(`document.querySelector('dialog[open] .sheet-head .btn').click(); true`);
await sleep(200);
// Intake log with progress bars.
await typeInto('#intake-kcal', '1800');
await ev(`document.getElementById('intake-kcal').dispatchEvent(new Event('change', { bubbles: true })); true`);
await sleep(300);
await typeInto('#intake-protein', '120');
await ev(`document.getElementById('intake-protein').dispatchEvent(new Event('change', { bubbles: true })); true`);
await sleep(300);
check(J(await store(`m.state.intake[${J(TODAY)}]`)) === J({ kcal: 1800, protein: 120 }) && (await ev(`document.querySelector('#nut-log .bar-track').getAttribute('aria-valuenow')`)) === String(Math.round((1800 / expect.calories.target) * 100)), 'manual daily totals, with progress bars');
// Hide all numbers.
await click('#nut-hide');
await sleep(300);
check(!(await exists('#nut-kcal')) && (await exists('#nut-hidden')) && !(await ev(`[...document.querySelectorAll('.intake-bar-head')].some(h => /\\d/.test(h.textContent))`)), 'Hide all numbers: no numbers, bars only');
await go('#/progress/~body');
check((await exists('#nutrition-card .bar-track')) && !/\d/.test(await text('#nutrition-card .intake-bar-head')), 'Body tab card follows “hide numbers”');
await go('#/settings/nutrition');
await click('#nut-hide');
await sleep(300);
// Lose fat: the speed choice appears and the estimate drops.
await ev(`import('./js/store.js').then(async (m) => { await m.saveProfile({ goal: 'fat' }); return true; })`);
await go('#/settings');
await go('#/settings/nutrition');
check(await exists('input[name=nut-loss][value="20"]:checked'), 'Lose fat: −20% by default, −10 to −25% to choose');
// Bodyweight moves more than 2 kg → prompt to update.
await ev(`import('./js/store.js').then(async (m) => { await m.saveBodyEntry({ ...(m.state.body.get(${J(TODAY)}) ?? {}), date: ${J(TODAY)}, weight: ${lastKg + 2.8} }); return true; })`);
await go('#/settings');
await go('#/settings/nutrition');
check(/2\.8 kg more than/.test(await text('.nut-drift')), `weight change over 2 kg: prompt to update (“${await text('.nut-drift')}”)`);
await clickText('.nut-drift button', 'Use');
await sleep(400);
check(Math.abs((await store('m.state.nutrition.weightKg')) - (lastKg + 2.8)) < 0.01 && !(await exists('.nut-drift')), 'one tap updates the weight the estimate uses');
const exp2 = await ev(`import('./js/store.js').then(m => JSON.parse(JSON.stringify(m.exportPayload())))`);
check(exp2.nutrition?.enabled === true && exp2.nutrition.birthYear === 1996 && exp2.intake[TODAY]?.kcal === 1800, 'JSON export includes nutrition settings and the intake log');
const re2 = await ev(`import('./js/model.js').then(m => m.migrateBackup(${J(exp2)}))`);
check(re2.nutrition.activity === 'moderate' && re2.intake[TODAY].protein === 120, 'they survive export → import');
for (const width of [320, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  await go('#/settings/nutrition');
  const over = await ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1); }).slice(0,3).map(e => e.className || e.tagName)})()`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0, `${width} px Nutrition: nothing spills sideways${over.length ? ` (${J(over)})` : ''}`);
  await shot(`47-nutrition-${width}`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
// Under 18: never shown or enabled.
await go('#/settings/nutrition');
await typeInto('#nut-year', '2010');
await ev(`document.getElementById('nut-year').dispatchEvent(new Event('change', { bubbles: true })); true`);
await sleep(400);
check((await exists('#nut-minor')) && !(await exists('#nut-targets')) && (await store('m.state.nutrition.enabled')) === false, 'under 18: targets switched off and not shown');
await go('#/progress/~body');
check(!(await exists('#nutrition-card')), 'under 18: no nutrition card on the Body tab');
await go('#/settings');
check((await text('#nutrition-summary')) === 'For adults (18+)', 'under 18: Settings says it’s for adults');
await shot('47-nutrition-minor');
await ev(`import('./js/store.js').then(async (m) => { await m.saveNutrition({ birthYear: 1996, enabled: true }); await m.saveProfile({ goal: 'strength' }); return true; })`);

// ---------------- session types: a bro-split week of five coloured types ----------------
await go('#/plan');
check(await exists('#types .type-list') && (await ev(`[...document.querySelectorAll('#types .type-row strong')].map(x=>x.textContent).join(',')`)) === 'Push,Pull,Legs,Upper,Lower,Full body,Cardio,Other', 'Planner → Session types lists the built-ins');
check(await ev(`[...document.querySelectorAll('.preset-btns .btn')].map(b=>b.textContent).join('|') === 'Push/Pull/Legs|Upper/Lower|Full body|Bro split|Arnold split|5-day split'`), 'presets: PPL, Upper/Lower, Full body, Bro split, Arnold split, 5-day split (1.21)');
const cellOf = (d) => ev(`(()=>{const a=document.querySelector('.cal-day[href="#/day/${d}"]'); const p=a.querySelector('.plate'); return [...p.classList].filter(c=>/^t-/.test(c)).join('')+'|'+(a.querySelector('.plate-label')?.textContent ?? '')})()`);
// Before the preset: one future day only looked at, one edited (so it has a record of its own).
await go('#/day/2026-11-24');
check(!(await sessionOf('2026-11-24')), 'viewing a planned day saves nothing');
await go('#/day/2026-12-01');
await ev(`document.querySelector('.set-row .step-btn[aria-label*="weight plus"]').click(); true`);
await sleep(900);
check((await sessionOf('2026-12-01'))?.type === 'Pull', 'editing a planned day saves it (a day of your own)');
await go('#/plan');
await click('.preset-btns [data-preset="bro"]');
await sleep(300);
await click('dialog[open] button[value=ok]');
await sleep(700);
const bro = await store('m.state.types.filter(t => !t.hidden && !t.archived && t.kind === "lift")');
const broIds = Object.fromEntries(bro.map((t) => [t.name, t.id]));
{
  const week = (await store('m.state.schedule')).at(-1);
  const names = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((k) => week.days[k]);
  check(J(bro.map((t) => t.name).sort()) === J(['Arms', 'Back + Biceps', 'Chest + Triceps', 'Legs', 'Shoulders']) && new Set(bro.map((t) => t.color)).size === 5 && bro.every((t) => t.color), `bro split: five types, five distinct colours (${bro.map((t) => `${t.name}:${t.color}`).join(', ')})`);
  check(J(names) === J([broIds['Chest + Triceps'], broIds['Back + Biceps'], 'Legs', broIds.Shoulders, broIds.Arms, 'Break', 'Break']) && week.from === TODAY, 'bro split fills Mon–Fri from today');
  check((await store(`m.state.templates[${J(broIds['Chest + Triceps'])}].length`)) >= 5, 'Chest + Triceps comes with a starter template');
}
check(await ev(`[...document.querySelectorAll('#sched-mon option')].map(o=>o.textContent).join('|') === 'Chest + Triceps|Back + Biceps|Legs|Shoulders|Arms|Cardio|Other|Break'.replace(/^/, '—|')`), `weekly dropdown lists every type plus Break (${await ev(`[...document.querySelectorAll('#sched-mon option')].map(o=>o.textContent).join('|')`)})`);
await shot('40-planner-types');
await go('#/cal/2026-11');
check((await cellOf('2026-11-24')) === `t-${bro.find((t) => t.name === 'Back + Biceps').color}|B+B`, `preset replaces a future day you didn't edit (${await cellOf('2026-11-24')})`);
await go('#/cal/2026-12');
check((await cellOf('2026-12-01')) === 't-blue|Pull' || (await cellOf('2026-12-01')).endsWith('|Pull'), `a future day you edited keeps your choice (${await cellOf('2026-12-01')})`);
await go('#/day/2026-12-01');
check(/Changed from Back \+ Biceps/.test(await text('main')), 'its Day screen says the plan changed under it');
// Calendar: next week's five days, each a coloured plate WITH its label.
await go('#/cal/2026-11');
await go('#/cal/2026-12'); // a week with no one-off changes
const broWeek = await Promise.all(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map(cellOf));
check(J(broWeek.map((c) => c.split('|')[1])) === J(['C+T', 'B+B', 'Legs', 'Shldr', 'Arms']) && new Set(broWeek.map((c) => c.split('|')[0])).size === 5, `calendar: five colours, each with its label (${broWeek.join(', ')})`);
check(await ev(`[...document.querySelectorAll('.cal-day .plate:not(.p-none)')].every(p => p.parentElement.querySelector('.plate-label')?.textContent.trim())`), 'colour is never the only cue: every plate on the calendar has a label');
check(await ev(`[...document.querySelectorAll('.week-days .wd')].every(w => w.querySelector('.plate-label')?.textContent.trim())`), 'every week pill has a label');
await go('#/cal/2026-11');
await ev(`document.querySelector('.cal-day[href="#/day/2026-11-24"]').scrollIntoView({ block: 'center' }); true`);
await sleep(150);
await shot('41-calendar-bro');
await go('#/day/2026-11-23');
check((await text('.hero-type')) === 'Chest + Triceps' && (await ev(`document.querySelectorAll('.ex').length`)) >= 5 && (await ev(`document.querySelector('.day-view').className.includes('t-${bro.find((t) => t.name === 'Chest + Triceps').color}')`)), 'a planned Chest + Triceps day opens with its template, in its colour');
check((await ev(`[...document.querySelectorAll('.ex-name')].map(e=>e.textContent)`)).includes('Bench Press') && (await ev(`document.querySelector('[data-exid] .ex-name').title`)) === 'Barbell Bench Press - Medium Grip', 'short exercise names on the Day screen (full name kept as a tooltip)');
await shot('42-day-bro');
await click('.add-row');
await sleep(400);
await typeInto('#picker-q', 'bench press medium');
await sleep(400);
check(await ev(`(()=>{const o=document.querySelector('dialog.picker .picker-opt'); return o?.querySelector('.opt-name').textContent === 'Bench Press' && o.querySelector('.opt-full')?.textContent === 'Barbell Bench Press - Medium Grip'})()`), 'picker: the short name, with the full library name in the detail line');
await shot('45-picker-short');
await click('dialog.picker .picker-head .btn');
await sleep(200);
await ev(`document.querySelector('.day-hero .icon-btn[aria-label="Day options"]').click(); true`);
await sleep(300);
await clickText('.sheet button, dialog[open] button', 'Change session type');
await sleep(300);
check(await ev(`[...document.querySelectorAll('dialog[open] .type-opt > span:last-child')].map(s=>s.textContent).join('|') === 'Chest + Triceps|Back + Biceps|Legs|Shoulders|Arms|Cardio|Other|Break'`), `Day type switcher lists every type plus Break (${await ev(`[...document.querySelectorAll('dialog[open] .type-opt > span:last-child')].map(s=>s.textContent).join('|')`)})`);
await ev(`document.querySelector('dialog[open] .sheet-head .btn').click(); true`);
await sleep(200);
// Add types until the colours run out; then a neutral tone with its label.
await go('#/plan');
const addType = async (name) => {
  await click('#types .section-head .btn');
  await sleep(300);
  await typeInto('#type-name', name);
  await click('dialog[open] .type-form button[type=submit]');
  await sleep(500);
};
await addType('Core');
await addType('Mobility');
await addType('Grip');
{
  const t = await store('m.state.types');
  const c = (n) => t.find((x) => x.name === n);
  check(c('Core').color === 'orange' && c('Mobility').color === 'pink' && c('Grip').color === null, `new types take the next unused colour, then neutral (${['Core', 'Mobility', 'Grip'].map((n) => `${n}:${c(n).color}`).join(', ')})`);
  check(await ev(`(()=>{const r=document.querySelector('#types .type-row[data-type="${c('Grip').id}"]'); return r.classList.contains('t-neutral') && /Neutral/.test(r.textContent)})()`), 'beyond 8 colours: neutral, and the list says so');
}
for (let i = 0; i < 40 && (await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => !t.hidden && t.getClientRects().length)`)); i++) await sleep(200); // let the "added" toasts go
await click('#types .section-head .btn');
await sleep(300);
check(await ev(`document.querySelectorAll('dialog[open] .swatch-opt').length === 9 && [...document.querySelectorAll('dialog[open] .swatch-name')].every(n => n.textContent.trim())`), 'colour picker: 8 named colours and Neutral');
await shot('43-type-edit');
await ev(`document.querySelector('dialog[open] .sheet-head .btn').click(); true`);
await sleep(200);
// Rename + recolour never touches history; delete without history removes; with history archives.
const mob = (await store('m.state.types')).find((t) => t.name === 'Mobility');
await ev(`import('./js/store.js').then(async (m) => { await m.createSession('2026-11-08', ${J(mob.id)}); return true; })`);
await click(`#types .type-row[data-type="${mob.id}"] button[aria-label^="Edit"]`);
await sleep(300);
await typeInto('#type-name', 'Mobility flow');
await click('dialog[open] .type-form button[type=submit]');
await sleep(500);
check((await sessionOf('2026-11-08'))?.type === mob.id && (await store(`m.state.types.find(t => t.id === ${J(mob.id)}).name`)) === 'Mobility flow', 'rename: the logged day keeps the same type id');
const grip = (await store('m.state.types')).find((t) => t.name === 'Grip');
await click(`#types .type-row[data-type="${grip.id}"] button[aria-label^="Delete"]`);
await sleep(300);
check(/Delete Grip\?/.test(await text('dialog[open]')), 'no history: Delete');
await click('dialog[open] button[value=ok]');
await sleep(500);
check(!(await store(`m.state.types.some(t => t.id === ${J(grip.id)})`)), 'a type without history is deleted');
await click(`#types .type-row[data-type="${mob.id}"] button[aria-label^="Delete"]`);
await sleep(300);
check(/Archive Mobility flow\?/.test(await text('dialog[open]')), 'history: Archive instead of Delete');
await click('dialog[open] button[value=ok]');
await sleep(500);
check((await store(`m.state.types.find(t => t.id === ${J(mob.id)})?.archived`)) === true && (await exists('#types details.archived')), 'a type with history is archived, listed under Archived');
await go('#/cal/2026-11');
check((await cellOf('2026-11-08')) === 't-pink|MF', `past day keeps the archived type's name and colour (${await cellOf('2026-11-08')})`);
await go('#/progress/~consistency');
check(!(await ev(`/\\bt-[a-z]/.test(document.querySelector('main').innerText)`)) && (await exists('.cons-view, .consistency, main .card')), 'Consistency works with custom types (names, never raw ids)');
{
  const exp = await ev(`import('./js/store.js').then(m => JSON.parse(JSON.stringify(m.exportPayload())))`);
  check(exp.sessionTypes.some((t) => t.name === 'Chest + Triceps') && exp.sessionTypes.some((t) => t.archived) && exp.templates[broIds.Arms]?.length > 0, 'JSON export includes types (archived too) and their templates');
}
for (const width of [320, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  for (const hash of ['#/plan', '#/cal/2026-11', '#/day/2026-11-23', '#/day/2026-11-26']) {
    await go(hash);
    const over = await ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1) && !e.closest('.hm-scroll, .chart-svg, .seg-scroll, .filter-row'); }).slice(0,3).map(e => e.className || e.tagName)})()`);
    check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0, `${width} px ${hash} (bro split): nothing spills sideways${over.length ? ` (${J(over)})` : ''}`);
  }
  await go('#/cal/2026-11');
  await ev(`document.querySelector('.cal-day[href="#/day/2026-11-24"]').scrollIntoView({ block: 'center' }); true`);
  await sleep(150);
  await shot(`41-calendar-bro-${width}`);
  await go('#/plan');
  await ev(`document.querySelector('#types').scrollIntoView({ block: 'start' }); true`);
  await sleep(150);
  await shot(`40-planner-types-${width}`);
  await go('#/day/2026-11-24');
  await shot(`42-day-bro-${width}`);
}
// ---------------- saved splits: "Save as my split" (1.12) ----------------
await go('#/plan');
check(await exists('.save-split') && !(await exists('.my-split')), 'Planner: “Save as my split”, nothing saved yet');
const broWeekDays = (await store('m.state.schedule')).at(-1).days;
await click('.save-split');
await sleep(300);
await typeInto('#split-name', 'My bro week');
await click('dialog[open] .type-form button[type=submit]');
await sleep(500);
{
  const sp = (await store('m.state.splits'))[0];
  check(sp?.name === 'My bro week' && J(sp.days) === J(broWeekDays) && sp.types.map((t) => t.name).join(',') === 'Chest + Triceps,Back + Biceps,Legs,Shoulders,Arms' && sp.templates[sp.types[0].id].length >= 5, 'saved: the week, its five types and their templates');
}
check((await text('.my-split .my-split-name')).includes('My bro week') && /Yours/i.test(await text('.my-split .yours')) && (await text('.my-split .my-split-days')) === 'Mon C+T, Tue B+B, Wed Legs, Thu Shldr, Fri Arms', `listed as “Yours” with its days (“${await text('.my-split')}”)`);
await ev(`document.getElementById('my-splits').scrollIntoView({ block: 'center' }); true`);
await sleep(150);
await shot('49-planner-my-splits');
// Something else for a while: PPL; then change the snapshot's types behind its back.
await click('.preset-btns [data-preset="ppl"]');
await sleep(300);
await click('dialog[open] button[value=ok]');
await sleep(600);
const ids = Object.fromEntries((await store('m.state.splits[0].types')).map((t) => [t.name, t.id]));
await ev(`import('./js/store.js').then(async (m) => {
  await m.editSessionType(${J(ids['Back + Biceps'])}, { name: 'Pull day 2', color: 'pink' }); // edited
  await m.createSession('2026-11-07', ${J(ids['Chest + Triceps'])}); // history…
  await m.removeSessionType(${J(ids['Chest + Triceps'])}); // …so it's archived
  await m.removeSessionType(${J(ids.Arms)}); // no history: deleted
  return true;
})`);
check((await store(`m.state.types.find(t => t.id === ${J(ids['Chest + Triceps'])}).archived`)) === true && !(await store(`m.state.types.some(t => t.id === ${J(ids.Arms)})`)), 'meanwhile: Chest + Triceps archived, Arms deleted, Back + Biceps renamed');
const sessionsBefore2 = await store('m.allSessions().length');
await go('#/plan');
await click('.my-split-apply');
await sleep(400);
{
  const t = await text('dialog[open] .apply-sheet');
  check(/Replaces your week from today\. Restores these session types and templates: Chest \+ Triceps, Back \+ Biceps, Legs, Shoulders, Arms\./.test(t), 'confirm sheet: replaces the week from today, lists the types and templates it restores');
  check(/Chest \+ Triceps was archived: it's restored/.test(t) && /Pull day 2 was called Back \+ Biceps/.test(t) && /Arms was deleted since you saved this split: it's recreated/.test(t), `and says which types it restores, and why (“${t.slice(0, 140)}…”)`);
  check(/Hidden, not deleted .*: Push, Pull\./.test(t) && /Logged workouts and past days don’t change\./.test(t), 'and which types get hidden (not deleted)');
}
await shot('50-apply-split');
await click('#apply-split');
await sleep(700);
{
  const types = await store('m.state.types');
  const by = (id) => types.find((t) => t.id === id);
  const week = (await store('m.state.schedule')).at(-1);
  check(J(week.days) === J(broWeekDays) && week.from === TODAY, 'applied: the saved week from today');
  check(by(ids['Back + Biceps']).name === 'Back + Biceps' && by(ids['Chest + Triceps']).archived === false && by(ids.Arms)?.name === 'Arms', 'types restored: renamed one named back, archived one back, deleted one recreated with its id');
  check(by('Push').hidden && !by('Push').archived && by('Pull').hidden, 'other lifting types hidden, not deleted');
  check((await store(`m.state.templates[${J(ids.Arms)}].length`)) >= 5, 'templates restored');
  check((await store('m.allSessions().length')) === sessionsBefore2 && (await sessionOf('2026-11-07'))?.type === ids['Chest + Triceps'] && (await sessionOf('2026-11-16'))?.type === 'Push', 'no logged workout or past day changed');
}
// Rename, duplicate, update, delete.
const splitAction = async (label) => { await click('.my-split .icon-btn'); await sleep(300); await clickText('dialog[open] .menu-item', label); await sleep(300); };
await splitAction('Rename');
await typeInto('#split-name', 'Bro week');
await click('dialog[open] .type-form button[type=submit]');
await sleep(400);
await splitAction('Duplicate');
check(J(await store('m.state.splits.map(s => s.name)')) === J(['Bro week', 'Bro week (copy)']), 'rename and duplicate');
await ev(`import('./js/store.js').then(async (m) => { await m.saveWeek({ ...m.state.schedule.at(-1).days, sat: 'Legs' }); return true; })`);
await go('#/plan');
await splitAction('Save the current week into this split');
await click('dialog[open] button[value=ok]');
await sleep(400);
check((await store('m.state.splits[0].days.sat')) === 'Legs' && (await store('m.state.splits[0].name')) === 'Bro week', '“Save the current week into this split” updates it, keeping its name');
await ev(`document.querySelectorAll('.my-split .icon-btn')[1].click(); true`);
await sleep(300);
await clickText('dialog[open] .menu-item', 'Delete');
await sleep(300);
await click('dialog[open] button[value=ok]');
await sleep(400);
check(J(await store('m.state.splits.map(s => s.name)')) === J(['Bro week']), 'delete');
// The 10-split limit.
await ev(`import('./js/store.js').then(async (m) => { for (let i = 2; i <= 10; i++) await m.saveMySplit('Split ' + i); return true; })`);
await go('#/');
await go('#/plan');
check((await store('m.state.splits.length')) === 10 && (await ev(`document.querySelector('.save-split').disabled`)) && /most there can be/.test(await text('#my-splits')), 'at 10 saved splits, saving is off and says why');
const exp3 = await ev(`import('./js/store.js').then(m => JSON.parse(JSON.stringify(m.exportPayload())))`);
check(exp3.splits?.length === 10 && exp3.splits[0].name === 'Bro week', 'JSON export includes saved splits');
check((await ev(`import('./js/model.js').then(m => m.migrateBackup(${J(exp3)}).splits.length)`)) === 10, 'they survive export → import');
await ev(`import('./js/store.js').then(async (m) => { for (const s of m.state.splits.slice(1)) await m.deleteMySplit(s.id); return true; })`);
for (let i = 0; i < 50 && (await ev(`[...document.querySelectorAll('#toasts .toast')].some(t => !t.hidden && t.getClientRects().length)`)); i++) await sleep(200);
for (const width of [320, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  await go('#/');
  await go('#/plan');
  check((await ev(`document.querySelectorAll('.my-split').length`)) === 1, `${width} px: the Planner shows the one saved split left`);
  await ev(`document.getElementById('my-splits').scrollIntoView({ block: 'center' }); true`);
  await sleep(150);
  const over = await ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1); }).slice(0,3).map(e => e.className || e.tagName)})()`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0, `${width} px Planner with a saved split: nothing spills sideways${over.length ? ` (${J(over)})` : ''}`);
  await shot(`49-planner-my-splits-${width}`);
  await click('.my-split-apply');
  await sleep(400);
  await shot(`50-apply-split-${width}`);
  await ev(`document.querySelector('dialog[open] .apply-sheet .btn.subtle').click(); true`);
  await sleep(200);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

// Progress sub-tabs: a cut-off tab always sits under a visible edge fade, and every tab can be reached.
for (const width of [320, 360, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  for (const hash of ['#/progress', '#/progress/~consistency']) {
    await go(hash);
    await sleep(150);
    const r = await ev(`(()=>{const n=document.querySelector('.seg-scroll'); const nr=n.getBoundingClientRect();
      const cut=[...n.querySelectorAll('.seg-btn')].map(b=>b.getBoundingClientRect()).map(b=>b.left < nr.left - 0.5 ? 'left' : b.right > nr.right + 0.5 ? 'right' : null).filter(Boolean);
      const mask=getComputedStyle(n).maskImage || getComputedStyle(n).webkitMaskImage;
      return { cut, left: n.classList.contains('more-left'), right: n.classList.contains('more-right'), mask: /gradient/.test(mask) }})()`);
    check(r.mask && r.cut.every((side) => (side === 'left' ? r.left : r.right)), `${width} px ${hash}: every cut-off tab sits under an edge fade (${J(r)})`);
  }
  await ev(`(()=>{const n=document.querySelector('.seg-scroll'); n.scrollLeft = n.scrollWidth; return true})()`);
  await sleep(200);
  check(await ev(`(()=>{const n=document.querySelector('.seg-scroll'); const nr=n.getBoundingClientRect(); const last=[...n.querySelectorAll('.seg-btn')].at(-1).getBoundingClientRect(); return last.right <= nr.right + 0.5 && (n.scrollWidth <= n.clientWidth || n.classList.contains('more-left')) && !n.classList.contains('more-right')})()`), `${width} px: scrolled to the end, the last tab shows in full and the fade moves to the left`);
  if (width === 320) { await go('#/progress/~records'); await shot('44-progress-tabs-320'); }
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

// ---------------- first run: every screen at 320 / 360 / 412, then the full flow ----------------
await ev(`import('./js/store.js').then((m) => m.eraseAll()).then(() => true)`);
await ev(`import('./js/views/onboarding.js').then((m) => { m.resetOnboardingDraft(); return true; })`);
await go('#/');
check((await ev('location.hash')) === '#/welcome/1', 'after Erase all data, the first-run flow shows again');
for (const width of [320, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  for (let i = 1; i <= 5; i++) {
    await go(`#/welcome/${i}`);
    const over = await ev(`(()=>{const w=innerWidth; return [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1); }).slice(0,3).map(e => e.className || e.tagName)})()`);
    const small = await ev(`[...document.querySelectorAll('.tile, .ob-next, .ob-back, .ob-skip, .ob-input')].filter(b => b.getClientRects().length).filter(b => b.getBoundingClientRect().height < 44).map(b => b.className)`);
    check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && small.length === 0, `${width} px onboarding ${i}: nothing spills sideways, every target ≥ 44 px${over.length || small.length ? ` (${J([...over, ...small])})` : ''}`);
    if (i === 4) {
      check((await text('#split-days-ppl')) === 'Mon Push, Wed Pull, Fri Legs' && (await text('#split-days-bro')) === 'Mon C+T, Tue B+B, Wed Legs, Thu Shldr, Fri Arms', `${width} px split cards list the actual days (“${await text('#split-days-ppl')}”)`);
      await pick('split', 'ppl');
      await sleep(500);
      const clear = `(()=>{const q=document.querySelector('fieldset.sessions').getBoundingClientRect(); const n=document.querySelector('.ob-actions .btn').getBoundingClientRect(); return q.bottom <= n.top + 0.5 && q.top >= 0})()`;
      check(await ev(clear), `${width} px step 4: picking a split brings Sessions per week fully into view above Next`);
      await ev(`document.querySelector('input[name=sessions][value="6"]').focus(); true`);
      await sleep(300);
      check(await ev(`(()=>{const t=document.querySelector('input[name=sessions][value="6"]').closest('.tile').getBoundingClientRect(); return t.bottom <= document.querySelector('.ob-actions .btn').getBoundingClientRect().top + 0.5})()`), `${width} px step 4: a focused sessions tile is never under Next`);
      await pick('sessions', '6');
      check((await text('#split-days-ppl')) === 'Mon Push, Tue Pull, Wed Legs, Thu Push, Fri Pull, Sat Legs', 'split days follow sessions per week');
      await ev(`import('./js/views/onboarding.js').then((m) => { m.resetOnboardingDraft(); return true; })`);
      await go('#/welcome/3');
      await go('#/welcome/4');
    }
    if (width === 320 && i === 4) { await ev(`window.scrollTo(0, document.documentElement.scrollHeight); true`); await sleep(200); } // as after picking a split
    if (width === 320 && [2, 4, 5].includes(i)) await shot(`3${i}-onboarding-${i}-320`);
  }
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await go('#/welcome/1');
// Keyboard: Tab from the heading reaches Back/Skip with a visible focus ring.
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
check(await ev(`(()=>{const a=document.activeElement; const cs=getComputedStyle(a); return a.matches(':focus-visible') && cs.outlineStyle === 'solid' && parseFloat(cs.outlineWidth) >= 2})()`), `keyboard focus is visible (${await ev('document.activeElement.className')})`);
await shot('31-onboarding-1');
await typeInto('#ob-name', 'Sam');
await click('.ob-next');
await sleep(450);
check((await store('m.state.profile.name')) === 'Sam' && (await ev('location.hash')) === '#/welcome/2', 'Next saves the name and moves on');
await pick('units', 'lb');
await pick('goal', 'strength');
check(await ev(`document.querySelectorAll('fieldset.ob-q legend').length === 2 && document.querySelector('input[name=goal][value=strength]').checked`), 'units and goal are radio groups with legends');
await shot('32-onboarding-2');
await click('.ob-next');
await sleep(450);
check(/2\.5 lb steps\./.test(await ev(`document.querySelector('input[name=experience][value=veteran]').closest('.tile').textContent`)) && !/rest\./.test(await ev(`document.querySelector('input[name=experience][value=veteran]').closest('.tile').textContent`)), 'experience options say what they set, in lb (the step; rest goes by exercise type)');
await pick('experience', 'veteran');
await shot('33-onboarding-3');
await click('.ob-back');
await sleep(400);
check((await ev(`document.querySelector('input[name=units][value=lb]').checked && document.querySelector('input[name=goal][value=strength]').checked`)), 'Back keeps your answers');
await click('.ob-next');
await sleep(400);
check(await ev(`document.querySelector('input[name=experience][value=veteran]').checked`), 'answer kept after going back and forward');
await click('.ob-next');
await sleep(450);
check(await ev(`['bro','arnold'].every(v => document.querySelector('input[name=split][value='+v+']'))`), 'onboarding offers Bro split and Arnold split');
await pick('split', 'ul');
await sleep(100);
check(await ev(`document.querySelector('input[name=sessions][value="4"]').checked`) && (await text('#split-days-ul')) === 'Mon Upper, Tue Lower, Thu Upper, Fri Lower', 'Upper/Lower pre-selects 4 sessions a week; its card lists the days');
await sleep(400);
check(await ev(`(()=>{const q=document.querySelector('fieldset.sessions').getBoundingClientRect(); const n=document.querySelector('.ob-actions .btn').getBoundingClientRect(); return q.bottom <= n.top + 0.5 && q.top >= 0})()`), '360 px step 4: Sessions per week fully visible above Next');
await shot('34-onboarding-4');
await click('.ob-next');
await sleep(450);
check(await ev(`[...document.querySelectorAll('.ob-week .plate-label')].map(l=>l.textContent).join(',') === 'Upper,Lower,Break,Upper,Lower,Break,Break'`), `“Your week” preview shows the Upper/Lower plan (${await ev(`[...document.querySelectorAll('.ob-week .plate-label')].map(l=>l.textContent).join(',')`)})`);
await typeInto('#ob-bw', '1000');
await click('.ob-next');
await sleep(300);
check((await ev('location.hash')) === '#/welcome/5' && /between 45 and 880 lb/.test(await text('#ob-error')) && (await ev(`document.querySelector('#ob-bw').getAttribute('aria-invalid')`)) === 'true', 'out-of-range bodyweight: inline error, field marked invalid');
await typeInto('#ob-bw', '180');
await typeInto('#ob-waist', '32');
check(!(await exists('#ob-ht')) && !/height/i.test(await text('main')), 'no height question in onboarding');
await shot('35-onboarding-5');
await click('.ob-next');
await sleep(800);
check((await ev('location.hash')) === '#/' && (await exists('.cal-view')), 'Start opens the Calendar');
{
  const p = await store('m.state.profile');
  const st = await store('m.state.settings');
  const body = await store('m.bodyEntries()');
  const week = (await store('m.state.schedule')).at(-1);
  check(p.onboarding === 'done' && p.name === 'Sam' && p.units === 'lb' && p.goal === 'strength' && p.experience === 'veteran' && p.split === 'ul' && p.sessionsPerWeek === 4 && p.heightCm === null, `profile saved (${J(p)})`);
  check(Math.abs(st.weightStep - 1.134) < 1e-3 && st.weeklyMin === 4, `answers → settings: 2.5 lb step, good week = 4 (${st.weightStep}, ${st.weeklyMin})`);
  check(J(week.days) === J({ sun: 'Break', mon: 'Upper', tue: 'Lower', wed: 'Break', thu: 'Upper', fri: 'Lower', sat: 'Break' }) && week.from === TODAY, 'split fills the weekly plan from today');
  check(body.length === 1 && body[0].date === TODAY && Math.abs(body[0].weight - 81.6466) < 1e-3 && body[0].waist === 81.3, `bodyweight → first Body log entry, stored in kg/cm (${J(body)})`);
}
check((await text('.brand-row .brand-hi')) === 'Hi, Sam' && /180 lb/.test(await text('.weigh-btn')), 'Calendar: “Hi, Sam” and the weigh-in in lb');
await shot('37-calendar-after-onboarding');
await go('#/settings/profile');
check(await ev(`document.querySelector('input[name=split][value=ul]').checked && document.querySelector('input[name=goal][value=strength]').checked`), 'Profile shows the answers');
// A height stored by 1.8 (no longer asked) still travels with a backup.
await ev(`import('./js/store.js').then(async (m) => { await m.saveProfile({ heightCm: 180 }); return true; })`);
await go('#/settings');
check((await text('#profile .row-text strong')) === 'Sam' && (await text('#profile .row-text small')) === 'Goal: Get stronger', `Settings → Profile card: name and goal (“${await text('#profile .row-text')}”)`);
const exported = await ev(`import('./js/store.js').then(m => m.exportPayload())`);
check(exported.profile?.name === 'Sam' && exported.profile.units === 'lb' && exported.units === 'kg' && exported.schemaVersion === SCHEMA, 'JSON export includes the profile (data stays in kg)');
const reimported = await ev(`import('./js/model.js').then(m => m.migrateBackup(JSON.parse(${J(J(exported))})).profile)`);
check(reimported?.goal === 'strength' && reimported.split === 'ul' && reimported.heightCm === 180 && exported.profile.heightCm === 180, 'the profile (and a stored height) survives export → import');

// Custom: Start opens the Planner, and the plan is left alone.
await ev(`import('./js/store.js').then((m) => m.eraseAll()).then(() => true)`);
await go('#/');
for (let i = 1; i <= 3; i++) { await click('.ob-skip'); await sleep(400); }
await pick('split', 'custom');
await click('.ob-next');
await sleep(450);
await click('.ob-next');
await sleep(800);
check((await ev('location.hash')) === '#/plan' && (await store('m.state.profile.split')) === 'custom', 'Custom: Start opens the Planner');
check(J((await store('m.state.schedule')).at(-1).days) === J({ mon: 'Push', tue: 'Pull', wed: 'Legs', thu: 'Break', fri: 'Upper', sat: 'Lower', sun: 'Break' }), 'Custom keeps the existing plan');
// Onboarding lists your saved splits when there are any.
await ev(`import('./js/store.js').then((m) => m.eraseAll()).then(() => true)`);
await ev(`import('./js/store.js').then(async (m) => { await m.saveWeek({ sun: 'Break', mon: 'Upper', tue: 'Lower', wed: 'Break', thu: 'Full body', fri: 'Break', sat: 'Break' }); await m.saveMySplit('My 3-day'); await m.saveWeek({ sun: 'Break', mon: 'Push', tue: 'Pull', wed: 'Legs', thu: 'Break', fri: 'Upper', sat: 'Lower' }); return true; })`);
await go('#/');
for (let i = 1; i <= 3; i++) { await click('.ob-skip'); await sleep(400); }
const myId = await store('m.state.splits[0].id');
check((await exists(`input[name=split][value="my:${myId}"]`)) && /My 3-day \(yours\)/.test(await text('main')) && (await text(`#split-days-my-${myId}`)) === 'Mon Upper, Tue Lower, Thu Full', 'onboarding lists your saved split, with its days');
await pick('split', `my:${myId}`);
await click('.ob-next');
await sleep(500);
await click('.ob-next');
await sleep(800);
check((await ev('location.hash')) === '#/' && J((await store('m.state.schedule')).at(-1).days) === J({ sun: 'Break', mon: 'Upper', tue: 'Lower', wed: 'Break', thu: 'Full body', fri: 'Break', sat: 'Break' }) && (await store('m.state.settings.weeklyMin')) === 3, 'picking it applies it (3 sessions a week) and Start opens the Calendar');

// ---------------- no rest bar after the set that completes the workout (1.16) ----------------
await ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js')]).then(async ([m, model, t]) => {
  t.stopRest();
  await m.deleteSession(${J(TODAY)});
  const s = model.newSession(${J(TODAY)}, m.state.settings, 'Upper');
  s.exercises = [model.newExercise('Bench Press', [{ weight: 60, reps: 5 }, { weight: 60, reps: 5 }])];
  await m.addSession(s);
  return true; })`);
await go('#/'); await go(`#/day/${TODAY}`);
await sleep(300);
await ev(`document.querySelectorAll('[data-exid] .tick')[0].click(); true`);
await sleep(400);
check(await visible('.rest-bar'), 'a set that isn’t the last: the rest bar starts');
await ev(`document.querySelectorAll('[data-exid] .tick')[1].click(); true`);
await sleep(400);
check(!(await visible('.rest-bar')) && (await ev(`import('./js/timer.js').then((t) => t.getRest() === null)`)) && (await sessionOf(TODAY)).finishedAt > 0,
  'the final set completes the workout: no rest bar (and the earlier rest stops)');

// ---------------- warm-up: step one of today's workout (1.17) ----------------
// Today: Squat 3 × 100 kg, DB Chest Press 2 × 30 kg, nothing ticked. kg and a 2.5 kg step, so the ramp-up numbers are known.
const warmupDay = () => ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js')]).then(async ([m, model, t]) => {
  t.stopRest();
  await m.saveProfile({ units: 'kg' }, { applySplit: false });
  await m.saveSettings({ weightStep: 2.5 });
  await m.deleteSession(${J(TODAY)});
  const s = model.newSession(${J(TODAY)}, m.state.settings, 'Upper');
  s.exercises = [model.newExercise('Squat', [1, 2, 3].map(() => ({ weight: 100, reps: 5 }))), model.newExercise('DB Chest Press', [1, 2].map(() => ({ weight: 30, reps: 8 })))];
  await m.addSession(s);
  return true; })`);
const openToday = async () => { await go('#/'); await go(`#/day/${TODAY}`); await sleep(300); };
const wu = () => sessionOf(TODAY).then((s) => s?.warmup ?? null);
const ticksOff = () => ev(`[...document.querySelectorAll('[data-exid] .set-row .tick')].map(b => b.disabled)`);
const lockHints = () => ev(`[...document.querySelectorAll('.lock-hint')].map(p => p.textContent.trim())`);
// What the warm-up must never change: counts, volume, records, est. 1RM, body map, consistency.
// The header clock against the real time since the stored start. It repaints once a second and shows whole seconds,
// so it trails the real time by up to (but under) 2 s and never runs ahead.
const clockVsStart = () => ev(`import('./js/store.js').then(m => { const t=document.querySelector('.hero-clock .num').textContent.split(':').map(Number);
  return { shown: t[0] * 60 + t[1], real: (Date.now() - m.getSession(${J(TODAY)}).startedAt) / 1000 }; })`);
const clockOk = (c) => c.shown >= 1 && c.shown <= c.real + 0.1 && c.real - c.shown < 2;
const figures = () => ev(`Promise.all([import('./js/store.js'), import('./js/stats.js'), import('./js/volume.js')]).then(([m, st, v]) => {
  const all = m.allSessions(); const s = m.getSession(${J(TODAY)});
  return JSON.stringify({ count: st.sessionSetCount(s), volume: st.sessionVolume(s), records: st.exerciseRecords(all, 'squat', ${J(TODAY)}),
    map: v.weeklySets(all, { today: ${J(TODAY)}, weekStartsOn: m.state.settings.weekStartsOn, groupsOf: m.groupsOf }),
    cons: m.consistencyAnalysis(${J(TODAY)}), exercises: s.exercises.length }); })`);

await warmupDay();
await openToday();
check(await ev(`document.querySelector('.ex-list').firstElementChild.matches('.warmup')`), 'warm-up: the first card on today’s workout, before any exercise');
check(await ev(`(()=>{const t=document.querySelector('.warmup').textContent; return t.includes('5 min light cardio') && t.includes('Mobility: shoulders, elbows, hips, knees') && t.includes('Ramp-up sets: Squat') && t.includes('40 kg × 8, then 60 kg × 5')})()`),
  `warm-up checklist from today’s lifts: cardio, their joints, 40%/60% ramp-up of the first lift (${await ev(`document.querySelector('.warmup-steps')?.innerText.replace(/\\n/g, ' | ')`)})`);
check((await ev(`document.querySelectorAll('.warmup-steps li').length`)) === 3 && (await ev(`document.querySelector('.warmup-tick').getAttribute('role') === 'checkbox' && document.querySelector('.warmup-tick').getAttribute('aria-checked') === 'false'`)), 'shown as a checklist card with a checkbox');
check((await text('.hero-count')) === '0 of 5 sets', `the warm-up is not a set: "${await text('.hero-count')}"`);
check(J(await ticksOff()) === J([false, false, false, false, false]) && (await lockHints()).length === 0, 'setting off (the default): set controls work without the warm-up');
await shot('59-day-warmup');

// Settings → Workout → Require warm-up before logging.
await go('#/settings');
check((await text('#workout h2')) === 'Workout' && (await ev(`document.getElementById('require-warmup').checked`)) === false, 'Settings → Workout: “Require warm-up before logging”, off by default');
await click('#require-warmup');
await sleep(300);
check((await store('m.state.settings.requireWarmup')) === true, 'switching it on is saved');
await ev(`document.getElementById('workout').scrollIntoView({ block: 'center' }); true`);
await sleep(150);
await shot('61-settings-workout');

await openToday();
check(J(await ticksOff()) === J([true, true, true, true, true]) && (await ev(`[...document.querySelectorAll('[data-exid] .set-row .num-input, [data-exid] .set-row .step-btn, [data-exid] .add-set')].every(e => e.disabled)`)),
  'locked: every set control is off until the warm-up is ticked');
check(J(await lockHints()) === J(['Finish warm-up first', 'Finish warm-up first']) && (await ev(`document.querySelector('[data-exid] .tick').getAttribute('aria-describedby') === document.querySelector('[data-exid] .lock-hint').id`)),
  `locked controls stay visible, with the hint “Finish warm-up first” (linked to them for screen readers) (${J(await lockHints())}, ${await ev(`document.querySelector('[data-exid] .tick').getAttribute('aria-describedby') + ' / ' + document.querySelector('[data-exid] .lock-hint')?.id`)})`);
await ev(`document.querySelector('[data-exid] .tick').click(); true`);
await sleep(200);
check((await sessionOf(TODAY)).exercises[0].sets[0].done === false && (await sessionOf(TODAY)).startedAt === null, 'a locked tick does nothing');
// Show the locked rows (the warm-up card's end, the hint and the disabled sets), not just the card.
const lockedView = async () => { await ev(`document.querySelector('[data-exid]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -160); true`); await sleep(200); };
await lockedView();
check(await ev(`(()=>{const r=document.querySelector('[data-exid] .lock-hint').getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight})()`), 'the lock hint is in view for the screenshot');
await shot('60-day-warmup-locked');
await ev('scrollTo(0, 0); true');

// Start: the workout timer starts with the warm-up, so elapsed time includes it.
await click('.warmup-start');
await sleep(300);
const started = await sessionOf(TODAY);
check(started.startedAt > 0 && started.warmup?.startedAt === started.startedAt && started.warmup.done === false, 'Start starts the workout timer (stored with the warm-up)');
check(!(await exists('.warmup-start')) && (await text('.warmup .ex-sub')) === 'In progress' && J(await ticksOff()) === J([true, true, true, true, true]), `started is not done: still locked, card says “In progress”, no clock time (${await text('.warmup .ex-sub')})`);
await sleep(2200);
{
  const c = await clockVsStart();
  check(clockOk(c) && c.real >= 2, `the header clock runs from the warm-up start (shows ${c.shown} s, ${c.real.toFixed(1)} s since Start)`);
}

// Refresh mid-workout: the timer keeps running and the warm-up state stays.
await send('Page.reload', {});
await sleep(1800);
check((await ev('location.hash')) === `#/day/${TODAY}` && J(await wu()) === J(started.warmup) && (await sessionOf(TODAY)).startedAt === started.startedAt, 'refresh mid-workout: the warm-up and the start time are kept');
check((await text('.warmup .ex-sub')) === 'In progress' && !(await exists('.warmup-start')) && J(await ticksOff()) === J([true, true, true, true, true]), 'refresh: still in progress and still locked');
await sleep(1100);
{
  const c = await clockVsStart();
  check(clockOk(c) && c.real >= 4, `refresh: the clock keeps counting from the warm-up start (shows ${c.shown} s, ${c.real.toFixed(1)} s since Start)`);
}
const before = await figures();

// Tick: done, unlocked, and the first exercise comes into view.
await click('.warmup-tick');
await sleep(700);
check((await ev(`document.querySelector('.warmup-tick').getAttribute('aria-checked')`)) === 'true' && (await wu()).done === true, 'ticking the warm-up marks it done (saved)');
check(J(await ticksOff()) === J([false, false, false, false, false]) && (await lockHints()).length === 0, 'ticked: set controls unlock');
check(!(await exists('.warmup-steps')) && /^Done, (under 1|\d+) min$/.test(await text('.warmup .ex-sub')), `the finished warm-up folds away, like a finished exercise, with its length (${await text('.warmup .ex-sub')})`);
check(await ev(`(()=>{const c=document.querySelector('[data-exid]'); const r=c.getBoundingClientRect(); return r.top >= -1 && r.top < 140 && c.contains(document.activeElement) && document.activeElement.matches('.tick')})()`),
  `ticking scrolls to the first exercise and focuses its first set (top ${await ev(`Math.round(document.querySelector('[data-exid]').getBoundingClientRect().top)`)})`);
check((await figures()) === before, 'the warm-up changes no count, volume, record, est. 1RM, body map or consistency figure');
await shot('62-day-warmup-done');

// Log two sets, then untick the warm-up (a mis-tap): nothing logged is lost.
for (const i of [0, 1]) { await ev(`document.querySelectorAll('[data-exid] .set-row .tick')[${i}].click(); true`); await sleep(350); }
check((await text('.hero-count')) === '2 of 5 sets', `two sets logged: "${await text('.hero-count')}"`);
const logged = await figures();
await ev(`document.querySelector('.warmup').scrollIntoView({ block: 'start' }); true`);
await click('.warmup-tick');
await sleep(500);
const after = await sessionOf(TODAY);
check(after.warmup.done === false && after.exercises[0].sets.filter((x) => x.done).length === 2 && (await text('.hero-count')) === '2 of 5 sets', 'unticking is allowed and never deletes logged sets');
check(J(await lockHints()) === J(['Finish warm-up first', 'Finish warm-up first']) && (await ev(`document.querySelectorAll('[data-exid] .set-row .tick')[0].getAttribute('aria-pressed')`)) === 'true', `unticked: locked again, the logged sets still shown ticked (${J(await lockHints())})`);
check((await figures()) === logged, 'unticking changes no figure either');
await click('.warmup-tick');
await sleep(600);

// Backup: the warm-up travels with its workout in the JSON backup and comes back on import.
const expW = await ev(`import('./js/store.js').then(m => JSON.parse(JSON.stringify(m.exportPayload())))`);
const wuOut = expW.sessions.find((x) => x.date === TODAY)?.warmup;
check(wuOut?.done === true && wuOut.startedAt === started.startedAt && expW.settings.requireWarmup === true, 'JSON backup includes the warm-up and the setting');
const reW = await ev(`import('./js/model.js').then(m => m.migrateBackup(${J(expW)}))`);
check(J(reW.sessions.find((x) => x.date === TODAY).warmup) === J(wuOut) && reW.settings.requireWarmup === true, 'and they come back on import');

// Never on past or planned days, even with the setting on.
await ev(`Promise.all([import('./js/store.js'), import('./js/model.js')]).then(async ([m, model]) => {
  const s = model.newSession('2026-11-19', m.state.settings, 'Upper');
  s.exercises = [model.newExercise('Squat', [{ weight: 100, reps: 5 }])];
  await m.addSession(s); return true; })`);
await go('#/day/2026-11-19');
check((await exists('.warmup')) && (await lockHints()).length === 0 && J(await ticksOff()) === J([false]), 'past day: the warm-up card shows (1.18.1), nothing locked');
await ev(`import('./js/store.js').then((m) => m.deleteSession('2026-11-19'))`);
const futureDay = await ev(`Promise.all([import('./js/store.js'), import('./js/plan.js'), import('./js/dates.js'), import('./js/types.js')]).then(([m, p, d, t]) => {
  for (let i = 1; i < 30; i++) { const date = d.addDays(${J(TODAY)}, i); if (t.typeById(p.scheduledFor(date, m.state.schedule))?.kind === 'lift' && !m.getSession(date)) return date; } return null; })`);
await go(`#/day/${futureDay}`);
check(!!futureDay && (await exists('.warmup')) && (await lockHints()).length === 0 && (await sessionOf(futureDay)) === null, `planned day (${futureDay}): the warm-up card shows (1.18.1), nothing locked, nothing saved by looking`);

// A workout logged without the warm-up (as an import would bring it) is never locked.
await ev(`import('./js/store.js').then(async (m) => { const s = m.getSession(${J(TODAY)}); delete s.warmup; s.startedAt = null; await m.saveNow(s); return true; })`);
await openToday();
check((await lockHints()).length === 0 && J(await ticksOff()) === J([false, false, false, false, false]), 'today’s workout with sets logged and no warm-up (an import): not locked');

// 320, 360 and 412 px: the card and the locked rows fit, every control is a 44 px target.
for (const width of [320, 360, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  await warmupDay();
  await openToday();
  let over = await overflowing();
  const small = await ev(`[...document.querySelectorAll('.warmup button, [data-exid] .set-row button, [data-exid] .add-set')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.className)`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && small.length === 0,
    `${width} px warm-up, locked: nothing spills, every control ≥ 44 px${over.length ? ` (${J(over)})` : ''}${small.length ? ` (small: ${J(small.slice(0, 3))})` : ''}`);
  check(await ev(`(()=>{const w=document.querySelector('.warmup').getBoundingClientRect(), x=document.querySelector('[data-exid]').getBoundingClientRect(); return w.bottom <= x.top})()`), `${width} px: the warm-up sits above the first exercise`);
  await lockedView();
  await shot(`60-day-warmup-locked-${width}`);
  await ev('scrollTo(0, 0); true');
  await click('.warmup-start');
  await sleep(300);
  await click('.warmup-tick');
  await sleep(700);
  over = await overflowing();
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && J(await ticksOff()) === J([false, false, false, false, false]), `${width} px warm-up done: unlocked, nothing spills${over.length ? ` (${J(over)})` : ''}`);
  await ev('scrollTo(0, 0); true');
  await sleep(150);
  await shot(`62-day-warmup-done-${width}`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await ev(`import('./js/store.js').then(async (m) => { await m.saveSettings({ requireWarmup: false }); await m.deleteSession(${J(TODAY)}); return true; })`);

// ---------------- 1.18: warm-up times, reorder, search, Volume PRs, next-set targets ----------------
// Today (Upper): Preacher Curl 20 × 10/6/6 (8–10 reps), Hack Squat 2 × 100, Treadmill 10 min. Last time (12 Nov, and
// 5 Nov for the chart): the curl at 20 × 10, 6, 6 (440 kg) and 20 × 10, 5, 5 (400 kg). Names nothing else logs.
const R6 = { prev: '2026-11-12', older: '2026-11-05' };
const r6Day = (todayList = 'all') => ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js'), import('./js/cardio.js')]).then(async ([m, model, t, c]) => {
  t.stopRest();
  await m.saveProfile({ units: 'kg' }, { applySplit: false });
  await m.saveSettings({ weightStep: 2.5, requireWarmup: false, autoStartRest: true });
  for (const d of [${J(R6.older)}, ${J(R6.prev)}, ${J(TODAY)}]) if (m.getSession(d)) await m.deleteSession(d);
  const ex = (id, name, sets) => ({ ...model.newExercise(name, sets.map(([w, r]) => ({ weight: w, reps: r })), { target: { sets: sets.length, repsMin: 8, repsMax: 10 } }), id });
  const logged = (date, curl) => { const s = model.newSession(date, m.state.settings, 'Upper'); s.exercises = [ex('p' + date, 'Preacher Curl', curl)]; s.exercises[0].sets.forEach((x) => { x.done = true; }); return s; };
  await m.addSession(logged(${J(R6.older)}, [[20, 10], [20, 5], [20, 5]]));
  await m.addSession(logged(${J(R6.prev)}, [[20, 10], [20, 6], [20, 6]]));
  const s = model.newSession(${J(TODAY)}, m.state.settings, 'Upper');
  const all = { cu: ex('cu', 'Preacher Curl', [[20, 10], [20, 6], [20, 6]]), sq: ex('sq', 'Hack Squat', [[100, 8], [100, 8]]), tm: c.newCardioExercise('Treadmill', 'tm', 10) };
  s.exercises = ${J('__LIST__')} === 'cardio' ? [all.tm] : ${J('__LIST__')} === 'none' ? [] : [all.cu, all.sq, all.tm];
  await m.addSession(s);
  return true; })`.replaceAll('__LIST__', todayList));
const cards = () => ev(`[...document.querySelectorAll('.ex-list > [data-card]')].map(c => c.dataset.card).join()`);
const sheetBtn = async (sel) => { await sleep(250); await click(`dialog.sheet ${sel}`); await sleep(500); };
const targetsOf = (id) => ev(`[...document.querySelectorAll('[data-exid="${id}"] .set-row')].map(r => r.querySelector('.set-target:not([hidden])')?.textContent ?? null)`);
const restNext = () => ev(`document.querySelector('.rest-bar .rt-next')?.textContent ?? null`);
const setReps = (id, i, v) => setValue(`[data-fkey="${id}:${i}:r"]`, String(v));
const tickSet = async (id, i) => { await click(`[data-fkey="${id}:${i}:d"]`); await sleep(400); };

// 1. Where the card shows on today (the 1.17 gaps): a cardio-only day and a workout with nothing in it yet.
await r6Day('cardio');
await openToday();
check((await cards()) === 'warmup,tm' && J(await ev(`[...document.querySelectorAll('.warmup-steps li')].map(l => l.dataset.step)`)) === J(['cardio', 'mobility', 'build']),
  `cardio-only day today: the warm-up shows first, with a cardio checklist (${await cards()})`);
check((await ev(`document.querySelector('.warmup-steps').textContent`)).includes('Mobility: hips, knees, ankles'), 'cardio-only: mobility for hips, knees and ankles, no ramp-up sets');
await r6Day('none');
await openToday();
check((await cards()) === 'warmup', 'a workout with no exercises yet: the warm-up still shows');

// 2. Warm-up (1.19.1): one “Start” button and the tick; no clock times shown, nothing to type; the total includes it.
await r6Day();
await openToday();
check((await cards()) === 'warmup,cu,sq,tm', `order: warm-up, then the workout’s own order (${await cards()})`);
check(!(await exists('.warmup-live')) && (await text('.warmup-start')).trim() === 'Start', 'before Start: only “Start” (no times, no End)');
await click('.warmup-start');
await sleep(400);
const w1 = await wu();
const hmIn = (ms) => ev(`(()=>{const d=new Date(${J(ms)}); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')})()`);
const noClockTimes = async (...ms) => {
  const shown = await ev(`document.querySelector('.warmup').textContent`);
  const hms = await Promise.all(ms.filter(Boolean).map(hmIn));
  return !(await exists('.wt-time, [data-fkey="warmup:start"] strong, [data-fkey="warmup:end"], input[type=time]')) && !hms.some((hm) => shown.includes(hm)) && !/\b\d\d:\d\d\b/.test(shown.replace(/Running \d+:\d\d(:\d\d)?/, ''));
};
check(w1.startedAt > 0 && (await text('.warmup .ex-sub')) === 'In progress' && /^Running \d+:\d\d$/.test(await text('.wt-dur')) && (await noClockTimes(w1.startedAt)),
  `Start records the start but shows no clock time, only the live time (${await text('.wt-dur')})`);
await sleep(1200);
await click('.warmup-tick');
await sleep(700);
const w2 = await wu();
check(w2.done === true && w2.endedAt >= w1.startedAt && w2.startedAt === w1.startedAt, 'ticking sets the end time');
check(/^Done, (under 1|\d+) min$/.test(await text('.warmup .ex-sub')), `the folded card shows the length (${await text('.warmup .ex-sub')})`);
await click('[data-fkey="warmup:toggle"]');
await sleep(300);
check(!(await exists('.warmup-live, .wt-dur')) && (await noClockTimes(w2.startedAt, w2.endedAt)), 'opened: no start or end time, nothing to tap to type times');
// The menu only moves the card: no “Edit start and end times”.
await click('[data-fkey="warmup:more"]');
await sleep(300);
const wuMenu = await ev(`[...document.querySelectorAll('dialog.sheet .menu-item')].map(b => b.textContent.trim())`);
check(wuMenu.length > 0 && !wuMenu.some((t) => /time/i.test(t)) && !(await exists('dialog.sheet input')), `the warm-up menu has no times editor (${J(wuMenu)})`);
await ev(`document.querySelector('dialog.sheet')?.close(); true`);
await sleep(300);
// Old data (1.18): typed times load as stored; the card shows only the length; the total still runs from them.
const tOld = await ev(`Math.floor((Date.now() - 30 * 60000) / 60000) * 60000`);
const old = { done: true, startedAt: tOld, endedAt: tOld + 12 * 60000, manual: true };
const oldHM = [await hmIn(old.startedAt), await hmIn(old.endedAt)];
await ev(`import('./js/store.js').then(async (m) => { const s = structuredClone(m.getSession(${J(TODAY)})); s.warmup = ${J(old)}; s.startedAt = ${tOld}; await m.addSession(s); return true; })`);
await send('Page.reload', {});
await sleep(1800);
check(J(await wu()) === J(old) && (await text('.warmup .ex-sub')) === 'Done, 12 min', `a 1.18 record with typed ${oldHM.join('–')} loads unchanged and shows “${await text('.warmup .ex-sub')}”`);
await click('[data-fkey="warmup:toggle"]');
await sleep(300);
check((await noClockTimes(old.startedAt, old.endedAt)) && !(await ev(`${J(oldHM)}.some(t => document.querySelector('main, #app, body').textContent.includes(t))`)), `its ${oldHM.join(' and ')} are not shown anywhere`);
{
  const c = await ev(`(()=>{const t=document.querySelector('.hero-clock .num').textContent.split(':').map(Number); const s=t.length===3?t[0]*3600+t[1]*60+t[2]:t[0]*60+t[1]; return { shown: s, real: (Date.now() - ${tOld}) / 1000 }; })()`);
  check(c.real > 29 * 60 && Math.abs(c.shown - c.real) < 2.5, `the total still runs from the stored warm-up start (${c.shown} s shown, ${Math.round(c.real)} s since then)`);
}
await shot('63-day-warmup-old-times');

// 3. Next-set targets, "Target hit", the rest bar's Next, and a Volume PR (with no set-level PR).
check(J(await targetsOf('cu')) === J(['Target 20 × 10', 'Target 20 × 7', 'Target 20 × 7']), `targets from the same set last time, +1 rep (${J(await targetsOf('cu'))})`);
const repsBefore = await ev(`[...document.querySelectorAll('[data-exid="cu"] [data-fkey$=":r"]')].map(i => i.value)`);
await tickSet('cu', 0);
check((await targetsOf('cu'))[0] === 'Target hit 20 × 10' && (await ev(`document.querySelector('[data-exid="cu"] .set-target').classList.contains('hit')`)), `met: “Target hit” (${(await targetsOf('cu'))[0]})`);
check((await restNext()) === 'Rest, set 2 of 3 · Next 20 × 7', `the rest bar says which rest, with the next set’s target (${await restNext()})`);
check(J(await ev(`[...document.querySelectorAll('[data-exid="cu"] [data-fkey$=":r"]')].map(i => i.value)`)) === J(repsBefore), 'targets never change what’s in the inputs');
await tickSet('cu', 1); // 20 × 6: short of 20 × 7
check(J(await targetsOf('cu')) === J(['Target hit 20 × 10', 'Target was 20 × 7', 'Target 20 × 6']), `short: the next set keeps the weight and aims for at least those reps (${J(await targetsOf('cu'))})`);
check((await restNext()) === 'Rest, set 3 of 3 · Next 20 × 6', `rest bar follows (${await restNext()})`);
await ev(`document.querySelector('.rest-bar').scrollIntoView(); true`);
await shot('64-day-targets');
await setReps('cu', 2, 7);
await tickSet('cu', 2); // 20 × 10, 6, 7 = 460 kg > 440 on 3 sets
await sleep(500);
check((await text('[data-exid="cu"] .vol-line')).trim() === 'Volume PR Volume +20 kg vs last time' && (await ev(`!!document.querySelector('[data-exid="cu"] .vol-line .pr-tag.vol-tag')`)),
  `Volume PR badge and delta line on the card (“${await text('[data-exid="cu"] .vol-line')}”)`);
check((await ev(`document.querySelector('.hero-pr').hidden`)) === true && (await ev(`import('./js/stats.js').then(st => import('./js/store.js').then(m => st.prsForSession(m.allSessions(), m.getSession(${J(TODAY)}), ${J(TODAY)}).size))`)) === 0,
  'no set-level PR: the existing PR count stays at none');
check((await restNext()) === 'Next exercise: Hack Squat', `after an exercise: the rest between exercises (never logged, so no target) (${await restNext()})`);
await ev(`document.querySelector('[data-exid="cu"]').scrollIntoView({ block: 'center' }); true`);
await sleep(200);
await shot('65-day-volume-pr');
await ev(`import('./js/timer.js').then(t => { t.stopRest(); return true; })`);
await click('.finish-btn');
await sleep(400);
check(await ev(`[...document.querySelectorAll('dialog.sheet .pr-list li')].some(li => li.querySelector('.vol-tag')?.textContent === 'Volume PR' && li.textContent.includes('Preacher Curl: 460 kg (was 440)'))`), 'the finish sheet lists the Volume PR');
await click('dialog.sheet .sheet-head button');
await sleep(300);
await go('#/progress/~records');
check(await ev(`[...document.querySelectorAll('.rec')].some(r => r.querySelector('.rec-name').textContent.includes('Preacher Curl') && (r.querySelector('.rec-volume')?.textContent ?? '').startsWith('Best volume 460 kg · 3 sets, '))`),
  `Records show the best volume (${await ev(`[...document.querySelectorAll('.rec')].find(r => r.textContent.includes('Preacher Curl'))?.querySelector('.rec-volume')?.textContent`)})`);
await go('#/progress/preacher%20curl');
await clickText('.seg-btn', 'Volume');
await sleep(300);
check((await ev(`document.querySelectorAll('.chart-svg circle.dot.pr').length`)) === 2 && (await ev(`document.querySelectorAll('.history .vol-tag').length`)) === 2,
  `Progress: Volume PRs marked on the Volume chart and in the history (${await ev(`document.querySelectorAll('.chart-svg circle.dot.pr').length`)} on the chart)`);
await shot('66-progress-volume-pr');
await clickText('.seg-btn', 'Est. 1RM');

// 4. Reorder: menu, keyboard and drag, on today's workout; the warm-up moves the same way. That day only.
await r6Day();
await openToday();
await click('[data-fkey="sq:more"]');
await sheetBtn('[data-move="up"]');
check((await cards()) === 'warmup,sq,cu,tm' && J((await sessionOf(TODAY)).exercises.map((e) => e.id)) === J(['sq', 'cu', 'tm']), `⋯ → Move up (saved: ${await cards()})`);
await click('[data-fkey="tm:more"]');
await sleep(250);
check(await ev(`document.querySelector('dialog.sheet [data-move="down"]').disabled === true && document.querySelector('dialog.sheet .menu-item.danger').textContent.includes('Remove Treadmill')`), 'cardio has the same menu; the last card can’t move down');
await click('dialog.sheet .sheet-head button');
await sleep(300);
await ev(`document.querySelector('[data-fkey="tm:grip"]').focus(); true`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 });
await sleep(600);
check((await cards()) === 'warmup,sq,tm,cu' && (await ev(`document.activeElement?.dataset.fkey`)) === 'tm:grip' && (await ev(`document.querySelector('.day-view > p[aria-live]').textContent`)) === 'Treadmill moved to 3 of 4.',
  `grip + ↑ moves it, keeps focus and says where it went (${await cards()})`);
await click('[data-fkey="warmup:more"]');
await sheetBtn('[data-move="down"]');
check((await cards()) === 'sq,warmup,tm,cu' && (await wu()).pos === 1, `the warm-up moves like any card (pos ${(await wu())?.pos})`);
// Drag the curl (last) to the top with a finger.
{
  const g = await ev(`(()=>{document.querySelector('[data-card="cu"]').scrollIntoView({block:'center'}); const r=document.querySelector('[data-fkey="cu:grip"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await sleep(200);
  const top = await ev(`(()=>{const r=document.querySelector('.ex-list > [data-card]').getBoundingClientRect(); return r.top; })()`);
  const pt = (x, y) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(g.x, g.y) });
  for (let i = 1; i <= 12; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(g.x, g.y + ((Math.max(top - 40, 100) - g.y) * i) / 12) }); await sleep(40); }
  check(await ev(`!!document.querySelector('.ex-list > .dragging')`), 'dragging: the card lifts');
  // Held near the top: the page scrolls up under the finger until the curl passes the first card (slower runs need longer).
  for (let i = 0; i < 150 && (await cards()) !== 'cu,sq,warmup,tm'; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(g.x, 60 + (i % 2)) }); await sleep(80); }
  if ((await cards()) !== 'cu,sq,warmup,tm') console.log(`  (drag: still ${await cards()} at scrollY ${await ev('scrollY')})`);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(700);
}
check((await cards()) === 'cu,sq,warmup,tm' && J((await sessionOf(TODAY)).exercises.map((e) => e.id)) === J(['cu', 'sq', 'tm']) && (await wu()).pos === 2,
  `drag by the grip: the curl to the top, saved (${await cards()}, warm-up at ${(await wu())?.pos})`);
await send('Page.reload', {});
await sleep(1800);
check((await cards()) === 'cu,sq,warmup,tm', 'refresh: the order stays');
{
  const exp = await ev(`import('./js/store.js').then(m => JSON.parse(JSON.stringify(m.exportPayload())))`);
  const mine = exp.sessions.find((x) => x.date === TODAY);
  const back = (await ev(`import('./js/model.js').then(m => m.migrateBackup(${J(exp)}))`)).sessions.find((x) => x.date === TODAY);
  check(J(mine.exercises.map((e) => e.name)) === J(['Preacher Curl', 'Hack Squat', 'Treadmill']) && mine.warmup.pos === 2
    && J(back.exercises.map((e) => e.name)) === J(['Preacher Curl', 'Hack Squat', 'Treadmill']) && back.warmup.pos === 2, 'the order and the warm-up’s place are in the JSON backup and come back on import');
}
check(J(await store(`m.state.templates.Upper.map(t => t.name)`)) !== J(['Preacher Curl', 'Hack Squat', 'Treadmill']) && !(await store(`m.state.templates.Upper.some(t => t.name === 'Preacher Curl')`)), 'moving changes that day only: the template is untouched');
await ev('scrollTo(0, 0); true');
await sleep(200);
await shot('67-day-reordered');

// A planned day and a logged day reorder too; "Save this order to the template" writes it to the template.
const tmplBefore = await store(`m.state.templates`);
await go(`#/day/${futureDay}`);
const fType = await ev(`document.querySelector('.hero-type').textContent`);
// 1.18.1: the warm-up card shows on planned days too (first); move the exercises below it.
const plannedAll = (await cards()).split(',');
const plannedCards = plannedAll.filter((c) => c !== 'warmup');
await click(`[data-fkey="${plannedCards[1]}:more"]`);
await sheetBtn('[data-move="up"]');
const fSaved = await sessionOf(futureDay);
const fNames = fSaved?.exercises.map((e) => e.name) ?? [];
check(!!fSaved && plannedAll[0] === 'warmup' && (await cards()) === ['warmup', plannedCards[1], plannedCards[0], ...plannedCards.slice(2)].join(), `planned day (${futureDay}): Move up works, and saves that day (${fNames.slice(0, 3).join(', ')})`);
check(J(await store(`m.state.templates`)) === J(tmplBefore), 'the template is unchanged until you ask');
await click(`[data-fkey="${plannedCards[0]}:more"]`);
await sheetBtn('[data-move="template"]');
const tType = fSaved.type;
const tAfter = await store(`m.state.templates[${J(tType)}].map(t => t.name)`);
check(J(tAfter.slice(0, 2)) === J(fNames.slice(0, 2)) && tAfter.length === tmplBefore[tType].length && (await waitToast(/Saved this order to the .* template/)),
  `“Save this order to the ${fType} template” (now ${tAfter.slice(0, 3).join(', ')}…)`);
await ev(`import('./js/store.js').then(async m => { await m.saveTemplates(${J(tmplBefore)}); await m.deleteSession(${J(futureDay)}); return true; })`);
const LOGGED = '2026-11-04'; // a logged day of its own (two ticked exercises, no warm-up)
await ev(`Promise.all([import('./js/store.js'), import('./js/model.js')]).then(async ([m, model]) => {
  const s = model.newSession(${J(LOGGED)}, m.state.settings, 'Pull');
  s.exercises = ['Face Pull', 'Barbell Shrug'].map((n) => model.newExercise(n, [{ weight: 20, reps: 12 }]));
  s.exercises.forEach((e) => { e.sets[0].done = true; });
  await m.addSession(s); return true; })`);
await go(`#/day/${LOGGED}`);
const loggedBefore = (await sessionOf(LOGGED)).exercises.map((e) => e.name);
const lcAll = (await cards()).split(',');
const lc = lcAll.filter((c) => c !== 'warmup');
check(lcAll[0] === 'warmup', 'a logged day shows the warm-up card too (1.18.1), first');
await click(`[data-fkey="${lc[1]}:more"]`);
await sheetBtn('[data-move="up"]');
const loggedAfter = (await sessionOf(LOGGED)).exercises.map((e) => e.name);
check(J(loggedAfter) === J([loggedBefore[1], loggedBefore[0], ...loggedBefore.slice(2)]), `a logged day reorders too (${loggedAfter.join(', ')})`);
await click(`[data-fkey="${lc[1]}:more"]`);
await sheetBtn('[data-move="down"]');
check(J((await sessionOf(LOGGED)).exercises.map((e) => e.name)) === J(loggedBefore), 'and moves back');
await ev(`import('./js/store.js').then((m) => m.deleteSession(${J(LOGGED)}))`);

// 5. Search: synonyms, typos, and "Create custom exercise 'X'" with a muscle picker when nothing matches.
await openToday();
await click('[data-fkey="add-exercise"]');
await sleep(500);
const pickerNames = () => ev(`[...document.querySelectorAll('.picker-opt .opt-name')].map(e => e.textContent)`);
await setValue('#picker-q', 'supinated row');
await sleep(250);
check((await pickerNames()).includes('Reverse Grip Bent-Over Rows') && (await pickerNames()).includes('Underhand Seated Cable Row'), `“supinated row” finds the reverse-grip and underhand rows (${(await pickerNames()).slice(0, 4).join(', ')})`);
await setValue('#picker-q', 'pulldwon');
await sleep(250);
check((await pickerNames()).some((n) => /Pulldown/.test(n)), 'a typo still finds it (“pulldwon”)');
await setValue('#picker-q', 'squat bulgarian');
await sleep(250);
check((await pickerNames())[0] === 'Bulgarian Split Squat', `words in any order, and the supplement list (${(await pickerNames())[0]})`);
await setValue('#picker-q', 'Zottman Hammer Row');
await sleep(250);
check((await exists('.picker-new')) && (await text('.picker-quick-create')).trim() === 'Create custom exercise “Zottman Hammer Row”' && (await ev(`document.querySelector('.picker-quick-create').disabled`)),
  'nothing matches: “Create custom exercise ‘X’” from the search text, waiting for a muscle');
await shot('68-picker-create');
await clickText('.picker-new .fchip', 'Back');
await sleep(150);
await click('.picker-quick-create');
await sleep(700);
check(!(await exists('dialog.picker')) && (await sessionOf(TODAY)).exercises.some((e) => e.name === 'Zottman Hammer Row') && J(await store(`m.catalogRecord('Zottman Hammer Row').primary`)) === J(['Back']),
  'picking a muscle and Create adds it to the workout, with that muscle');

// 6. 320, 360 and 412 px: the new controls fit, are 44 px tall, and the rest bar's Next line isn't cut off.
for (const width of [320, 360, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  await r6Day();
  await openToday();
  await click('.warmup-start');
  await sleep(300);
  await click('.warmup-tick');
  await sleep(700);
  await click('[data-fkey="warmup:toggle"]');
  await sleep(300);
  await tickSet('cu', 0);
  const over = await overflowing();
  const small = await ev(`[...document.querySelectorAll('.drag-handle, .warmup button, [data-exid] .ex-head button, .rest-bar button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.className)`);
  const narrow = await ev(`[...document.querySelectorAll('.drag-handle')].filter(b => b.offsetParent && b.getBoundingClientRect().width < 24).length`);
  const cut = await ev(`(()=>{const n=document.querySelector('.rest-bar .rt-next'); return !n || n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1})()`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && small.length === 0 && narrow === 0 && !cut,
    `${width} px 1.18 day: nothing spills, controls ≥ 44 px tall, grips ≥ 24 px wide, “${await restNext()}” fits${over.length ? ` (${J(over)})` : ''}${small.length ? ` (small: ${J(small.slice(0, 3))})` : ''}`);
  check(await ev(`(()=>{const b=document.querySelector('.rest-bar').getBoundingClientRect(), n=document.querySelector('.tabbar').getBoundingClientRect(); return b.bottom <= n.top})()`), `${width} px: the taller rest bar stays above the nav`);
  await ev('scrollTo(0, 0); true');
  await sleep(150);
  await shot(`63-day-1-18-${width}`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await ev(`Promise.all([import('./js/store.js'), import('./js/timer.js')]).then(async ([m, t]) => { t.stopRest(); for (const d of [${J(R6.older)}, ${J(R6.prev)}, ${J(TODAY)}]) if (m.getSession(d)) await m.deleteSession(d); return true; })`);

// ---------------- 1.19.1: one “Start” button on every day, the tick ends it, no clock times, nothing to type ----------------
const wuState = () => ev(`document.querySelector('.warmup')?.dataset.state ?? null`);
const heroSecs = () => ev(`(()=>{const c=document.querySelector('.hero-clock'); if(!c||c.hidden) return null; const t=c.querySelector('.num').textContent.split(':').map(Number); return t.length===3?t[0]*3600+t[1]*60+t[2]:t[0]*60+t[1];})()`);
const seedWu = (date, kind = 'lift', warmup = null) => ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js'), import('./js/cardio.js')]).then(async ([m, model, t, c]) => {
  t.stopRest();
  if (m.getSession(${J(date)})) await m.deleteSession(${J(date)});
  const s = model.newSession(${J(date)}, m.state.settings, ${J(kind)} === 'rest' ? 'Break' : ${J(kind)} === 'cardio-untyped' ? null : 'Upper');
  s.exercises = ${J(kind)} === 'rest' ? [] : ${J(kind)} === 'cardio-untyped' ? [c.newCardioExercise('Walking', 'wk', 20)]
    : [{ ...model.newExercise('Preacher Curl', [{ weight: 20, reps: 8 }, { weight: 20, reps: 8 }]), id: 'pc' }];
  const w = ${J(warmup)};
  if (w) s.warmup = w;
  await m.addSession(s); return true; })`);
const fitCheck = async (label) => {
  const over = await overflowing();
  const small = await ev(`[...document.querySelectorAll('.warmup button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.className)`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && small.length === 0,
    `${label}: nothing spills, warm-up controls ≥ 44 px${over.length ? ` (${J(over)})` : ''}${small.length ? ` (small: ${J(small)})` : ''}`);
};
const noTimesUI = () => ev(`!document.querySelector('.wt-time, input[type=time], #wu-start, #wu-end') && ![...document.querySelectorAll('.warmup button')].some(b => /\b(End|Skip)\b|times/i.test(b.textContent))`);
const liveText = () => ev(`document.querySelector('.warmup .wt-dur')?.textContent ?? null`);
const PAST = '2026-11-19';
for (const width of [320, 360, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  const W = `${width} px`;
  // Today, not started: one “Start” button and the tick. No times, no clock yet.
  await seedWu(TODAY);
  await openToday();
  check((await wuState()) === 'idle' && (await text('.warmup-start')).trim() === 'Start' && !(await exists('.warmup-live')) && (await noTimesUI()) && (await heroSecs()) === null,
    `${W} not started: “Start” and the tick only; no times; no workout clock`);
  await fitCheck(`${W} not started`);
  await shot(`69-warmup-idle-${width}`);
  // Start: the workout clock appears and the card shows “Running m:ss”, never the start's clock time.
  await click('.warmup-start');
  await sleep(1300);
  const sR = await sessionOf(TODAY);
  const live1 = await liveText();
  check((await wuState()) === 'running' && sR.warmup.startedAt > 0 && sR.startedAt === sR.warmup.startedAt && (await heroSecs()) >= 1 && /^Running \d+:\d\d$/.test(live1)
    && (await text('.warmup .ex-sub')) === 'In progress' && (await noClockTimes(sR.warmup.startedAt)) && (await noTimesUI()),
    `${W} Start: the header clock appears, the card shows the live time (${live1}) and no start time`);
  await sleep(1100);
  check((await liveText()) !== live1, `${W} the warm-up time counts up live (${await liveText()})`);
  await fitCheck(`${W} running`);
  await shot(`70-warmup-running-${width}`);
  // The tick ends it: end time, length, scroll to the first exercise. The workout clock keeps running.
  const clockAtEnd = await heroSecs();
  await click('.warmup-tick');
  await sleep(900);
  const sE = await sessionOf(TODAY);
  check((await wuState()) === 'ended' && sE.warmup.endedAt >= sE.warmup.startedAt && sE.startedAt === sR.startedAt && sE.finishedAt === null && /^Done, /.test(await text('.warmup .ex-sub')),
    `${W} the tick ends the warm-up (${await text('.warmup .ex-sub')}); the workout clock is not reset or stopped`);
  check(await ev(`(()=>{const r=document.querySelector('[data-exid="pc"]').getBoundingClientRect(); return r.top >= -1 && r.top < 140})()`), `${W} and scrolls to the first exercise`);
  await sleep(1200);
  check((await heroSecs()) > clockAtEnd, `${W} the workout clock keeps running after the warm-up (${clockAtEnd} s → ${await heroSecs()} s)`);
  await ev('scrollTo(0, 0); true');
  await click('[data-fkey="warmup:toggle"]');
  await sleep(300);
  check(!(await exists('.warmup-live')) && (await noClockTimes(sE.warmup.startedAt, sE.warmup.endedAt)) && (await noTimesUI()), `${W} ended, opened: no start or end time`);
  await fitCheck(`${W} ended`);
  await shot(`71-warmup-ended-${width}`);
  // A tick without Start: done, no times invented, no editor. The workout clock starts (today).
  await seedWu(TODAY);
  await openToday();
  await click('.warmup-tick');
  await sleep(700);
  const sF = await sessionOf(TODAY);
  check((await wuState()) === 'ended' && !(await exists('dialog.sheet[open]')) && sF.warmup.startedAt === null && !('endedAt' in sF.warmup) && (await text('.warmup .ex-sub')) === 'Done' && sF.startedAt > 0,
    `${W} a tick without Start: done (“${await text('.warmup .ex-sub')}”), no times, no editor; the workout clock starts`);
  await ev('scrollTo(0, 0); true');
  await shot(`72-warmup-tick-only-${width}`);
  // An earlier day: the same “Start” and the tick. Its time runs live; today's workout clock is never stamped on it.
  await seedWu(PAST);
  await go(`#/day/${PAST}`);
  check((await wuState()) === 'idle' && (await text('.warmup-start')).trim() === 'Start' && (await noTimesUI()), `${W} past day: the card shows “Start”`);
  await click('.warmup-start');
  await sleep(1300);
  const pR = await sessionOf(PAST);
  check((await wuState()) === 'running' && pR.warmup.startedAt > 0 && pR.startedAt === null && /^Running \d+:\d\d$/.test(await liveText()) && (await heroSecs()) === null && (await noClockTimes(pR.warmup.startedAt)),
    `${W} past day: Start runs it (${await liveText()}), no workout clock there`);
  await click('.warmup-tick');
  await sleep(800);
  const pE = await sessionOf(PAST);
  check((await wuState()) === 'ended' && pE.warmup.endedAt >= pE.warmup.startedAt && pE.startedAt === null && /^Done, /.test(await text('.warmup .ex-sub')) && (await heroSecs()) === null,
    `${W} past day: the tick ends it (${await text('.warmup .ex-sub')})`);
  await ev('scrollTo(0, 0); true');
  await click('[data-fkey="warmup:toggle"]');
  await sleep(300);
  await fitCheck(`${W} past day`);
  await shot(`73-warmup-past-${width}`);
  // A planned day: the same; nothing is saved by just looking; nothing locked.
  await go(`#/day/${futureDay}`);
  check((await wuState()) === 'idle' && (await sessionOf(futureDay)) === null && (await text('.warmup-start')).trim() === 'Start', `${W} planned day (${futureDay}): the card shows “Start”; viewing saves nothing`);
  await click('.warmup-start');
  await sleep(1300);
  check((await wuState()) === 'running' && /^Running \d+:\d\d$/.test(await liveText()) && (await sessionOf(futureDay))?.startedAt === null, `${W} planned day: Start runs it (${await liveText()})`);
  await fitCheck(`${W} planned day running`);
  await shot(`74-warmup-future-${width}`);
  await click('.warmup-tick');
  await sleep(800);
  check((await wuState()) === 'ended' && (await sessionOf(futureDay))?.warmup?.done === true && (await heroSecs()) === null && (await lockHints()).length === 0, `${W} planned day: the tick ends it (no clock, nothing locked)`);
  await ev(`import('./js/store.js').then(async (m) => { await m.deleteSession(${J(futureDay)}); await m.deleteSession(${J(PAST)}); return true; })`);
}
// Old data: a 1.18 record with typed times on an earlier day loads without errors, shows no clock times, and keeps
// them through untick and tick.
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
{
  const s18 = new Date(2026, 10, 19, 18, 0).getTime();
  const typed = { done: true, startedAt: s18, endedAt: s18 + 8 * 60000, manual: true };
  const errsBefore = consoleErrors.length;
  await seedWu(PAST, 'lift', typed);
  await go('#/');
  await go(`#/day/${PAST}`);
  check((await wuState()) === 'ended' && (await text('.warmup .ex-sub')) === 'Done, 8 min' && J((await sessionOf(PAST)).warmup) === J(typed),
    `old typed times load as stored; the card shows “${await text('.warmup .ex-sub')}”`);
  await click('[data-fkey="warmup:toggle"]');
  await sleep(300);
  check((await noClockTimes(typed.startedAt, typed.endedAt)) && !(await ev(`document.body.textContent.includes('18:00') || document.body.textContent.includes('18:08')`)) && (await noTimesUI()),
    'old typed 18:00 and 18:08 are not shown anywhere, and there is nothing to edit them with');
  await click('.warmup-tick');
  await sleep(500);
  check(J((await sessionOf(PAST)).warmup) === J({ ...typed, done: false }) && (await liveText()) === '', 'untick keeps the typed times; no live time from them');
  await click('.warmup-tick');
  await sleep(700);
  check(J((await sessionOf(PAST)).warmup) === J(typed) && consoleErrors.length === errsBefore, `tick again: the same record as stored, no errors${consoleErrors.length > errsBefore ? ` (${consoleErrors.slice(errsBefore).join(' | ')})` : ''}`);
  await shot('74-warmup-old-data');
}
// Rest days: a logged rest day has no warm-up; a day with only cardio and no type has one.
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await seedWu(PAST, 'rest');
await go('#/'); // same hash again wouldn't re-render the day
await go(`#/day/${PAST}`);
check(!(await exists('.warmup')), 'a rest day with nothing on it: no warm-up card');
await seedWu(PAST, 'cardio-untyped');
await go('#/'); // same hash again wouldn't re-render the day
await go(`#/day/${PAST}`);
check(await exists('.warmup'), 'a day with only cardio: the warm-up card shows');
// Not a set: the counts and the stored workout stay as they were.
await seedWu(TODAY);
await openToday();
const plainCount = await text('.hero-count');
await click('.warmup-start');
await sleep(300);
await click('.warmup-tick');
await sleep(700);
check((await text('.hero-count')) === plainCount && (await sessionOf(TODAY)).exercises.length === 1, `the warm-up is still not a set (${await text('.hero-count')})`);
await ev(`import('./js/store.js').then(async (m) => { for (const d of [${J(PAST)}, ${J(TODAY)}]) if (m.getSession(d)) await m.deleteSession(d); return true; })`);

// ---------------- 1.19: rest by exercise type, rest between exercises, units ----------------
// Today: Squat 3 × 5 (compound, heavy), Lat Pulldown 2 × 10 (compound), Lateral Raise 2 × 12 (isolation).
const r19Day = () => ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js')]).then(async ([m, model, t]) => {
  t.stopRest();
  await m.saveSettings({ autoStartRest: true, requireWarmup: false });
  if (m.getSession(${J(TODAY)})) await m.deleteSession(${J(TODAY)});
  const s = model.newSession(${J(TODAY)}, m.state.settings, 'Upper');
  const ex = (id, name, w, reps, n) => ({ ...model.newExercise(name, Array.from({ length: n }, () => ({ weight: w, reps }))), id });
  s.exercises = [ex('sq', 'Squat', 100, 5, 3), ex('lp', 'Lat Pulldown', 50, 10, 2), ex('lr', 'Lateral Raise', 8, 12, 2)];
  await m.addSession(s); return true; })`);
const restBar = () => ev(`(()=>{const b=document.querySelector('.rest-bar'); if(!b) return null; const t=b.querySelector('.rt-time').textContent.split(':').map(Number); return { secs: t[0]*60+t[1], text: b.querySelector('.rt-next')?.textContent ?? null }; })()`);
const chip = (id) => ev(`document.querySelector('[data-fkey="${id}:rest"] .num')?.textContent ?? null`);
const near = (secs, want) => secs != null && secs <= want && secs >= want - 2;
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await r19Day();
await openToday();
check(J([await chip('sq'), await chip('lp'), await chip('lr')]) === J(['2:30', '2:30', '1:15']) && /Compound default/.test(await ev(`document.querySelector('[data-fkey="sq:rest"]').getAttribute('aria-label')`)) && /Isolation default/.test(await ev(`document.querySelector('[data-fkey="lr:rest"]').getAttribute('aria-label')`)),
  'rest by type: Squat and Lat Pulldown (compound) 2:30, Lateral Raise (isolation) 1:15');
await tickSet('sq', 0);
{
  const b = await restBar();
  check(near(b?.secs, 180) && /^Rest, set 2 of 3( · Next .+)?$/.test(b.text), `heavy set (5 reps): 2:30 + 30 s, and the bar says which rest (“${b?.text}”, ${b?.secs} s)`);
}
await shot('76-rest-set');
await tickSet('sq', 1);
await tickSet('sq', 2);
await sleep(400);
{
  const b = await restBar();
  check(near(b?.secs, 90) && /^Next exercise: Lat Pulldown( · .+)?$/.test(b.text), `after the last set: the rest between exercises, 1:30 (“${b?.text}”, ${b?.secs} s)`);
}
await shot('77-rest-exercise');
await tickSet('lp', 0);
check(near((await restBar())?.secs, 150), 'Lat Pulldown at 10 reps: 2:30, no heavy extra');
// The exercise's own rest wins; changing its type changes its default.
await click('[data-fkey="lr:rest"]');
await sleep(300);
check((await text('dialog.sheet [data-rest="default"]')) === 'Default 1:15' && (await ev(`document.querySelector('dialog.sheet [data-mechanic="isolation"]').getAttribute('aria-pressed')`)) === 'true', 'the exercise menu: its type (Isolation) and “Default 1:15”');
await click('dialog.sheet [data-rest="60"]');
await sleep(500);
check((await chip('lr')) === '1:00' && (await store(`m.catalogRecord('Lateral Raise').restSeconds`)) === 60 && (await sessionOf(TODAY)).exercises.find((e) => e.id === 'lr').restSeconds === null, 'its own rest (the pill) is saved for the exercise (1.19.2) and shown');
await tickSet('lr', 0);
check(near((await restBar())?.secs, 60), 'the pill wins over the type default');
await click('[data-fkey="lr:rest"]');
await sleep(300);
await click('dialog.sheet [data-mechanic="compound"]');
await sleep(500);
await click('[data-fkey="lr:rest"]');
await sleep(300);
await click('dialog.sheet [data-rest="default"]');
await sleep(500);
check((await store(`m.catalogRecord('Lateral Raise').mechanic`)) === 'compound' && (await chip('lr')) === '2:30', 'change any exercise’s type: Lateral Raise as compound now defaults to 2:30');
await ev(`import('./js/store.js').then(m => m.setMechanic('Lateral Raise', 'isolation'))`);
// Finish everything: no rest bar after the final set of the workout.
for (const [id, i] of [['lp', 1], ['lr', 1]]) await tickSet(id, i);
await sleep(500);
check((await restBar()) === null && (await sessionOf(TODAY)).finishedAt > 0, 'no rest bar after the final set of the workout');
// Settings → Rest timer: each default is editable and used.
await go('#/settings');
check(J(await ev(`[...document.querySelectorAll('#rest .rest-input')].map(i => i.value)`)) === J(['2:30', '1:15', '0:30', '1:30']), 'Settings → Rest timer: 2:30, 1:15, +0:30 heavy, 1:30 between exercises');
await setValue('#rest-restCompound', '3:00');
await sleep(300);
await setValue('#rest-restBetweenExercises', '95');
await sleep(300);
check((await store('m.state.settings.restCompound')) === 180 && (await store('m.state.settings.restBetweenExercises')) === 95 && (await ev(`document.querySelector('#rest-restBetweenExercises').value`)) === '1:35', 'typed as m:ss or seconds, saved');
await setValue('#rest-restIsolation', '2');
await sleep(300);
check((await waitToast(/Enter 0:10 to 15:00/)) && (await store('m.state.settings.restIsolation')) === 75, 'out of range: refused, nothing saved');
await r19Day();
await openToday();
check((await chip('sq')) === '3:00', 'the new compound default shows on the Day screen');
await ev(`import('./js/store.js').then(m => m.saveSettings({ restCompound: 150, restBetweenExercises: 90 }))`);

// A custom exercise gets a Compound/Isolation picker (guessed from its name, yours to change).
await click('[data-fkey="add-exercise"]');
await sleep(500);
await setValue('#picker-q', 'Gizmo Press Thing');
await sleep(300);
check((await ev(`document.querySelector('.picker-new [data-mechanic="compound"]')?.getAttribute('aria-checked')`)) === 'true', 'quick create: Compound/Isolation, guessed from the name (“Press” = compound)');
await clickText('.picker-new .fchip', 'Shoulders');
await click('.picker-new [data-mechanic="isolation"]');
await click('.picker-quick-create');
await sleep(700);
check((await store(`m.catalogRecord('Gizmo Press Thing').mechanic`)) === 'isolation' && (await store(`m.mechanicFor('Gizmo Press Thing')`)) === 'isolation', 'your choice is saved with the exercise');

// Units: weights and body measurements apart; lb steppers step by whole pounds; display only.
await go('#/settings');
check((await ev(`[...document.querySelectorAll('.settings-view h2')].map(h => h.textContent).indexOf('Units')`)) === 1, 'Units is its own card near the top of Settings');
const dataBefore = await ev(`import('./js/store.js').then(m => JSON.stringify([m.allSessions(), m.bodyEntries()]))`);
await click('#units-weight [data-unit="lb"]');
await sleep(600);
await click('#units-length [data-unit="cm"]');
await sleep(600);
check((await ev(`import('./js/store.js').then(m => JSON.stringify([m.allSessions(), m.bodyEntries()]))`)) === dataBefore, 'switching units changes no stored workout or body entry');
check((await store('m.state.profile.units')) === 'lb' && (await store('m.state.settings.lengthUnit')) === 'cm'
  && (await ev(`document.querySelector('#units-weight [data-unit="lb"]').getAttribute('aria-pressed') + document.querySelector('#units-length [data-unit="cm"]').getAttribute('aria-pressed')`)) === 'truetrue', 'lifting in lb, body in cm: saved separately');
await r19Day();
await openToday();
const wIn = () => ev(`document.querySelector('[data-fkey="sq:0:w"]').value`);
check((await wIn()) === '220.46' && /weight plus 5 lb$/.test(await ev(`document.querySelector('[data-fkey="sq:0:w+"]').getAttribute('aria-label')`)), `100 kg shows as 220.46 lb; the step is 5 lb (${await wIn()})`);
await click('[data-fkey="sq:0:w+"]'); await sleep(150);
const a1 = await wIn();
await click('[data-fkey="sq:0:w+"]'); await sleep(150);
const a2 = await wIn();
await click('[data-fkey="sq:0:w-"]'); await sleep(150);
const a3 = await wIn();
check(J([a1, a2, a3]) === J(['225.46', '230.46', '225.46']), `lb steppers move exactly 5 lb: 220.46 → ${a1} → ${a2} → ${a3}`);
await sleep(400);
check(Math.abs((await sessionOf(TODAY)).exercises[0].sets[0].weight - 225.46 * 0.45359237) < 1e-3, 'stored in kg (225.46 lb = 102.27 kg)');
await go('#/progress/~body');
check(/\(cm\)/.test(await ev(`document.querySelector('.body-form legend')?.textContent ?? ''`)) && /\blb\b/.test(await ev(`document.querySelector('.body-form')?.textContent ?? ''`)), 'Body: weight in lb, measurements in cm');
await go('#/settings');
await click('#units-weight [data-unit="kg"]');
await sleep(600);
await click('#units-length [data-unit="in"]');
await sleep(600);
check((await store('m.state.profile.units')) === 'kg' && (await store('m.state.settings.lengthUnit')) === 'in' && (await ev(`import('./js/units.js').then(u => u.lUnit() + u.dUnit())`)) === 'inmi', 'kg with inches (and miles): any mix');
await ev(`import('./js/store.js').then(m => m.saveSettings({ lengthUnit: null }))`);

// 320, 360 and 412 px: the Day screen, the rest bar both ways, and Settings fit.
for (const width of [320, 360, 412]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
  await r19Day();
  await openToday();
  let over = await overflowing();
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0, `${width} px Day: nothing spills${over.length ? ` (${J(over)})` : ''}`);
  await ev(`document.querySelector('[data-exid="sq"]').scrollIntoView({ block: 'start' }); scrollBy(0, -70); true`);
  await sleep(150);
  await shot(`75-day-rest-${width}`);
  for (const [label, act] of [['set', async () => { await tickSet('sq', 0); }], ['exercise', async () => { await tickSet('sq', 1); await tickSet('sq', 2); await sleep(400); }]]) {
    await act();
    const fits = await ev(`(()=>{const n=document.querySelector('.rest-bar .rt-next'), b=document.querySelector('.rest-bar').getBoundingClientRect(), nav=document.querySelector('.tabbar').getBoundingClientRect();
      return !!n && n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1 && b.bottom <= nav.top && b.left >= 0 && b.right <= innerWidth; })()`);
    const small = await ev(`[...document.querySelectorAll('.rest-bar button')].filter(b => b.getBoundingClientRect().height < 44).length`);
    check(fits && small === 0, `${width} px rest bar between ${label === 'set' ? 'sets' : 'exercises'}: “${(await restBar())?.text}” fits, above the nav, buttons ≥ 44 px`);
    await shot(`${label === 'set' ? '76' : '77'}-rest-${label}-${width}`);
  }
  await ev(`import('./js/timer.js').then(t => { t.stopRest(); return true; })`);
  await go('#/settings');
  over = await overflowing();
  const small = await ev(`[...document.querySelectorAll('#units button, #rest input')].filter(b => b.getBoundingClientRect().height < 44).map(b => b.id || b.textContent)`);
  check((await ev(`document.documentElement.scrollWidth <= innerWidth`)) && over.length === 0 && small.length === 0, `${width} px Settings → Units and Rest timer: nothing spills, controls ≥ 44 px${small.length ? ` (${J(small)})` : ''}`);
  await ev(`document.getElementById('units').scrollIntoView({ block: 'start' }); true`);
  await sleep(150);
  await shot(`78-settings-units-${width}`);
  await ev(`document.getElementById('rest').scrollIntoView({ block: 'start' }); true`);
  await sleep(150);
  await shot(`79-settings-rest-${width}`);
}
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
await ev(`Promise.all([import('./js/store.js'), import('./js/timer.js')]).then(async ([m, t]) => { t.stopRest(); if (m.getSession(${J(TODAY)})) await m.deleteSession(${J(TODAY)}); return true; })`);

check(externalRequests.length === 0, `no network calls outside the app${externalRequests.length ? `: ${externalRequests.slice(0, 3).join(', ')}` : ''}`);

// ---------------- 1.19.2: rest you set is remembered for the exercise ----------------
{
  const saved = (name) => store(`m.savedRestFor(${J(name)})`);
  const openMenu = async (id) => { await click(`[data-fkey="${id}:rest"]`); await sleep(350); };
  const barSecs = async () => (await restBar())?.secs ?? null;
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await ev(`import('./js/store.js').then(m => m.resetAllSavedRests())`);
  await r19Day();
  await openToday();
  // Squat: 2:00 between sets, remembered (the switch is on by default).
  await openMenu('sq');
  check((await ev(`document.querySelector('dialog.sheet #rest-remember').checked`)) && (await text('dialog.sheet #saved-rest')) === 'No saved rest: the defaults in Settings apply.', 'the rest editor: “Remember for next time” on by default, nothing saved yet');
  await click('dialog.sheet [data-rest="120"]');
  await sleep(500);
  check(J(await saved('Squat')) === J({ restSeconds: 120 }) && (await chip('sq')) === '2:00' && /saved for this exercise/.test(await ev(`document.querySelector('[data-fkey="sq:rest"]').getAttribute('aria-label')`)) && (await waitToast(/2:00 between sets, saved for Squat/)),
    'Squat 2:00 between sets: saved for the exercise');
  // Heavy sets (5 reps): the saved 2:00, not 2:30 + 0:30.
  await tickSet('sq', 0);
  check(near(await barSecs(), 120), `a saved rest gets no heavy extra (${await barSecs()} s)`);
  // +15 / −15 on the countdown: that countdown only.
  await click('.rest-bar .rt-btn[aria-label="Add 15 seconds"]');
  await sleep(200);
  const plus = await barSecs();
  await click('.rest-bar .rt-btn[aria-label="Take off 15 seconds"]');
  await click('.rest-bar .rt-btn[aria-label="Take off 15 seconds"]');
  await sleep(200);
  const minus = await barSecs();
  check(near(plus, 135) && near(minus, 105) && J(await saved('Squat')) === J({ restSeconds: 120 }), `+15 → ${plus} s, −15 twice → ${minus} s; the saved 2:00 is unchanged`);
  // Before the next exercise: 3:00, remembered.
  await openMenu('sq');
  await click('dialog.sheet [data-rest="next-180"]');
  await sleep(500);
  check(J(await saved('Squat')) === J({ restSeconds: 120, restNext: 180 }), 'Squat 3:00 before the next exercise: saved');
  await openMenu('sq');
  check((await text('dialog.sheet #saved-rest')) === 'Saved rest: 2:00 between sets, 3:00 before next exercise' && (await exists('dialog.sheet [data-fkey="rest-reset"]')), `the menu shows “${await text('dialog.sheet #saved-rest')}” with Reset to default`);
  await shot('84-rest-saved-menu');
  await ev(`document.querySelector('dialog.sheet')?.close(); true`);
  await sleep(300);
  await tickSet('sq', 1);
  await tickSet('sq', 2);
  await sleep(300);
  { const b = await restBar(); check(near(b?.secs, 180) && /^Next exercise: Lat Pulldown/.test(b?.text ?? ''), `after Squat's last set: the saved 3:00 (${b?.secs} s, “${b?.text}”)`); }
  // Remember off: Lat Pulldown 1:00 for this workout only.
  await openMenu('lp');
  await ev(`(()=>{const c=document.querySelector('dialog.sheet #rest-remember'); c.click(); return c.checked})()`);
  await click('dialog.sheet [data-rest="60"]');
  await sleep(500);
  const lpDay = (await sessionOf(TODAY)).exercises.find((e) => e.id === 'lp');
  check((await saved('Lat Pulldown')) === null && lpDay.restSeconds === 60 && lpDay.restOnce === true && (await chip('lp')) === '1:00' && /this workout only/.test(await ev(`document.querySelector('[data-fkey="lp:rest"]').getAttribute('aria-label')`)),
    'Remember off: 1:00 for this workout only, nothing saved');
  // A custom m:ss: 0:05 refused, 1:40 saved.
  await openMenu('lr');
  await setValue('dialog.sheet #rest-custom-sets', '0:05');
  check((await waitToast(/Enter 0:10 to 15:00/)) && (await saved('Lateral Raise')) === null, 'a custom rest under 0:10 is refused');
  await setValue('dialog.sheet #rest-custom-sets', '1:40');
  await sleep(500);
  check(J(await saved('Lateral Raise')) === J({ restSeconds: 100 }) && (await chip('lr')) === '1:40', 'a custom 1:40 is saved');
  // The next workout, a past day and a planned day: the saved rest follows the exercise; the one-off doesn't.
  for (const d of ['2026-11-13', TODAY, '2026-11-27']) {
    await ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js')]).then(async ([m, model, t]) => {
      t.stopRest(); if (m.getSession(${J(d)})) await m.deleteSession(${J(d)});
      const s = model.newSession(${J(d)}, m.state.settings, 'Upper');
      const ex = (id, name, w, reps, n) => ({ ...model.newExercise(name, Array.from({ length: n }, () => ({ weight: w, reps }))), id });
      s.exercises = [ex('sq', 'Squat', 100, 5, 3), ex('lp', 'Lat Pulldown', 50, 10, 2), ex('lr', 'Lateral Raise', 8, 12, 2)];
      await m.addSession(s); return true; })`);
    await go('#/');
    await go(`#/day/${d}`);
    check(J([await chip('sq'), await chip('lp'), await chip('lr')]) === J(['2:00', '2:30', '1:40']), `${d}: Squat 2:00 and Lateral Raise 1:40 (saved), Lat Pulldown back to 2:30`);
  }
  // Reset one.
  await openMenu('lr');
  await click('dialog.sheet [data-fkey="rest-reset"]');
  await sleep(500);
  check((await saved('Lateral Raise')) === null && (await chip('lr')) === '1:15', 'Reset to default: Lateral Raise back to 1:15');
  // Settings → Rest timer: what's saved, and reset all (with a confirmation).
  await go('#/settings');
  check(J(await ev(`[...document.querySelectorAll('#saved-rests li')].map(l => l.innerText.replace(/\\s+/g, ' '))`)) === J(['Squat 2:00 between sets, 3:00 before next']) && /saved for that exercise and overrides these/.test(await text('#rest')),
    `Settings lists the saved rest (${J(await ev(`[...document.querySelectorAll('#saved-rests li')].map(l => l.innerText.replace(/\\s+/g, ' '))`))})`);
  // Export → reset all → import: the saved rest comes back.
  const file = await ev(`import('./js/store.js').then(m => JSON.stringify(m.exportPayload()))`);
  await ev(`document.querySelector('#rest').scrollIntoView({ block: 'start' }); true`);
  await sleep(150);
  await shot('85-settings-saved-rests');
  await click('#reset-saved-rests');
  await sleep(300);
  check(await exists('dialog.dialog[open]') && /Reset all saved rest times\?/.test(await text('dialog.dialog h2')), 'Reset all asks first');
  await click('dialog.dialog button[value="cancel"]');
  await sleep(300);
  check(J(await saved('Squat')) === J({ restSeconds: 120, restNext: 180 }), 'Cancel keeps them');
  await click('#reset-saved-rests');
  await sleep(300);
  await click('dialog.dialog button[value="ok"]');
  await sleep(500);
  check((await saved('Squat')) === null && (await text('#saved-rests')) === 'No exercise has a saved rest yet.' && (await waitToast(/Saved rest times reset/)), 'Reset all: every saved rest gone');
  await ev(`import('./js/store.js').then(async (m) => { await m.importData(m.migrateBackup(JSON.parse(${J(file)})), 'replace'); return true; })`);
  check(J(await saved('Squat')) === J({ restSeconds: 120, restNext: 180 }), 'export → import: the saved rest comes back');
  // An older file without the field (1.19.1) still imports cleanly.
  const oldFile = { schemaVersion: 12, exportedAt: new Date(2026, 10, 20).toISOString(), sessions: [{ date: '2026-10-02', type: 'Upper', exercises: [{ name: 'Overhead Press', restSeconds: 150, sets: [{ weight: 40, reps: 8, done: true, type: 'working' }] }] }], exercises: [{ key: 'overhead press', name: 'Overhead Press', primary: ['Shoulders'], secondary: [] }] };
  const imported = await ev(`import('./js/store.js').then(async (m) => { await m.importData(m.migrateBackup(${J(oldFile)}), 'merge'); return { s: m.getSession('2026-10-02')?.exercises[0]?.restSeconds ?? null, r: m.savedRestFor('Overhead Press') }; })`);
  check(imported.s === 150 && imported.r === null && J(await saved('Squat')) === J({ restSeconds: 120, restNext: 180 }), `a 1.19.1 file imports cleanly (its day keeps 2:30, nothing saved for it, Squat's saved rest kept) (${J(imported)})`);
  // 320 / 360 / 412 px: the rest editor, the Settings list and the rest bar with −15 / +15 / Skip fit.
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await r19Day();
    await openToday();
    await tickSet('sq', 0);
    const barFits = await ev(`(()=>{const b=document.querySelector('.rest-bar'); if(!b) return false; const r=b.getBoundingClientRect(); const ok=[...b.querySelectorAll('.rt-btn, .rt-main, .rt-time')].every(e=>{const q=e.getBoundingClientRect(); return q.left>=r.left-0.5 && q.right<=r.right+0.5 && (!e.matches('.rt-btn') || q.height>=44)}) && b.querySelector('.rt-label').getBoundingClientRect().right <= b.querySelector('.rt-time').getBoundingClientRect().left + 0.5; const t=b.querySelector('.rt-time'); return ok && t.scrollWidth<=t.clientWidth+1})()`);
    await openMenu('sq');
    const over = await overflowing();
    const sheetOver = await ev(`(()=>{const d=document.querySelector('dialog.sheet'); return [...d.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect(); return r.width && (r.right>innerWidth+1 || r.left<-1)}).slice(0,3).map(e=>e.className||e.tagName)})()`);
    const small = await ev(`[...document.querySelectorAll('dialog.sheet .presets button, dialog.sheet .rest-custom input, dialog.sheet [data-fkey=rest-reset]')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.className || b.id)`);
    check(barFits && over.length === 0 && sheetOver.length === 0 && small.length === 0, `${width} px: the rest bar (−15, +15, Skip) and the rest editor fit, controls ≥ 44 px${sheetOver.length ? ` (${J(sheetOver)})` : ''}${small.length ? ` (small: ${J(small.slice(0, 3))})` : ''}`);
    await ev(`document.querySelector('dialog.sheet #rest-remember').scrollIntoView({ block: 'start' }); true`);
    await sleep(150);
    await shot(`84-rest-editor-${width}`);
    await ev(`document.querySelector('dialog.sheet')?.close(); true`);
    await sleep(300);
    await shot(`86-rest-bar-${width}`);
    await go('#/settings');
    await ev(`document.querySelector('#rest').scrollIntoView({ block: 'start' }); true`);
    await sleep(150);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && (await overflowing()).length === 0, `${width} px: Settings → Rest timer with the saved list fits`);
    await shot(`85-settings-saved-rests-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await ev(`Promise.all([import('./js/store.js'), import('./js/timer.js')]).then(async ([m, t]) => { t.stopRest(); await m.resetAllSavedRests(); for (const d of ['2026-11-13', '2026-11-27', '2026-10-02', ${J(TODAY)}]) if (m.getSession(d)) await m.deleteSession(d); return true; })`);
}

// ---------------- 1.20: 4-week Conventional Deadlift progression (Planner → Programs, Deadlift's ⋯ menu) ----------------
{
  const pgSeed = (kind) => ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js')]).then(async ([m, model, t]) => {
    t.stopRest();
    await m.saveProfile({ units: 'kg' }, { applySplit: false });
    await m.saveSettings({ programs: {}, requireWarmup: false });
    for (const d of ['2026-09-01', '2026-11-13', ${J(TODAY)}, '2026-11-24', '2026-11-25']) if (m.getSession(d)) await m.deleteSession(d);
    const add = async (date, w, r) => { const s = model.newSession(date, m.state.settings, 'Lower'); s.exercises = [{ ...model.newExercise('Deadlift', [{ weight: w, reps: r }]), id: 'dl' + date }]; s.exercises[0].sets[0].done = true; await m.addSession(s); };
    if (${J('__K__')} === 'recent') { await add('2026-09-01', 200, 3); await add('2026-11-13', 140, 5); }
    if (${J('__K__')} === 'stale') await add('2026-09-01', 150, 3);
    return true; })`.replaceAll('__K__', kind));
  const pg = () => ev(`(()=>{
    const rows = [...document.querySelectorAll('.pg-table tbody tr.pg-row')].map(r => [...r.querySelectorAll('th, td')].map(c => c.innerText.replace(/\\s+/g, ' ').trim()));
    return { h1: document.querySelector('main h1')?.textContent, sub: document.querySelector('.pg-subtitle')?.textContent, e1rm: document.querySelector('#pg-e1rm')?.value,
      note: document.querySelector('#pg-note')?.textContent ?? null, rows, total: document.querySelector('#pg-total')?.textContent,
      bars: [...document.querySelectorAll('.pg-figure .bar-val')].map(t => t.textContent), rects: document.querySelectorAll('.pg-figure rect').length };
  })()`);
  const progOf = () => store('m.state.settings.programs');
  const openProgram = async (hash = '#/plan/program/deadlift') => { await go('#/'); await go(hash); await sleep(200); };
  const setE1 = async (v) => { await setValue('#pg-e1rm', String(v)); await sleep(400); };
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

  // Entry: the Planner's Programs card.
  await pgSeed('recent');
  await go('#/'); await go('#/plan');
  check(await exists('#programs a.program-link[href="#/plan/program/deadlift"]'), 'Planner → Programs: “4-week Conventional Deadlift progression”');
  await click('#programs a.program-link');
  await sleep(500);
  let p = await pg();
  check((await ev('location.hash')) === '#/plan/program/deadlift' && p.h1 === '4-week Conventional Deadlift progression' && p.sub === 'Loads are rounded to your plate step (2.5 kg).',
    `the screen: “${p.h1}”, “${p.sub}”`);
  check(await ev(`document.querySelector('.tabbar a[aria-current=page]')?.dataset.tab === 'plan'`), 'the Planner tab stays current');
  // Prefill: the best of the last 8 weeks (140 × 5 = 163.3), not the older 200 × 3 (Sep).
  check(p.e1rm === '163.3' && /^From your best in the last 8 weeks: 140 × 5 on 13 Nov \(est\. 163\.3 kg\)\.$/.test(p.note) && J(await progOf()) === '{}',
    `prefill from the last 8 weeks (${p.e1rm}; “${p.note}”), nothing saved by looking`);
  // The fixture: 160 kg, 15% drop.
  await setE1(160);
  p = await pg();
  check(J(p.rows.map((r) => [r[1], r[2], r[3], r[4]])) === J([
    ['132.5 1 × 3 · 83%', '112.5 3 × 4', '7.5', '1,747.5'], ['140 1 × 2 · 87%', '120 3 × 3', '8.0', '1,360'],
    ['145 1 × 1 · 91%', '122.5 3 × 3', '8.5', '1,247.5'], ['120 1 × 2 · 75%', '102.5 2 × 3', '6.0', '855']]) && p.total === '5,210' && (await text('#pg-units')) === 'Loads and tonnage in kg.',
    `160 kg, 15% drop: the table (${J(p.rows.map((r) => r.slice(1)))} total ${p.total})`);
  check(J(p.rows.map((r) => r[0].replace(/ Last used$/, ''))) === J(['Week 1 Base', 'Week 2 Build', 'Week 3 Peak', 'Week 4 Deload']), 'weeks labelled Week 1 Base … Week 4 Deload');
  check(p.rects === 8 && J(p.bars) === J(['132.5', '112.5', '140', '120', '145', '122.5', '120', '102.5']), `chart: two bars a week with their values (${J(p.bars)})`);
  check(await ev(`(()=>{const f=document.querySelector('.pg-figure .chart-svg'); return f.getAttribute('role')==='img' && /week 1 Base, top set 132.5, back-off 112.5/.test(f.getAttribute('aria-label')) && /same numbers/.test(f.getAttribute('aria-label'))})()`),
    'the chart has a text alternative and points to the table');
  check(J(await ev(`[...document.querySelectorAll('.pg-legend li')].map(l => l.textContent)`)) === J(['Top set (solid)', 'Back-off (outlined)']), 'legend: solid vs outlined, not colour alone');
  check(J(await ev(`[...document.querySelectorAll('.pg-table thead th')].map(t => t.textContent)`)) === J(['Week', 'Top set', 'Back-off', 'RPE', 'Tonnage']), 'table columns: Week, Top set, Back-off, RPE, Tonnage');
  // 10% drop.
  await click('input[name=pg-drop][value="0.1"]');
  await sleep(400);
  p = await pg();
  check(J(p.rows.map((r) => r[2].split(' ')[0])) === J(['120', '125', '130', '107.5']) && J(p.rows.map((r) => r[4])) === J(['1,837.5', '1,405', '1,315', '885']) && p.total === '5,442.5',
    `10% drop: back-offs 120/125/130/107.5, total ${p.total}`);
  { const d = (await progOf()).deadlift; check(d.e1rm === 160 && d.drop === 0.1 && d.week === 0 && d.savedOn === TODAY && Object.keys(d).length === 4, `remembered: e1RM in kg, drop, week (${J(d)})`); }
  // Stepper and slider move by the plate step.
  await click('[data-fkey="pg-plus"]');
  await sleep(300);
  check((await ev(`document.querySelector('#pg-e1rm').value`)) === '162.5' && (await progOf()).deadlift.e1rm === 162.5, '+ adds one plate step (162.5 kg)');
  await click('[data-fkey="pg-minus"]');
  await sleep(300);
  check(await ev(`(()=>{const s=document.querySelector('#pg-slider'); return s.min==='40' && s.max==='400' && s.step==='2.5' && s.value==='160' && s.getAttribute('aria-valuetext')==='160 kg'})()`), 'slider: 40–400 kg in plate steps, with a spoken value');
  await setE1(500);
  check((await ev(`document.querySelector('#pg-e1rm').value`)) === '160' && (await waitToast(/Enter 40 to 400 kg/)), 'out of range: refused with the range');
  await openProgram();
  check((await pg()).e1rm === '160' && (await ev(`document.querySelector('input[name=pg-drop]:checked').value`)) === '0.1', 'reopened: the saved e1RM and drop');

  // Use this week on today (Fri, Upper: no Deadlift in the template, so it's added).
  await click('[data-fkey="pg-use-1"]');
  await sleep(700);
  const sToday = await sessionOf(TODAY);
  const dl = sToday?.exercises.find((e) => e.name === 'Deadlift');
  check(!!dl && J(dl.sets.map((s) => [s.weight, s.reps, s.type, s.label, s.done])) === J([[132.5, 3, 'working', 'top', false], [120, 4, 'working', 'backoff', false], [120, 4, 'working', 'backoff', false], [120, 4, 'working', 'backoff', false]]),
    `Use week 1 on today: Deadlift gets 1 top set + 3 back-off sets (${J(dl?.sets)})`);
  // Whatever today's plan is by now (earlier sections change the week): its type and template, plus the Deadlift if added.
  const planned = await ev(`Promise.all([import('./js/store.js'), import('./js/plan.js'), import('./js/model.js')]).then(([m, p, model]) => { const t = p.scheduledFor(${J(TODAY)}, m.state.schedule); const names = model.isTrainingType(t) ? p.templateFor(t, m.state.templates).map(i => i.name) : []; return { type: model.isTrainingType(t) ? t : null, names }; })`);
  const expectNames = planned.names.some((n) => /^(deadlift|barbell deadlift|conventional deadlift)$/i.test(n)) ? planned.names : [...planned.names, 'Deadlift'];
  check(dl?.note === 'Conventional Deadlift week 1 Base · top set 1 × 3 at 83%, RPE 7.5' && sToday.type === planned.type && J(sToday.exercises.map((e) => e.name)) === J(expectNames),
    `the RPE target is on the exercise note; the day keeps its plan (${planned.type}: ${J(sToday?.exercises.map((e) => e.name))})`);
  check((await progOf()).deadlift.week === 1 && (await ev(`document.querySelector('tr.pg-row.used')?.dataset.week`)) === '1' && (await waitToast(/Week 1 Base set on Fri 20 Nov/)), 'week 1 is remembered and marked “Last used”');
  await shot('80-program');
  // On the day: labels under the sets; the ⋯ menu links back here.
  await go(`#/day/${TODAY}`);
  await sleep(300);
  const dlId = dl.id;
  check(J(await ev(`[...document.querySelectorAll('[data-exid="${dlId}"] .set-label')].map(l => l.textContent)`)) === J(['Top set', 'Back-off', 'Back-off', 'Back-off']), 'the day shows “Top set” and “Back-off” under the sets');
  check(/\(Top set\) done$/.test(await ev(`document.querySelector('[data-fkey="${dlId}:0:d"]').getAttribute('aria-label')`)), 'the tick names the label for screen readers');
  await ev(`document.querySelector('[data-exid="${dlId}"]').scrollIntoView({ block: 'start' }); true`);
  await sleep(200);
  await shot('81-day-program-sets');
  await ev(`[...document.querySelectorAll('[data-exid="${dlId}"] .ex-head button')].find(b => /options/i.test(b.getAttribute('aria-label') ?? ''))?.click(); true`);
  await sleep(400);
  check((await ev(`document.querySelector('dialog.sheet a[data-program="deadlift"]')?.getAttribute('href')`)) === `#/plan/program/deadlift/${TODAY}`, 'Deadlift ⋯ → “4-week progression” (for this day)');
  await click('dialog.sheet a[data-program="deadlift"]');
  await sleep(600);
  check((await ev('location.hash')) === `#/plan/program/deadlift/${TODAY}` && (await ev(`document.querySelector('#pg-day').value`)) === TODAY
    && (await ev(`document.querySelector('.program-view .topbar a').getAttribute('href')`)) === `#/day/${TODAY}`, 'opened from the day: that day chosen, Back returns to it');
  // A ticked set is never overwritten.
  const sT = await sessionOf(TODAY);
  await ev(`import('./js/store.js').then(async (m) => { const s = m.getSession(${J(TODAY)}); s.exercises.find(e => e.name === 'Deadlift').sets[0].done = true; await m.saveNow(s); return true; })`);
  await click('[data-fkey="pg-use-2"]');
  check((await waitToast(/already has ticked sets/)) && (await sessionOf(TODAY)).exercises.find((e) => e.name === 'Deadlift').sets[0].weight === 132.5 && (await progOf()).deadlift.week === 1,
    'a Deadlift with ticked sets is left alone (toast), week unchanged');
  // Ticked: counts as a normal working set (set count and PR on the day).
  await go(`#/day/${TODAY}`);
  await sleep(300);
  check(/^1\b/.test((await text('.hero-count')) ?? '') || (await text('.hero-count'))?.includes('1'), `the ticked top set counts as a working set (${await text('.hero-count')})`);
  void sT;

  // Week 4 on another day → the cycle card; re-estimate starts a new cycle from the 8-week best.
  await openProgram();
  await setValue('#pg-day', '2026-11-25');
  await sleep(300);
  await click('[data-fkey="pg-use-4"]');
  await sleep(700);
  const s25 = await sessionOf('2026-11-25');
  check(J(s25?.exercises.find((e) => e.name === 'Deadlift')?.sets.map((s) => [s.weight, s.reps, s.label])) === J([[120, 2, 'top'], [107.5, 3, 'backoff'], [107.5, 3, 'backoff']]), 'week 4 on Wed 25 Nov: 1 × 2 at 120 kg + 2 × 3 at 107.5 kg');
  check((await exists('.pg-cycle')) && /Re-estimate from your best logged lift: 163\.3 kg/.test(await text('.pg-cycle')), `after week 4: “${await text('.pg-cycle p')}”`);
  await shot('82-program-cycle-done');
  await click('[data-fkey="pg-new-cycle"]');
  await sleep(500);
  check(!(await exists('.pg-cycle')) && (await pg()).e1rm === '163.3' && (await progOf()).deadlift.week === 0, 'new cycle: e1RM re-estimated, week back to none');

  // Stale: nothing in 8 weeks → 90% of the older best, with the note; Calibrate sets it from one set.
  await pgSeed('stale');
  await openProgram();
  p = await pg();
  const staleNote = "Your best was 165 kg on 1 Sept. Starting at 90% because it's been a while. Do one set of 3-5 at RPE 7-8 and tap 'Calibrate' to set it from that.";
  const staleNoteAlt = staleNote.replace('1 Sept', '1 Sep');
  check(p.e1rm === '148.5' && (p.note === staleNote || p.note === staleNoteAlt) && (await ev(`document.querySelector('#pg-note').classList.contains('warn')`)), `stale: 90% of 165 = 148.5, with the note (“${p.note}”)`);
  await shot('83-program-stale');
  await click('[data-fkey="pg-calibrate"]');
  await sleep(400);
  check((await exists('dialog.sheet #cal-w')) && (await ev('document.activeElement?.id')) === 'cal-w', 'Calibrate: weight and reps, focused on weight');
  await setValue('#cal-w', '140');
  await setValue('#cal-r', '0');
  await click('dialog.sheet button[type=submit]');
  await sleep(250);
  check(/reps \(1 to 12\)/.test(await text('#cal-err')), 'Calibrate refuses 0 reps');
  await setValue('#cal-r', '5');
  await click('dialog.sheet button[type=submit]');
  await sleep(600);
  p = await pg();
  check(p.e1rm === '163.3' && p.note === 'Set from your calibration set.' && Math.abs((await progOf()).deadlift.e1rm - 163.3333) < 1e-3, `Calibrate 140 × 5 → 140 × (1 + 5/30) = 163.3 kg (${p.e1rm})`);
  // Nothing logged: 100 kg, said so.
  await pgSeed('none');
  await openProgram();
  p = await pg();
  check(p.e1rm === '100' && /Nothing logged yet, so it starts at 100 kg/.test(p.note), `nothing logged: 100 kg (“${p.note}”)`);

  // lb: 5 lb steps; stored values stay kg.
  await ev(`import('./js/store.js').then(async (m) => { await m.saveProfile({ units: 'lb' }, { applySplit: false }); await m.saveSettings({ programs: { deadlift: { e1rm: 160, drop: 0.15, week: 0, savedOn: ${J(TODAY)} } } }); return true; })`);
  await openProgram();
  p = await pg();
  check(p.sub === 'Loads are rounded to your plate step (5 lb).' && p.e1rm === '352.7' && J(p.rows.map((r) => r[1].split(' ')[0])) === J(['295', '305', '320', '265']) && J(p.rows.map((r) => r[2].split(' ')[0])) === J(['250', '260', '270', '225']) && (await text('#pg-units')) === 'Loads and tonnage in lb.',
    `lb: 160 kg = 352.7 lb → tops 295/305/320/265, back-offs 250/260/270/225 (${J(p.rows.map((r) => r.slice(1, 3)))})`);
  await click('[data-fkey="pg-plus"]');
  await sleep(300);
  check((await ev(`document.querySelector('#pg-e1rm').value`)) === '355' && Math.abs((await progOf()).deadlift.e1rm - 355 * 0.45359237) < 1e-3, '+ in lb: 355 lb, stored as kg');
  await click('[data-fkey="pg-minus"]');
  await sleep(300);
  check((await ev(`document.querySelector('#pg-e1rm').value`)) === '350', '− from 355 lb: 350 lb');
  await setE1(352.7);
  await click('[data-fkey="pg-use-1"]');
  await sleep(700);
  const lbSets = (await sessionOf(TODAY))?.exercises.find((e) => e.name === 'Deadlift')?.sets;
  const kgOf = (lbv) => Math.round(lbv * 0.45359237 * 10000) / 10000;
  check(J(lbSets?.map((s) => s.weight)) === J([kgOf(295), kgOf(250), kgOf(250), kgOf(250)]) && (await ev(`document.querySelector('[data-fkey="pg-use-1"]') !== null`)),
    `lb: Use week 1 writes 295 lb / 250 lb as kg (${J(lbSets?.map((s) => s.weight))})`);
  await ev(`import('./js/store.js').then(async (m) => { await m.saveProfile({ units: 'kg' }, { applySplit: false }); return true; })`);

  // 320 / 360 / 412 px: nothing spills, controls ≥ 44 px, the table fits its card, no animation running.
  await pgSeed('recent');
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await openProgram();
    await setE1(160);
    const over = await overflowing();
    const small = await ev(`[...document.querySelectorAll('.program-view button, .program-view a[href], .program-view input, .pg-drop')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44 && !b.matches('input[type=radio]')).map(b => b.className || b.tagName)`);
    const tableFits = await ev(`(()=>{const t=document.querySelector('.pg-table'), c=t.closest('.card'); return t.getBoundingClientRect().right <= c.getBoundingClientRect().right + 0.5})()`);
    const svgFits = await ev(`(()=>{const s=document.querySelector('.pg-figure svg'), c=s.closest('.card'); return s.getBoundingClientRect().right <= c.getBoundingClientRect().right + 0.5})()`);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && over.length === 0 && small.length === 0 && tableFits && svgFits,
      `${width} px program: nothing spills, controls ≥ 44 px, chart and table fit${over.length ? ` (${J(over)})` : ''}${small.length ? ` (small: ${J(small.slice(0, 4))})` : ''}`);
    await shot(`80-program-${width}`);
    await ev(`document.querySelector('.pg-chart').scrollIntoView({ block: 'start' }); true`);
    await sleep(150);
    await shot(`80-program-chart-${width}`);
    await ev(`document.querySelector('.pg-table-card').scrollIntoView({ block: 'start' }); true`);
    await sleep(150);
    await shot(`80-program-table-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  // Keyboard and reduced motion: every control is reachable, nothing animates.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: THEME }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await openProgram();
  check(await ev(`[...document.querySelectorAll('.program-view button, .program-view input, .program-view a[href]')].every(e => e.tabIndex >= 0 && !e.closest('[aria-hidden=true]'))`), 'keyboard: every control is in the tab order');
  check(await ev(`document.getAnimations().length === 0`), 'reduced motion: nothing animates');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: THEME }] });
  // Unknown lift: a clear screen, not a crash.
  await openProgram('#/plan/program/squat');
  check((await text('main h1')) === 'Program not found', 'an unknown lift: “Program not found”');
  // Backups carry the program settings.
  const bk = await ev(`import('./js/store.js').then(async (m) => { await m.saveSettings({ programs: { deadlift: { e1rm: 150, drop: 0.15, week: 2, savedOn: ${J(TODAY)} } } }); return JSON.parse(JSON.stringify(m.exportPayload())).settings?.programs ?? null; })`);
  check(J(bk) === J({ deadlift: { e1rm: 150, drop: 0.15, week: 2, savedOn: TODAY } }), `the backup carries settings.programs (${J(bk)})`);
  await ev(`import('./js/store.js').then(async (m) => { await m.saveSettings({ programs: {} }); for (const d of ['2026-09-01', '2026-11-13', ${J(TODAY)}, '2026-11-24', '2026-11-25']) if (m.getSession(d)) await m.deleteSession(d); return true; })`);
}

// ---------------- 1.20.1: "Follow this program": the week goes on the next Deadlift day by itself ----------------
{
  const [SAT, SAT2, MON] = ['2026-11-21', '2026-11-28', '2026-11-23'];
  const DB_DL = 'Stiff-Legged Dumbbell Deadlift';
  /** The default plan (Deadlift on Saturdays), one Deadlift logged on 13 Nov (4 × 100 × 4), the given program. */
  const fwSeed = (program = { e1rm: 160, drop: 0.15, week: 0, savedOn: TODAY }) => ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js')]).then(async ([m, model, t]) => {
    t.stopRest();
    await m.saveProfile({ units: 'kg' }, { applySplit: false });
    await m.saveSettings({ programs: {}, requireWarmup: false });
    await m.saveWeek(model.DEFAULT_WEEK);
    await m.saveTemplates(model.DEFAULT_TEMPLATES);
    for (const s of m.allSessions()) if (s.date >= ${J(TODAY)} || s.exercises.some(e => /deadlift/i.test(e.name))) await m.deleteSession(s.date);
    const s = model.newSession('2026-11-13', m.state.settings, 'Lower');
    s.exercises = [model.newExercise('Deadlift', Array.from({ length: 4 }, () => ({ weight: 100, reps: 4 })))];
    s.exercises[0].sets.forEach(x => { x.done = true; });
    s.finishedAt = Date.now();
    await m.addSession(s);
    await m.saveSettings({ programs: ${J(program ? { deadlift: program } : {})} });
    return true; })`);
  const prog = () => store('m.state.settings.programs.deadlift');
  const dlOn = async (date) => (await sessionOf(date))?.exercises.find((e) => e.name === 'Deadlift') ?? null;
  const openProgram = async () => { await go('#/'); await go('#/plan/program/deadlift'); await sleep(200); };
  const openDay = async (date) => { await go('#/'); await go(`#/day/${date}`); await sleep(200); };
  const status = () => text('#pg-follow-status');
  const planStatus = async () => { await go('#/'); await go('#/plan'); await sleep(200); return text('#programs .program-status'); };
  const follow = async () => { await openProgram(); await click('#pg-follow'); await sleep(500); };
  /** The Deadlift card as shown: its weights and reps, set labels, notice, suggestion and targets. */
  const card = () => ev(`(()=>{
    const c = [...document.querySelectorAll('.day-view .ex')].find(x => x.querySelector('.ex-name').textContent === 'Deadlift');
    if (!c) return null;
    const n = c.querySelector('.program-notice'); const u = c.querySelector('.program-undo');
    return { id: c.dataset.exid, sets: [...c.querySelectorAll('.set-row')].map(r => [...r.querySelectorAll('.num-input')].map(i => Number(i.value))), labels: [...c.querySelectorAll('.set-label')].map(l => l.textContent),
      notice: n ? n.querySelector('p').textContent : null, undo: !!u && !u.hidden, hint: c.querySelector('.hint')?.innerText ?? null, targets: [...c.querySelectorAll('.set-target')].map(t => t.textContent), volume: c.querySelector('.vol-line')?.textContent ?? '' };
  })()`);
  const W1 = J([[132.5, 3], [112.5, 4], [112.5, 4], [112.5, 4]]);
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

  // Off: the usual suggestion, nothing applied.
  await fwSeed();
  check((await planStatus()) === 'Not following', 'Planner → Programs: “Not following”');
  await openDay(SAT);
  let c = await card();
  check(c.notice === null && /Aim for \+1 rep at 100 kg/.test(c.hint ?? ''), `not following: no week on the day, the usual suggestion (“${c.hint}”)`);

  // On.
  await openProgram();
  check((await status()) === 'Not following' && !(await ev(`document.querySelector('#pg-follow').checked`)) && !(await exists('[data-fkey="pg-stop"]')) && (await exists('.pg-use')), 'the program screen: the switch is off, weeks can be placed by hand');
  await click('#pg-follow');
  await sleep(500);
  check((await status()) === 'Following - Week 1 of 4 - applies on Sat 21 Nov' && (await ev(`document.querySelector('#pg-follow').checked`)), `Follow on: “${await status()}”`);
  check(J(await ev(`[...document.querySelectorAll('.pg-controls-row button')].map(b => [b.textContent, b.disabled])`)) === J([['Repeat this week', false], ['Skip to next week', false], ['Go back a week', true], ['Stop following', false]]), 'controls: Repeat, Skip, Go back (not from Week 1), Stop following');
  check(!(await exists('.pg-use')) && (await text('tr.pg-row.used .pg-tag')) === 'This week', 'while following: no “Use this week” buttons, Week 1 marked “This week”');
  check((await planStatus()) === 'Following - Week 1 of 4 - applies on Sat 21 Nov', 'the Planner shows the same status');

  // The next Deadlift day only, and nothing is saved by looking.
  await openDay(SAT);
  c = await card();
  check(J(c.sets) === W1 && J(c.labels) === J(['Top set', 'Back-off', 'Back-off', 'Back-off']) && c.notice === 'Week 1 applied from your program.' && c.undo, `Sat 21 Nov: Week 1 with the notice and Undo (${J(c.sets)}, “${c.notice}”)`);
  check(c.hint === null && (await text(`[data-exid="${c.id}"] .ex-sub`)) === '4 sets', 'no “Aim for +1 rep” and no template target (3 sets, 3 to 5 reps) on the program card');
  check(/week 1 Base · top set 1 × 3 at 83%, RPE 7\.5/.test((await text(`[data-exid="${c.id}"] .ex-note`)) ?? ''), 'the RPE note is on the card');
  await openDay(SAT2);
  check((await card()).notice === null, 'Sat 28 Nov: not applied (one day only)');
  check((await sessionOf(SAT)) === null && (await sessionOf(SAT2)) === null, 'opening the days saved nothing');

  // Your edits stay, also after the app is opened again.
  await openDay(SAT);
  c = await card();
  await click(`[data-fkey="${c.id}:0:w+"]`);
  await sleep(500);
  await send('Page.reload');
  await sleep(1800);
  await openDay(SAT);
  check(J((await card()).sets[0]) === J([135, 3]) && (await card()).notice === 'Week 1 applied from your program.', `your edit (135 kg) is kept after reopening the app (${J((await card()).sets[0])})`);
  // Undo.
  c = await card();
  await click('.program-undo');
  await sleep(500);
  check(J((await card()).sets) === J([[100, 4], [100, 4], [100, 4]]) && (await card()).notice === null && (await waitToast(/Undone\. Week 1 moves to Sat 28 Nov\./)), `Undo: the sets from before are back (${J((await card()).sets)})`);
  check(/Aim for \+1 rep/.test((await card()).hint ?? ''), 'and the usual suggestion with them');
  await openDay(SAT);
  check((await card()).notice === null && (await planStatus()) === 'Following - Week 1 of 4 - applies on Sat 28 Nov', 'an undone day stays undone; the week moves to the next Deadlift');

  // A Deadlift added to today gets the week at once; the later day doesn't keep it. A dumbbell deadlift is left alone.
  await fwSeed();
  await ev(`Promise.all([import('./js/store.js'), import('./js/model.js')]).then(async ([m, model]) => {
    await m.setSavedRest('Deadlift', { restSeconds: 240 });
    const s = model.newSession(${J(TODAY)}, m.state.settings, 'Upper');
    s.exercises = [model.newExercise(${J(DB_DL)}, [{ weight: 30, reps: 10 }])];
    await m.addSession(s); return true; })`);
  await follow();
  await openDay(TODAY);
  await click('[data-fkey="add-exercise"]');
  await sleep(500);
  await setValue('dialog input[type=search]', 'deadlift');
  await sleep(400);
  await click('.picker-opt[data-key="deadlift"] .opt-main, .picker-opt[data-key="deadlift"]');
  await sleep(800);
  c = await card();
  check(!!c && J(c.sets) === W1 && c.notice === 'Week 1 applied from your program.', `a Deadlift added to today gets Week 1 (${J(c?.sets)})`);
  check(J(c?.targets) === J(['Target 132.5 × 3', 'Target 112.5 × 4', 'Target 112.5 × 4', 'Target 112.5 × 4']), `the targets are the program’s (${J(c?.targets)})`);
  check((await text(`[data-fkey="${c.id}:rest"] .num`)) === '4:00', 'your saved rest for Deadlift (4:00) is kept');
  const db = await ev(`(()=>{ const x = [...document.querySelectorAll('.day-view .ex')].find(e => e.querySelector('.ex-name').textContent !== 'Deadlift'); return { name: x.querySelector('.ex-name').textContent, rows: x.querySelectorAll('.set-row').length, notice: !!x.querySelector('.program-notice') }; })()`);
  check(/\bDB\b/.test(db.name) && !/Dumbbell/.test(db.name) && db.rows === 1 && !db.notice, `the dumbbell deadlift keeps its short label and its own sets (${J(db)})`);
  await openDay(SAT);
  check((await card()).notice === null, 'Saturday is a normal day again');

  // Ticked sets, the top set, moving on.
  await openDay(TODAY);
  c = await card();
  await click(`[data-fkey="${c.id}:0:d"]`);
  await sleep(400);
  check(!(await card()).undo && (await card()).notice === 'Week 1 applied from your program.', 'once a set is ticked there is no Undo (nothing logged is removed)');
  check((await planStatus()) === 'Following - Week 1 of 4 - applies on Fri 20 Nov', 'mid-workout the week stays on today');
  await openDay(TODAY);
  for (const i of [1, 2, 3]) { await click(`[data-fkey="${c.id}:${i}:d"]`); await sleep(150); }
  await sleep(600);
  check(/Volume PR/.test((await card()).volume), `the Volume PR flag works on a followed week (“${(await card()).volume}”)`);
  await click('.finish-btn');
  await sleep(400);
  await click('dialog.sheet button[type=submit]');
  await sleep(700);
  const trained = await dlOn(TODAY);
  check((await planStatus()) === 'Following - Week 2 of 4 - applies on Sat 21 Nov', 'top set ticked and workout finished: Week 2, on the next Deadlift day');
  check(J((await dlOn(TODAY)).sets) === J(trained.sets) && trained.sets.every((s) => s.done), 'the ticked sets are untouched');
  await openDay(SAT);
  check(J((await card()).sets) === J([[140, 2], [120, 3], [120, 3], [120, 3]]) && (await card()).notice === 'Week 2 applied from your program.', 'Saturday now has Week 2');

  // The Deadlift moves with the plan.
  await go('#/'); await go('#/plan');
  await setValue('#sched-sat', 'Push');
  await setValue('#sched-mon', 'Lower');
  await sleep(500);
  check((await text('#programs .program-status')) === 'Following - Week 2 of 4 - applies on Mon 23 Nov', `Lower moved to Monday: the status follows at once (“${await text('#programs .program-status')}”)`);
  await openDay(MON);
  check((await card()).notice === 'Week 2 applied from your program.', 'and Monday has Week 2');

  // Controls.
  await openProgram();
  check(J(await ev(`[...document.querySelectorAll('tr.pg-row')].map(r => r.querySelector('.pg-tag')?.textContent ?? '')`)) === J(['Done', 'This week', '', '']), 'the table marks Week 1 Done and Week 2 This week');
  await click('[data-fkey="pg-skip"]');
  await sleep(400);
  check(/Week 3 of 4/.test(await status()), 'Skip to next week');
  await click('[data-fkey="pg-back"]');
  await sleep(400);
  check(/Week 2 of 4/.test(await status()), 'Go back a week');
  await click('[data-fkey="pg-repeat"]');
  await sleep(400);
  check((await ev(`document.querySelector('[data-fkey="pg-repeat"]').getAttribute('aria-pressed')`)) === 'true' && /Week 2 is repeated/.test(await text('#pg-repeat-note')) && (await prog()).repeat === true, 'Repeat this week: on, and says what it does');
  await click('[data-fkey="pg-stop"]');
  await sleep(400);
  check((await status()) === 'Not following' && (await exists('.pg-use')) && !(await prog()).following, 'Stop following');
  await openDay(MON);
  check((await card()).notice === null, 'after stopping the planned day is a normal day');

  // Week 4 → Cycle done → a new cycle.
  await fwSeed();
  await follow();
  for (let i = 0; i < 3; i++) { await click('[data-fkey="pg-skip"]'); await sleep(300); }
  check(/Week 4 of 4/.test(await status()) && (await ev(`document.querySelector('[data-fkey="pg-skip"]').disabled`)) && !(await exists('.pg-cycle')), 'Week 4: nothing to skip to, the cycle isn’t done yet');
  await ev(`Promise.all([import('./js/store.js'), import('./js/model.js')]).then(async ([m, model]) => { const s = model.newSession(${J(TODAY)}, m.state.settings, 'Lower'); s.exercises = [model.newExercise('Deadlift', [{ weight: 100, reps: 5 }])]; await m.addSession(s); return true; })`);
  await openDay(TODAY);
  c = await card();
  check(J(c.sets) === J([[120, 2], [102.5, 3], [102.5, 3]]), `a day saved earlier gets the week when it’s opened (${J(c.sets)})`);
  await click(`[data-fkey="${c.id}:0:d"]`);
  await sleep(300);
  await click('.finish-btn');
  await sleep(400);
  await click('dialog.sheet button[type=submit]');
  await sleep(600);
  await openProgram();
  check((await exists('.pg-cycle')) && (await status()) === 'Not following' && (await prog()).week === 4, 'Week 4’s top set done (back-offs not): “Cycle done”, following stopped');
  await shot('84-follow-cycle-done');
  await click('[data-fkey="pg-new-cycle"]');
  await sleep(600);
  check(!(await exists('.pg-cycle')) && (await status()) === 'Following - Week 1 of 4 - applies on Sat 21 Nov' && Math.abs((await prog()).e1rm - 128) < 0.01, `a new cycle: e1RM re-estimated (120 × 2 → 128 kg), followed from Week 1 (${J(await prog())})`);

  // A stale e1RM is never used silently.
  await fwSeed({ e1rm: 160, drop: 0.15, week: 0, savedOn: '2026-09-01' });
  await follow();
  check((await exists('#pg-check')) && /over 8 weeks ago/.test(await text('#pg-check')) && !(await prog()).following, 'a stale e1RM: asks first');
  await clickText('dialog.sheet .sheet-head button', 'Close');
  await sleep(400);
  check(!(await ev(`document.querySelector('#pg-follow').checked`)) && !(await prog()).following, 'closed: still off');
  await click('#pg-follow');
  await sleep(400);
  await click('[data-fkey="pg-check-calibrate"]');
  await sleep(500);
  await setValue('#cal-w', '150');
  await setValue('#cal-r', '3');
  await click('dialog.sheet button[type=submit]');
  await sleep(700);
  check((await prog()).following === true && (await prog()).e1rm === 165 && (await prog()).savedOn === TODAY, 'Calibrate first: 150 × 3 → 165 kg, then it starts');

  // Backups: following and Undo survive export and import; a 1.20.0 file still imports.
  await fwSeed();
  await ev(`Promise.all([import('./js/store.js'), import('./js/model.js')]).then(async ([m, model]) => { const s = model.newSession(${J(SAT)}, m.state.settings, 'Lower'); s.exercises = [model.newExercise('Deadlift', [{ weight: 90, reps: 5 }])]; await m.addSession(s); return true; })`);
  await follow();
  const before = { p: await prog(), dl: await dlOn(SAT) };
  const io = await ev(`import('./js/store.js').then(async (m) => {
    const file = JSON.parse(JSON.stringify(m.exportPayload()));
    await m.importData(m.migrateBackup(file), 'replace');
    const back = { p: m.state.settings.programs.deadlift, dl: m.getSession(${J(SAT)}).exercises[0] };
    const old = structuredClone(file);
    old.appVersion = '1.20.0';
    old.settings.programs = { deadlift: { e1rm: 150, drop: 0.1, week: 2, savedOn: ${J(TODAY)} } };
    old.sessions.forEach(s => s.exercises.forEach(e => { delete e.program; }));
    return { back, old }; })`);
  check(before.p.following && before.dl.program?.before.sets[0].weight === 90 && J(io.back) === J(before), 'export → import: the program and the day’s mark come back exactly');
  await openDay(SAT);
  await click('.program-undo');
  await sleep(500);
  check(J((await card()).sets) === J([[90, 5]]), 'Undo still works after the import');
  await ev(`import('./js/store.js').then(async (m) => { await m.importData(m.migrateBackup(${J(io.old)}), 'replace'); return true; })`);
  check((await planStatus()) === 'Not following' && (await prog()).week === 2 && (await prog()).e1rm === 150, 'a 1.20.0 file imports as it was: not following');

  // 320 / 360 / 412 px: the follow card, the notice and the status line fit; controls ≥ 44 px.
  await fwSeed();
  await follow();
  await click('[data-fkey="pg-skip"]');
  await sleep(300);
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    const fits = async (root) => {
      const over = await overflowing();
      const small = await ev(`[...document.querySelectorAll(${J(`${root} button, ${root} a[href], ${root} input`)})].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.textContent)`);
      const cut = await ev(`[...document.querySelectorAll(${J(`${root} p, ${root} button, ${root} small`)})].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.textContent)`);
      return { ok: (await ev('document.documentElement.scrollWidth <= innerWidth')) && !over.length && !small.length && !cut.length, over, small, cut };
    };
    await openProgram();
    let f = await fits('.pg-follow');
    check(f.ok, `${width} px follow card: nothing spills or is cut, controls ≥ 44 px${f.ok ? '' : ` (${J(f)})`}`);
    await shot(`84-follow-${width}`);
    await openDay(SAT);
    await ev(`document.querySelector('.program-notice').scrollIntoView({ block: 'center' }); true`);
    await sleep(200);
    f = await fits('.program-notice');
    check(f.ok && (await card()).notice === 'Week 2 applied from your program.', `${width} px notice: “${(await card()).notice}” with Undo fits${f.ok ? '' : ` (${J(f)})`}`);
    await shot(`85-follow-day-${width}`);
    check((await planStatus()) === 'Following - Week 2 of 4 - applies on Sat 21 Nov', `${width} px Planner status`);
    await ev(`document.querySelector('#programs').scrollIntoView({ block: 'center' }); true`);
    await sleep(200);
    f = await fits('#programs');
    check(f.ok, `${width} px Programs card fits${f.ok ? '' : ` (${J(f)})`}`);
    await shot(`86-follow-planner-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await ev(`import('./js/store.js').then(async (m) => { await m.saveSettings({ programs: {} }); await m.setSavedRest('Deadlift', { restSeconds: null }); for (const d of ['2026-11-13', ${J(TODAY)}, ${J(SAT)}]) if (m.getSession(d)) await m.deleteSession(d); return true; })`);
}

// ---------------- 1.21: the 5-day split, targets by slot (heavy vs light day), cardio-only days ----------------
{
  const [MON, WED, THU, SUN] = ['2026-11-23', '2026-11-25', '2026-11-26', '2026-11-22'];
  const IDS = { mon: 't-5day-legs-shoulders-a', tue: 't-5day-back-biceps', wed: 't-5day-chest-triceps', thu: 't-5day-legs-shoulders-b', fri: 't-5day-chest-back-arms' };
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await ev(`Promise.all([import('./js/store.js'), import('./js/timer.js')]).then(async ([m, t]) => { t.stopRest(); await m.saveProfile({ units: 'kg' }, { applySplit: false }); await m.saveSettings({ programs: {}, requireWarmup: false }); if (m.getSession(${J(TODAY)})) await m.deleteSession(${J(TODAY)}); return true; })`);
  const before = await store('({ types: m.state.types, templates: m.state.templates, schedule: m.state.schedule })');

  // ---- Part 1: a selectable split; nothing changes until you pick it ----
  await go('#/');
  await go('#/plan');
  check((await text('.preset-btns [data-preset="five"]')) === '5-day split', 'Planner → Start from a split: a “5-day split” button');
  await click('.preset-btns [data-preset="five"]');
  await sleep(300);
  const msg = await text('dialog[open] .dialog-msg, dialog[open] p');
  check(/5-day: Legs \+ Shoulders \/ Back \+ Biceps \/ Chest \+ Triceps \/ Legs \+ Shoulders \/ Chest \+ Back \+ Arms/.test(await text('dialog[open]')) && /Mon Legs \+ Shoulders A, Tue Back \+ Biceps, Wed Chest \+ Triceps, Thu Legs \+ Shoulders B, Fri Chest \+ Back \+ Arms; Sat and Sun rest/.test(await text('dialog[open]')), `the confirm says what it does (“${msg?.slice(0, 80)}…”)`);
  await click('dialog[open] button[value=cancel]');
  await sleep(300);
  check(J(await store('({ types: m.state.types, templates: m.state.templates, schedule: m.state.schedule })')) === J(before), 'Cancel: types, templates and the week are exactly as before');
  await click('.preset-btns [data-preset="five"]');
  await sleep(300);
  await click('dialog[open] button[value=ok]');
  await sleep(800);
  const after = await store('({ types: m.state.types, templates: m.state.templates, schedule: m.state.schedule })');
  const wk = after.schedule.at(-1);
  check(wk.from === TODAY && J(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => wk.days[d])) === J([IDS.mon, IDS.tue, IDS.wed, IDS.thu, IDS.fri, 'Break', 'Break']), 'applied: Mon–Fri the five days, Sat and Sun rest, from today');
  check(after.schedule.slice(0, -1).every((v, i) => J(v) === J(before.schedule.filter((x) => x.from < TODAY)[i])), 'earlier weeks of the plan are unchanged');
  check(Object.keys(before.templates).every((id) => Object.values(IDS).includes(id) || J(after.templates[id]) === J(before.templates[id])), 'every one of your templates is unchanged');
  const names = after.types.filter((t) => Object.values(IDS).includes(t.id)).map((t) => t.name);
  check(names.length === 5 && names.includes('Legs + Shoulders A') && names.includes('Legs + Shoulders B') && names.includes('Chest + Back + Arms'), `five types of its own (${names.join(', ')})`);
  // A name you already use (not archived) is never taken over: the split's own type gets “(5-day)”.
  const clash = (n) => before.types.some((t) => !t.archived && t.name.toLowerCase() === n.toLowerCase());
  const expectName = (n) => (clash(n) ? `${n} (5-day)` : n);
  const keptOwn = before.types.every((t) => { const a = after.types.find((x) => x.id === t.id); return a && a.name === t.name && a.short === t.short && a.archived === t.archived; });
  check(['Back + Biceps', 'Chest + Triceps', 'Legs + Shoulders A'].every((n) => names.includes(expectName(n))) && keptOwn,
    `your own types keep their names and ids (a clash gets “(5-day)”: ${['Back + Biceps', 'Chest + Triceps'].map(expectName).join(', ')})`);
  const expected = await ev(`import('./js/types.js').then(t => JSON.stringify(Object.fromEntries(t.FIVE_DAY.types.map(d => [d.id, d.items.map(i => [i.name, i.kind ?? 'lift', i.sets ?? i.minutes, i.repsMin ?? null, i.repsMax ?? null, !!i.heavy, i.note ?? ''])]))))`);
  const got = J(Object.fromEntries(Object.values(IDS).map((id) => [id, after.templates[id].map((i) => [i.name, i.kind ?? 'lift', i.sets ?? i.minutes, i.repsMin ?? null, i.repsMax ?? null, !!i.heavy, i.note ?? ''])])));
  check(got === expected, 'each day’s template is the split’s, item for item (sets, reps, Heavy, notes, Treadmill 20 min)');
  check(Object.values(IDS).every((id) => after.templates[id].filter((i) => i.kind !== 'cardio').every((i) => /^sl-/.test(i.slot))) && after.templates[IDS.mon][0].slot !== after.templates[IDS.thu][0].slot, 'every item has a slot; Monday’s and Thursday’s Leg Press are different slots');
  // The Heavy toggle in the Planner.
  await go('#/');
  await go('#/plan');
  await ev(`[...document.querySelectorAll('.tpl-types input')].find(i => i.value === ${J(IDS.mon)}).click(); true`);
  await sleep(300);
  check(J(await ev(`[...document.querySelectorAll('.tpl-list .tpl-item:not(.tpl-cardio)')].map(li => li.querySelector('.heavy-toggle').getAttribute('aria-pressed'))`)) === J(['true', 'false', 'false', 'false', 'false', 'true', 'false']), 'Planner: Leg Press and the shoulder press are tagged Heavy on Monday');
  await click('.tpl-list .tpl-item:nth-child(3) .heavy-toggle');
  await sleep(400);
  check((await store(`m.state.templates[${J(IDS.mon)}][2].heavy`)) === true, 'tapping Heavy tags an item (saved)');
  await click('.tpl-list .tpl-item:nth-child(3) .heavy-toggle');
  await sleep(400);
  check((await store(`m.state.templates[${J(IDS.mon)}][2].heavy ?? null`)) === null, '…and again untags it');

  // ---- Part 2: targets by slot ----
  const slotOf = (day, name) => after.templates[IDS[day]].find((i) => i.name === name).slot;
  const seed = J([
    ['2026-11-09', IDS.mon, 'Leg Press', slotOf('mon', 'Leg Press'), [[100, 10, 'warmup'], [200, 9], [200, 9], [200, 8]]],
    ['2026-11-12', IDS.thu, 'Leg Press', slotOf('thu', 'Leg Press'), [[160, 12], [160, 12], [160, 11], [160, 11]]],
    ['2026-11-16', IDS.mon, 'Leg Press', slotOf('mon', 'Leg Press'), [[100, 10, 'warmup'], [200, 10], [200, 10], [200, 10]]],
    ['2026-11-19', IDS.thu, 'Leg Press', slotOf('thu', 'Leg Press'), [[165, 11], [165, 11], [165, 11], [165, 10]]],
    ['2026-11-13', IDS.fri, 'Incline DB Press', slotOf('fri', 'Incline DB Press'), [[30, 12], [30, 12], [30, 12]]],
    ['2026-11-18', IDS.wed, 'Incline DB Press', slotOf('wed', 'Incline DB Press'), [[40, 6], [40, 6], [40, 5], [40, 5]]],
    // Old days without slots: a shoulder press at 8 reps (fallback 2 for Monday’s 6–10), one at 20 (not similar)
    ['2026-11-05', 'Push', 'Machine Shoulder (Military) Press', null, [[50, 8], [50, 8], [50, 7]]],
    ['2026-11-06', 'Push', 'Machine Shoulder (Military) Press', null, [[30, 20], [30, 20], [30, 20]]],
    // Only a 20-rep day of the pronated row: Tuesday’s 8–10 gets an estimate (fallback 3)
    ['2026-11-03', 'Pull', 'Pronated Machine Row', null, [[40, 20], [40, 20], [40, 20]]],
  ]);
  await ev(`Promise.all([import('./js/store.js'), import('./js/model.js')]).then(async ([m, model]) => {
    for (const [date, type, name, slot, sets] of ${seed}) {
      const s = m.getSession(date) ?? model.newSession(date, m.state.settings, type);
      s.exercises = s.exercises.filter((e) => e.name !== name);
      const ex = model.newExercise(name, sets.map(([weight, reps, t]) => ({ weight, reps, type: t ?? 'working' })));
      ex.sets.forEach((x) => { x.done = true; });
      if (slot) ex.slot = slot;
      s.exercises.push(ex);
      s.finishedAt = s.finishedAt ?? Date.now();
      if (m.getSession(date)) await m.saveNow(s); else await m.addSession(s);
    }
    return true; })`);
  const exCard = (name) => ev(`(()=>{
    const c = [...document.querySelectorAll('.day-view .ex')].find(x => x.querySelector('.ex-name')?.title === ${J(name)} || x.querySelector('.ex-name')?.textContent === ${J(name)});
    if (!c) return null;
    return { heavy: !!c.querySelector('.ex-sub .tag-heavy'), last: c.querySelector('.last-time')?.textContent ?? null, source: c.querySelector('.last-time')?.dataset.source ?? null,
      hint: c.querySelector('.hint .hint-text strong')?.textContent ?? null, w: [...c.querySelectorAll('.set-row')].map(r => r.querySelector('.num-input').value), targets: [...c.querySelectorAll('.set-target:not([hidden])')].map(t => t.textContent) };
  })()`);
  const openDay = async (date) => { await go('#/'); await go(`#/day/${date}`); await sleep(300); };
  const step = await store('m.state.settings.weightStep');
  const kg = (n) => String(Number(n.toFixed(2)));
  await openDay(MON);
  let c = await exCard('Leg Press');
  check(c?.heavy && /^Last Mon 16 Nov: W 100 × 10, 200 × 10, 200 × 10, 200 × 10$/.test(c.last) && c.source === 'slot', `Mon (heavy): Heavy tag, “${c?.last}”`);
  check(c.hint === `Try +${kg(step)} kg: ${kg(200 + step)} × 8` && J(c.w) === J(['100', '200', '200', '200']), `Mon: the hint and pre-fill follow Monday (“${c.hint}”, ${J(c.w)})`);
  await openDay(THU);
  c = await exCard('Leg Press');
  check(!c.heavy && /^Last Thu 19 Nov: 165 × 11/.test(c.last) && c.hint === 'Aim for +1 rep at 165 kg' && J(c.w) === J(['165', '165', '165', '165']), `Thu (light): its own last time, hint and weights (“${c.last}”, “${c.hint}”)`);
  await openDay(MON);
  c = await exCard('Machine Shoulder (Military) Press');
  check(c?.heavy && c.source === 'range' && /^Similar reps, Thu 5 Nov: 50 × 8, 50 × 8, 50 × 7$/.test(c.last) && J(c.w) === J(['50', '50', '50']), `fallback 2, no slot history yet: the 8-rep day, not the 20-rep one (“${c?.last}”)`);
  const est = await ev(`import('./js/slots.js').then(s => s.estimateWeight(40 * (1 + 20 / 30), 10, ${step}))`);
  await openDay('2026-11-24');
  c = await exCard('Pronated Machine Row');
  check(c?.source === 'estimate' && c.last === `Estimated from your other sets: ${est} × 10` && c.w.every((v) => v === '') && c.hint === null, `fallback 3: “${c?.last}”, the weights left empty (a suggestion, not something you did)`);
  // Today is Friday (Chest + Back + Arms): the light Incline DB Press, with next-set targets from Friday’s slot.
  await openDay(TODAY);
  c = await exCard('Incline DB Press');
  check(/^Last Fri 13 Nov: 30 × 12/.test(c.last) && c.hint === `Try +${kg(step)} kg: ${kg(30 + step)} × 8` && J(c.targets) === J(Array(3).fill(`Target ${kg(30 + step)} × 8`)), `today (light day): last time, hint and targets from Friday (${J(c.targets)})`);
  await openDay(WED);
  c = await exCard('Incline DB Press');
  check(c.heavy && /^Last Wed 18 Nov: 40 × 6, 40 × 6, 40 × 5, 40 × 5$/.test(c.last) && c.hint === 'Aim for +1 rep at 40 kg', `Wed (heavy): Wednesday’s 40 kg, not Friday’s 30 (“${c.hint}”)`);
  c = await exCard('Pushups');
  check(c && J(c.w) === J(['0', '0', '0']) && (await ev(`[...document.querySelectorAll('.day-view .ex')].find(x => x.querySelector('.ex-name').textContent === 'Pushups').querySelector('.ex-note')?.textContent.trim()`)) === 'Every set to failure', 'push-ups: bodyweight (0), the note “Every set to failure”');
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await openDay(MON);
    await ev(`[...document.querySelectorAll('.day-view .ex')][0].scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); true`);
    await sleep(200);
    const over = await overflowing();
    const cut = await ev(`[...document.querySelectorAll('.ex .ex-sub, .ex .last-time, .ex .tag-heavy')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)`);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !over.length && !cut.length, `${width} px heavy day: the Heavy tag and “Last …” fit${over.length || cut.length ? ` (${J({ over, cut })})` : ''}`);
    await shot(`87-slots-heavy-${width}`);
    await openDay('2026-11-24');
    await ev(`[...document.querySelectorAll('.day-view .ex')].find(x => x.querySelector('.last-time.estimate')).scrollIntoView({ block: 'center' }); true`);
    await sleep(200);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !(await overflowing()).length, `${width} px estimate line fits`);
    await shot(`88-slots-estimate-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

  // ---- Part 3: cardio-only days ----
  // Nothing logged: the safe message, and no finish.
  await openDay(TODAY);
  await click('.finish-btn');
  await sleep(300);
  check(/Nothing done yet\. Tick a set or mark a cardio entry Done\./.test(await text('dialog[open]')), 'Finish with nothing done: the safe message');
  await click('dialog[open] button[type=submit]');
  await sleep(300);
  check((await sessionOf(TODAY))?.finishedAt == null, '…and the workout is not finished');
  await ev(`document.querySelector('dialog[open]')?.close(); true`);
  await sleep(200);
  // Today: only the treadmill of a lifting day.
  await openDay(TODAY);
  const tm = '.cardio-card[aria-label="Treadmill, cardio"]';
  check((await ev(`document.querySelector('${tm} [data-fkey$=":min"]').value`)) === '20', 'the template’s Treadmill comes with 20 min');
  await click(`${tm} .cardio-done`);
  await sleep(500);
  const s1 = await sessionOf(TODAY);
  const clockFrom = Math.round((await ev('Date.now()') - s1.startedAt) / 60000);
  check(s1.startedAt && clockFrom === 20 && !(await ev(`document.querySelector('.hero-clock').hidden`)), `ticking cardio starts the workout clock (from when it began: ${clockFrom} min ago)`);
  check(/^0 of \d+ sets$/.test(await text('.hero-count')), `a day with sets still counts sets (“${await text('.hero-count')}”)`);
  await click('.finish-btn');
  await sleep(300);
  check(!/Nothing done yet/.test(await text('dialog[open]')) && /Treadmill 20 min/.test(await text('dialog[open] .fin-cardio')), 'Finish: allowed with only the treadmill done');
  await click('dialog[open] button[type=submit]');
  await sleep(600);
  check((await sessionOf(TODAY))?.finishedAt > 0 && (await waitToast(/Nice, workout finished\./)), 'a lifting day with only cardio done is finished');
  // A past break day: Add cardio, no template needed.
  const pastBreak = await ev(`Promise.all([import('./js/store.js'), import('./js/plan.js'), import('./js/dates.js')]).then(([m, p, d]) => { for (let i = 1; i < 60; i++) { const x = d.addDays(${J(TODAY)}, -i); if (!m.getSession(x) && ['break', 'none'].includes(p.dayStatus(x, null, m.state.schedule, ${J(TODAY)}).state)) return x; } return null; })`);
  const countsBefore = await ev(`Promise.all([import('./js/store.js'), import('./js/plan.js')]).then(([m, p]) => ({ streak: p.currentStreak(m.getSession, m.state.schedule, ${J(TODAY)}), done: m.allSessions().filter(s => s.date <= ${J(TODAY)} && p.isCompleted(s)).length }))`);
  await openDay(pastBreak);
  check(await exists('.day-view .add-cardio'), `a past ${pastBreak} with nothing planned or a break: “Add cardio” is offered`);
  await shot('89-add-cardio-rest-day');
  await click('.day-view .add-cardio');
  await sleep(300);
  check(J(await ev(`[...document.querySelectorAll('dialog[open] .cardio-pick .menu-item')].map(b => b.textContent.trim())`)) === J(['Treadmill', 'Walking', 'Running', 'Jogging', 'Cycling', 'Rowing', 'Stairs', 'Other cardio']), 'the cardio activities to pick from (Running is outdoor running)');
  await click('dialog[open] [data-activity="running"]');
  await sleep(500);
  const run = '.cardio-card[aria-label="Running, cardio"]';
  check((await exists(run)) && (await sessionOf(pastBreak))?.type === 'Cardio', 'a Running entry on a Cardio day, without a template');
  check((await text('.hero-count')) === '0 of 1 cardio', `the header counts cardio, not “0 sets” (“${await text('.hero-count')}”)`);
  await setValue(`${run} [data-fkey$=":min"]`, '30');
  await setValue(`${run} [data-fkey$=":distanceKm"]`, '5');
  await click(`${run} .cardio-done`);
  await sleep(600);
  const fin = await sessionOf(pastBreak);
  check(fin.finishedAt > 0 && fin.startedAt == null, 'its only entry done: finished (the clock only runs on today)');
  await click('.finished-row .btn');
  await sleep(300);
  const sum = await ev(`[...document.querySelectorAll('dialog[open] .summary dt')].map(d => d.textContent + ' ' + d.nextElementSibling.textContent)`);
  check(J(sum) === J(['Duration Not timed', 'Cardio 30 min', 'Distance 5 km']) && !/sets|Volume/.test(await text('dialog[open] .summary')), `the summary reads as cardio: ${J(sum)}`);
  await shot('90-cardio-summary');
  await ev(`document.querySelector('dialog[open]')?.close(); true`);
  await sleep(200);
  const countsAfter = await ev(`Promise.all([import('./js/store.js'), import('./js/plan.js')]).then(([m, p]) => ({ streak: p.currentStreak(m.getSession, m.state.schedule, ${J(TODAY)}), done: m.allSessions().filter(s => s.date <= ${J(TODAY)} && p.isCompleted(s)).length, status: p.dayStatus(${J(pastBreak)}, m.getSession(${J(pastBreak)}), m.state.schedule, ${J(TODAY)}).state }))`);
  check(countsAfter.status === 'done' && countsAfter.done === countsBefore.done + 1, `counts as a workout (${countsBefore.done} → ${countsAfter.done}), done on the calendar`);
  await go(`#/cal/${pastBreak.slice(0, 7)}`);
  await sleep(300);
  check(await exists(`.cal-day[href="#/day/${pastBreak}"] .plate.p-done`), 'the calendar day shows as done');
  await go('#/progress/~consistency');
  await sleep(300);
  check(Number(await text('#streak-day')) === countsAfter.streak, `Progress → Consistency: day streak ${await text('#streak-day')}`);
  await go('#/settings');
  await sleep(300);
  check(await ev(`[...document.querySelectorAll('.stat')].some(s => s.querySelector('dt')?.textContent === 'Workouts' && Number(s.querySelector('.stat-v').textContent) === ${countsAfter.done})`), 'Settings → Stats: the workout count includes it');
  check((await store(`m.allSessions().filter(s => s.date === ${J(pastBreak)}).flatMap(s => s.exercises).length`)) === 1, 'nothing else was added to that day');
  // Add cardio on a (future) rest day and from a training day’s list.
  await openDay(SUN);
  await click('.day-view .add-cardio');
  await sleep(300);
  await click('dialog[open] [data-activity="cycling"]');
  await sleep(500);
  check((await exists('.cardio-card[aria-label="Cycling, cardio"]')) && !(await exists('.finish-btn')), 'Sun (rest): Add cardio plans a ride (no Finish on a future day)');
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await openDay(MON);
    await ev(`document.querySelector('.add-rows').scrollIntoView({ block: 'center' }); true`);
    await sleep(200);
    const small = await ev(`[...document.querySelectorAll('.add-rows button')].filter(b => b.getBoundingClientRect().height < 44).length`);
    const cut = await ev(`[...document.querySelectorAll('.add-rows button')].filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)`);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !small && !cut.length, `${width} px: Add exercise and Add cardio side by side, ≥ 44 px, nothing cut${cut.length ? ` (${J(cut)})` : ''}`);
    await shot(`91-add-rows-${width}`);
    await openDay(pastBreak);
    await click('.finished-row .btn');
    await sleep(300);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !(await overflowing()).length, `${width} px cardio summary fits`);
    await shot(`92-cardio-summary-${width}`);
    await ev(`document.querySelector('dialog[open]')?.close(); true`);
    await sleep(200);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  // Backups: the slot, Heavy and the cardio-only day survive export → import.
  const exp = await store('m.exportPayload()');
  check(exp.templates[IDS.mon][0].heavy === true && /^sl-/.test(exp.templates[IDS.mon][0].slot) && exp.sessions.find((s) => s.date === '2026-11-16').exercises.find((e) => e.name === 'Leg Press').slot === slotOf('mon', 'Leg Press'), 'JSON export carries slots and Heavy');
  const back = await ev(`import('./js/model.js').then(m => { const b = m.migrateBackup(JSON.parse(${J(JSON.stringify(exp))}), ${J(TODAY)}); return JSON.stringify({ heavy: b.templates[${J(IDS.mon)}][0].heavy, slot: b.sessions.find(s => s.date === '2026-11-16').exercises.find(e => e.name === 'Leg Press').slot, run: b.sessions.find(s => s.date === ${J(pastBreak)}).exercises[0].cardio }); })`);
  check(back === J({ heavy: true, slot: slotOf('mon', 'Leg Press'), run: { minutes: 30, distanceKm: 5, speedKmh: null, incline: null, kcal: null, done: true, timerStartedAt: null } }), 'and import reads them back exactly');
}

// ---------------- 1.21.1: dumbbell weights ("kg each", count both in volume); volume vs the same slot ----------------
{
  const IDS = { tue: 't-5day-back-biceps', fri: 't-5day-chest-back-arms' };
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  const tpl = await store('m.state.templates');
  const slotOf = (day, name) => tpl[IDS[day]].find((i) => i.name === name).slot;
  // Last Friday's hammer curls (Friday's slot): 15 × 10 × 2 = 300 kg per dumbbell.
  await ev(`Promise.all([import('./js/store.js'), import('./js/model.js'), import('./js/timer.js')]).then(async ([m, model, t]) => {
    t.stopRest();
    const s = m.getSession('2026-11-13');
    s.exercises = s.exercises.filter((e) => e.name !== 'Hammer Curls');
    const ex = model.newExercise('Hammer Curls', [{ weight: 15, reps: 10 }, { weight: 15, reps: 10 }]);
    ex.sets.forEach((x) => { x.done = true; });
    ex.slot = ${J(slotOf('fri', 'Hammer Curls'))};
    s.exercises.push(ex);
    await m.saveNow(s);
    return true; })`);
  const openDay = async (date) => { await go('#/'); await go(`#/day/${date}`); await sleep(300); };
  const cardOf = (name) => ev(`(()=>{ const c = [...document.querySelectorAll('.day-view .ex')].find(x => x.querySelector('.ex-name')?.title === ${J(name)} || x.querySelector('.ex-name')?.textContent === ${J(name)}); return c ? { id: c.dataset.exid, units: [...c.querySelectorAll('.set-row .unit')].filter((u, i) => i % 2 === 0).map(u => u.textContent), aria: c.querySelector('.set-row .num-input')?.getAttribute('aria-label'), vol: c.querySelector('.vol-line').hidden ? null : c.querySelector('.vol-line').textContent.trim(), source: c.querySelector('.vol-line').dataset.source } : null; })()`);
  const sheetSwitch = async (id) => {
    await click(`[data-fkey="${id}:more"]`);
    await sleep(300);
    const r = await ev(`(()=>{ const s = document.querySelector('dialog[open] #both-dumbbells'); return s ? { on: s.checked, label: s.closest('.field-row').querySelector('label').textContent } : null; })()`);
    return r;
  };
  const closeSheet = async () => { await ev(`document.querySelector('dialog[open]')?.close(); true`); await sleep(300); };

  // ---- A: "kg each" on dumbbell exercises only ----
  await openDay('2026-11-24'); // Tuesday: Back + Biceps
  let hc = await cardOf('Hammer Curls');
  const row = await cardOf('One-Arm Dumbbell Row');
  const machine = await cardOf('Pronated Machine Row');
  check(hc.units.every((u) => u === 'kg each') && row.units.every((u) => u === 'kg each') && machine.units.every((u) => u === 'kg'), `“kg each” next to the weight on dumbbell exercises only (${hc.units[0]}, ${row.units[0]}, ${machine.units[0]})`);
  check(/weight in kg per dumbbell$/.test(hc.aria) && /weight in kg$/.test(machine.aria), 'and said aloud: “weight in kg per dumbbell”');
  let sw = await sheetSwitch(hc.id);
  check(sw?.on === true && /^Count both dumbbells in volume/.test(sw.label), 'Hammer Curls ⋯ menu: “Count both dumbbells in volume”, on by default (paired)');
  await closeSheet();
  sw = await sheetSwitch(row.id);
  check(sw?.on === false, 'One-Arm Dumbbell Row: off by default (one dumbbell)');
  await closeSheet();
  sw = await sheetSwitch(machine.id);
  check(sw === null, 'a machine exercise has no such switch');
  await closeSheet();
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await openDay('2026-11-24');
    await ev(`[...document.querySelectorAll('.day-view .ex')].find(x => x.querySelector('.ex-name').textContent === 'Hammer Curls').scrollIntoView({ block: 'center' }); true`);
    await sleep(200);
    const cut = await ev(`[...document.querySelectorAll('.set-row .unit.each')].filter(u => u.offsetParent && (u.scrollWidth > u.clientWidth + 1 || u.getBoundingClientRect().right > u.closest('.val').getBoundingClientRect().right + 1)).length`);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !(await overflowing()).length && !cut, `${width} px: “kg each” fits in the weight field`);
    await shot(`93-dumbbell-each-${width}`);
    await sheetSwitch((await cardOf('Hammer Curls')).id);
    const sz = await ev(`(()=>{ const s = document.querySelector('dialog[open] #both-dumbbells').getBoundingClientRect(); return [Math.round(s.width), Math.round(s.height)]; })()`);
    const lab = await ev(`[...document.querySelectorAll('dialog[open] .dumbbell-row label, dialog[open] .dumbbell-row small')].filter(e => e.scrollWidth > e.clientWidth + 1).length`);
    check(sz[0] >= 44 && sz[1] >= 44 && !lab && (await ev('document.documentElement.scrollWidth <= innerWidth')), `${width} px: the switch is ${sz.join(' × ')} px (≥ 44), its label fits`);
    await ev(`document.querySelector('dialog[open] #both-dumbbells').scrollIntoView({ block: 'center' }); true`);
    await sleep(200);
    await shot(`94-dumbbell-switch-${width}`);
    await closeSheet();
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

  // ---- A: both dumbbells double the volume totals only ----
  await openDay(TODAY); // Friday's Hammer Curls (Friday's slot)
  hc = await cardOf('Hammer Curls');
  for (const i of [0, 1]) {
    await setValue(`[data-fkey="${hc.id}:${i}:w"]`, '16');
    await setValue(`[data-fkey="${hc.id}:${i}:r"]`, '10');
    await ev(`[...document.querySelectorAll('[data-exid="${hc.id}"] .set-row')][${i}].querySelector('.tick').click(); true`);
    await sleep(400);
  }
  await ev(`import('./js/timer.js').then(t => { t.stopRest(); return true; })`);
  await sleep(300);
  hc = await cardOf('Hammer Curls');
  check(/Volume \+40 kg vs last time/.test(hc.vol ?? '') && hc.source === 'slot', `both dumbbells: 2 × 320 vs 2 × 300 (“${hc.vol}”)`);
  const stored = (await sessionOf(TODAY)).exercises.find((e) => e.name === 'Hammer Curls').sets.map((x) => x.weight);
  check(J(stored) === J([16, 16]), 'the logged weight stays per dumbbell (16 kg)');
  const prBefore = await ev(`Promise.all([import('./js/store.js'), import('./js/stats.js')]).then(([m, s]) => JSON.stringify([...s.prsForSession(m.allSessions(), m.getSession(${J(TODAY)}), ${J(TODAY)}).values()].map(v => v.lines)))`);
  await sheetSwitch(hc.id);
  await click('dialog[open] #both-dumbbells');
  await sleep(400);
  await closeSheet();
  hc = await cardOf('Hammer Curls');
  check(/Volume \+20 kg vs last time/.test(hc.vol ?? ''), `switched off: one dumbbell (“${hc.vol}”)`);
  check((await store('m.catalogRecord("Hammer Curls").bothDumbbells')) === false, 'saved on the exercise');
  const prAfter = await ev(`Promise.all([import('./js/store.js'), import('./js/stats.js')]).then(([m, s]) => JSON.stringify([...s.prsForSession(m.allSessions(), m.getSession(${J(TODAY)}), ${J(TODAY)}).values()].map(v => v.lines)))`);
  check(prAfter === prBefore, 'set PRs (weight, est. 1RM) are the same either way');
  await sheetSwitch(hc.id);
  await click('dialog[open] #both-dumbbells');
  await sleep(400);
  await closeSheet();
  check(/Volume \+40 kg/.test((await cardOf('Hammer Curls')).vol ?? '') && (await store('m.catalogRecord("Hammer Curls").bothDumbbells')) === true, 'and on again');
  await go('#/progress/hammer%20curls');
  await sleep(400);
  await ev(`[...document.querySelectorAll('[aria-pressed]')].find(b => b.textContent === 'Volume')?.click(); true`);
  await sleep(300);
  check(/both dumbbells counted/.test((await text('#volume-note')) ?? ''), 'Progress → Volume says both dumbbells are counted');

  // ---- B: the volume line compares with the same slot ----
  await openDay('2026-11-19'); // Thursday (light): 165 × 43 = 7095 vs the Thursday before, 160 × 46 = 7360
  let lp = await cardOf('Leg Press');
  check(/Volume −265 kg vs last time/.test(lp.vol ?? '') && lp.source === 'slot', `Thu: vs last Thursday, not Monday (“${lp.vol}”)`);
  await openDay('2026-11-16'); // Monday (heavy): 6000 vs the Monday before, 5200
  lp = await cardOf('Leg Press');
  check(/Volume \+800 kg vs last time/.test(lp.vol ?? '') && lp.source === 'slot', `Mon: vs last Monday, not Thursday’s 7360 (“${lp.vol}”)`);
  await openDay('2026-11-06'); // the 20-rep shoulder press: no slot, no rep range, nothing comparable
  const sp = await cardOf('Machine Shoulder (Military) Press');
  check(sp.source === 'none' && !/vs last time/.test(sp.vol ?? '') && sp.vol === 'Volume PR', `nothing comparable: no number, only the Volume PR badge (“${sp.vol}”)`);
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await openDay('2026-11-19');
    await ev(`[...document.querySelectorAll('.day-view .ex')].find(x => x.querySelector('.ex-name').textContent === 'Leg Press').querySelector('.vol-line').scrollIntoView({ block: 'center' }); true`);
    await sleep(200);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !(await overflowing()).length, `${width} px volume line fits`);
    await shot(`95-volume-slot-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

  // ---- Backups ----
  await ev(`import('./js/store.js').then(async (m) => { await m.setBothDumbbells('One-Arm Dumbbell Row', true); return true; })`);
  const exp = await store('m.exportPayload()');
  const recs = Object.fromEntries(exp.exercises.filter((r) => ['Hammer Curls', 'One-Arm Dumbbell Row', 'Dumbbell Shrug'].includes(r.name)).map((r) => [r.name, r.bothDumbbells ?? null]));
  check(recs['Hammer Curls'] === true && recs['One-Arm Dumbbell Row'] === true && (recs['Dumbbell Shrug'] ?? null) === null, `JSON export: the setting where you set it, nothing for the rest (${J(recs)})`);
  const back = await ev(`import('./js/model.js').then(m => JSON.stringify(m.migrateBackup(JSON.parse(${J(JSON.stringify(exp))}), ${J(TODAY)}).exercises.filter(r => r.bothDumbbells != null).map(r => [r.name, r.bothDumbbells])))`);
  check(back === J(exp.exercises.filter((r) => r.bothDumbbells != null).map((r) => [r.name, r.bothDumbbells])), 'import reads it back exactly');
  const old = J({ schemaVersion: 12, sessions: [], exercises: exp.exercises.map(({ bothDumbbells, ...r }) => r) });
  check(await ev(`Promise.all([import('./js/model.js'), import('./js/dumbbell.js')]).then(([m, d]) => { const b = m.migrateBackup(JSON.parse(${J(old)}), ${J(TODAY)}); const r = (n) => b.exercises.find(x => x.name === n); return d.countsBoth(r('Hammer Curls')) && !d.countsBoth(r('One-Arm Dumbbell Row')) && b.exercises.every(x => !('bothDumbbells' in x)); })`), 'a 1.21.0 file (no setting) imports with the defaults');
  await ev(`import('./js/store.js').then(async (m) => { await m.setBothDumbbells('One-Arm Dumbbell Row', false); return true; })`);
}

// ---------------- 1.23: the food log, redesigned (header band, week strip, quick add, Frequent, sections, the picker, starter foods, charts) ----------------
{
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await ev(`import('./js/timer.js').then(t => { t.stopRest(); return true; })`);
  const TOMORROW = '2026-11-21';
  const YESTERDAY = '2026-11-19';
  const small44 = (root) => ev(`[...document.querySelectorAll(${J(`${root} button, ${root} a[href], ${root} input, ${root} summary, ${root} select`)})].filter(b => b.offsetParent && getComputedStyle(b).visibility !== 'hidden' && b.getBoundingClientRect().height < 44 && !b.closest('.sr-only')).map(b => b.id || b.getAttribute('aria-label') || b.textContent.trim().slice(0, 30))`);
  const noScroll = () => ev('document.documentElement.scrollWidth <= innerWidth');
  const sheetFits = () => ev(`(()=>{ const d = document.querySelector('dialog[open]'); return !!d && d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth + 1; })()`);
  const openFood = async (date = TODAY) => { await go('#/'); await go(`#/food/${date}`); await sleep(300); };
  const closeSheet = async () => { await ev(`document.querySelector('dialog[open]')?.close(); true`); await sleep(300); };
  const entries = (date = TODAY) => store(`m.entriesOn(${J(date)})`);
  const quiet = () => ev(`import('./js/ui.js').then(u => { u.clearToasts(); return true; })`);
  const undo = async (re) => {
    check(await waitToast(re, 9000), `an Undo toast: ${re}`);
    await ev(`[...document.querySelectorAll('#toasts .toast')].find(t => !t.hidden && ${re}.test(t.textContent)).querySelector('.toast-btn').click(); true`);
    await sleep(500);
  };
  // Every tap the user makes is counted through here.
  let taps = 0;
  const tap = async (sel, wait = 300) => { taps++; await click(sel); await sleep(wait); };

  // ---- off by default: nothing food-related anywhere ----
  check((await store('m.state.settings.food.enabled')) === false, 'the food log is off by default');
  await go('#/settings');
  check((await text('#food-summary')) === 'Off', 'Settings → Food log: “Off”');
  await go(`#/day/${TODAY}`);
  check(!(await exists('#food-day-card')), 'off: no Food card on the day');
  await go('#/progress');
  check(!(await ev(`[...document.querySelectorAll('.progress-view nav a')].some(a => a.textContent === 'Food')`)), 'off: no Food view in Progress');
  await openFood();
  check(!(await exists('#food-fab')) && /food log is off/i.test(await text('main')), 'off: #/food shows only how to turn it on');

  // ---- switched on: a fresh start ----
  await go('#/settings/food');
  await click('#fs-on');
  await sleep(300);
  check((await store('m.state.settings.food.enabled')) === true && (await exists('#fs-packs')) && !(await exists('#fs-reset-packs')), 'switched on: Food packs card; nothing to reset yet (so no Reset button)');
  await go(`#/day/${TODAY}`);
  check((await text('#food-day-sum')) === 'Log your first meal' && !(await exists('#food-day-chips')) && (await exists('#food-day-add')), 'Day card, nothing logged: “Log your first meal” and a + (no chips yet)');
  await openFood();
  const quietRows = await ev(`[...document.querySelectorAll('.food-sec-empty')].map(b => b.textContent.trim()).join('|')`);
  check(quietRows === 'Add breakfast|Add lunch|Add snacks|Add dinner', `empty day: 4 sections, each one quiet “+ Add lunch” row (${quietRows})`);
  // 1.24.1: Quick add and Frequent live in the add sheet; copying is in the ⋯ menu, only when there is something to copy.
  check(!(await exists('#food-quick')) && !(await exists('#food-freq')) && !(await exists('#food-copy-y')), 'the page body has no Quick add, Frequent list or copy buttons');
  await click('#food-menu'); await sleep(400);
  check(J(await ev(`[...document.querySelectorAll('dialog[open] .menu-item')].map(b => b.id)`)) === J(['food-edit-targets']), 'the ⋯ menu, nothing to copy: Edit targets only');
  await closeSheet();
  check((await text('#food-left')) === '0kcal eaten' && (await text('#food-target')) === 'Set' && (await exists('#food-no-target')), 'no targets: the ring shows “0 kcal eaten”, Target “Set”');
  check((await text('#food-strip-cap')) === 'Nothing logged yet this week', `empty week: “${await text('#food-strip-cap')}”`);
  check((await ev(`document.querySelectorAll('#food-strip .food-strip-empty').length`)) === 7 && (await ev(`Math.max(...[...document.querySelectorAll('.food-strip-empty')].map(e => e.getBoundingClientRect().height))`)) <= 4, 'days with nothing logged: a short baseline tick, not a tall box');
  await quiet();
  await shot('96-food-screen-empty');

  // ---- a fresh install shows starter foods immediately; the picker opens with the section from the time (09:00) ----
  await go(`#/day/${TODAY}`);
  taps = 0;
  await tap('#food-day-add', 500);
  check(await ev(`document.querySelector('dialog[open].food-picker') !== null && document.activeElement?.id === 'pick-search'`), 'the Day card + opens the picker, search box focused');
  check((await ev(`document.querySelector('#pick-sec').value`)) === 'breakfast', 'section preselected from the time of day (09:00 → Breakfast)');
  check((await ev(`document.querySelector('.pick-tabs [aria-pressed=true]').dataset.tab`)) === 'all' && (await ev(`document.querySelectorAll('#pick-foods .pick-row').length`)) >= 40, 'a fresh install: All, with the starter foods already there (1.24: first in the food packs)');
  check(/approximate, edit to match yours/.test(await text('#pick-body')), 'starter foods (1.24: and pack dishes) are labelled approximate');
  check(!(await visible('#pick-bar')), 'nothing added yet: no running bar (and no Done/Undo to grey out)');
  // ---- adding 3 foods: one sheet, 3 taps, Done ----
  for (const id of ['s-egg', 's-roti', 's-paneer']) await tap(`[data-pick-add="f:${id}"]`, 350);
  check(/^3 added, 453 kcal$/.test(await text('#pick-sum')), `sticky footer: “${await text('#pick-sum')}”`);
  check(await ev(`document.activeElement?.dataset?.pickAdd === 'f:s-paneer'`), 'focus stays on the + just tapped (the sheet stays open)');
  // Undo from the bar
  await click('[data-pick-add="f:s-banana"]'); await sleep(350);
  check(/^4 added/.test(await text('#pick-sum')), 'a 4th');
  await click('#pick-undo'); await sleep(350);
  check(/^3 added/.test(await text('#pick-sum')) && (await entries()).length === 3, 'Undo in the bar takes the last one back off the day');
  await quiet();
  await shot('97-food-picker-added');
  // "Save these as a meal", named from the section
  check(await exists('#pick-save') && (await ev(`document.querySelector('#pick-meal-name').value`)) === 'Breakfast', '2 or more added: “Save these 3 as a meal”, name prefilled “Breakfast”');
  await ev(`document.querySelector('#pick-save').open = true; true`);
  await click('#pick-save-meal'); await sleep(400);
  const savedMeal = (await store('m.state.meals')).find((m) => m.title === 'Breakfast');
  check(savedMeal && savedMeal.ingredients.length === 3 && /Saved as “Breakfast”/.test(await text('#pick-saved')), 'saved as a meal: 3 lines, no separate meal builder needed');
  await tap('#pick-done', 500);
  check(taps === 5 && !(await exists('dialog[open]')), `adding 3 foods: open + 3 taps + Done = ${taps} taps`);
  const e3 = await entries();
  check(e3.length === 3 && e3.every((e) => e.section === 'breakfast' && e.foodId), 'the 3 entries are in Breakfast, each linked to its food');
  check(await waitToast(/3 added to Breakfast, saved as Breakfast/), 'toast: “3 added to Breakfast, saved as Breakfast”');

  // ---- logging a saved meal from the Day card: at most 2 taps ----
  taps = 0;
  await tap('#food-day-add', 500);
  check((await ev(`document.querySelector('.pick-tabs [aria-pressed=true]').dataset.tab`)) === 'all' && (await ev(`document.querySelector('#pick-recent .pick-row').dataset.pick`)) === `r:m:${savedMeal.id}`, 'with history: All shows Recent first, the meal just saved at the top');
  await tap(`[data-pick-add="r:m:${savedMeal.id}"]`, 400);
  const afterMeal = await entries();
  check(taps === 2 && afterMeal.length === 4 && afterMeal.at(-1).mealId === savedMeal.id, `a saved meal logged from the Day card in ${taps} taps`);
  await closeSheet();

  // ---- a brand-new food: name, kcal, protein; then it's in Foods (1.24: a name no food pack has) ----
  const NEW_FOOD = 'nani paneer pakoda';
  await openFood();
  await click('.food-sec-empty[data-section="dinner"]'); await sleep(500);
  check((await ev(`document.querySelector('#pick-sec').value`)) === 'dinner', 'a section’s quiet “+ Add dinner” row opens the add sheet with that section');
  await typeInto('#pick-search', NEW_FOOD);
  await sleep(300);
  check((await exists('#pick-none')) && (await exists('#pick-create')) && (await text('#pick-create')).includes(`Create “${NEW_FOOD}”`), `nothing found: “Create ‘${NEW_FOOD}’” with calories and protein`);
  await setValue('#pick-new-kcal', '320');
  await setValue('#pick-new-protein', '22');
  await click('#pick-new-add'); await sleep(500);
  const tikka = (await store('m.foods()')).find((f) => f.name === NEW_FOOD);
  check(tikka && tikka.auto === true && tikka.kcal === 320 && tikka.protein === 22 && (await entries()).at(-1).section === 'dinner', 'Save and add: logged to Dinner and saved to Foods (auto-saved)');
  check(await exists(`[data-pick="f:${tikka.id}"]`), '…and it is right there in Foods next time');
  await closeSheet();
  // Quick add calories (1.24.1: first in the add sheet, opened from the floating +): kcal, protein, carbs, fat in a
  // 2 × 2 grid, name optional. Enter adds and keeps the keyboard; with a name it is saved as a food too.
  await openFood();
  await click('#food-fab'); await sleep(500);
  check((await ev(`document.querySelector('#pick-sec').value`)) === 'breakfast' && (await ev(`document.querySelector('#pick-body > :first-child').id`)) === 'pick-quick', 'the floating + opens the add sheet (section from the time), Quick add calories first');
  await click('#pick-quick-open'); await sleep(200);
  check(await ev(`(()=>{ const f = [...document.querySelectorAll('#food-quick .food-grid .food-field')].map(x => x.getBoundingClientRect()); return f.length === 4 && Math.abs(f[0].top - f[1].top) < 2 && Math.abs(f[2].top - f[3].top) < 2 && f[2].top > f[0].bottom - 1; })()`), 'quick add: calories, protein, carbs and fat in a 2 × 2 grid');
  await setValue('#fq-name', 'Chai latte');
  await setValue('#fq-protein', '6');
  await setValue('#fq-carbs', '20');
  await ev(`document.querySelector('#fq-kcal').focus(); true`);
  await typeInto('#fq-kcal', '180');
  await pressEnter();
  await sleep(500);
  const chai = (await store('m.foods()')).find((f) => f.name === 'Chai latte');
  check(chai && (await entries()).at(-1).name === 'Chai latte' && (await entries()).at(-1).carbs === 20 && (await entries()).at(-1).section === 'breakfast', 'quick add: Enter adds it, carbs too; with a name it is saved to Foods');
  check(await ev(`document.activeElement?.id === 'fq-kcal' && document.querySelector('#fq-kcal').value === ''`) && /^1 added, 180 kcal$/.test(await text('#pick-sum')), 'quick add: the fields clear, focus stays in Calories, the footer counts it');
  await setValue('#fq-kcal', 'abc'); await click('#fq-add'); await sleep(300);
  check(/Calories must be 0 to 5,000 kcal/.test(await text('#fq-err')) && (await ev(`document.querySelector('#fq-kcal').getAttribute('aria-invalid')`)) === 'true', 'quick add: a bad number says why, in words');
  await setValue('#fq-kcal', '');
  await click('#pick-undo'); await sleep(400);
  check(!(await entries()).some((e) => e.name === 'Chai latte') && !(await store('m.foods()')).some((f) => f.name === 'Chai latte'), 'Undo takes the entry back, and the food it auto-saved');
  check(!(await ev(`document.querySelector('.pick-quick-form')?.textContent ?? ''`)).includes('More:'), 'no “More: name, carbs, fat, meal” link any more');
  await closeSheet();

  // ---- carbs and fat: amber and teal, each with its label and number, 3:1 or better on the card ----
  await ev(`import('./js/store.js').then(async (m) => { await m.quickLog(${J(TODAY)}, { name: 'Toast', kcal: 150, protein: 5, carbs: 24, fat: 4, servings: 1 }, 'breakfast'); return true; })`);
  await openFood();
  // 1.24.1: the macro row: Protein, Carbs, Fat cards, each with its dot; no targets yet, so "no target" (gracefully).
  const mtext = (k) => ev(`[...document.querySelectorAll('#food-${k} p')].map(p => p.textContent).join('|')`);
  check((await mtext('carbs')) === 'Carbs|64 g|no target' && (await mtext('fat')) === 'Fat|62 g|no target', `carbs and fat cards without a target: “${await mtext('carbs')}”, “${await mtext('fat')}”`);
  check(await ev(`(()=>{ const lum = (c) => { const v = c.match(/\\d+/g).slice(0, 3).map((n) => { n /= 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const card = getComputedStyle(document.querySelector('#food-carbs')).backgroundColor; const page = getComputedStyle(document.body).backgroundColor;
    const dots = [...document.querySelectorAll('#food-macros .food-mdot')].map(d => getComputedStyle(d).backgroundColor);
    return dots.length === 3 && new Set(dots).size === 3 && dots.every(c => ratio(c, card) >= 3 && ratio(c, page) >= 3); })()`), 'the three macro colours differ and reach 3:1 on the card and the page');
  {
    const toast = (await entries()).find((e) => e.name === 'Toast');
    await ev(`import('./js/store.js').then(async (m) => { await m.deleteEntry(${J(TODAY)}, ${J(toast.id)}); const f = m.findFood(${J(toast.foodId)}); if (f) await m.deleteIngredient(f.id); return true; })`);
  }

  // ---- the header band: targets, kcal left, protein with labelled markers; editing the target in ≤ 2 taps ----
  await ev(`import('./js/store.js').then(async (m) => { await m.saveNutrition({ enabled: true, sex: 'male', birthYear: 1994, weightKg: 82, activity: 'moderate', heightCm: 178 }); await m.saveProfile({ goal: 'fat_loss', heightCm: 178 }); return true; })`);
  const tgt = await store('m.foodTargetsNow()');
  await openFood();
  const eaten = (await store(`m.entriesOn(${J(TODAY)})`)).reduce((n, e) => n + Math.round(e.kcal * e.servings), 0);
  const kf = (n) => n.toLocaleString('en');
  check((await text('#food-left')) === `${kf(tgt.kcal - eaten)}kcal left` && (await text('#food-target')) === `${kf(tgt.kcal)} kcal` && (await text('#food-eaten dd')) === `${kf(eaten)} kcal` && (await text('#food-remaining dd')) === `${kf(tgt.kcal - eaten)} kcal`,
    `summary: ring “${await text('#food-left')}”, Eaten ${await text('#food-eaten dd')}, Target ${await text('#food-target')}, Remaining ${await text('#food-remaining dd')}`);
  check(/kcal: [\d,]+ left$/.test(await ev(`document.querySelector('.food-sum-ring').getAttribute('aria-label')`)), 'the ring says its numbers in words');
  const pEaten = (await store(`m.entriesOn(${J(TODAY)})`)).reduce((n, e) => n + (e.protein ?? 0) * e.servings, 0);
  check((await ev(`document.querySelectorAll('#food-protein .food-mbar-mark').length`)) === 2 && (await text('#food-protein-range')) === `${tgt.protein.lo}–${tgt.protein.hi}` && (await text('#food-protein-text')) === `${Math.round(pEaten)} / ${tgt.protein.lo} g`,
    `protein: “${await text('#food-protein-text')}”, low and high marked and labelled “${await text('#food-protein-range')}”`);
  // Carbs and fat targets, derived (fat about 25 % of calories, never under 0.6 g/kg; carbs the rest).
  const mt = await store('m.macroTargetsNow()');
  check(mt.fat === Math.round(Math.max(tgt.kcal * 0.25 / 9, 0.6 * 82)) && mt.carbs === Math.round((tgt.kcal - tgt.protein.lo * 4 - Math.max(tgt.kcal * 0.25 / 9, 0.6 * 82) * 9) / 4) && new RegExp(` / ${kf(mt.carbs)} g$`).test(await ev(`document.querySelector('#food-carbs .food-mcard-v').textContent`)),
    `carbs and fat targets derived from calories: ${mt.carbs} g carbs, ${mt.fat} g fat`);
  // 1.23.1: no coloured block; 1.25.0: the summary is the screen's hero card (the navy/indigo gradient), the other cards
  // flat on the card surface; the ring and the protein bar stay in the indigo accent.
  check(await ev(`(()=>{ const band = document.querySelector('#food-band'); const other = document.querySelector('#food-strip'); const cs = getComputedStyle(band);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase();
    const hex = (c) => '#' + c.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    return band.classList.contains('card') && band.classList.contains('hero') && /gradient/.test(cs.backgroundImage) && getComputedStyle(other).backgroundImage === 'none' && hex(getComputedStyle(band.querySelector('.ring-arc')).stroke) === accent
      && hex(getComputedStyle(document.querySelector('#food-protein .food-mbar-fill')).backgroundColor) === accent; })()`), 'the summary is the hero card (gradient), the other cards flat; ring and protein bar in the indigo accent');
  check(await ev(`(()=>{ const blk = getComputedStyle(document.documentElement).getPropertyValue('--accent-block').trim().toLowerCase(); const c = getComputedStyle(document.querySelector('#food-fab')).backgroundColor.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join(''); return '#' + c === blk; })()`), 'the floating + is indigo (the accent block)');
  taps = 0;
  await tap('#food-target', 500);
  check(new RegExp(`From your profile: ${tgt.kcal.toLocaleString('en')} kcal`).test(await text('#ts-from')), `the target sheet shows “From your profile: ${tgt.kcal.toLocaleString('en')}”`);
  await setValue('#ts-kcal', '2150');
  await tap('#ts-save', 500);
  check(taps === 2 && (await store('m.foodSettings().kcal')) === 2150 && (await text('#food-target')) === '2,150 kcal', `target edited in ${taps} taps`);
  // Edit targets is also in the ⋯ menu.
  await click('#food-menu'); await sleep(400);
  check(await exists('dialog[open] #food-edit-targets'), 'the ⋯ menu has Edit targets');
  await click('#food-edit-targets'); await sleep(400);
  await setValue('#ts-kcal', '400'); await click('#ts-save'); await sleep(500);
  const overBy = eaten - 400;
  check((await text('#food-left')) === `${kf(overBy)}kcal over` && (await text('#food-remaining dt')) === 'Over' && (await exists('#food-band .ring-arc.over')), `over target: the ring completes, “${await text('#food-left')}” in neutral words`);
  check(await ev(`(()=>{ const arc = document.querySelector('#food-band .ring-arc.over'); const over = getComputedStyle(document.documentElement).getPropertyValue('--over').trim().toLowerCase();
    const hex = (c) => '#' + c.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    return hex(getComputedStyle(arc).stroke) === over && arc.getAttribute('stroke-dasharray') === '100 0'; })()`), 'over target: the ring is complete and amber');
  // The insight card (one at most): calories over target, neutral words; dismissed, it stays gone for the day.
  check((await ev(`document.querySelectorAll('#food-insight').length`)) === 1 && (await ev(`document.querySelector('#food-insight').dataset.kind`)) === 'over' && (await text('#food-insight-h')) === `${kf(overBy)} kcal over target`, `insight: “${await text('#food-insight-h')}”`);
  check(!/(danger|warning|unhealthy|risk|medical|disease|binge)/i.test(await text('#food-insight')), 'insight: no alarming or medical words');
  await click('#food-insight-x'); await sleep(400);
  check(!(await exists('#food-insight')), 'insight dismissed');
  await openFood();
  check(!(await exists('#food-insight')), '…and it stays dismissed for the day (after leaving and coming back)');
  await ev(`localStorage.removeItem('vane-food-insight'); true`);
  await click('#food-target'); await sleep(400);
  await setValue('#ts-kcal', '2150'); await click('#ts-save'); await sleep(500);

  // ---- this week strip ----
  check((await ev(`document.querySelectorAll('#food-strip .food-strip-day').length`)) === 7 && (await ev(`document.querySelector('#food-strip [aria-current=date]').dataset.day`)) === TODAY, 'week strip: 7 days, today selected');
  check((await ev(`document.querySelectorAll('#food-strip .food-strip-day.none').length`)) === 6 && (await ev(`document.querySelectorAll('#food-strip .food-strip-target').length`)) === 1 && (await text('#food-strip-key')) === 'Target 2,150', 'days not logged as baseline ticks; one dashed target line, labelled in the heading');
  check(await ev(`(()=>{ const line = document.querySelector('#food-strip-target'); const bar = document.querySelector('.food-strip-bar'); return Number(getComputedStyle(line).zIndex) < Number(getComputedStyle(document.querySelector('.food-strip-cols')).zIndex) && bar.getBoundingClientRect().top >= document.querySelector('.food-strip-box').getBoundingClientRect().top - 0.5; })()`), 'the target line sits behind the bars, and no bar is cut off at the top');
  check(await ev(`(()=>{ const line = document.querySelector('#food-strip-target').getBoundingClientRect(); const bars = [...document.querySelectorAll('.food-strip-box')].map(b => b.getBoundingClientRect()); const card = document.querySelector('#food-strip').getBoundingClientRect();
    const first = bars[0].left + bars[0].width / 2 - 12; const last = bars[6].left + bars[6].width / 2 + 12;
    return line.left >= first - 1 && line.right <= last + 1 && line.left > card.left + 8 && line.right < card.right - 8 && line.top >= bars[0].top - 1 && line.top <= bars[0].bottom; })()`), 'the target line spans only the plot (first bar to last), not edge to edge');
  check(await ev(`(()=>{ const d = document.querySelector('.food-strip-day.today'); const cs = getComputedStyle(d); const lab = getComputedStyle(d.querySelector('.food-strip-label'));
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(); const hex = (c) => '#' + c.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    return /inset/.test(cs.boxShadow) && hex(cs.boxShadow) === accent && Number(lab.fontWeight) >= 700; })()`), 'today: outlined in indigo, a bold label');
  check(await ev(`(()=>{ const b = document.querySelector('.food-strip-bar'); return b.getBoundingClientRect().width <= 14.5; })()`), 'slim bars (14 px at most)');
  const cap = await ev(`Promise.all([import('./js/store.js'), import('./js/food.js')]).then(([m, f]) => f.weekCaption(f.weekStrip(m.state.foodLog, ${J(TODAY)}, { weekStartsOn: m.state.settings.weekStartsOn, today: ${J(TODAY)}, target: 2150 })))`);
  check((await text('#food-strip-cap')) === cap && /^Avg [\d,]+ kcal, [\d.]+ g protein, 1 day logged$/.test(cap), `caption: “${await text('#food-strip-cap')}”`);
  check(/Fri 20 Nov, today: [\d,]+ kcal/.test(await ev(`document.querySelector('[data-day="${TODAY}"]').getAttribute('aria-label')`)), 'each day says its numbers (not colour alone)');
  await click(`[data-day="${YESTERDAY}"]`); await sleep(500);
  check((await ev('location.hash')) === `#/food/${YESTERDAY}`, 'tap a day to jump to it');

  // ---- copy (1.24.1: in the ⋯ menu): only when there is something to copy ----
  const menuItems = async () => { await click('#food-menu'); await sleep(400); const ids = await ev(`[...document.querySelectorAll('dialog[open] .menu-item')].map(b => b.id)`); return ids; };
  check(J(await menuItems()) === J(['food-edit-targets']), 'yesterday (empty) with an empty day before it: no copy items in the menu');
  await closeSheet();
  await openFood(TOMORROW);
  check(J(await menuItems()) === J(['food-copy-y', 'food-edit-targets']) && (await text('#food-copy-y')).includes('Copy Fri 20 Nov'), 'the day after a logged day: “Copy Fri 20 Nov” (yesterday) only');
  await click('#food-copy-y'); await sleep(500);
  check((await entries(TOMORROW)).length === (await entries()).length && J(await menuItems()) === J(['food-copy-y', 'food-copy-to', 'food-edit-targets']), 'copied; now “Copy day to…” shows too');
  await closeSheet();
  await undo(/Copied \d+ from/);
  check((await entries(TOMORROW)).length === 0, 'Undo removes the copies');

  // ---- Frequent chips (1.24.1: one scrolling row of equal chips in the add sheet, logging into its section) ----
  const closeAll = async () => { await ev(`[...document.querySelectorAll('dialog[open]')].reverse().forEach(d => d.close()); true`); await sleep(300); };
  await openFood();
  await click('#food-fab'); await sleep(500);
  const chips = await ev(`[...document.querySelectorAll('#pick-chips .food-chip-main')].map(b => b.dataset.chip)`);
  check(chips.length >= 3 && chips.length <= 8 && chips.includes(`meal:${savedMeal.id}`), `Frequent: up to 8 of the most used foods and meals (${chips.length})`);
  check(await ev(`(()=>{ const c = [...document.querySelectorAll('#pick-chips .food-chip')].map(x => x.getBoundingClientRect()); const ul = document.querySelector('#pick-chips');
    return new Set(c.map(r => Math.round(r.height))).size === 1 && c.every(r => Math.abs(r.top - c[0].top) < 1) && getComputedStyle(ul).overflowX === 'auto'; })()`), 'Frequent: equal heights, one row that scrolls sideways');
  check(/^Egg \(boiled\)\d+ kcal$/.test(await text('[data-chip="food:s-egg"]')), `a chip: name and kcal (“${await text('[data-chip="food:s-egg"]')}”)`);
  await ev(`(()=>{ const s = document.querySelector('#pick-sec'); s.value = 'snacks'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const before = (await entries()).length;
  await click(`[data-chip="food:s-egg"]`); await sleep(500);
  check((await entries()).length === before + 1 && (await entries()).at(-1).foodId === 's-egg' && (await entries()).at(-1).section === 'snacks' && /^1 added/.test(await text('#pick-sum')), 'one tap on a chip logs 1 serving, into the section chosen in the sheet, counted in the footer');
  await click('#pick-undo'); await sleep(400);
  await click(`[data-chip-amt="food:s-roti"]`); await sleep(400);
  check((await ev(`document.querySelectorAll('dialog[open] [data-mult]').length`)) === 4 && /½|0.5/.test(await ev(`[...document.querySelectorAll('dialog[open]')].at(-1).textContent`)), 'the chip’s arrow: ½, 1, 1½ or 2');
  await click('dialog[open] [data-mult="2"]'); await sleep(500);
  const roti2 = (await entries()).at(-1);
  check(roti2.foodId === 's-roti' && roti2.ingredients[0].qty === 2 && roti2.kcal === 220, 'chip ×2: 2 roti, 220 kcal');
  check((await store('m.findFood("s-roti").lastQty')) === 2, 'the amount is remembered for that food');
  // Long press opens the same choice.
  await ev(`(()=>{ const b = document.querySelector('[data-chip="food:s-paneer"]'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true; })()`);
  await sleep(800);
  check((await ev(`document.querySelectorAll('dialog[open]').length`)) === 2 && (await exists('dialog[open] [data-mult]')), 'a long press on a chip opens the amounts');
  await ev(`[...document.querySelectorAll('dialog[open]')].at(-1).close(); true`); await sleep(300);
  await click('#pick-done'); await sleep(500);
  {
    const r2 = (await entries()).at(-1);
    await ev(`import('./js/store.js').then(async (m) => { await m.updateEntry(${J(TODAY)}, { ...m.entriesOn(${J(TODAY)}).find(e => e.id === ${J(r2.id)}), section: 'breakfast' }); return true; })`);
  }

  // ---- the day by section: grouped, subtotals, expand, edit amount, move, delete with Undo ----
  await openFood();
  const secs = await ev(`[...document.querySelectorAll('#food-entries > .food-sec')].map(s => s.dataset.section)`);
  check(J(secs) === J(['breakfast', 'dinner']) && (await ev(`document.querySelectorAll('#food-entries > .food-sec-empty').length`)) === 2, `sections with food (${J(secs)}); the empty ones are one quiet row each`);
  check(/^[\d,]+ kcal$/.test(await text('.food-sec[data-section="breakfast"] .food-sec-total')), `each section header: its kcal on the right (“${await text('.food-sec[data-section="breakfast"] .food-sec-total')}”)`);
  check(await ev(`(()=>{ const e = document.querySelector('.food-sec-empty'); const cs = getComputedStyle(e); return cs.borderStyle === 'none' || cs.borderTopWidth === '0px'; })()`), 'an empty section has no dashed box');
  const mealEntryEl = `[data-entry="${afterMeal.at(-1).id}"] .food-entry-main`;
  await click(mealEntryEl); await sleep(300);
  check((await ev(`document.querySelectorAll('[data-entry="${afterMeal.at(-1).id}"] .food-lines-view li').length`)) === 3, 'a meal entry expands to its ingredients');
  await click(`[data-entry="${e3[2].id}"] .food-entry-main`); await sleep(400);
  check(/Amount \(g\)/.test(await text('dialog[open]')) && (await ev(`document.querySelector('dialog[open] .food-qty-num').value`)) === '100', 'a food entry opens its amount: grams for paneer');
  await click('dialog[open] [data-qty="150"]'); await click('#qs-submit'); await sleep(500);
  check((await entries()).find((e) => e.id === e3[2].id).kcal === 397.5, 'paneer 150 g: 397.5 kcal');
  await click(`[data-entry="${e3[0].id}"] [aria-label="Egg (boiled) options"]`); await sleep(400);
  await click('#em-move [data-move-to="lunch"]'); await sleep(500);
  check((await entries()).find((e) => e.id === e3[0].id).section === 'lunch' && (await exists('#food-entries > .food-sec[data-section="lunch"]')), 'Move to Lunch');
  await quiet();
  await shot('98-food-screen-entries');
  await click(`[data-entry="${e3[0].id}"] [aria-label="Egg (boiled) options"]`); await sleep(400);
  await click('#em-delete'); await sleep(400);
  check(!(await entries()).some((e) => e.id === e3[0].id), 'deleted');
  await undo(/Deleted Egg/);
  check((await entries()).some((e) => e.id === e3[0].id), 'Undo brings it back');

  // ---- starter foods: edit, hide, reset ----
  await click('[data-section-add="breakfast"]'); await sleep(500);
  check((await ev(`document.querySelector('#pick-sec').value`)) === 'breakfast', 'a header’s + opens the add sheet with that section');
  await click('[data-pick-open="f:s-dal"]'); await sleep(400);
  check(/1 katori = 150 kcal, 8 g protein, 20 g carbs, 4.5 g fat · approximate/.test(await text('#pick-detail')) && (await ev(`document.querySelector('#pick-detail .food-qty-num').value`)) === '1', 'a starter food’s detail: its numbers, “approximate”, a half-step amount');
  await click('#pick-detail [data-step="plus"]'); await sleep(150);
  check((await ev(`document.querySelector('#pick-detail .food-qty-num').value`)) === '1.5' && /225\skcal/.test(await text('#pick-total')), 'the stepper moves in halves (1.5 katori, 225 kcal)');
  await click('#pick-edit-food'); await sleep(400);
  check(await exists('#is-approx'), 'editing a starter food says it is approximate');
  await setValue('#is-kcal', '180'); await click('#is-submit'); await sleep(500);
  check((await store('m.findFood("s-dal")')).kcal === 180 && (await store('m.findFood("s-dal")')).starter === true, 'your edit is kept as your copy of the starter food');
  await click('#pick-hide-food'); await sleep(400);
  check(!(await exists('[data-pick="f:s-dal"]')) && (await store('m.findFood("s-dal").hidden')) === true, 'Hide: gone from Foods');
  await closeSheet();
  await go('#/settings/food');
  check(/1 hidden/.test(await text('#fs-sf-state')) && (await exists('#fs-reset-packs')), `Settings: “${await text('#fs-sf-state')}” and Reset pack foods`);
  await click('#fs-reset-packs'); await sleep(400);
  await clickText('dialog[open] button', 'Reset'); await sleep(500);
  const dal = await store('m.findFood("s-dal")');
  check(dal.kcal === 150 && !dal.hidden, 'Reset: back to 150 kcal and shown again');
  check((await store('m.foods()')).some((f) => f.name === NEW_FOOD), 'your own foods stay');

  // ---- the Day card: rings with numbers, “g protein to go”, + ----
  await go(`#/day/${TODAY}`);
  check((await ev(`document.querySelectorAll('#food-day-card .food-card-ring').length`)) === 2 && /^\d[\d,]* of 2,150 kcal · [\d.]+ of \d+ g protein$/.test(await text('#food-day-sum')), `Day card: two rings, “${await text('#food-day-sum')}”`);
  check(/g protein to go$|Protein target reached/.test(await text('#food-day-left')), `sub-line: “${await text('#food-day-left')}”`);
  check(/Add food to Breakfast/.test(await ev(`document.querySelector('#food-day-add').getAttribute('aria-label')`)), 'the + says where it adds');
  await quiet();
  await shot('99-food-day-card');
  await click('#food-day-open'); await sleep(400);
  check((await ev('location.hash')) === `#/food/${TODAY}`, 'the card body opens the Food screen');
  await go(`#/day/${TOMORROW}`);
  check((await text('#food-day-sum')) === 'Log your first meal' && (await ev(`document.querySelectorAll('#food-day-chips .food-chip').length`)) === 3, 'another day, empty: “Log your first meal” and 3 frequent chips');
  await click('#food-day-chips .food-chip-main'); await sleep(500);
  check((await entries(TOMORROW)).length === 1 && !(await exists('#food-day-chips')), 'a chip on the Day card logs in one tap; the card updates');
  await undo(/Logged/);

  // ---- Progress → Food: Week / Month, charts with tooltips and a table ----
  await ev(`import('./js/store.js').then(async (m) => { for (const [d, w] of [['2026-11-14', 82.4], ['2026-11-16', 82.0], ['2026-11-18', 81.8], ['2026-11-20', 81.5]]) await m.saveBodyEntry({ date: d, weight: w }); return true; })`);
  await go('#/progress/~food');
  await sleep(700);
  check(await ev(`[...document.querySelectorAll('.progress-view nav a')].some(a => a.textContent === 'Food' && a.getAttribute('aria-current') === 'page')`), 'Progress → Food');
  check(J(await ev(`[...document.querySelectorAll('#food-sum [data-range]')].map(b => b.textContent)`)) === J(['Day', 'Week', 'Month']), 'Day, Week and Month');
  check((await ev(`document.querySelector('[data-range="week"]').getAttribute('aria-pressed')`)) === 'true' && /Last 7 days/.test(await text('#food-sum')) && /1 of 7/.test(await text('#fsum-logged')), 'Week: the last 7 days, “1 of 7 days logged”');
  check((await text('#fsum-streak .food-tile-v')) === '1 day' && !(await exists('#fsum-weight')) && /at least 3 weigh-ins/.test(await text('#fwt-change')), 'tiles: a 1-day streak; no bodyweight change yet (says what it needs)');
  check(await ev(`['kcal','protein','weight','dots'].every(p => document.querySelector('#food-chart [data-panel="' + p + '"] svg'))`), 'four stacked panels: calories, protein, bodyweight, days logged (one date axis)');
  check(/Target 2,150 kcal/.test(await ev(`document.querySelector('[data-panel=kcal] svg').textContent`)) && (await exists('[data-panel=kcal] .fc-avg')) && (await exists('[data-panel=protein] .fc-band')) && /Target \d+ g–\d+ g/.test(await ev(`document.querySelector('[data-panel=protein] svg').textContent`)), 'labelled target line, 7-day average line, labelled protein band');
  check((await ev(`document.querySelectorAll('[data-panel=dots] .fc-dot').length`)) === 7 && (await ev(`document.querySelectorAll('[data-panel=dots] .fc-dot.off').length`)) === 6, 'days logged: 7 dots, 6 not logged (outlined)');
  await ev(`(()=>{ const svg = document.querySelector('[data-panel=kcal] svg'); const r = svg.getBoundingClientRect(); svg.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.right - 8, clientY: r.top + 40, bubbles: true })); return true; })()`);
  await sleep(200);
  check(/^20 Nov|^Today|^Fri/.test(await text('#fc-readout')) || /kcal/.test(await text('#fc-readout')), `tap a day: “${await text('#fc-readout')}”`);
  check(/bodyweight avg/.test(await text('#fc-readout')), 'the readout reads every panel for that day');
  await click('#food-charts .table-toggle'); await sleep(300);
  check((await ev(`document.querySelectorAll('#food-chart-table tbody tr').length`)) === 7 && /Not logged/.test(await text('#food-chart-table')), 'View as table: every day, “Not logged” where nothing was');
  await click('#food-charts .table-toggle'); await sleep(300);
  await quiet();
  await shot('100-food-progress');
  await click('[data-range="month"]'); await sleep(600);
  check(/Last 30 days/.test(await text('#food-sum')) && (await ev(`document.querySelectorAll('[data-panel=dots] .fc-dot').length`)) === 30, 'Month: 30 days');
  await click('#food-charts .table-toggle'); await sleep(300);
  check((await ev(`document.querySelectorAll('#food-chart-table tbody tr').length`)) === 30, 'the month table has 30 rows');
  await click('#food-charts .table-toggle'); await sleep(300);
  check((await exists('#food-cut')) && /A guide/.test(await text('#food-cut')) && (await exists('#fcut-wait')), 'the cut check, labelled as a guide, says what it still needs');
  await click('[data-range="week"]'); await sleep(400);

  // ---- protein-only mode ----
  await go('#/settings/food');
  await click('#fs-protein-only'); await sleep(300);
  await openFood();
  check(/g (left|over|eaten)$/.test(await text('#food-left')) && !/kcal/.test(await text('#food-band')) && !/kcal/.test(await text('#food-strip')) && !/kcal/.test(await text('#food-entries')), 'protein only: no calorie numbers in the summary, meals or strip');
  check(J(await ev(`[...document.querySelectorAll('#food-macros .food-mcard')].map(c => c.dataset.macro)`)) === J(['protein']), 'protein only: the macro row shows protein only');
  await click('[data-section-add="breakfast"]'); await sleep(500);
  check(!/kcal/.test(await text('#pick-body')) && !(await exists('#fq-kcal')) && /Quick add protein/.test(await text('#pick-quick')), 'protein only: the add sheet shows protein only (quick add too)');
  await closeSheet();
  await go('#/settings/food');
  await click('#fs-protein-only'); await sleep(300);

  // ---- every width (and a wide window): no sideways scroll, 44 px targets, toasts never over controls ----
  for (const [width, mobile] of [[320, true], [360, true], [412, true], [1200, false]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: mobile ? 780 : 900, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await openFood();
    check((await noScroll()) && !(await overflowing()).length, `${width} px Food screen: no horizontal scroll`);
    const sm = await small44('.food-view');
    check(!sm.length, `${width} px Food screen: every control ≥ 44 px tall${sm.length ? ` (${J(sm)})` : ''}`);
    const narrow = await ev(`[...document.querySelectorAll('.food-view button, .food-view a[href]')].filter(b => b.offsetParent && b.getBoundingClientRect().width < 44 && !b.classList.contains('food-strip-day')).map(b => b.id || b.getAttribute('aria-label') || b.textContent.trim().slice(0, 20))`);
    check(!narrow.length, `${width} px Food screen: every control ≥ 44 px wide (the week strip’s day columns excepted)${narrow.length ? ` (${J(narrow)})` : ''}`);
    const stripW = await ev(`Math.min(...[...document.querySelectorAll('.food-strip-day')].map(b => b.getBoundingClientRect().width))`);
    check(stripW >= (width >= 360 ? 44 : 39), `${width} px week strip: day columns ${stripW.toFixed(1)} px wide (44 px from 360 px; at least 39 px at 320 px)`);
    check(await ev(`document.querySelector('.food-view').getBoundingClientRect().width <= 640 + 1`), `${width} px: the same container width as the other screens`);
    // 1.23.1: the header, This week and Quick add cards line up with another screen's cards (Settings), nothing past the right edge.
    const foodCards = await ev(`['#food-band', '#food-strip', '#food-entries'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width), Math.round(Math.max(...[...document.querySelector(s).querySelectorAll('*')].map(e => e.getBoundingClientRect().right)))]; })`);
    await go('#/settings'); await sleep(300);
    const other = await ev(`(()=>{ const r = document.querySelector('.settings-view .card').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; })()`);
    check(foodCards.every(([l, r, w, inner]) => Math.abs(l - other[0]) <= 1 && Math.abs(r - other[1]) <= 1 && Math.abs(w - other[2]) <= 1 && inner <= r + 1 && r <= width),
      `${width} px: summary, meals and This week cards match Settings' cards (left, right, width ${J(other)}), nothing inside them past their right edge (${J(foodCards)})`);
    await openFood();
    await quiet();
    await shot(`101-food-${width}`);
    // A toast (Duplicate, from an entry's ⋯), with the page scrolled to the end: nothing sits under it, not the + either.
    await click('#food-entries .food-entry-more'); await sleep(400);
    await click('#em-dup'); await sleep(400);
    await ev('window.scrollTo(0, document.documentElement.scrollHeight); true'); await sleep(300);
    const under = await ev(TOAST_OVER_TEXT);
    check(under === '', `${width} px: the toast covers no control or text, scrolled to the end${under ? ` (“${under}”)` : ''}`);
    check(await ev(`(()=>{ const t = [...document.querySelectorAll('#toasts .toast')].find(x => !x.hidden).getBoundingClientRect(); const f = document.querySelector('#food-fab').getBoundingClientRect(); return t.bottom <= f.top + 1 || t.right <= f.left || t.left >= f.right; })()`), `${width} px: the toast sits above the floating +, never over it`);
    // The floating + never covers the last row (scrolled to the end), and it sits above the bottom nav.
    check(await ev(`(()=>{ const f = document.querySelector('#food-fab').getBoundingClientRect(); const nav = document.querySelector('.tabbar').getBoundingClientRect();
      const last = [...document.querySelectorAll('.food-view button, .food-view a[href], .food-view .fine')].filter(e => e !== document.querySelector('#food-fab') && e.getClientRects().length).map(e => e.getBoundingClientRect());
      return f.bottom <= nav.top - 8 && last.every(r => r.bottom <= f.top || r.right <= f.left || r.left >= f.right || r.top >= f.bottom); })()`), `${width} px: the floating + covers no row, scrolled to the end, and sits above the nav`);
    await undo(/Duplicated/);
    await click('[data-section-add="breakfast"]'); await sleep(500);
    await click('[data-pick-add="f:s-apple"]'); await sleep(300);
    await click('[data-pick-add="f:s-idli"]'); await sleep(300);
    const smP = await small44('dialog[open]');
    check((await sheetFits()) && (await noScroll()) && !smP.length, `${width} px picker: fits, controls ≥ 44 px${smP.length ? ` (${J(smP)})` : ''}`);
    check(await ev(`(()=>{ const b = document.querySelector('#pick-bar').getBoundingClientRect(); const d = document.querySelector('dialog[open]').getBoundingClientRect(); return b.bottom <= d.bottom + 1 && b.bottom >= d.bottom - 40; })()`), `${width} px add sheet: the sticky footer sits at the bottom`);
    await ev(`document.querySelector('dialog[open]').scrollTo(0, 99999); true`); await sleep(200);
    check(await ev(`(()=>{ const b = document.querySelector('#pick-bar').getBoundingClientRect(); const d = document.querySelector('dialog[open]').getBoundingClientRect(); return b.bottom <= d.bottom + 1 && b.bottom >= d.bottom - 40 && /^2 added, \\d+ kcal$/.test(document.querySelector('#pick-sum').textContent); })()`), `${width} px add sheet: the footer stays at the bottom while the list scrolls (“2 added, … kcal”)`);
    await quiet();
    await shot(`102-food-picker-${width}`);
    await click('#pick-undo'); await sleep(300); await click('#pick-undo'); await sleep(300);
    await closeSheet();
    await go(`#/day/${TODAY}`);
    check((await noScroll()) && !(await small44('#food-day-card')).length, `${width} px Day card: fits, controls ≥ 44 px`);
    await go('#/progress/~food');
    await sleep(600);
    // The Progress tab bar scrolls sideways by itself (its off-screen tabs are meant to be off screen); nothing else may.
    const out = await ev(`[...document.querySelectorAll('main *')].filter(e => !e.closest('.seg-scroll')).filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).slice(0, 3).map(e => e.className?.baseVal ?? e.className ?? e.tagName)`);
    check((await noScroll()) && !out.length && (await exists('#food-chart .table-toggle, #food-charts .table-toggle')), `${width} px Progress → Food: no horizontal scroll, the table toggle there${out.length ? ` (${J(out)})` : ''}`);
    await quiet();
    await shot(`103-food-progress-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

  // ---- reduced motion: the sheet does not animate ----
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: THEME }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await openFood();
  await click('[data-section-add="breakfast"]'); await sleep(400);
  check((await ev(`getComputedStyle(document.querySelector('dialog[open]')).animationName`)) === 'none', 'reduced motion: the picker opens without animating');
  await closeSheet();
  check((await ev(`getComputedStyle(document.querySelector('#food-band .ring-arc')).animationName`)) === 'none', 'reduced motion: the ring does not draw in');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: THEME }] });

  // ---- backups: everything round-trips (1.23 fields included) ----
  const exp = await store('m.exportPayload()');
  check(Object.values(exp.foodLog).flat().every((e) => e.section) && exp.foodIngredients.some((f) => f.auto) && exp.meals.some((m) => m.title === 'Breakfast'), 'JSON export: sections on entries, auto-saved foods, the saved meal');
  const back = await ev(`import('./js/model.js').then(m => { const b = m.migrateBackup(JSON.parse(${J(JSON.stringify(exp))}), ${J(TODAY)}); return JSON.stringify([b.foodLog, b.meals, b.foodIngredients, b.settings.food]); })`);
  check(back === J([exp.foodLog, exp.meals, exp.foodIngredients, exp.settings.food]), 'import reads it all back exactly');
  const csv = await ev(`Promise.all([import('./js/store.js'), import('./js/food.js')]).then(([m, f]) => JSON.stringify(f.foodRows(m.state.foodLog, m.state.meals).length))`);
  check(Number(csv) === Object.values(exp.foodLog).flat().length, 'Food CSV: one row per entry');
  // Text you type is never markup.
  await ev(`import('./js/store.js').then(async (m) => { const f = await import('./js/food.js'); await m.addEntry(${J(TODAY)}, f.quickEntry({ name: '<img src=x onerror=window.__xss=1>', kcal: 1, servings: 1 })); return true; })`);
  await openFood();
  check(!(await exists('.food-view img')) && !(await ev('window.__xss === 1')) && (await text('#food-entries')).includes('<img src=x'), 'a name with markup shows as text');
  // Off again: nothing shows, nothing is deleted.
  await go('#/settings/food');
  await click('#fs-on');
  await sleep(300);
  await go(`#/day/${TODAY}`);
  check(!(await exists('#food-day-card')) && (await store(`m.entriesOn(${J(TODAY)}).length`)) > 0, 'switched off: the card goes, the data stays');
}

// ---------------- 1.24: food packs (Indian, American and global, Basic ingredients): search, ranking, portions, copy on use, toggles, offline ----------------
{
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  const small44 = (root) => ev(`[...document.querySelectorAll(${J(`${root} button, ${root} a[href], ${root} input, ${root} summary, ${root} select`)})].filter(b => b.offsetParent && getComputedStyle(b).visibility !== 'hidden' && b.getBoundingClientRect().height < 44 && !b.closest('.sr-only')).map(b => b.id || b.getAttribute('aria-label') || b.textContent.trim().slice(0, 30))`);
  const noScroll = () => ev('document.documentElement.scrollWidth <= innerWidth');
  // 1.24.1: the filter chips and Frequent are rows that scroll sideways on purpose; everything else must fit.
  const sheetFits = () => ev(`(()=>{ const d = document.querySelector('dialog[open]'); return !!d && d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth + 1 && [...d.querySelectorAll('*')].filter(e => !e.parentElement.closest('.pick-tabs, .pick-chips')).every(e => { const r = e.getBoundingClientRect(); return !r.width || r.right <= innerWidth + 1; }); })()`);
  const closeSheet = async () => { await ev(`document.querySelector('dialog[open]')?.close(); true`); await sleep(300); };
  const entries = () => store(`m.entriesOn(${J(TODAY)})`);
  const quiet = () => ev(`import('./js/ui.js').then(u => { u.clearToasts(); return true; })`);
  const openPicker = async () => { await go('#/'); await go(`#/food/${TODAY}`); await sleep(300); await click('[data-section-add="lunch"]'); await sleep(500); await ev(`import('./js/store.js').then(m => m.loadPacks()).then(() => true)`); };
  const search = async (q) => { await setValue('#pick-search', q); await sleep(150); };
  // 1.24.1: each row: the name, its tag ("Mine" or the pack), "1 katori, 400 kcal" and its macro chips ("28P 12C 27F").
  const rows = (sel = '#pick-body') => ev(`[...document.querySelectorAll(${J(`${sel} .pick-row`)})].map(r => ({ key: r.dataset.pick, name: r.querySelector('.pick-title').textContent, pack: r.querySelector('.pick-pack')?.textContent ?? null, tag: r.querySelector('.pick-tag')?.textContent ?? null, sub: r.querySelector('.pick-sub').textContent, chips: [...r.querySelectorAll('.food-mchip')].map(c => c.textContent).join(' '), tile: !!r.querySelector('.food-tile-ic svg'), list: r.closest('ul').id }))`);
  // Switched on again (the 1.23 checks end with it off), calories shown.
  await ev(`import('./js/store.js').then(async (m) => { await m.saveFoodSettings({ enabled: true, proteinOnly: false }); return true; })`);

  // ---- Settings: three packs, all on, their sizes, the USDA credit; About credits it too ----
  await go('#/settings/food'); await sleep(600);
  const packSw = await ev(`['indian', 'global', 'basic'].map(p => { const i = document.querySelector('#fs-pack-' + p); return i ? [i.checked, i.closest('.field-row').textContent] : null; })`);
  check(packSw.every((x) => x && x[0] === true), `Settings → Food log → Food packs: Indian, American and global, Basic ingredients, all on (${J(packSw.map((x) => x?.[1].slice(0, 40)))})`);
  check(/Indian[\s\S]*\d{3} foods/.test(packSw[0][1]) && /\d{3} foods/.test(packSw[2][1]), 'each pack says how many foods it has');
  check(/USDA FoodData Central \(SR Legacy, April 2018\), public domain \(CC0 1\.0\)/.test(await text('#fs-packs')), 'the USDA credit in Settings → Food log');
  check((await small44('#fs-packs')).length === 0, 'Food packs card: controls ≥ 44 px');
  await go('#/settings'); await sleep(300);
  check(/USDA FoodData Central.*public domain \(CC0 1\.0\)/.test(await text('#about-usda')), 'Settings → About: the USDA credit');

  // ---- search: synonyms, accents, every row with kcal, P, C, F; pack labels on pack rows only ----
  await openPicker();
  await search('chapati');
  let r = await rows();
  check(r.some((x) => x.key === 'f:s-roti' || x.name === 'Roti'), `“chapati” finds Roti (${r.slice(0, 3).map((x) => x.name).join(', ')})`);
  check(r.length > 0 && r.every((x) => /^.+, [\d,]+ kcal$/.test(x.sub) && /^[\d.]+P [\d.]+C [\d.]+F$/.test(x.chips) && x.tile), `every row: its tile, “amount, kcal” and P, C, F chips (“${r[0]?.sub}”, “${r[0]?.chips}”)`);
  check(r.filter((x) => x.list === 'pick-pack').every((x) => ['Indian', 'Global', 'Basic'].includes(x.tag)) && r.filter((x) => x.list === 'pick-mine').every((x) => x.pack === null && x.tag === 'Mine'), 'a small tag: the pack’s name on pack rows, “Mine” on yours');
  for (const [q, want] of [['lady finger', /Okra|Bhindi/], ['baingan', /Eggplant|Baingan/], ['dahi', /Curd|yogurt|Raita/i], ['soy nuggets', /Soya chunks/], ['JALAPEÑO', /Jalapeño/], ['kidney beans', /Rajma|Kidney/]]) {
    await search(q);
    const found = await rows();
    check(found.some((x) => want.test(x.name)), `“${q}” finds ${want} (${found.slice(0, 3).map((x) => x.name).join(', ')})`);
  }
  // Ranking: yours (including foods you logged from the packs) before the packs.
  await search('paneer');
  r = await rows();
  const lists = r.map((x) => x.list);
  check(lists.includes('pick-mine') && lists.includes('pick-pack') && lists.lastIndexOf('pick-mine') < lists.indexOf('pick-pack') && r.some((x) => x.key === 'f:s-paneer' && x.list === 'pick-mine'),
    `“paneer”: your foods first (Paneer, logged earlier), then the packs (${r.slice(0, 4).map((x) => `${x.list}:${x.name}`).join(', ')})`);
  check((await ev(`[...document.querySelectorAll('#pick-body h3.food-sub')].map(h => h.textContent).join('|')`)).startsWith('Yours|') , 'headed “Yours” then “Food packs”');
  // 50 rows, then "Show more".
  await search('a');
  const n1 = await ev(`document.querySelectorAll('#pick-body .pick-row').length`);
  check(n1 === 50 && (await exists('#pick-more')), `a broad search shows 50 rows and “Show more” (${n1})`);
  const total = await ev(`import('./js/store.js').then(async (m) => { const p = await import('./js/foodpacks.js'); const f = await import('./js/food.js'); return p.searchAll('a', { meals: m.state.meals, foods: m.pickableFoods(), recent: f.recentItems(m.state.foodLog, ${J(TODAY)}, { meals: m.state.meals }), cat: m.catalogNow(), packsOff: m.packsOff(), skip: m.copiedIds() }).length; })`);
  await click('#pick-more'); await sleep(200);
  const n2 = await ev(`document.querySelectorAll('#pick-body .pick-row').length`);
  check(total > 50 && n2 === Math.min(100, total) && (total > 100) === (await exists('#pick-more')), `Show more: up to 50 more (${n2} of ${total})`);

  // ---- speed: the full catalog searched and drawn, with the CPU slowed 4× like a mid-range phone ----
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const times = await ev(`(()=>{ const el = document.querySelector('#pick-search'); const out = [];
    for (const q of ['p', 'pa', 'pan', 'chicken', 'lady finger', 'rice', 'x', 'masala dosa']) { const t = performance.now(); el.value = q; el.dispatchEvent(new Event('input', { bubbles: true })); out.push(Math.round((performance.now() - t) * 10) / 10); }
    return out; })()`);
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });
  check(Math.max(...times) < 50, `search and draw under 50 ms a keystroke at 4× slower CPU (${times.join(', ')} ms)`);

  // ---- a dish in portions: Small, Regular, Large; logging copies it into your foods; the amount is remembered ----
  await search('butter chicken');
  const bc = (await rows()).find((x) => x.name === 'Butter chicken');
  check(bc && bc.pack === 'Indian' && bc.sub === '1 katori, 400 kcal' && bc.chips === '28P 12C 27F', `Butter chicken: an Indian dish, “${bc?.sub}”, “${bc?.chips}”`);
  await click(`[data-pick-open="${bc.key}"]`); await sleep(300);
  check(J(await ev(`[...document.querySelectorAll('#pick-detail .food-presets .seg-btn')].map(b => b.textContent)`)) === J(['Small', 'Regular', 'Large']), 'portion presets: Small, Regular, Large');
  check(/approximate, edit to match yours/.test(await text('#pick-detail')) && (await text('#pick-detail .pick-detail-name .pick-pack')) === 'Indian', 'the detail says approximate and names the pack');
  check(await exists('#pick-star-food') && await exists('#pick-hide-food') && await exists('#pick-edit-food'), 'Add to my foods, Hide and Edit food');
  await clickText('#pick-detail .food-presets .seg-btn', 'Large'); await sleep(150);
  check(/^600\skcal · P\s42\sg · C\s18\sg · F\s40\.5\sg$/.test(await text('#pick-total')), `Large: 1.5 portions (“${await text('#pick-total')}”)`);
  const mineBefore = (await store('m.state.foodIngredients')).length;
  await click('#pick-detail-add'); await sleep(400);
  const bcEntry = (await entries()).at(-1);
  const bcCopy = await store(`m.state.foodIngredients.find(f => f.id === ${J(bc.key.slice(2))})`);
  check(bcEntry.name === 'Butter chicken' && bcEntry.kcal === 600 && bcEntry.section === 'lunch' && bcEntry.foodId === bcCopy?.id, 'logged: 600 kcal to Lunch');
  check(bcCopy && bcCopy.pack === 'indian' && bcCopy.uses === 1 && bcCopy.lastQty === 1.5 && (await store('m.state.foodIngredients')).length === mineBefore + 1, 'copied into your foods on use (pack kept, 1.5 remembered)');
  await search('butter chicken');
  const again = (await rows()).find((x) => x.name === 'Butter chicken');
  check(again.list === 'pick-mine' && again.pack === null && again.tag === 'Mine' && again.sub === '1.5 katori, 600 kcal' && (await rows()).filter((x) => x.name === 'Butter chicken').length === 1, `next time: “Mine”, at 1.5 katori, listed once (“${again.sub}”)`);

  // ---- a basic ingredient in grams: per 100 g, starts at its usual amount, typed grams remembered ----
  await search('rice white long grain cooked');
  const rice = (await rows()).find((x) => x.name === 'Rice, white long-grain, cooked');
  check(rice && rice.pack === 'Basic' && rice.sub === '160 g, 208 kcal' && rice.chips === '4P 45C 0.5F', `rice: Basic, per 100 g from USDA, 160 g to start (“${rice?.sub}”, “${rice?.chips}”)`);
  await click(`[data-pick-open="${rice.key}"]`); await sleep(300);
  check(/100 g = 130 kcal, 2\.7 g protein, 28\.2 g carbs, 0\.3 g fat · USDA FoodData Central/.test(await text('#pick-detail')) && (await ev(`document.querySelector('#pick-detail .food-qty-num').value`)) === '160', `grams entry, the USDA numbers per 100 g (“${(await text('#pick-detail .fine'))}”)`);
  await setValue('#pick-detail .food-qty-num', '200'); await sleep(100);
  await click('#pick-detail-add'); await sleep(400);
  const riceEntry = (await entries()).at(-1);
  check(riceEntry.ingredients[0].qty === 200 && riceEntry.ingredients[0].unit === 'g' && riceEntry.kcal === 260, 'logged 200 g: 260 kcal');
  check((await store(`m.findFood(${J(rice.key.slice(2))}).lastQty`)) === 200, '200 g remembered for next time');

  // ---- Add to my foods (the star) and Remove: no logging ----
  await search('gulab jamun');
  const gj = (await rows()).find((x) => x.name === 'Gulab jamun');
  await click(`[data-pick-open="${gj.key}"]`); await sleep(300);
  const n0 = (await entries()).length;
  await click('#pick-star-food'); await sleep(300);
  check((await store(`m.isMine(${J(gj.key.slice(2))})`)) === true && (await entries()).length === n0 && (await exists('#pick-unstar-food')), 'Add to my foods: copied, nothing logged');
  await click('#pick-back'); await sleep(200);
  await search('');
  await click('[data-tab="mine"]'); await sleep(200);
  check(await exists(`#pick-mine [data-pick="${gj.key}"]`), '…and listed under My foods');
  await click(`#pick-mine [data-pick-open="${gj.key}"]`); await sleep(300);
  await click('#pick-unstar-food'); await sleep(300);
  check((await store(`m.isMine(${J(gj.key.slice(2))})`)) === false, 'Remove from my foods: back in the pack only');
  await click('#pick-back'); await sleep(200);
  // 1.24.1: All browses the packs, filtered by pack; every control 44 px.
  await click('[data-tab="all"]'); await sleep(200);
  check(J(await ev(`[...document.querySelectorAll('#pick-packs .seg-btn')].map(b => b.textContent)`)) === J(['All', 'Indian', 'Global', 'Basic']), 'All: the food packs with a pack filter (All, Indian, Global, Basic)');
  await click('#pick-packs [data-pack="basic"]'); await sleep(200);
  const basicRows = await rows('#pick-foods');
  check(basicRows.length === 50 && basicRows.every((x) => x.pack === 'Basic') && (await exists('#pick-more')), `Basic: 50 at a time, all Basic (${basicRows.length})`);
  await closeSheet();

  // ---- backups: only your own and used foods, never the packs ----
  const exp = await store('m.exportPayload()');
  const ids = exp.foodIngredients.map((f) => f.id);
  check(ids.length < 30 && ids.includes(bc.key.slice(2)) && ids.includes(rice.key.slice(2)) && !ids.includes(gj.key.slice(2)) && !JSON.stringify(exp).includes('Mysore pak'), `JSON export: only the ${ids.length} foods you have (the packs’ ~970 are not in it)`);

  // ---- turning a pack off: gone from search and the Foods tab; your copies stay ----
  await go('#/settings/food'); await sleep(400);
  await click('#fs-pack-indian'); await sleep(300);
  check(J(await store('m.state.settings.food.packsOff')) === J(['indian']), 'Indian off: saved in settings (packsOff)');
  await openPicker();
  await search('dosa');
  r = await rows();
  check(!r.some((x) => x.pack === 'Indian') && !r.some((x) => /^(Plain|Masala|Rava) dosa$/.test(x.name) && x.list === 'pick-pack'), `Indian off: no Indian dishes in search (${r.slice(0, 3).map((x) => x.name).join(', ') || 'none'})`);
  await search('butter chicken');
  check((await rows()).some((x) => x.name === 'Butter chicken' && x.list === 'pick-mine'), 'your copy of an Indian dish stays');
  await search('');
  await click('[data-tab="all"]'); await sleep(200);
  check(!(await exists('#pick-packs [data-pack="indian"]')) && !(await rows('#pick-foods')).some((x) => x.pack === 'Indian'), 'All: no Indian filter, no Indian rows');
  await closeSheet();
  await go('#/settings/food'); await sleep(300);
  await click('#fs-pack-indian'); await sleep(300);
  check(!('packsOff' in (await store('m.state.settings.food'))), 'on again: back to the default (no packsOff kept)');

  // ---- offline: the packs come from the service worker's cache; search works ----
  check(await ev(`navigator.serviceWorker.getRegistration().then(r => !!r?.active)`), 'service worker active');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send('Page.reload', { ignoreCache: false });
  await sleep(2200);
  await go(`#/food/${TODAY}`); await sleep(300);
  await click('[data-section-add="lunch"]'); await sleep(1200);
  await search('palak');
  r = await rows();
  check(r.some((x) => x.list === 'pick-pack' && x.pack === 'Indian') && r.some((x) => x.pack === 'Basic' && /Spinach/.test(x.name)) && !(await exists('#pick-loading')), `offline: pack search works (${r.slice(0, 3).map((x) => x.name).join(', ')})`);
  await closeSheet();
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // ---- every width: the picker with packs fits, no sideways scroll, 44 px targets ----
  for (const [width, mobile] of [[320, true], [360, true], [412, true], [1200, false]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: mobile ? 780 : 900, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await openPicker();
    await search('chicken');
    const sm = await small44('dialog[open]');
    check((await sheetFits()) && (await noScroll()) && !sm.length, `${width} px picker, search with pack rows: fits, no sideways scroll, controls ≥ 44 px${sm.length ? ` (${J(sm)})` : ''}`);
    await quiet();
    await shot(`104-food-packs-search-${width}`);
    await search('');
    await click('[data-tab="all"]'); await sleep(200);
    const sm2 = await small44('dialog[open]');
    check((await sheetFits()) && (await noScroll()) && !sm2.length, `${width} px All with the pack filter: fits, controls ≥ 44 px${sm2.length ? ` (${J(sm2)})` : ''}`);
    await search('masala dosa');
    const md = (await rows()).find((x) => x.name === 'Mysore masala dosa');
    await click(`[data-pick-open="${md.key}"]`); await sleep(300);
    const sm3 = await small44('dialog[open]');
    check((await sheetFits()) && (await noScroll()) && !sm3.length, `${width} px a dish’s detail (Small, Regular, Large): fits, controls ≥ 44 px${sm3.length ? ` (${J(sm3)})` : ''}`);
    await quiet();
    await shot(`105-food-packs-dish-${width}`);
    await closeSheet();
    await go('#/settings/food'); await sleep(400);
    check((await noScroll()) && !(await small44('#fs-packs')).length, `${width} px Settings → Food packs: fits, controls ≥ 44 px`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  // Names are text, never markup (pack names and yours).
  await openPicker();
  await search('<img');
  check(!(await exists('dialog[open] img')) && !(await ev('window.__xss === 1')), 'a search with markup shows as text');
  await closeSheet();
}

// ---------------- 1.24.1: the food screens, finished (summary, macro row, insight, meals, stepper, week strip, the add sheet, Progress → Food) ----------------
{
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  const closeSheet = async () => { await ev(`[...document.querySelectorAll('dialog[open]')].reverse().forEach(d => d.close()); true`); await sleep(300); };
  const quiet = () => ev(`import('./js/ui.js').then(u => { u.clearToasts(); return true; })`);
  const openFood = async () => { await go('#/'); await go(`#/food/${TODAY}`); await sleep(400); };
  const entries = () => store(`m.entriesOn(${J(TODAY)})`);
  const setDay = (list) => ev(`import('./js/store.js').then(async (m) => { await m.setDayEntries(${J(TODAY)}, ${J(list)}); return true; })`);
  const log = (code) => ev(`import('./js/store.js').then(async (m) => { await m.loadPacks(); ${code}; return true; })`);
  const at = (hh, mm = 0) => ev(`(()=>{ globalThis.__D0 ??= Date; const R = globalThis.__D0; const base = new R(2026, 10, 20, ${hh}, ${mm}, 0).getTime() - R.now();
    class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + base); } static now() { return R.now() + base; } } globalThis.Date = D; return true; })()`);
  const resetClock = () => ev(`(()=>{ if (globalThis.__D0) globalThis.Date = globalThis.__D0; return true; })()`);
  await ev(`import('./js/store.js').then(async (m) => { await m.saveFoodSettings({ enabled: true, proteinOnly: false, kcal: 2150, protein: null }); return true; })`);
  await ev(`localStorage.removeItem('vane-food-insight'); true`);
  const saved = await entries();
  await setDay([]);

  // ---- empty: the summary and the four quiet rows, nothing else in the way ----
  await openFood();
  check((await text('#food-left')) === '2,150kcal left' && (await ev(`document.querySelectorAll('.food-sec-empty').length`)) === 4 && !(await exists('#food-insight')), 'empty day: 2,150 kcal left, four quiet “+ Add …” rows, no insight');
  check(await ev(`(()=>{ const h = document.querySelector('.food-view .topbar h1'); const cs = getComputedStyle(h); return cs.fontSize === '28px' && Number(cs.fontWeight) === 700; })()`), 'screen title 28/700');
  await quiet();
  await shot('106-food-empty');

  // ---- filled: meals near the top; rows with tile, name, "1 serving, 250 kcal", chips, kcal, stepper, ⋯ ----
  await log(`const f = (id) => m.findFood(id);
    await m.logFood(${J(TODAY)}, f('s-egg'), 2, 'breakfast');
    await m.logFood(${J(TODAY)}, f('s-roti'), 2, 'lunch');
    await m.logFood(${J(TODAY)}, f('in-butter-chicken'), 1, 'lunch');
    await m.quickLog(${J(TODAY)}, { name: 'Mumbai street-style pav bhaji with extra butter and onions', kcal: 520, protein: 12, carbs: 64, fat: 24 }, 'dinner')`);
  await openFood();
  check(await ev(`(()=>{ const r = document.querySelector('#food-entries .food-entry').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), '360 px: the first meal row is on the first screen (no Quick add or Frequent above it)');
  const egg = (await entries()).find((e) => e.foodId === 's-egg');
  const row = (id) => ev(`(()=>{ const li = document.querySelector('[data-entry="${id}"]'); return { name: li.querySelector('.food-entry-name').textContent, sub: li.querySelector('.food-entry-sub').textContent, kcal: li.querySelector('.food-entry-kcal').textContent, chips: [...li.querySelectorAll('.food-mchip')].map(c => c.textContent).join(' '), x: li.querySelector('.food-xchip')?.textContent ?? null, n: li.querySelector('.food-step-n').textContent, tile: li.querySelector('.food-tile-ic').dataset.cat, more: !!li.querySelector('.food-entry-more') }; })()`);
  let er = await row(egg.id);
  check(er.name === 'Egg (boiled)' && er.sub === '2 egg, 156 kcal' && er.kcal === '156 kcal' && er.chips === '12P 1C 11F' && er.x === null && er.n === '1' && er.tile === 'protein' && er.more, `a row: ${J(er)}`);
  check(await ev(`(()=>{ const li = document.querySelector('[data-entry="${egg.id}"]'); const name = li.querySelector('.food-entry-name'); return !name.textContent.match(/\\d+ egg/) && getComputedStyle(li.querySelector('.food-entry-kcal')).fontWeight >= 700; })()`), 'the amount is never inline after the name; kcal on the right in bold');
  check(J(await ev(`[...document.querySelectorAll('#food-entries .food-tile-ic')].map(t => t.dataset.cat)`)) === J(['protein', 'grain', 'protein', 'dish']) && (await ev(`[...document.querySelectorAll('#food-entries .food-tile-ic svg')].length`)) === 4, 'category glyphs: egg and butter chicken protein, roti grain, pav bhaji a dish');
  // The stepper: half a serving each tap; totals update at once; ×1.5 shows as a chip; 0.5 is the least.
  const eatenNow = async () => Number((await text('#food-eaten dd')).replace(/[^\d]/g, ''));
  const e0 = await eatenNow();
  await click(`[data-entry="${egg.id}"] [data-step="plus"]`); await sleep(400);
  er = await row(egg.id);
  check(er.n === '1.5' && er.x === '×1.5' && er.kcal === '234 kcal' && er.sub === '2 egg, 156 kcal' && (await eatenNow()) === e0 + 78 && (await text('.food-sec[data-section="breakfast"] .food-sec-total')) === '234 kcal', `stepper +: 1.5 servings, ×1.5 chip, row 234 kcal, Breakfast and Eaten updated (${J(er)})`);
  check(await ev(`document.activeElement?.dataset.step === 'plus'`), 'focus stays on the + just tapped');
  await click(`[data-entry="${egg.id}"] [data-step="minus"]`); await sleep(300);
  await click(`[data-entry="${egg.id}"] [data-step="minus"]`); await sleep(300);
  er = await row(egg.id);
  check(er.n === '0.5' && er.kcal === '78 kcal' && (await ev(`document.querySelector('[data-entry="${egg.id}"] [data-step="minus"]').disabled`)), 'stepper −: down to 0.5 (− stops there; delete is in ⋯)');
  await click(`[data-entry="${egg.id}"] [data-step="plus"]`); await sleep(300);
  check((await entries()).find((e) => e.id === egg.id).servings === 1, 'the servings are saved');
  // ⋯: Edit, Duplicate, Delete (with Undo), Move to.
  await click(`[data-entry="${egg.id}"] .food-entry-more`); await sleep(400);
  check(J(await ev(`[...document.querySelectorAll('dialog[open] .menu-item')].map(b => b.id)`)) === J(['em-edit', 'em-dup', 'em-delete']) && (await exists('#em-move')), 'the row’s ⋯: Edit, Duplicate, Delete, Move to');
  await click('#em-dup'); await sleep(400);
  const dup = (await entries()).filter((e) => e.foodId === 's-egg');
  check(dup.length === 2 && dup[1].section === 'breakfast' && dup[1].id !== egg.id, 'Duplicate: a copy right after it, same section');
  check(await waitToast(/Duplicated Egg/), 'Duplicate says so, with Undo');
  await ev(`[...document.querySelectorAll('#toasts .toast')].find(t => !t.hidden && /Duplicated/.test(t.textContent)).querySelector('.toast-btn').click(); true`); await sleep(400);
  check((await entries()).filter((e) => e.foodId === 's-egg').length === 1, 'Undo removes the copy');
  // A long name: 2 lines at most, then an ellipsis; nothing pushed off the row.
  const long = (await entries()).find((e) => /pav bhaji/.test(e.name));
  for (const width of [360, 320]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await openFood();
    check(await ev(`(()=>{ const li = document.querySelector('[data-entry="${long.id}"]'); const n = li.querySelector('.food-entry-name'); const lh = parseFloat(getComputedStyle(n).lineHeight);
      const row = li.getBoundingClientRect(); return n.clientHeight <= lh * 2 + 1 && n.scrollHeight > n.clientHeight + 1 && [...li.querySelectorAll('*')].every(e => e.getBoundingClientRect().right <= row.right + 1); })()`), `${width} px: a long name is cut at 2 lines with an ellipsis; nothing spills off the row`);
    // Headers are one line: dot, name, kcal on the right, +, never wrapping (a big total too).
    check(await ev(`[...document.querySelectorAll('.food-sec-head')].every(h => { const kids = [...h.children].map(c => c.getBoundingClientRect()); const hr = h.getBoundingClientRect(); const t = h.querySelector('h2');
      return hr.height <= 50 && t.getBoundingClientRect().height <= parseFloat(getComputedStyle(t).lineHeight) + 1 && kids.every(k => k.right <= hr.right + 1) && Math.max(...kids.map(k => k.top + k.height / 2)) - Math.min(...kids.map(k => k.top + k.height / 2)) < 4; })`), `${width} px: section headers are one line (dot, name, kcal, +)`);
    check(await ev('document.documentElement.scrollWidth <= innerWidth'), `${width} px: no horizontal scroll`);
  }
  await log(`await m.quickLog(${J(TODAY)}, { name: 'Wedding buffet', kcal: 4250, protein: 90 }, 'breakfast')`);
  await openFood();
  check(await ev(`(()=>{ const h = document.querySelector('.food-sec[data-section="breakfast"] .food-sec-head'); return h.getBoundingClientRect().height <= 50 && h.querySelector('.food-sec-total').textContent === '4,406 kcal' && h.scrollWidth <= h.clientWidth + 1; })()`), '320 px: “Breakfast … 4,406 kcal +” still one line');
  await quiet();
  await shot('110-food-320-header');
  await setDay((await entries()).filter((e) => e.name !== 'Wedding buffet'));
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await openFood();
  await quiet();
  await shot('107-food-filled');
  await ev(`document.querySelector('[data-entry="${long.id}"]').scrollIntoView({ block: 'center' }); true`); await sleep(200);
  await quiet();
  await shot('109-food-long-name');
  await ev('window.scrollTo(0, 0); true');

  // ---- the insight: protein behind for the time of day, with the frequent food that best closes it ----
  await at(19, 0);
  await openFood();
  const tg = await store('m.foodTargetsNow()');
  const pNow = (await ev(`Promise.all([import('./js/store.js'), import('./js/food.js')]).then(([m, f]) => f.dayTotals(m.entriesOn(${J(TODAY)})).protein)`));
  const want = await ev(`Promise.all([import('./js/store.js'), import('./js/foodui.js'), import('./js/food.js')]).then(([m, u, f]) => { const x = u.foodInsight({ date: ${J(TODAY)}, today: ${J(TODAY)}, minutes: new Date().getHours() * 60 + new Date().getMinutes(), totals: f.dayTotals(m.entriesOn(${J(TODAY)})), targets: m.foodTargetsNow(), meals: m.state.meals, foods: m.foods() }); return x && { behind: x.behind, name: x.suggest ? (x.suggest.item.name ?? x.suggest.item.title) : null, protein: x.suggest ? Math.round(x.suggest.protein) : null }; })`);
  check(want && want.name && (await ev(`document.querySelector('#food-insight')?.dataset.kind`)) === 'protein' && (await text('#food-insight-h')) === 'Protein is behind', `19:00, ${Math.round(pNow)} of ${tg.protein.lo} g: “Protein is behind”`);
  const msg = await text('#food-insight-msg');
  check(msg.startsWith(`About ${want.behind} g behind for this time of day. ${want.name} (`) && msg.endsWith(`adds about ${want.protein} g.`) && (await exists('#food-insight-log')), `the suggestion, your own frequent food that best closes the gap, with “+ Log”: “${msg}”`);
  check(!/(danger|warning|unhealthy|deficien|risk|medical|disease|must)/i.test(await text('#food-insight')) && (await ev(`document.querySelectorAll('.food-insight').length`)) === 1, 'one insight card, no medical or alarming words');
  const nBefore = (await entries()).length;
  await click('#food-insight-log'); await sleep(500);
  const sec15 = await ev(`import('./js/food.js').then(f => f.sectionAt())`);
  check((await entries()).length === nBefore + 1 && (await entries()).at(-1).name === want.name && (await entries()).at(-1).section === sec15, `“+ Log” logs ${want.name} (to ${sec15} at 19:00)`);
  check(await waitToast(/^Logged /), 'and says so, with Undo');
  await ev(`[...document.querySelectorAll('#toasts .toast')].find(t => !t.hidden && /Logged/.test(t.textContent)).querySelector('.toast-btn').click(); true`); await sleep(400);
  await openFood();
  check(await exists('#food-insight'), 'Undo: back to behind, the card again');
  await click('#food-insight-x'); await sleep(300);
  await openFood();
  check(!(await exists('#food-insight')) && J(JSON.parse(await ev(`localStorage.getItem('vane-food-insight')`))) === J({ date: TODAY, kinds: ['protein'] }), 'dismissed for today (kept on this phone only, not in the data)');
  check(!JSON.stringify(await store('m.exportPayload()')).includes('vane-food-insight'), 'the dismissal is not in a backup');
  await at(10, 30);
  await ev(`localStorage.removeItem('vane-food-insight'); true`);
  await openFood();
  check(!(await exists('#food-insight')), '10:30: too early to say protein is behind (no card)');
  await resetClock();

  // ---- the add sheet: handle, "Add food to Lunch", search with an icon, filter chips, quick add first, tags ----
  await click('.food-sec[data-section="lunch"] [data-section-add="lunch"]'); await sleep(600);
  check((await exists('dialog[open] .sheet-handle')) && (await ev(`document.querySelector('#pick-sec').value`)) === 'lunch' && (await ev(`document.activeElement?.id`)) === 'pick-search' && (await exists('.pick-search-box .pick-search-ic')), 'the add sheet: a drag handle, Lunch preselected, the search (with its icon) focused');
  check(J(await ev(`[...document.querySelectorAll('.pick-tabs .pick-filter')].map(b => b.textContent)`)) === J(['All', 'My foods', 'Meals', 'Recent']) && (await ev(`getComputedStyle(document.querySelector('.pick-tabs')).flexWrap`)) === 'nowrap', 'filter chips: All, My foods, Meals, Recent, in one scrolling row');
  check(await ev(`(()=>{ const r = [...document.querySelectorAll('#pick-recent .pick-row')]; return r.length > 0 && r.every(x => x.querySelector('.food-tile-ic svg') && x.querySelector('.pick-tag') && /^.+, [\\d,]+ kcal$/.test(x.querySelector('.pick-sub').textContent) && x.querySelector('.pick-add')); })()`), 'result rows: tile, name, “amount, kcal”, macro chips, a tag and a +');
  check(J(await ev(`[...document.querySelectorAll('#pick-recent .pick-tag')].map(t => t.textContent)`).then((t) => [...new Set(t)])) === J(['Mine']) && (await ev(`[...document.querySelectorAll('#pick-foods .pick-tag')].every(t => ['Indian', 'Global', 'Basic'].includes(t.textContent))`)), 'tags: “Mine” on yours, the pack name (Indian, Global, Basic) on pack foods');
  await click('[data-tab="meals"]'); await sleep(200);
  check(await ev(`document.querySelector('[data-tab="meals"]').getAttribute('aria-pressed') === 'true' && document.querySelector('#pick-body > :first-child').id === 'pick-quick'`), 'Meals: quick add still first (the fast path one tap away)');
  await click('[data-tab="recent"]'); await sleep(200);
  await setValue('#pick-search', 'roti'); await sleep(200);
  check(await ev(`[...document.querySelectorAll('#pick-body .pick-row')].every(r => r.dataset.pick.startsWith('r:')) && document.querySelectorAll('#pick-body .pick-row').length >= 1`), 'Recent with a search: only recent entries');
  await setValue('#pick-search', ''); await click('[data-tab="all"]'); await sleep(200);
  await ev(`document.querySelectorAll('#pick-foods .pick-add')[0].click(); true`); await sleep(400);
  await ev(`document.querySelectorAll('#pick-foods .pick-add')[0].click(); true`); await sleep(400);
  check(/^2 added, \d+ kcal$/.test(await text('#pick-sum')) && (await exists('#pick-undo')) && (await exists('#pick-done')) && (await exists('#pick-save')), `sticky footer: “${await text('#pick-sum')}”, Undo, Done, and “Save these 2 as a meal”`);
  await quiet();
  await shot('108-food-add-sheet');
  await click('#pick-undo'); await sleep(300); await click('#pick-undo'); await sleep(300);
  // Swipe down on the handle closes it; so does Escape.
  await ev(`(()=>{ const g = document.querySelector('dialog[open] .sheet-handle'); const r = g.getBoundingClientRect(); const o = { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: r.left + r.width / 2 };
    g.dispatchEvent(new PointerEvent('pointerdown', { ...o, clientY: r.top + 4 })); for (let y = 10; y <= 160; y += 30) g.dispatchEvent(new PointerEvent('pointermove', { ...o, clientY: r.top + y })); g.dispatchEvent(new PointerEvent('pointerup', { ...o, clientY: r.top + 160 })); return true; })()`);
  await sleep(500);
  check(!(await exists('dialog[open]')), 'a swipe down on the handle closes the add sheet');
  await click('#food-fab'); await sleep(500);
  await ev(`(()=>{ const g = document.querySelector('dialog[open] .sheet-handle'); const r = g.getBoundingClientRect(); const o = { bubbles: true, pointerId: 8, pointerType: 'touch', clientX: r.left + 10 };
    g.dispatchEvent(new PointerEvent('pointerdown', { ...o, clientY: r.top + 4 })); g.dispatchEvent(new PointerEvent('pointermove', { ...o, clientY: r.top + 30 })); g.dispatchEvent(new PointerEvent('pointerup', { ...o, clientY: r.top + 30 })); return true; })()`);
  await sleep(400);
  check(await exists('dialog[open].food-picker') && (await ev(`document.querySelector('dialog[open]').style.transform`)) === '', 'a short drag springs back (stays open)');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);
  check(!(await exists('dialog[open]')), 'Escape closes it');

  // ---- the week strip: an over-target day amber AND striped AND outlined ----
  await log(`const f = await import('./js/food.js'); await m.setDayEntries('2026-11-18', [f.quickEntry({ name: 'Feast', kcal: 2900, protein: 120, carbs: 300, fat: 120, servings: 1 })]); await m.setDayEntries('2026-11-19', [f.quickEntry({ name: 'Lunch', kcal: 1900, protein: 130, carbs: 200, fat: 60, servings: 1 })])`);
  await openFood();
  check(await ev(`(()=>{ const b = document.querySelector('[data-day="2026-11-18"] .food-strip-bar'); const cs = getComputedStyle(b); return b.classList.contains('over') && /repeating-linear-gradient/.test(cs.backgroundImage) && cs.boxShadow !== 'none'; })()`) && /over target/.test(await ev(`document.querySelector('[data-day="2026-11-18"]').getAttribute('aria-label')`)), 'over target: amber, striped and outlined, and said in words');
  check(!(await ev(`document.querySelector('[data-day="2026-11-19"] .food-strip-bar').classList.contains('over')`)), 'under target: a plain bar');
  check(/^Avg [\d,]+ kcal, [\d.]+ g protein, 3 days logged$/.test(await text('#food-strip-cap')), `caption: “${await text('#food-strip-cap')}”`);

  // ---- Progress → Food: Day / Week / Month; streak and bodyweight tiles; over-target bars; the macro split ----
  await ev(`import('./js/store.js').then(async (m) => { for (const [d, w] of [['2026-11-08', 83.1], ['2026-11-10', 82.9], ['2026-11-12', 82.7]]) await m.saveBodyEntry({ date: d, weight: w }); return true; })`);
  await go('#/progress/~food'); await sleep(700);
  await click('[data-range="week"]'); await sleep(500);
  check((await text('#fsum-streak .food-tile-v')) === '3 days' && /^−[\d.]+ (kg|lb)$/.test(await text('#fsum-weight .food-tile-v')) && !(await exists('#fwt-change')), `tiles: a 3-day streak and the weekly bodyweight change (${await text('#fsum-weight .food-tile-v')})`);
  check((await exists('[data-panel=kcal] .fc-bar.over')) && (await exists('#fc-key-over')) && (await ev(`document.querySelectorAll('[data-panel=kcal] .fc-bar.over').length`)) === 1, 'calories: the over-target day amber and striped, with “Over target” in the legend');
  await click('#food-charts .table-toggle'); await sleep(300);
  check(/2,900 kcal \(over\)/.test(await text('#food-chart-table')), 'the table says “(over)” too');
  await click('#food-charts .table-toggle'); await sleep(300);
  const pct = await ev(`[...document.querySelectorAll('#fd-list strong')].map(s => Number(s.textContent.replace('%', '')))`);
  check(pct.length === 3 && pct.reduce((a, b) => a + b, 0) === 100 && (await ev(`document.querySelectorAll('#food-donut .fd-seg').length`)) === 3 && J(await ev(`[...document.querySelectorAll('#fd-list li')].map(l => l.dataset.macro)`)) === J(['protein', 'carbs', 'fat']), `the macro split donut, with its percentages as text (${J(pct)})`);
  await click('#fd-list [data-macro="carbs"] .fd-item'); await sleep(150);
  check(/^Carbs: \d+% of calories, [\d.,]+ g a day$/.test(await text('#fd-readout')), `tap a part: “${await text('#fd-readout')}”`);
  await quiet();
  await shot('111-food-progress');
  await click('[data-range="day"]'); await sleep(500);
  check(/Today/.test(await text('#fsum-h')) && /kcal today/.test(await text('#fsum-kcal')) && (await ev(`document.querySelectorAll('#food-day-rows tbody tr').length`)) >= 2 && (await exists('#food-donut')), 'Day: today’s numbers, today by meal as a table, the split');
  await quiet();
  await shot('112-food-progress-day');
  await click('[data-range="week"]'); await sleep(300);
  for (const [width, mobile] of [[320, true], [412, true], [1200, false]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: mobile ? 780 : 900, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await go('#/progress/~food'); await sleep(600);
    const out = await ev(`[...document.querySelectorAll('main *')].filter(e => !e.closest('.seg-scroll')).filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).length`);
    check(out === 0 && (await ev('document.documentElement.scrollWidth <= innerWidth')), `${width} px Progress → Food with the donut: no horizontal scroll`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await log(`await m.setDayEntries('2026-11-18', []); await m.setDayEntries('2026-11-19', [])`);
  await setDay(saved);
}

// ---------------- 1.25.0: the visual pass (hero cards, card levels, the calm month, stat tiles, the review, charts, the current set, the nav) ----------------
{
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await ev(`import('./js/timer.js').then(t => { t.stopRest(); return true; })`);
  const small44 = (root) => ev(`[...document.querySelectorAll(${J(`${root} button, ${root} a[href], ${root} input, ${root} summary, ${root} select`)})].filter(b => b.offsetParent && getComputedStyle(b).visibility !== 'hidden' && b.getBoundingClientRect().height < 44 && !b.closest('.sr-only')).map(b => b.id || b.getAttribute('aria-label') || b.textContent.trim().slice(0, 30))`);
  const px = (sel, prop) => ev(`parseFloat(getComputedStyle(document.querySelector(${J(sel)}))[${J(prop)}])`);
  await go('#/plan'); await go('#/'); await sleep(900);
  // Card levels: the review is the hero (gradient, 24 px corners); other cards flat with a hairline and 16 px corners.
  check(await ev(`(()=>{ const hero = document.querySelector('.review-card'); const cs = getComputedStyle(hero); const std = getComputedStyle(document.querySelector('.cal-month'));
    return hero.classList.contains('hero') && /gradient/.test(cs.backgroundImage) && cs.borderTopLeftRadius === '24px' && std.backgroundImage === 'none' && std.borderTopLeftRadius === '16px' && /inset/.test(std.boxShadow); })()`), 'card levels: the review is the hero card (gradient, 24 px); standard cards flat with a hairline (16 px)');
  check((await ev(`document.querySelectorAll('.view .card.hero').length`)) === 1, 'one hero card on the screen');
  const lead = await ev(`(()=>{ const n = document.querySelector('.review .review-item:first-child .num'); const cs = getComputedStyle(n); return [parseFloat(cs.fontSize), Number(cs.fontWeight), parseFloat(cs.letterSpacing)]; })()`);
  check(lead[0] >= 40 && lead[0] <= 48 && lead[1] >= 600 && lead[1] < 700 && lead[2] < 0, `the hero number: ${lead[0]} px, semibold, tight tracking`);
  // The week strip: today dominant (the strongest fill, the tallest pill), the other days quieter.
  check(await ev(`(()=>{ const t = document.querySelector('.wd.today'); const others = [...document.querySelectorAll('.wd:not(.today)')]; const th = t.getBoundingClientRect().height;
    return others.every(o => o.getBoundingClientRect().height < th) && getComputedStyle(t).backgroundColor !== getComputedStyle(others[0]).backgroundColor; })()`), 'week strip: today is the tallest pill, in the session colour');
  // The month: one small dot a day, no icons; the type's name only under today; every day still says it in full.
  // Five separate checks, each with its numbers. The expected dots come from the days that have a plan in the data.
  const mg = await ev(`Promise.all([import('./js/store.js'), import('./js/plan.js'), import('./js/dates.js')]).then(([m, p, d]) => {
    const today = d.todayISO();
    const days = [...document.querySelectorAll('.cal-day:not(.out)')];
    const statusOf = (a) => { const iso = a.getAttribute('href').slice('#/day/'.length); const ses = m.getSession(iso); return p.dayStatus(iso, ses && !m.isEmpty(ses) ? ses : null, m.state.schedule, today).state; };
    const planned = days.filter((a) => statusOf(a) !== 'none');
    const per = days.map((a) => a.querySelectorAll('.plate').length);
    const shownLabels = days.filter((a) => { const l = a.querySelector('.plate-label'); return l && l.getClientRects().length; });
    const icons = days.flatMap((a) => [...a.querySelectorAll('svg, .cal-cardio, .cal-body, .icon')]).filter((e) => e.getClientRects().length && e.getBoundingClientRect().width > 0);
    const todayCell = days.find((a) => a.classList.contains('today'));
    return {
      days: days.length, expected: planned.length, found: per.reduce((n, x) => n + x, 0),
      maxPerDay: Math.max(0, ...per), plannedNoDot: planned.filter((a) => !a.querySelector('.plate')).length, unplannedDot: days.filter((a) => !planned.includes(a) && a.querySelector('.plate')).length,
      icons: icons.length, iconKinds: [...new Set(icons.map((e) => e.getAttribute('class')))].slice(0, 4), maxDot: Math.max(0, ...days.flatMap((a) => [...a.querySelectorAll('.plate')].map((x) => Math.round(x.getBoundingClientRect().width * 10) / 10))),
      labels: shownLabels.length, labelOnToday: shownLabels.every((a) => a.classList.contains('today')), todayPlanned: !!todayCell && planned.includes(todayCell), todayState: todayCell ? statusOf(todayCell) : null,
      ariaMissing: days.filter((a) => (a.getAttribute('aria-label') ?? '').length < 10).length,
    };
  })`);
  check(mg.found === mg.expected, `month grid: dots found ${mg.found}, expected ${mg.expected} (the days with a plan, of ${mg.days})`);
  check(mg.maxPerDay <= 1 && mg.plannedNoDot === 0 && mg.unplannedDot === 0, `month grid: dots per day at most ${mg.maxPerDay}; planned days without a dot ${mg.plannedNoDot}; unplanned days with one ${mg.unplannedDot}`);
  check(mg.icons === 0 && mg.maxDot <= 8.5, `month grid: icons drawn in the cells ${mg.icons}${mg.icons ? ` (${J(mg.iconKinds)})` : ''}; largest dot ${mg.maxDot} px`);
  check(mg.labels === (mg.todayPlanned ? 1 : 0) && mg.labelOnToday, `month grid: names shown ${mg.labels} (today ${mg.todayState}${mg.todayPlanned ? ', planned: its name only' : ', nothing planned: none'})`);
  check(mg.ariaMissing === 0, `month grid: days missing their full aria-label ${mg.ariaMissing} of ${mg.days}`);
  check(await ev(`(()=>{ const s = (sel) => getComputedStyle(document.querySelector(sel)); const done = document.querySelector('.cal-day.s-done .plate'); const pl = document.querySelector('.cal-day.s-planned .plate');
    return getComputedStyle(done).backgroundColor !== 'rgba(0, 0, 0, 0)' && (!pl || /inset/.test(getComputedStyle(pl).boxShadow)); })()`), 'the dot’s shape is the state (filled done, ring planned), not colour alone');
  // Stat tiles: one row; each with a chip (a ring for consistency, a flame for the streak), value, label; deltas say an arrow and a number.
  check(await ev(`(()=>{ const t = [...document.querySelectorAll('.month-stats .stat-tile')]; const top = t.map(x => Math.round(x.getBoundingClientRect().top));
    return t.length === 3 && new Set(top).size === 1 && t.every(x => x.querySelector('.tile-chip')) && !!t[1].querySelector('.ring-chip svg') && !!t[2].querySelector('.flame-chip')
      && [...document.querySelectorAll('.month-stats .delta-chip')].every(c => c.querySelector('svg') && /\\d/.test(c.textContent) && c.getAttribute('aria-label')); })()`), 'stat tiles: one row; chip, ring and flame; every delta an arrow plus a number (and words for screen readers)');
  check(await ev(`[...document.querySelectorAll('.month-stats .stat-tile')].every(t => { const r = t.getBoundingClientRect(); const used = [...t.children].reduce((n, c) => n + c.getBoundingClientRect().height, 0); return used / r.height > 0.5; })`), 'no stat tile is mostly empty');
  // The review: segmented week, the lead figure, tiles (sessions ring, PRs, bodyweight), the insight below the stats, tidy PR rows.
  check(J(await ev(`[...document.querySelectorAll('.review-seg .seg-btn')].map(b => b.textContent)`)) === J(['This week', 'Last week']), 'the review: This week / Last week');
  check(await ev(`(()=>{ const stats = document.querySelector('.review').getBoundingClientRect(); const head = document.querySelector('.review-headline'); return !head || head.getBoundingClientRect().top >= stats.bottom; })()`), 'the insight sits below the stats (never on their labels)');
  check(await ev(`(()=>{ const items = [...document.querySelectorAll('.review .review-item')]; for (const it of items) { const kids = [...it.children].map(c => c.getBoundingClientRect()); for (let i = 1; i < kids.length; i++) if (kids[i].top < kids[i - 1].bottom - 1) return false; } return true; })()`), 'no text collides inside the review stats');
  check(await exists('.review [data-stat="sessions"] .review-ring svg') && (await exists('.review [data-stat="prs"] .trophy-chip')), 'sessions as a ring, PRs with a trophy chip');
  const prs = await ev(`[...document.querySelectorAll('#review-prs .pr-row')].map(r => [r.querySelector('.pr-row-name').textContent, r.querySelector('.pr-row-val').textContent, r.querySelector('.pr-delta').textContent])`);
  check(prs.length >= 1 && prs.length <= 3 && prs.every(([n, v, d]) => n && /(est\. 1RM|reps)$/.test(v) && /^\+[\d.]+$/.test(d)), `PR rows: name, “… est. 1RM”, “+…” (${J(prs[0])})`);
  if (await exists('#review-more')) {
    const total = Number((await text('#review-more')).match(/\d+/)[0]);
    await click('#review-more'); await sleep(200);
    check((await ev(`document.querySelectorAll('#review-prs .pr-row').length`)) === total && (await ev(`document.querySelector('#review-more').getAttribute('aria-expanded')`)) === 'true', `See all: all ${total}`);
    await click('#review-more'); await sleep(200);
  }
  // Count-up: the hero number's text is its real value from the first frame (the moving figure is drawn by CSS).
  check(/^[\d,.]+ (kg|lb)$|^\d+ of \d+$|^[±+−][\d.,]+ /.test(await text('.review .review-item:first-child .num')), `the hero number’s text is final at once (“${await text('.review .review-item:first-child .num')}”)`);
  // The bottom nav: a raised, semi-opaque bar with a hairline; the active tab in a clear pill.
  check(await ev(`(()=>{ const bar = getComputedStyle(document.querySelector('.tabbar')); const on = getComputedStyle(document.querySelector('.tabbar a[aria-current="page"] .tab-pill')); const off = getComputedStyle(document.querySelector('.tabbar a:not([aria-current]) .tab-pill'));
    return /inset|0px -1px/.test(bar.boxShadow) && (/blur/.test(bar.backdropFilter || bar.webkitBackdropFilter || '') || /rgba/.test(bar.backgroundColor)) && on.backgroundColor !== off.backgroundColor && parseFloat(on.width) >= 60; })()`), 'nav: semi-opaque, blurred, a top hairline; the active tab in a pill');
  for (const width of [320, 360, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await go('#/plan'); await go('#/'); await sleep(600);
    const sm = await small44('.cal-view');
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !(await overflowing()).length && !sm.length, `${width} px Calendar: no sideways scroll, controls ≥ 44 px${sm.length ? ` (${J(sm)})` : ''}`);
    check(await ev(`[...document.querySelectorAll('.month-stats .stat-tile, .review .review-item')].every(t => [...t.querySelectorAll('*')].every(e => e.getBoundingClientRect().right <= t.getBoundingClientRect().right + 1))`), `${width} px: nothing spills out of a tile`);
    await ev(`document.querySelector('.review-card').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); true`); await sleep(200);
    await shot(`113-ui-review-${width}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await ev('window.scrollTo(0, 0); true');
  await shot('114-ui-calendar');
  // Progress: the summary as the hero card; 1W / 1M / 3M / All; the area has a gradient; a dashed, recessive grid.
  // An exercise with at least 3 sessions, so there is a line chart to look at.
  const key3 = await ev(`Promise.all([import('./js/store.js'), import('./js/stats.js'), import('./js/dates.js')]).then(([m, st, d]) => [...st.exerciseUsage(m.allSessions(), d.todayISO()).values()].sort((a, b) => b.count - a.count)[0]?.key ?? '')`);
  await go(`#/progress/${encodeURIComponent(key3)}`); await sleep(900);
  check(await exists('.progress-hero.hero') && (await px('.progress-hero .stat:first-child .stat-v', 'fontSize')) >= 40, 'Progress: the summary is the hero card with a big number');
  check(J(await ev(`[...document.querySelectorAll('[aria-label="Time range"] .seg-btn')].map(b => b.textContent)`)) === J(['1W', '1M', '3M', 'All']), 'chart range: 1W, 1M, 3M, All');
  await ev(`[...document.querySelectorAll('[aria-label="Time range"] .seg-btn')].find(b => b.textContent === 'All').click(); true`); await sleep(500);
  check(await ev(`(()=>{ const a = document.querySelector('.chart .area'); const g = document.querySelector('.chart .grid'); return !!a && /url\\(/.test(a.style.fill) && !!document.querySelector(a.style.fill.match(/#[\\w-]+/)[0] + ' stop') && getComputedStyle(g).strokeDasharray !== 'none'; })()`), 'the area under the line is a gradient; the grid is dashed and faint');
  await shot('115-ui-progress');
  for (const width of [320, 412]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 780, deviceScaleFactor: 2, mobile: true });
    await go('#/plan'); await go('#/progress'); await sleep(700);
    check((await ev('document.documentElement.scrollWidth <= innerWidth')) && !(await small44('.progress-hero')).length, `${width} px Progress hero: fits, controls ≥ 44 px`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  // The weekly bars (Consistency): the current week highlighted, the others muted, rounded ends.
  await go('#/progress/~consistency'); await sleep(800);
  if (await exists('.chart .bar-done')) check(await ev(`(()=>{ const b = [...document.querySelectorAll('.chart .bar-done')]; return b.at(-1).classList.contains('current') && b.slice(0, -1).every(x => x.classList.contains('muted')) && Number(b.at(-1).getAttribute('rx')) > 2; })()`), 'weekly bars: the latest week highlighted, the rest muted, rounded ends');
  // The workout: the current set highlighted (and said for screen readers); it moves on when ticked.
  await go(`#/day/${TODAY}`); await sleep(700);
  const curOf = () => ev(`(()=>{ const c = document.querySelectorAll('.set-row.current'); return c.length === 1 ? [c[0].closest('.ex').dataset.exid, [...c[0].parentElement.children].indexOf(c[0]), c[0].getAttribute('aria-current')] : c.length; })()`);
  const curState = () => ev(`(()=>{ const r = document.querySelector('.set-row.current'); const w = document.querySelector('.warmup-tick');
    return { warmupTicked: w ? w.getAttribute('aria-checked') === 'true' : null, enabled: r ? !r.querySelector('.tick').disabled : null, at: r ? [...r.parentElement.children].indexOf(r) : null,
      weight: r?.querySelector('[data-fkey$=":w"]')?.value ?? null, reps: r?.querySelector('[data-fkey$=":r"]')?.value ?? null, tickKey: r?.querySelector('.tick').dataset.fkey ?? null }; })()`);
  const c1 = await curOf();
  // Today's sets wait for the warm-up tick: tick it first (and untick it after), the way a user would.
  const warm = await ev(`(()=>{ const t = document.querySelector('.warmup-tick'); if (t && t.getAttribute('aria-checked') !== 'true') { t.click(); return true; } return false; })()`);
  await sleep(500);
  if (Array.isArray(c1)) {
    check(c1[2] === 'step' && (await ev(`/inset/.test(getComputedStyle(document.querySelector('.set-row.current')).boxShadow)`)), `the current set is outlined and marked (aria-current=step) (${J(c1)})`);
    // A set with no weight or reps can't be ticked (the app asks for them): type them first, as a user would.
    let before = await curState();
    if (!before.weight) await typeInto('.set-row.current [data-fkey$=":w"]', '20');
    if (!before.reps) await typeInto('.set-row.current [data-fkey$=":r"]', '8');
    await sleep(200);
    before = await curState();
    const errs0 = consoleErrors.length;
    console.log(`INFO  before the tick: ${J(before)}`);
    await ev(`document.querySelector('.set-row.current .tick').click(); true`); await sleep(500);
    const after = await ev(`(()=>{ const t = document.querySelector(${J(`[data-fkey="${before.tickKey}"]`)}); const r = document.querySelector('.set-row.current');
      return { checked: t ? t.getAttribute('aria-pressed') : null, at: r ? [r.closest('.ex').dataset.exid, [...r.parentElement.children].indexOf(r)] : null, toast: [...document.querySelectorAll('#toasts .toast')].filter(x => !x.hidden).map(x => x.textContent).join(' | ') }; })()`);
    console.log(`INFO  after the tick: ${J({ ...after, consoleErrors: consoleErrors.slice(errs0) })}`);
    await ev(`import('./js/timer.js').then(t => { t.stopRest(); return true; })`);
    const c2 = await curOf();
    check(Array.isArray(c2) && J(c2) !== J(c1), `ticked: the highlight moves to the next set (${J(c1)} → ${J(c2)})`);
    if (after.checked === 'true') { await ev(`document.querySelector(${J(`[data-fkey="${before.tickKey}"]`)})?.click(); true`); await sleep(400); }
    await ev(`import('./js/timer.js').then(t => { t.stopRest(); return true; })`);
  } else check(c1 === 0, 'no set left today: nothing highlighted');
  if (warm) { await ev(`document.querySelector('.warmup-tick')?.click(); true`); await sleep(400); }
  // Reduced motion: no count-up.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: THEME }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await go('#/progress'); await sleep(50);
  check(!(await exists('.counting')), 'reduced motion: no count-up');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: THEME }] });
}

// ---------------- home-screen icon (a preview page: the real launcher draws the installed icon) ----------------
// The app's service worker answers every navigation with the app shell, so bypass it for this page.
await go('#/');
await send('Network.setBypassServiceWorker', { bypass: true });
await send('Page.navigate', { url: `${BASE}tests/browser/home-screen.html` });
await sleep(800);
check(await ev(`document.title === 'VANE home-screen preview' && document.querySelectorAll('.app.vane img').length === 5 && [...document.images].every(i => i.complete && i.naturalWidth > 0)`), 'home-screen preview: all five VANE icons load');
check(await ev(`(()=>{const l=[...document.querySelectorAll('.app.vane .label')]; return l.length === 5 && l.every(x => x.textContent==='VANE' && x.scrollWidth <= x.clientWidth)})()`), 'home-screen label "VANE" fits without truncation');
await shot('28-home-icon');
await send('Network.setBypassServiceWorker', { bypass: false });
await send('Page.navigate', { url: BASE });
await sleep(1500);

check(consoleErrors.length === 0, `no console errors${consoleErrors.length ? `: ${consoleErrors.join(' | ')}` : ''}`);
console.log(`\n${failures ? `${failures} FAILED` : 'ALL PASSED'}  (screenshots: ${OUT})`);
finish(failures ? 1 : 0);
