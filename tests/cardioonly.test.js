// 1.21: a day with only cardio is a workout. It can be finished, counts as done everywhere a workout counts (calendar,
// streak, consistency, Progress and Settings stats), and adds nothing to volume, PRs or the body map. "Add cardio" works on
// any day, a rest day or a day with nothing planned included.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession, normalizeSession, migrateBackup, BREAK, SCHEMA_VERSION } from '../js/model.js';
import { newCardioExercise, activityFor, ACTIVITIES, FIELDS } from '../js/cardio.js';
import { isCompleted, dayStatus, currentStreak, progressState, workoutSummary, withCardio, dayCount, cardioClockStart } from '../js/plan.js';
import { weekStats, sessionVolume, prsForSession, exerciseHistory } from '../js/stats.js';
import { analyze } from '../js/consistency.js';
import { weeklyReview } from '../js/review.js';
import { workoutElapsed } from '../js/warmup.js';

const TODAY = '2026-11-20'; // a Friday
const SCHEDULE = [{ from: '2026-11-01', days: { mon: 'Push', tue: 'Pull', wed: 'Legs', thu: BREAK, fri: 'Upper', sat: 'Lower', sun: BREAK } }];
const run = (minutes, distanceKm = null, done = true, name = 'Running') => {
  const ex = newCardioExercise(name, `c-${name}-${minutes}`, minutes);
  ex.cardio.distanceKm = distanceKm;
  ex.cardio.done = done;
  return ex;
};
const cardioDay = (date, exercises, type = 'Cardio') => ({ ...newSession(date, undefined, type), exercises });

test('outdoor Running is a cardio activity: Time is all it needs, Distance is optional', () => {
  assert.equal(activityFor('Running')?.key, 'running');
  assert.ok(ACTIVITIES.some((a) => a.name === 'Treadmill') && ACTIVITIES.some((a) => a.name === 'Cycling'));
  const only = normalizeSession({ date: TODAY, exercises: [{ name: 'Running', kind: 'cardio', cardio: { minutes: 30, done: true } }] });
  assert.equal(only.exercises[0].cardio.done, true);
  const noTime = normalizeSession({ date: TODAY, exercises: [{ name: 'Running', kind: 'cardio', cardio: { distanceKm: 5, done: true } }] });
  assert.equal(noTime.exercises[0].cardio.done, false, 'Done needs a time');
  assert.equal(FIELDS.distanceKm(null), null);
});

test('finish: allowed with a ticked set or a finished cardio entry; never on the warm-up alone', () => {
  const s = cardioDay(TODAY, [run(30, 5)]);
  assert.equal(workoutSummary(s).canFinish, true);
  const notDone = cardioDay(TODAY, [run(20, null, false, 'Treadmill')]); // a template's default time, not ticked
  assert.equal(workoutSummary(notDone).canFinish, false, 'a pre-filled time is not a workout until it is Done');
  const warm = { ...cardioDay(TODAY, [], 'Upper'), warmup: { done: true, startedAt: Date.now() - 60000 } };
  assert.equal(workoutSummary(warm).canFinish, false, 'the warm-up alone is not a workout');
  assert.equal(isCompleted(warm), false);
});

test('the summary of a cardio-only day: minutes and distance, no sets or volume', () => {
  const s = cardioDay(TODAY, [run(30, 5), run(20, null, true, 'Treadmill'), run(15, null, false, 'Cycling')]);
  const sum = workoutSummary(s);
  assert.equal(sum.cardioOnly, true);
  assert.equal(sum.sets, 0);
  assert.equal(sum.minutes, 50, 'finished entries only');
  assert.equal(sum.distanceKm, 5);
  assert.equal(sum.withDistance, 1);
  assert.deepEqual(sum.cardio.map((c) => c.name), ['Running', 'Treadmill']);
  // Time + speed: the distance is worked out, as everywhere else.
  const sp = run(30); sp.cardio.speedKmh = 10;
  assert.equal(workoutSummary(cardioDay(TODAY, [sp])).distanceKm, 5);
  // A day with sets is not cardio-only.
  const mixed = cardioDay(TODAY, [{ id: 'b', name: 'Bench', target: null, sets: [{ weight: 60, reps: 8, done: true, type: 'working' }] }, run(10)], 'Push');
  assert.equal(workoutSummary(mixed).cardioOnly, false);
  assert.equal(workoutSummary(mixed).sets, 1);
});

test('the day’s count reads sensibly with no sets', () => {
  assert.deepEqual(dayCount(cardioDay(TODAY, [run(30), run(10, null, false, 'Walking')])), { done: 1, total: 2, text: '1 of 2 cardio', short: '1/2 cardio' });
  const lift = cardioDay(TODAY, [{ id: 'b', name: 'Bench', sets: [{ weight: 60, reps: 8, done: true, type: 'working' }, { weight: 60, reps: null, done: false, type: 'working' }] }, run(10)], 'Push');
  assert.deepEqual(dayCount(lift), { done: 1, total: 2, text: '1 of 2 sets', short: '1/2 sets' }, 'a day with sets counts sets, as before');
  assert.equal(dayCount(cardioDay(TODAY, [])).text, '0 of 0 sets');
});

test('Add cardio: on a rest day, a day with nothing planned, or a training day', () => {
  const none = withCardio(null, TODAY, 'Running', 'Cardio');
  assert.equal(none.type, 'Cardio');
  assert.deepEqual(none.exercises.map((e) => [e.name, e.kind, e.cardio.minutes, e.cardio.done]), [['Running', 'cardio', null, false]]);
  const rest = withCardio({ ...newSession(TODAY, undefined, BREAK), notes: 'easy day' }, TODAY, 'Walking', 'Cardio');
  assert.equal(rest.type, 'Cardio', 'a logged rest day becomes a cardio day');
  assert.equal(rest.notes, 'easy day', 'its notes stay');
  const noCardioType = withCardio(null, TODAY, 'Cycling', null);
  assert.equal(noCardioType.type, null, 'without a Cardio type it is a workout without a type');
  const upper = cardioDay(TODAY, [{ id: 'b', name: 'Bench', sets: [] }], 'Upper');
  const more = withCardio(upper, TODAY, 'Treadmill', 'Cardio');
  assert.equal(more.type, 'Upper', 'a training day keeps its type');
  assert.deepEqual(more.exercises.map((e) => e.name), ['Bench', 'Treadmill']);
});

test('the workout clock starts when cardio is ticked on today, from when it began', () => {
  const now = Date.UTC(2026, 10, 20, 18, 0);
  const s = cardioDay(TODAY, [run(30)]);
  assert.equal(cardioClockStart(s, s.exercises[0], now), now - 30 * 60000, 'Done after 30 min: the clock started 30 min ago');
  s.startedAt = now - 5000;
  assert.equal(cardioClockStart(s, s.exercises[0], now), null, 'already running: unchanged');
  const t = cardioDay(TODAY, [run(null, null, false)]);
  t.exercises[0].cardio.timerStartedAt = now - 120000;
  assert.equal(cardioClockStart(t, t.exercises[0], now), now - 120000, 'the card’s Start timer starts it too');
  const done = cardioDay(TODAY, [run(30)]);
  done.startedAt = cardioClockStart(done, done.exercises[0], now);
  done.finishedAt = now;
  assert.equal(workoutElapsed(done, now), 30 * 60000);
});

test('a finished cardio-only day counts everywhere a workout does, and adds nothing to strength numbers', () => {
  const days = new Map([
    ['2026-11-16', cardioDay('2026-11-16', [{ id: 'p', name: 'Bench', target: null, sets: [{ weight: 60, reps: 8, done: true, type: 'working' }] }], 'Push')],
    ['2026-11-17', cardioDay('2026-11-17', [run(30, 5)])], // Tue (Pull planned): ran instead
    ['2026-11-18', cardioDay('2026-11-18', [run(20, null, true, 'Treadmill')], 'Legs')], // Wed: only the treadmill of a Legs day
    ['2026-11-19', cardioDay('2026-11-19', [run(25, 4)])], // Thu, a planned break: an extra run
    ['2026-11-20', { ...cardioDay(TODAY, [run(40, 8)]), finishedAt: Date.now() }],
  ]);
  const get = (d) => days.get(d) ?? null;
  for (const d of ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20']) {
    assert.equal(isCompleted(get(d)), true, `${d} is done`);
    assert.equal(dayStatus(d, get(d), SCHEDULE, TODAY).state, 'done', `${d} shows as done on the calendar`);
  }
  assert.equal(progressState(get(TODAY)), 'finished');
  assert.equal(currentStreak(get, SCHEDULE, TODAY), 5, 'the streak runs through the cardio days');
  const a = analyze({ getSession: get, schedule: SCHEDULE, today: TODAY });
  const wk = a.weeks.at(-1);
  assert.equal(wk.completed, 5, 'consistency: five days done this week');
  assert.ok(['done', 'movedin', 'extra'].includes(wk.days.find((d) => d.date === '2026-11-19').state));
  const list = [...days.values()];
  const st = weekStats(list, TODAY, 1, isCompleted).thisWeek;
  assert.equal(st.sessions, 5, 'Settings/Progress session count');
  assert.equal(st.cardioMinutes, 115);
  assert.equal(st.volume, 480, 'only the bench sets are volume');
  assert.equal(st.sets, 1);
  const rv = weeklyReview({ sessions: list, getSession: get, schedule: SCHEDULE, body: [], start: '2026-11-16', today: TODAY });
  assert.equal(rv.done, 5);
  assert.equal(sessionVolume(get(TODAY)), 0);
  assert.equal(prsForSession(list, get(TODAY), TODAY).size, 0, 'no PRs from cardio');
  assert.equal(exerciseHistory(list, 'running', { today: TODAY }).length, 0, 'not a strength history');
});

test('export/import: a cardio-only day round-trips; an older file’s cardio-only day imports as done', () => {
  const s = { ...cardioDay(TODAY, [run(30, 5)]), finishedAt: Date.now(), startedAt: Date.now() - 1800000 };
  const back = migrateBackup(JSON.parse(JSON.stringify({ schemaVersion: SCHEMA_VERSION, sessions: [s] })), TODAY);
  assert.deepEqual(back.sessions[0].exercises[0].cardio, s.exercises[0].cardio);
  assert.equal(isCompleted(back.sessions[0]), true);
  // A 1.13 (v10) file: a Cardio day with only treadmill minutes becomes a done Treadmill entry.
  const v10 = migrateBackup({ schemaVersion: 10, sessions: [{ date: TODAY, type: 'Cardio', cardioMinutes: 25, exercises: [] }] }, TODAY);
  assert.equal(isCompleted(v10.sessions[0]), true);
  assert.equal(workoutSummary(v10.sessions[0]).minutes, 25);
});
