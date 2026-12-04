// 1.19: compound/isolation, rest between sets and between exercises.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REST_DEFAULTS, restSettings, guessMechanic, mechanicOf, isHeavy, baseRest, restBetweenSets, restAfter, MECHANICS,
} from '../js/rest.js';
import { SUPPLEMENT } from '../js/supplement.js';

const LIB = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url), 'utf8'));
const entry = (name) => LIB.find((e) => e.name === name);
const mech = (name) => mechanicOf({ entry: entry(name), name });

test('the library has no compound/isolation field, so every entry is worked out', () => {
  const fields = new Set(LIB.flatMap((e) => Object.keys(e)));
  assert.deepEqual([...fields].sort(), ['category', 'equipment', 'id', 'level', 'name', 'primaryMuscles', 'secondaryMuscles']);
  assert.ok(LIB.every((e) => MECHANICS.includes(mechanicOf({ entry: e, name: e.name }))));
});

test('classification: the big lifts are compound, single-joint moves isolation', () => {
  for (const n of ['Barbell Squat', 'Barbell Deadlift', 'Barbell Bench Press - Medium Grip', 'Standing Military Press', 'Arnold Dumbbell Press',
    'Bent Over Barbell Row', 'Seated Cable Rows', 'Wide-Grip Lat Pulldown', 'Pullups', 'Romanian Deadlift', 'Leg Press', 'Barbell Hip Thrust',
    'Dips - Triceps Version', 'Barbell Lunge', 'Chin-Up']) assert.equal(mech(n), 'compound', n);
  for (const n of ['Side Lateral Raise', 'Dumbbell Bicep Curl', 'Triceps Pushdown', 'Leg Extensions', 'Lying Leg Curls', 'Standing Calf Raises',
    'Butterfly', 'Face Pull', 'Cable Crunch', 'Barbell Shrug', 'Hammer Curls', 'EZ-Bar Skullcrusher', 'Calf Press', 'Cable Crossover',
    'Thigh Abductor', 'Hanging Leg Raise']) assert.equal(mech(n), 'isolation', n);
});

test('classification fallback: the muscle count when the name says nothing; strength sports are compound', () => {
  assert.equal(guessMechanic({ name: 'Mystery Move', muscles: 3 }), 'compound', 'several muscles = several joints');
  assert.equal(guessMechanic({ name: 'Mystery Move', muscles: 2 }), 'isolation');
  assert.equal(guessMechanic({ name: 'Mystery Move', category: 'powerlifting', muscles: 1 }), 'compound');
  assert.equal(guessMechanic({ name: 'Cable Curl', muscles: 4 }), 'isolation', 'a one-joint movement wins over the muscle count');
});

test('classification: your choice wins; the supplement list carries its own; custom exercises use their muscles', () => {
  assert.equal(mechanicOf({ record: { name: 'Dumbbell Bicep Curl', mechanic: 'compound' }, entry: entry('Dumbbell Bicep Curl') }), 'compound');
  assert.equal(mechanicOf({ record: { name: 'Barbell Squat', mechanic: 'isolation' }, entry: entry('Barbell Squat') }), 'isolation');
  assert.ok(SUPPLEMENT.every((e) => MECHANICS.includes(e.mechanic)), 'every supplement entry says which it is');
  assert.equal(mechanicOf({ entry: SUPPLEMENT.find((e) => e.name === 'Bulgarian Split Squat') }), 'compound');
  assert.equal(mechanicOf({ entry: SUPPLEMENT.find((e) => e.name === 'Cable Lateral Raise') }), 'isolation');
  assert.equal(mechanicOf({ record: { name: 'Thing', primary: ['Biceps'], secondary: [] } }), 'isolation');
  assert.equal(mechanicOf({ record: { name: 'Thing', primary: ['Back'], secondary: ['Biceps'] } }), 'compound');
  assert.equal(mechanicOf({ name: 'Sled Row' }), 'compound', 'nothing known but the name');
});

test('rest defaults: Compound 2:30, Isolation 1:15, +30 s heavy, 1:30 between exercises; each editable', () => {
  assert.deepEqual(REST_DEFAULTS, { restCompound: 150, restIsolation: 75, restHeavyBonus: 30, restBetweenExercises: 90 });
  assert.deepEqual(restSettings({}), REST_DEFAULTS);
  assert.deepEqual(restSettings({ restCompound: 180, restIsolation: 60, restHeavyBonus: 0, restBetweenExercises: 120 }),
    { restCompound: 180, restIsolation: 60, restHeavyBonus: 0, restBetweenExercises: 120 });
  assert.deepEqual(restSettings({ restCompound: 5, restIsolation: 'x', restHeavyBonus: -1, restBetweenExercises: 1000 }), REST_DEFAULTS, 'bad values fall back');
});

const set = (reps, extra = {}) => ({ weight: 50, reps, done: false, type: 'working', ...extra });

test('rest between sets: by type, +30 s when the set done or the next one is heavy (5 reps or fewer)', () => {
  const ex = { restSeconds: null };
  assert.equal(restBetweenSets(ex, 'compound', {}, set(8), set(8)), 150);
  assert.equal(restBetweenSets(ex, 'isolation', {}, set(12), set(12)), 75);
  assert.equal(restBetweenSets(ex, 'compound', {}, set(5), set(8)), 180, 'logged 5 reps: heavy');
  assert.equal(restBetweenSets(ex, 'compound', {}, set(8), set(3)), 180, 'next set planned at 3: heavy');
  assert.equal(restBetweenSets(ex, 'isolation', {}, set(4), null), 105);
  assert.equal(restBetweenSets(ex, 'compound', {}, set(5, { type: 'warmup' }), set(8)), 150, 'a warm-up set is never heavy');
  assert.equal(isHeavy(set(0)), false, 'no reps yet');
  assert.equal(restBetweenSets(ex, 'compound', { restCompound: 200, restHeavyBonus: 45 }, set(3), set(3)), 245, 'the settings');
});

test('rest between sets: the exercise’s own rest (the rest pill) wins, with no heavy extra', () => {
  const ex = { restSeconds: 60 };
  assert.equal(baseRest(ex, 'compound', {}), 60);
  assert.equal(restBetweenSets(ex, 'compound', {}, set(3), set(3)), 60);
  assert.equal(baseRest({ restSeconds: null }, 'compound', {}), 150);
  assert.equal(baseRest({ restSeconds: null }, 'isolation', { restIsolation: 90 }), 90);
});

test('after a set: the next set of this exercise, the next exercise, or nothing (no rest after the final set)', () => {
  const squat = { name: 'Squat', restSeconds: null, sets: [set(5, { done: true }), set(5), set(5), set(5)] };
  const pull = { name: 'Lat Pulldown', restSeconds: null, sets: [set(10), set(10)] };
  const isDone = (e) => (e.kind === 'cardio' ? !!e.cardio?.done : e.sets.length > 0 && e.sets.every((s) => s.done));
  const exercises = [squat, pull];
  assert.deepEqual(restAfter({ exercises, ex: squat, i: 0, mechanic: 'compound', settings: {}, isDone }),
    { kind: 'set', seconds: 180, setIndex: 1, setNo: 2, setCount: 4 }, 'heavy compound: 2:30 + 30 s, before set 2 of 4');
  squat.sets.forEach((s) => { s.done = true; });
  assert.deepEqual(restAfter({ exercises, ex: squat, i: 3, mechanic: 'compound', settings: {}, isDone }),
    { kind: 'exercise', seconds: 90, next: pull }, 'last set: the rest between exercises');
  assert.equal(restAfter({ exercises, ex: squat, i: 3, mechanic: 'compound', settings: { restBetweenExercises: 120 }, isDone }).seconds, 120);
  pull.sets.forEach((s) => { s.done = true; });
  assert.deepEqual(restAfter({ exercises, ex: pull, i: 1, mechanic: 'compound', settings: {}, isDone }), { kind: 'none' }, 'the final set of the workout');
  // A set skipped earlier in the exercise comes next when the later ones are done.
  const curl = { restSeconds: null, sets: [set(10), set(10, { done: true }), set(10, { done: true })] };
  assert.equal(restAfter({ exercises: [curl], ex: curl, i: 2, mechanic: 'isolation', settings: {}, isDone }).setNo, 1);
  // Cardio left: it's the next exercise.
  const run = { kind: 'cardio', name: 'Treadmill', sets: [], cardio: { done: false } };
  assert.equal(restAfter({ exercises: [pull, run], ex: pull, i: 1, mechanic: 'compound', settings: {}, isDone }).next, run);
});
