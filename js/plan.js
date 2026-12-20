// Weekly plan logic: what's scheduled on a date, building a day from a template, day status, week progress.
// Pure functions — no DOM, no storage.
import { BREAK, WEEKDAY_KEYS, isTrainingType, exerciseKey, uid, newSession, cleanNote } from './model.js';
import { newCardioExercise, derive } from './cardio.js';
import { parseISODate, addDays, startOfWeek } from './dates.js';
import { isCompleteSet, isLoggedSet, sessionSetCount, sessionVolume } from './stats.js';
import { pickSource } from './slots.js';

/** The schedule version in force on `date` (latest with from ≤ date), or null before planning began. */
export function scheduleVersionFor(date, schedule) {
  let found = null;
  for (const v of schedule ?? []) if (v.from <= date) found = v;
  return found;
}

/** Scheduled type for a date: a training type, BREAK, or null. */
export function scheduledFor(date, schedule) {
  const v = scheduleVersionFor(date, schedule);
  const d = parseISODate(date);
  return v && d ? v.days[WEEKDAY_KEYS[d.getDay()]] ?? null : null;
}

/** The week as it currently applies (latest version), or null. */
export const currentWeek = (schedule) => (schedule?.length ? schedule[schedule.length - 1].days : null);

/** New schedule list where `days` applies from `today` on; earlier days keep their plan. */
export function withWeekFrom(schedule, today, days) {
  return [...(schedule ?? []).filter((v) => v.from < today), { from: today, days: { ...days } }];
}

export const templateFor = (type, templates) => templates?.[type] ?? [];

/**
 * One planned exercise, all sets not done. Weights/reps come from its last time (1.21, slots.js pickSource: the same
 * template slot first, then a session at similar reps; an estimate fills nothing in): its warm-ups carry over as
 * warm-ups, then `item.sets` working sets (or as many as last time).
 * `item` may be a template item { sets, repsMin, repsMax, weightStep, restSeconds, slot?, heavy?, note?, bodyweight? } or
 * null. A cardio item (v12) gives a cardio entry with its default Time filled in, not Done.
 */
export function plannedExercise(name, item, sessions, date, today) {
  if (item?.kind === 'cardio') return newCardioExercise(name, uid(), item.minutes);
  const target = item ? { sets: item.sets, repsMin: item.repsMin, repsMax: item.repsMax } : null;
  const last = pickSource({ sessions, ex: { name, slot: item?.slot, target }, date, today });
  const logged = last?.sets ?? []; // none for an estimate: it's a suggestion, shown as one
  const warmups = logged.filter((s) => s.type === 'warmup');
  const working = logged.filter((s) => s.type !== 'warmup');
  const count = Math.max(1, item?.sets ?? working.length ?? 1);
  const blank = item?.bodyweight ? 0 : null; // a bodyweight exercise starts at 0 (= bodyweight)
  const sets = [
    ...warmups.map((s) => ({ weight: s.weight, reps: s.reps, done: false, type: 'warmup' })),
    ...Array.from({ length: count }, (_, i) => {
      const src = working[i] ?? working[working.length - 1];
      return { weight: src?.weight ?? blank, reps: src?.reps ?? null, done: false, type: src?.type === 'failure' ? 'failure' : 'working' };
    }),
  ];
  return {
    id: uid(),
    name,
    target,
    weightStep: item?.weightStep ?? null,
    restSeconds: item?.restSeconds ?? null,
    hintDismissed: false,
    note: lastNoteFor(sessions, exerciseKey(name), date, today) || cleanNote(item?.note ?? ''),
    sets,
    ...(item?.slot ? { slot: item.slot } : {}), // 1.21: which planned exercise this is (slotdata.js)
    ...(item?.heavy ? { heavy: true } : {}),
  };
}

/** The most recent non-empty per-exercise note before `date`, so it shows up next time. */
export function lastNoteFor(sessions, key, date, today) {
  let found = null;
  for (const s of sessions) {
    if (s.date >= date || s.date > today) continue;
    const ex = s.exercises.find((e) => exerciseKey(e.name) === key && e.note?.trim());
    if (ex && (!found || s.date > found.date)) found = { date: s.date, note: ex.note };
  }
  return cleanNote(found?.note ?? '');
}

/**
 * A planned (nothing ticked) copy of `source` on `date`: same type and exercises, weights from the
 * last time each exercise was logged before `date` (falling back to the source's own sets).
 */
export function copySessionTo(source, date, sessions, settings, today) {
  const s = newSession(date, settings, source.type);
  s.exercises = source.exercises.map((ex) => {
    // A cardio entry is copied as an empty one to fill in on the day.
    if (ex.kind === 'cardio') return newCardioExercise(ex.name, uid());
    const workingCount = Math.max(1, ex.sets.filter((x) => x.type !== 'warmup').length);
    const item = { ...(ex.target ?? {}), sets: workingCount, weightStep: ex.weightStep, restSeconds: ex.restSeconds, slot: ex.slot, heavy: ex.heavy };
    const planned = plannedExercise(ex.name, item, sessions, date, today);
    planned.target = ex.target ? { ...ex.target } : null;
    const own = ex.sets.filter(isLoggedSet);
    if (planned.sets.every((x) => x.weight == null) && own.length) {
      planned.sets = own.map((x) => ({ weight: x.weight, reps: x.reps, done: false, type: x.type ?? 'working' }));
    }
    planned.note = ex.note || planned.note;
    return planned;
  });
  return s;
}

/** Exercises for a fresh day of `type`, in the template's order, cardio included (deep copies — later template
 * edits never touch the session). */
export function exercisesFromTemplate(type, templates, sessions, date, today) {
  return templateFor(type, templates).map((item) => plannedExercise(item.name, item, sessions, date, today));
}

/**
 * Template item for an exercise: from this type's template first, otherwise any template that has it
 * (so a Deadlift added by hand still gets its rest time and step). null if none.
 * One from another type's template comes without its slot and Heavy tag (1.21): it's not that planned exercise.
 */
export function templateItemFor(type, name, templates) {
  const key = exerciseKey(name);
  const find = (list) => list?.find((t) => t.kind !== 'cardio' && exerciseKey(t.name) === key) ?? null;
  const own = find(templates?.[type]);
  if (own) return own;
  const other = Object.values(templates ?? {}).map(find).find(Boolean);
  if (!other) return null;
  const { slot, heavy, ...rest } = other;
  return rest;
}

export const restSecondsFor = (ex, settings) => ex.restSeconds ?? settings.defaultRestSeconds ?? 90;
export const weightStepFor = (ex, settings) => ex.weightStep ?? settings.weightStep ?? 2.5;

/**
 * A training day counts as completed once at least one working set is done, a cardio entry is marked
 * Done, or the workout was finished from its summary sheet. (Cardio is part of the day: still one session.)
 */
export function isCompleted(session) {
  if (!session || session.type === BREAK) return false;
  return !!session.finishedAt || session.exercises.some((e) => e.sets.some(isCompleteSet) || (e.kind === 'cardio' && e.cardio?.done));
}

/**
 * Status of a date for the calendar:
 *   done    — completed training (type = what was actually done)
 *   rest    — break deliberately logged
 *   break   — scheduled break, nothing logged
 *   planned — training planned (today or later), not done yet
 *   missed  — training was planned on a past date and not done
 *   none    — nothing planned or logged
 * `fromSession` marks a one-off override (the day's own session sets the type).
 */
export function dayStatus(date, session, schedule, today) {
  const sched = scheduledFor(date, schedule);
  if (session?.type === BREAK) return { state: 'rest', type: BREAK, sched };
  if (session && date <= today && isCompleted(session)) return { state: 'done', type: session.type, sched };
  const type = session?.type ?? sched;
  if (!type) return { state: 'none', type: null, sched };
  if (type === BREAK) return { state: 'break', type, sched };
  return { state: date < today ? 'missed' : 'planned', type, sched, fromSession: !!session?.type };
}

// ---------------------------------------------------------------------------
// Cardio-only workouts (1.21). A day with only cardio is a workout like any other: isCompleted above already counts a
// finished cardio entry, so the calendar, streak, consistency and stats see it. These are the Day screen's pieces.
// ---------------------------------------------------------------------------

const cardioOf = (session) => (session?.exercises ?? []).filter((e) => e.kind === 'cardio');

/**
 * The finish sheet's numbers: { sets, planned (working sets), volume, cardio: [{ name, minutes, distanceKm }] (finished
 * entries), minutes, distanceKm, withDistance, cardioOnly, canFinish }. canFinish: a ticked set or a finished cardio entry
 * (Done needs its time). The warm-up alone is not a workout. Distance includes one worked out from Time and Speed.
 */
export function workoutSummary(session) {
  const exercises = session?.exercises ?? [];
  const sets = session ? sessionSetCount(session) : 0;
  const planned = exercises.reduce((n, e) => n + (e.sets ?? []).filter((x) => x.type !== 'warmup').length, 0);
  const cardio = cardioOf(session).filter((e) => e.cardio?.done && e.cardio.minutes != null)
    .map((e) => ({ name: e.name, minutes: e.cardio.minutes, distanceKm: derive(e.cardio).distanceKm }));
  const withDistance = cardio.filter((c) => c.distanceKm != null);
  return {
    sets, planned, volume: session ? sessionVolume(session) : 0, cardio,
    minutes: Math.round(cardio.reduce((n, c) => n + c.minutes, 0) * 10) / 10,
    distanceKm: Math.round(withDistance.reduce((n, c) => n + c.distanceKm, 0) * 100) / 100,
    withDistance: withDistance.length,
    cardioOnly: sets === 0 && cardio.length > 0,
    canFinish: sets > 0 || cardio.length > 0,
  };
}

/** The Day header's count: sets ("3 of 12 sets"), or for a day with cardio and no sets, its entries ("1 of 2 cardio"). */
export function dayCount(session) {
  const exercises = session?.exercises ?? [];
  const total = exercises.reduce((n, e) => n + (e.sets?.length ?? 0), 0);
  const cardio = cardioOf(session);
  if (!total && cardio.length) {
    const done = cardio.filter((e) => e.cardio?.done).length;
    return { done, total: cardio.length, text: `${done} of ${cardio.length} cardio`, short: `${done}/${cardio.length} cardio` };
  }
  const done = exercises.reduce((n, e) => n + (e.sets ?? []).filter((x) => x.done).length, 0);
  return { done, total, text: `${done} of ${total} sets`, short: `${done}/${total} sets` };
}

/**
 * "Add cardio" (any day, no template needed): the day with a new cardio entry at the end. With no day yet, or a logged
 * rest day, it becomes a day of `cardioType` (the Cardio type's id, or null = a workout without a type); a training day
 * keeps its type. Returns the session (a new one, or `session` changed in place) and never ticks anything.
 */
export function withCardio(session, date, name, cardioType, settings) {
  const s = session ?? newSession(date, settings, cardioType);
  if (s.type === BREAK) { s.type = cardioType; s.startedAt = null; s.finishedAt = null; }
  s.exercises = [...(s.exercises ?? []), newCardioExercise(name, uid())];
  return s;
}

/**
 * When ticking cardio Done (or starting its timer) on today starts the workout clock: the entry's running timer start,
 * or now minus its time (so a 30-minute run ticked at the end counts its 30 minutes). null = the clock already runs.
 */
export function cardioClockStart(session, ex, now = Date.now()) {
  if (session?.startedAt) return null;
  const c = ex?.cardio ?? {};
  if (c.timerStartedAt) return c.timerStartedAt;
  return c.minutes > 0 ? now - Math.round(c.minutes * 60000) : now;
}

/**
 * Where a session stands: 'empty' (nothing ticked), 'started' (something ticked), 'finished'.
 */
export function progressState(session) {
  if (!session) return 'empty';
  if (session.finishedAt) return 'finished';
  return isCompleted(session) ? 'started' : 'empty';
}

/**
 * Current streak: consecutive completed training days counting back from today.
 * Break days, rest days and unplanned days are skipped (they never break it); a missed planned day ends it.
 * Today counts if done, and doesn't break it if still planned.
 */
export function currentStreak(getSession, schedule, today, limit = 730) {
  let streak = 0;
  for (let i = 0; i < limit; i++) {
    const date = addDays(today, -i);
    const st = dayStatus(date, getSession(date), schedule, today);
    if (st.state === 'done') streak++;
    else if (st.state === 'missed') break;
  }
  return streak;
}

/** The week containing `today`: per-day status plus completed vs planned training days. */
export function weekProgress(getSession, schedule, today, weekStartsOn = 1) {
  const start = startOfWeek(today, weekStartsOn);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    return { date, ...dayStatus(date, getSession(date), schedule, today) };
  });
  const completed = days.filter((d) => d.state === 'done').length;
  const planned = days.filter((d) => d.state === 'done' || (isTrainingType(d.type) && d.state !== 'rest')).length;
  return { start, days, completed, planned };
}

// ---------------------------------------------------------------------------
// Reordering a day (1.18). The order is the session's own `exercises` array, so it is saved with that day only and
// travels in backups as it is. The warm-up card sits among them at `warmup.pos` (warmup.js) and moves the same way.
// ---------------------------------------------------------------------------

/** The id the warm-up card has in a day's order. */
export const WARMUP_ID = 'warmup';

/** A copy of `list` with the item at `from` moved to `to` (both clamped). */
export function moveItem(list, from, to) {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, item);
  return out;
}

/** The day's cards in order: exercise ids, with WARMUP_ID at `warmupPos` when the warm-up shows (null = hidden). */
export function dayOrder(exercises, warmupPos = null) {
  const ids = exercises.map((e) => e.id);
  if (warmupPos != null) ids.splice(Math.max(0, Math.min(warmupPos, ids.length)), 0, WARMUP_ID);
  return ids;
}

/**
 * A new order of card ids → { exercises (same objects, new order), warmupPos }. Ids it doesn't know are ignored and
 * exercises it leaves out keep their place at the end, so nothing is ever dropped.
 */
export function applyDayOrder(exercises, order) {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const out = [];
  let warmupPos = null;
  for (const id of order) {
    if (id === WARMUP_ID) { warmupPos = out.length; continue; }
    const ex = byId.get(id);
    if (ex) { out.push(ex); byId.delete(id); }
  }
  out.push(...byId.values());
  return { exercises: out, warmupPos };
}

/**
 * "Save this order to the template": the template's items that are in the day take the day's order, in the slots
 * those items already hold; items the day doesn't have keep their places. Nothing is added or removed, and each item
 * keeps its sets, reps, rest and step. → { items, moved: bool, missing: [names in the day, not in the template] }
 */
export function reorderTemplate(items, names) {
  const key = (n) => exerciseKey(n);
  const rank = new Map();
  names.forEach((n, i) => { if (!rank.has(key(n))) rank.set(key(n), i); });
  const slots = items.map((t, i) => (rank.has(key(t.name)) ? i : -1)).filter((i) => i >= 0);
  const inDay = slots.map((i) => items[i]).sort((a, b) => rank.get(key(a.name)) - rank.get(key(b.name)));
  const out = [...items];
  slots.forEach((slot, k) => { out[slot] = inDay[k]; });
  const have = new Set(items.map((t) => key(t.name)));
  return {
    items: out,
    moved: out.some((t, i) => t !== items[i]),
    missing: [...new Set(names.filter((n) => !have.has(key(n))))],
  };
}
