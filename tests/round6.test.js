// 1.18: warm-up times, reordering a day, exercise search, Volume PRs, next-set targets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  hhmm, timeOnDate, checkWarmupTimes, setWarmupTimes, setWarmupDone, startWarmup, warmupDuration, workoutStartedAt, workoutElapsed,
  normalizeWarmup, warmupLocks, warmupPos, setWarmupPos, buildWarmup, showsWarmup,
} from '../js/warmup.js';
import {
  normalizeSession, mergeSessions, migrateBackup, normalizeTemplates, DEFAULT_SETTINGS, SCHEMA_VERSION, newSession, newExercise,
} from '../js/model.js';
import { moveItem, dayOrder, applyDayOrder, reorderTemplate, WARMUP_ID } from '../js/plan.js';
import { searchWords, itemWords, scoreItem, editDistance } from '../js/search.js';
import { SUPPLEMENT, withSupplement } from '../js/supplement.js';
import { normaliseName } from '../js/library.js';
import { DATASET_TO_GROUP, EQUIPMENT } from '../js/muscles.js';
import {
  exerciseHistory, exerciseRecords, prsForSession, volumeCompare, volumePRsForSession, isVolumePR, sessionVolume, sessionSetCount,
} from '../js/stats.js';
import { setTargets, targetHit } from '../js/progression.js';
import { startState } from '../js/timer.js';

const TODAY = '2026-11-20';
const at = (h, m) => new Date(2026, 10, 20, h, m).getTime();
const W = (weight, reps, extra = {}) => ({ weight, reps, done: true, type: 'working', ...extra });
const day = (date, sets, name = 'Squat', extra = {}) => ({
  ...newSession(date, DEFAULT_SETTINGS, 'Legs'), exercises: [{ ...newExercise(name, []), id: `${name}-${date}`, sets }], ...extra,
});

// =====================================================================================================
// 1. Warm-up times
// =====================================================================================================
test('warm-up times: hh:mm both ways, on the session’s own date', () => {
  assert.equal(hhmm(at(9, 5)), '09:05');
  assert.equal(hhmm(at(23, 59)), '23:59');
  assert.equal(hhmm(null), '');
  assert.equal(timeOnDate(TODAY, '09:05'), at(9, 5));
  assert.equal(timeOnDate('2026-11-19', '18:30'), new Date(2026, 10, 19, 18, 30).getTime());
  for (const bad of ['', '9:5', '24:00', '12:60', 'nine', null]) assert.equal(timeOnDate(TODAY, bad), null, String(bad));
  assert.equal(timeOnDate('nope', '09:00'), null);
});

test('warm-up times: Start and tick set them; the duration follows', () => {
  const s = day(TODAY, [W(100, 5, { done: false })]);
  Object.assign(s, startWarmup(s, at(9, 0)));
  assert.equal(warmupDuration(s, at(9, 4)), 4 * 60000, 'running: start to now');
  Object.assign(s, setWarmupDone(s, true, at(9, 12)));
  assert.deepEqual(s.warmup, { done: true, startedAt: at(9, 0), endedAt: at(9, 12) });
  assert.equal(warmupDuration(s, at(10, 0)), 12 * 60000, 'done: start to end, not to now');
  assert.equal(warmupDuration(day(TODAY, []), at(9, 0)), null, 'not started');
});

test('warm-up times: typed in after the fact; checks', () => {
  const now = at(10, 0);
  assert.equal(checkWarmupTimes(at(9, 0), at(9, 10), now), null);
  assert.equal(checkWarmupTimes(at(9, 0), null, now), null, 'a start alone is fine');
  assert.equal(checkWarmupTimes(null, null, now), null, 'clearing both is fine');
  assert.match(checkWarmupTimes(null, at(9, 10), now), /start time too/);
  assert.match(checkWarmupTimes(at(9, 10), at(9, 0), now), /before the start/);
  assert.match(checkWarmupTimes(at(10, 30), null, now), /hasn’t happened/);
  assert.match(checkWarmupTimes(at(9, 0), at(10, 5), now), /hasn’t happened/);
  const s = day(TODAY, [W(100, 5)]);
  Object.assign(s, setWarmupTimes(s, at(8, 50), at(9, 2)));
  assert.deepEqual(s.warmup, { done: true, startedAt: at(8, 50), endedAt: at(9, 2), manual: true }, 'an end time marks it done');
  Object.assign(s, setWarmupTimes(s, at(8, 50), null));
  assert.equal(s.warmup.done, false, 'clearing the end time: not done');
  assert.equal('endedAt' in s.warmup, false);
  assert.equal(s.exercises[0].sets.length, 1, 'sets untouched');
});

test('total workout time runs from the warm-up start to the finish, warm-up included', () => {
  // Start tapped at 9:00, finished 10:00: an hour.
  const a = day(TODAY, [W(100, 5)]);
  Object.assign(a, startWarmup(a, at(9, 0)));
  Object.assign(a, setWarmupDone(a, true, at(9, 10)));
  a.finishedAt = at(10, 0);
  assert.equal(workoutStartedAt(a), at(9, 0));
  assert.equal(workoutElapsed(a, at(11, 0)), 60 * 60000, 'to the finish, not to now');
  // A set ticked at 9:20 before the warm-up was started at 9:30: the earlier one counts.
  const b = day(TODAY, [W(100, 5)], 'Squat', { startedAt: at(9, 20) });
  Object.assign(b, startWarmup(b, at(9, 30)));
  assert.equal(workoutStartedAt(b), at(9, 20));
  // Typed in (1.18.1): a later warm-up start never cuts off the set ticked at 9:20; an earlier one moves the start.
  Object.assign(b, setWarmupTimes(b, at(9, 25), at(9, 35)));
  assert.equal(workoutStartedAt(b), at(9, 20));
  Object.assign(b, setWarmupTimes(b, at(9, 10), at(9, 35)));
  assert.equal(workoutStartedAt(b), at(9, 10));
  assert.equal(b.startedAt, at(9, 10), 'the workout clock itself moves earlier');
  // Forgot everything, typed it all in afterwards (no Start, nothing timed): still a total.
  const c = day(TODAY, [W(100, 5)], 'Squat', { finishedAt: at(10, 30) });
  assert.equal(workoutElapsed(c, at(11, 0)), null, 'never timed');
  Object.assign(c, setWarmupTimes(c, at(9, 0), at(9, 15)));
  assert.equal(workoutElapsed(c, at(11, 0)), 90 * 60000);
});

test('an earlier day: ticking only changes the mark; its times stay as typed', () => {
  const s = day('2026-11-19', [W(100, 5)], 'Squat', { warmup: { done: false, startedAt: 1000, endedAt: 2000, manual: true } });
  Object.assign(s, setWarmupDone(s, true, null));
  assert.deepEqual(s.warmup, { done: true, startedAt: 1000, endedAt: 2000, manual: true });
  Object.assign(s, setWarmupDone(s, false, null));
  assert.deepEqual(s.warmup, { done: false, startedAt: 1000, endedAt: 2000, manual: true });
  assert.equal(s.startedAt, null);
});

test('warm-up record: new fields are optional, cleaned, and survive backup and merge', () => {
  assert.deepEqual(normalizeWarmup({ done: true, startedAt: 5 }), { done: true, startedAt: 5 }, '1.17 record unchanged');
  assert.deepEqual(normalizeWarmup({ done: true, startedAt: 5, endedAt: 9, manual: true, pos: 2 }), { done: true, startedAt: 5, endedAt: 9, manual: true, pos: 2 });
  assert.deepEqual(normalizeWarmup({ done: false, startedAt: 9, endedAt: 5 }), { done: false, startedAt: 9 }, 'an end before the start is dropped');
  assert.deepEqual(normalizeWarmup({ startedAt: 5, manual: 'yes', pos: -1, endedAt: 'x' }), { done: false, startedAt: 5 });
  assert.deepEqual(normalizeWarmup({ pos: 2.5 }), { done: false, startedAt: null });
  const s = { ...day(TODAY, [W(100, 5)]), warmup: { done: true, startedAt: at(9, 0), endedAt: at(9, 12), manual: true, pos: 1 } };
  const back = migrateBackup(JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [s] })), TODAY);
  assert.deepEqual(back.sessions[0].warmup, s.warmup, 'JSON backup round trip');
  assert.deepEqual(mergeSessions(normalizeSession(day(TODAY, [])), normalizeSession(s)).warmup, s.warmup);
  assert.equal(SCHEMA_VERSION, 12, 'no new data format');
});

test('warm-up on a cardio-only day: easy pace, cardio joints, build up (no ramp-up sets)', () => {
  const w = buildWarmup([], { cardio: ['Treadmill'] });
  assert.deepEqual(w.map((x) => x.id), ['cardio', 'mobility', 'build']);
  assert.match(w[0].detail, /Treadmill/);
  assert.equal(w[1].title, 'Mobility: hips, knees, ankles');
  // With any lift, the lift version wins (cardio is ignored for the checklist).
  assert.equal(buildWarmup([{ name: 'Squat', groups: ['Quads'], weight: 100, step: 2.5 }], { cardio: ['Treadmill'] })[2].id, 'ramp');
});

test('require warm-up: moving the card alone never counts as using the warm-up', () => {
  const on = { ...DEFAULT_SETTINGS, requireWarmup: true };
  const imported = day(TODAY, [W(100, 5)]);
  Object.assign(imported, setWarmupPos(imported, 1));
  assert.equal(warmupLocks(imported, 'today', on), false, 'ticked sets, warm-up only moved → not locked');
  const s = day('2026-11-19', [W(100, 5, { done: false })], 'Squat', { warmup: { done: false, startedAt: 5 } });
  assert.equal(showsWarmup(s, 'past'), true);
  assert.equal(warmupLocks(s, 'past', on), false, 'never an earlier day');
});

// =====================================================================================================
// 2. Reorder
// =====================================================================================================
test('reorder: move an item; the day order holds the warm-up at its position', () => {
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 1, 9), ['a', 'c', 'b'], 'clamped');
  assert.deepEqual(moveItem(['a', 'b'], 5, 0), ['a', 'b'], 'unknown index: unchanged');
  const ex = [{ id: 'sq' }, { id: 'tm', kind: 'cardio' }, { id: 'rdl' }];
  assert.deepEqual(dayOrder(ex, 0), [WARMUP_ID, 'sq', 'tm', 'rdl']);
  assert.deepEqual(dayOrder(ex, 2), ['sq', 'tm', WARMUP_ID, 'rdl']);
  assert.deepEqual(dayOrder(ex, 9), ['sq', 'tm', 'rdl', WARMUP_ID]);
  assert.deepEqual(dayOrder(ex, null), ['sq', 'tm', 'rdl'], 'no card: exercises only');
});

test('reorder: applying an order moves exercises, cardio and the warm-up alike, and never drops one', () => {
  const ex = [{ id: 'sq' }, { id: 'tm', kind: 'cardio' }, { id: 'rdl' }];
  const r = applyDayOrder(ex, ['tm', WARMUP_ID, 'rdl', 'sq']);
  assert.deepEqual(r.exercises.map((e) => e.id), ['tm', 'rdl', 'sq']);
  assert.equal(r.warmupPos, 1, 'the warm-up sits after the cardio');
  assert.strictEqual(r.exercises[0], ex[1], 'same objects (sets untouched)');
  const partial = applyDayOrder(ex, ['rdl', 'nope']);
  assert.deepEqual(partial.exercises.map((e) => e.id), ['rdl', 'sq', 'tm'], 'unknown ids ignored, missing ones kept');
  assert.equal(partial.warmupPos, null);
  const s = day(TODAY, []);
  Object.assign(s, setWarmupPos(s, 3));
  assert.equal(warmupPos(s), 1, 'clamped to the number of exercises');
});

test('reorder: the order is the workout record’s own and survives normalise and export → import', () => {
  const s = { ...newSession(TODAY, DEFAULT_SETTINGS, 'Upper'), exercises: ['Row', 'Treadmill', 'Bench'].map((n) => (n === 'Treadmill'
    ? { id: n, name: n, kind: 'cardio', cardio: { minutes: 10, done: false } } : { ...newExercise(n, [{ weight: 50, reps: 5 }]), id: n })) };
  const back = migrateBackup(JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [s] })), TODAY);
  assert.deepEqual(back.sessions[0].exercises.map((e) => e.name), ['Row', 'Treadmill', 'Bench']);
  assert.deepEqual(normalizeSession(s).exercises.map((e) => e.id), ['Row', 'Treadmill', 'Bench']);
});

test('save the order to the template: same slots, nothing added or removed, items keep their settings', () => {
  const T = (name, sets = 3) => ({ name, sets, repsMin: 8, repsMax: 12, weightStep: null, restSeconds: null });
  const tmpl = [T('Bench'), T('Row'), T('Curl'), { name: 'Treadmill', kind: 'cardio', minutes: 10 }, T('Fly', 2)];
  // The day: Row first, Treadmill second, Bench, plus an extra not in the template; Curl wasn't done.
  const r = reorderTemplate(tmpl, ['row', 'Treadmill', 'BENCH', 'Dips']);
  assert.deepEqual(r.items.map((t) => t.name), ['Row', 'Treadmill', 'Curl', 'Bench', 'Fly']);
  assert.equal(r.moved, true);
  assert.deepEqual(r.missing, ['Dips']);
  assert.strictEqual(r.items.find((t) => t.name === 'Fly'), tmpl[4], 'same item objects');
  assert.equal(r.items.length, tmpl.length);
  const same = reorderTemplate(tmpl, ['Bench', 'Row']);
  assert.equal(same.moved, false);
  // Passes the template rules (cardio stays cardio).
  const saved = normalizeTemplates({ Push: r.items }).Push;
  assert.deepEqual(saved.map((t) => t.name), ['Row', 'Treadmill', 'Curl', 'Bench', 'Fly']);
  assert.equal(saved[1].kind, 'cardio');
});

// =====================================================================================================
// 3. Exercise search
// =====================================================================================================
const LIB = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url), 'utf8'));
const search = (q, list = withSupplement(LIB, normaliseName)) => list
  .map((e) => ({ name: e.name, s: scoreItem(q, itemWords({ names: [e.name], equipment: e.equipment }), e.name) }))
  .filter((x) => x.s != null).sort((a, b) => a.s - b.s).map((x) => x.name);

test('library check: one reverse-grip row, no "underhand" row', () => {
  const rows = LIB.filter((e) => /\brows?\b/i.test(e.name));
  assert.deepEqual(rows.filter((e) => /reverse grip|underhand|supinat/i.test(e.name)).map((e) => e.name), ['Reverse Grip Bent-Over Rows']);
  assert.deepEqual(LIB.filter((e) => /underhand/i.test(e.name)).map((e) => e.name), ['Underhand Cable Pulldowns']);
});

test('search: supinated = underhand = reverse grip; pronated = overhand', () => {
  for (const q of ['underhand row', 'supinated row', 'reverse grip row', 'reverse-grip rows', 'row underhand']) {
    assert.ok(search(q, LIB).includes('Reverse Grip Bent-Over Rows'), q);
  }
  assert.deepEqual(searchWords('Reverse Grip Bent-Over Rows'), ['underhand', 'bent', 'over', 'row']);
  assert.deepEqual(searchWords('pronated'), ['overhand']);
  assert.deepEqual(searchWords('palms down'), ['overhand']);
  assert.ok(!search('reverse crunch', LIB).some((n) => /Row/.test(n)), '"reverse" alone is not a grip');
  assert.deepEqual(search('pronated row', LIB), [], 'overhand never typo-matches "Overhead"');
});

test('search: DB, BB, EZ, smith, cable and machine', () => {
  assert.ok(search('db row', LIB).includes('One-Arm Dumbbell Row'));
  assert.ok(search('bb row', LIB).includes('Bent Over Barbell Row'));
  assert.ok(search('ez curl', LIB).includes('EZ-Bar Curl'));
  assert.equal(search('smith squat', LIB)[0], 'Smith Machine Squat');
  assert.equal(search('cable row', LIB)[0], 'Seated Cable Rows', 'a name match ranks above an equipment match');
  assert.ok(search('machine row', LIB).includes('Leverage Iso Row'), 'machine via the equipment');
  assert.ok(search('chest press machine', LIB).includes('Leverage Chest Press'));
  assert.ok(search('hex bar deadlift', LIB).includes('Trap Bar Deadlift'));
});

test('search: words in any order, plurals, joined words and small typos', () => {
  assert.ok(search('press bench', LIB).includes('Dumbbell Bench Press'));
  assert.ok(search('raises lateral', LIB).includes('Side Lateral Raise'));
  assert.ok(search('pullups', LIB).includes('Pullups'));
  assert.equal(search('pullups', LIB).includes('Band Pull Apart'), false, 'no typo match against joined words');
  assert.ok(search('pull up', LIB).includes('Pullups'));
  assert.ok(search('romanain deadlift', LIB).includes('Romanian Deadlift'), 'swapped letters');
  assert.ok(search('dumbell curl', LIB).includes('Dumbbell Bicep Curl'), 'a missing letter');
  assert.ok(search('leg extention', LIB).includes('Leg Extensions'));
  assert.ok(search('pulldwon', LIB).includes('Wide-Grip Lat Pulldown'));
  assert.equal(search('row', LIB).includes('Narrow Stance Squats'), false, 'short words need a real match');
  assert.equal(editDistance('overhand', 'overhead', 2), 2);
  assert.equal(editDistance('romanain', 'romanian', 1), 1);
});

test('search: an exact name ranks first; "lat" finds lat exercises before "Lateral …"', () => {
  assert.equal(search('leg press', LIB)[0], 'Leg Press');
  assert.ok(search('lat', LIB).slice(0, 3).every((n) => /\bLat\b/.test(n)), search('lat', LIB).slice(0, 3).join());
});

test('supplement: common gym exercises with muscles, none duplicating the dataset', () => {
  const norm = new Set(LIB.map((e) => normaliseName(e.name)));
  const ids = new Set(LIB.map((e) => e.id));
  assert.ok(SUPPLEMENT.length >= 15 && SUPPLEMENT.length <= 40);
  for (const e of SUPPLEMENT) {
    assert.ok(!norm.has(normaliseName(e.name)), `${e.name} is already in the dataset`);
    assert.ok(e.id.startsWith('vane_') && !ids.has(e.id), e.id);
    assert.ok(e.primaryMuscles.length && [...e.primaryMuscles, ...e.secondaryMuscles].every((m) => m in DATASET_TO_GROUP), e.name);
    assert.ok(EQUIPMENT.includes(e.equipment), `${e.name}: ${e.equipment}`);
  }
  const merged = withSupplement(LIB, normaliseName);
  assert.equal(merged.length, LIB.length + SUPPLEMENT.length);
  assert.equal(withSupplement([...LIB, { name: 'Pendlay Rows' }], normaliseName).length, LIB.length + 1 + SUPPLEMENT.length - 1, 'skips one it already has');
  assert.ok(search('underhand cable row').includes('Underhand Seated Cable Row'));
  assert.ok(search('bulgarian split squat')[0] === 'Bulgarian Split Squat');
  assert.ok(search('lateral raise machine').includes('Machine Lateral Raise'));
});

// =====================================================================================================
// 4. Volume PR
// =====================================================================================================
test('Volume PR: set 1 unchanged at 20 × 10, sets 2 and 3 from 6 to 7 reps → Volume PR, no set-level PR', () => {
  const before = day('2026-11-13', [W(20, 10), W(20, 6), W(20, 6)], 'Curl');
  const now = day(TODAY, [W(20, 10), W(20, 7), W(20, 7)], 'Curl');
  const all = [before, now];
  const c = volumeCompare(all, now, 'curl', TODAY);
  assert.equal(c.volume, 480);
  assert.equal(c.last.volume, 440);
  assert.equal(c.delta, 40, 'Volume +40 kg vs last time');
  assert.equal(c.isPR, true);
  assert.equal(prsForSession(all, now, TODAY).size, 0, 'no set-level PR');
  assert.deepEqual([...volumePRsForSession(all, now, TODAY).keys()], [now.exercises[0].id]);
  assert.deepEqual(exerciseHistory(all, 'curl', { today: TODAY }).map((h) => h.isVolumePR), [false, true]);
});

test('Volume PR: needs the same or fewer working sets than the record session, and must beat every earlier session', () => {
  const rec = day('2026-11-06', [W(20, 10), W(20, 10), W(20, 10)], 'Curl'); // 600 on 3 sets
  const dip = day('2026-11-13', [W(20, 8), W(20, 8), W(20, 8)], 'Curl'); // 480
  const more = day(TODAY, [W(20, 8), W(20, 8), W(20, 8), W(20, 8)], 'Curl'); // 640 on 4 sets
  assert.equal(volumeCompare([rec, dip, more], more, 'curl', TODAY).isPR, false, 'an extra set alone is no PR');
  const beatsLastOnly = day(TODAY, [W(20, 9), W(20, 9), W(20, 9)], 'Curl'); // 540 > 480 but < 600
  const c = volumeCompare([rec, dip, beatsLastOnly], beatsLastOnly, 'curl', TODAY);
  assert.equal(c.isPR, false);
  assert.equal(c.delta, 60, 'still ahead of last time');
  const fewer = day(TODAY, [W(31, 10), W(31, 10)], 'Curl'); // 620 on 2 sets
  assert.equal(volumeCompare([rec, dip, fewer], fewer, 'curl', TODAY).isPR, true, 'fewer sets is fine');
  const tie = day(TODAY, [W(20, 10), W(20, 10), W(20, 10)], 'Curl');
  assert.equal(volumeCompare([rec, tie], tie, 'curl', TODAY).isPR, false, 'a tie is no PR');
  const first = day(TODAY, [W(20, 10)], 'Curl');
  assert.equal(volumeCompare([first], first, 'curl', TODAY).isPR, false, 'a first time is no PR');
  assert.equal(volumeCompare([first], first, 'curl', TODAY).delta, null);
  assert.equal(isVolumePR({ volume: 0, sets: [] }, { volume: -1, sets: 3 }), false);
});

test('Volume PR: warm-up sets, unticked sets and cardio never count; planned days never PR', () => {
  const before = day('2026-11-13', [W(20, 10), W(20, 6), W(20, 6)], 'Curl');
  const now = day(TODAY, [W(10, 20, { type: 'warmup' }), W(20, 10), W(20, 7), W(20, 7), W(40, 10, { done: false })], 'Curl');
  const c = volumeCompare([before, now], now, 'curl', TODAY);
  assert.equal(c.volume, 480, 'warm-up and unticked sets left out');
  assert.equal(c.sets, 3);
  assert.equal(c.isPR, true);
  const planned = day('2026-11-27', [W(20, 10), W(20, 9), W(20, 9)], 'Curl');
  assert.equal(volumeCompare([before, planned], planned, 'curl', TODAY).isPR, false);
  const withCardio = { ...now, exercises: [...now.exercises, { id: 't', name: 'Treadmill', kind: 'cardio', sets: [], cardio: { minutes: 20, done: true } }] };
  assert.equal(volumePRsForSession([before, withCardio], withCardio, TODAY).size, 1);
  assert.equal(sessionVolume(withCardio), sessionVolume(now));
  assert.equal(sessionSetCount(withCardio), 3);
});

test('Records: best volume per exercise (earliest on a tie)', () => {
  const a = day('2026-11-06', [W(20, 10), W(20, 10)], 'Curl');
  const b = day('2026-11-13', [W(25, 8), W(25, 8), W(25, 8)], 'Curl');
  const c = day(TODAY, [W(30, 10), W(30, 10)], 'Curl');
  assert.deepEqual(exerciseRecords([a, b, c], 'curl', TODAY).volume, { volume: 600, sets: 3, date: '2026-11-13' });
  const d = day('2026-11-19', [W(20, 10), W(20, 10)], 'Curl');
  assert.deepEqual(exerciseRecords([a, d], 'curl', TODAY).volume, { volume: 400, sets: 2, date: '2026-11-06' });
});

// =====================================================================================================
// 5. Next-set targets
// =====================================================================================================
const R = { repsMin: 8, repsMax: 10 };
const plan = (n, w = 20) => Array.from({ length: n }, () => ({ weight: w, reps: null, done: false, type: 'working' }));

test('targets: the same set last time, one more rep (up to the top of the range)', () => {
  const t = setTargets([{ weight: 20, reps: 8 }, { weight: 20, reps: 8 }, { weight: 17.5, reps: 10 }], R, 2.5, plan(3));
  assert.deepEqual(t.map((x) => [x.weight, x.reps]), [[20, 9], [20, 9], [17.5, 10]]);
  // More sets than last time: the extra ones follow the last set.
  assert.deepEqual(setTargets([{ weight: 20, reps: 8 }], R, 2.5, plan(2)).map((x) => [x.weight, x.reps]), [[20, 9], [20, 9]]);
  // No rep range: still one more rep.
  assert.deepEqual(setTargets([{ weight: 20, reps: 12 }], null, 2.5, plan(1))[0], { adjusted: false, weight: 20, reps: 13 });
});

test('targets: every set at the top of the range → add the weight step, back to the bottom', () => {
  const t = setTargets([{ weight: 20, reps: 10 }, { weight: 20, reps: 10 }], R, 2.5, plan(2));
  assert.deepEqual(t.map((x) => [x.weight, x.reps]), [[22.5, 8], [22.5, 8]]);
});

test('targets: after a short set, keep its weight and aim for at least those reps; a met set keeps the plan', () => {
  const last = [{ weight: 20, reps: 8 }, { weight: 20, reps: 8 }, { weight: 20, reps: 8 }];
  const sets = plan(3);
  sets[0] = { weight: 20, reps: 9, done: true, type: 'working' }; // hit 20 × 9
  let t = setTargets(last, R, 2.5, sets);
  assert.deepEqual([t[1].weight, t[1].reps, t[1].adjusted], [20, 9, false], 'met: the next set keeps its own target');
  sets[1] = { weight: 20, reps: 7, done: true, type: 'working' }; // short of 20 × 9
  t = setTargets(last, R, 2.5, sets);
  assert.deepEqual([t[2].weight, t[2].reps, t[2].adjusted], [20, 7, true], 'short: same weight, at least 7');
  assert.equal(targetHit(sets[0], t[0]), true);
  assert.equal(targetHit(sets[1], t[1]), false);
  assert.equal(targetHit({ weight: 22.5, reps: 9 }, t[1]), true, 'beaten counts as hit');
  // Never writes into the sets.
  assert.equal(sets[2].reps, null);
});

test('targets: warm-up sets get none; nothing logged before → none; bodyweight → reps only', () => {
  const sets = [{ weight: 10, reps: 10, done: false, type: 'warmup' }, ...plan(2)];
  const t = setTargets([{ weight: 20, reps: 8 }, { weight: 20, reps: 8 }], R, 2.5, sets);
  assert.equal(t[0], null);
  assert.deepEqual([t[1].weight, t[1].reps], [20, 9], 'working sets are counted from the first working set');
  assert.deepEqual(setTargets(null, R, 2.5, plan(2)), [null, null]);
  assert.deepEqual(setTargets([], R, 2.5, plan(1)), [null]);
  assert.deepEqual(setTargets([{ weight: 0, reps: 10 }], { repsMin: 8, repsMax: 12 }, 2.5, plan(1, 0))[0], { adjusted: false, weight: 0, reps: 11 });
});

test('targets: most sets missed the range → one step lighter, aiming for the bottom of the range', () => {
  const t = setTargets([{ weight: 40, reps: 5 }, { weight: 40, reps: 5 }, { weight: 40, reps: 6 }, { weight: 40, reps: 9 }], R, 2.5, plan(4, 40));
  assert.deepEqual(t.map((x) => [x.weight, x.reps]), [[37.5, 8], [37.5, 8], [37.5, 8], [37.5, 8]]);
});

test('rest bar: the countdown can carry what comes next', () => {
  assert.equal(startState(90, 'Squat', 0, 'green', 'Next: set 3, 20 × 8').next, 'Next: set 3, 20 × 8');
  assert.equal('next' in startState(90, 'Squat', 0), false, 'absent when there is nothing next');
});
