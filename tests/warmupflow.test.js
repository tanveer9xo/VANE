// 1.18.1 / 1.19.1: the warm-up card's state machine. One Start button and the tick, the same on every day; no times
// to type and no clock times shown. The workout clock (today) keeps running until Finish.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  warmupState, startWarmup, setWarmupDone, warmupDuration, warmupLiveMs, workoutStartedAt, workoutElapsed, showsWarmup,
  warmupLocks, normalizeWarmup, MAX_WORKOUT_MS,
} from '../js/warmup.js';
import * as warmup from '../js/warmup.js';
import { newSession, newExercise, migrateBackup, normalizeSession, DEFAULT_SETTINGS, SCHEMA_VERSION } from '../js/model.js';
import { sessionSetCount, sessionVolume } from '../js/stats.js';

const TODAY = '2026-11-20';
const at = (h, m, d = 20) => new Date(2026, 10, d, h, m).getTime();
const MIN = 60000;
const day = (date = TODAY, extra = {}) => ({
  ...newSession(date, DEFAULT_SETTINGS, 'Upper'), exercises: [newExercise('Squat', [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }])], ...extra,
});
const apply = (s, patch) => Object.assign(s, patch);
const other = { clock: false }; // a past or planned day: Start and the tick never touch the workout clock

test('not started: idle, no live time, no workout clock', () => {
  const s = day();
  assert.equal(warmupState(s), 'idle');
  assert.equal(warmupDuration(s, at(9, 0)), null);
  assert.equal(warmupLiveMs(s, at(9, 0)), null);
  assert.equal(workoutElapsed(s, at(9, 0)), null, 'no workout clock yet');
});

test('Start (today): the warm-up and the workout clock start; the card counts up', () => {
  const s = day();
  apply(s, startWarmup(s, at(9, 0)));
  assert.equal(warmupState(s), 'running');
  assert.equal(s.warmup.startedAt, at(9, 0));
  assert.equal(s.startedAt, at(9, 0), 'the header clock appears');
  assert.equal(warmupLiveMs(s, at(9, 4) + 13000), 4 * MIN + 13000, 'Running 4:13');
  assert.equal(workoutElapsed(s, at(9, 4)), 4 * MIN);
});

test('the tick ends a running warm-up; the workout clock does not stop or reset, and the total includes it', () => {
  const s = day();
  apply(s, startWarmup(s, at(9, 0)));
  apply(s, setWarmupDone(s, true, at(9, 12)));
  assert.equal(warmupState(s), 'ended');
  assert.deepEqual([s.warmup.startedAt, s.warmup.endedAt], [at(9, 0), at(9, 12)]);
  assert.equal(warmupDuration(s, at(10, 0)), 12 * MIN, 'its length, fixed once ended');
  assert.equal(warmupLiveMs(s, at(10, 0)), null, 'no live time once ended');
  assert.equal(s.startedAt, at(9, 0), 'not reset');
  assert.equal(s.finishedAt, null, 'not stopped');
  assert.equal(workoutElapsed(s, at(9, 30)), 30 * MIN, 'still running through the lifts');
  s.exercises[0].sets.forEach((x) => { x.done = true; }); // lifts ticked later never move the start
  s.finishedAt = at(10, 15);
  assert.equal(workoutElapsed(s, at(23, 0)), 75 * MIN, 'Finish: warm-up included, to the finish');
});

test('a tick without Start marks it done without inventing a start or end; today it starts the workout clock', () => {
  const s = day();
  apply(s, setWarmupDone(s, true, at(9, 30)));
  assert.equal(warmupState(s), 'ended');
  assert.deepEqual(s.warmup, { done: true, startedAt: null }, 'no Start = End = now');
  assert.equal(warmupDuration(s, at(10, 0)), null, 'no length to show: just "Done"');
  assert.equal(s.startedAt, at(9, 30));
  apply(s, setWarmupDone(s, false, at(9, 40)));
  assert.equal(warmupState(s), 'idle', 'untick: back to Start');
  assert.equal(s.startedAt, at(9, 30), 'the clock keeps running');
});

test('untick: the end clears and the start stays; the clock keeps running; never a set', () => {
  const s = day();
  apply(s, startWarmup(s, at(9, 0)));
  apply(s, setWarmupDone(s, true, at(9, 10)));
  s.exercises[0].sets[0].done = true;
  apply(s, setWarmupDone(s, false, at(9, 20)));
  assert.equal(warmupState(s), 'running');
  assert.equal(s.warmup.startedAt, at(9, 0));
  assert.equal('endedAt' in s.warmup, false);
  assert.equal(s.startedAt, at(9, 0));
  assert.equal(s.exercises[0].sets[0].done, true);
  apply(s, setWarmupDone(s, true, at(9, 25)));
  assert.equal(warmupDuration(s, at(10, 0)), 25 * MIN, 'ticked again: ends now');
});

test('past and planned days: Start then the tick, exactly as today, without touching the workout clock', () => {
  for (const [date, now] of [['2026-11-19', at(9, 0)], ['2026-11-27', at(9, 0)]]) {
    const s = day(date);
    apply(s, startWarmup(s, now, other));
    assert.equal(warmupState(s), 'running', date);
    assert.equal(s.startedAt, null, `${date}: no workout clock from today`);
    assert.equal(warmupLiveMs(s, now + 3 * MIN), 3 * MIN, `${date}: the live time runs while it's active`);
    apply(s, setWarmupDone(s, true, now + 8 * MIN, other));
    assert.equal(warmupState(s), 'ended', date);
    assert.equal(warmupDuration(s, now + 60 * MIN), 8 * MIN);
    assert.equal(s.startedAt, null, 'the tick never starts the workout clock on another day');
  }
  // A past day that was already timed keeps its total (the warm-up started today is later than its start).
  const p = day('2026-11-19', { startedAt: at(18, 0, 19), finishedAt: at(19, 0, 19) });
  apply(p, startWarmup(p, at(9, 0), other));
  apply(p, setWarmupDone(p, true, at(9, 5), other));
  assert.equal(workoutElapsed(p, at(10, 0)), 60 * MIN);
  // The card shows on every day with a workout; the lock is still today only.
  const on = { ...DEFAULT_SETTINGS, requireWarmup: true };
  for (const when of ['past', 'future']) {
    assert.equal(showsWarmup(day(), when), true);
    assert.equal(warmupLocks(day(), when, on), false);
  }
  assert.equal(warmupLocks(day(), 'today', on), true, 'the existing lock rules apply today');
});

test('no times to type: the 1.18 editor helpers are gone', () => {
  for (const name of ['hhmm', 'timeOnDate', 'checkWarmupTimes', 'setWarmupTimes', 'editorDefaults', 'startAction', 'tickAction']) {
    assert.equal(name in warmup, false, name);
  }
  const day = readFileSync(new URL('../js/views/day.js', import.meta.url), 'utf8');
  for (const gone of ['Warm-up times', 'Save times', 'Add warm-up times', 'Edit start and end times', "type: 'time'", 'Since ', 'wt-time']) {
    assert.equal(day.includes(gone), false, gone);
  }
});

test('old data: a 1.18 record with typed start and end loads as stored, ticks and unticks without losing its times', () => {
  const stored = { done: true, startedAt: at(18, 0, 19), endedAt: at(18, 8, 19), manual: true, pos: 1 };
  const loaded = normalizeSession({ ...day('2026-11-19'), warmup: stored });
  assert.deepEqual(loaded.warmup, stored, 'every field kept');
  assert.equal(warmupState(loaded), 'ended');
  assert.equal(warmupDuration(loaded, at(9, 0)), 8 * MIN, '"Done, 8 min": a length, not a clock time');
  apply(loaded, setWarmupDone(loaded, false, at(9, 0), other));
  assert.deepEqual(loaded.warmup, { ...stored, done: false }, 'unticking keeps the typed end time');
  assert.equal(warmupLiveMs(loaded, at(9, 0)), null, 'no live time from an old typed start');
  apply(loaded, setWarmupDone(loaded, true, at(9, 5), other));
  assert.deepEqual(loaded.warmup, stored, 'ticked again: its own times, not now');
  // A started-only record from days ago never shows "Running 40:00:00".
  const stale = normalizeSession({ ...day('2026-11-18'), warmup: { done: false, startedAt: at(18, 0, 18), manual: true } });
  assert.equal(warmupState(stale), 'running');
  assert.equal(warmupLiveMs(stale, at(9, 0)), null);
  assert.ok(MAX_WORKOUT_MS === 24 * 60 * MIN);
  // Through backup and restore too.
  const back = migrateBackup({ schemaVersion: SCHEMA_VERSION, sessions: [{ ...day('2026-11-19'), warmup: stored }] }, TODAY).sessions[0];
  assert.deepEqual(back.warmup, stored);
  assert.deepEqual(normalizeWarmup(stored), stored);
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
  const ok = day(TODAY, { warmup: { done: true, startedAt: at(9, 0), endedAt: at(9, 10) }, finishedAt: at(10, 30) });
  assert.equal(workoutElapsed(ok, at(23, 0)), 90 * MIN);
});

test('still not a set, and kept per day in the workout record through export and import', () => {
  const s = day();
  s.exercises[0].sets.forEach((x) => { x.done = true; });
  const before = [sessionSetCount(s), sessionVolume(s), s.exercises.length];
  apply(s, startWarmup(s, at(9, 0)));
  apply(s, setWarmupDone(s, true, at(9, 12)));
  assert.deepEqual([sessionSetCount(s), sessionVolume(s), s.exercises.length], before);
  const back = migrateBackup(JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [s] })), TODAY).sessions[0];
  assert.deepEqual(back.warmup, s.warmup);
  assert.equal(back.startedAt, at(9, 0));
  assert.equal(SCHEMA_VERSION, 12, 'no data-format change');
});
