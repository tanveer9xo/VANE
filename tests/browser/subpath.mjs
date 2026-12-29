// GitHub Pages check: the deployable site (tools/build-site.mjs) served under a sub-path, /VANE/, the way
// https://<user>.github.io/VANE/ serves it. Headless Chrome over the DevTools protocol, no dependencies.
//   node tests/browser/subpath.mjs      (npm run test:subpath)    CHROME=/path/to/chrome to override
// Checks: nothing loads from outside /VANE/, the service worker registers with scope /VANE/ and precaches
// every asset there, the manifest resolves under /VANE/ and passes Chrome's install criteria, and the app
// (fonts, icons and the exercise library included) works offline after the first visit.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '../../tools/build-site.mjs';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CDP = 9337;
const HTTP = 8767;
const BASE = `http://127.0.0.1:${HTTP}/VANE/`;
const WORK = mkdtempSync(join(tmpdir(), 'vane-subpath-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { assets } = buildSite(join(WORK, 'www', 'VANE'));
const server = spawn('python3', ['-m', 'http.server', String(HTTP), '--bind', '127.0.0.1'], { cwd: join(WORK, 'www'), stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${join(WORK, 'profile')}`,
  '--no-first-run', '--no-default-browser-check', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeLog = ''; // Chrome's own errors, shown if it never starts
chrome.stderr.on('data', (d) => { chromeLog = (chromeLog + d).slice(-2000); });

let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const finish = (code) => {
  try { chrome.kill(); } catch { /* */ }
  try { server.kill(); } catch { /* */ }
  setTimeout(() => { try { rmSync(WORK, { recursive: true, force: true }); } catch { /* */ } process.exit(code); }, 300);
};
process.on('unhandledRejection', (e) => { console.error('ERROR', e); finish(2); });
setTimeout(() => { console.error('ERROR timed out after 3 minutes'); finish(3); }, 180000).unref();

let target;
// A cold runner can take a while to start Chrome the first time (1.17.0 CI timed out at 15 s): allow 45 s.
for (let i = 0; i < 225 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ }
  if (!target) await sleep(200);
}
if (!target) throw new Error(`Chrome did not start within 45 s${chromeLog ? `:\n${chromeLog}` : ''}`);
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
const requests = [];
const failed = [];
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); }
  else if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) failed.push(`${m.params.response.status} ${m.params.response.url}`);
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });

// ---- first visit under /VANE/ ----
await send('Page.navigate', { url: BASE });
await sleep(2500);
check((await ev('location.pathname')) === '/VANE/' && !!(await ev(`document.querySelector('main h1')?.textContent`)), `the app renders at /VANE/ (“${await ev(`document.querySelector('main h1')?.textContent`)}”)`);
const scope = await ev(`navigator.serviceWorker.ready.then((r) => r.scope)`);
check(scope === BASE, `service worker registered with scope ${scope}`);
await ev(`new Promise((ok) => { const s = navigator.serviceWorker.controller; if (s) ok(true); else navigator.serviceWorker.addEventListener('controllerchange', () => ok(true)); setTimeout(() => ok(false), 5000); })`);
const cached = await ev(`caches.keys().then(async (keys) => { const c = await caches.open(keys.find((k) => k.startsWith('workout-tracker-'))); return { name: keys.join(','), urls: (await c.keys()).map((r) => r.url) }; })`);
const version = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8').match(/VERSION = '([^']+)'/)[1];
check(cached.name.includes(version), `cache is named for this version (${cached.name})`);
check(cached.urls.length === assets.length + 1 && cached.urls.every((u) => u.startsWith(BASE)), `all ${assets.length + 1} precached files are under /VANE/ (${cached.urls.filter((u) => !u.startsWith(BASE)).join(', ') || 'none outside'})`);
check(failed.length === 0, `no failed requests${failed.length ? `: ${failed.slice(0, 3).join(', ')}` : ''}`);
const outside = requests.filter((u) => /^https?:/.test(u) && !u.startsWith(BASE));
check(outside.length === 0, `nothing loads from outside /VANE/${outside.length ? `: ${outside.slice(0, 3).join(', ')}` : ''}`);

// ---- manifest + install criteria (Chrome's own checks) ----
const man = await send('Page.getAppManifest');
check(man.url === `${BASE}manifest.webmanifest` && (man.errors ?? []).length === 0, `manifest at ${man.url}, ${(man.errors ?? []).length} parse errors`);
const data = JSON.parse(man.data);
const abs = (u) => new URL(u, man.url).href;
check(abs(data.start_url) === BASE && abs(data.scope) === BASE && abs(data.id) === BASE, `start_url, scope and id resolve to ${BASE}`);
check(data.icons.every((i) => abs(i.src).startsWith(`${BASE}icons/`)) && data.icons.some((i) => i.sizes === '192x192') && data.icons.some((i) => i.sizes === '512x512'), 'icons resolve under /VANE/icons/ (192 and 512 present)');
const iconOk = await ev(`Promise.all(${JSON.stringify(data.icons.map((i) => i.src))}.map((s) => fetch(s).then((r) => r.ok && r.headers.get('content-type').startsWith('image/')))).then((a) => a.every(Boolean))`);
check(iconOk, 'every manifest icon loads as an image');
const inst = await send('Page.getInstallabilityErrors');
check((inst.installabilityErrors ?? []).length === 0, `Chrome's install criteria pass${(inst.installabilityErrors ?? []).length ? `: ${JSON.stringify(inst.installabilityErrors)}` : ''}`);

// ---- offline ----
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await send('Page.navigate', { url: `${BASE}#/welcome/1` });
await sleep(2500);
check(!!(await ev(`document.querySelector('.onboard-view h1')?.textContent`)), 'offline: the app opens from the cache');
check(await ev(`document.fonts.ready.then(() => document.fonts.check('700 16px "Plus Jakarta Sans"'))`), 'offline: the font loads');
check(await ev(`fetch('data/exercises.json').then((r) => r.json()).then((l) => l.length > 800)`), 'offline: the exercise library loads');
check(await ev(`fetch('icons/icon-192.png').then((r) => r.ok)`), 'offline: icons load');
// Skip through the first run and use the app offline: plan a day, open it.
for (let i = 0; i < 5; i++) { await ev(`document.querySelector('.ob-skip').click(); true`); await sleep(400); }
check(!!(await ev(`document.querySelector('.cal-grid .cal-day')`)), 'offline: the calendar works after the first run');
await ev(`location.hash = '#/plan'; true`);
await sleep(500);
check((await ev(`document.querySelector('main h1')?.textContent`)) === 'Planner', 'offline: deep links work (#/plan)');
// 1.22: the food log's screens, offline and under /VANE/ (its files are in the precache list like every other).
await ev(`import('./js/store.js').then(async (m) => { await m.saveFoodSettings({ enabled: true }); location.hash = '#/food/2026-11-20'; return true; })`);
await sleep(600);
check((await ev(`document.querySelector('main h1')?.textContent`)) === 'Food' && !!(await ev(`document.querySelector('#food-fab')`)), 'offline: the Food screen opens (#/food/…)');
// 1.23: the picker and its starter foods work offline (they ship in the app's own files).
await ev(`document.querySelector('.food-sec-empty').click(); true`);
await sleep(500);
check((await ev(`document.querySelectorAll('#pick-foods .pick-row').length`)) >= 40, 'offline: the picker opens with the starter foods');
await ev(`document.querySelector('[data-pick-add="f:s-egg"]').click(); true`);
await sleep(400);
check(/1 added/.test(await ev(`document.querySelector('#pick-sum')?.textContent ?? ''`)), 'offline: one tap adds a food');
// 1.24: the food packs load offline from the cache, under /VANE/, and search finds them.
check(await ev(`fetch('data/foods/basic.json').then((r) => r.json()).then((p) => p.rows.length > 550)`), 'offline: the Basic ingredients pack loads (data/foods/basic.json)');
await ev(`(()=>{ const s = document.querySelector('#pick-search'); s.value = 'palak paneer'; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
await sleep(300);
const offlinePack = await ev(`import('./js/store.js').then(async (m) => { const c = await m.loadPacks(); return [c.counts.indian, c.counts.global, c.counts.basic, [...document.querySelectorAll('#pick-body .pick-row .pick-title')].map((t) => t.textContent)]; })`);
check(offlinePack[0] > 100 && offlinePack[1] > 70 && offlinePack[2] > 550, `offline under /VANE/: all three packs load (${offlinePack.slice(0, 3).join(', ')})`);
await ev(`(()=>{ const s = document.querySelector('#pick-search'); s.value = 'palak'; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
await sleep(300);
const offlineRows = await ev(`[...document.querySelectorAll('#pick-body .pick-row')].map((r) => [r.querySelector('.pick-title').textContent, r.querySelector('.pick-pack')?.textContent ?? ''])`);
check(offlineRows.some(([n, p]) => p === 'Indian' && /Palak paneer/.test(n)) && offlineRows.some(([n, p]) => p === 'Basic' && /Spinach/.test(n)), `offline under /VANE/: pack search works (${offlineRows.slice(0, 3).map((r) => r[0]).join(', ')})`);
await ev(`document.querySelector('#pick-done').click(); true`);
await sleep(400);
await ev(`location.hash = '#/progress/~food'; true`);
await sleep(600);
check(!!(await ev(`document.querySelector('#food-progress')`)) && !!(await ev(`document.querySelector('#food-chart, #food-charts-empty')`)), 'offline: Progress → Food opens (its charts, or the empty state when nothing is in the last 7 days)');
await ev(`location.hash = '#/settings/food'; true`);
await sleep(500);
check((await ev(`document.querySelector('main h1')?.textContent`)) === 'Food log', 'offline: Settings → Food log opens');
check(errors.length === 0, `no script errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);

console.log(`\n${failures ? `${failures} FAILED` : 'ALL PASSED'}  (served at ${BASE})`);
finish(failures ? 1 : 0);
