// In-memory state mirrored to IndexedDB. All data is loaded at startup (a personal log is small).
import * as db from './db.js';
import {
  APP_VERSION, SCHEMA_VERSION, DEFAULT_SETTINGS, DEFAULT_EXERCISES, DEFAULT_TEMPLATES,
  newSession, upgradeSessionRecord, exerciseKey, cleanName, isSessionEmpty, migrateBackup,
  normalizeSchedule, normalizeTemplates, defaultSchedule, pickSettings, normalizeBodyEntry, normalizeMuscles, DEFAULT_MUSCLES,
  normalizeSkipReasons, SKIP_REASONS, defaultCardioTemplate,
} from './model.js';
import {
  loadLibrary, indexLibrary, buildCatalog, recordForName, recordFromLibrary, normalizeCatalogRecord, setTakenNames, exName, matchLibrary,
} from './library.js';
import { isGroup } from './muscles.js';
import { withWeekFrom } from './plan.js';
import { analyze } from './consistency.js';
import { todayISO } from './dates.js';
import {
  DEFAULT_PROFILE, normalizeProfile, settingsForAnswers, templatesFollowDefaultStep, profileForExisting,
} from './profile.js';
import { setUnits, setLengthUnits, units } from './units.js';
import { mechanicOf, isMechanic } from './rest.js';
import { countsBoth, isDumbbellRecord } from './dumbbell.js';
import { setVolumeFactor } from './stats.js';
import {
  DEFAULT_FOOD, normalizeFoodSettings, normalizeFoodLog, normalizeMeals, normalizeIngredients, normalizeEntry, normalizeMeal,
  normalizeIngredient, foodTargets, markUsed, copyEntries, FOOD_LIMITS,
  myFoods, visibleFoods, resetPackFoods as resetPackFoodsIn, packFoodChanges, foodEntry, markFoodUsed, autoFood, relogEntry, mealEntry, mealFromAdded, quickEntry,
} from './food.js';
import { loadCatalog, packFoods } from './foodpacks.js';
import { macroTargets, dismissedOn, dismissKind } from './foodui.js';
import { STARTER_FOODS } from './starterfoods.js';
import { liftById } from './programs.js';
import { syncProgram, patchSession, startFollowing, stopFollowing } from './follow.js';
import { DEFAULT_NUTRITION, normalizeNutrition, normalizeIntake, targets as nutritionTargets, isMinor } from './nutrition.js';
import {
  storedSchema, hasData, makeSnapshot, migrateStored, verifyMigration, MigrationError, SNAPSHOTS_KEPT, snapshotToBackup,
} from './migrate.js';
import {
  snapshotSplit, applySavedSplit, addSplit, renameSplit, duplicateSplit, updateSplit, deleteSplit, normalizeSplits,
} from './splits.js';
import {
  setTypes, defaultTypes, normalizeTypes, addType, updateType, deleteType, applyPreset, PRESETS, PRESET_TEMPLATES,
} from './types.js';

export const state = {
  blocked: null, // { kind: 'newer' | 'failed', … } when the data can't be opened safely (see init)
  storedSchema: null,
  snapshotId: null,
  migrationReport: null, // what the last data update changed (e.g. { treadmill: { minutes, types, splits } })
  sessions: new Map(), // date → session
  catalog: new Map(), // exercise key → { key, name, libId, primary, secondary, equipment, custom, favourite, needsMuscle }
  library: [], // the bundled exercise library (data/exercises.json)
  libIndex: indexLibrary([]),
  settings: { ...DEFAULT_SETTINGS },
  schedule: [], // [{ from, days: { mon…sun } }] — see model.js
  templates: {}, // { Push: [{ name, sets, repsMin, repsMax, weightStep, restSeconds }], … }
  body: new Map(), // date → { date, weight, waist, updatedAt }
  skipReasons: {}, // date → 'Busy' | 'Travel' | … for skipped planned days (optional)
  profile: { ...DEFAULT_PROFILE }, // first-run answers (schema v6) — see profile.js
  types: defaultTypes(), // session types (schema v7) — see types.js
  nutrition: { ...DEFAULT_NUTRITION }, // optional targets, off by default (schema v9) — see nutrition.js
  intake: {}, // { date: { kcal, protein } } manual daily totals
  foodLog: {}, // 1.22: { date: [entry] } (food.js)
  meals: [], // 1.22: saved meals
  foodIngredients: [], // 1.22: saved ingredients
  splits: [], // saved splits (schema v10) — see splits.js
  lastExportAt: null,
};

// ---- save status (for the "Saving… / Saved" indicator) ----
const saveListeners = new Set();
export function onSaveState(fn) {
  saveListeners.add(fn);
  return () => saveListeners.delete(fn);
}
const emit = (s) => saveListeners.forEach((fn) => fn(s));

export async function init() {
  await db.open();
  const raw = await db.readAll();
  // 1. A newer data format than this code (a stale cached copy): read nothing, change nothing.
  const stored = storedSchema(raw);
  state.storedSchema = stored;
  if (stored > SCHEMA_VERSION) {
    state.blocked = { kind: 'newer', stored };
    return;
  }
  // 2. An older format: copy everything into a snapshot before changing anything (the last 2 are kept).
  const migrating = stored < SCHEMA_VERSION && hasData(raw);
  // v11 → v12 needs the old default-treadmill-minutes setting. If these settings no longer hold it (changed
  // since 1.15 removed it), the newest snapshot from before 1.15 still does. Read before a new snapshot is saved.
  let legacyCardioMinutes = null;
  if (migrating && stored === 11 && !(raw.meta.settings && 'defaultCardioMinutes' in raw.meta.settings)) {
    try {
      const old = (await db.getSnapshots()).filter((x) => x.fromVersion <= 10).sort((a, b) => b.createdAt - a.createdAt)[0];
      legacyCardioMinutes = old?.data?.meta?.find((r) => r.key === 'settings')?.value?.defaultCardioMinutes ?? null;
    } catch (err) { console.warn(err); }
  }
  if (migrating) state.snapshotId = await db.saveSnapshot(makeSnapshot(raw, stored), SNAPSHOTS_KEPT);
  // 3–4. Work the new data out in memory and check nothing was lost. On any failure nothing is written.
  let plan;
  try {
    plan = migrateStored(raw, { today: todayISO(), legacyCardioMinutes });
    if (migrating) verifyMigration(raw, plan);
  } catch (err) {
    console.error(err);
    state.blocked = { kind: 'failed', stored, message: err instanceof MigrationError ? err.message : `${err.name}: ${err.message}`, snapshotId: state.snapshotId ?? null };
    return;
  }
  const p = plan.state;
  state.migrationReport = migrating ? plan.report : null;
  state.types = p.types;
  setTypes(state.types);
  state.splits = p.splits;
  state.nutrition = p.nutrition;
  state.intake = p.intake;
  state.foodLog = p.foodLog ?? {};
  state.meals = p.meals ?? [];
  state.foodIngredients = p.foodIngredients ?? [];
  state.skipReasons = p.skipReasons;
  p.body.forEach((e) => state.body.set(e.date, e));
  p.sessions.forEach((x) => state.sessions.set(x.date, x));
  state.settings = p.settings;
  state.lastExportAt = p.lastExportAt;
  state.profile = p.profile;
  setUnits(state.profile.units);
  setLengthUnits(state.settings.lengthUnit);
  state.schedule = p.schedule;
  state.templates = p.templates;
  // 5. Write it all at once (sessions + meta, one transaction), with the format it's now in.
  const writes = { ...plan.writes, meta: { ...plan.writes.meta } };
  if (raw.meta.schemaVersion !== SCHEMA_VERSION) writes.meta.schemaVersion = SCHEMA_VERSION;
  if (writes.sessions.length || Object.keys(writes.meta).length) await db.writeMigration(writes);
  const custom = raw.exercises;
  const muscles = raw.meta.muscles;

  // Exercise catalog (schema v5). Built from the v4 custom names and muscle tags the first time, then kept
  // up to date with every name in your history and templates. Names are never changed.
  try {
    state.library = await loadLibrary();
  } catch (err) {
    console.warn(err); // offline before the library was ever cached: keep going without it
    state.library = [];
  }
  state.libIndex = indexLibrary(state.library);
  const names = [
    ...allSessions().flatMap((s) => s.exercises.filter((e) => e.kind !== 'cardio').map((e) => e.name)), // cardio isn't in the exercise catalog
    ...Object.values(state.templates).flat().filter((t) => t.kind !== 'cardio').map((t) => t.name),
  ];
  state.catalog = buildCatalog({
    names, v4Records: custom, v4Muscles: normalizeMuscles(muscles), v4Defaults: DEFAULT_MUSCLES, index: state.libIndex,
  });
  refreshNames();
  // Without the library, unmatched names would wrongly wait for a muscle: only save once it has loaded.
  if (state.library.length) {
    const stored = new Map(custom.map((r) => [r.key, JSON.stringify(r)]));
    const changed = [...state.catalog.values()].filter((r) => stored.get(r.key) !== JSON.stringify(r));
    if (changed.length) await db.putMany('exercises', changed);
  }
}

export const allSessions = () => [...state.sessions.values()];
export const getSession = (date) => state.sessions.get(date) ?? null;
export const isEmpty = (s) => isSessionEmpty(s, state.settings);
/** A real session: ignores days that were opened but left untouched. */
export const realSession = (date) => {
  const s = state.sessions.get(date);
  return s && !isEmpty(s) ? s : null;
};

/** Consistency analysis of the whole history (see consistency.js for the definitions). */
export function consistencyAnalysis(today = todayISO()) {
  let firstDate = null;
  for (const s of state.sessions.values()) if (!isEmpty(s) && (!firstDate || s.date < firstDate)) firstDate = s.date;
  return analyze({
    getSession: realSession, schedule: state.schedule, firstDate, today, weekStartsOn: state.settings.weekStartsOn,
  });
}

export async function createSession(date, type = null) {
  return addSession(newSession(date, state.settings, type));
}

/** Persist a session built elsewhere (e.g. a planned day the user just started editing). */
export async function addSession(session) {
  state.sessions.set(session.date, session);
  await saveNow(session);
  return session;
}

// ---- autosave: debounced per session, flushed on navigation / backgrounding ----
const pending = new Map(); // date → { timer, session }

export function scheduleSave(session, delay = 250) {
  const p = pending.get(session.date);
  if (p) clearTimeout(p.timer);
  emit('saving');
  pending.set(session.date, { session, timer: setTimeout(() => saveNow(session), delay) });
}

export async function saveNow(session) {
  const p = pending.get(session.date);
  if (p) { clearTimeout(p.timer); pending.delete(session.date); }
  if (state.sessions.get(session.date) !== session) return; // deleted meanwhile
  session.updatedAt = Date.now();
  emit('saving');
  try {
    await db.put('sessions', session);
    emit('saved');
  } catch (err) {
    console.error(err);
    emit('error');
  }
}

export function flushAll() {
  return Promise.all([...pending.values()].map((p) => saveNow(p.session)));
}

export async function deleteSession(date) {
  const p = pending.get(date);
  if (p) { clearTimeout(p.timer); pending.delete(date); }
  state.sessions.delete(date);
  await db.del('sessions', date);
}

// ---- exercises: the catalog ----
const keyOf = (name) => exerciseKey(name);
export const catalogRecord = (name) => state.catalog.get(keyOf(name)) ?? null;
/** { primary: [group], secondary: [group] } for a name you log: its record, else a live library match, else empty. */
export function groupsOf(name) {
  const r = state.catalog.get(keyOf(name)) ?? recordForName(cleanName(name), state.libIndex);
  return r ? { primary: r.primary, secondary: r.secondary } : { primary: [], secondary: [] };
}

/** Give every name in your sessions and templates a catalog record (after imports and template edits). */
/** Names you use that aren't library names block a clashing short display name (library.js exName). */
const refreshNames = () => setTakenNames([...state.catalog.values()].map((r) => r.name));
/** The name to show for an exercise: a library name's short form, otherwise the name as logged. */
export const exLabel = (name) => exName(name);

export async function syncCatalog() {
  if (!state.library.length) return;
  const names = [
    ...allSessions().flatMap((s) => s.exercises.filter((e) => e.kind !== 'cardio').map((e) => e.name)),
    ...Object.values(state.templates).flat().filter((t) => t.kind !== 'cardio').map((t) => t.name),
  ];
  const added = [];
  for (const n of names) {
    if (state.catalog.has(keyOf(n))) continue;
    const r = recordForName(cleanName(n), state.libIndex);
    if (r) { state.catalog.set(r.key, r); added.push(r); }
  }
  refreshNames();
  if (added.length) await db.putMany('exercises', added);
}
export const primaryGroup = (name) => groupsOf(name).primary[0] ?? null;

async function putRecord(rec) {
  const r = normalizeCatalogRecord(rec);
  if (!r) return null;
  state.catalog.set(r.key, r);
  refreshNames();
  await db.put('exercises', r);
  return r;
}

/** Make sure a name has a catalog record (library match, or waiting for its muscle). */
export async function ensureExercise(name, extra = {}) {
  const have = catalogRecord(name);
  if (have) return have;
  return putRecord(recordForName(cleanName(name), state.libIndex, extra));
}

/** A library entry, added under its own name. */
export async function addLibraryExercise(entry) {
  return catalogRecord(entry.name) ?? putRecord(recordFromLibrary(entry));
}

/**
 * Compound or isolation for a name you log (rest.js): your choice, else the library entry, else its muscles.
 */
export function mechanicFor(name) {
  const record = catalogRecord(name);
  const entry = (record?.libId && state.libIndex.byId.get(record.libId)) || matchLibrary(cleanName(name), state.libIndex);
  return mechanicOf({ record, entry, name: cleanName(name) });
}

// ---- dumbbells (1.21.1, dumbbell.js) ----
const entryNameOf = (record) => (record?.libId && state.libIndex.byId.get(record.libId)?.name) || null;
/** A dumbbell exercise: its weight is logged per dumbbell ("kg each"). */
export const isDumbbellExercise = (name) => isDumbbellRecord(catalogRecord(name));
/** "Count both dumbbells in volume" for an exercise: your choice, else the default for its name. */
export const countsBothDumbbells = (name) => { const r = catalogRecord(name); return countsBoth(r, entryNameOf(r)); };
// Every volume total reads this (stats.js): 2 for an exercise that counts both dumbbells, else 1.
setVolumeFactor((key) => { const r = state.catalog.get(key); return countsBoth(r, entryNameOf(r)) ? 2 : 1; });
/** Turn it on or off for an exercise (an optional field on its catalog record; in backups). */
export async function setBothDumbbells(name, on) {
  const r = await ensureExercise(name);
  return putRecord({ ...r, bothDumbbells: !!on });
}

/** Change it for any exercise (kept on its catalog record; optional field, no data-format change). */
export async function setMechanic(name, mechanic) {
  if (!isMechanic(mechanic)) throw new Error('Pick Compound or Isolation.');
  const r = await ensureExercise(name);
  return putRecord({ ...r, mechanic });
}

/** Rest saved for an exercise (1.19.2; rest.js): { restSeconds?, restNext? } from its catalog record, or null. */
export function savedRestFor(name) {
  const r = catalogRecord(name);
  if (!r || (r.restSeconds == null && r.restNext == null)) return null;
  return { ...(r.restSeconds != null ? { restSeconds: r.restSeconds } : {}), ...(r.restNext != null ? { restNext: r.restNext } : {}) };
}

/** Save (a number) or clear (null) an exercise's rest between sets and/or before the next exercise. */
export async function setSavedRest(name, fields) {
  const r = { ...(await ensureExercise(name)) };
  for (const k of ['restSeconds', 'restNext']) {
    if (!(k in fields)) continue;
    if (fields[k] == null) delete r[k]; else r[k] = fields[k];
  }
  return putRecord(r);
}

/** Every exercise with a saved rest: [{ name, restSeconds?, restNext? }] by name. */
export const savedRests = () => [...state.catalog.values()]
  .filter((r) => r.restSeconds != null || r.restNext != null)
  .map((r) => ({ name: r.name, ...savedRestFor(r.name) }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Settings → Rest timer → "Reset all saved rest times". */
export async function resetAllSavedRests() {
  for (const r of [...state.catalog.values()]) {
    if (r.restSeconds == null && r.restNext == null) continue;
    const { restSeconds, restNext, ...rest } = r; // eslint-disable-line no-unused-vars
    await putRecord(rest);
  }
}

/** "Create custom exercise": name, primary muscle, optional secondary, equipment, compound or isolation. */
export async function createCustomExercise({ name, primary, secondary = null, equipment = null, mechanic = null }) {
  const clean = cleanName(name);
  if (!clean) throw new Error('Give the exercise a name.');
  if (!isGroup(primary)) throw new Error('Pick the main muscle it trains.');
  const existing = catalogRecord(clean);
  return putRecord({
    ...(existing ?? {}), name: existing?.name ?? clean, custom: existing ? existing.custom : true,
    libId: existing?.libId ?? null, primary: [primary], secondary: secondary ? [secondary] : [], equipment, needsMuscle: false,
    ...(isMechanic(mechanic) ? { mechanic } : {}),
  });
}

export async function toggleFavourite(name) {
  const r = await ensureExercise(name);
  return putRecord({ ...r, favourite: !r.favourite });
}

/** Set (or clear with null) the main muscle of an exercise; answers the one-time muscle question. */
export async function setPrimaryMuscle(name, group) {
  const r = await ensureExercise(name);
  const primary = isGroup(group) ? [group] : [];
  return putRecord({ ...r, primary, secondary: r.secondary.filter((g) => g !== group), needsMuscle: false });
}

/** Exercises you've used that still need their muscle (the one-time question). */
export function exercisesNeedingMuscle() {
  const used = new Set([
    ...allSessions().flatMap((s) => s.exercises.map((e) => keyOf(e.name))),
    ...Object.values(state.templates).flat().filter((t) => t.kind !== 'cardio').map((t) => keyOf(t.name)),
  ]);
  return [...state.catalog.values()].filter((r) => r.needsMuscle && used.has(r.key));
}

/** Every exercise name you've used or added: catalog, history, built-ins. [{ key, name }] */
export function allExerciseNames() {
  const map = new Map();
  const add = (name) => { const k = keyOf(name); if (k && !map.has(k)) map.set(k, cleanName(name)); };
  DEFAULT_EXERCISES.forEach(add);
  state.catalog.forEach((r) => add(r.name));
  state.sessions.forEach((s) => s.exercises.forEach((e) => { if (e.kind !== 'cardio') add(e.name); }));
  return [...map].map(([key, name]) => ({ key, name }));
}

/** Kept for the planner and day screen: a typed name becomes a catalog record. */
export const addCustomExercise = (name) => ensureExercise(name, { custom: true });

// ---- settings ----
export async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  if ('lengthUnit' in patch) setLengthUnits(state.settings.lengthUnit);
  await db.setMeta('settings', state.settings);
}

// ---- programs: "Follow this program" (follow.js) ----
async function saveProgram(lift, program) {
  await saveSettings({ programs: { ...(state.settings.programs ?? {}), [lift.id]: program } });
}

/** Days changed by a program: the live sessions are patched in place, then saved. */
async function patchDays(patches) {
  const touched = new Set(patches.map((p) => state.sessions.get(p.date)).filter(Boolean));
  for (const p of patches) patchSession(state.sessions.get(p.date), p);
  await Promise.all([...touched].map(saveNow));
}

/**
 * Bring the followed programs up to date: move on after a done week, and put the current week on the next day with
 * that lift. Runs on every screen change (app.js) and when a day's exercises change. Writes only what changed.
 * Memory changes before the first wait, so a change made meanwhile is never overwritten by an older result.
 */
export async function syncPrograms(today = todayISO()) {
  for (const id of Object.keys(state.settings.programs ?? {})) {
    const lift = liftById(id);
    const program = state.settings.programs[id];
    if (!lift || !program) continue;
    const r = syncProgram({ lift, program, today, unit: units(), sessions: allSessions(), getSession, schedule: state.schedule, templates: state.templates });
    await Promise.all([patchDays(r.patches), JSON.stringify(r.program) === JSON.stringify(program) ? null : saveProgram(lift, r.program)]);
  }
}

/** Change a program (the e1RM, a control on its screen, …), then bring the days up to date. */
export async function setProgram(lift, program) {
  await saveProgram(lift, program);
  await syncPrograms();
}

export const followProgram = (lift, program) => setProgram(lift, startFollowing(program));

/** Stop following. → the program as it was (for Undo) */
export async function unfollowProgram(lift) {
  const was = state.settings.programs[lift.id];
  const r = stopFollowing({ lift, program: was, sessions: allSessions(), today: todayISO() });
  await Promise.all([patchDays(r.patches), saveProgram(lift, r.program)]);
  return was;
}

// ---- profile ----
/**
 * Save profile answers. Returns the settings they changed. Answers apply from now on: the units only change
 * what's shown (data stays in kg/cm), and a split rewrites the weekly plan from today, never past days.
 */
export async function saveProfile(patch, { applySplit = true } = {}) {
  const prev = state.profile;
  const next = normalizeProfile({ ...prev, ...patch, updatedAt: Date.now() });
  const settingsPatch = settingsForAnswers(prev, next, state.settings);
  state.profile = next;
  setUnits(next.units);
  await db.setMeta('profile', next);
  if (Object.keys(settingsPatch).length) await saveSettings(settingsPatch);
  if (applySplit && PRESETS[next.split] && (next.split !== prev.split || next.sessionsPerWeek !== prev.sessionsPerWeek)) {
    await usePreset(next.split, next.sessionsPerWeek); // Custom isn't a preset: your plan stays
  }
  return settingsPatch;
}

// ---- session types ----
async function saveTypes(list) {
  state.types = list;
  setTypes(list);
  await db.setMeta('sessionTypes', list);
}

/** A type has history if a logged day or a past plan day uses it (then it's archived, never removed). */
export function typeHasHistory(id, today = todayISO()) {
  for (const s of state.sessions.values()) if (s.type === id) return true;
  return state.schedule.some((v, i) => {
    const until = state.schedule[i + 1]?.from ?? '9999-12-31';
    return v.from < today && until > v.from && Object.values(v.days).includes(id);
  });
}

/** Add a session type (next free colour) with an optional template. → the new type */
export async function addSessionType(fields, template = fields?.kind === 'cardio' ? defaultCardioTemplate() : []) {
  const { types, type } = addType(state.types, fields);
  await saveTypes(types);
  await saveTemplates({ ...state.templates, [type.id]: template });
  return type;
}

/** Rename, recolour, change the short label, hide or show. History refers to the id and never changes. */
export async function editSessionType(id, patch) {
  await saveTypes(updateType(state.types, id, patch));
  if (patch.hidden) await dropFromPlan(id);
}

/** Delete, or archive when it has history. It leaves the plan from today either way. → { archived } */
export async function removeSessionType(id) {
  const { types, archived } = deleteType(state.types, id, typeHasHistory(id));
  await saveTypes(types);
  await dropFromPlan(id);
  if (!archived) {
    const { [id]: _gone, ...rest } = state.templates;
    await saveTemplates(rest);
  }
  return { archived };
}

async function dropFromPlan(id) {
  const week = state.schedule.at(-1)?.days ?? {};
  if (Object.values(week).includes(id)) {
    await saveWeek(Object.fromEntries(Object.entries(week).map(([k, v]) => [k, v === id ? null : v])));
  }
}

/** Apply a split preset: its types and templates (created or reused, all editable) and the week from today. */
export async function usePreset(presetId, sessions) {
  const r = applyPreset(state.types, state.templates, presetId, sessions);
  await saveTypes(r.types);
  await saveTemplates(r.templates);
  await saveWeek(r.week);
  return r;
}

// ---- snapshots (taken before a data migration) ----
/** The newest snapshot (or the one with `id`) as a backup file's contents. */
export async function snapshotBackup(id = null) {
  const snaps = await db.getSnapshots();
  const snap = id ? snaps.find((x) => x.id === id) : snaps[0];
  return snap ? snapshotToBackup(snap) : null;
}

// ---- saved splits ("Save as my split") ----
async function saveSplits(list) {
  state.splits = list;
  await db.setMeta('splits', list);
}
const currentSnapshot = (name, id) => snapshotSplit({
  name, id, week: state.schedule.at(-1)?.days ?? {}, types: state.types, templates: state.templates,
});
/** Save the current week, its types and templates under a name. Throws on no name, a clash or the 10 limit. */
export async function saveMySplit(name) {
  const split = currentSnapshot(name);
  await saveSplits(addSplit(state.splits, split));
  return split;
}
export const renameMySplit = (id, name) => saveSplits(renameSplit(state.splits, id, name));
export const duplicateMySplit = (id) => saveSplits(duplicateSplit(state.splits, id));
export const deleteMySplit = (id) => saveSplits(deleteSplit(state.splits, id));
/** "Save the current week into this split". */
export async function updateMySplit(id) {
  const s = state.splits.find((x) => x.id === id);
  await saveSplits(updateSplit(state.splits, id, currentSnapshot(s?.name ?? 'Split')));
}
/** What applying would change (nothing is saved): restored types, hidden types. */
export function previewMySplit(id) {
  const split = state.splits.find((x) => x.id === id);
  return split ? { split, ...applySavedSplit(state.types, state.templates, split) } : null;
}
/** Apply a saved split: its types and templates come back as saved, and the week changes from today. */
export async function useMySplit(id) {
  const p = previewMySplit(id);
  if (!p) return null;
  await saveTypes(p.types);
  await saveTemplates(p.templates);
  await saveWeek(p.week);
  return p;
}

// ---- nutrition (optional, adults only, on this phone) ----
export async function saveNutrition(patch) {
  state.nutrition = normalizeNutrition({ ...state.nutrition, ...patch, updatedAt: Date.now() }); // under-18 → off
  await db.setMeta('nutrition', state.nutrition);
  return state.nutrition;
}

/** Manual daily totals; both blank removes the day. */
export async function saveIntake(date, { kcal = null, protein = null }) {
  const next = { ...state.intake };
  if (kcal == null && protein == null) delete next[date]; else next[date] = { kcal, protein };
  state.intake = normalizeIntake(next);
  await db.setMeta('intake', state.intake);
}

// ---- food log (1.22, food.js): optional, off until switched on in Settings → Food log ----
export const foodSettings = () => normalizeFoodSettings(state.settings.food ?? DEFAULT_FOOD);
export const foodOn = () => foodSettings().enabled;
export async function saveFoodSettings(patch) {
  await saveSettings({ food: normalizeFoodSettings({ ...foodSettings(), ...patch }) });
  return foodSettings();
}
/** The app's own estimate (Settings → Nutrition, when it's on and set up), for the food targets; null otherwise. */
export function nutritionEstimate() {
  const n = state.nutrition;
  if (!n.enabled) return null;
  return nutritionTargets(n, { goal: state.profile.goal, heightCm: state.profile.heightCm, thisYear: new Date(`${todayISO()}T12:00:00`).getFullYear() });
}
export const isMinorNow = () => isMinor(state.nutrition.birthYear, new Date(`${todayISO()}T12:00:00`).getFullYear());
/** The food targets: your overrides, else the estimate; none for under-18s (nutrition.js keeps estimates to adults). */
export function foodTargetsNow() {
  const minor = isMinor(state.nutrition.birthYear, new Date(`${todayISO()}T12:00:00`).getFullYear());
  return minor ? foodTargets({ proteinOnly: foodSettings().proteinOnly }, null) : foodTargets(foodSettings(), nutritionEstimate());
}
export const entriesOn = (date) => state.foodLog[date] ?? [];

async function saveFoodLog() { await db.setMeta('foodLog', state.foodLog); }
/** Replace a day's entries (an empty list removes the day). */
export async function setDayEntries(date, list) {
  const clean = (list ?? []).map(normalizeEntry).filter(Boolean).slice(0, FOOD_LIMITS.entriesPerDay);
  const next = { ...state.foodLog };
  if (clean.length) next[date] = clean; else delete next[date];
  state.foodLog = next;
  await saveFoodLog();
  return clean;
}
export async function addEntry(date, entry) {
  if (entriesOn(date).length >= FOOD_LIMITS.entriesPerDay) throw new Error(`A day holds up to ${FOOD_LIMITS.entriesPerDay} entries.`);
  return setDayEntries(date, [...entriesOn(date), entry]);
}
export const updateEntry = (date, entry) => setDayEntries(date, entriesOn(date).map((e) => (e.id === entry.id ? entry : e)));
/** Remove an entry; → { entry, index } to put it back (Undo). */
export async function deleteEntry(date, id) {
  const list = entriesOn(date);
  const index = list.findIndex((e) => e.id === id);
  if (index < 0) return null;
  const entry = list[index];
  await setDayEntries(date, list.filter((e) => e.id !== id));
  return { entry, index };
}
export async function restoreEntry(date, { entry, index }) {
  const list = [...entriesOn(date)];
  if (list.some((e) => e.id === entry.id)) return;
  list.splice(Math.min(index, list.length), 0, entry);
  await setDayEntries(date, list);
}
/** 1.24.1: a copy of one entry, right after it in the same section. → { entry, undo } */
export async function duplicateEntry(date, id) {
  const list = entriesOn(date);
  const i = list.findIndex((e) => e.id === id);
  if (i < 0) return null;
  if (list.length >= FOOD_LIMITS.entriesPerDay) throw new Error(`A day holds up to ${FOOD_LIMITS.entriesPerDay} entries.`);
  const [copy] = copyEntries([list[i]]);
  await setDayEntries(date, [...list.slice(0, i + 1), copy, ...list.slice(i + 1)]);
  return { entry: copy, undo: () => deleteEntry(date, copy.id) };
}
/** 1.24.1: bodyweight for the fat floor: the weight Settings → Nutrition uses, else the latest weigh-in. → kg | null */
export function bodyweightKg() {
  if (state.nutrition?.weightKg > 0) return state.nutrition.weightKg;
  const w = bodyEntries().filter((e) => e.weight > 0).at(-1);
  return w ? w.weight : null;
}
/** 1.24.1: carbs and fat targets, derived from the calorie target (foodui.js). */
export const macroTargetsNow = () => macroTargets(foodTargetsNow(), { weightKg: bodyweightKg() });
/**
 * 1.24.1: the insight card's dismissals, kept for the day on this phone only (localStorage, like the appearance setting):
 * not part of your data, so never in a backup. Private mode: kept while the app is open.
 */
const INSIGHT_KEY = 'vane-food-insight';
let insightMemo = null;
const readInsight = () => { try { return JSON.parse(localStorage.getItem(INSIGHT_KEY)) ?? insightMemo; } catch { return insightMemo; } };
export const insightDismissed = (date) => dismissedOn(readInsight(), date);
export function dismissInsight(date, kind) {
  insightMemo = dismissKind(readInsight(), date, kind);
  try { localStorage.setItem(INSIGHT_KEY, JSON.stringify(insightMemo)); } catch { /* blocked: the memo keeps it for now */ }
}

/** Copy one day's entries onto another (added after what's there). → the copies */
export async function copyDay(from, to) {
  const copies = copyEntries(entriesOn(from));
  if (!copies.length) return [];
  if (entriesOn(to).length + copies.length > FOOD_LIMITS.entriesPerDay) throw new Error(`A day holds up to ${FOOD_LIMITS.entriesPerDay} entries.`);
  await setDayEntries(to, [...entriesOn(to), ...copies]);
  return copies;
}

export async function saveMeal(meal) {
  const m = normalizeMeal(meal);
  if (!m) throw new Error('Give the meal a title.');
  const has = state.meals.some((x) => x.id === m.id);
  if (!has && state.meals.length >= FOOD_LIMITS.meals) throw new Error(`You can save up to ${FOOD_LIMITS.meals} meals.`);
  state.meals = has ? state.meals.map((x) => (x.id === m.id ? m : x)) : [...state.meals, m];
  await db.setMeta('meals', state.meals);
  return m;
}
/** Deleting a saved meal never touches logged entries (they keep their own copy). → the meal and its place (Undo) */
export async function deleteMeal(id) {
  const index = state.meals.findIndex((m) => m.id === id);
  if (index < 0) return null;
  const meal = state.meals[index];
  state.meals = state.meals.filter((m) => m.id !== id);
  await db.setMeta('meals', state.meals);
  return { meal, index };
}
export async function restoreMeal({ meal, index }) {
  if (state.meals.some((m) => m.id === meal.id)) return;
  const list = [...state.meals];
  list.splice(Math.min(index, list.length), 0, meal);
  state.meals = list;
  await db.setMeta('meals', state.meals);
}
export async function markMealUsed(id) {
  const m = state.meals.find((x) => x.id === id);
  if (m) await saveMeal(markUsed(m));
}
// ---- 1.23: foods and one-tap logging with an exact Undo; 1.24: the food packs (foodpacks.js) ----
/** Your foods (saved, made or used; hidden ones flagged). */
export const foods = () => myFoods(state.foodIngredients);
/** Your foods you can pick (hidden ones left out). */
export const pickableFoods = () => visibleFoods(foods());
let catalog = null;
/** The food packs, once loaded (null before). */
export const catalogNow = () => catalog;
/** Load the food packs (once; precached, so offline too). → the catalog */
export async function loadPacks() { catalog = await loadCatalog(); return catalog; }
/** The packs turned off in Settings → Food log. */
export const packsOff = () => foodSettings().packsOff ?? [];
/** Turn a pack on or off. Foods already in your Foods stay either way. */
export async function setPackOn(pack, on) {
  const off = new Set(packsOff());
  if (on) off.delete(pack); else off.add(pack);
  await saveFoodSettings({ packsOff: [...off] });
}
/** Ids of pack foods you have a copy of (shown as yours, or hidden): never shown again from the pack. */
export const copiedIds = () => new Set(state.foodIngredients.map((f) => f.id));
/** The pack foods you can pick now (packs that are on, without the ones you have a copy of). */
export const pickablePackFoods = (opts = {}) => packFoods(catalog ?? { items: STARTER_FOODS }, { packsOff: packsOff(), skip: copiedIds(), ...opts });
/** A food by id: yours first, else the pack food (the starter foods are known before the packs load). */
export const findFood = (id) => foods().find((f) => f.id === id) ?? catalog?.byId.get(id) ?? STARTER_FOODS.find((f) => f.id === id) ?? null;
export const isMine = (id) => state.foodIngredients.some((f) => f.id === id && !f.hidden);
/** Put one stored food record back exactly as it was (null = not stored: a starter food as shipped, or none). */
async function putFoodRecord(id, rec) {
  const rest = state.foodIngredients.filter((x) => x.id !== id);
  const at = state.foodIngredients.findIndex((x) => x.id === id);
  if (rec) rest.splice(at < 0 ? rest.length : at, 0, rec);
  state.foodIngredients = rest;
  await db.setMeta('foodIngredients', state.foodIngredients);
}
async function putMealRecord(id, rec) {
  const at = state.meals.findIndex((x) => x.id === id);
  if (!rec) state.meals = state.meals.filter((x) => x.id !== id);
  else if (at >= 0) state.meals = state.meals.map((x) => (x.id === id ? rec : x));
  else state.meals = [...state.meals, rec];
  await db.setMeta('meals', state.meals);
}
const storedFood = (id) => state.foodIngredients.find((x) => x.id === id) ?? null;
const storedMeal = (id) => state.meals.find((x) => x.id === id) ?? null;
/**
 * Log, then give back an Undo that removes the entry and puts the food or meal it touched back as it was (its use
 * count, last amount, or an auto-saved food it created). → { entry, undo }
 */
async function logWith(date, entry, { foodId = null, mealId = null, food = null, qty = null } = {}) {
  const prevFood = foodId ? storedFood(foodId) : null;
  const prevMeal = mealId ? storedMeal(mealId) : null;
  await addEntry(date, entry);
  if (foodId) { const f = food ?? findFood(foodId); if (f) await saveIngredient(markFoodUsed(f, qty ?? f.lastQty ?? 1)); }
  if (mealId) await markMealUsed(mealId);
  return {
    entry,
    undo: async () => {
      await deleteEntry(date, entry.id);
      if (foodId) await putFoodRecord(foodId, prevFood);
      if (mealId && prevMeal) await putMealRecord(mealId, prevMeal);
    },
  };
}
/** An amount of a saved food (starter foods included). */
export const logFood = (date, food, qty, section) => logWith(date, foodEntry(food, qty, { section }), { foodId: food.id, food, qty });
/** Servings of a saved meal. */
export function logMeal(date, meal, servings = 1, section) {
  return logWith(date, normalizeEntry({ ...mealEntry(meal, { servings }), section }), { mealId: meal.id });
}
/** A past entry again (Recent): the same numbers; its meal or food counts one more use. */
export function relog(date, entry, section, servings = entry.servings) {
  const e = relogEntry({ ...entry, servings }, { section });
  const qty = e.foodId && e.ingredients?.length === 1 ? e.ingredients[0].qty * e.servings : null;
  return logWith(date, e, { foodId: e.foodId && findFood(e.foodId) ? e.foodId : null, mealId: e.mealId && storedMeal(e.mealId) ? e.mealId : null, qty });
}
/**
 * Quick add / "Create": the typed numbers as an entry; with a name, saved as a food too (auto-saved), so next time it
 * is two taps. → { entry, food, created, undo }
 */
export async function quickLog(date, values, section) {
  const auto = autoFood(values, [...foods(), ...pickablePackFoods()]);
  const entry = normalizeEntry({ ...quickEntry(values), section, ...(auto ? { foodId: auto.food.id } : {}) });
  if (!auto) return { ...(await logWith(date, entry)), food: null, created: false };
  const prev = storedFood(auto.food.id);
  if (auto.created || auto.updated) await saveIngredient(auto.food);
  const r = await logWith(date, entry, { foodId: auto.food.id, food: findFood(auto.food.id), qty: values.servings ?? 1 });
  return { ...r, food: auto.food, created: auto.created, undo: async () => { await r.undo(); await putFoodRecord(auto.food.id, prev); } };
}
/** "Save these as a meal" from the entries just added. → the meal */
export async function saveAddedAsMeal(entries, title) {
  const m = mealFromAdded(entries, title);
  if (!m) throw new Error('Nothing to save.');
  await saveMeal(m);
  return m;
}
/** Hide a food from Foods and search (a pack food: a hidden copy, so it stays out of search). → Undo */
export async function hideFood(id) {
  const f = findFood(id);
  if (!f) return null;
  const prev = storedFood(id);
  await saveIngredient({ ...f, hidden: true });
  return () => putFoodRecord(id, prev);
}
/** "Add to my foods" (the star): a pack food copied into your Foods as it is, not logged. → Undo */
export async function addToMyFoods(food) {
  const prev = storedFood(food.id);
  await saveIngredient({ ...food, hidden: false });
  return () => putFoodRecord(food.id, prev);
}
/** "Remove from my foods": your copy of a pack food goes (the pack food shows in the pack again). → Undo */
export async function removeFromMyFoods(id) {
  const prev = storedFood(id);
  if (!prev) return null;
  await putFoodRecord(id, null);
  return () => putFoodRecord(id, prev);
}
/** Pack foods back to the pack's numbers, hidden ones shown again (your own foods and use counts stay). */
export async function resetPackFoods() {
  const cat = await loadPacks();
  state.foodIngredients = resetPackFoodsIn(state.foodIngredients, cat.byId);
  await db.setMeta('foodIngredients', state.foodIngredients);
}
/** { edited, hidden }: your copies of pack foods changed from the pack, and the ones hidden. */
export const packChanges = () => packFoodChanges(state.foodIngredients, catalog?.byId ?? new Map());

export async function saveIngredient(ing) {
  const i = normalizeIngredient(ing);
  if (!i) throw new Error('Give the ingredient a name.');
  const has = state.foodIngredients.some((x) => x.id === i.id);
  if (!has && state.foodIngredients.length >= FOOD_LIMITS.savedIngredients) throw new Error(`You can save up to ${FOOD_LIMITS.savedIngredients} ingredients.`);
  state.foodIngredients = has ? state.foodIngredients.map((x) => (x.id === i.id ? i : x)) : [...state.foodIngredients, i];
  await db.setMeta('foodIngredients', state.foodIngredients);
  return i;
}
export async function deleteIngredient(id) {
  const index = state.foodIngredients.findIndex((x) => x.id === id);
  if (index < 0) return null;
  const ingredient = state.foodIngredients[index];
  state.foodIngredients = state.foodIngredients.filter((x) => x.id !== id);
  await db.setMeta('foodIngredients', state.foodIngredients);
  return { ingredient, index };
}
export async function restoreIngredient({ ingredient, index }) {
  if (state.foodIngredients.some((x) => x.id === ingredient.id)) return;
  const list = [...state.foodIngredients];
  list.splice(Math.min(index, list.length), 0, ingredient);
  state.foodIngredients = list;
  await db.setMeta('foodIngredients', state.foodIngredients);
}

// ---- body log ----
export const bodyEntries = () => [...state.body.values()].sort((a, b) => (a.date < b.date ? -1 : 1));

export async function saveBodyEntry(raw) {
  const entry = normalizeBodyEntry({ ...raw, updatedAt: Date.now() });
  if (!entry) throw new Error(`Enter a bodyweight (${units() === 'lb' ? '45 to 880 lb' : '20 to 400 kg'}) or at least one measurement.`);
  state.body.set(entry.date, entry);
  await db.put('body', entry);
  return entry;
}

export async function deleteBodyEntry(date) {
  state.body.delete(date);
  await db.del('body', date);
}

// ---- skip reasons ----
/** Set or clear (null) the reason a planned day was skipped. */
export async function setSkipReason(date, reason) {
  const next = { ...state.skipReasons };
  if (SKIP_REASONS.includes(reason)) next[date] = reason; else delete next[date];
  state.skipReasons = next;
  await db.setMeta('skipReasons', state.skipReasons);
}

// ---- plan ----
/** Change the weekly schedule from today on; past days keep the plan they had. */
export async function saveWeek(days) {
  state.schedule = withWeekFrom(state.schedule, todayISO(), days);
  await db.setMeta('schedule', state.schedule);
}

export async function saveTemplates(templates) {
  state.templates = normalizeTemplates(templates);
  await db.setMeta('templates', state.templates);
  await syncCatalog();
}

/** Every template back to its starter list: the built-in defaults, a preset type's list, or empty. */
export async function resetTemplates() {
  const out = {};
  for (const t of state.types) {
    if (t.kind === 'lift') out[t.id] = structuredClone(DEFAULT_TEMPLATES[t.id] ?? PRESET_TEMPLATES[t.name] ?? []);
  }
  await saveTemplates(out);
}

// ---- backup ----
export function exportPayload() {
  return {
    app: 'workout-tracker',
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    units: 'kg', // stored units: weights in kg and lengths in cm, whatever the profile shows
    profile: state.profile,
    sessionTypes: state.types, // schema v7: ids are what sessions, plan and templates refer to
    nutrition: state.nutrition, // schema v9 (off unless you switched it on)
    intake: state.intake,
    foodLog: state.foodLog, // 1.22 (food.js)
    meals: state.meals,
    foodIngredients: state.foodIngredients,
    splits: state.splits, // schema v10
    settings: state.settings,
    schedule: state.schedule,
    templates: state.templates,
    body: bodyEntries(),
    skipReasons: state.skipReasons,
    exercises: [...state.catalog.values()], // custom exercises and muscle tags (schema v5)
    sessions: allSessions().filter((s) => !isEmpty(s)).sort((a, b) => (a.date < b.date ? -1 : 1)),
  };
}

export async function markExported() {
  state.lastExportAt = Date.now();
  await db.setMeta('lastExportAt', state.lastExportAt);
}

/**
 * mode: 'merge' (imported day replaces the same date; your plan is kept)
 *    or 'replace' (wipe first; plan and settings come from the file when it has them).
 */
export async function importData(parsed, mode) {
  const { sessions, customExercises = [], settings, schedule, templates, body = [], muscles = {}, skipReasons = {} } = parsed;
  // The file's exercise catalog: v5 files carry it; older files are converted the same way as on startup.
  const names = sessions.flatMap((s) => s.exercises.filter((e) => e.kind !== 'cardio').map((e) => e.name));
  const incoming = parsed.exercises
    ? new Map(parsed.exercises.map((r) => [r.key, r]))
    : buildCatalog({
      names, v4Records: customExercises.map((n) => ({ key: keyOf(n), name: n })), v4Muscles: muscles, v4Defaults: DEFAULT_MUSCLES, index: state.libIndex,
    });
  for (const n of names) if (!incoming.has(keyOf(n))) incoming.set(keyOf(n), recordForName(n, state.libIndex));
  // Merge keeps your own exercise records (muscle tags, favourites); replace takes the file's.
  const catalog = mode === 'replace' ? incoming : new Map([...incoming, ...state.catalog]);
  // Reasons are per date, like sessions: the file wins on a clash when merging.
  const mergedReasons = mode === 'replace' ? skipReasons : { ...state.skipReasons, ...skipReasons };
  await db.run(['sessions', 'exercises', 'meta', 'body'], 'readwrite', (tx) => {
    const ss = tx.objectStore('sessions');
    const es = tx.objectStore('exercises');
    const bs = tx.objectStore('body');
    if (mode === 'replace') { ss.clear(); es.clear(); bs.clear(); }
    sessions.forEach((s) => ss.put(s));
    body.forEach((e) => bs.put(e));
    catalog.forEach((r) => es.put(r));
    if (mode === 'replace') {
      const meta = tx.objectStore('meta');
      meta.put({ key: 'settings', value: { ...DEFAULT_SETTINGS, ...settings } });
      if (schedule) meta.put({ key: 'schedule', value: schedule });
      if (templates) meta.put({ key: 'templates', value: templates });
    }
    tx.objectStore('meta').put({ key: 'skipReasons', value: mergedReasons });
  });
  state.catalog = catalog;
  refreshNames();
  state.skipReasons = mergedReasons;
  // Types: "Replace all" takes the file's list (older files: the built-ins); merging adds the file's types you
  // don't have, so every imported day keeps its name and colour. Your own types are never changed by a merge.
  if (mode === 'replace') await saveTypes(parsed.sessionTypes ?? defaultTypes());
  else if (parsed.sessionTypes) {
    const mine = new Set(state.types.map((t) => t.id));
    const added = parsed.sessionTypes.filter((t) => !mine.has(t.id));
    if (added.length) await saveTypes([...state.types, ...added.map((t, i) => ({ ...t, order: state.types.length + i }))]);
  }
  // Saved splits: "Replace all" takes the file's; merging keeps yours and adds the file's others (up to 10).
  const fileSplits = parsed.splits ?? [];
  await saveSplits(mode === 'replace' ? fileSplits
    : normalizeSplits([...state.splits, ...fileSplits.filter((f) => !state.splits.some((m) => m.id === f.id || m.name.toLowerCase() === f.name.toLowerCase()))]));
  // Nutrition: "Replace all" takes the file's; merging keeps your settings and adds the file's intake days.
  if (mode === 'replace') {
    state.nutrition = normalizeNutrition(parsed.nutrition);
    state.intake = normalizeIntake(parsed.intake);
  } else {
    state.intake = normalizeIntake({ ...parsed.intake, ...state.intake });
  }
  await db.setMeta('nutrition', state.nutrition);
  await db.setMeta('intake', state.intake);
  // Food (1.22): "Replace all" takes the file's; merging adds the file's entries (by id, day by day), meals and
  // ingredients it doesn't already have (yours win on a clash).
  if (mode === 'replace') {
    state.foodLog = parsed.foodLog ?? {};
    state.meals = parsed.meals ?? [];
    state.foodIngredients = parsed.foodIngredients ?? [];
  } else {
    const log = { ...state.foodLog };
    for (const [date, list] of Object.entries(parsed.foodLog ?? {})) {
      const mine = log[date] ?? [];
      log[date] = [...mine, ...list.filter((e) => !mine.some((m) => m.id === e.id))].slice(0, FOOD_LIMITS.entriesPerDay);
    }
    state.foodLog = normalizeFoodLog(log);
    state.meals = normalizeMeals([...state.meals, ...(parsed.meals ?? []).filter((m) => !state.meals.some((x) => x.id === m.id))]);
    state.foodIngredients = normalizeIngredients([...state.foodIngredients, ...(parsed.foodIngredients ?? []).filter((i) => !state.foodIngredients.some((x) => x.id === i.id))]);
  }
  await db.setMeta('foodLog', state.foodLog);
  await db.setMeta('meals', state.meals);
  await db.setMeta('foodIngredients', state.foodIngredients);
  // Profile: "Replace all" takes the file's answers when it has them; this phone keeps its own first-run state.
  if (mode === 'replace' && parsed.profile) {
    state.profile = normalizeProfile({ ...parsed.profile, onboarding: state.profile.onboarding, setupCardDismissed: state.profile.setupCardDismissed });
    setUnits(state.profile.units);
    await db.setMeta('profile', state.profile);
  }
  if (mode === 'replace') {
    state.sessions.clear();
    state.body.clear();
    state.settings = { ...DEFAULT_SETTINGS, ...settings };
    setLengthUnits(state.settings.lengthUnit);
    if (schedule) state.schedule = schedule;
    if (templates) state.templates = templates;
  }
  sessions.forEach((s) => state.sessions.set(s.date, s));
  body.forEach((e) => state.body.set(e.date, e));
  await syncCatalog(); // e.g. "Replace all" from a file without your templates' exercises
}

export { migrateBackup };

export async function eraseAll() {
  await db.run(['sessions', 'exercises', 'meta', 'body', 'snapshots'], 'readwrite', (tx) => {
    ['sessions', 'exercises', 'meta', 'body', 'snapshots'].forEach((n) => tx.objectStore(n).clear()); // "erase all" means all
  });
  state.body.clear();
  state.catalog = new Map();
  state.skipReasons = {};
  state.profile = { ...DEFAULT_PROFILE }; // back to a fresh install: the first-run flow shows again
  state.types = defaultTypes();
  setTypes(state.types);
  state.nutrition = { ...DEFAULT_NUTRITION };
  state.intake = {};
  state.foodLog = {};
  state.meals = [];
  state.foodIngredients = [];
  state.splits = [];
  setUnits('kg');
  setLengthUnits(null);
  pending.forEach((p) => clearTimeout(p.timer));
  pending.clear();
  state.sessions.clear();
  state.settings = { ...DEFAULT_SETTINGS };
  state.lastExportAt = null;
  state.schedule = defaultSchedule(todayISO());
  state.templates = normalizeTemplates(DEFAULT_TEMPLATES);
  await db.run('meta', 'readwrite', (tx) => {
    tx.objectStore('meta').put({ key: 'schedule', value: state.schedule });
    tx.objectStore('meta').put({ key: 'templates', value: state.templates });
    tx.objectStore('meta').put({ key: 'profile', value: state.profile });
    tx.objectStore('meta').put({ key: 'sessionTypes', value: state.types });
    tx.objectStore('meta').put({ key: 'nutrition', value: state.nutrition });
    tx.objectStore('meta').put({ key: 'intake', value: state.intake });
  });
}
