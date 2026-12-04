// 1.18.1: the warm-up card's state machine. One Start button and the tick; the workout clock keeps running.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  warmupState, startAction, tickAction, editorDefaults, startWarmup, setWarmupDone, setWarmupTimes, checkWarmupTimes,
  warmupDuration, workoutStartedAt, workoutElapsed, showsWarmup, warmupLocks, hhmm, MAX_WORKOUT_MS,
} from '../js/warmup.js';
import { newSession, newExercise, migrateBackup, DEFAULT_SETTINGS, SCHEMA_VERSION } from '../js/model.js';
import { sessionSetCount, sessionVolume } from '../js/stats.js';

const TODAY = '2026-11-20';
const at = (h, m, d = 20) => new Date(2026, 10, d, h, m).getTime();
const MIN = 60000;
const day = (date = TODAY, extra = {}) => ({
  ...newSession(date, DEFAULT_SETTINGS, 'Upper'), exercises: [newExercise('Squat', [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }])], ...extra,
});
const apply = (s, patch) => Object.assign(s, patch);

test('not started: idle; today Start runs it, the tick asks for the times; any other day both ask', () => {
  const s = day();
  assert.equal(warmupState(s), 'idle');
  assert.equal(startAction(s, 'today'), 'start');
  assert.equal(tickAction(s, 'today'), 'edit', 'a tick without Start never stamps Start = End = now');
  for (const when of ['past', 'future']) {
    assert.equal(startAction(s, when), 'edit');
    assert.equal(tickAction(s, when), 'edit');
  }
  assert.equal(warmupDuration(s, at(9, 0)), null);
  assert.equal(workoutElapsed(s, at(9, 0)), null, 'no workout clock yet');
});

test('Start: the warm-up start time and the workout clock start; the card counts up', () => {
  const s = day();
  apply(s, startWarmup(s, at(9, 0)));
  assert.equal(warmupState(s), 'running');
  assert.equal(s.warmup.startedAt, at(9, 0));
  assert.equal(s.startedAt, at(9, 0), 'the header clock appears');
  assert.equal(warmupDuration(s, at(9, 4) + 13000), 4 * MIN + 13000, 'live warm-up time');
  assert.equal(workoutElapsed(s, at(9, 4)), 4 * MIN);
  assert.equal(tickAction(s, 'today'), 'end');
  assert.equal(tickAction(s, 'past'), 'edit', 'only today runs live');
});

test('the tick ends a running warm-up; the workout clock does not stop or reset, and the total includes it', () => {
  const s = day();
  apply(s, startWarmup(s, at(9, 0)));
  apply(s, setWarmupDone(s, true, at(9, 12)));
  assert.equal(warmupState(s), 'ended');
  assert.deepEqual([s.warmup.startedAt, s.warmup.endedAt], [at(9, 0), at(9, 12)]);
  assert.equal(warmupDuration(s, at(10, 0)), 12 * MIN, 'its length, fixed once ended');
  assert.equal(s.startedAt, at(9, 0), 'not reset');
  assert.equal(s.finishedAt, null, 'not stopped');
  assert.equal(workoutElapsed(s, at(9, 30)), 30 * MIN, 'still running through the lifts');
  assert.equal(workoutElapsed(s, at(10, 5)), 65 * MIN);
  s.exercises[0].sets.forEach((x) => { x.done = true; }); // lifts ticked later never move the start
  s.finishedAt = at(10, 15);
  assert.equal(workoutElapsed(s, at(23, 0)), 75 * MIN, 'Finish: warm-up included, to the finish');
  assert.equal(tickAction(s, 'today'), 'untick');
});

test('a tick without Start (today): the editor offers End = now, Start = the workout start or 5 minutes earlier', () => {
  const s = day();
  const d = editorDefaults(s, TODAY, 'today', at(9, 30));
  assert.deepEqual([hhmm(d.startedAt), hhmm(d.endedAt)], ['09:25', '09:30']);
  const ticked = day(TODAY, { startedAt: at(9, 10) }); // the first set was ticked at 9:10
  const e = editorDefaults(ticked, TODAY, 'today', at(9, 30));
  assert.deepEqual([hhmm(e.startedAt), hhmm(e.endedAt)], ['09:10', '09:30']);
  // Saving it ends the warm-up with those times (not Start = End = now).
  apply(s, setWarmupTimes(s, d.startedAt, d.endedAt));
  assert.equal(warmupState(s), 'ended');
  assert.equal(warmupDuration(s, at(12, 0)), 5 * MIN);
  assert.equal(s.startedAt, at(9, 25), 'the workout clock starts at the warm-up start');
  // Saved times are what the editor shows next time.
  assert.deepEqual(editorDefaults(s, TODAY, 'today', at(11, 0)), { startedAt: at(9, 25), endedAt: at(9, 30) });
});

test('editing times: an earlier start moves the workout start and total earlier; a later one never cuts off a set', () => {
  const s = day();
  apply(s, startWarmup(s, at(9, 0)));
  apply(s, setWarmupDone(s, true, at(9, 10)));
  apply(s, setWarmupTimes(s, at(8, 50), at(9, 10)));
  assert.equal(workoutStartedAt(s), at(8, 50));
  assert.equal(workoutElapsed(s, at(9, 50)), 60 * MIN);
  // The clock came from the warm-up, so a later typed start moves it too.
  apply(s, setWarmupTimes(s, at(8, 55), at(9, 10)));
  assert.equal(workoutStartedAt(s), at(8, 55));
  // A set ticked at 9:20 before any warm-up: a warm-up typed later than that leaves the start at 9:20.
  const t = day(TODAY, { startedAt: at(9, 20) });
  apply(t, setWarmupTimes(t, at(9, 30), at(9, 35)));
  assert.equal(workoutStartedAt(t), at(9, 20));
  apply(t, setWarmupTimes(t, at(9, 5), at(9, 15)));
  assert.equal(workoutStartedAt(t), at(9, 5));
  // Clearing the end: not done any more, the start stays.
  apply(t, setWarmupTimes(t, at(9, 5), null));
  assert.equal(warmupState(t), 'running');
  assert.equal(t.warmup.done, false);
});

test('untick: today the end clears and the start stays; another day keeps its typed times', () => {
  const s = day();
  apply(s, startWarmup(s, at(9, 0)));
  apply(s, setWarmupDone(s, true, at(9, 10)));
  s.exercises[0].sets[0].done = true;
  apply(s, setWarmupDone(s, false, at(9, 20)));
  assert.equal(warmupState(s), 'running');
  assert.equal(s.warmup.startedAt, at(9, 0));
  assert.equal('endedAt' in s.warmup, false);
  assert.equal(s.startedAt, at(9, 0), 'the clock keeps running');
  assert.equal(s.exercises[0].sets[0].done, true, 'never a set');
  const p = day('2026-11-19', { warmup: { done: true, startedAt: at(18, 0, 19), endedAt: at(18, 8, 19), manual: true } });
  apply(p, setWarmupDone(p, false, null));
  assert.deepEqual(p.warmup, { done: false, startedAt: at(18, 0, 19), endedAt: at(18, 8, 19), manual: true });
});

test('past and future days: the editor for that date, Start = the workout start that day or 07:00, End = +5 min', () => {
  const past = day('2026-11-19', { startedAt: at(18, 5, 19) });
  const d = editorDefaults(past, '2026-11-19', 'past', at(9, 0));
  assert.deepEqual([d.startedAt, d.endedAt], [at(18, 5, 19), at(18, 10, 19)]);
  const plain = day('2026-11-19');
  assert.deepEqual(editorDefaults(plain, '2026-11-19', 'past', at(9, 0)), { startedAt: at(7, 0, 19), endedAt: at(7, 5, 19) });
  // A start time from another date (a copied record, say) isn't used.
  const future = day('2026-11-27', { startedAt: at(18, 5, 19) });
  assert.deepEqual(editorDefaults(future, '2026-11-27', 'future', at(9, 0)), { startedAt: at(7, 0, 27), endedAt: at(7, 5, 27) });
  // A planned day's times are in the future, and that's allowed there (today they aren't).
  assert.equal(checkWarmupTimes(at(7, 0, 27), at(7, 5, 27)), null);
  assert.match(checkWarmupTimes(at(7, 0, 27), at(7, 5, 27), at(9, 0)), /hasn’t happened/);
  apply(future, setWarmupTimes(future, at(7, 0, 27), at(7, 5, 27)));
  assert.equal(warmupState(future), 'ended');
  assert.equal(warmupDuration(future, at(9, 0)), 5 * MIN);
  // The card shows on every day with a workout; the lock is still today only.
  const on = { ...DEFAULT_SETTINGS, requireWarmup: true };
  for (const when of ['past', 'future']) {
    assert.equal(showsWarmup(day(), when), true);
    assert.equal(warmupLocks(day(), when, on), false);
  }
  assert.equal(warmupLocks(day(), 'today', on), true, 'the existing lock rules apply today');
});

test('never started: the workout clock starts at the first ticked set, as before', () => {
  const s = day(TODAY, { startedAt: at(9, 15) });
  assert.equal(warmupState(s), 'idle');
  assert.equal(workoutStartedAt(s), at(9, 15));
  assert.equal(workoutElapsed(s, at(9, 45)), 30 * MIN);
});

test('an impossible total is never shown (an earlier day "finished" days later)', () => {
  const s = day('2026-11-13', { warmup: { done: true, startedAt: at(18, 0, 13), endedAt: at(18, 10, 13) }, finishedAt: at(9, 0, 20) });
  assert.equal(workoutElapsed(s, at(9, 0, 20)), null);
  assert.equal(MAX_WORKOUT_MS, 24 * 60 * MIN);
  const ok = day(TODAY, { warmup: { done: true, startedAt: at(9, 0), endedAt: at(9, 10) }, finishedAt: at(10, 30) });
  assert.equal(workoutElapsed(ok, at(23, 0)), 90 * MIN);
});

test('still not a set, and kept per day in the workout record through export and import', () => {
  const s = day();
  s.exercises[0].sets.forEach((x) => { x.done = true; });
  const before = [sessionSetCount(s), sessionVolume(s), s.exercises.length];
  apply(s, startWarmup(s, at(9, 0)));
  apply(s, setWarmupDone(s, true, at(9, 12)));
  apply(s, setWarmupTimes(s, at(8, 58), at(9, 12)));
  assert.deepEqual([sessionSetCount(s), sessionVolume(s), s.exercises.length], before);
  const back = migrateBackup(JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [s] })), TODAY).sessions[0];
  assert.deepEqual(back.warmup, s.warmup);
  assert.equal(back.startedAt, at(8, 58));
  assert.equal(SCHEMA_VERSION, 12, 'no data-format change');
});
