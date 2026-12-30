// Day screen: log a set in two taps. Sticky session bar, collapsible exercise groups, finish sheet.
import { h, icon, plate, toast, confirmDialog, sheet } from '../ui.js';
import * as store from '../store.js';
import { exName as exLabel } from '../library.js';
import { fmtW, fmtWU, parseShownW, shownVolume, wUnit, units, naturalStep, bumpWeight } from '../units.js';
import {
  baseRest, ownRest, restAfter, restBeforeNext, chooseRest, savedRestText, parseRestInput, isRest, MECHANICS, MECHANIC_LABEL, restSettings,
} from '../rest.js';
import { goalHint } from '../profile.js';
import { activityFor, newCardioExercise, isCardioExercise, derive, FIELDS as CARDIO_FIELDS, ACTIVITIES } from '../cardio.js';
import { dUnit, spUnit, toShownD, fromShownD, fmtD, fmtSp } from '../units.js';
import { pickerTypes, typeById, typeName, typeColor } from '../types.js';
import {
  BREAK, SKIP_REASONS, uid, SET_TYPE_LABEL, SET_LABELS, isTrainingType, newSession, newExercise, newSet,
  exerciseKey, cleanName, cleanNote, parseWeight, parseReps, parseMinutes, formatTarget, formatReps,
} from '../model.js';
import {
  lastSetsFor, formatSet, lastSessionOfType, prsForSession, prSetCount, formatSets, formatSetGroups, fmtNum, fmtInt,
  exerciseUsage, isLoggedSet, volumePRsForSession,
} from '../stats.js';
import {
  scheduledFor, exercisesFromTemplate, plannedExercise, templateItemFor, templateFor, weightStepFor,
  copySessionTo, WARMUP_ID, moveItem, dayOrder, applyDayOrder, reorderTemplate, workoutSummary, dayCount, withCardio, cardioClockStart,
} from '../plan.js';
import { suggest, setTargets, estimateTargets, targetHit } from '../progression.js';
import { pickSource, volumeVsComparable } from '../slots.js';
import { foodDayCard } from './foodcard.js';
import { startRest, stopRest, getRest, formatClock, formatElapsed, buzz } from '../timer.js';
import { setKeepAwake, wakeLockSupported } from '../wakelock.js';
import { todayISO, addDays, formatDayTitle, formatShort, monthOf, monthKey, relativeDay, isValidISODate } from '../dates.js';
import { openExercisePicker } from './picker.js';
import { groupIcon } from '../muscles.js';
import { LIFTS, isLiftExercise } from '../programs.js';
import { fillDraft, isApplied, undoPatch, patchSession, hidesSuggestion, programTargets } from '../follow.js';
import {
  buildWarmup, showsWarmup, warmupOf, warmupLocks, startWarmup, setWarmupDone, WARMUP_HINT,
  warmupDuration, warmupLiveMs, workoutElapsed, warmupPos, setWarmupPos, warmupState,
} from '../warmup.js';

const REST_PRESETS = [45, 60, 90, 120, 150, 180, 240];
const NEXT_PRESETS = [60, 90, 120, 180, 240]; // rest before the next exercise (1.19.2)
const SET_CYCLE = { working: 'warmup', warmup: 'failure', failure: 'working' };
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const isExDone = (ex) => (isCardioExercise(ex) ? !!ex.cardio?.done : ex.sets.length > 0 && ex.sets.every((s) => s.done));
/** 754 000 ms → "13 min"; under a minute → "under 1 min"; an hour or more → "1 h 5 min". */
const fmtMinutes = (ms) => {
  const m = Math.round(ms / 60000);
  if (ms < 60000) return 'under 1 min';
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
};
/** A suggested set: "20 × 8" (bodyweight: "BW × 12"), in the shown unit. */
const fmtTargetSet = (t) => `${t.weight === 0 ? 'BW' : fmtW(t.weight)} × ${t.reps}`;

export function renderDay(root, date) {
  const today = todayISO();
  const when = date > today ? 'future' : date === today ? 'today' : 'past';
  const scheduled = scheduledFor(date, store.state.schedule);

  // A day with nothing logged opens pre-filled from the weekly plan as an unsaved *draft*;
  // it's saved the moment you change anything. Viewing alone never creates data.
  let session = store.getSession(date);
  let draft = false;
  if (!session && isTrainingType(scheduled)) {
    session = buildSession(scheduled);
    draft = true;
    // A followed program's week, if this is its day (follow.js): part of the draft, so nothing is saved by looking.
    for (const lift of Object.values(LIFTS)) fillDraft({ lift, program: store.state.settings.programs?.[lift.id], session, unit: units() });
  }
  let trainAnyway = false;
  const expanded = new Set(); // finished exercises the user opened again
  const shut = new Set(); // unfinished exercises the user collapsed
  let autoFinished = false; // finished by ticking the last set (undone if that set is unticked)

  const view = h('div', { class: 'view day-view' });
  root.append(view);

  const saveStatus = h('span', { class: 'save-status', 'aria-live': 'polite' });
  const offSave = store.onSaveState((st) => {
    saveStatus.dataset.state = st;
    saveStatus.textContent = { saving: 'Saving', saved: 'Saved', error: 'Not saved. Check storage in Settings.' }[st] ?? '';
  });

  let exList = null;
  let barEls = null;
  let heroObserver = null;
  let mini = null;
  const cardioTimers = new Set(); // running Start/Stop timers on cardio cards
  const lastFor = new Map(); // exercise id → where its last time comes from (slots.js pickSource), for targets and hints
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite' }); // "Squat moved to 2 of 5"

  // A day starts from its type's template, in order, cardio included (a Cardio day's template is Treadmill).
  function buildSession(type) {
    const s = newSession(date, store.state.settings, type);
    s.exercises = exercisesFromTemplate(type, store.state.templates, store.allSessions(), date, today);
    return s;
  }

  // Re-render the whole screen, keeping focus on the same logical control.
  function render() {
    const fkey = document.activeElement?.dataset?.fkey;
    cardioTimers.forEach(clearInterval);
    cardioTimers.clear();
    let body;
    if (session && session.type !== BREAK) body = editor();
    else if (session) body = restDay();
    else if (scheduled === BREAK && !trainAnyway) body = breakState();
    else body = emptyState();
    // The whole screen takes the session colour: header, progress, buttons, done tint, rest bar.
    view.className = `view day-view t-${heroSlug() ?? 'none'}`;
    const top = hero();
    view.replaceChildren(top, miniBar(), foodDayCard(date) ?? '', body, live); // 1.22: the Food card, when the food log is on
    heroObserver?.disconnect();
    heroObserver = new IntersectionObserver(([e]) => view.querySelector('.day-mini')?.classList.toggle('show', !e.isIntersecting && !!session && session.type !== BREAK), { threshold: 0 });
    heroObserver.observe(top.querySelector('.hero-row') ?? top);
    if (fkey) view.querySelector(`[data-fkey="${CSS.escape(fkey)}"]`)?.focus({ preventScroll: true });
    if (session && session.type !== BREAK) refreshDerived();
    tickClock();
  }

  function ensureSaved() {
    if (!draft) return;
    draft = false;
    store.addSession(session);
    view.querySelector('.draft-note')?.remove();
  }

  function changed() {
    ensureSaved();
    store.scheduleSave(session);
    refreshDerived();
  }

  async function structural() {
    ensureSaved();
    await store.saveNow(session);
    await store.syncPrograms(); // e.g. a Deadlift was added, removed or undone: a followed week goes where it belongs
    render();
  }

  async function start(type) {
    session = type === BREAK ? newSession(date, store.state.settings, BREAK) : buildSession(type);
    draft = false;
    await store.addSession(session);
    await store.syncPrograms();
    render();
  }

  // Slim sticky bar that slides in once the header block scrolls away, so progress stays in view.
  function miniBar() {
    const slug = heroSlug();
    mini = { count: h('span', { class: 'num' }), clock: h('span', { class: 'num mini-clock' }) };
    return h('div', { class: `day-mini${slug ? ` t-${slug}` : ' t-none'}`, 'aria-hidden': 'true' },
      h('span', { class: 'mini-name' }, session?.type ? typeName(session.type) : ''), mini.count, mini.clock);
  }

  // ---------- header block in the session colour: name, date, menu, big sets count, progress ----------
  function heroSlug() {
    const t = session?.type ?? (scheduled && !trainAnyway ? scheduled : null);
    return t ? typeColor(t) : null;
  }

  function hero() {
    const slug = heroSlug();
    const training = session && session.type !== BREAK;
    const name = session?.type ? typeName(session.type) : session ? 'Workout' : scheduled === BREAK && !trainAnyway ? 'Break day' : scheduled && !trainAnyway ? typeName(scheduled) : 'No workout yet';
    const count = h('span', { class: 'hero-count num', 'aria-live': 'polite' });
    const pr = h('span', { class: 'hero-pr', hidden: true });
    const fill = h('span', { class: 'hero-fill' });
    const clock = h('span', { class: 'chip on-block hero-clock', hidden: true }, icon('clock'), h('span', { class: 'num' }));
    // Cardio is part of the day (still one session): a small badge with its minutes.
    const cardioList = training ? session.exercises.filter(isCardioExercise) : [];
    const cardioMin = cardioList.reduce((n, e) => n + (e.cardio.minutes ?? 0), 0);
    const cardioBadge = cardioList.length ? h('span', { class: 'chip on-block hero-cardio', id: 'hero-cardio' }, icon('run'),
      h('span', {}, cardioMin ? `Cardio ${fmtNum(cardioMin, 1)} min` : 'Cardio')) : null;
    barEls = { count, clock, fill, pr };
    return h('header', { class: `day-hero${slug ? ` t-${slug}` : ' t-none'}` },
      h('div', { class: 'hero-top' },
        h('a', { class: 'icon-btn on-block', href: `#/cal/${monthKey(monthOf(date))}`, 'aria-label': 'Back to calendar' }, icon('chevL')),
        h('div', { class: 'hero-title' },
          h('h1', { tabindex: '-1' },
            session && session.type !== BREAK
              ? h('button', { class: 'hero-type', onclick: openTypeSheet, dataset: { fkey: 'type-chip' }, 'aria-label': `Session type: ${name}. Change` },
                name, icon('chevD', 'small'))
              : h('span', { class: 'hero-type' }, name)),
          h('p', { class: 'hero-date' }, `${formatDayTitle(date)}, ${relativeDay(date, today).toLowerCase()}`, ' ', saveStatus)),
        h('button', { class: 'icon-btn on-block', 'aria-label': 'Day options', onclick: openMenu }, icon('more'))),
      training ? [
        h('div', { class: 'hero-row' }, count, pr),
        h('div', { class: 'hero-bar', role: 'presentation' }, fill),
        h('div', { class: 'hero-chips' }, clock, cardioBadge),
      ] : null);
  }

  // Total time runs from the warm-up start (or the first ticked set) to the finish, warm-up included (warmup.js).
  // Ending the warm-up never stops it. It only runs live on today; another day shows it once finished.
  function tickClock() {
    paintWarmupClock();
    const ms = barEls && session && (when === 'today' || session.finishedAt) ? workoutElapsed(session, Date.now()) : null;
    if (ms == null) return;
    barEls.clock.hidden = false;
    barEls.clock.lastChild.textContent = formatElapsed(ms);
    if (mini) mini.clock.textContent = formatElapsed(ms);
    barEls.clock.setAttribute('aria-label', `${session.finishedAt ? 'Workout took' : 'Elapsed'} ${formatElapsed(ms)}`);
  }
  const clockHandle = setInterval(tickClock, 1000);

  // ---------- scheduled break, nothing logged ----------
  function breakState() {
    return h('section', { class: 'empty-state' },
      plate('break', 'break', 'big'),
      h('h2', {}, 'Break day'),
      h('p', { class: 'muted' }, 'Rest is part of the plan.'),
      h('div', { class: 'stack' },
        h('button', { class: 'btn primary block', onclick: () => start(BREAK) },
          when === 'future' ? 'Keep as rest day' : 'Log rest day'),
        h('button', { class: 'btn block', onclick: () => { trainAnyway = true; render(); } }, 'Train anyway'),
        addCardioButton('btn block')),
      weighInLink());
  }

  function restDay() {
    return h('div', { class: 'stack' },
      h('section', { class: 'empty-state' },
        plate('rest', 'break', 'big'),
        h('h2', {}, when === 'future' ? 'Rest day planned' : 'Rest day logged'),
        h('p', { class: 'muted' }, 'Changed your mind? Pick a session type, or add some cardio.'),
        typeButtons(),
        addCardioButton('btn block')),
      notesField(),
      weighInLink(),
      deleteButton());
  }

  // ---------- nothing planned (or "train anyway") ----------
  function emptyState() {
    return h('section', { class: 'empty-state' },
      h('h2', {}, trainAnyway ? 'Train anyway' : when === 'future' ? 'Nothing planned' : 'No workout logged'),
      h('p', { class: 'muted' }, 'Pick a session type. Its template loads with your last weights.'),
      typeButtons(),
      h('div', { class: 'stack' },
        h('button', { class: 'btn block', onclick: () => start(null) }, icon('plus'),
          when === 'future' ? 'Plan without a type' : 'Start without a type'),
        addCardioButton('btn block'),
        trainAnyway ? null : h('button', { class: 'btn block subtle', onclick: () => start(BREAK) }, 'Mark as break day')),
      weighInLink());
  }

  function typeButtons() {
    // Every type you can pick (Session types in the Planner), each with its name: colour is never the only cue.
    return h('div', { class: 'type-grid' }, pickerTypes().map((t) => h('button', {
      class: `type-opt t-${typeColor(t.id)}`, onclick: () => (session ? changeType(t.id) : start(t.id)),
    }, plate('done', typeColor(t.id)), h('span', {}, t.name))));
  }

  function weighInLink() {
    const e = store.state.body.get(date);
    if (!e && date > today) return null;
    return h('a', { class: 'card row-link', href: `#/progress/~body/${date}` },
      icon('scale'),
      e ? (e.weight != null ? h('span', {}, 'Weigh-in ', h('strong', { class: 'num' }, fmtWU(e.weight))) : h('span', {}, 'Body log: measurements')) : h('span', {}, 'Log weigh-in'),
      icon('chevR', 'end'));
  }

  // ---------- editor ----------
  function editor() {
    const list = store.allSessions();
    const parts = [];

    if (draft) {
      parts.push(h('p', { class: 'draft-note' }, icon('info'),
        h('span', {}, h('strong', {}, `${typeName(session.type)} from your plan. `),
          when === 'future'
            ? 'Nothing is saved until you change something.'
            : 'Weights are from last time. Tick each set when you finish it.')));
    } else if (scheduled && session.type && session.type !== scheduled) {
      parts.push(h('p', { class: 'draft-note' }, icon('info'), h('span', {}, `Changed from ${typeName(scheduled)} for this day only.`)));
    }

    // A past planned day with nothing logged: offer an optional one-tap reason.
    if (draft && when === 'past') parts.push(skipReasonRow());

    // The day's cards in order: exercises, cardio, and the warm-up card where it sits (first unless moved).
    const byId = new Map(session.exercises.map((ex) => [ex.id, ex]));
    exList = h('div', { class: 'ex-list' }, cardOrder().map((id) => (id === WARMUP_ID ? warmupCard() : exerciseGroup(byId.get(id), list))));
    parts.push(h('section', { class: 'ex-section', 'aria-label': 'Exercises' },
      h('p', { class: 'sr-only', id: 'grip-help' }, 'Drag, or use the up and down arrow keys, to change the order. Changes this day only.'),
      exList,
      session.exercises.length ? null : h('p', { class: 'muted empty-ex' }, 'No exercises yet. Add one to get going.'),
      h('div', { class: 'add-rows' },
        h('button', { class: 'add-row', onclick: addExerciseFlow, dataset: { fkey: 'add-exercise' } }, icon('plus'), 'Add exercise'),
        addCardioButton('add-row'))));

    if (when !== 'future') parts.push(finishBlock());
    parts.push(notesField(), weighInLink());
    if (!draft) parts.push(deleteButton());
    return h('div', { class: 'stack day-body' }, parts);
  }

  function skipReasonRow() {
    const row = h('div', { class: 'skip-row' });
    const draw = () => {
      const cur = store.state.skipReasons[date] ?? null;
      row.replaceChildren(
        h('p', { class: 'fine' }, 'Skipped this day? Note why. It’s optional.'),
        h('div', { class: 'reasons', role: 'group', 'aria-label': 'Reason for skipping' }, SKIP_REASONS.map((r) => h('button', {
          class: 'reason', 'aria-pressed': String(cur === r), dataset: { reason: r },
          onclick: async () => {
            await store.setSkipReason(date, cur === r ? null : r);
            draw();
            row.querySelector(`[data-reason="${r}"]`)?.focus({ preventScroll: true });
          },
        }, r))));
    };
    draw();
    return row;
  }

  function finishBlock() {
    if (session.finishedAt) {
      const ms = workoutElapsed(session, session.finishedAt);
      const took = ms != null ? ` in ${formatElapsed(ms)}` : '';
      return h('div', { class: 'card finished-row' },
        h('span', { class: 'check-dot' }, icon('check')),
        h('span', {}, `Workout finished${took}`),
        h('button', { class: 'btn small', onclick: openFinishSheet }, 'See summary'));
    }
    return h('button', { class: 'btn session block finish-btn', onclick: openFinishSheet }, icon('flag'), 'Finish workout');
  }

  function notesField() {
    return h('div', { class: 'card field notes-field' },
      h('label', { for: 'notes', class: 'label' }, 'Notes'),
      autoGrow(h('textarea', {
        id: 'notes', rows: '2', placeholder: 'How did it feel?', dataset: { fkey: 'notes' },
        value: session?.notes ?? '',
        oninput: (e) => { session.notes = e.target.value; autoGrowNow(e.target); changed(); },
      })));
  }

  function deleteButton() {
    return h('button', { class: 'btn danger-ghost block', onclick: deleteDay }, icon('trash'),
      scheduled ? 'Clear this day' : 'Delete this day');
  }

  // ---------- menus & sheets ----------
  function openMenu() {
    const list = store.allSessions();
    const last = session?.type && session.type !== BREAK ? lastSessionOfType(list, session.type, date, today) : null;
    const missing = missingFromTemplate();
    sheet({
      title: formatDayTitle(date),
      label: 'Day options',
      build: (close) => {
        const item = (ic, label, fn, cls = '') => h('button', { class: `menu-item ${cls}`, onclick: () => { close(); fn(); } }, icon(ic), h('span', {}, label));
        const awake = h('input', {
          id: 'keep-awake', type: 'checkbox', class: 'switch', checked: !!store.state.settings.keepAwake, disabled: !wakeLockSupported(),
          onchange: async (e) => {
            await store.saveSettings({ keepAwake: e.target.checked });
            const held = await setKeepAwake(e.target.checked && when === 'today');
            if (e.target.checked && when === 'today' && !held) toast('Couldn’t keep the screen on right now.');
          },
        });
        return h('div', { class: 'menu' },
          h('div', { class: 'menu-row2' },
            h('a', { class: 'menu-item', href: `#/day/${addDays(date, -1)}`, onclick: (e) => { e.preventDefault(); close(); location.replace(`#/day/${addDays(date, -1)}`); } }, icon('chevL'), h('span', {}, 'Previous day')),
            h('a', { class: 'menu-item', href: `#/day/${addDays(date, 1)}`, onclick: (e) => { e.preventDefault(); close(); location.replace(`#/day/${addDays(date, 1)}`); } }, h('span', {}, 'Next day'), icon('chevR'))),
          session && session.type !== BREAK ? item('plus', 'Add exercise', addExerciseFlow) : null,
          session ? item('dumbbell', 'Change session type', openTypeSheet) : null,
          missing.length ? item('plan', `Add missing from ${typeName(session.type)} template (${missing.length})`, addMissing) : null,
          last ? item('copy', `Copy exercises from last ${typeName(session.type)} (${formatShort(last.date, today)})`, () => copyFrom(last)) : null,
          session && !draft && session.type !== BREAK && session.exercises.length ? item('calendar', 'Copy to another date', openCopySheet) : null,
          h('div', { class: 'menu-item switch-row' },
            icon('sun'),
            h('label', { for: 'keep-awake' }, 'Keep screen awake', h('small', {}, wakeLockSupported() ? 'During today’s workout' : 'Not supported in this browser')),
            awake),
          session && !draft ? item('trash', scheduled ? 'Clear this day' : 'Delete this day', deleteDay, 'danger') : null);
      },
    });
  }

  function openTypeSheet() {
    sheet({
      title: 'Session type',
      // Your types plus Break; a hidden or archived type this day already uses stays listed.
      build: (close) => h('div', { class: 'type-grid' }, [
        ...pickerTypes().map((t) => t.id),
        ...(session?.type && session.type !== BREAK && !pickerTypes().some((t) => t.id === session.type) && typeById(session.type) ? [session.type] : []),
        BREAK,
      ].map((t) => h('button', {
        class: `type-opt t-${typeColor(t)}`, 'aria-pressed': String(session?.type === t),
        onclick: () => { close(); changeType(t); },
      }, plate(t === BREAK ? 'break' : 'done', typeColor(t)), h('span', {}, typeName(t))))),
    });
  }

  // ---------- type changes ----------
  const hasEnteredSets = () => session.exercises.some((e) => e.sets.some((s) => s.done));

  async function changeType(t) {
    if (!session) { start(t); return; }
    if (t === session.type) return;
    if (hasEnteredSets()) {
      const ok = await confirmDialog({
        title: `Switch to ${typeName(t)}?`,
        message: t === BREAK
          ? 'This day becomes a rest day and the sets you’ve ticked are removed.'
          : `This loads your ${typeName(t)} template in place of the current exercises. Ticked sets are removed.`,
        confirmLabel: 'Switch',
        danger: true,
      });
      if (!ok) return;
    }
    session.type = t;
    if (t === BREAK) {
      session.exercises = [];
      session.startedAt = null;
      session.finishedAt = null;
      delete session.warmup;
    } else {
      session.exercises = exercisesFromTemplate(t, store.state.templates, store.allSessions(), date, today);
      if (session.warmup) Object.assign(session, setWarmupPos(session, 0)); // a new list: the warm-up goes first again
    }
    await structural();
  }

  function missingFromTemplate() {
    if (!session?.type || session.type === BREAK) return [];
    const present = new Set(session.exercises.map((e) => exerciseKey(e.name)));
    return templateFor(session.type, store.state.templates).filter((t) => !present.has(exerciseKey(t.name)));
  }

  async function addMissing() {
    const list = store.allSessions();
    missingFromTemplate().forEach((t) => session.exercises.push(plannedExercise(t.name, t, list, date, today)));
    await structural();
  }

  async function copyFrom(last) {
    const present = new Set(session.exercises.map((e) => exerciseKey(e.name)));
    const toAdd = last.exercises.filter((e) => !present.has(exerciseKey(e.name)));
    if (!toAdd.length) { toast('Those exercises are already here.'); return; }
    toAdd.forEach((e) => {
      const ex = newExercise(e.name, e.sets.filter(isLoggedSet), e);
      if (e.slot) ex.slot = e.slot; // 1.21: the same planned exercise, so it keeps following its own last time
      if (e.heavy) ex.heavy = true;
      session.exercises.push(ex);
    });
    await structural();
    toast(`Copied ${toAdd.length} exercise${toAdd.length === 1 ? '' : 's'} from ${formatShort(last.date, today)}`);
  }

  // ---------- copy this workout to another date ----------
  function suggestCopyDate() {
    for (let i = 1; i <= 14; i++) {
      const d = addDays(today > date ? today : date, i);
      if (scheduledFor(d, store.state.schedule) === session.type && !store.getSession(d)) return d;
    }
    return addDays(today > date ? today : date, 1);
  }

  async function openCopySheet() {
    const target = await sheet({
      title: 'Copy to another date',
      build: (close) => {
        const input = h('input', { id: 'copy-date', type: 'date', value: suggestCopyDate(), required: true });
        return h('form', {
          class: 'stack', onsubmit: (e) => { e.preventDefault(); if (isValidISODate(input.value)) close(input.value); },
        },
        h('p', { class: 'muted' }, `Creates a planned ${session.type ? typeName(session.type) : 'workout'} with the same exercises and your latest weights. Nothing is ticked.`),
        h('div', { class: 'field' }, h('label', { for: 'copy-date', class: 'label' }, 'Date'), input),
        h('button', { class: 'btn primary block', type: 'submit' }, 'Copy workout'));
      },
    });
    if (!target) return;
    if (target === date) { toast('Pick a different date.'); return; }
    const existing = store.getSession(target);
    if (existing && !store.isEmpty(existing)) {
      const ok = await confirmDialog({
        title: `Replace ${formatDayTitle(target)}?`,
        message: 'That day already has a workout. Copying replaces it.',
        confirmLabel: 'Replace', danger: true,
      });
      if (!ok) return;
    }
    const copy = copySessionTo(session, target, store.allSessions(), store.state.settings, today);
    await store.addSession(copy);
    toast(`Copied to ${formatDayTitle(target)}`, { action: { label: 'Open', run: () => { location.hash = `#/day/${target}`; } } });
  }

  // ---------- finish sheet ----------
  async function openFinishSheet() {
    ensureSaved();
    const prs = prsForSession(store.allSessions(), session, today);
    const sum = workoutSummary(session); // 1.21: a cardio-only day finishes too, and its summary is about cardio
    const total = workoutElapsed(session, Date.now());
    const lines = [...prs.entries()].flatMap(([id, info]) => {
      const ex = session.exercises.find((e) => e.id === id);
      return info.lines.map((l) => ({ tag: 'PR', text: `${ex?.name}: ${l}` }));
    });
    for (const [id, c] of volumePRsForSession(store.allSessions(), session, today)) {
      const ex = session.exercises.find((e) => e.id === id);
      lines.push({ tag: 'Volume PR', text: `${ex?.name}: ${fmtInt(shownVolume(c.volume))} ${wUnit()} (was ${fmtInt(shownVolume(c.record.volume))})` });
    }
    const ok = await sheet({
      title: session.finishedAt ? 'Workout summary' : 'Finish workout',
      build: (close) => {
        const notes = h('textarea', { id: 'fin-notes', rows: '3', placeholder: 'How did it feel?', value: session.notes });
        const { canFinish } = sum;
        const cardioText = (c) => `${c.name} ${fmtNum(c.minutes, 1)} min${c.distanceKm != null ? `, ${fmtD(c.distanceKm, 2)} ${dUnit()}` : ''}`;
        return h('form', {
          class: 'stack', onsubmit: (e) => {
            e.preventDefault();
            if (!session.finishedAt && !canFinish) { toast('Nothing done yet. Tick a set or mark a cardio entry Done.'); return; }
            session.notes = notes.value;
            close(true);
          },
        },
        sum.cardioOnly
          ? h('dl', { class: 'summary cardio-summary' },
            stat('Duration', total != null ? formatElapsed(total) : 'Not timed'),
            stat('Cardio', `${fmtNum(sum.minutes, 1)} min`),
            sum.withDistance ? stat('Distance', `${fmtD(sum.distanceKm, 2)} ${dUnit()}`) : null)
          : h('dl', { class: 'summary' },
            stat('Duration', total != null ? formatElapsed(total) : 'Not timed'),
            stat('Volume', `${fmtInt(shownVolume(sum.volume))} ${wUnit()}`),
            stat('Sets', `${sum.sets} of ${sum.planned}`),
            stat('PRs', String(prSetCount(prs)))),
        lines.length ? h('ul', { class: 'pr-list' }, lines.map((l) => h('li', {}, icon('trophy'),
          h('span', { class: `pr-tag${l.tag === 'PR' ? '' : ' vol-tag'}` }, l.tag), ` ${l.text}`))) : null,
        sum.cardio.length ? h('p', { class: 'fin-cardio' }, icon('run'), ` ${sum.cardioOnly ? '' : 'Cardio: '}${sum.cardio.map(cardioText).join('; ')}`) : null,
        h('div', { class: 'field' }, h('label', { for: 'fin-notes', class: 'label' }, 'Notes'), notes),
        canFinish || session.finishedAt ? null : h('p', { class: 'muted' }, 'Nothing done yet. Tick a set or mark a cardio entry Done.'),
        h('button', { class: 'btn primary block', type: 'submit' }, session.finishedAt ? 'Save summary' : 'Finish workout'));
      },
    });
    if (!ok) return;
    const first = !session.finishedAt;
    if (first) session.finishedAt = Date.now();
    await structural();
    toast(first ? 'Nice, workout finished.' : 'Summary saved.');
  }
  const stat = (k, v) => h('div', {}, h('dt', {}, k), h('dd', { class: 'num' }, v));

  // ---------- warm-up: step one of every workout (warmup.js). Not a set: it's never in `exercises`, so no count,
  // volume, PR, est. 1RM, body map or consistency figure can see it. One Start button and the tick, on every day
  // (1.19.1): Start runs it, the tick ends it. No clock times are shown or typed; only the live "Running m:ss".
  // ----------
  const locked = () => warmupLocks(session, when, store.state.settings);
  /** Start and the tick run the workout clock on today only (another day never gets today's clock). */
  const clockOpt = () => ({ clock: when === 'today' });

  function warmupCard() {
    const w = warmupOf(session);
    const state = warmupState(session);
    const lifts = session.exercises.filter((e) => !isCardioExercise(e)).map((e) => ({
      name: exLabel(e.name),
      groups: store.groupsOf(e.name).primary,
      weight: e.sets.find((x) => x.type !== 'warmup' && x.weight > 0)?.weight ?? null,
      step: stepOf(e),
    }));
    const steps = buildWarmup(lifts, { fmt: fmtWU, cardio: session.exercises.filter(isCardioExercise).map((e) => e.name) });
    const collapsed = (state === 'ended' && !expanded.has('warmup')) || shut.has('warmup');
    const dur = warmupDuration(session, Date.now());
    // Short enough for one or two lines beside the grip, tick and menu at 320 px. A length, never a clock time.
    const sub = state === 'ended' ? (dur != null && w.endedAt != null ? `Done, ${fmtMinutes(dur)}` : 'Done')
      : state === 'running' ? 'In progress' : 'About 10 min';
    return h('article', { class: `card warmup st-${state}${state === 'ended' ? ' complete' : ''}${collapsed ? ' collapsed' : ''}`, 'aria-label': 'Warm-up', dataset: { card: WARMUP_ID, state } },
      h('header', { class: 'ex-head' },
        gripButton(WARMUP_ID, 'Warm-up'),
        h('button', {
          class: 'ex-toggle', 'aria-expanded': String(!collapsed), dataset: { fkey: 'warmup:toggle' },
          onclick: () => {
            if (collapsed) { expanded.add('warmup'); shut.delete('warmup'); } else { expanded.delete('warmup'); if (state !== 'ended') shut.add('warmup'); }
            render();
          },
        },
        h('span', { class: 'ex-tile' }, icon('stretching')),
        h('span', { class: 'ex-text' }, h('h3', { class: 'ex-name' }, 'Warm-up'), h('span', { class: 'ex-sub warmup-sub' }, sub)),
        icon(collapsed ? 'chevD' : 'chevU', 'ex-chev')),
        h('button', {
          class: 'tick warmup-tick', role: 'checkbox', 'aria-checked': String(state === 'ended'), 'aria-label': 'Warm-up done',
          dataset: { fkey: 'warmup:done' }, onclick: onWarmupTick,
        }, h('span', { class: 'tick-ic' }, icon('check'))),
        h('button', { class: 'icon-btn subtle', 'aria-label': 'Warm-up options', dataset: { fkey: 'warmup:more' }, onclick: openWarmupSheet }, icon('more'))),
      collapsed ? null : h('ul', { class: 'warmup-steps', 'aria-label': 'Warm-up checklist' }, steps.map((st) => h('li', { dataset: { step: st.id } },
        h('span', { class: 'ws-mark', 'aria-hidden': 'true' }),
        h('span', { class: 'ws-text' }, h('strong', {}, st.title), h('span', {}, st.detail))))),
      // Not started: only the Start button. Running: the live time. Ended: its length is in the line under the name.
      collapsed || state !== 'running' ? null : h('p', { class: 'warmup-live' }, h('span', { class: 'wt-dur num', 'aria-live': 'off' }, warmupDurText())),
      collapsed || state !== 'idle' ? null : h('button', {
        class: 'btn session block warmup-start', dataset: { fkey: 'warmup:start' }, onclick: startWarmupNow,
      }, icon('play'), 'Start'));
  }

  /** Running: the live time ("Running 2:13"); nothing otherwise. */
  const warmupDurText = () => {
    const ms = warmupLiveMs(session, Date.now());
    return ms == null ? '' : `Running ${formatElapsed(ms)}`;
  };
  function paintWarmupClock() {
    const el = view.querySelector('.wt-dur');
    if (el) el.textContent = warmupDurText();
  }

  function openWarmupSheet() {
    const order = cardOrder();
    const at = order.indexOf(WARMUP_ID);
    sheet({ title: 'Warm-up', build: (close) => h('div', { class: 'menu' }, moveItems(WARMUP_ID, at, order.length, close)) });
  }

  function onWarmupTick() {
    if (warmupState(session) === 'ended') untickWarmup();
    else endWarmup();
  }

  /** Start: the warm-up starts now (and, today, the workout clock: the session's own startedAt). */
  async function startWarmupNow() {
    Object.assign(session, startWarmup(session, Date.now(), clockOpt()));
    await structural();
    view.querySelector('[data-fkey="warmup:done"]')?.focus({ preventScroll: true });
  }

  /** The tick: the end time is now (or just done, if it never started). The workout clock keeps running. */
  async function endWarmup() {
    Object.assign(session, setWarmupDone(session, true, Date.now(), clockOpt()));
    expanded.delete('warmup');
    shut.delete('warmup');
    buzz(12);
    await structural();
    toNextExercise();
  }

  /** Untick: not done. The end time clears (the start stays). Never a set. */
  async function untickWarmup() {
    Object.assign(session, setWarmupDone(session, false, Date.now(), clockOpt()));
    expanded.add('warmup');
    await structural();
    view.querySelector('[data-fkey="warmup:done"]')?.focus({ preventScroll: true });
  }

  /** After the warm-up: bring the next open exercise into view and focus its first open set. */
  function toNextExercise() {
    const after = session.exercises.slice(warmupPos(session));
    const next = after.find((e) => !isExDone(e)) ?? session.exercises.find((e) => !isExDone(e)) ?? session.exercises[0];
    const card = next && view.querySelector(`[data-exid="${next.id}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    (card.querySelector('.tick[aria-pressed="false"]') ?? card.querySelector('.ex-toggle'))?.focus({ preventScroll: true });
  }

  // ---------- order: move up/down (each card's menu), drag handles, save the order to the template ----------
  const showsWarmupCard = () => showsWarmup(session, when);
  /** The day's cards in order (ids; WARMUP_ID where the warm-up card is). */
  const cardOrder = () => dayOrder(session.exercises, showsWarmupCard() ? warmupPos(session) : null);
  const cardName = (id) => (id === WARMUP_ID ? 'Warm-up' : exLabel(session.exercises.find((e) => e.id === id)?.name ?? ''));

  async function applyOrder(order, id) {
    const before = cardOrder().join();
    if (order.join() === before) return;
    const r = applyDayOrder(session.exercises, order);
    session.exercises = r.exercises;
    if (r.warmupPos != null && (session.warmup || r.warmupPos > 0)) Object.assign(session, setWarmupPos(session, r.warmupPos));
    await structural();
    const at = cardOrder().indexOf(id);
    live.textContent = `${cardName(id)} moved to ${at + 1} of ${order.length}.`;
    view.querySelector(`[data-fkey="${CSS.escape(`${id}:grip`)}"]`)?.focus({ preventScroll: true });
  }
  async function moveCard(id, delta) {
    const order = cardOrder();
    const from = order.indexOf(id);
    if (from < 0 || from + delta < 0 || from + delta >= order.length) return;
    await applyOrder(moveItem(order, from, from + delta), id);
    view.querySelector(`[data-card="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  const menuItem = (ic, label, fn, extra = {}) => h('button', { class: 'menu-item', type: 'button', onclick: fn, ...extra }, icon(ic), h('span', {}, label));
  /** Move up / Move down / Save this order to the template, for any card's menu. */
  function moveItems(id, at, count, close) {
    return [
      menuItem('arrow-up', 'Move up', () => { close(); moveCard(id, -1); }, { disabled: at <= 0, dataset: { move: 'up' } }),
      menuItem('arrow-down', 'Move down', () => { close(); moveCard(id, 1); }, { disabled: at >= count - 1, dataset: { move: 'down' } }),
      canSaveOrder() ? menuItem('list-check', `Save this order to the ${typeName(session.type)} template`, () => { close(); saveOrderToTemplate(); }, { dataset: { move: 'template' } }) : null,
    ];
  }

  const canSaveOrder = () => !!session?.type && session.type !== BREAK && templateFor(session.type, store.state.templates).length > 1;

  /** The template's exercises that are in this day take this day's order; nothing is added or removed. */
  async function saveOrderToTemplate() {
    const name = typeName(session.type);
    const r = reorderTemplate(templateFor(session.type, store.state.templates), session.exercises.map((e) => e.name));
    const extra = r.missing.length ? ` ${r.missing.length === 1 ? `${exLabel(r.missing[0])} isn’t` : `${r.missing.length} exercises aren’t`} in it, so left out.` : '';
    if (!r.moved) { toast(`The ${name} template already has this order.${extra}`); return; }
    await store.saveTemplates({ ...store.state.templates, [session.type]: r.items });
    toast(`Saved this order to the ${name} template.${extra}`);
  }

  /** Grip on each card: drag it, or focus it and press the arrow keys. */
  function gripButton(id, name) {
    return h('button', {
      class: 'drag-handle', type: 'button', 'aria-label': `Move ${name}`, 'aria-describedby': 'grip-help', dataset: { fkey: `${id}:grip` },
      onkeydown: (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        moveCard(id, e.key === 'ArrowUp' ? -1 : 1);
      },
      onpointerdown: (e) => startDrag(e, id),
    }, icon('grip'));
  }

  /**
   * Drag: the card follows the finger and swaps places as it passes the middle of the card above or below; the new
   * order is saved on release. Near the top or bottom of the screen the page scrolls.
   */
  function startDrag(e, id) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const card = exList?.querySelector(`[data-card="${CSS.escape(id)}"]`);
    if (!card) return;
    e.preventDefault();
    const startY = e.clientY;
    const startScroll = scrollY;
    const top0 = card.offsetTop;
    let moved = false;
    let lastY = startY;
    const place = () => {
      for (let guard = 0; guard < 50; guard++) {
        const prev = card.previousElementSibling;
        const next = card.nextElementSibling;
        const mid = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
        if (prev?.dataset.card && lastY < mid(prev)) exList.insertBefore(card, prev);
        else if (next?.dataset.card && lastY > mid(next)) exList.insertBefore(next, card);
        else break;
      }
      card.style.transform = `translateY(${lastY - startY + (scrollY - startScroll) - (card.offsetTop - top0)}px)`;
    };
    // Held near the top or bottom edge (even without moving), the page keeps scrolling and the card keeps its place.
    let raf = 0;
    const edgeScroll = () => {
      raf = 0;
      const dir = lastY < 90 ? -1 : lastY > innerHeight - 150 ? 1 : 0;
      if (!moved || !dir) return;
      const before = scrollY;
      scrollBy(0, dir * 12);
      if (scrollY === before) return; // reached the end of the page
      place();
      raf = requestAnimationFrame(edgeScroll);
    };
    const onMove = (ev) => {
      lastY = ev.clientY;
      if (!moved && Math.abs(lastY - startY) < 6) return;
      if (!moved) { moved = true; card.classList.add('dragging'); }
      place();
      if (!raf) raf = requestAnimationFrame(edgeScroll);
    };
    const end = (ev) => {
      cancelAnimationFrame(raf);
      raf = 0;
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      card.classList.remove('dragging');
      card.style.transform = '';
      if (!moved) return;
      const order = [...exList.children].map((c) => c.dataset.card).filter(Boolean);
      if (ev.type === 'pointercancel') { render(); return; }
      applyOrder(order, id);
    };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }

  // ---------- exercises ----------
  const targetText = (t) => {
    if (!t) return null;
    const sets = `${t.sets} set${t.sets === 1 ? '' : 's'}`;
    if (t.repsMin == null) return sets;
    return t.repsMin === t.repsMax ? `${sets}, ${t.repsMin} reps` : `${sets}, ${t.repsMin} to ${t.repsMax} reps`;
  };

  /**
   * One cardio entry: Time (minutes, the only thing Done needs; a Start/Stop timer can fill it in), and optional
   * Distance, Avg speed, Incline and Calories. With Time plus Distance or Speed, the other is worked out live and
   * marked "calculated" (never stored). Empty stays empty.
   */
  function cardioCard(ex) {
    const c = ex.cardio;
    const act = activityFor(ex.name);
    const art = h('article', { class: `card ex cardio-card${c.done ? ' complete' : ''}`, dataset: { exid: ex.id, card: ex.id }, 'aria-label': `${ex.name}, cardio` });
    const calcTag = { distanceKm: h('span', { class: 'calc-tag', hidden: true }, 'calculated'), speedKmh: h('span', { class: 'calc-tag', hidden: true }, 'calculated') };
    const ins = {};
    const shown = { minutes: (v) => fmtNum(v, 1), distanceKm: (v) => fmtD(v, 2), speedKmh: (v) => fmtSp(v, 1), incline: (v) => fmtNum(v, 1), kcal: (v) => String(v) };
    const toStored = { minutes: (n) => n, distanceKm: (n) => fromShownD(n), speedKmh: (n) => fromShownD(n), incline: (n) => n, kcal: (n) => n };
    function updateCalc() {
      const d = derive(c);
      for (const key of ['distanceKm', 'speedKmh']) {
        const input = ins[key];
        const isCalc = d.calc === (key === 'distanceKm' ? 'distance' : 'speed');
        if (isCalc) {
          if (document.activeElement !== input) input.value = shown[key](d[key]);
          input.classList.add('calc');
          calcTag[key].hidden = false;
        } else if (input.classList.contains('calc')) {
          input.value = c[key] != null ? shown[key](c[key]) : '';
          input.classList.remove('calc');
          calcTag[key].hidden = true;
        }
      }
      sub.textContent = summary();
    }
    const summary = () => {
      const d = derive(c);
      return [c.minutes != null ? `${fmtNum(c.minutes, 1)} min` : null, d.distanceKm != null ? `${fmtD(d.distanceKm, 2)} ${dUnit()}` : null,
        d.speedKmh != null ? `${fmtSp(d.speedKmh, 1)} ${spUnit()}` : null].filter(Boolean).join(' · ') || 'Cardio';
    };
    const field = (key, label, unit, inputmode = 'decimal') => {
      const id = `cx-${ex.id}-${key}`;
      ins[key] = h('input', {
        id, class: 'num-input cardio-input', type: 'text', inputmode, autocomplete: 'off', placeholder: '–',
        value: c[key] != null ? shown[key](c[key]) : '', dataset: { fkey: `${ex.id}:${key === 'minutes' ? 'min' : key}` },
        'aria-label': `${ex.name}: ${label}${key === 'minutes' ? '' : ' (optional)'}, ${unit}`, onfocus: selectAll,
        oninput: (e) => {
          const raw = e.target.value.trim();
          e.target.classList.remove('calc');
          if (calcTag[key]) calcTag[key].hidden = true;
          const typed = raw === '' ? null : Number(raw.replace(',', '.'));
          const v = typed == null ? null : CARDIO_FIELDS[key](toStored[key](typed));
          c[key] = v;
          markValidity(e.target, raw === '' ? '' : v);
          if (key === 'minutes' && v == null && c.done) { c.done = false; art.classList.remove('complete'); doneBtn.setAttribute('aria-pressed', 'false'); }
          updateCalc();
          changed();
        },
        onchange: (e) => { if (c[key] != null && !e.target.classList.contains('calc')) e.target.value = shown[key](c[key]); updateCalc(); },
      });
      return h('div', { class: `cardio-field cf-${key}` },
        h('label', { for: id }, label, h('span', { class: 'muted' }, ` ${unit}`), calcTag[key] ?? null),
        ins[key]);
    };
    // Start/Stop: fills Time with the elapsed minutes. Survives leaving the screen (the start time is saved).
    const timerBtn = h('button', { class: 'btn small soft cardio-timer', type: 'button', dataset: { fkey: `${ex.id}:timer` } });
    const paintTimer = () => {
      if (!c.timerStartedAt) { timerBtn.replaceChildren(icon('play'), 'Start'); timerBtn.setAttribute('aria-label', `Start a timer for ${ex.name}`); return; }
      const sec = Math.max(0, Math.round((Date.now() - c.timerStartedAt) / 1000));
      timerBtn.replaceChildren(icon('pause'), h('span', { class: 'num' }, `Stop ${formatClock(sec)}`));
      timerBtn.setAttribute('aria-label', `Stop the timer for ${ex.name}, running ${Math.floor(sec / 60)} minutes`);
    };
    const runTimer = () => { const t = setInterval(paintTimer, 1000); cardioTimers.add(t); };
    timerBtn.addEventListener('click', () => {
      if (c.timerStartedAt) {
        c.minutes = CARDIO_FIELDS.minutes(Math.max(0.1, (Date.now() - c.timerStartedAt) / 60000));
        c.timerStartedAt = null;
        ins.minutes.value = shown.minutes(c.minutes);
        markValidity(ins.minutes, c.minutes);
        cardioTimers.forEach(clearInterval);
        cardioTimers.clear();
      } else {
        c.timerStartedAt = Date.now();
        if (when === 'today' && !session.startedAt) session.startedAt = c.timerStartedAt; // the workout clock too (1.21)
        runTimer();
      }
      paintTimer();
      updateCalc();
      changed();
    });
    if (c.timerStartedAt) runTimer();
    paintTimer();

    const doneBtn = h('button', {
      class: 'tick cardio-done', type: 'button', 'aria-pressed': String(c.done), 'aria-label': `${ex.name} done`, dataset: { fkey: `${ex.id}:done` },
      onclick: () => {
        if (!c.done && c.minutes == null) {
          // Time is the only thing Done needs; every other field may stay empty.
          toast(`Enter the time for ${ex.name}, then tap Done.`);
          ins.minutes.focus();
          return;
        }
        c.done = !c.done;
        // 1.21: ticking cardio on today starts the workout clock, like a set (from when the cardio began).
        if (c.done && when === 'today') session.startedAt = cardioClockStart(session, ex) ?? session.startedAt;
        doneBtn.setAttribute('aria-pressed', String(c.done));
        art.classList.toggle('complete', c.done);
        const wasFinished = !!session.finishedAt;
        afterDoneChange(c.done);
        if (!!session.finishedAt !== wasFinished) structural(); // finished (or reopened): the Finish row changes
        else changed();
      },
    }, icon('check'));
    const sub = h('span', { class: 'ex-sub' }, summary());
    art.append(
      h('header', { class: 'ex-head' },
        gripButton(ex.id, ex.name),
        h('span', { class: 'ex-tile' }, icon(act?.icon ?? 'run')),
        h('span', { class: 'ex-text' }, h('h3', { class: 'ex-name' }, ex.name), sub),
        doneBtn,
        h('button', { class: 'icon-btn subtle', 'aria-label': `${ex.name} options`, dataset: { fkey: `${ex.id}:more` }, onclick: () => openCardioSheet(ex) }, icon('more'))),
      h('div', { class: 'cardio-body' },
        h('div', { class: 'cardio-time' }, field('minutes', 'Time', 'min'), timerBtn),
        h('div', { class: 'cardio-grid' },
          field('distanceKm', 'Distance', dUnit()), field('speedKmh', 'Avg speed', spUnit()),
          field('incline', 'Incline', '%'), field('kcal', 'Calories', 'kcal', 'numeric'))));
    updateCalc();
    return art;
  }

  /** A cardio entry's menu: move it, save the order, remove it. */
  function openCardioSheet(ex) {
    const order = cardOrder();
    sheet({
      title: ex.name,
      build: (close) => h('div', { class: 'menu' },
        moveItems(ex.id, order.indexOf(ex.id), order.length, close),
        h('button', { class: 'menu-item danger', type: 'button', onclick: () => { close(); removeExercise(ex); } }, icon('trash'), h('span', {}, `Remove ${ex.name}`))),
    });
  }

  /** Every exercise (sets and cardio) done on a past or today's day finishes the workout; undo straight after reopens it. */
  function afterDoneChange(nowDone) {
    const allDone = session.exercises.length && session.exercises.every(isExDone);
    if (nowDone && allDone && !session.finishedAt && when !== 'future') {
      session.finishedAt = Date.now();
      autoFinished = true;
      toast('Nice, workout finished.');
    } else if (!nowDone && autoFinished && session.finishedAt) {
      session.finishedAt = null;
      autoFinished = false;
    }
  }

  function exerciseGroup(ex, list) {
    if (isCardioExercise(ex)) return cardioCard(ex);
    const done = isExDone(ex);
    const collapsed = (done && !expanded.has(ex.id)) || shut.has(ex.id);
    const src = sourceFor(ex, list); // 1.21: this slot's last time, else similar reps, else an estimate
    const nDone = ex.sets.filter((s) => s.done).length;
    const art = h('article', { class: `card ex${collapsed ? ' collapsed' : ''}${done ? ' complete' : ''}`, dataset: { exid: ex.id, card: ex.id }, 'aria-label': `${exLabel(ex.name)}${ex.heavy ? ', heavy' : ''}` });
    const heavy = ex.heavy ? h('span', { class: 'tag-heavy' }, 'Heavy') : null; // 1.21: a tag from the template; the rep range is as set
    const sub = collapsed && done ? h('span', { class: 'ex-sub ex-summary num' }, heavy, formatSetGroups(ex.sets) || `${nDone} sets`, h('span', { class: 'pr-slot' }))
      : h('span', { class: 'ex-sub' }, heavy, (isApplied(ex) ? null : targetText(ex.target)) ?? `${ex.sets.length} set${ex.sets.length === 1 ? '' : 's'}`);

    art.append(h('header', { class: 'ex-head' },
      gripButton(ex.id, exLabel(ex.name)),
      h('button', {
        class: 'ex-toggle', 'aria-expanded': String(!collapsed), dataset: { fkey: `${ex.id}:toggle` },
        onclick: () => {
          if (collapsed) { expanded.add(ex.id); shut.delete(ex.id); } else { expanded.delete(ex.id); if (!done) shut.add(ex.id); }
          render();
        },
      },
      h('span', { class: 'ex-tile' }, icon(groupIcon(store.primaryGroup(ex.name), session.type))),
      h('span', { class: 'ex-text' }, h('h3', { class: 'ex-name', title: exLabel(ex.name) !== ex.name ? ex.name : null }, exLabel(ex.name)), sub),
      done ? h('span', { class: 'check-dot', title: 'All sets done' }, icon('check'))
        : h('span', { class: 'ex-count num' }, `${nDone}/${ex.sets.length}`, h('span', { class: 'sr-only' }, ' sets done')),
      icon(collapsed ? 'chevD' : 'chevU', 'ex-chev')),
      h('button', { class: 'icon-btn subtle', 'aria-label': `${exLabel(ex.name)} options`, dataset: { fkey: `${ex.id}:more` }, onclick: () => openExerciseSheet(ex) }, icon('more'))),
      // Total volume against last time, and a Volume PR badge (filled in by refreshDerived).
      h('p', { class: 'vol-line', hidden: true }));
    lastFor.set(ex.id, src);
    if (collapsed) return art;

    const mech = store.mechanicFor(ex.name);
    const savedRest = store.savedRestFor(ex.name);
    const rest = baseRest(ex, mech, store.state.settings, savedRest);
    const restSrc = ownRest(ex, savedRest)?.source;
    const step = stepOf(ex);
    const lock = locked();
    const targets = targetsFor(ex);
    art.append(...[
      h('div', { class: 'ex-info' },
        h('button', {
          class: 'chip', dataset: { fkey: `${ex.id}:rest` }, onclick: () => openExerciseSheet(ex),
          'aria-label': `Rest ${formatClock(rest * 1000)} between sets (${{ once: 'this workout only', saved: 'saved for this exercise', day: 'this day' }[restSrc] ?? `${MECHANIC_LABEL[mech]} default`}). Change`,
        }, icon('timer'), h('span', { class: 'num' }, formatClock(rest * 1000))),
        lastLine(src, ex)),
      programNotice(ex),
      ex.note ? h('button', { class: 'ex-note', onclick: () => openExerciseSheet(ex, true) }, icon('note'), h('span', {}, ex.note)) : null,
      hintLine(ex, src, step),
      h('p', { class: 'pr-line', hidden: true }),
      lock ? h('p', { class: 'lock-hint', id: `lock-${ex.id}` }, icon('lock'), h('span', {}, WARMUP_HINT)) : null,
      h('div', { class: 'sets', role: 'list' }, ex.sets.map((set, i) => setRow(ex, set, i, step, lock, targets[i]))),
      h('button', { class: 'btn ghost small add-set', dataset: { fkey: `${ex.id}:add` }, disabled: lock, onclick: () => addSet(ex) }, icon('plus'), 'Add set'),
    ].filter(Boolean));
    return art;
  }

  /**
   * Where an exercise's last time comes from (slots.js): its template slot, else a session at similar reps, else an
   * estimate. A program's week (follow.js) stays as the program sets it: the latest session of any kind, as before.
   */
  function sourceFor(ex, list = store.allSessions()) {
    return pickSource({ sessions: list, ex, date, today, step: stepOf(ex), ignoreSlots: isApplied(ex) });
  }

  /** "Last Mon 16 Nov: 200 × 10, …", "Similar reps, Thu 12 Nov: …", "Estimated from your other sets: 160 × 10". */
  function lastLine(src, ex) {
    const bodyweight = ex.sets.some((x) => x.type !== 'warmup') && ex.sets.every((x) => x.type === 'warmup' || x.weight === 0);
    if (!src) return h('p', { class: 'last-time' }, h('span', { class: 'first-time' }, bodyweight ? 'First time, at bodyweight.' : 'First time. Starting weight?'));
    if (src.kind === 'estimate') {
      return h('p', { class: 'last-time estimate', dataset: { source: 'estimate' } }, 'Estimated from your other sets: ',
        h('span', { class: 'num' }, fmtTargetSet(src)));
    }
    const label = { slot: `Last ${formatDayTitle(src.date)}: `, range: `Similar reps, ${formatDayTitle(src.date)}: ` }[src.kind] ?? 'Last ';
    return h('p', { class: 'last-time', dataset: { source: src.kind } }, label,
      h('span', { class: 'num' }, src.sets.map((x) => `${x.type === 'warmup' ? 'W ' : ''}${formatSet(x, true)}`).join(', ')));
  }

  /** "Week 2 applied from your program. Undo": on the card a followed program filled (follow.js). */
  function programNotice(ex) {
    if (!isApplied(ex)) return null;
    return h('div', { class: 'program-notice' }, icon('up'),
      h('p', {}, `Week ${ex.program.week} applied from your program.`),
      h('button', {
        class: 'btn small subtle program-undo', type: 'button', dataset: { fkey: `${ex.id}:program-undo` }, hidden: !canUndoProgram(ex),
        'aria-label': `Undo week ${ex.program.week} on ${exLabel(ex.name)}`, onclick: () => undoProgram(ex),
      }, 'Undo'));
  }
  // Not once a set is ticked (Undo would remove it), and not on a past day.
  const canUndoProgram = (ex) => when !== 'past' && !session.finishedAt && !ex.sets.some((s) => s.done);

  async function undoProgram(ex) {
    const lift = programFor(ex);
    const patch = lift && undoPatch(lift, date, ex);
    if (!patch) return;
    const { week } = ex.program;
    patchSession(session, patch);
    await structural();
    const next = store.state.settings.programs?.[lift.id];
    toast(next?.following && next.appliedOn ? `Undone. Week ${week} moves to ${formatDayTitle(next.appliedOn)}.` : 'Undone. Your sets are back.');
    view.querySelector(`[data-fkey="${CSS.escape(`${ex.id}:toggle`)}"]`)?.focus({ preventScroll: true });
  }

  /**
   * Progressive-overload suggestion (rules in progression.js): one compact row, hidden once any set is ticked. From the
   * same last time as the "Last …" line (1.21), so a heavy day's progress never moves because of a light one. An
   * estimate has no last time to build on: its numbers are the targets.
   */
  function hintLine(ex, src, step) {
    if (hidesSuggestion(ex)) return null; // a program's week is on it: its numbers are the plan
    if (ex.hintDismissed || date < today || !src?.working || ex.sets.some((s) => s.done)) return null;
    const sug = suggest(src.working, ex.target, step, { fmt: (kg) => fmtW(kg), unit: wUnit(), goalNote: (kind) => goalHint(store.state.profile.goal, kind) });
    if (!sug) return null;
    const ic = sug.kind === 'drop' ? 'down' : sug.kind === 'repeat' ? 'same' : 'up';
    return h('div', { class: `hint hint-${sug.kind}` },
      icon(ic, 'hint-ic'),
      h('p', { class: 'hint-text' }, h('strong', {}, sug.text), ' ', h('span', {}, sug.reason)),
      h('button', {
        class: 'pill-btn', 'aria-label': `Apply suggestion: ${sug.text}`,
        onclick: () => {
          let k = 0;
          ex.sets.forEach((set) => {
            if (set.type === 'warmup' || set.done) return;
            set.weight = sug.weight;
            set.reps = sug.reps[k] ?? sug.reps[sug.reps.length - 1];
            k++;
          });
          ex.hintDismissed = true;
          structural();
        },
      }, 'Apply'),
      h('button', { class: 'icon-btn subtle small', 'aria-label': 'Dismiss suggestion', onclick: () => { ex.hintDismissed = true; structural(); } }, icon('x')));
  }

  /**
   * An exercise's menu: note, compound or isolation (sets its default rest), rest between sets and before the next
   * exercise (1.19.2: remembered for the exercise unless "Remember for next time" is off; rest.js), move, remove.
   */
  function openExerciseSheet(ex, focusNote = false) {
    const mech = store.mechanicFor(ex.name);
    const rs = restSettings(store.state.settings);
    const typeRest = (m) => (m === 'compound' ? rs.restCompound : rs.restIsolation);
    const saved = store.savedRestFor(ex.name);
    const own = ownRest(ex, saved);
    const nextOwn = ex.restNextOnce === true ? isRest(ex.restNext) : saved?.restNext != null; // false: the default applies
    const nextNow = restBeforeNext(ex, store.state.settings, saved);
    let remember = true;
    const clock = (sec) => formatClock(sec * 1000);
    sheet({
      title: exLabel(ex.name),
      build: (close) => {
        /** A rest chosen in this menu: saved for the exercise, or (Remember off) for this workout only. */
        const apply = async (kind, seconds) => {
          const c = chooseRest(kind, seconds, remember);
          Object.assign(ex, c.day);
          for (const k of ['restOnce', 'restNextOnce']) if (ex[k] === false) delete ex[k];
          if (ex.restNext == null) delete ex.restNext;
          if (c.saved) await store.setSavedRest(ex.name, c.saved);
          close();
          await structural();
          const what = kind === 'next' ? 'before the next exercise' : 'between sets';
          toast(`${isRest(seconds) ? clock(seconds) : 'Default'} ${what}${remember ? `, saved for ${exLabel(ex.name)}` : ', this workout only'}`);
        };
        const custom = (id, kind, label) => h('div', { class: 'rest-custom' },
          h('label', { for: id }, label),
          h('input', {
            id, class: 'num-input rest-input', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'm:ss',
            onchange: (e) => {
              const v = parseRestInput(e.target.value);
              if (!isRest(v)) { toast('Enter 0:10 to 15:00 (m:ss or seconds).'); e.target.value = ''; return; }
              apply(kind, v);
            },
          }));
        const savedText = savedRestText(saved, clock);
        const note = h('textarea', {
          id: 'ex-note', rows: '2', maxlength: '500', placeholder: 'Seat height, grip, machine setting…', value: ex.note ?? '',
          oninput: (e) => { ex.note = cleanNote(e.target.value); changed(); },
        });
        if (focusNote) requestAnimationFrame(() => note.focus());
        const preset = (sec, label, pressed, fn, key) => h('button', { class: 'preset num', 'aria-pressed': String(pressed), dataset: { rest: key }, onclick: fn }, label);
        return h('div', { class: 'stack' },
          h('div', { class: 'field' }, h('label', { for: 'ex-note', class: 'label' }, 'Note for next time'), note),
          h('div', { class: 'field' },
            h('span', { class: 'label', id: 'mech-l' }, 'Type'),
            h('div', { class: 'seg', role: 'group', 'aria-labelledby': 'mech-l' }, MECHANICS.map((m) => h('button', {
              class: 'seg-btn', 'aria-pressed': String(m === mech), dataset: { mechanic: m },
              onclick: async () => { await store.setMechanic(ex.name, m); close(); },
            }, MECHANIC_LABEL[m]))),
            h('p', { class: 'fine' }, `Sets the default rest: Compound ${formatClock(rs.restCompound * 1000)}, Isolation ${formatClock(rs.restIsolation * 1000)}, +${formatClock(rs.restHeavyBonus * 1000)} on sets of 5 reps or fewer.`)),
          store.isDumbbellExercise(ex.name) ? h('div', { class: 'field-row dumbbell-row' },
            h('label', { for: 'both-dumbbells' }, 'Count both dumbbells in volume',
              h('small', {}, 'Weights stay per dumbbell; only volume totals count both')),
            h('input', {
              id: 'both-dumbbells', type: 'checkbox', class: 'switch', checked: store.countsBothDumbbells(ex.name),
              onchange: async (e) => {
                await store.setBothDumbbells(ex.name, e.target.checked);
                refreshDerived();
                toast(e.target.checked ? `${exLabel(ex.name)}: volume counts both dumbbells` : `${exLabel(ex.name)}: volume counts one dumbbell`);
              },
            })) : null,
          h('div', { class: 'field-row rest-remember' },
            h('label', { for: 'rest-remember' }, 'Remember for next time', h('small', {}, 'Off: this workout only')),
            h('input', { id: 'rest-remember', type: 'checkbox', class: 'switch', checked: true, onchange: (e) => { remember = e.target.checked; } })),
          h('div', { class: 'field' },
            h('span', { class: 'label', id: 'rest-l' }, 'Rest between sets'),
            h('div', { class: 'presets left', role: 'group', 'aria-labelledby': 'rest-l' },
              preset(null, `Default ${clock(typeRest(mech))}`, !own, () => apply('sets', null), 'default'),
              REST_PRESETS.map((sec) => preset(sec, clock(sec), own?.seconds === sec, () => apply('sets', sec), String(sec)))),
            custom('rest-custom-sets', 'sets', 'Other (m:ss)')),
          h('div', { class: 'field' },
            h('span', { class: 'label', id: 'rest-next-l' }, 'Rest before the next exercise'),
            h('div', { class: 'presets left', role: 'group', 'aria-labelledby': 'rest-next-l' },
              preset(null, `Default ${clock(rs.restBetweenExercises)}`, !nextOwn, () => apply('next', null), 'next-default'),
              NEXT_PRESETS.map((sec) => preset(sec, clock(sec), nextOwn && nextNow === sec, () => apply('next', sec), `next-${sec}`))),
            custom('rest-custom-next', 'next', 'Other (m:ss)')),
          savedText
            ? h('div', { class: 'saved-rest' },
              h('p', { id: 'saved-rest' }, `Saved rest: ${savedText}`),
              h('button', {
                class: 'btn small soft', type: 'button', dataset: { fkey: 'rest-reset' },
                onclick: async () => {
                  await store.setSavedRest(ex.name, { restSeconds: null, restNext: null });
                  close();
                  await structural();
                  toast(`${exLabel(ex.name)} is back to the default rest`);
                },
              }, 'Reset to default'))
            : h('p', { class: 'fine', id: 'saved-rest' }, 'No saved rest: the defaults in Settings apply.'),
          h('div', { class: 'menu' },
            programFor(ex) ? h('a', { class: 'menu-item', href: `#/plan/program/${programFor(ex).id}/${date}`, dataset: { program: programFor(ex).id }, onclick: () => close() },
              icon('up'), h('span', {}, '4-week progression')) : null,
            moveItems(ex.id, cardOrder().indexOf(ex.id), cardOrder().length, close),
            ex.sets.length ? h('button', { class: 'menu-item', onclick: () => { close(); removeSet(ex, ex.sets.length - 1); } }, icon('minus'), h('span', {}, 'Remove last set')) : null,
            h('button', { class: 'menu-item danger', onclick: () => { close(); removeExercise(ex); } }, icon('trash'), h('span', {}, `Remove ${exLabel(ex.name)}`))));
      },
    }).then(() => render());
  }

  /** The program (programs.js) an exercise belongs to, if any: its ⋯ menu links to it. */
  const programFor = (ex) => (isCardioExercise(ex) ? null : Object.values(LIFTS).find((l) => isLiftExercise(l, ex.name)) ?? null);

  /** The −/+ step for an exercise in the shown unit: natural pound steps (2.5, 5, 10 lb) in lb (units.js). */
  const stepOf = (ex) => naturalStep(weightStepFor(ex, store.state.settings), units());

  /** Select the whole value on focus so typing replaces it (needs a tick on iOS). */
  function selectAll(e) { const el = e.target; setTimeout(() => el.select(), 0); }

  /**
   * Next-set targets (progression.js setTargets): today only, from the same set last time, updated as sets are ticked.
   * Suggestions only — never written into a set.
   */
  function targetsFor(ex) {
    if (when !== 'today' || isCardioExercise(ex)) return [];
    const fromProgram = programTargets(ex); // the program's loads win over "one more than last time"
    if (fromProgram) return fromProgram;
    const src = lastFor.has(ex.id) ? lastFor.get(ex.id) : sourceFor(ex);
    if (src?.kind === 'estimate') return estimateTargets(src, ex.sets);
    return setTargets(src?.working, ex.target, stepOf(ex), ex.sets);
  }

  /** The line under a set: "Target 20 × 8", or once ticked "Target hit" / "Target was 20 × 8". */
  function paintTarget(el, set, t) {
    el.hidden = !t;
    if (!t) return;
    const hit = set.done && targetHit(set, t);
    el.classList.toggle('hit', hit);
    el.replaceChildren(...(hit
      ? [icon('check'), h('strong', {}, 'Target hit'), h('span', { class: 'muted num' }, ` ${fmtTargetSet(t)}`)]
      : [h('span', { class: 'num' }, `${set.done ? 'Target was' : 'Target'} ${fmtTargetSet(t)}`)]));
  }

  /**
   * The rest after ticking set `i` (rest.js restAfter) and what the rest bar says:
   *   between sets:      "Rest, set 3 of 4 · Next 20 × 8"
   *   between exercises: "Next exercise: Lat Pulldown · 40 × 8"
   * → { seconds, text } or null when nothing is left (no rest after the final set of the workout).
   */
  function restPlan(ex, i) {
    const r = restAfter({ exercises: session.exercises, ex, i, mechanic: store.mechanicFor(ex.name), settings: store.state.settings, isDone: isExDone, saved: store.savedRestFor(ex.name) });
    if (r.kind === 'none') return null;
    if (r.kind === 'set') {
      const t = targetsFor(ex)[r.setIndex];
      const warm = ex.sets[r.setIndex].type === 'warmup' ? ' (warm-up)' : '';
      return { seconds: r.seconds, text: `Rest, set ${r.setNo} of ${r.setCount}${warm}${t ? ` · Next ${fmtTargetSet(t)}` : ''}` };
    }
    const nx = r.next;
    const name = isCardioExercise(nx) ? nx.name : exLabel(nx.name);
    const j = isCardioExercise(nx) ? -1 : Math.max(0, nx.sets.findIndex((s) => !s.done));
    const t = j >= 0 ? targetsFor(nx)[j] : null;
    return { seconds: r.seconds, text: `Next exercise: ${name}${t ? ` · ${fmtTargetSet(t)}` : ''}` };
  }

  function setRow(ex, set, i, step, lock = false, target = null) {
    const n = i + 1;
    // Locked until the warm-up is ticked: the controls stay visible, with the hint above the sets.
    const off = lock ? { disabled: true, 'aria-describedby': `lock-${ex.id}` } : {};
    const type = set.type ?? 'working';
    const row = h('div', { class: `set-row${set.done ? ' done' : ''} st-${type}`, role: 'listitem' });
    const repsHint = formatReps(ex.target);
    const each = store.isDumbbellExercise(ex.name); // 1.21.1: logged per dumbbell

    const weightIn = h('input', {
      class: 'num-input', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'next',
      placeholder: '–', 'aria-label': `${exLabel(ex.name)}, set ${n}, weight in ${wUnit()}${each ? ' per dumbbell' : ''}`,
      value: set.weight == null ? '' : fmtW(set.weight), dataset: { fkey: `${ex.id}:${i}:w` }, ...off,
      onfocus: selectAll,
      oninput: (e) => { set.weight = parseShownW(e.target.value); markValidity(e.target, set.weight); changed(); },
      onchange: (e) => { if (set.weight != null) e.target.value = fmtW(set.weight); },
      onkeydown: enterToNext,
    });
    const repsIn = h('input', {
      class: 'num-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', enterkeyhint: 'next',
      placeholder: ex.target?.repsMin != null ? String(ex.target.repsMin) : '–', 'aria-label': `${exLabel(ex.name)}, set ${n}, reps${repsHint ? ` (target ${repsHint})` : ''}`,
      value: set.reps ?? '', dataset: { fkey: `${ex.id}:${i}:r` }, ...off,
      onfocus: selectAll,
      oninput: (e) => { set.reps = parseReps(e.target.value); markValidity(e.target, set.reps); changed(); },
      onkeydown: enterToNext,
    });
    // Long values (102.5) get a slightly smaller numeral so they always fit the pill.
    const fit = (el) => el.classList.toggle('long', el.value.length > 4);
    [weightIn, repsIn].forEach((el) => { fit(el); el.addEventListener('input', () => fit(el)); });
    const bump = (field, delta) => {
      if (field === 'weight') {
        // In lb it lands on whole pound steps (220.46 → 225 → 230 lb); stored as kg either way (units.js bumpWeight).
        set.weight = bumpWeight(set.weight, Math.sign(delta), step, units());
        weightIn.value = fmtW(set.weight);
        markValidity(weightIn, set.weight);
      } else {
        set.reps = Math.max(0, (set.reps ?? 0) + delta);
        repsIn.value = set.reps;
        markValidity(repsIn, set.reps);
      }
      fit(weightIn);
      fit(repsIn);
      changed();
    };
    const stepBtn = (ic, aria, fkey, fn) => h('button', { class: 'step-btn', 'aria-label': aria, dataset: { fkey }, ...off, onclick: fn }, icon(ic));

    const tick = h('button', {
      class: 'tick', 'aria-pressed': String(!!set.done),
      'aria-label': `${exLabel(ex.name)}, set ${n}${set.label ? ` (${SET_LABELS[set.label]})` : ''} done`, dataset: { fkey: `${ex.id}:${i}:d` }, ...off,
      onclick: () => toggleDone(ex, set, i, row, tick),
    }, h('span', { class: 'tick-ic' }, icon('check')));

    row.append(
      h('button', {
        class: 'set-type', dataset: { fkey: `${ex.id}:${i}:t` }, ...off,
        'aria-label': `Set ${n}: ${SET_TYPE_LABEL[type]}. Change set type`,
        onclick: () => { set.type = SET_CYCLE[type]; delete set.label; structural(); },
      }, type === 'warmup' ? 'W' : type === 'failure' ? 'F' : String(n), h('span', { class: 'pr-mark' }, icon('trophy'))),
      h('div', { class: 'stepper' },
        stepBtn('minus', `${exLabel(ex.name)}, set ${n}: weight minus ${fmtWU(step)}`, `${ex.id}:${i}:w-`, () => bump('weight', -step)),
        h('span', { class: 'val' }, weightIn, h('span', { class: `unit${each ? ' each' : ''}`, 'aria-hidden': 'true' }, each ? `${wUnit()} each` : wUnit())),
        stepBtn('plus', `${exLabel(ex.name)}, set ${n}: weight plus ${fmtWU(step)}`, `${ex.id}:${i}:w+`, () => bump('weight', step))),
      h('div', { class: 'stepper' },
        stepBtn('minus', `${exLabel(ex.name)}, set ${n}: one rep fewer`, `${ex.id}:${i}:r-`, () => bump('reps', -1)),
        h('span', { class: 'val' }, repsIn, h('span', { class: 'unit', 'aria-hidden': 'true' }, 'reps')),
        stepBtn('plus', `${exLabel(ex.name)}, set ${n}: one more rep`, `${ex.id}:${i}:r+`, () => bump('reps', 1))),
      tick);
    // A program's set (programs.js): "Top set" / "Back-off" under the row. Still a normal working set.
    if (set.label && SET_LABELS[set.label]) row.append(h('p', { class: 'set-label', dataset: { label: set.label } }, SET_LABELS[set.label]));
    if (target) {
      const line = h('p', { class: 'set-target', id: `tg-${ex.id}-${i}` });
      paintTarget(line, set, target);
      row.append(line);
    }
    return row;
  }

  function toggleDone(ex, set, i, row, tick) {
    if (locked()) return;
    if (!set.done) {
      const missing = [set.weight == null ? 'a weight' : null, set.reps == null || set.reps === 0 ? 'reps' : null].filter(Boolean);
      if (missing.length) {
        row.classList.remove('shake');
        void row.offsetWidth;
        row.classList.add('shake');
        toast(`Set ${i + 1} needs ${missing.join(' and ')}. Enter ${missing.length > 1 ? 'them' : 'it'}, then tick.`);
        row.querySelector(set.weight == null ? '[data-fkey$=":w"]' : '[data-fkey$=":r"]')?.focus();
        return;
      }
    }
    set.done = !set.done;
    row.classList.toggle('done', set.done);
    // Every set ticked: the workout is finished (the only other way is tapping Finish workout).
    const allDone = session.exercises.length && session.exercises.every(isExDone);
    const completesWorkout = set.done && allDone;
    if (set.done && allDone && !session.finishedAt && when !== 'future') {
      session.finishedAt = Date.now();
      autoFinished = true;
      toast('Nice, workout finished.');
    } else if (!set.done && autoFinished && session.finishedAt) {
      session.finishedAt = null; // unticked straight after: not finished after all
      autoFinished = false;
    }
    tick.setAttribute('aria-pressed', String(set.done));
    if (set.done) {
      buzz(12);
      row.closest('.ex')?.querySelector('.hint')?.remove(); // the hint was about before you started
      if (when === 'today' && !session.startedAt) session.startedAt = Date.now();
      // No rest after the set that completes the workout: there's no next set to rest for (an earlier rest stops).
      // Rest by type between sets, or the rest between exercises after an exercise's last set; none after the final set.
      const plan = completesWorkout ? null : restPlan(ex, i);
      if (!plan) { if (getRest()) stopRest(); } else if (when === 'today' && store.state.settings.autoStartRest !== false) startRest(plan.seconds, exLabel(ex.name), typeColor(session.type), plan.text);
    }
    changed();
    tickClock();
    const head = row.closest('.ex')?.querySelector('.ex-count');
    if (head) head.firstChild.textContent = `${ex.sets.filter((s) => s.done).length}/${ex.sets.length}`;
    if (set.done && isExDone(ex)) {
      // Collapse the finished exercise and bring the next unfinished one into view.
      setTimeout(() => {
        expanded.delete(ex.id);
        render();
        const idx = session.exercises.indexOf(ex);
        const next = [...session.exercises.slice(idx + 1), ...session.exercises.slice(0, idx)].find((e) => !isExDone(e));
        const card = next && view.querySelector(`[data-exid="${next.id}"]`);
        if (card) {
          card.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
          card.querySelector('.tick[aria-pressed="false"]')?.focus({ preventScroll: true });
        } else {
          view.querySelector('.finish-btn')?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
        }
      }, reducedMotion() ? 0 : 260);
    }
  }

  function addSet(ex) {
    const prev = ex.sets.at(-1);
    const type = prev?.type === 'failure' ? 'failure' : 'working';
    ex.sets.push(newSet(prev?.weight ?? null, prev?.reps ?? null, type));
    expanded.add(ex.id);
    structural();
  }

  function removeSet(ex, i) {
    ex.sets.splice(i, 1);
    structural();
  }

  async function removeExercise(ex) {
    const idx = session.exercises.indexOf(ex);
    if (idx < 0) return;
    const pos = warmupOf(session).pos ?? 0;
    const above = idx < pos; // the warm-up card keeps its place among the others
    session.exercises.splice(idx, 1);
    if (above) Object.assign(session, setWarmupPos(session, pos - 1));
    await structural();
    toast(`Removed ${exLabel(ex.name)}`, {
      timeout: 6000,
      action: { label: 'Undo', run: () => { session.exercises.splice(idx, 0, ex); if (above) Object.assign(session, setWarmupPos(session, pos)); structural(); } },
    });
  }

  // ---------- "Add cardio" (1.21): any day, a rest day or one with nothing planned too; no template needed ----------
  function addCardioButton(cls) {
    return h('button', { class: `${cls} add-cardio`, type: 'button', dataset: { fkey: 'add-cardio' }, onclick: addCardioFlow }, icon('run'), 'Add cardio');
  }

  /** The cardio activities to pick from. Resolves to a name, or null. */
  function pickCardio() {
    return sheet({
      title: 'Add cardio',
      build: (close) => h('div', { class: 'menu cardio-pick' }, ACTIVITIES.map((a) => h('button', {
        class: 'menu-item', type: 'button', dataset: { activity: a.key }, onclick: () => close(a.name),
      }, icon(a.icon), h('span', {}, a.name)))),
    });
  }

  async function addCardioFlow() {
    const name = await pickCardio();
    if (!name) return;
    const cardio = typeById('Cardio');
    const cardioType = cardio && !cardio.archived ? cardio.id : null; // a rest or empty day becomes a Cardio day
    const fresh = !session;
    session = withCardio(session, date, name, cardioType, store.state.settings);
    trainAnyway = false;
    if (fresh) { draft = false; await store.addSession(session); await store.syncPrograms(); render(); } else await structural();
    const ex = session.exercises.at(-1);
    const card = view.querySelector(`[data-exid="${ex.id}"]`);
    card?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    card?.querySelector('[data-fkey$=":min"]')?.focus({ preventScroll: true });
  }

  async function addExerciseFlow() {
    const list = store.allSessions();
    const present = new Set(session.exercises.map((e) => exerciseKey(e.name)));
    const name = await openExercisePicker({
      names: store.allExerciseNames(),
      usage: exerciseUsage(list, today),
      present,
      type: session.type,
      lastFor: (key) => lastSetsFor(list, key, date, today),
      cardio: true,
    });
    if (!name) return;
    const act = activityFor(name);
    if (act) {
      // A cardio activity: one entry, no sets (any day, any type).
      const ex = newCardioExercise(act.name, uid());
      session.exercises.push(ex);
      await structural();
      const card = view.querySelector(`[data-exid="${ex.id}"]`);
      card?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      card?.querySelector('[data-fkey$=":min"]')?.focus({ preventScroll: true });
      return;
    }
    const key = exerciseKey(name);
    if (present.has(key)) { toast('Already added.'); return; }
    const known = store.allExerciseNames().find((n) => n.key === key);
    const display = known?.name ?? cleanName(name);
    if (!known) await store.addCustomExercise(display);
    const ex = plannedExercise(display, templateItemFor(session.type, display, store.state.templates), list, date, today);
    session.exercises.push(ex);
    await structural();
    const card = view.querySelector(`[data-exid="${ex.id}"]`);
    card?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    // First time: no weight to copy, so ask for one.
    if (ex.sets[0]?.weight == null) card?.querySelector('[data-fkey$=":0:w"]')?.focus({ preventScroll: true });
  }

  // ---------- derived bits (PRs, counts) ----------
  function refreshDerived() {
    // The day's cardio badge follows the minutes as they're typed.
    const badge = document.getElementById('hero-cardio');
    if (badge && session) {
      const min = session.exercises.filter(isCardioExercise).reduce((n, e) => n + (e.cardio.minutes ?? 0), 0);
      badge.lastElementChild.textContent = min ? `Cardio ${fmtNum(min, 1)} min` : 'Cardio';
    }
    const prs = prsForSession(store.allSessions(), session, today);
    exList?.querySelectorAll('.ex').forEach((card) => {
      const info = prs.get(card.dataset.exid);
      const line = card.querySelector('.pr-line');
      if (line) {
        line.hidden = !info;
        line.replaceChildren(...(info ? [icon('trophy'), h('span', { class: 'pr-tag' }, 'PR'), ` ${info.lines.join('. ')}`] : []));
      }
      const slot = card.querySelector('.pr-slot');
      if (slot) slot.replaceChildren(...(info ? [' ', icon('trophy'), h('span', { class: 'pr-tag' }, 'PR')] : []));
      const ex = session.exercises.find((e) => e.id === card.dataset.exid);
      if (!ex || isCardioExercise(ex)) return;
      paintVolume(card.querySelector('.vol-line'), ex);
      const undo = card.querySelector('.program-undo');
      if (undo) undo.hidden = !canUndoProgram(ex);
      const targets = targetsFor(ex);
      card.querySelectorAll('.set-row').forEach((row, i) => {
        const el = row.querySelector('.set-target');
        if (el && ex.sets[i]) paintTarget(el, ex.sets[i], targets[i]);
      });
      card.querySelectorAll('.set-row').forEach((row, i) => {
        const btn = row.querySelector('.tick');
        const labels = info?.sets.get(i);
        row.classList.toggle('pr', !!labels);
        const base = btn.getAttribute('aria-label').replace(/, new PR.*$/, '');
        btn.setAttribute('aria-label', labels ? `${base}, new PR: ${labels.join(', ')}` : base);
      });
    });
    // 1.25.0: the current set: the first one not done, in the first exercise (in the order shown) with sets left.
    // Today only; it's marked for screen readers too (aria-current="step").
    let cur = null;
    if (date === today) {
      for (const card of exList?.querySelectorAll('.ex') ?? []) {
        const ex = session.exercises.find((e) => e.id === card.dataset.exid);
        if (!ex || isCardioExercise(ex) || card.classList.contains('collapsed')) continue;
        const j = ex.sets.findIndex((x) => !x.done);
        if (j >= 0) { cur = card.querySelectorAll('.set-row')[j] ?? null; break; }
      }
    }
    exList?.querySelectorAll('.set-row.current').forEach((row) => { if (row !== cur) { row.classList.remove('current'); row.removeAttribute('aria-current'); } });
    if (cur) { cur.classList.add('current'); cur.setAttribute('aria-current', 'step'); }
    if (barEls) {
      const { done, total, text, short } = dayCount(session); // sets, or "1 of 1 cardio" on a day with no sets (1.21)
      const nPR = prSetCount(prs);
      if (barEls.count.textContent && barEls.count.textContent !== text) {
        barEls.count.classList.remove('bump');
        void barEls.count.offsetWidth; // restart the animation
        barEls.count.classList.add('bump');
      }
      barEls.count.textContent = text;
      if (mini) mini.count.textContent = short;
      barEls.fill.style.width = `${total ? (done / total) * 100 : 0}%`;
      barEls.pr.hidden = !nPR;
      barEls.pr.replaceChildren(icon('trophy'), `${nPR} PR`);
      tickClock();
    }
  }

  /**
   * 1.21.1: "last time" is the same slot, or a session at similar reps (slots.js volumeVsComparable); with nothing
   * comparable no number is shown (a Volume PR badge still can be). Both dumbbells count when that's on for it.
   * "Volume +80 kg vs last time", with a Volume PR badge when this session's total beats every earlier one on the
   * same or fewer working sets (stats.js). Shown once it's ahead of last time, or when the exercise is done.
   */
  function paintVolume(el, ex) {
    if (!el) return;
    const c = volumeVsComparable(store.allSessions(), session, ex, today);
    const show = c.isPR || (c.delta != null && (c.delta > 0 || isExDone(ex)));
    el.hidden = !show;
    el.dataset.source = c.source ?? 'none';
    if (!show) { el.replaceChildren(); return; }
    if (c.delta == null) { el.replaceChildren(icon('trophy'), h('span', { class: 'pr-tag vol-tag' }, 'Volume PR')); return; }
    const amount = fmtInt(shownVolume(Math.abs(c.delta)));
    const text = Math.abs(c.delta) < 0.005 ? 'Volume same as last time' : `Volume ${c.delta > 0 ? '+' : '−'}${amount} ${wUnit()} vs last time`;
    el.replaceChildren(...(c.isPR ? [icon('trophy'), h('span', { class: 'pr-tag vol-tag' }, 'Volume PR'), ' '] : []), h('span', { class: 'num' }, text));
  }

  async function deleteDay() {
    const ok = await confirmDialog({
      title: scheduled ? 'Clear this day?' : 'Delete this day?',
      message: `This removes everything logged on ${formatDayTitle(date)}${scheduled ? ' and puts it back to your weekly plan' : ''}. You can’t undo this.`,
      confirmLabel: scheduled ? 'Clear day' : 'Delete day',
      danger: true,
    });
    if (!ok) return;
    const removed = structuredClone(session);
    await store.deleteSession(date);
    session = null;
    toast(scheduled ? 'Day cleared' : 'Day deleted', {
      survive: true,
      action: { label: 'Undo', run: async () => { await store.addSession(removed); location.hash = `#/day/${date}`; } },
    });
    location.hash = `#/cal/${monthKey(monthOf(date))}`;
  }

  render();
  if (when === 'today' && store.state.settings.keepAwake) setKeepAwake(true);

  // Cleanup when leaving the screen: save, and drop a session that was opened but never used.
  return async () => {
    offSave();
    clearInterval(clockHandle);
    cardioTimers.forEach(clearInterval);
    setKeepAwake(false);
    heroObserver?.disconnect();
    if (!session || draft) return;
    await store.flushAll();
    if (store.getSession(date) === session && store.isEmpty(session)) await store.deleteSession(date);
  };
}

function markValidity(input, parsed) {
  const bad = input.value.trim() !== '' && parsed == null;
  input.setAttribute('aria-invalid', bad ? 'true' : 'false');
}

function enterToNext(e) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const inputs = [...document.querySelectorAll('.day-view .sets .num-input')];
  const next = inputs[inputs.indexOf(e.target) + 1];
  if (next) next.focus(); else e.target.blur();
}

function autoGrowNow(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight + 2}px`;
}
function autoGrow(ta) {
  requestAnimationFrame(() => autoGrowNow(ta));
  return ta;
}
