// 1.19.2: rest you set is remembered for the exercise (between sets and before the next exercise), "Remember for next
// time" off = this workout only, +15/−15 never saved, reset one / reset all, no heavy extra on a saved rest, and the
// optional fields in backups (older files without them still import).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ownRest, baseRest, restBetweenSets, restBeforeNext, restAfter, chooseRest, savedRestText, isRest, REST_MIN, REST_MAX, parseRestInput,
} from '../js/rest.js';
import { normalizeCatalogRecord } from '../js/library.js';
import { newSession, newExercise, normalizeSession, migrateBackup, DEFAULT_SETTINGS, SCHEMA_VERSION } from '../js/model.js';
import { plannedExercise } from '../js/plan.js';
import { startState, adjustState } from '../js/timer.js';
import { formatClock } from '../js/timer.js';

const S = DEFAULT_SETTINGS; // compound 2:30, isolation 1:15, heavy +0:30, between exercises 1:30
const W = (weight, reps, done = true) => ({ weight, reps, done, type: 'working' });
const ex = (name, sets, extra = {}) => ({ ...newExercise(name, []), sets, ...extra });
const clock = (s) => formatClock(s * 1000);
const apply = (e, kind, seconds, remember, saved = {}) => {
  const c = chooseRest(kind, seconds, remember);
  Object.assign(e, c.day);
  return c.saved ? { ...saved, ...c.saved } : saved;
};

test('before 1.19.2 (unchanged without a saved rest): defaults, the heavy extra, a day’s own rest', () => {
  const sq = ex('Squat', [W(100, 5), W(100, 5, false)]);
  assert.equal(restBetweenSets(sq, 'compound', S, sq.sets[0], sq.sets[1]), 180, '2:30 + 0:30 heavy');
  assert.equal(restBetweenSets({ ...sq, restSeconds: 120 }, 'compound', S, sq.sets[0], sq.sets[1]), 120, 'a day’s own rest: no extra');
  assert.equal(restBeforeNext(sq, S), 90);
  assert.equal(ownRest(sq, null), null);
});

test('between sets: a saved rest is used on every day, wins over the defaults and gets no heavy extra', () => {
  const saved = apply(ex('Squat', []), 'sets', 120, true);
  assert.deepEqual(saved, { restSeconds: 120 });
  // A later workout (a fresh exercise on another day) uses it.
  const later = ex('Squat', [W(100, 5), W(100, 3, false)]);
  assert.equal(restBetweenSets(later, 'compound', S, later.sets[0], later.sets[1], saved), 120, 'not 2:30 + 0:30');
  assert.equal(baseRest(later, 'compound', S, saved), 120);
  assert.deepEqual(ownRest(later, saved), { seconds: 120, source: 'saved' });
  // It also wins over a template's rest copied into the day.
  const fromTemplate = plannedExercise('Squat', { sets: 3, repsMin: 5, repsMax: 8, restSeconds: 200 }, [], '2026-11-27', '2026-11-20');
  assert.equal(fromTemplate.restSeconds, 200);
  assert.equal(baseRest(fromTemplate, 'compound', S, saved), 120, 'it follows the exercise, not the template');
  assert.equal(baseRest(fromTemplate, 'compound', S, null), 200, 'without a saved rest the template’s still applies');
  // Remembering clears that day's own value so the day follows what's saved.
  const day = ex('Squat', [], { restSeconds: 200 });
  apply(day, 'sets', 150, true);
  assert.equal(day.restSeconds, null);
});

test('between exercises: saved for the exercise as “rest before the next exercise”, else the Settings default', () => {
  const a = ex('Squat', [W(100, 5)]);
  const b = ex('Leg Press', [W(150, 10, false)]);
  const isDone = (e) => e.sets.every((s) => s.done);
  assert.equal(restAfter({ exercises: [a, b], ex: a, i: 0, mechanic: 'compound', settings: S, isDone }).seconds, 90, 'default 1:30');
  const saved = apply(a, 'next', 180, true);
  assert.deepEqual(saved, { restNext: 180 });
  const r = restAfter({ exercises: [a, b], ex: a, i: 0, mechanic: 'compound', settings: S, isDone, saved });
  assert.deepEqual([r.kind, r.seconds, r.next], ['exercise', 180, b]);
  // The saved between-sets rest is used inside the exercise, the next-exercise rest after it.
  const both = { restSeconds: 100, restNext: 180 };
  const c = ex('Squat', [W(100, 5), W(100, 5, false)]);
  assert.equal(restAfter({ exercises: [c, b], ex: c, i: 0, mechanic: 'compound', settings: S, isDone, saved: both }).seconds, 100);
});

test('“Remember for next time” off: this workout only; nothing saved; the next workout is back to the saved or default', () => {
  const today = ex('Squat', [W(100, 5), W(100, 5, false)]);
  const saved0 = { restSeconds: 120, restNext: 120 };
  const saved = apply(today, 'sets', 60, false, saved0);
  assert.equal(saved, saved0, 'nothing saved');
  assert.deepEqual([today.restSeconds, today.restOnce], [60, true]);
  assert.equal(restBetweenSets(today, 'compound', S, today.sets[0], today.sets[1], saved), 60, 'this workout: 1:00');
  const next = ex('Squat', [W(100, 5), W(100, 5, false)]);
  assert.equal(restBetweenSets(next, 'compound', S, next.sets[0], next.sets[1], saved), 120, 'next workout: the saved 2:00');
  // Default for this workout only, while a rest is saved: the defaults (with the heavy extra) apply today.
  const once = ex('Squat', [W(100, 5), W(100, 5, false)]);
  apply(once, 'sets', null, false);
  assert.equal(restBetweenSets(once, 'compound', S, once.sets[0], once.sets[1], saved), 180);
  // Before the next exercise, once.
  const n = ex('Squat', []);
  apply(n, 'next', 45, false);
  assert.equal(restBeforeNext(n, S, saved), 45);
  assert.equal(restBeforeNext(ex('Squat', []), S, saved), 120);
  const nd = ex('Squat', []);
  apply(nd, 'next', null, false);
  assert.equal(restBeforeNext(nd, S, saved), 90, 'default once');
  // These one-off fields survive saving the workout.
  const s = normalizeSession({ ...newSession('2026-11-20', S, 'Legs'), exercises: [today, n] });
  assert.deepEqual([s.exercises[0].restSeconds, s.exercises[0].restOnce], [60, true]);
  assert.deepEqual([s.exercises[1].restNext, s.exercises[1].restNextOnce], [45, true]);
  assert.equal('restOnce' in normalizeSession({ date: '2026-11-20', exercises: [{ name: 'Squat', sets: [] }] }).exercises[0], false, 'absent unless set');
});

test('+15 / −15 on a running countdown change that countdown only', () => {
  const saved = { restSeconds: 120 };
  const before = structuredClone(saved);
  const r = startState(120, 'Squat', 0);
  assert.equal(adjustState(r, 15, 0).endAt, 135000);
  assert.equal(adjustState(r, -15, 0).endAt, 105000);
  assert.deepEqual(saved, before, 'the saved rest is untouched (no code path writes it from the countdown)');
});

test('reset one (Default with Remember on) and reset all: back to the defaults', () => {
  const e = ex('Squat', []);
  let saved = apply(e, 'sets', 120, true);
  saved = apply(e, 'next', 180, true, saved);
  assert.deepEqual(saved, { restSeconds: 120, restNext: 180 });
  saved = apply(e, 'sets', null, true, saved);
  assert.deepEqual(saved, { restSeconds: null, restNext: 180 });
  assert.equal(ownRest(ex('Squat', []), saved), null);
  // The record drops a cleared field.
  assert.deepEqual(normalizeCatalogRecord({ name: 'Squat', primary: ['Quads'], restNext: 180 }).restSeconds, undefined);
});

test('validation: 0:10 to 15:00, whole seconds; m:ss shown', () => {
  assert.deepEqual([REST_MIN, REST_MAX], [10, 900]);
  for (const v of [10, 90, 900]) assert.equal(isRest(v), true, String(v));
  for (const v of [9, 901, 0, -5, 12.5, null, '90']) assert.equal(isRest(v), false, String(v));
  assert.equal(parseRestInput('2:00'), 120);
  assert.equal(parseRestInput('15:00'), 900);
  assert.equal(isRest(parseRestInput('15:01')), false);
  assert.equal(isRest(parseRestInput('0:09')), false);
  assert.equal(chooseRest('sets', 5, true).saved.restSeconds, null, 'out of range saves nothing (cleared)');
  assert.equal(savedRestText({ restSeconds: 120, restNext: 90 }, clock), '2:00 between sets, 1:30 before next exercise');
  assert.equal(savedRestText({ restNext: 90 }, clock), '1:30 before next exercise');
  assert.equal(savedRestText(null, clock), '');
});

test('catalog record: the saved rest is optional, cleaned, and travels in backups; older files import unchanged', () => {
  const rec = normalizeCatalogRecord({ name: 'Squat', primary: ['Quads'], restSeconds: 120, restNext: 180 });
  assert.equal(rec.restSeconds, 120);
  assert.equal(rec.restNext, 180);
  const bad = normalizeCatalogRecord({ name: 'Squat', primary: ['Quads'], restSeconds: 5, restNext: '90' });
  assert.equal('restSeconds' in bad, false);
  assert.equal('restNext' in bad, false);
  // Export → import round trip.
  const file = JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [], exercises: [rec] }));
  const back = migrateBackup(file, '2026-11-20');
  assert.deepEqual(back.exercises.map((r) => [r.name, r.restSeconds, r.restNext]), [['Squat', 120, 180]]);
  // A 1.19.1 file (no saved rest, a day's own rest): imports cleanly; that day's rest still applies.
  const old = migrateBackup({
    schemaVersion: 12, exercises: [{ key: 'squat', name: 'Squat', primary: ['Quads'], secondary: [] }],
    sessions: [{ date: '2026-11-13', type: 'Legs', exercises: [{ name: 'Squat', restSeconds: 150, sets: [{ weight: 100, reps: 5, done: true, type: 'working' }] }] }],
  }, '2026-11-20');
  assert.equal('restSeconds' in old.exercises[0], false);
  assert.equal(old.sessions[0].exercises[0].restSeconds, 150);
  assert.equal(old.sessions[0].exercises[0].restOnce, undefined);
  assert.equal(baseRest(old.sessions[0].exercises[0], 'compound', S, null), 150);
  assert.equal(SCHEMA_VERSION, 12, 'no schema bump');
});
