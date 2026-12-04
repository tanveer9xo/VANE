// Warm-up (1.17): the checklist generator, its state on the session record, the "require warm-up" lock, and that it
// stays invisible to every count (it is not a set).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWarmup, jointsFor, rampSets, roundToStep, normalizeWarmup, warmupOf, showsWarmup, startWarmup, setWarmupDone, warmupLocks,
} from '../js/warmup.js';
import {
  normalizeSession, mergeSessions, migrateBackup, upgradeSessionRecord, pickSettings, DEFAULT_SETTINGS, SCHEMA_VERSION, newSession, newExercise,
} from '../js/model.js';
import { sessionSetCount, sessionVolume, exerciseRecords, prsForSession } from '../js/stats.js';
import { copySessionTo } from '../js/plan.js';

const LB5 = 2.2680; // the 5 lb step, stored in kg (model.js WEIGHT_STEPS_ALL)
const lift = (name, groups, weight = null, step = 2.5) => ({ name, groups, weight, step });

// ---------------- generator ----------------
test('warm-up: cardio, then mobility, then ramp-up sets, in that order', () => {
  const w = buildWarmup([lift('Squat', ['Quads'], 100)]);
  assert.deepEqual(w.map((s) => s.id), ['cardio', 'mobility', 'ramp']);
  assert.equal(w[0].title, '5 min light cardio');
});

test('warm-up: mobility covers the joints of today’s lifts (from their primary muscles), head to toe', () => {
  assert.deepEqual(jointsFor([lift('Bench Press', ['Chest']), lift('Squat', ['Quads'])]), ['Shoulders', 'Elbows', 'Hips', 'Knees']);
  assert.deepEqual(jointsFor([lift('Calf Raise', ['Calves']), lift('Wrist Curl', ['Forearms'])]), ['Wrists', 'Ankles']);
  const m = buildWarmup([lift('Deadlift', ['Lower back']), lift('Barbell Row', ['Back'])])[1];
  assert.equal(m.title, 'Mobility: shoulders, upper back, lower back, hips');
  assert.equal(m.detail, 'Arm circles, Thoracic rotations, Cat-cow, Leg swings. 10 of each, controlled.');
});

test('warm-up: unknown muscles or no lifts fall back to a general mobility set', () => {
  assert.deepEqual(jointsFor([lift('Mystery Machine', [])]), ['Shoulders', 'Hips', 'Knees']);
  assert.deepEqual(jointsFor([]), ['Shoulders', 'Hips', 'Knees']);
  const w = buildWarmup();
  assert.equal(w.length, 3);
  assert.equal(w[2].title, 'Ramp-up sets');
  assert.equal(w[2].detail, '1–2 light sets of your first lift before your working sets.');
  assert.deepEqual(buildWarmup(null).map((s) => s.id), ['cardio', 'mobility', 'ramp']);
});

test('warm-up: ramp-up sets are 40% × 8 then 60% × 5 of the first lift, rounded to its plate step', () => {
  assert.deepEqual(rampSets(100, 2.5), [{ weight: 40, reps: 8 }, { weight: 60, reps: 5 }]);
  assert.deepEqual(rampSets(62.5, 2.5), [{ weight: 25, reps: 8 }, { weight: 37.5, reps: 5 }]);
  assert.deepEqual(rampSets(32.5, 1), [{ weight: 13, reps: 8 }, { weight: 20, reps: 5 }]); // 19.5 rounds to 20
  assert.deepEqual(rampSets(140, 5), [{ weight: 55, reps: 8 }, { weight: 85, reps: 5 }]); // 56 → 55, 84 → 85
  const w = buildWarmup([lift('Squat', ['Quads'], 100), lift('Bench Press', ['Chest'], 80)], { fmt: (kg) => `${kg} kg` });
  assert.equal(w[2].title, 'Ramp-up sets: Squat');
  assert.equal(w[2].detail, '40 kg × 8, then 60 kg × 5. Lighter than your working sets.');
});

test('warm-up: a pound step gives whole pound plates', () => {
  const kg135 = 61.2349; // 135 lb as stored
  const sets = rampSets(kg135, LB5);
  const lb = (kg) => Math.round((kg / 0.45359237) * 100) / 100;
  assert.deepEqual(sets.map((s) => lb(s.weight) % 5), [0, 0], `whole 5 lb steps: ${sets.map((s) => lb(s.weight))}`);
  assert.deepEqual(sets.map((s) => Math.round(lb(s.weight))), [55, 80]);
});

test('warm-up: light, bodyweight and unknown weights never give a ramp set at or above the working weight', () => {
  assert.deepEqual(rampSets(null, 2.5), []);
  assert.deepEqual(rampSets(0, 2.5), []); // bodyweight
  assert.deepEqual(rampSets(5, 2.5), [{ weight: 2.5, reps: 8 }]); // 60% rounds to 2.5 again: one set
  assert.deepEqual(rampSets(2.5, 2.5), []); // 40% → 0, 60% → 2.5 = the working weight
  assert.equal(buildWarmup([lift('Pull-up', ['Back'], 0)])[2].detail, '1–2 light sets of Pull-up before your working sets.');
  assert.equal(roundToStep(41.3, 0), 41.3);
});

// ---------------- state ----------------
const TODAY = '2026-11-20';
const day = (extra = {}) => ({
  ...newSession(TODAY, DEFAULT_SETTINGS, 'Upper'),
  exercises: [newExercise('Squat', [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }])],
  ...extra,
});

test('warm-up state: absent means untouched; bad values are dropped', () => {
  assert.deepEqual(warmupOf(day()), { done: false, startedAt: null });
  assert.equal(normalizeWarmup(undefined), null);
  assert.equal(normalizeWarmup([]), null);
  assert.deepEqual(normalizeWarmup({ done: 'yes', startedAt: -4 }), { done: false, startedAt: null });
  assert.deepEqual(normalizeWarmup({ done: true, startedAt: 1000, extra: 1 }), { done: true, startedAt: 1000 });
});

test('Start starts the warm-up and the workout timer; a second Start keeps the first time', () => {
  const s = day();
  Object.assign(s, startWarmup(s, 5000));
  assert.deepEqual(s.warmup, { done: false, startedAt: 5000 });
  assert.equal(s.startedAt, 5000, 'session time includes the warm-up');
  Object.assign(s, startWarmup(s, 9000));
  assert.equal(s.startedAt, 5000);
  assert.equal(s.warmup.startedAt, 5000);
});

test('Start keeps a timer that was already running', () => {
  const s = day({ startedAt: 1000 });
  Object.assign(s, startWarmup(s, 5000));
  assert.equal(s.startedAt, 1000);
  assert.equal(s.warmup.startedAt, 5000);
});

test('ticking without Start starts the workout clock but invents no warm-up times; unticking stops nothing and keeps every set', () => {
  const s = day();
  s.exercises[0].sets[0].done = true;
  const sets = structuredClone(s.exercises);
  Object.assign(s, setWarmupDone(s, true, 2000));
  assert.deepEqual(s.warmup, { done: true, startedAt: null }, '1.19.1: no Start = End = now');
  assert.equal(s.startedAt, 2000);
  Object.assign(s, setWarmupDone(s, false, 8000));
  assert.deepEqual(s.warmup, { done: false, startedAt: null }, 'unticked: back to not started');
  assert.equal(s.startedAt, 2000);
  // Started, then ticked: the end time is set; unticking clears it.
  Object.assign(s, startWarmup(s, 9000));
  Object.assign(s, setWarmupDone(s, true, 12000));
  assert.deepEqual(s.warmup, { done: true, startedAt: 9000, endedAt: 12000 }, 'ticking sets the end time');
  Object.assign(s, setWarmupDone(s, false, 13000));
  assert.deepEqual(s.warmup, { done: false, startedAt: 9000 }, 'unticking clears the end time');
  assert.deepEqual(s.exercises, sets, 'logged sets untouched');
  // Unticking an untouched warm-up starts nothing.
  const u = day();
  Object.assign(u, setWarmupDone(u, false, 3000));
  assert.equal(u.startedAt, null);
  assert.equal(u.warmup.startedAt, null);
});

test('shown on every day with a workout (1.18.1): past, today, planned; a rest day only with exercises or cardio', () => {
  for (const when of ['today', 'past', 'future']) assert.equal(showsWarmup(day(), when), true, when);
  assert.equal(showsWarmup(day({ exercises: [{ kind: 'cardio', name: 'Treadmill', sets: [], cardio: {} }] }), 'today'), true, 'cardio-only day');
  assert.equal(showsWarmup(day({ exercises: [] }), 'future'), true, 'a workout with no exercises yet');
  assert.equal(showsWarmup(day({ type: null }), 'past'), true, 'no session type');
  assert.equal(showsWarmup(day({ type: 'Break', exercises: [] }), 'today'), false, 'a rest day');
  assert.equal(showsWarmup(day({ type: 'Break', exercises: [{ kind: 'cardio', name: 'Walking', sets: [], cardio: {} }] }), 'past'), true, 'a rest day with cardio');
  assert.equal(showsWarmup(null, 'today'), false, 'no workout');
});

test('require warm-up: off by default; locks today until ticked; never past, future or imports', () => {
  const on = { ...DEFAULT_SETTINGS, requireWarmup: true };
  assert.equal(DEFAULT_SETTINGS.requireWarmup, false);
  assert.equal(warmupLocks(day(), 'today', DEFAULT_SETTINGS), false, 'off by default');
  assert.equal(warmupLocks(day(), 'today', on), true);
  assert.equal(warmupLocks(day(), 'past', on), false);
  assert.equal(warmupLocks(day(), 'future', on), false);
  const s = day();
  Object.assign(s, startWarmup(s, 1));
  assert.equal(warmupLocks(s, 'today', on), true, 'started is not done');
  Object.assign(s, setWarmupDone(s, true, 2));
  assert.equal(warmupLocks(s, 'today', on), false, 'ticked: unlocked');
  Object.assign(s, setWarmupDone(s, false, 3));
  assert.equal(warmupLocks(s, 'today', on), true, 'unticked again: locked again (sets stay)');
  // An imported workout (or one logged before the setting was on): sets ticked, warm-up never touched → left alone.
  const imported = day();
  imported.exercises[0].sets[0].done = true;
  assert.equal(warmupLocks(imported, 'today', on), false);
});

// ---------------- not a set: no count, volume, PR or consistency change ----------------
test('the warm-up changes no set count, volume, record or PR', () => {
  const prev = { ...newSession('2026-11-13', DEFAULT_SETTINGS, 'Upper'), exercises: [newExercise('Squat', [{ weight: 90, reps: 5 }])] };
  prev.exercises[0].sets[0].done = true;
  const s = day();
  s.exercises[0].sets.forEach((x) => { x.done = true; });
  const all = [prev, s];
  const before = { count: sessionSetCount(s), volume: sessionVolume(s), records: exerciseRecords(all, 'squat', TODAY), prs: prsForSession(all, s, TODAY) };
  assert.equal(before.count, 2);
  assert.equal(before.volume, 1000);
  assert.ok(before.records && before.records.sessions === 2, 'records see both days');
  assert.equal(before.prs.size, 1, 'a PR to compare');
  Object.assign(s, startWarmup(s, 1), setWarmupDone(s, true, 2));
  assert.equal(sessionSetCount(s), before.count);
  assert.equal(sessionVolume(s), before.volume);
  assert.deepEqual(exerciseRecords(all, 'squat', TODAY), before.records);
  assert.deepEqual(JSON.stringify([...prsForSession(all, s, TODAY)]), JSON.stringify([...before.prs]));
  assert.equal(s.exercises.length, 1, 'never an exercise');
});

// ---------------- stored record, backup, import ----------------
test('stored with the workout: survives normalise, upgrade, export → import; absent stays absent', () => {
  const s = { ...day(), warmup: { done: true, startedAt: 1234 } };
  assert.deepEqual(normalizeSession(s).warmup, { done: true, startedAt: 1234 });
  assert.equal('warmup' in normalizeSession(day()), false, 'no field on records that never had one');
  assert.equal('warmup' in normalizeSession({ ...day(), warmup: 'junk' }), false);
  // An older stored record (v11, no field) upgrades without a migration step of its own.
  assert.equal('warmup' in upgradeSessionRecord({ ...day(), v: 11 }).session, false);
  // JSON backup round trip.
  const file = JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, settings: { requireWarmup: true }, sessions: [s] }));
  const back = migrateBackup(file, TODAY);
  assert.deepEqual(back.sessions[0].warmup, { done: true, startedAt: 1234 });
  assert.equal(back.settings.requireWarmup, true);
  assert.equal(pickSettings({ requireWarmup: 'yes' }).requireWarmup, undefined);
  // Two sessions on one date in a file: the warm-up of either is kept.
  assert.deepEqual(mergeSessions(normalizeSession(day()), normalizeSession(s)).warmup, { done: true, startedAt: 1234 });
});

test('copy to another date never carries the warm-up (it belongs to that day)', () => {
  const s = { ...day(), warmup: { done: true, startedAt: 1234 }, startedAt: 1234 };
  const c = copySessionTo(s, '2026-11-27', [s], DEFAULT_SETTINGS, TODAY);
  assert.equal(c.warmup, undefined);
  assert.equal(c.startedAt, null);
});
