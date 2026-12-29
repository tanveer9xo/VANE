// Settings tab: stats summary, backup (JSON + CSV), preferences, app.
import { h, icon, toast, dialog, confirmDialog, brandMark } from '../ui.js';
import { APP_NAME } from '../brand.js';
import * as store from '../store.js';
import { APP_VERSION, SCHEMA_VERSION, isTrainingType } from '../model.js';
import { weekStats, fmtInt, fmtNum } from '../stats.js';
import { todayISO, toISODate, relativeDay, startOfWeek, formatShort } from '../dates.js';
import {
  installState, installButton, storageInfo, requestPersistence, checkForUpdate,
} from '../pwa.js';
import { isCompleted, weekProgress } from '../plan.js';
import { sessionsToCSV, csvToBackup } from '../csv.js';
import { checkFileSize, parseBackupText } from '../importguard.js';
import { GROUPS } from '../muscles.js';
import { wakeLockSupported } from '../wakelock.js';
import { applyAppearance, savedAppearance } from '../theme.js';
import { STEP_CHOICES, shownVolume, wUnit, lUnit, fmtD, dUnit } from '../units.js';
import { REST_DEFAULTS, restSettings, parseRestInput, savedRestText } from '../rest.js';
import { exName } from '../library.js';
import { formatClock } from '../timer.js';
import { cardioTotals } from '../cardio.js';
import { GOALS } from '../profile.js';
import { nutritionSummary } from './nutrition.js';
import { foodSummary } from './food.js';

export function renderSettings(root, section) {
  const view = h('div', { class: 'view settings-view' });
  root.append(view);
  // Re-run the route so the router's cleanup/teardown stays consistent.
  const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const offInstall = () => {}; // install changes redraw this screen from js/app.js

  const today = todayISO();
  const list = store.allSessions();
  const logged = list.filter((s) => s.date <= today && isCompleted(s)).length;
  const planned = list.filter((s) => s.date > today && isTrainingType(s.type)).length;
  const { thisWeek, lastWeek } = weekStats(list, today, store.state.settings.weekStartsOn, isCompleted);
  // Distance only from entries that have one (entered, or worked out from Time + Speed).
  const cardioWeek = cardioTotals(list, startOfWeek(today, store.state.settings.weekStartsOn), today);
  const wk = weekProgress((d) => store.getSession(d), store.state.schedule, today, store.state.settings.weekStartsOn);
  const stat = (label, value, sub) => h('div', { class: 'stat' }, h('dt', {}, label), h('dd', { class: 'num stat-v' }, value), sub ? h('dd', { class: 'stat-sub' }, sub) : null);

  // ---- stats ----
  const stats = h('section', { class: 'card', 'aria-labelledby': 'stats-h' },
    h('h2', { id: 'stats-h' }, 'Stats'),
    h('dl', { class: 'stat-row' },
      stat('Workouts', String(logged), planned ? `${planned} planned ahead` : 'all time'),
      stat('This week', `${wk.completed} of ${wk.planned}`, 'done of planned'),
      stat('Volume this week', `${fmtInt(shownVolume(thisWeek.volume))} ${wUnit()}`, `${thisWeek.sets} sets`),
      stat('Cardio this week', `${fmtNum(thisWeek.cardioMinutes, 1)} min`, cardioWeek.withDistance ? `${fmtD(cardioWeek.distanceKm, 1)} ${dUnit()} logged` : 'finished entries')),
    h('p', { class: 'fine' },
      `Last week: ${lastWeek.sessions} workout${lastWeek.sessions === 1 ? '' : 's'}, ${fmtInt(shownVolume(lastWeek.volume))} ${wUnit()}, ${fmtNum(lastWeek.cardioMinutes, 1)} min of cardio. Volume is weight × reps over ticked working sets.`));

  // ---- appearance ----
  const appearance = h('section', { class: 'card', 'aria-labelledby': 'look-h' },
    h('h2', { id: 'look-h' }, 'Appearance'),
    h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': 'Appearance' },
      [['system', 'System', 'appearance'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']].map(([id, label, ic]) => h('button', {
        class: 'seg-btn', 'aria-pressed': String(savedAppearance() === id), dataset: { appearance: id },
        onclick: async (e) => {
          applyAppearance(id);
          e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.appearance === id)));
          await store.saveSettings({ appearance: id });
        },
      }, icon(ic), label))),
    h('p', { class: 'fine' }, 'System follows your phone’s light or dark mode. Saved on this phone.'));

  // ---- storage protection (shown in Backup) ----
  const storageLine = h('p', { class: 'storage-line', id: 'storage-line' }, 'Storage protected: checking…');
  const storageNote = h('p', { class: 'fine' });
  const persistBtn = h('button', {
    class: 'btn block', hidden: true, id: 'persist-btn',
    onclick: async () => {
      const ok = await requestPersistence();
      toast(ok ? 'Storage is now protected.' : 'The browser said no. Installing VANE usually helps; keep backups either way.');
      refreshStorage();
    },
  }, 'Ask the browser to protect it');
  async function refreshStorage() {
    const info = await storageInfo();
    const used = info.estimate ? ` VANE uses ${Math.max(1, Math.round(info.estimate.usage / 1024))} KB.` : '';
    const yes = info.supported && info.persisted;
    storageLine.replaceChildren('Storage protected: ', h('strong', {}, yes ? 'Yes' : 'Not guaranteed'));
    storageNote.textContent = yes
      ? `The browser won’t clear VANE’s data to free up space.${used}`
      : `${info.supported ? 'The browser could clear VANE’s data if the phone runs very low on space.' : 'This browser can’t promise to keep data when space runs low.'} Installing VANE and keeping backups protects you.${used}`;
    persistBtn.hidden = !info.supported || info.persisted;
  }
  refreshStorage();

  // ---- backup ----
  const lastIso = store.state.lastExportAt ? toISODate(new Date(store.state.lastExportAt)) : null;
  const lastExport = lastIso ? `${formatShort(lastIso, today)} (${relativeDay(lastIso, today).toLowerCase()})` : 'never';
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json,text/csv,.csv', class: 'sr-only', id: 'import-file', onchange: onImportFile });
  const canShareFiles = typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] });

  const backup = h('section', { class: 'card', id: 'backup', 'aria-labelledby': 'backup-h' },
    h('h2', { id: 'backup-h' }, 'Backup'),
    h('p', { class: 'fine' }, 'Your data lives only on this phone. Export a backup now and then, for example to Files, Drive or email.'),
    h('p', { class: 'last-backup', id: 'last-backup' }, 'Last backup: ', h('strong', {}, lastExport)),
    h('p', { class: 'fine' }, 'If it’s been a week, the Calendar reminds you.'),
    storageLine, storageNote, persistBtn,
    h('div', { class: 'stack' },
      h('button', { class: 'btn primary block', onclick: download }, icon('download'), 'Export backup (JSON)'),
      canShareFiles ? h('button', { class: 'btn block', onclick: share }, icon('share'), 'Share backup') : null,
      h('button', { class: 'btn block', onclick: downloadCSV }, icon('table'), 'Export sets as CSV'),
      h('label', { class: 'btn block', for: 'import-file' }, icon('upload'), 'Import a backup'),
      fileInput),
    h('p', { class: 'fine' }, 'The JSON backup restores everything. The CSV has one row per set, plus your custom exercises and muscle tags; it can be imported too (sessions, rest days, skip reasons and exercises).'));

  // ---- preferences ----
  const switchRow = (id, label, sub, checked, onchange, disabled = false) => h('div', { class: 'field-row' },
    h('label', { for: id }, label, sub ? h('small', {}, sub) : null),
    h('input', { id, type: 'checkbox', class: 'switch', checked, disabled, onchange }));
  const prefs = h('section', { class: 'card', 'aria-labelledby': 'prefs-h' },
    h('h2', { id: 'prefs-h' }, 'Preferences'),
    h('div', { class: 'field-row' },
      h('label', { for: 'week-start' }, 'Week starts on'),
      h('select', {
        id: 'week-start', value: String(store.state.settings.weekStartsOn),
        onchange: async (e) => { await store.saveSettings({ weekStartsOn: Number(e.target.value) }); rerender(); },
      }, h('option', { value: '1' }, 'Monday'), h('option', { value: '0' }, 'Sunday'))),
    h('div', { class: 'field-row' },
      h('label', { for: 'weight-step' }, 'Weight step', h('small', {}, 'for the − and + buttons')),
      h('select', {
        id: 'weight-step', value: String(store.state.settings.weightStep),
        onchange: async (e) => { await store.saveSettings({ weightStep: Number(e.target.value) }); },
      }, (() => {
        // The choices for your units; a step from the other unit (or an older custom one) stays selectable.
        const list = [...STEP_CHOICES[store.state.profile.units]];
        if (!list.some((c) => Math.abs(c.kg - store.state.settings.weightStep) < 1e-3)) list.push({ kg: store.state.settings.weightStep, label: `${store.state.settings.weightStep} kg` });
        return list.map((c) => h('option', { value: String(c.kg) }, c.label));
      })())),
    h('div', { class: 'field-row' },
      h('label', { for: 'weekly-min' }, 'Minimum sessions per week', h('small', {}, 'blank = your planned sessions')),
      h('input', {
        id: 'weekly-min', class: 'num-input', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'plan',
        value: store.state.settings.weeklyMin ?? '',
        onchange: async (e) => {
          const raw = e.target.value.trim();
          const n = /^\d{1,2}$/.test(raw) ? Number(raw) : null;
          if (raw && (n == null || n < 1 || n > 14)) { toast('Enter 1 to 14, or leave blank.'); e.target.value = store.state.settings.weeklyMin ?? ''; return; }
          await store.saveSettings({ weeklyMin: n });
          e.target.value = n ?? '';
        },
      })),
    switchRow('keep-awake-pref', 'Keep screen awake',
      wakeLockSupported() ? 'While today’s workout is open' : 'Not supported in this browser',
      !!store.state.settings.keepAwake,
      async (e) => { await store.saveSettings({ keepAwake: e.target.checked }); },
      !wakeLockSupported()),
    h('p', { class: 'fine' }, 'Enter 0 for bodyweight sets. Rest lengths are under Rest timer; sound, vibration and auto-start are on the Timer tab.'));

  // ---- units (1.19): weights and body measurements separately; display only, data stays in kg and cm ----
  const unitSeg = (id, label, sub, values, current, pick) => h('div', { class: 'field-row unit-row' },
    h('span', { class: 'unit-row-label', id: `${id}-l` }, label, sub ? h('small', {}, sub) : null),
    h('div', { class: 'seg', role: 'group', 'aria-labelledby': `${id}-l`, id }, values.map((v) => h('button', {
      class: 'seg-btn', type: 'button', 'aria-pressed': String(v === current), dataset: { unit: v },
      onclick: async () => { if (v !== current) { await pick(v); rerender(); } },
    }, v))));
  const unitsCard = h('section', { class: 'card', id: 'units', 'aria-labelledby': 'units-h' },
    h('h2', { id: 'units-h' }, 'Units'),
    unitSeg('units-weight', 'Lifting weights', 'and bodyweight', ['kg', 'lb'], wUnit(), (u) => store.saveProfile({ units: u }, { applySplit: false })),
    unitSeg('units-length', 'Body measurements', 'and cardio distance', ['cm', 'in'], lUnit(), (u) => store.saveSettings({ lengthUnit: u })),
    h('p', { class: 'fine' }, `Only changes what’s shown: everything is stored in kg and cm, so switching never changes your data. In lb, the −/+ buttons step by exactly 2.5, 5 or 10 lb. Distance follows the measurements (${dUnit()}).`));

  // ---- rest timer (1.19): by exercise type, heavy sets, between exercises (rest.js) ----
  const rs = restSettings(store.state.settings);
  const restRow = (key, label, sub, lo, hi) => h('div', { class: 'field-row' },
    h('label', { for: `rest-${key}` }, label, h('small', {}, sub)),
    h('input', {
      id: `rest-${key}`, class: 'num-input rest-input', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: formatClock(REST_DEFAULTS[key] * 1000),
      value: formatClock(rs[key] * 1000), dataset: { rest: key },
      onchange: async (e) => {
        const raw = e.target.value.trim();
        const v = raw === '' ? REST_DEFAULTS[key] : parseRestInput(raw);
        if (v == null || v < lo || v > hi) { toast(`Enter ${formatClock(lo * 1000)} to ${formatClock(hi * 1000)} (m:ss or seconds).`); e.target.value = formatClock(restSettings(store.state.settings)[key] * 1000); return; }
        await store.saveSettings({ [key]: v });
        e.target.value = formatClock(v * 1000);
      },
    }));
  // Saved per-exercise rest (1.19.2): what overrides the defaults, and one button to reset them all.
  function savedRestsBlock() {
    const list = store.savedRests();
    const clock = (sec) => formatClock(sec * 1000);
    if (!list.length) return h('p', { class: 'fine', id: 'saved-rests' }, 'No exercise has a saved rest yet.');
    return h('div', { class: 'saved-rests', id: 'saved-rests' },
      h('h3', { class: 'label' }, 'Saved for exercises'),
      h('ul', { class: 'saved-rest-list' }, list.map((r) => h('li', {},
        h('span', { class: 'sr-name' }, exName(r.name)),
        h('span', { class: 'sr-times num' }, savedRestText(r, clock).replace(' before next exercise', ' before next'))))),
      h('button', {
        class: 'btn small soft', type: 'button', id: 'reset-saved-rests',
        onclick: async () => {
          const ok = await confirmDialog({ title: 'Reset all saved rest times?', message: `${list.length === 1 ? '1 exercise goes' : `${list.length} exercises go`} back to the defaults above. Logged workouts don’t change.`, confirmLabel: 'Reset all', danger: true });
          if (!ok) return;
          await store.resetAllSavedRests();
          document.getElementById('saved-rests')?.replaceWith(savedRestsBlock());
          toast('Saved rest times reset');
        },
      }, 'Reset all saved rest times'));
  }
  const restCard = h('section', { class: 'card', id: 'rest', 'aria-labelledby': 'rest-h' },
    h('h2', { id: 'rest-h' }, 'Rest timer'),
    restRow('restCompound', 'Between sets: compound', 'squat, press, row, pull-up…', 10, 900),
    restRow('restIsolation', 'Between sets: isolation', 'curl, raise, extension…', 10, 900),
    restRow('restHeavyBonus', 'Extra for heavy sets', '5 reps or fewer', 0, 300),
    restRow('restBetweenExercises', 'Between exercises', 'after an exercise’s last set', 10, 900),
    h('p', { class: 'fine' }, 'Rest you set for an exercise (tap its rest time on the Day screen) is saved for that exercise and overrides these, with no extra for heavy sets. Its type is in the same menu. No rest after the final set of a workout.'),
    savedRestsBlock());

  // ---- workout ----
  const workout = h('section', { class: 'card', id: 'workout', 'aria-labelledby': 'workout-h' },
    h('h2', { id: 'workout-h' }, 'Workout'),
    switchRow('require-warmup', 'Require warm-up before logging',
      'Set controls stay off until you tick today’s warm-up',
      store.state.settings.requireWarmup === true,
      async (e) => { await store.saveSettings({ requireWarmup: e.target.checked }); }),
    h('p', { class: 'fine' }, 'Today only. Past and planned days, and workouts already logged without a warm-up (an import, say), are never locked.'));

  const updateBtn = h('button', {
    class: 'btn block',
    onclick: async () => {
      updateBtn.disabled = true;
      const r = await checkForUpdate();
      updateBtn.disabled = false;
      toast(r === 'ready' ? 'An update is ready: tap the banner at the top.' : r === 'found' ? 'Downloading the update. A banner appears at the top when it’s ready.' : r === 'none' ? `You have the latest version (${APP_VERSION}).` : 'Updates need the installed app or a secure connection.');
    },
  }, 'Check for updates');

  // ---- App: install (Android/Chromium prompt, or the Safari steps), or a quiet Installed ----
  const ist = installState();
  const appCard = ist === 'none' ? null : h('section', { class: 'card', id: 'app', 'aria-labelledby': 'install-h' },
    h('h2', { id: 'install-h' }, 'App'),
    ist === 'installed'
      ? h('p', { class: 'installed', id: 'installed' }, icon('check'), h('span', {}, 'Installed. VANE opens from your home screen, full screen and offline.'))
      : h('p', { class: 'fine' }, ist === 'ios' ? 'Add VANE to your home screen to open it like an app, full screen and offline.' : 'Install VANE to open it like an app, full screen and offline.'),
    ist === 'installed' ? null : installButton());

  const app = h('section', { class: 'card', id: 'about', 'aria-labelledby': 'app-h' },
    h('h2', { id: 'app-h' }, 'About'),
    h('div', { class: 'about-brand' }, brandMark(56),
      h('div', {}, h('p', { class: 'wordmark' }, APP_NAME), h('p', { class: 'about-version' }, 'Version ', h('span', { class: 'num' }, APP_VERSION)))),
    h('dl', { class: 'kv' },
      h('div', {}, h('dt', {}, 'Data format'), h('dd', { class: 'num' }, `v${SCHEMA_VERSION}`)),
      h('div', {}, h('dt', {}, 'Works offline'), h('dd', {}, 'Yes'))),
    updateBtn,
    h('p', { class: 'fine credit' }, 'Exercise library: ',
      h('a', { href: 'https://github.com/yuhonas/free-exercise-db', target: '_blank', rel: 'noopener noreferrer' }, 'free-exercise-db'),
      ' by yuhonas, public domain (Unlicense). Icons: Tabler Icons (MIT). Font: Plus Jakarta Sans (SIL OFL).'),
    // 1.24: the Basic ingredients food pack
    h('p', { class: 'fine credit', id: 'about-usda' }, 'Basic ingredients food pack: ',
      h('a', { href: 'https://fdc.nal.usda.gov/', target: '_blank', rel: 'noopener noreferrer' }, 'USDA FoodData Central'),
      ' (SR Legacy, April 2018), public domain (CC0 1.0). Indian and American and global dishes: typical values written for VANE, approximate.'));

  // ---- weekly sets per muscle (body map targets) ----
  const groupInput = (id, value, placeholder, label, onSave) => h('input', {
    id, class: 'num-input', type: 'text', inputmode: 'numeric', autocomplete: 'off', value: value ?? '', placeholder, 'aria-label': label,
    onchange: async (e) => {
      const raw = e.target.value.trim();
      const n = /^\d{1,2}$/.test(raw) ? Number(raw) : null;
      if (raw && (n == null || n < 1 || n > 40)) { toast('Enter 1 to 40 sets, or leave blank.'); e.target.value = value ?? ''; return; }
      await onSave(n);
    },
  });
  const targets = store.state.settings.muscleTargets ?? {};
  const fallback = store.state.settings.muscleTarget ?? 10;
  const targetsCard = h('section', { class: 'card', id: 'targets', 'aria-labelledby': 'targets-h' },
    h('h2', { id: 'targets-h' }, 'Weekly sets per muscle'),
    h('p', { class: 'fine' }, 'The body map compares each muscle group with its weekly target. Under half of it shows as undertrained.'),
    h('div', { class: 'field-row' },
      h('label', { for: 'target-all' }, 'Default target', h('small', {}, 'sets per week, every muscle')),
      groupInput('target-all', fallback, '10', 'Default weekly sets per muscle', async (n) => { await store.saveSettings({ muscleTarget: n ?? 10 }); rerender(); })),
    h('div', { class: 'targets-grid' }, GROUPS.map((g) => h('label', { for: `target-${g}` }, g.replace('/', '/\u200b'),
      groupInput(`target-${g}`, targets[g], String(fallback), `${g}: weekly target sets`, async (n) => {
        const next = { ...(store.state.settings.muscleTargets ?? {}) };
        if (n == null) delete next[g]; else next[g] = n;
        await store.saveSettings({ muscleTargets: next });
      })))),
    h('p', { class: 'fine' }, 'Leave a muscle blank to use the default.'));

  const danger = h('section', { class: 'card', 'aria-labelledby': 'danger-h' },
    h('h2', { id: 'danger-h' }, 'Erase'),
    h('button', { class: 'btn danger-ghost block', onclick: eraseAll }, icon('trash'), 'Erase all data'));

  // ---- profile ----
  const pf = store.state.profile;
  // Name and goal; with nothing answered yet, an invitation instead.
  const answered = !!(pf.name || pf.goal || pf.experience || pf.split || pf.sessionsPerWeek);
  const title = pf.name || (answered ? 'Your profile' : 'Set up your profile');
  const summary = pf.goal ? `Goal: ${GOALS[pf.goal]}` : answered ? 'No goal set' : 'Units, goal, experience and your split';
  const profileCard = h('section', { class: 'card', id: 'profile', 'aria-labelledby': 'profile-h' },
    h('h2', { id: 'profile-h' }, 'Profile'),
    h('a', { class: 'row-link', href: '#/settings/profile' },
      h('span', { class: 'row-ic' }, icon('user')),
      h('span', { class: 'row-text' }, h('strong', {}, title), h('small', {}, summary)),
      icon('chevR')),
    h('p', { class: 'fine' }, 'Stays on this phone.'));

  // ---- food log (1.22, optional, off by default) ----
  const foodRow = h('section', { class: 'card', id: 'food', 'aria-labelledby': 'food-h' },
    h('h2', { id: 'food-h' }, 'Food log'),
    h('a', { class: 'row-link', href: '#/settings/food', id: 'food-settings-link' },
      icon('bowl'),
      h('span', { class: 'row-text' }, h('strong', {}, 'Calories and protein, saved meals'), h('small', { id: 'food-summary' }, foodSummary())),
      icon('chevR', 'end')));

  // ---- nutrition (optional, off by default) ----
  const nutritionRow = h('section', { class: 'card', id: 'nutrition', 'aria-labelledby': 'nutrition-h' },
    h('h2', { id: 'nutrition-h' }, 'Nutrition'),
    h('a', { class: 'row-link', href: '#/settings/nutrition' },
      h('span', { class: 'row-ic' }, icon('flame')),
      h('span', { class: 'row-text' }, h('strong', {}, 'Calorie and protein estimates'), h('small', { id: 'nutrition-summary' }, nutritionSummary())),
      icon('chevR')));

  view.append(
    h('header', { class: 'topbar' }, h('h1', { tabindex: '-1' }, 'Settings')),
    h('div', { class: 'stack' }, profileCard, unitsCard, nutritionRow, foodRow, appearance, stats, backup, prefs, restCard, workout, targetsCard, appCard, app, danger));
  if (section === 'backup') requestAnimationFrame(() => backup.scrollIntoView({ block: 'start' }));
  if (section === 'targets') requestAnimationFrame(() => targetsCard.scrollIntoView({ block: 'start' }));

  // ---- actions ----
  function save(file) {
    const url = URL.createObjectURL(file);
    const a = h('a', { href: url, download: file.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function backupFile() {
    const json = JSON.stringify(store.exportPayload(), null, 2);
    return new File([json], `workout-backup-${today}.json`, { type: 'application/json' });
  }

  async function download() {
    const file = backupFile();
    save(file);
    await store.markExported();
    toast(`Exported ${file.name}`);
    rerender();
  }

  function downloadCSV() {
    const sessions = store.allSessions().filter((s) => !store.isEmpty(s));
    const file = new File([sessionsToCSV(sessions, store.state.skipReasons, [...store.state.catalog.values()], store.bodyEntries())], `workout-sets-${today}.csv`, { type: 'text/csv' });
    save(file);
    toast(`Exported ${file.name}`);
  }

  async function share() {
    try {
      await navigator.share({ files: [backupFile()], title: 'Workout backup' });
      await store.markExported();
      rerender();
    } catch (err) {
      if (err.name !== 'AbortError') toast('Sharing didn’t work. Use Export instead.');
    }
  }

  async function onImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let parsed;
    try {
      checkFileSize(file.size); // before reading it at all
      const text = await file.text();
      const isCSV = /\.csv$/i.test(file.name) || /^\uFEFF?date,/i.test(text);
      parsed = store.migrateBackup(isCSV ? csvToBackup(text) : parseBackupText(text));
    } catch (err) {
      toast(err instanceof RangeError ? 'This file is too complex to be a VANE backup. Nothing was imported.' : err.message, { timeout: 6000 });
      return;
    }
    const n = parsed.sessions.length;
    const choice = await dialog({
      title: `Import ${n} workout${n === 1 ? '' : 's'}?`,
      message: `${parsed.skipped ? `${parsed.skipped} invalid entr${parsed.skipped === 1 ? 'y' : 'ies'} will be skipped. ` : ''}`
        + 'Merge keeps your data and replaces only the days in the file. Replace all wipes this phone first.',
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Replace all', value: 'replace', kind: 'danger' },
        { label: 'Merge', value: 'merge', kind: 'primary' },
      ],
    });
    if (choice === 'cancel') return;
    try {
      await store.importData(parsed, choice);
      toast(`Imported ${n} workout${n === 1 ? '' : 's'}`);
      rerender();
    } catch (err) {
      console.error(err);
      toast('Import failed. Nothing was changed.');
    }
  }

  async function eraseAll() {
    const ok = await confirmDialog({
      title: 'Erase all data?',
      message: 'Every workout on this phone will be deleted. Export a backup first if you might want it back.',
      confirmLabel: 'Erase all data',
      danger: true,
    });
    if (!ok) return;
    await store.eraseAll();
    toast('All data erased');
    rerender();
  }

  return () => offInstall();
}
