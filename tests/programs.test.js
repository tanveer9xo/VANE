// 1.20: the 4-week progression (programs.js): exact loads and tonnage, lb rounding, the 8-week e1RM prefill and its
// 0.90 factor, Calibrate, filling a day through the existing template mechanism, labels and the optional settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIFTS, liftById, prescription, roundToPlate, plateStep, calibrate, e1rmPrefill, isStaleSave, normalizePrograms, applyWeek,
  withNoteLine, weekSets, DEFAULT_E1RM, STALE_DAYS, STALE_FACTOR, clampE1rm, stepShown,
} from '../js/programs.js';
import {
  newSession, newExercise, normalizeSession, pickSettings, migrateBackup, DEFAULT_SETTINGS, DEFAULT_TEMPLATES, SCHEMA_VERSION, SET_LABELS,
} from '../js/model.js';
import { KG_PER_LB } from '../js/units.js';
import { addDays } from '../js/dates.js';
import { epley, exerciseHistory, prsForSession, sessionVolume, sessionSetCount, volumePRsForSession } from '../js/stats.js';
import { setTargets } from '../js/progression.js';
import { parseRoute } from '../js/routes.js';

const DL = LIFTS.deadlift;
const TODAY = '2026-11-20';
const shown = (rx, k) => rx.weeks.map((w) => w[k].shown);
const lbToKg = (n) => Math.round(n * KG_PER_LB * 10000) / 10000;
const logged = (date, sets, name = 'Deadlift') => ({
  ...newSession(date, DEFAULT_SETTINGS, 'Legs'),
  exercises: [{ ...newExercise(name, sets.map(([weight, reps]) => ({ weight, reps }))), id: `x-${date}` }].map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })),
});

test('the week table is exactly as prescribed, generic per lift (only Conventional Deadlift ships)', () => {
  assert.deepEqual(Object.keys(LIFTS), ['deadlift']);
  assert.equal(liftById('deadlift'), DL);
  assert.equal(liftById('squat'), null);
  assert.equal(liftById('__proto__'), null);
  assert.deepEqual(DL.weeks.map((w) => [w.n, w.phase, w.pct, w.topReps, w.rpe, w.backSets, w.backReps]), [
    [1, 'Base', 83, 3, 7.5, 3, 4], [2, 'Build', 87, 2, 8.0, 3, 3], [3, 'Peak', 91, 1, 8.5, 3, 3], [4, 'Deload', 75, 2, 6.0, 2, 3],
  ]);
});

test('fixture: e1RM 160 kg, 15% drop', () => {
  const rx = prescription(DL, 160, 0.15, 'kg');
  assert.deepEqual(shown(rx, 'top'), [132.5, 140, 145, 120]);
  assert.deepEqual(shown(rx, 'back'), [112.5, 120, 122.5, 102.5]);
  assert.deepEqual(rx.weeks.map((w) => w.tonnage), [1747.5, 1360, 1247.5, 855]);
  assert.equal(rx.total, 5210);
  assert.deepEqual(rx.weeks.map((w) => w.pct), [83, 87, 91, 75], 'the prescribed percent, not a recomputed one');
  assert.deepEqual(rx.weeks.map((w) => w.top.kg), [132.5, 140, 145, 120], 'stored in kg');
});

test('fixture: e1RM 160 kg, 10% drop (the deload too)', () => {
  const rx = prescription(DL, 160, 0.1, 'kg');
  assert.deepEqual(shown(rx, 'top'), [132.5, 140, 145, 120]);
  assert.deepEqual(shown(rx, 'back'), [120, 125, 130, 107.5]);
  assert.deepEqual(rx.weeks.map((w) => w.tonnage), [1837.5, 1405, 1315, 885]);
  assert.equal(rx.total, 5442.5);
});

test('lb mode: loads round to 5 lb steps; the stored values are the kg of those pound loads', () => {
  assert.equal(plateStep('lb'), 5);
  assert.equal(plateStep('kg'), 2.5);
  const rx = prescription(DL, 160, 0.15, 'lb'); // 160 kg = 352.74 lb
  assert.deepEqual(shown(rx, 'top'), [295, 305, 320, 265]);
  assert.deepEqual(shown(rx, 'back'), [250, 260, 270, 225]);
  for (const w of rx.weeks) {
    assert.equal(w.top.shown % 5, 0);
    assert.equal(w.back.shown % 5, 0);
    assert.equal(w.top.kg, lbToKg(w.top.shown), 'kg stored');
    assert.equal(w.back.kg, lbToKg(w.back.shown));
  }
  assert.equal(rx.weeks[0].tonnage, 295 * 3 + 250 * 3 * 4, 'tonnage in lb from the rounded loads');
  assert.equal(rx.total, rx.weeks.reduce((n, w) => n + w.tonnage, 0));
  // Sets written in lb mode carry kg.
  assert.deepEqual(weekSets(rx.weeks[0]).map((s) => s.weight), [lbToKg(295), lbToKg(250), lbToKg(250), lbToKg(250)]);
  // Rounding: nearest step, never drifting on float noise.
  assert.equal(roundToPlate(132.79999999, 'kg'), 132.5);
  assert.equal(roundToPlate(123.75, 'kg'), 125);
  assert.equal(roundToPlate(292.77, 'lb'), 295);
  assert.equal(roundToPlate(292.4, 'lb'), 290);
});

test('the e1RM −/+ move to the next plate step on the grid', () => {
  assert.equal(stepShown(160, 1, 'kg'), 162.5);
  assert.equal(stepShown(160, -1, 'kg'), 157.5);
  assert.equal(stepShown(163.33, 1, 'kg'), 165);
  assert.equal(stepShown(163.33, -1, 'kg'), 162.5);
  assert.equal(stepShown(352.74, 1, 'lb'), 355);
  assert.equal(stepShown(352.74, -1, 'lb'), 350);
  assert.equal(stepShown(lbToKg(355) / KG_PER_LB, -1, 'lb'), 350, '355 lb read back from kg (355.00002) still steps to 350');
  assert.equal(stepShown(lbToKg(355) / KG_PER_LB, 1, 'lb'), 360);
});

test('Calibrate: e1RM = weight × (1 + reps / 30)', () => {
  assert.equal(calibrate(140, 5), 163.3333);
  assert.equal(calibrate(150, 3), 165);
  assert.equal(calibrate(100, 1), 103.3333, 'the stated formula, also for a single');
  assert.equal(calibrate(lbToKg(315), 4), Math.round(lbToKg(315) * (1 + 4 / 30) * 10000) / 10000);
  for (const [w, r] of [[0, 5], [-10, 5], [100, 0], [100, 13], [100, 2.5], [null, 5], [100, null]]) assert.equal(calibrate(w, r), null, `${w} × ${r}`);
});

test('prefill: the best Epley e1RM from logged working sets in the last 8 weeks', () => {
  const from = addDays(TODAY, -STALE_DAYS);
  assert.equal(STALE_DAYS, 56);
  const sessions = [
    logged(addDays(TODAY, -120), [[200, 3]]), // older and heavier: ignored while there's a recent best
    logged(from, [[150, 3]]), // exactly 8 weeks ago: still recent
    logged(addDays(TODAY, -10), [[140, 5]]),
    logged(addDays(TODAY, 3), [[300, 5]]), // a planned day: ignored
  ];
  sessions[1].exercises[0].sets.push({ weight: 170, reps: 3, done: true, type: 'warmup' }); // warm-up sets never count
  sessions[2].exercises[0].sets.push({ weight: 180, reps: 3, done: false, type: 'working' }); // not ticked
  const p = e1rmPrefill(sessions, DL, TODAY);
  assert.equal(p.kind, 'recent');
  assert.equal(p.best.date, from, '150 × 3 = 165 beats 140 × 5 = 163.3');
  assert.equal(p.e1rm, 165);
  assert.equal(p.e1rm, epley(150, 3));
  // Barbell Deadlift and Conventional Deadlift count; Romanian Deadlift doesn't.
  assert.equal(e1rmPrefill([logged(TODAY, [[100, 5]], 'Barbell Deadlift')], DL, TODAY).kind, 'recent');
  assert.equal(e1rmPrefill([logged(TODAY, [[100, 5]], 'Conventional Deadlift')], DL, TODAY).kind, 'recent');
  assert.equal(e1rmPrefill([logged(TODAY, [[100, 5]], 'Romanian Deadlift')], DL, TODAY).kind, 'none');
});

test('prefill: nothing in the last 8 weeks → 90% of the older best, flagged stale (never silently)', () => {
  const day57 = addDays(TODAY, -(STALE_DAYS + 1));
  const sessions = [logged(day57, [[150, 3]]), logged(addDays(TODAY, -200), [[140, 3]])];
  const p = e1rmPrefill(sessions, DL, TODAY);
  assert.equal(p.kind, 'stale');
  assert.equal(STALE_FACTOR, 0.9);
  assert.equal(p.best.e1rm, 165);
  assert.equal(p.best.date, day57);
  assert.equal(p.e1rm, 148.5, '165 × 0.90');
  // One day inside the window flips it back to recent.
  assert.equal(e1rmPrefill([logged(addDays(TODAY, -STALE_DAYS), [[150, 3]])], DL, TODAY).kind, 'recent');
  // Nothing at all: 100 kg.
  assert.deepEqual(e1rmPrefill([], DL, TODAY), { kind: 'none', e1rm: DEFAULT_E1RM, best: null });
  assert.equal(DEFAULT_E1RM, 100);
  // Clamped to 40–400 kg.
  assert.equal(e1rmPrefill([logged(TODAY, [[20, 5]])], DL, TODAY).e1rm, 40);
  assert.equal(e1rmPrefill([logged(TODAY, [[450, 5]])], DL, TODAY).e1rm, 400);
  assert.equal(clampE1rm(10), 40);
  // A saved value older than 8 weeks is flagged too.
  assert.equal(isStaleSave({ e1rm: 160, savedOn: day57 }, TODAY), true);
  assert.equal(isStaleSave({ e1rm: 160, savedOn: addDays(TODAY, -STALE_DAYS) }, TODAY), false);
  assert.equal(isStaleSave({ e1rm: 160 }, TODAY), false);
});

test('Use this week: fills the day’s Deadlift with 1 top set + back-off sets, labelled, with the RPE note', () => {
  const rx = prescription(DL, 160, 0.15, 'kg');
  const day = { ...newSession(TODAY, DEFAULT_SETTINGS, 'Legs'), exercises: [{ ...newExercise('Deadlift', [{ weight: 100, reps: 5 }]), id: 'dl', note: 'Hook grip' }, { ...newExercise('Leg Press', []), id: 'lp' }] };
  const r = applyWeek({ lift: DL, week: rx.weeks[0], date: TODAY, existing: day, scheduled: 'Legs', isTraining: true, settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: TODAY });
  assert.equal(r.added, false);
  const ex = r.session.exercises.find((e) => e.id === 'dl');
  assert.deepEqual(ex.sets, [
    { weight: 132.5, reps: 3, done: false, type: 'working', label: 'top' },
    { weight: 112.5, reps: 4, done: false, type: 'working', label: 'backoff' },
    { weight: 112.5, reps: 4, done: false, type: 'working', label: 'backoff' },
    { weight: 112.5, reps: 4, done: false, type: 'working', label: 'backoff' },
  ]);
  assert.equal(ex.note, 'Conventional Deadlift week 1 Base · top set 1 × 3 at 83%, RPE 7.5\nHook grip', 'your own note stays');
  assert.equal(day.exercises[0].sets.length, 1, 'the stored session is never changed in place');
  assert.equal(r.session.exercises.length, 2, 'the rest of the day untouched');
  // Week 4 replaces the planner line, keeps the note.
  const r4 = applyWeek({ lift: DL, week: rx.weeks[3], date: TODAY, existing: r.session, scheduled: 'Legs', isTraining: true, settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: TODAY });
  const ex4 = r4.session.exercises.find((e) => e.id === 'dl');
  assert.deepEqual(ex4.sets.map((s) => [s.weight, s.reps, s.label]), [[120, 2, 'top'], [102.5, 3, 'backoff'], [102.5, 3, 'backoff']]);
  assert.equal(ex4.note, 'Conventional Deadlift week 4 Deload · top set 1 × 2 at 75%, RPE 6.0\nHook grip');
  // Never overwrites ticked sets.
  const ticked = structuredClone(day);
  ticked.exercises[0].sets[0].done = true;
  assert.deepEqual(applyWeek({ lift: DL, week: rx.weeks[0], date: TODAY, existing: ticked, scheduled: 'Legs', isTraining: true, settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: TODAY }), { error: 'logged' });
  assert.equal(withNoteLine('', DL, rx.weeks[1]), 'Conventional Deadlift week 2 Build · top set 1 × 2 at 87%, RPE 8.0');
});

test('Use this week on a day with nothing saved: built from its plan and template (the Day screen’s way); Deadlift added if missing', () => {
  const rx = prescription(DL, 160, 0.15, 'kg');
  // A planned Legs day (the template has Deadlift? if not, it's added from any template that has it).
  const r = applyWeek({ lift: DL, week: rx.weeks[1], date: '2026-11-23', existing: null, scheduled: 'Legs', isTraining: true, settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: TODAY });
  assert.equal(r.session.type, 'Legs');
  assert.equal(r.session.date, '2026-11-23');
  const names = r.session.exercises.map((e) => e.name);
  assert.ok(names.filter((n) => n === 'Deadlift').length === 1, `one Deadlift (${names})`);
  assert.ok(names.length > 1, 'the template’s other exercises are there');
  const dl = r.session.exercises.find((e) => e.name === 'Deadlift');
  assert.deepEqual(dl.sets.map((s) => [s.weight, s.reps, s.label]), [[140, 2, 'top'], [120, 3, 'backoff'], [120, 3, 'backoff'], [120, 3, 'backoff']]);
  // A day with no plan: a session with no type, just the Deadlift.
  const free = applyWeek({ lift: DL, week: rx.weeks[0], date: '2026-11-24', existing: null, scheduled: null, isTraining: false, settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: TODAY });
  assert.equal(free.added, true);
  assert.equal(free.session.type, null);
  assert.deepEqual(free.session.exercises.map((e) => e.name), ['Deadlift']);
  assert.ok(normalizeSession(free.session), 'a valid session record');
});

test('top set and back-off sets are normal working sets: PRs, Volume PR, set counts and next-set targets', () => {
  const rx = prescription(DL, 160, 0.15, 'kg');
  const before = logged('2026-11-13', [[120, 3], [100, 4], [100, 4], [100, 4]]);
  const day = applyWeek({ lift: DL, week: rx.weeks[0], date: TODAY, existing: { ...newSession(TODAY, DEFAULT_SETTINGS, 'Legs'), exercises: [] }, scheduled: 'Legs', isTraining: true, settings: DEFAULT_SETTINGS, templates: DEFAULT_TEMPLATES, sessions: [], today: TODAY }).session;
  day.exercises[0].sets.forEach((s) => { s.done = true; });
  const all = [before, day];
  assert.equal(sessionSetCount(day), 4);
  assert.equal(sessionVolume(day), 1747.5);
  const h = exerciseHistory(all, 'deadlift', { today: TODAY });
  assert.equal(h.at(-1).isWeightPR, true);
  assert.equal(h.at(-1).isVolumePR, true);
  assert.ok(prsForSession(all, day, TODAY).size > 0, 'set-level PRs');
  assert.ok(volumePRsForSession(all, day, TODAY).size > 0, 'a Volume PR');
  const next = setTargets(day.exercises[0].sets, null, 2.5, weekSets(rx.weeks[1]));
  assert.ok(next.length === 4 && next.every(Boolean), `next time, a target for the top set and each back-off set (${JSON.stringify(next)})`);
});

test('labels: optional on a set, only Top set / Back-off, and they survive save, backup and import', () => {
  assert.deepEqual(SET_LABELS, { top: 'Top set', backoff: 'Back-off' });
  const s = normalizeSession({ date: TODAY, exercises: [{ name: 'Deadlift', sets: [{ weight: 100, reps: 3, label: 'top' }, { weight: 90, reps: 3, label: 'nope' }, { weight: 90, reps: 3 }] }] });
  assert.deepEqual(s.exercises[0].sets.map((x) => x.label), ['top', undefined, undefined]);
  assert.equal('label' in s.exercises[0].sets[2], false, 'absent unless set');
  const back = migrateBackup(JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [s] })), TODAY).sessions[0];
  assert.equal(back.exercises[0].sets[0].label, 'top');
});

test('settings.programs: optional, cleaned, in backups; older files still import; no data-format change', () => {
  assert.deepEqual(DEFAULT_SETTINGS.programs, {});
  const good = { deadlift: { e1rm: 160, drop: 0.1, week: 2, savedOn: '2026-11-20' } };
  assert.deepEqual(normalizePrograms(good), good);
  assert.deepEqual(normalizePrograms({ deadlift: { e1rm: 1000 } }), {}, 'out of range');
  assert.deepEqual(normalizePrograms({ deadlift: { e1rm: 160, drop: 0.5, week: 9, savedOn: 'x' } }), { deadlift: { e1rm: 160, drop: 0.15, week: 0 } });
  assert.deepEqual(normalizePrograms({ squat: { e1rm: 160 }, __proto__: { e1rm: 100 } }), {}, 'unknown lifts dropped');
  assert.deepEqual(normalizePrograms(null), {});
  assert.deepEqual(pickSettings({ programs: good }).programs, good);
  assert.equal('programs' in pickSettings({}), false, 'an older file without it: nothing set');
  const imported = migrateBackup({ schemaVersion: SCHEMA_VERSION, sessions: [], settings: { weekStartsOn: 1, programs: good } }, TODAY);
  assert.deepEqual(imported.settings.programs, good);
  // A 1.19 export (schema 12, no programs, no labels) imports unchanged.
  const old = migrateBackup({ schemaVersion: 12, sessions: [{ date: TODAY, type: 'Legs', exercises: [{ name: 'Deadlift', sets: [{ weight: 100, reps: 5, done: true, type: 'working' }] }] }], settings: { weekStartsOn: 1 } }, TODAY);
  assert.equal(old.sessions[0].exercises[0].sets[0].label, undefined);
  assert.equal(old.settings.programs, undefined);
  assert.equal(SCHEMA_VERSION, 12, 'no schema bump');
});

test('route: #/plan/program/<lift>[/date] is allowed; anything else under #/plan is not', () => {
  assert.deepEqual(parseRoute('#/plan/program/deadlift'), { name: 'plan', args: ['program', 'deadlift'] });
  assert.deepEqual(parseRoute('#/plan/program/deadlift/2026-11-20'), { name: 'plan', args: ['program', 'deadlift', '2026-11-20'] });
  for (const bad of ['#/plan/program', '#/plan/program/Dead lift', '#/plan/program/deadlift/2026-13-01', '#/plan/program/deadlift/2026-11-20/x', '#/plan/programs/deadlift', '#/plan/program/<img>']) {
    assert.equal(parseRoute(bad).invalid, true, bad);
  }
});
