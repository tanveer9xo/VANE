// 1.21.1: dumbbell weights are per dumbbell ("kg each"); an optional per-exercise "Count both dumbbells in volume" doubles
// only the volume totals shown. And "Volume +X kg vs last time" compares with the same slot (or similar reps), never a
// heavy day with a light one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pairedByDefault, countsBoth, volumeFactor, isDumbbellRecord } from '../js/dumbbell.js';
import {
  setVolumeFactor, sessionVolume, exerciseHistory, volumeCompare, volumePRsForSession, prsForSession, epley, exerciseRecords, weekStats,
} from '../js/stats.js';
import { volumeVsComparable, pickSource } from '../js/slots.js';
import { setTargets, suggest } from '../js/progression.js';
import { newSession, migrateBackup, SCHEMA_VERSION } from '../js/model.js';
import { normalizeCatalogRecord, recordFromLibrary } from '../js/library.js';
import { withSupplement } from '../js/supplement.js';
import { normaliseName } from '../js/library.js';
import { weeklyReview } from '../js/review.js';

const TODAY = '2026-11-20';
const LIB = withSupplement(JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url))), normaliseName);
const set = (weight, reps, type = 'working') => ({ weight, reps, done: true, type });
const ex = (name, sets, extra = {}) => ({ id: `x-${Math.random()}`, name, target: null, weightStep: null, restSeconds: null, hintDismissed: false, note: '', sets, ...extra });
const day = (date, exercises, type = 'Push') => ({ ...newSession(date, undefined, type), exercises });
const rec = (name, equipment = 'dumbbell', extra = {}) => normalizeCatalogRecord({ name, primary: ['Chest'], equipment, ...extra });
/** Doubles the named exercises' volume, as the store does from your catalog. */
const doubling = (...keys) => setVolumeFactor((k) => (keys.includes(k) ? 2 : 1));

test('paired by default: the clearly two-dumbbell exercises; one-dumbbell ones are not', () => {
  for (const n of ['Dumbbell Bench Press', 'Incline Dumbbell Press', 'Incline DB Press', 'DB Chest Press', 'Dumbbell Shoulder Press', 'Seated Dumbbell Press',
    'Arnold Dumbbell Press', 'Dumbbell Bicep Curl', 'Biceps Curl', 'Hammer Curls', 'Alternate Hammer Curl', 'Incline Dumbbell Curl', 'Side Lateral Raise',
    'Lateral Raise', 'Dumbbell Flyes', 'Incline Dumbbell Flyes', 'Reverse Flyes', 'Dumbbell Lunges', 'Dumbbell Rear Lunge', 'Split Squat with Dumbbells',
    'Bulgarian Split Squat', 'Stiff-Legged Dumbbell Deadlift', 'DB RDL', 'Dumbbell Shrug', 'Incline Dumbbell Bench With Palms Facing In']) {
    assert.equal(pairedByDefault(n), true, `${n}: on`);
  }
  for (const n of ['Goblet Squat', 'One-Arm Dumbbell Row', 'Straight-Arm Dumbbell Pullover', 'Bent-Arm Dumbbell Pullover', 'Concentration Curls',
    'One Arm Dumbbell Preacher Curl', 'Dumbbell One-Arm Shoulder Press', 'One-Arm Side Laterals', 'Seated Triceps Press', 'Tricep Dumbbell Kickback',
    'Palms-Up Dumbbell Wrist Curl Over A Bench', 'Dumbbell Squat', 'Dumbbell Squat To A Bench', 'Bent Over Two-Dumbbell Row', 'Single-Arm Cable Triceps Pushdown']) {
    assert.equal(pairedByDefault(n), false, `${n}: off`);
  }
});

test('the setting: dumbbell exercises only, your choice wins, off for anything else', () => {
  assert.equal(countsBoth(rec('Dumbbell Bench Press')), true);
  assert.equal(countsBoth(rec('One-Arm Dumbbell Row')), false);
  assert.equal(countsBoth(rec('Dumbbell Bench Press', 'dumbbell', { bothDumbbells: false })), false, 'turned off');
  assert.equal(countsBoth(rec('One-Arm Dumbbell Row', 'dumbbell', { bothDumbbells: true })), true, 'turned on');
  assert.equal(countsBoth(rec('Barbell Curl', 'barbell', { bothDumbbells: true })), false, 'not a dumbbell exercise');
  assert.equal(countsBoth(null), false);
  // A name you log that isn't the library's: the library entry's name counts too.
  assert.equal(countsBoth(rec('Incline DB Press'), 'Incline Dumbbell Press'), true);
  assert.equal(countsBoth(rec('My press'), 'One Arm Dumbbell Bench Press'), false, 'one-arm in either name: off');
  assert.equal(volumeFactor(rec('Hammer Curls')), 2);
  assert.equal(volumeFactor(rec('Leg Press', 'machine')), 1);
  assert.equal(isDumbbellRecord(recordFromLibrary(LIB.find((e) => e.name === 'Hammer Curls'))), true);
  assert.equal(isDumbbellRecord(rec('Leg Press', 'machine')), false);
  // In the catalog record and backups: optional, only true or false.
  assert.equal(normalizeCatalogRecord({ name: 'Hammer Curls', bothDumbbells: 'yes' }).bothDumbbells, undefined);
  assert.equal(normalizeCatalogRecord({ name: 'Hammer Curls', bothDumbbells: false }).bothDumbbells, false);
});

test('counting both dumbbells doubles the volume totals and nothing else', () => {
  const s1 = day('2026-11-13', [ex('Hammer Curls', [set(15, 10), set(15, 10)]), ex('Bench', [set(60, 8)])]);
  const s2 = day('2026-11-18', [ex('Hammer Curls', [set(15, 12), set(15, 11)]), ex('Bench', [set(60, 8)])]);
  const all = [s1, s2];
  const plain = { vol: sessionVolume(s2), hist: exerciseHistory(all, 'hammer curls', { today: TODAY }), cmp: volumeCompare(all, s2, 'hammer curls', TODAY),
    prs: prsForSession(all, s2, TODAY), vprs: volumePRsForSession(all, s2, TODAY), recs: exerciseRecords(all, 'hammer curls', TODAY) };
  doubling('hammer curls');
  try {
    assert.equal(sessionVolume(s2), plain.vol + 345, 'the curls count twice: 15 × 23 more');
    const hist = exerciseHistory(all, 'hammer curls', { today: TODAY });
    assert.deepEqual(hist.map((h) => h.volume), plain.hist.map((h) => h.volume * 2));
    assert.deepEqual(hist.map((h) => h.isVolumePR), plain.hist.map((h) => h.isVolumePR), 'the Volume PR rule gives the same answer');
    assert.deepEqual(hist.map((h) => [h.best, h.top, h.sets]), plain.hist.map((h) => [h.best, h.top, h.sets]), 'e1RM and top set: per dumbbell');
    const cmp = volumeCompare(all, s2, 'hammer curls', TODAY);
    assert.deepEqual([cmp.volume, cmp.delta, cmp.isPR], [plain.cmp.volume * 2, plain.cmp.delta * 2, plain.cmp.isPR]);
    assert.deepEqual(prsForSession(all, s2, TODAY), plain.prs, 'set PRs unchanged');
    assert.equal(volumePRsForSession(all, s2, TODAY).size, plain.vprs.size);
    assert.deepEqual(exerciseRecords(all, 'hammer curls', TODAY).buckets ?? null, plain.recs.buckets ?? null);
    assert.equal(epley(15, 10), 20, 'est. 1RM from the per-dumbbell weight');
    // Targets and hints read the logged (per-dumbbell) weights.
    assert.equal(suggest([set(15, 12), set(15, 12)], { repsMin: 8, repsMax: 12 }, 2).weight, 17);
    assert.equal(setTargets([set(15, 10)], { repsMin: 8, repsMax: 12 }, 2, [{ weight: 15, reps: null, done: false, type: 'working' }])[0].weight, 15);
    // Weekly totals and the review count both.
    const st = weekStats(all, TODAY, 1);
    assert.equal(st.thisWeek.volume, sessionVolume(s2));
    assert.equal(weeklyReview({ sessions: all, getSession: () => null, schedule: [], body: [], start: '2026-11-16', today: TODAY }).volume, sessionVolume(s2));
    // Stored sets are untouched.
    assert.deepEqual(s2.exercises[0].sets.map((x) => x.weight), [15, 15]);
  } finally { setVolumeFactor(null); }
  assert.equal(sessionVolume(s2), plain.vol, 'back to plain totals');
});

// ---------- B: volume vs the same slot ----------
const SLOT_H = 'sl-heavy';
const SLOT_L = 'sl-light';
const heavy = { name: 'Leg Press', slot: SLOT_H, target: { sets: 3, repsMin: 8, repsMax: 10 } };
const light = { name: 'Leg Press', slot: SLOT_L, target: { sets: 4, repsMin: 10, repsMax: 12 } };
const lp = (sets, slot) => ex('Leg Press', sets, slot ? { slot } : {});

test('volume vs last time: the same slot, never a heavy day against a light one', () => {
  const mon = day('2026-11-16', [lp([set(200, 10), set(200, 10), set(200, 10)], SLOT_H)], 'A');
  const thu = day('2026-11-19', [lp([set(160, 12), set(160, 12), set(160, 12), set(160, 12)], SLOT_L)], 'B');
  const nextMon = day('2026-11-23', [lp([set(202.5, 9), set(202.5, 9), set(202.5, 8)], SLOT_H)], 'A');
  const c = volumeVsComparable([mon, thu, nextMon], nextMon, { ...heavy }, '2026-11-23');
  assert.equal(c.last.date, '2026-11-16', 'Monday against Monday, not Thursday');
  assert.equal(c.delta, 202.5 * 26 - 6000);
  assert.equal(c.source, 'slot');
  // The old rule would have compared with Thursday (7680 kg).
  assert.equal(volumeCompare([mon, thu, nextMon], nextMon, 'leg press', '2026-11-23').last.date, '2026-11-19');
  const nextThu = day('2026-11-26', [lp([set(165, 12), set(165, 11), set(165, 11), set(165, 10)], SLOT_L)], 'B');
  const t = volumeVsComparable([mon, thu, nextMon, nextThu], nextThu, light, '2026-11-26');
  assert.equal(t.last.date, '2026-11-19');
});

test('volume vs last time: no slot history → similar reps; nothing comparable → no number', () => {
  const old = day('2026-11-02', [lp([set(190, 9), set(190, 9)])], 'Legs');
  const lightOld = day('2026-11-05', [lp([set(150, 15), set(150, 15)])], 'Legs');
  const now = day('2026-11-09', [lp([set(195, 9), set(195, 9)], SLOT_H)], 'A');
  const c = volumeVsComparable([old, lightOld, now], now, heavy, '2026-11-09');
  assert.equal(c.source, 'range');
  assert.equal(c.last.date, '2026-11-02', 'the 9-rep day, not the 15-rep one');
  // Only a 15-rep day before: nothing comparable for an 8–10 slot.
  const none = volumeVsComparable([lightOld, now], now, heavy, '2026-11-09');
  assert.equal(none.last, null);
  assert.equal(none.delta, null, 'no misleading number');
  assert.equal(none.source, null);
  // No rep range and no slot history: nothing to compare with either.
  const bw = day('2026-11-02', [ex('Pushups', [set(0, 20)])], 'Push');
  const bwNow = day('2026-11-09', [ex('Pushups', [set(0, 22)], { slot: 'sl-p' })], 'C');
  assert.equal(volumeVsComparable([bw, bwNow], bwNow, { name: 'Pushups', slot: 'sl-p', target: { sets: 3, repsMin: null, repsMax: null } }, '2026-11-09').last, null);
});

test('volume vs last time: the Volume PR still looks at every session of the exercise', () => {
  const big = day('2026-11-05', [lp([set(150, 15), set(150, 15), set(150, 15)])], 'Legs'); // 6750, 3 sets
  const now = day('2026-11-09', [lp([set(200, 10), set(200, 10), set(200, 10), set(200, 9)], SLOT_H)], 'A'); // 7800, 4 sets
  const nowFew = day('2026-11-09', [lp([set(240, 10), set(240, 10), set(240, 10)], SLOT_H)], 'A'); // 7200, 3 sets
  assert.equal(volumeVsComparable([big, now], now, heavy, '2026-11-09').isPR, false, 'more sets than the record: no PR (unchanged rule)');
  const c = volumeVsComparable([big, nowFew], nowFew, heavy, '2026-11-09');
  assert.equal(c.isPR, true, 'a PR across slots');
  assert.equal(c.delta, null, 'but no "vs last time": the record day is a light one');
  // Both dumbbells: the comparison doubles both sides.
  doubling('leg press');
  try {
    const prev = day('2026-11-02', [lp([set(190, 9), set(190, 9)])], 'Legs');
    const d = volumeVsComparable([prev, nowFew], nowFew, heavy, '2026-11-09');
    assert.equal(d.delta, (7200 - 3420) * 2);
  } finally { setVolumeFactor(null); }
});

test('pickSource in compare mode: slot, then similar reps; never an estimate or "any"', () => {
  const lightOld = day('2026-11-05', [lp([set(150, 15)])], 'Legs');
  assert.equal(pickSource({ sessions: [lightOld], ex: heavy, date: '2026-11-09', today: '2026-11-09' }).kind, 'estimate');
  assert.equal(pickSource({ sessions: [lightOld], ex: heavy, date: '2026-11-09', today: '2026-11-09', compare: true }), null);
  const slotDay = day('2026-11-02', [lp([set(200, 8)], SLOT_H)], 'A');
  assert.equal(pickSource({ sessions: [slotDay], ex: { ...heavy, target: null }, date: '2026-11-09', today: '2026-11-09', compare: true }).kind, 'slot', 'no rep range: its own slot still counts');
});

test('backups: the setting round-trips; files without it import with the defaults', () => {
  const file = { schemaVersion: SCHEMA_VERSION, sessions: [], exercises: [
    { name: 'Hammer Curls', libId: 'Hammer_Curls', primary: ['Biceps'], secondary: [], equipment: 'dumbbell', bothDumbbells: false },
    { name: 'One-Arm Dumbbell Row', primary: ['Upper back'], equipment: 'dumbbell', bothDumbbells: true },
    { name: 'Dumbbell Shrug', primary: ['Traps'], equipment: 'dumbbell' },
  ] };
  const back = migrateBackup(JSON.parse(JSON.stringify(file)), TODAY);
  assert.deepEqual(back.exercises.map((r) => [r.name, r.bothDumbbells]), [['Hammer Curls', false], ['One-Arm Dumbbell Row', true], ['Dumbbell Shrug', undefined]]);
  assert.deepEqual(back.exercises.map((r) => countsBoth(r)), [false, true, true], 'no setting: the default (shrugs count as paired)');
  const v5 = migrateBackup({ schemaVersion: 5, sessions: [], exercises: [{ name: 'Hammer Curls', primary: ['Biceps'], equipment: 'dumbbell' }] }, TODAY);
  assert.equal(countsBoth(v5.exercises[0]), true);
  assert.equal(SCHEMA_VERSION, 12, 'no schema bump');
});
