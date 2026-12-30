# VANE

VANE is a personal lifting logbook that installs to your phone's home screen and works offline.
No accounts, no backend: everything is stored on the device (IndexedDB).

## Features

- **Calendar.** The month reads as a rack of plates:
  - **Plate markers** on a white (or dark) card of rounded day cells. A solid disc in the session colour means done, a ring means planned, and a faded ring means missed. A short grey dash marks a Break day, and a dash with a tick a logged rest day. The type name sits under every plate, so colour is never the only cue. Today's date sits in a filled circle; a small dot marks a weigh-in. The header shows "9 of 10 planned done".
  - **Week strip:** session-coloured pills, filled with a check on done days.
  - **Main button.** It follows today's state: "Start today's Upper", "Continue today's Upper", or "Today's Upper done ✓ View". Below it is a quick **Log weigh-in** link.
  - **This week.** A strip of seven tappable days with plates, a ring around today, and "2 of 5 done".
  - **Month summary.** Workouts done, consistency and the current streak. Consistency uses the same definitions as Progress → Consistency (finished weeks only, no percentage on thin data), so the two screens always agree. Break days, rest days and unplanned days never break the day streak; a missed planned day does.
  - **Key.** A compact legend that opens on tap.
  - **Weekly review.** Sessions done vs planned, volume vs the week before, PRs and bodyweight change, for this week or last week.
  - **Banners.** A dismissible backup nudge after 7 days without a backup, and an install banner that only shows when the app isn't installed (on iPhone it gives the "Share → Add to Home Screen" hint).
- **Food log** (1.22, redesigned in 1.23; off until you switch it on in Settings → Food log): calories and protein in two taps for anything eaten before, food packs (1.24: 972 foods: Indian dishes, American and global dishes, and 643 basic ingredients from USDA FoodData Central, the 55 starter foods among them) searched in place and copied into your foods only when used, a picker that adds several foods in one go (and saves them as a meal), and charts in Progress → Food. 1.24.1 finished the screens: the day's meals near the top, a calorie ring with Eaten / Target / Remaining, Protein, Carbs and Fat cards, one dismissible insight card, rows with a −/+ servings stepper, and a floating + that opens the add sheet. See Food screens (1.24.1), Food packs (1.24), Food log (1.23) and Food log (1.22) below.
- **Planner.**
  - **Weekly schedule.** The default is Mon Push, Tue Pull, Wed Legs, Thu Break, Fri Upper, Sat Lower, Sun Break. Edits apply from today.
  - **Templates** for Push, Pull, Legs, Upper, Lower and Full body. Each exercise has sets × rep range, rest, weight step and a **primary muscle** tag.
  - **5-day split** (1.21): Start from a split → **5-day split** (Legs + Shoulders / Back + Biceps / Chest + Triceps / Legs + Shoulders / Chest + Back + Arms, Sat and Sun rest), with its own types and templates. Items can be tagged **Heavy**. See 5-day split (1.21) below.
  - **Programs** (1.20): a 4-week Conventional Deadlift progression (top set + back-off sets), also opened from the Deadlift's ⋯ menu on a day. **Follow this program** (1.20.1) puts each week on your next Deadlift day for you; the card shows "Following - Week 2 of 4 - applies on Sat 28 Nov" or "Not following". See Programs (1.20) and Follow this program (1.20.1) below.
- **Day screen.** Built for logging a set in two taps.
  - **Sticky session bar:** the type chip (tap to change), "6/9 sets", the time since the first tick, and a treadmill-minutes field.
  - **Header block** in the session colour: back, session name (tap to change), date, ⋯ menu, a big "6 of 21 sets" with a progress bar, the elapsed time and treadmill minutes. A slim bar in the same colour slides in once you scroll past it.
  - **Warm-up:** on every day with a workout, a Warm-up card comes before the first exercise: one Start button and a tick, with the live time while it runs and its length once done (see Warm-up (1.17), 1.18, 1.18.1 and 1.19.1 below).
  - **Order:** every card (exercises, cardio and the warm-up) has a grip to drag it, and Move up / Move down in its ⋯ menu, on planned, live and logged days. That day only, unless you pick "Save this order to the template".
  - **Next-set targets:** on today's workout each working set shows "Target 20 × 8" from the same set last time, then "Target hit" once met. The rest bar shows "Next: set 3, 20 × 8". Since 1.21, "last time" is the same planned exercise (its template slot), so a heavy day and a light day of one exercise each follow their own; see Targets by slot (1.21) below.
  - **Dumbbells** (1.21.1): a dumbbell exercise's weight field says "kg each" (or "lb each"): you log the weight of one dumbbell. Its ⋯ menu has **Count both dumbbells in volume** (on by default for paired exercises). See Dumbbells (1.21.1) below.
  - **Cardio-only days** (1.21): **Add cardio** on any day (a rest day or one with nothing planned too). A day with only cardio done can be finished and counts as a workout everywhere.
  - **Volume line:** "Volume +80 kg vs last time" on an exercise, with a **Volume PR** badge when it beats every earlier session on no more sets.
  - **Exercise cards:** an icon tile tinted with the session colour, the name, "3 sets, 6 to 10 reps", a "1/3" counter and a collapse chevron.
  - **Set rows:** `1 [−] 40 kg [+] [−] 8 reps [+] ○` as a rounded pill. An open set has an outlined circle. A ticked set gets the session tint and a filled check that pops.
  - **Ticking:** a set with an empty weight or reps can't be ticked. The row shakes and a toast says what's missing. Ticking gives a light haptic where supported.
  - **Collapse:** the exercise header shows "2/3". When every set is ticked, the exercise collapses to one line ("40×8 ×3 ✓") and the screen scrolls to the next unfinished exercise. Tap the line to open it again.
  - **Overload hint:** one row with the suggestion and what you did ("Last time: 8, 7, 7 reps."), hidden once any set of that exercise is ticked. The "Last" line above it lists every set from last time, warm-ups marked W.
  - **Per-exercise notes** (seat height, grip, machine setting) carry over and show the next time you do that exercise.
  - **First time:** a new exercise has no history, so its weight is left empty and focused, with "First time. Starting weight?".
  - **Adding exercises:** an **Add exercise** row at the end of the list (and in the ⋯ menu) opens the exercise picker.
- **Exercise library and picker.** 876 exercises from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (public domain), bundled as a trimmed `data/exercises.json` (no images) and cached for offline use.
  - **Finding exercises:** a search box, plus muscle and equipment filter chips (they scroll sideways). Favourites (☆) come first, then your 10 most recent, then everything A–Z, drawn 40 rows at a time with "Show more".
  - **Your own names:** a library entry you already log under your own name says "You log it as DB Chest Press". Picking it adds your name, so history stays on one exercise.
  - **Create custom exercise:** name, main muscle, optional second muscle, equipment. When a search finds nothing, "Create custom exercise 'X'" appears right there, named from the search, with a muscle to pick.
  - **Search** (1.18) understands gym words and typos: supinated = underhand = reverse grip, pronated = overhand, DB, BB, EZ, smith, cable and machine (equipment counts too), words in any order, plurals, "pull up" = "pullups", and a typo or two in longer words. A short supplement adds 21 common exercises the dataset lacks (Bulgarian split squat, Pendlay row, underhand cable row, cable lateral raise…), with their muscles (`js/supplement.js`).
  - **One-time question:** exercises the library doesn't recognise are asked about once ("Which muscle does this train?"), on the calendar and the Body map.
  - **Finish workout:** opens a summary sheet with duration, volume, sets, PRs, treadmill minutes and notes. Confirming marks the day complete ("Workout finished").
  - **⋯ menu:** previous/next day, change type, add missing template exercises, copy from the last session of the type, **Copy to another date**, **Keep screen awake**, and clear the day.
- **Timer tab.**
  - **Countdown:** a large ring with presets (0:45, 1:00, 1:30, 2:00, 3:00, plus a custom value). The last-used preset is remembered. Start, Pause, Reset and −15/+15.
  - **Stopwatch:** start, lap and reset.
  - **Settings:** sound, vibration, "Auto-start after ticking a set", and **Test (5 s)**.
  - **One shared timer:** the bar on other screens and this tab show the same timer. Tap the bar to open this tab; the tab shows a dot while anything runs.
- **Progress.** Five segments: **Charts**, **Records**, **Body map**, **Body** and **Consistency** (the bar scrolls sideways on narrow phones).
  - **Charts per exercise:** any library or custom exercise opens here; search to switch. An exercise with no sets yet shows an empty state.
    - **Trend chip:** Up, Flat or Down from the est. 1RM slope over the last 4 sessions (±1%).
    - **Stalled note:** shown after 4+ sessions without a new best.
    - **PR badges:** on the chart points that set a new best.
    - **History:** the full session list.
  - **Body map:** front and back figures (original, made of simple shapes) with weekly sets per muscle group. Each region is filled on a single-hue indigo ramp, and always labelled with its name and number.
    - **Window:** this week, or the last 4 weeks as a weekly average.
    - **Tap a muscle:** sets, target, planned vs done this week, last trained, and the exercises that hit it.
    - **Undertrained:** groups under half their target are marked ↓ and listed under the map by gap.
    - **Also:** a "View as table" toggle and a "How it's counted" sheet.
  - **Consistency:** how much of your plan you complete, skip and add to.
    - **Headline:** weekly adherence (e.g. 90%, "9 of 10 planned sessions") with the stricter on-the-day rate beside it. Choose 4 weeks, 12 weeks or all time. This week so far is shown separately and never counts toward the percentage.
    - **Counts:** done, skipped and extra, with rest days logged on planned days noted as not skips.
    - **Streaks:** current and best streak in weeks that hit the target (every planned session, or the minimum from Settings), and a day streak that Break days don't break.
    - **Charts:** a planned (outlined) vs done (filled) bar per week; a day-by-day heatmap; rolling 4-week adherence; and skip rate by session type and by weekday, most skipped first. Each has a "View as table" toggle. Tap a heatmap day to open it.
    - **Skip reasons:** optional one-tap reasons (Busy, Travel, Tired, Sick, Other) for missed planned days, set here or on the day screen. They stay on the phone and are in the JSON backup and CSV.
    - **"How it's counted":** an info sheet with every definition.
    - **Too little data:** under 2 finished weeks with a plan you see "Not enough data yet" and the counts, never a percentage.
  - **Charts:** search for an exercise and pick a metric (est. 1RM, top weight or volume). Each chart has a tap tooltip and a "View as table" toggle. Below it are the session list and **Sets per muscle this week** (horizontal bars).
  - **Records:** a compact table per exercise (1 / 3 / 5 / 8+ reps → "32.5 kg × 8", date), each with the same accent icon tile. Rows held by the same set are merged ("1–8+").
  - **Charts** open with four stats: best est. 1RM, heaviest set, sessions and last session.
  - **Body:** a weigh-in form with today's date and your last weight filled in. Four cards:
    - Latest.
    - "Change, last 7 days" (7-day average against a week earlier).
    - "Since first entry", which becomes "Change, last 30 days" once 30 days of data exist.
    - Waist, or the number of weigh-ins.
  - **Body chart:** daily dots and a 7-day average, with a legend.
- **Settings.**
  - **Stats:** a summary of your workouts.
  - **Backup:** JSON export, share and import, and **CSV export and import**.
    - The CSV has one row per set (with muscle columns) and one per logged rest day, skip reason and catalog exercise, so custom exercises and muscle tags round-trip.
    - CSVs from 1.4–1.6 import too.
  - **Units** (1.19, near the top): lifting weights in kg or lb, body measurements (and cardio distance) in cm or in, separately.
  - **Preferences:** treadmill minutes, week start, weight step, minimum sessions per week (blank = your planned sessions) and keep screen awake.
  - **Rest timer** (1.19): rest between sets for compound (2:30) and isolation (1:15) exercises, +0:30 for heavy sets (5 reps or fewer), and the rest between exercises (1:30).
  - **Weekly sets per muscle:** the body map target, 10 by default, with an optional number per muscle group.
  - **About:** version, check for updates, install help, storage status and credits (exercise library, icons, font).

## Run locally

There's no build step. Any static file server works:

```sh
npm start                  # = python3 -m http.server 8080
# open http://localhost:8080
```

If `npm start` says *Address already in use*, an earlier server is still running. Open http://localhost:8080, or stop it with Ctrl+C in its terminal.

Service workers need `localhost` or HTTPS, so `file://` won't work. On a phone on the same Wi-Fi, `http://<your-computer-ip>:8080` runs the app, but offline mode and install need HTTPS (see Deploy).

## Tests

```sh
npm test              # unit tests (node:test, no dependencies); date tests also run in two other time zones
npm run test:browser  # end-to-end at 360 px in headless Chrome, once in light and once in dark (CHROME=/path/to/chrome)
```

- **Unit tests** cover dates, the model and its migrations (including v3 → v4 and every older backup format), stats and PRs, plan logic, copying a workout, the consistency definitions (a session moved within the week, a session moved into the next week, Break days, extras, rest days, a schedule change mid-history, the first-week baseline, a week with nothing planned, the running week, thin data, streaks and month figures), the timer and stopwatch, hints, records rows, weekly review, sets per muscle, CSV, body trends, and the warm-up (its checklist, its state, the lock, and that it changes no count or record). `tests/round6.test.js` (1.18) covers warm-up times and total time, reordering and saving the order to a template, search synonyms, typos and the supplement, Volume PRs (including set 1 unchanged at 20 × 10 with sets 2 and 3 going from 6 to 7 reps: a Volume PR and no set-level PR) and next-set targets. `tests/warmupflow.test.js` (1.18.1) covers the warm-up's states (1.19.1): not started, running, ended by the tick, a tick without Start (done, no times invented), the workout clock carrying on after it ends, Start and the tick on past and planned days, that the times editor is gone, and that a 1.18 record with typed times loads and keeps them. `tests/rest.test.js` and `tests/units19.test.js` (1.19) cover compound/isolation, the rest after each set, lb stepping, separate measurement units and the new optional settings. `tests/restmemory.test.js` (1.19.2) covers a saved rest reused across workouts and over a template's rest, the rest before the next exercise, Remember off, ±15 never saved, reset one and all, no heavy extra on a saved rest, validation, and the backup round trip with older files. `tests/programs.test.js` (1.20) covers the week table, the 160 kg fixtures at 15% and 10%, lb rounding to 5 lb with kg stored, the −/+ grid steps, Calibrate's formula, the 8-week prefill cutoff (day 56 recent, day 57 stale) and its 0.90 factor, Use this week (labels, the note, a day built from its plan, a ticked Deadlift left alone), that the sets count as working sets, the optional fields in backups (older files unchanged) and the route. `tests/slots.test.js` (1.21) covers slot ids, a heavy and a light day of one exercise (each its own last time, hint, targets and pre-fill; progress on one never moving the other), fallback 2 (similar reps) and 3 (the estimate and its targets), old data without slots, program weeks unaffected, PRs across slots and the backup round trip. `tests/fiveday.test.js` covers the 5-day split's week, every item, Heavy, notes, library matches, slots, and that your types and templates are never taken over. `tests/theme.test.js` (1.23.1) also checks the carbs and fat colours (3:1 or better on every surface in both themes, apart from each other and the accent, matching the CSS) and the darker dark page (cards stay visibly lighter, text keeps its contrast). `tests/foodui.test.js` (1.24.1) covers the Food screen's rules: carbs and fat targets (fat about 25 % of calories, never under 0.6 g per kg, carbs the rest, never below 0, none without a calorie target), the ring over the target, the serving stepper (half steps from 0.5 to 20, odd amounts snapping, entry and day totals following), category glyphs (every category, two-word names first, the bowl by default, every glyph in the icon set), the insight card (the protein pace by the hour, quiet before 11:00, the threshold, the frequent food that best closes the gap, over target winning, only today, dismissed for the day, no medical words), the logged-days streak, the macro split adding up to 100, and the food colours (over target and the section dots at 3:1 or better on every surface, over apart from carbs and the danger red, the CSS matching, no literal colours in the food CSS). `tests/foodpacks.test.js` (1.24) covers the food packs: the catalog's sizes and its files (basic under 150 KB gzipped), every food with all four numbers, a unit, a valid id and a name that fits (no duplicate ids, no brand-style names, dish numbers adding up 4/4/9 within 15%), search (every synonym pair asked for, case, accents, apostrophes, prefixes, words in any order, every word needed, the four match ranks), speed on the full catalog, ranking (your meals and foods by use, then recent entries, then the packs), copy on use (a later catalog change leaves the entry and your copy as they were; your copy hides the pack's), portions (Small, Regular, Large) and grams with the last amount remembered, turning packs off (your copies stay; `packsOff` left out when none are off), backups holding only your own and used foods, and loading (one fetch per file relative to the app, a file that fails leaving the rest working). `tests/food23.test.js` (1.23) covers sections from the time of day (4–11, 11–16, 16–19, 19–4), the starter foods (every one valid, kcal covering its protein, weight foods per gram with a usual amount; 1.24: carbs and fat on every one, shown on a 1.23 copy while its numbers are unchanged), your foods (your edit is your copy, hide, reset keeping use counts), quantities (half steps, grams, presets, the last amount remembered), auto-saved foods (no name no food, no duplicates, an auto-saved one taking the newest numbers), “Save these as a meal” (same totals when logged again, the name from the section), Recent (meals used lately included) and Frequent, the week strip and its caption, kcal left or over, chart rows with days not logged and the 7-day averages, and old data and files reading the same. `tests/food.test.js` (1.22) covers quick add and calculated kcal, validation, protein-only, totals and protein left, meals summing their ingredients and following every change, per-unit ingredients, the one-time change, snapshots after editing a saved meal, Save as a meal, ranking and search, copy a day, targets and the floor note, weekly averages over logged days, the weekly bodyweight change (and fewer than 3 weigh-ins), the cut check, CSV rows, backups old, new and malformed, the migration check, the snapshot and routes. `tests/dumbbell.test.js` (1.21.1) covers the paired default (and the one-dumbbell exercises), your choice winning, doubling only the volume totals (history, the volume line, the week, the review) while PRs, est. 1RM, targets, hints and the Volume PR answer stay the same, the volume line against the same slot or similar reps (never heavy against light, no number when nothing compares, the Volume PR across slots), and backups old and new. `tests/cardioonly.test.js` covers finishing a cardio-only day, its summary and header count, Add cardio on rest and empty days, the clock, calendar, streak, consistency, review and stats counts, and backups. `tests/follow.test.js` (1.20.1) covers following on and off, the next Deadlift day only, applying once, edits and ticked sets left alone, Undo, moving on after the top set, unticking, a missed day, retargeting, Week 4 → Cycle done, Repeat / Skip / Go back, the hidden suggestion and the program's targets, rest times, the Volume PR, lb, and backups (old and new files, broken fields, snapshots).
- **The browser test** pins the clock to Fri 20 Nov 2026 and imports a v3 backup. It then checks:
  - 1.25.0: the visual pass: one hero card a screen (gradient, 24 px) and flat hairline cards (16 px), a 40–48 px semibold hero number, today the tallest pill in the week strip, one ≤ 8 px dot a day with the name under today only (full aria-labels kept, no cell icons), the dot's shape as the state, the one-line legend, the stat tiles in one row (chips, ring, flame, deltas with an arrow and a number, none mostly empty), the review (This week / Last week, the insight below the stats, no collisions, the sessions ring, the trophy chip, PR rows, See all), the nav pill and semi-opaque bar, Progress's hero and 1W / 1M / 3M / All, the gradient area and dashed grid, the weekly bars (current highlighted, rounded), the current set outlined and moving on when ticked, no count-up under reduced motion, and 320 / 360 / 412 px with 44 px targets;
  - 1.24.1: the finished food screens, in light and dark at 320, 360, 412 and 1200 px: the first meal row on the first screen at 360 px, Quick add and Frequent gone from the page, the ⋯ menu (Copy yesterday and Copy day to… only when they apply, Edit targets), the summary (ring, Eaten, Target, Remaining; over target the ring complete and amber with "… over"), the macro cards (protein's range marked and labelled, carbs and fat from the derived targets, "no target" without one), the insight card (over target; protein behind at 19:00 with your own frequent food and "+ Log"; quiet at 10:30; dismissed for the day, on the phone only, not in a backup), one-line section headers at 320 px (a 4,406 kcal total too), quiet empty rows, entry rows (tile, a long name cut at 2 lines, "2 egg, 156 kcal", "12P 1C 11F", bold kcal, ⋯ with Edit, Duplicate and Delete with Undo), the stepper (1.5 and ×1.5, totals at once, 0.5 the least), the week strip (today outlined, an over-target day amber, striped and outlined, the line behind the bars, "Avg …, 3 days logged"), the floating + (above the nav, covering no row, the toast above it), the add sheet (handle, section preselected, search icon, All / My foods / Meals / Recent, quick add first in a 2 × 2 grid, equal Frequent chips logging into the sheet's section, "Mine" and pack tags, the sticky footer, swipe down and Escape to close), Progress → Food (Day, Week, Month; the streak and weekly bodyweight tiles; over-target bars striped with "Over target" and "(over)" in the table; the macro donut with its percentages), reduced motion (no ring draw-in);
  - 1.24: food packs: Settings → Food log → Food packs (three switches, all on, their sizes, the USDA credit; also in About), search with synonyms and accents (chapati, lady finger, baingan, dahi, soy nuggets, JALAPEÑO, kidney beans), every row showing kcal, P, C and F (each number kept with its unit), pack labels on pack rows only, yours before the packs, 50 rows then “Show more”, **search speed** (searching and drawing under 50 ms a keystroke with the CPU slowed 4×), a dish in portions (Small, Regular, Large; logged Large: copied into your foods with its pack and 1.5 remembered, listed once next time), a basic ingredient in grams (the USDA numbers per 100 g, 200 g typed and remembered), Add to my foods and Remove (nothing logged), the Foods tab's pack filter (50 at a time), the export holding only your own and used foods, turning Indian off (gone from search and the Foods tab, your copy stays, back to the default when on again), **offline search** (reloaded offline, packs from the service worker's cache), markup in a search shown as text, and at 320, 360, 412 and 1200 px the picker with pack rows, the Foods tab and a dish's detail fitting with 44 px targets (`104-…`, `105-…`); the subpath suite loads all three packs offline under `/VANE/` and searches them, and the data safety suite reads 1.23 food data unchanged beside the packs;
  - 1.23.1: the Food header as a plain card in the indigo accent (ring, bar, Add), carbs and fat as two labelled colours at 3:1 or better on the card and the page, the week strip (one target line over the plot only, the outlined selected day, baseline ticks, “Nothing logged yet this week”), the darker dark page, and at 320, 360, 412 and 1200 px the header, This week and Quick add cards lining up with Settings' cards (left, right and width) with nothing inside them past their right edge;
  - 1.23: the food log redesign: a fresh install showing the starter foods at once, the picker (search focused, the section from the time, + per row, the running bar and its Undo, “Save these as a meal” named from the section), **tap counts** (3 foods = open + 3 taps + Done; a saved meal from the Day card in 2 taps; the target in 2 taps; a brand-new food with only name, kcal and protein, then found in Foods), quick add (Enter adds and keeps focus, auto-saved with a name, Undo removes the food it made), the header band (kcal left / over, labelled protein markers, the Food colour), the week strip and its caption, copy buttons only when there is something to copy, Frequent chips (one tap, ½–2, long press, the amount remembered), sections (subtotals, collapse, expand, grams, move, delete with Undo), starter foods (edit, hide, Reset), the Day card (rings, “g protein to go”, +, empty with 3 chips), Progress → Food (Week / Month, four panels on one date axis, labelled target line and band, tap-a-day readout, the table), protein only, reduced motion, and 320, 360, 412 px and a 1200 px window (no sideways scroll, 44 px targets, toasts never over a control) (`96-…` to `103-…`); the security suite checks a malicious backup's 1.23 fields and the picker and chips showing its names as text, the data safety suite carries the 1.23 fields through a migration, and the subpath suite opens the picker offline;
  - 1.22: the food log off by default (nothing on Settings, the day, Progress or #/food), switched on, the day card and its numbers, Enter to add, the decimal keypad, validation, calculated kcal, targets, Protein left and the floor note, delete and Undo, editing, a meal with two ingredients (total and quantity scaling), Save to ingredients, one-tap logging, expanded entries, change for this time, a renamed and a deleted meal leaving entries alone, Undo, ranking, ingredients and search, Save as a meal, Copy yesterday (and Undo) and Copy this day to, Protein only, Progress → Food (logged days only, bars and tables, bodyweight, Cut check), an Undo toast never over a control once scrolled, markup in a name staying text, export and import, and 320, 360 and 412 px (`96-…` to `103-…`); the data safety, security and subpath suites check food through a migration and its snapshot, a malicious backup's food fields, and the food screens offline under /VANE/;
  - 1.21.1: "kg each" on dumbbell exercises only (and said aloud), the switch on by default for Hammer Curls, off for the one-arm row, absent for a machine; both dumbbells doubling the volume line (+40 vs +20) with the logged weight and set PRs unchanged; the Progress note; the volume line against the same slot (Thursday vs Thursday, Monday vs Monday), nothing comparable showing only the Volume PR badge; export and import (new and 1.21.0 files); and 320, 360 and 412 px (`93-…` to `95-…`);
  - 1.21: the 5-day split (Cancel changes nothing; the week, every template item, Heavy and notes; your same-named types and templates untouched), the Heavy toggle, a heavy and a light day of Leg Press and Incline DB Press with their own last time, hint, pre-fill and today's targets, fallback 2 ("Similar reps") and 3 ("Estimated from your other sets", weights empty), push-ups at bodyweight with their note, the safe message with nothing done, a lifting day with only the treadmill (clock and Finish), Add cardio on a past break day (Running, Done, the cardio summary, calendar, streak and Settings counts) and on a future rest day, export and import, and 320, 360 and 412 px (`87-…` to `92-…`);
  - 1.20.1: following on and off, the status in the Planner, Week 1 on the next Deadlift day only (nothing saved by looking), an edit kept after reopening the app, Undo, a Deadlift added to today, the dumbbell deadlift left alone with its DB label, the program's targets and the saved rest, the Volume PR flag, Week 2 after the top set, the plan changing, the controls, Week 4 → Cycle done → a new cycle, a stale e1RM, export and import (new and 1.20.0 files), and 320, 360 and 412 px (`84-…` to `86-…`);
  - 1.20: the Programs card and the Deadlift ⋯ link, the 160 kg fixtures (15% and 10%) in the table and chart, the 8-week prefill, the stale 90% note, Calibrate, nothing logged (100 kg), steppers and slider, lb loads stored as kg, Use this week (labels, note, the day's plan kept, a ticked Deadlift left alone), week 4 → new cycle, keyboard and reduced motion, the backup, and 320, 360 and 412 px (`80-…` to `83-…`);
  - the nav restructure;
  - plate states;
  - blocked and done set states;
  - collapse;
  - the shared timer across the bar and the Timer tab, and the stopwatch;
  - the finish sheet and copy to another date;
  - the warm-up: first card on today, the lock and its hint, Start and the timer, a refresh mid-workout, tick and untick (logged sets kept, no figure changes), the backup, past and planned days, and the layout at 320, 360 and 412 px;
  - 1.19.2: saving a rest for Squat and reusing it on the next workout, a past day and a planned day, no heavy extra on it, −15/+15 not saved, the rest before the next exercise, Remember off, a custom m:ss (0:05 refused), reset one, Settings' list and Reset all (with Cancel), export → import, a 1.19.1 file without the field, and the rest editor, rest bar and Settings at 320, 360 and 412 px (`84-…` to `86-…`);
  - 1.19: rest by type (2:30 compound, 1:15 isolation, +30 s heavy), the rest between exercises, no rest after the final set, the rest pill winning, changing an exercise's type, Settings → Rest timer, the custom-exercise type picker, separate units and natural pound steps (with stored data unchanged), and the Day screen, both rest bars and Settings at 320, 360 and 412 px (`75-…` to `79-…`);
  - 1.19.1: each warm-up state at 320, 360 and 412 px: one “Start” on today, past and planned days, running with the live time and no clock time, ended by the tick with the workout clock still running, a tick without Start (done, no times, no editor), no times editor anywhere, and a 1.18 record with typed times loading unchanged and not shown (`69-…` to `74-…`, `63-day-warmup-old-times`);
  - 1.18: warm-up times (set by Start and tick, typed after the fact, the total time), a cardio-only day, moving cards by menu, keyboard and drag (kept after a refresh and in a backup), saving the order to the template, targets and "Target hit", the rest bar's "Next", the Volume PR badge, line, Records and chart, and search with the inline create, at 320, 360 and 412 px;
  - progress, records and body;
  - an offline reload with fonts;
  - a seeded history with hand-worked figures: the Consistency headline, counts, streaks and every heatmap cell must match it;
  - no stray "null" text;
  - toasts, the rest bar, the nav and the content never overlap on the day, timer and calendar screens, and toasts queue one at a time;
  - Appearance: switching to Dark is saved on the device, sets the status-bar colour, and is applied before the first paint after a reload;
  - nothing spills sideways at 320, 360 and 412 px, and tap targets are at least 44 px tall;
  - the font and the icons load with the network off.
- **Screenshots** for review are written to `docs/screenshots/light/` and `docs/screenshots/dark/` on every run.

**Session colours.** Validated with the dataviz skill's `validate_palette.js` on both page surfaces. `--mode dark` against `#0F1226`: all checks pass (1.23.1's darker `#0A0C1C` only raises every colour's contrast). `--mode light` against `#F4F5FA`: everything passes except contrast for Legs (2.97:1) and Cardio (2.93:1), so in light mode session marks only sit on white cards (all ≥ 3:1 there) and always next to their name or an icon. The worst adjacent pair is Upper↔Legs: CVD ΔE 8.8, normal vision 15.2. If you change a colour, re-run the validator and `npm test` (tests/theme.test.js checks every contrast pair).

**Heatmap colours.** One indigo ramp per theme, each passing `validate_palette.js --ordinal` on its card: light `#9A9AEC → #6E6EDC → #3F3FB0`, dark `#5C5CC4 → #8C8CF0 → #C8C8FA`. Done is the strongest step, extra the middle, skipped an outline, so fill versus outline also carries the meaning, and the legend names each one.

## Manual test checklist

### 1.25.0
- [ ] Calendar at 360 px, light and dark: today is the strongest pill in This week; the month shows one small dot a day (filled done, ring planned, faded missed, dash break) and the type's name only under today; one legend line (Done, Planned, Missed, Break, Edit plan) instead of "Key".
- [ ] Workouts, Consistency (a ring) and Streak (a flame) in one row, each with an icon chip; Workouts and Consistency show an arrow and a number against last month.
- [ ] Weekly review: the gradient hero card; This week / Last week; the lead figure big (by your goal), then Sessions (a ring with 3/5 inside), PRs (trophy) and Bodyweight (a sparkline, or "Weigh in"); the insight under the stats; PR rows (trophy, name, "41.8 kg est. 1RM", "+1.3"), 3 then "See all".
- [ ] Progress → Charts: the summary as the hero card (best est. 1RM big); 1W / 1M / 3M / All; the area under the line fades out; a faint dashed grid; Consistency's weekly bars: this week highlighted, rounded.
- [ ] A workout today: the next set to do is outlined; tick it and the outline moves on.
- [ ] The bottom nav: the active tab in a pill; the bar is slightly see-through with a hairline on top.
- [ ] First visit to the Calendar, Progress and Food: the big number counts up once. With Reduce motion on: no count-up.

### 1.24.1
- [ ] Food screen at 360 px with a few entries: the first meal shows without scrolling. No Quick add or Frequent on the page; the ⋯ menu has Copy yesterday / Copy day to… only when they apply, and Edit targets.
- [ ] The ring: what's left in the middle, Eaten / Target / Remaining beside it. Set the target under what you ate: the ring completes in amber, "… over", and an insight card says "… kcal over target". Dismiss it: it stays away today.
- [ ] Protein, Carbs, Fat cards: "98 / 155 g" and a bar; protein's range marked and labelled. No calorie target: carbs and fat say "no target". Protein only: just protein.
- [ ] In the evening with little protein logged: "Protein is behind", one of your own foods with "+ Log".
- [ ] An entry: tap + on its stepper: ×1.5, its kcal, the meal total and Eaten change at once. ⋯: Edit, Duplicate, Delete (Undo).
- [ ] A long name stops at 2 lines. At 320 px the headers stay one line.
- [ ] The floating +: never over the last row (scroll to the end); a toast sits above it.
- [ ] The add sheet: drag it down to close; Escape too. All / My foods / Meals / Recent; Quick add calories first; Frequent chips in one row; tags "Mine" or Indian / Global / Basic; "3 added, 520 kcal" at the bottom.
- [ ] Progress → Food: Day, Week, Month; the streak; over-target days striped; the donut with percentages. Reduced motion: no ring animation.

### 1.24
- [ ] Settings → Food log → Food packs: Indian, American and global, Basic ingredients, all on, each with its number of foods; the USDA credit there and in Settings → About.
- [ ] Picker: search "chapati" (Roti), "lady finger" (okra), "dahi" (curd and yogurt), "soy nuggets" (soya chunks). Every row shows kcal, P, C, F; pack rows carry a small Indian / Global / Basic label.
- [ ] Search "butter chicken": open it, Small / Regular / Large, tap Large, Add. Search again: it's under Yours at 1.5 katori, once.
- [ ] Search "rice white cooked": per 100 g from USDA, starts at 160 g; type 200, Add; next time it starts at 200.
- [ ] Open a dish: Add to my foods (it appears under Your foods on the Foods tab), then Remove from my foods.
- [ ] Foods tab: All / Indian / Global / Basic; 50 rows, then "Show 50 more". Typing stays instant on your phone.
- [ ] Settings → turn Indian off: no Indian dishes in search, your butter chicken stays. Turn it back on.
- [ ] Airplane mode: open the picker and search; the packs are there.
- [ ] Settings → Backup → export: the file has only your foods (a few), not the packs.

### 1.23.1
- [ ] Food screen, light and dark: the header is a plain card (no green block), the ring, protein bar, Add and links are indigo. Log something with carbs and fat: amber and teal dots with "Carbs 24 g", "Fat 4 g".
- [ ] This week: the shown day has an indigo outline and a bold label; days with nothing logged are a short tick; one dashed target line over the bars with "Target 2,150". A new week with nothing logged: "Nothing logged yet this week".
- [ ] Dark theme: the background is a little darker; cards stand out from it. The status bar matches.
- [ ] A wide window (1200 px) and a small phone: the Food cards line up with the other screens' cards, nothing cut off on the right.

### 1.23
- [ ] Settings → Food log → on. The Day card says "Log your first meal". Tap its +: the picker opens on Foods with the starter foods, the section from the time of day.
- [ ] Tap + on Egg, Roti and Paneer: "3 added, 453 kcal, 27 g protein". Undo takes the last off. "Save these as a meal" → Breakfast → Done.
- [ ] Day card + again: the meal is at the top of Recent; one tap logs it.
- [ ] Search a name no pack has (1.24: "paneer tikka" is now in the Indian pack): Create, 320 kcal, 22 g, Save and add. Search again: it's a Food.
- [ ] Food screen: "Target 2,150, edit" → change it, and "Use my profile". Over the target: "320 kcal over", the ring dashed.
- [ ] Protein: the markers are labelled with the range's numbers. The week strip: empty outlines for days not logged; tap one to go there.
- [ ] Quick add: kcal and protein, Enter: added, the keyboard stays up. With a name (More): saved to Foods.
- [ ] Frequent: tap a chip; the arrow (or press and hold) for ½–2. Sections: + per section, move an entry, expand a meal, change a food's grams.
- [ ] A starter food: edit it, hide it; Settings → Food log → Reset pack foods (1.24; was Reset starter foods).
- [ ] Progress → Food: Week and Month; tap a day; View as table. Light and dark; turn the phone sideways.

### 1.22
- [ ] Fresh install: nothing about food anywhere. Settings → Food log → on: the day shows a Food card; Progress gets a Food view.
- [ ] Add: type 105 kcal, press Enter. Blank kcal with 25 g protein and 5 g carbs: 120 kcal, "calculated". 6000 kcal: a clear message.
- [ ] Delete an entry, tap Undo. Copy yesterday, then Undo. Copy this day to another date.
- [ ] New meal with two ingredients; change a quantity: the total follows. Save an ingredient; add it to another meal (just a quantity).
- [ ] Log the meal with one tap; tap the entry: its ingredient lines. "Change for this time": the saved meal stays. Rename or delete the meal: the logged entry doesn't change.
- [ ] Protein only: no calorie numbers anywhere. A calorie target under 1,200: a gentle note.
- [ ] Progress → Food: "x of 7 days logged", daily bars with View as table; bodyweight change only with 3+ weigh-ins a week; Cut check labelled "A guide".

### 1.21.1
- [ ] Hammer Curls shows "kg each"; a machine exercise shows "kg". Its ⋯ menu: Count both dumbbells in volume, on; One-Arm Dumbbell Row: off.
- [ ] Tick hammer curls: the volume line counts both dumbbells; switch it off: half the difference. The logged weight and PRs don't change.
- [ ] A heavy day's volume line compares with the last heavy day; a first-time slot with only a light day before shows no number.

### 1.21
- [ ] Planner → **5-day split** → Cancel: nothing changes. Again → Use: Mon–Fri as listed, Sat and Sun rest, your own types and templates as they were (a same-named type of yours stays; the split's gets "(5-day)").
- [ ] Monday's Leg Press shows **Heavy** and "Last Mon …"; Thursday's shows Thursday's weights. Tick a heavy day: the light day's hint doesn't move.
- [ ] A new exercise with an 8-rep day logged elsewhere: "Similar reps, …". Only a 20-rep day logged: "Estimated from your other sets: … × 10", weights left empty.
- [ ] A Deadlift program week still shows the program's sets and targets.
- [ ] A rest day → **Add cardio** → Running, 30 min, 5 km, Done: finished; the summary says Cardio 30 min, Distance 5 km (no sets or volume); the calendar day is done and the streak counts it.
- [ ] Today: tick only the Treadmill: the clock starts; Finish workout works. Finish with nothing ticked: "Nothing done yet…".


Run through this on a real phone after deploying, since browsers differ here.

**Timer in the background**
- [ ] Tick a set today. The bar appears with the exercise's rest (Squat/Deadlift 3:00, isolation 1:00, others 1:30), and the Timer tab shows a dot.
- [ ] Tap the bar. The Timer tab shows the same time on the ring. +15 there, then go back: the bar has the extra 15 s. Pause on one screen and the other shows "Paused".
- [ ] Lock the phone for longer than the rest, then unlock. The bar shows "Go" or has cleared, with no stale countdown and no late beep.
- [ ] Start 90 s, switch apps for 30 s, come back. About 60 s remain.
- [ ] Reload or kill the app mid-rest and reopen. The timer resumes with the right time. The stopwatch also survives a reload.
- [ ] With the screen on, let it reach zero. With Sound on you hear a beep; the screen flashes; Android vibrates (iPhone can't, so check the beep and flash). Turn Sound or Vibration off on the Timer tab and check each stops.
- [ ] Turn off "Auto-start after ticking a set". Ticking no longer starts the timer. A past or future day never starts it.
- [ ] VoiceOver/TalkBack announces the rest at the start, every 30 s, at 10 s and at the end. It doesn't read every second.

**Keep screen awake**
- [ ] Turn on Settings → Keep screen awake (or ⋯ → Keep screen awake on a day). Open today's workout and leave the phone untouched past its auto-lock time. The screen stays on.
- [ ] Leave the day screen, or open a past or future day. The phone auto-locks normally again.
- [ ] Switch apps and come back to today. The screen stays awake again (the lock is re-requested).
- [ ] In a browser without the Screen Wake Lock API (older iOS Safari), the toggle is greyed out with "Not supported in this browser" and nothing else breaks.

**Fonts and icons load offline**
- [ ] Open the app online once, then turn on airplane mode and force-quit it. Reopen it: text is in Plus Jakarta Sans (round, geometric), not the system font, and every nav item, button and exercise tile has its icon.
- [ ] In desktop Chrome DevTools → Network → Offline, reload. There are no failed requests, and `document.fonts.check('700 16px "Plus Jakarta Sans"')` is `true`.

**Appearance**
- [ ] Settings → Appearance → Dark. The app turns dark at once and the phone's status bar matches. Force-quit and reopen: it starts dark with no light flash.
- [ ] Choose System, then switch the phone between light and dark mode. The app follows.
- [ ] In both themes, check the day screen in bright light: the header, done rows, Finish workout and the rest bar are in the session colour, and all text is easy to read.

**Nothing overlaps**
- [ ] Tick a set so the rest bar shows, then scroll to the very bottom of the day. The last row and the notes sit above the bar; the bar sits above the nav.
- [ ] Trigger a few toasts (e.g. change a setting twice). They show one at a time above the bar or nav, and on the Timer tab they never cover the mode switch or the controls.

**Install on Android**
- [ ] Open the HTTPS URL in Chrome. The calendar shows an install banner. Tap **Install** and the banner goes away. After installing, it never shows again (also after dismissing).
- [ ] Launch from the home screen. It opens full screen; the status bar matches the theme once the app has loaded (the launch splash uses one fixed colour, see Decisions).
- [ ] Settings → App shows "Installed and running as an app" and persistent storage.

**Install on iPhone**
- [ ] Open the URL in Safari. The calendar shows "Install: tap Share, then 'Add to Home Screen'". Dismiss it and it stays dismissed.
- [ ] Share → Add to Home Screen → Add, then launch from the icon. Full screen, safe areas respected (nothing under the notch or the home indicator), and the tab bar is reachable.
- [ ] Data entered in Safari before installing doesn't appear in the installed app (separate storage). Use Export → Import if needed.

**Exercise library, picker and body map**
- [ ] Open the picker offline: search "bench", filter Chest + Dumbbell, star one; it appears under Favourites next time. Scrolling stays smooth on a slow phone.
- [ ] Create a custom exercise with a main and a second muscle; log a set; Body map counts 1 and 0.5.
- [ ] After updating from 1.6, exercises the library doesn't know ask once which muscle they train. Answer or skip; it doesn't ask again. Your old history keeps its exact names.
- [ ] Body map: tap a muscle, check the sheet. Switch This week / Last 4 weeks and Front / Back. Change a target in Settings and see the undertrained list change.
- [ ] Export the CSV, then import it on another phone (or after Erase): sessions, custom exercises and muscle tags come back.

**Consistency**
- [ ] With a plan and a couple of weeks of use, Progress → Consistency shows a percentage. On a fresh install it shows "Not enough data yet" and the counts.
- [ ] Do Wednesday's session on a Thursday (a Break day). Wednesday shows a ring with a dot ("done on another day"), Thursday a solid cell, and the week still counts as complete.
- [ ] Skip a planned day and let the week end. It shows as an outline and under Skipped. Tap a reason under "Skipped days", or open that day and tap one. The count appears. Tap the same reason again to clear it.
- [ ] Log a rest day on a planned day: it is left out of the planned count, not counted as a skip.
- [ ] Settings → Minimum sessions per week: set 3 and check the weekly streak counts weeks with 3 or more workouts.
- [ ] The calendar's month consistency matches the Consistency screen for the same weeks. Tap a heatmap day to open it.
- [ ] Export the CSV and open it in a spreadsheet: rest days show as "rest day", and skipped days with a reason as "skipped".

**Day screen states**
- [ ] An open set has an outlined circle on a neutral row; a ticked set has a filled check on a row tinted in the session colour. You can tell them apart at arm's length in bright light.
- [ ] Clear a weight and tap its check. The row shakes, a toast says "Set 2 needs a weight…", and nothing is ticked.
- [ ] Tick every set of an exercise. It collapses to one line and the next unfinished exercise scrolls into view. Tap the line to open it again.
- [ ] Finish workout shows duration, volume, sets, PRs, treadmill and notes. Confirm, and the calendar button says "Today's … done ✓".

**Set types are excluded from PRs**
- [ ] Log Squat 100×5 on a past day. Today, mark a set **W**, enter 140×5 and tick it: no trophy or "PR", and volume is unchanged.
- [ ] Change it to **F**: it counts (trophy, "PR", Records update).

**Overload hint rules** (rep range 8–10, step 2.5)
- [ ] 35×10 ×3 last time → "Try +2.5 kg: 37.5 × 8" with "Last time: 10, 10, 10 reps." **Apply** fills only unticked sets.
- [ ] 35×9, 35×7, 35×6 → "Repeat 35 kg and aim for 8+ reps". 35×6, 35×6, 35×5 → "Drop to 32.5 kg × 8". 35×8, 35×9, 35×7 → "Aim for +1 rep at 35 kg".
- [ ] Tick any set of that exercise and the hint disappears.

**First run and profile (1.8)**
- [ ] Fresh install (or Erase all data): the five screens show with progress dots, Back and Skip on each; the VANE wordmark is on the welcome screen.
- [ ] Skip every screen: you land on the Calendar with nothing changed (kg, 90 s rest, 2.5 kg step, default plan).
- [ ] Answer everything (lb, Get stronger, 3+ years, Upper/Lower × 4, 180 lb): "Your week" shows Upper/Lower; Start → Calendar with "Hi, …", 180 lb on the weigh-in, a 2.5 lb step and a good week of 4.
- [ ] Custom split → Start opens the Planner.
- [ ] Settings → Profile: switch kg ↔ lb and check the day screen, Body, Calendar and Settings follow, with no history rewritten.
- [ ] An existing install upgrading to 1.8 shows no flow, only the "Set up your profile" card; dismissing it keeps it gone.

**Polish (1.9.1)**
- [ ] Progress at 320 px: the sub-tab row scrolls; an edge fades wherever more tabs sit past it.
- [ ] Onboarding step 4: each split card lists its days (e.g. "Mon Push, Wed Pull, Fri Legs") and follows sessions per week. Picking a split brings Sessions per week fully into view above Next.
- [ ] Settings → Profile card: your name and goal, or "Set up your profile" when nothing is answered. There's no height field in onboarding or Profile.
- [ ] Bro split on the Planner: a future day you never edited switches to the new type. A future day you edited keeps yours, with "Changed from …".

**Session types (1.9)**
- [ ] Planner → Bro split: five types in five colours, Mon–Fri; next week's calendar cells read C+T, B+B, Legs, Shldr, Arms.
- [ ] Open next Monday: Chest + Triceps with its template. The type switcher lists every type plus Break.
- [ ] Add types until the colours run out: the 9th coloured type is grey and still shows its label.
- [ ] Rename a type with logged days: the days show the new name. Delete it: it's archived and past days keep its name and colour. Delete a type with no history: it's gone.

**Quick entry**
- [ ] Tapping a number selects it; ± steps by the exercise's step. When the keyboard opens, the tab bar, timer bar and + Exercise button hide.

## Deploy

The repository root *is* the site. All paths are relative, so it works at a domain root or a sub-path such as `username.github.io/workout-tracker/`.

**Before every deploy, bump the version** in `sw.js` (`VERSION`) and `js/model.js` (`APP_VERSION`); this release is 1.25.0. Installed copies then show "A new version is ready" with an **Update** button, or you can use Settings → App → Check for updates. `npm test` fails if the two values differ, or if a file in `js/`, `css/`, `icons/` or `fonts/` is missing from the service worker's precache list.

### GitHub Pages
The repo `VANE` is served at `https://<you>.github.io/VANE/`. Every URL in the app is relative (manifest `start_url`/`scope`/`id` are `./`, the service worker registers `./sw.js` and precaches `./…`), so the sub-path just works. `npm run test:subpath` proves it: it serves the built site under `/VANE/` and checks the service worker scope, the precache, the manifest, Chrome's install criteria and offline use.

1. Push to `main`. `.github/workflows/pages.yml` runs the unit tests and the sub-path check, builds the site with `tools/build-site.mjs` (app files only: no tests, tools or docs) and publishes it.
2. One time: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Each deploy: bump `VERSION` in `sw.js` and `APP_VERSION` in `js/model.js` so installed phones get the update. `.nojekyll` makes sure every file is served as-is.

### Netlify
- **Drag and drop:** app.netlify.com → *Add new site → Deploy manually*, then drop this folder.
- **From Git:** *Import from Git*. `netlify.toml` publishes `.` and serves `sw.js` with `no-cache`.
- **From the CLI:** `npx netlify-cli deploy --prod --dir .`

## Install on your phone

### Android (Chrome)
1. Open the HTTPS URL in Chrome.
2. Tap **Install** in the calendar banner, use Settings → App → **Install app**, or Chrome's ⋮ menu → **Install app**.
3. Launch from the home screen. It runs full screen and offline, and Chrome usually grants persistent storage.

### iPhone / iPad (Safari)
1. Open the HTTPS URL in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Launch from the home screen icon.

> **iOS caveat:** the home-screen app has its own storage, separate from Safari's. Install first, then log, or move data with Export → Import. iOS can clear data for web apps you haven't opened in a long time, so back up now and then. The calendar nudges you after 7 days without a backup.

## How it works

```
index.html            App shell (5 tabs, toast + timer live regions); preloads the fonts
manifest.webmanifest  PWA manifest (standalone, portrait, icons incl. maskable)
sw.js                 Service worker: precaches every file incl. fonts; cache-first; versioned caches
fonts/                Plus Jakarta Sans 500–700 (variable, latin subset woff2, OFL)
css/styles.css        Light and dark tokens, components, 320–412 px layout, reduced-motion and forced-colours support
js/app.js             Boot + hash router
js/store.js           In-memory state ↔ IndexedDB; debounced autosave flushed on navigation and backgrounding
js/db.js              IndexedDB wrapper + structural upgrades
js/model.js           Schema, defaults, muscles, parsing, record/backup migrations
js/plan.js            Schedule lookup, templates → day, day status, streak, consistency, copy workout
js/stats.js           Epley 1RM, history, records, PR detection, weekly stats, set formatting
js/review.js          Weekly review, sets per muscle, records table rows
js/consistency.js     Planned / done / skipped / extra, adherence, streaks, heatmap states (the one place the definitions live)
js/muscles.js         The 14 muscle groups and the one mapping from library (and v4) muscle names to them
js/library.js         Loads data/exercises.json; name matching, aliases, the exercise catalog and its v4 → v5 build
js/volume.js          Body-map maths: weighted sets per group, windows, targets, status, planned vs done
data/exercises.json   free-exercise-db, trimmed (id, name, muscles, equipment, level, category), precached
js/progression.js     Overload hint rules (+ the reason shown with each) and next-set targets
js/programdata.js     Programs: the week table per lift, and cleaning their stored fields
js/programs.js        Programs: loads, e1RM prefill, Calibrate, "Use this week"
js/follow.js          "Follow this program": which day gets the week, Undo, moving on
js/rest.js            Compound or isolation, rest between sets (by type, heavy sets) and between exercises
js/warmup.js          Warm-up checklist from today's lifts, its state and times on the session, total time, the "require warm-up" lock
js/search.js          Exercise search: synonyms, short forms, typos, words in any order
js/supplement.js      Common gym exercises the library lacks, in the library's format
js/timer.js           Shared rest countdown + stopwatch (timestamp-based), Web Audio beep, sticky bar
js/wakelock.js        Screen Wake Lock with re-acquire on visibility change
js/csv.js             One-row-per-set CSV export (formula-safe)
js/body.js            Bodyweight moving average and change
js/chart.js           Line chart (crosshair, tooltip, end label, table view) and horizontal bars
js/dates.js           Local-date helpers (no UTC conversions)
js/theme.js           Session colours (base, block, tints), theme tokens, appearance (system/light/dark)
js/icons.js           Tabler outline icons as an inline SVG sprite (MIT, icons/TABLER-LICENSE.txt)
js/ui.js, js/pwa.js   DOM helpers, plates, sheets, dialogs, toasts; install prompt, updates, storage
js/views/*.js         calendar, day, picker, planner, timer, progress (+records), bodymap, body, consistency, settings
tests/*.test.js       Unit tests (node --test)
tests/browser/e2e.mjs Browser test over the Chrome DevTools protocol (no dependencies)
```

Routes: `#/cal/2026-11`, `#/day/2026-11-20`, `#/plan`, `#/timer`, `#/progress[/<exercise>]`, `#/progress/~records`, `#/progress/~map`, `#/progress/~body[/<date>]`, `#/progress/~consistency`, `#/settings[/backup|/targets]`. The 1.3 route `#/body` redirects to Progress → Body.

### Data model (schema v11, IndexedDB v2)

| store       | key    | value |
|-------------|--------|-------|
| `sessions`  | `date` | `{ v: 12, date, type, exercises, notes, startedAt, finishedAt, warmup?, createdAt, updatedAt }`. `type` is a session-type **id**, `'Break'` (logged rest) or `null`. A cardio exercise is `{ kind: 'cardio', name, sets: [], cardio: { minutes, distanceKm, speedKmh, incline, kcal, done, timerStartedAt } }` (empty = null). |
| `exercises` | `key`  | the exercise catalog: `{ key, name, libId, primary: [group], secondary: [group], equipment, custom, favourite, needsMuscle }` |
| `body`      | `date` | `{ date, weight (kg) \| null, waist (cm) \| null, neck, shoulders, chest, armL, armR, forearm, hips, thighL, thighR, calf (cm, only those recorded), bodyFat (%, optional), updatedAt }`. Any subset; nothing is required (v8). |
| `meta`      | `key`  | `settings`, `schedule`, `templates`, `skipReasons`, `profile`, `sessionTypes`, `nutrition`, `intake`, `lastExportAt` (and v4's `muscles`, kept but no longer used) |

- **Session exercise:** `{ id, name, target: { sets, repsMin, repsMax } | null, weightStep, restSeconds, hintDismissed, note, sets }`.
- **Set:** `{ weight, reps, done, type: 'warmup' | 'working' | 'failure' }`.
- **`startedAt` / `finishedAt`:** epoch ms of the first tick or the warm-up's Start (today only) and of "Finish workout"; `null` when unknown.
- **`warmup`** (1.17, optional): `{ done, startedAt }`, plus in 1.18 `endedAt` (ms), `manual: true` (times typed in) and `pos` (exercises above the card), each written only when set. Absent until you touch the day's warm-up, so older records and backups need no migration.
- **Order:** the order of `exercises` is the day's order (1.18 lets you change it); a template's list order is its order.
- **`skipReasons`:** `{ 'YYYY-MM-DD': 'Busy' | 'Travel' | 'Tired' | 'Sick' | 'Other' }`. Optional; only used for days that turn out to be skipped. A logged rest day is a session with `type: 'Break'`.
- **Exercise catalog:** one record per name you log; the name itself is never changed. `libId` links it to the library, and `primary`/`secondary` are display groups. `needsMuscle` marks the one-time question.
- **`settings`:**
  - general: `{ weekStartsOn, defaultRestSeconds, weightStep, keepAwake, requireWarmup, weeklyMin }` (`weeklyMin`: sessions per week that make a good week, or `null` to use the plan)
  - body map: `{ muscleTarget: 10, muscleTargets: { Chest: 12, … } }`
  - timer: `{ timerSound, timerVibrate, autoStartRest, timerPreset }`
- **`schedule`:** `[{ from: 'YYYY-MM-DD', days: { mon…sun } }]`. **`templates`:** `{ Push: [{ name, sets, repsMin, repsMax, weightStep, restSeconds } | { name, kind: 'cardio', minutes }], … }` (cardio items from v12; `minutes` is the default time or `null`). A `null` step or rest means "use the setting".
- **`sessionTypes`** (v7): `[{ id, name, short, color: 'red'…'pink' | null, kind: 'lift' | 'cardio' | 'other', builtin, hidden, archived, order }]`.
  - Sessions, the plan (`schedule[].days`) and `templates` all refer to a type by **id**, so renaming or recolouring never rewrites history.
  - The built-in ids are the original names (`'Push'`, `'Full body'`, …), so data from before v7 needed no rewrite. New types get `t-…` ids.
- **`profile`** (v6): `{ name, units: 'kg' | 'lb', goal, experience, split, sessionsPerWeek, heightCm, onboarding: 'pending' | 'done' | 'existing', setupCardDismissed, updatedAt }`. It holds no sex, birth date or medical information.
- **Units:** weights are always stored in kg and lengths in cm. A value typed in lb is stored at 4 decimal places (135 lb → 61.2349 kg), so it reads back exactly. The profile's unit only changes what's shown and typed (`js/units.js`).

Backup file: `{ app, schemaVersion: 9, appVersion, exportedAt, units: 'kg' (stored units), profile, sessionTypes, nutrition, intake, settings, schedule, templates, skipReasons, body, exercises, sessions }`.

### Migrations

- **Records** (run on startup, rewritten in place):
  - v1 → v2 marks existing sets `done` and adds `target`.
  - v2 → v3 adds set `type`, `weightStep`, `restSeconds` and `hintDismissed`.
  - v3 → v4 adds `note: ''` to exercises and `startedAt`/`finishedAt: null` to sessions.
  - **v4 → v5** leaves sessions as they are, apart from the version number. The **exercise catalog** is built on startup (`library.js buildCatalog`):
    - **Matching:** every name in your history and templates is matched to the library, by an alias table for the built-in names, then by normalised name (case, punctuation, plurals, DB/BB/KB).
    - **Your v4 choices:** a muscle tag you set yourself wins for the main muscle; custom names stay custom.
    - **No match:** names nothing recognises get the one-time muscle question.
    - It's idempotent and never renames or drops history.
  - **v5 → v6** leaves sessions as they are, apart from the version number. On the first v6 start, stored data without a profile gets one: `onboarding: 'existing'` if any workout is logged (no first-run flow, just a one-time "Set up your profile" card), otherwise `'pending'` (the flow). Template steps that only repeated the global step become `null`, so they follow the setting that your experience answer now sets. The numbers are the same as before, and steps you chose yourself stay.
  - **v7 → v8:** Body log entries keep their weight and waist exactly; the other measurement sites are new and optional, and weight stops being required.
  - **v8 → v9:** nutrition starts off with no answers, and the intake log starts empty. Nothing else changes.
  - **v6 → v7** leaves sessions as they are, apart from the version number. On the first v7 start, the built-in types become the stored `sessionTypes` list. Every session, plan day and template already holds the right id.
- **Backups:** unversioned and v1 to v6 files (v6 → v7 adds `sessionTypes: null`, meaning the built-ins). A v7 file's own custom types count as known while its sessions, plan and templates are read, so nothing referring to them is dropped. "Replace all" takes the file's types; "Merge" adds the ones you don't have and never changes yours. CSV carries type **names**: they map back to the same ids, and an unknown name becomes a new type.
- **Older backups:** unversioned and v1 to v5 files are upgraded step by step on import (v5 → v6 adds `profile: null` and the same template-step rule; "Replace all" takes a file's profile answers, while this phone keeps its own first-run state) (v4's custom names and muscle tags become catalog records the same way). v3 → v4 also adds `muscles: {}` and `skipReasons: {}`; a v4 file made without them still imports. Merge keeps your own muscle tags and lets the file's skip reasons win on a clash (they're per date, like sessions); Replace takes the file's.
- **To change the schema:** bump `SCHEMA_VERSION`, add `SESSION_MIGRATIONS[n]` and `BACKUP_MIGRATIONS[n]`. If stores change, bump `DB_VERSION` in `js/db.js`.

### Body measurements (1.10)
- **Sites:** neck, shoulders, chest, upper arm (left and right), forearm, waist, hips, thigh (left and right), calf, plus body fat % ("your own estimate").
- **What's tracked:** choose sites in Settings → Profile or on the Body tab. The defaults are chest, waist, hips, upper arm and thigh.
- **Logging:** a Body log entry can hold any subset. Lengths show in cm or inches (profile units) and are stored in cm.
- **Per site:** latest value, the change since the first and since the previous entry, and a trend chart titled with the site's name.
- **Waist-to-height:** shown only when a height is stored (latest waist ÷ height), as a plain number with a "How it's counted" note. Height isn't asked in onboarding or Profile; it comes from the Nutrition setup or a 1.8 profile.
- **Weight:** the bodyweight field starts empty with "Last: …" beside it, so logging only a measurement never logs an old weight again.
- **CSV:** `bodyweight` rows (kg) and `measurement` rows (`site`, `value` in cm or %).

### Updates (1.10)
- **The banner:** a new version installs in the background, then a banner at the top of the page says "Update ready. Tap to refresh". It sits in the page flow, never over content, and it isn't a toast.
- **Your choices:** tap it to update, or dismiss it until Settings → About → Check for updates brings it back. About shows the version.
- **Data is never touched:** updating saves any edit in progress first, then replaces only the app's own file cache (`workout-tracker-*`). IndexedDB and localStorage stay as they are.
- **Tested:** `npm run test:update` bumps the version on a test server and checks the banner, Dismiss, the reload and that every record survives.

### Warm-up (1.17)
- **Where:** the first card on **today's** workout, before any exercise. It isn't shown on planned days or rest days (1.18: it now also shows on cardio-only days, and on an earlier day whose warm-up was used).
- **Content:** a checklist built on the phone from today's exercises, so it works offline: 5 min light cardio, dynamic mobility for the joints that today's lifts work (from each exercise's main muscles in the library), and ramp-up sets of the first lift at 40% × 8 and 60% × 5 of its working weight, rounded to its plate step. With no weight yet (or bodyweight), it says "1–2 light sets" instead.
- **Start and tick:** **Start** starts the workout timer, so the elapsed time and "Workout finished in …" include the warm-up. Ticking the checkbox marks it done (and starts the timer if Start wasn't tapped), folds the card away and scrolls to the first exercise. Unticking is always allowed and never removes a logged set.
- **Not a set:** it never goes into the exercise list, so set counts ("21 of 21"), volume, Records, est. 1RM, the Body map, Consistency and stats don't change. It isn't a separate session either, and it isn't in the CSV.
- **Require warm-up before logging** (Settings → Workout, off by default): today's set controls stay visible but off, with "Finish warm-up first", until the warm-up is ticked. Past days and planned days are never locked. Neither is a workout that already has ticked sets and never had a warm-up (an imported one, or one logged before you switched the setting on).
- **Stored** on that day's session record as `warmup` (see Data model), so it survives a refresh, an app update and a JSON backup and import. The next day has its own workout, so it starts fresh. The data format stays v12: the field is optional.

### Saved rest per exercise (1.19.2)
- **Before 1.19.2:** the rest you picked in an exercise's menu (its rest pill) was stored on that day's exercise only; the next workout started again from the template's rest (empty unless set in the Planner) or the compound/isolation default. The rest between exercises was the one Settings value. +15 on the rest bar changed that countdown only.
- **Now:** the rest you pick is saved for the exercise (its catalog record, the same one that holds its muscles and compound/isolation) and used in every later workout and on every day, past and planned, wherever the exercise appears (template or not). Between sets it replaces the compound/isolation default and gets no extra 0:30 for heavy sets; **Rest before the next exercise** is saved the same way, else Settings (1:30) applies.
- **Which wins:** this workout only (Remember off) → saved for the exercise → a rest the day already had (a template's, or one set on that day before 1.19.2) → the defaults.
- **The editor** (tap the rest pill, or ⋯): **Remember for next time** (on by default; off = this workout only), presets and an **Other (m:ss)** field (0:10 to 15:00) for both rests, and "Saved rest: 2:00 between sets, 1:30 before next exercise" with **Reset to default**.
- **Rest bar:** −15 and +15 change the running countdown only; never saved. On phones narrower than 400 px Skip shows as its icon (labelled "Skip rest").
- **Settings → Rest timer** lists every saved rest and has **Reset all saved rest times** (asks first).
- **Data:** optional `restSeconds` and `restNext` on exercise records (in JSON backups and pre-migration snapshots), and optional `restOnce`, `restNext`, `restNextOnce` on a day's exercise. No schema bump (still v12); older backups import unchanged. There is no exercise rename in the app; the saved rest belongs to the exercise record (its name key).

### Rest by exercise type, rest between exercises, units (1.19)
- **How rest was chosen before:** one global default (90 s), set by the experience answer (New 1:30, 1–3 years 2:00, 3+ years 2:30); each exercise's own rest (the rest pill, also in the Planner) won over it. The Timer tab's presets only ever drove the manual timer.
- **Compound or isolation:** the bundled library has no such field (its entries carry only id, name, muscles, equipment, level and category), so each exercise is worked out in `js/rest.js`: your choice first, then the supplement list's own field, then the movement in the name (curl, raise, extension … = isolation; press, row, squat, pull-up … = compound), then powerlifting/olympic/strongman = compound, then the muscles (3 or more primary and secondary = compound). Change it for any exercise in its ⋯ menu on the Day screen; a custom exercise gets the choice when you create it.
- **Rest between sets:** Compound 2:30, Isolation 1:15, plus 0:30 when the set just done or the next one is heavy (5 reps or fewer). The exercise's own rest wins outright.
- **Rest between exercises:** after an exercise's last set, before the next one: 1:30. No rest after the final set of the workout.
- **Rest bar:** "Rest, set 3 of 4 · Next 20 × 8" between sets; "Next exercise: Lat Pulldown · 40 × 8" between exercises. The line wraps to two on a narrow phone and the page padding follows the bar's height.
- **Settings → Rest timer** edits all four (m:ss or seconds). Experience no longer sets a rest.
- **Units:** its own card near the top of Settings: lifting weights kg or lb, body measurements (and cardio distance) cm or in. In lb the −/+ steppers step by exactly 2.5, 5 or 10 lb, counted in pounds (135 → 140 → 145 lb); a kg step left from before a switch (2.5 kg = 5.51 lb) steps as the nearest natural pound step instead. Display only: everything stays stored in kg and cm.
- **Data:** the new settings (`restCompound`, `restIsolation`, `restHeavyBonus`, `restBetweenExercises`, `lengthUnit`) and an exercise's `mechanic` are optional fields; no data-format change.

### Programs: 4-week Conventional Deadlift progression (1.20)
- **Where:** Planner → **Programs** → "4-week Conventional Deadlift progression", or a Deadlift's ⋯ menu on any day → **4-week progression** (that day is preselected; Back returns to it). Route `#/plan/program/deadlift[/YYYY-MM-DD]`.
- **Inputs:** estimated 1RM (field, −/+ by one plate step, slider), 40–400 kg (shown in kg or lb, stored in kg); back-off **15% drop (Fatigue-managed)** (default) or **10% drop (Heavy focus)**.
- **Prefill:** the best Epley est. 1RM (the same one Records shows) from ticked working sets of Deadlift, Barbell Deadlift or Conventional Deadlift in the last 8 weeks (on or after today − 56 days). If the best is older than that, 90% of it, with the note "Your best was X on <date>. Starting at 90% because it's been a while. Do one set of 3-5 at RPE 7-8 and tap 'Calibrate' to set it from that." Nothing logged: 100 kg, said so. A saved value older than 8 weeks gets a note too; it is never replaced silently.
- **Calibrate:** enter one set's weight and reps (1–12); est. 1RM = weight × (1 + reps ÷ 30) fills the field.
- **Weeks:** 1 Base 1 × 3 at 83% RPE 7.5, back-off 3 × 4 · 2 Build 1 × 2 at 87% RPE 8.0, 3 × 3 · 3 Peak 1 × 1 at 91% RPE 8.5, 3 × 3 · 4 Deload 1 × 2 at 75% RPE 6.0, 2 × 3. Top set = e1RM × percent, back-off = top × (1 − drop), both rounded to the nearest 2.5 kg (or 5 lb). Tonnage = top × reps + back-off × sets × reps (working sets only), with a 4-week total. 160 kg at 15%: 132.5/140/145/120 and 112.5/120/122.5/102.5, 5,210 kg.
- **Screen:** inputs, a bar chart "Weekly top set vs back-off load" (solid vs outlined bars, each with its value, y-axis in your unit, a text alternative), and the "Weekly prescription" table with the same numbers.
- **Use this week** (pick the day under "Use on"): that day's Deadlift gets 1 top set and the back-off sets at those loads, not ticked, labelled **Top set** / **Back-off**, and its note gets "Conventional Deadlift week 1 Base · top set 1 × 3 at 83%, RPE 7.5" (your own note lines stay). A day with nothing saved is built from its weekly plan and template first, as the Day screen does; a Deadlift is added if the day has none. A Deadlift with ticked sets is never overwritten. The sets are ordinary working sets: PRs, Volume PR, the body map and next-set targets count them. Ramp-up sets stay in the warm-up card.
- **After week 4:** a "Cycle done" card re-estimates from your best logged lift (same 8-week rule) and starts a new cycle.
- **Data:** optional `settings.programs = { deadlift: { e1rm (kg), drop, week (last used, 0–4), savedOn } }` (in backups) and an optional set `label` (`top` | `backoff`). No schema bump (still v12); older backups import unchanged. Squat and bench are one entry each in `js/programdata.js` (`LIFTS`).

### 5-day split (1.21)
- **Where:** Planner → Weekly schedule → Start from a split → **5-day split** ("5-day: Legs + Shoulders / Back + Biceps / Chest + Triceps / Legs + Shoulders / Chest + Back + Arms"). Nothing changes until you tap it and confirm.
- **Week:** Mon Legs + Shoulders A, Tue Back + Biceps, Wed Chest + Triceps, Thu Legs + Shoulders B, Fri Chest + Back + Arms; Sat and Sun rest. Monday and Thursday are both legs and shoulders with different templates, so they are two types (A and B).
- **Its own types:** fixed ids (`t-5day-…`), never one of your types reused by name. A name you already use gets " (5-day)" (e.g. "Back + Biceps (5-day)"), so your type and its template stay as they are. Applying it again finds the same types, with their history, slots and your edits; an empty template is filled again. Other lifting types are hidden, as with every preset.
- **Templates:** every exercise is a library entry (`js/types.js` FIVE_DAY); the four the dataset lacks are supplement entries (Pronated Machine Row, Supinated Machine Row, Single-Arm Cable Triceps Pushdown, Single-Arm Cable Overhead Triceps Extension). Treadmill 20 min ends each day. Rest follows the exercise type.
- **Heavy:** an optional `heavy: true` on a template item, shown as a **Heavy** tag on the day's exercise card; the rep range is unchanged. Toggle it per item in the Planner's templates.
- **Item notes:** an optional `note` on an item ("Every set to failure" on push-ups, "Each leg" on the Bulgarian split squat) shows on the day until you write your own note there. Push-ups have no rep range and an optional `bodyweight: true`, so a first time starts at 0 (bodyweight).

### Targets by slot (1.21)
- **Why:** the same exercise can be on a heavy day and a lighter one (Leg Press 3 × 8–10 Heavy on Monday, 4 × 10–12 on Thursday). Before 1.21 every suggestion came from the exercise's latest session of any kind.
- **Slot:** each template item has a `slot` id, copied onto the exercises of a day built from it (also through "Copy to another date"). An item without one gets one worked out from its type and name, the same every time, so old data needs no migration; once saved it stays with the item, through a rename too. An exercise added by hand from another type's template gets no slot.
- **Which last time** (`js/slots.js`), for the "Last …" line, the overload hint, the next-set targets (and the rest bar's "Next …") and the weights a planned day is pre-filled with:
  1. the latest session of the **same slot** (and the same exercise): "Last Mon 16 Nov: …";
  2. else the latest session of the exercise whose working-set reps landed in today's range or **within 2 reps** of it (the middle value of its working sets is compared): "Similar reps, Thu 12 Nov: …";
  3. else an **estimate** from the exercise's latest est. 1RM: e1RM ÷ (1 + (R + 2) ÷ 30), R = the top of today's range (about 2 reps in reserve), rounded to the weight step: "Estimated from your other sets: 160 × 10". The weights stay empty and there is no "+1 rep" hint: it's a suggestion, never shown as something you did. Each working set's target is that weight × R.
  - No rep range (push-ups to failure), or a Deadlift **program week**: the latest session of any kind, as before. A program week's sets and targets stay as the program sets them.
- **Unchanged:** PRs, Volume PRs, the body map, Records and charts stay per exercise across every slot.
- **Volume vs last time** (1.21.1): "Volume +80 kg vs last time" compares with the same slot's last time, else a session at similar reps (within 2 of the range), and otherwise shows no number: never a heavy day against a light one, never an estimate. No rep range: its own slot only. A Volume PR still counts every session of the exercise; with nothing comparable the line shows only the **Volume PR** badge.
- **Data:** optional `slot` and `heavy` on a day's exercise; optional `slot`, `heavy`, `note`, `bodyweight` on a template item (and in saved splits). No schema bump (still v12); older files import with no slots on their days.

### Visual pass (1.25.0)
- **What:** a design pass, no logic, data or feature changes (still schema v12, nothing new saved). The references in `~/Projects/VANE-inspo/` were used for principles only (hierarchy, spacing, card layering, chart style, ring gauges, segmented controls); VANE keeps its navy and indigo, its icons and its layouts.
- **Card levels:** (1) the hero card, one a screen (the Weekly review on the Calendar, the summary on Progress → Charts and on Food): 24 px corners, an indigo-to-navy gradient (`--hero-a` → `--hero-b`) and a soft inner highlight; (2) standard cards: flat, 16 px corners (`--r-card`), a hairline edge; (3) inset tiles a step lighter (`--tile`).
- **Type and spacing:** hero numbers 44 px semibold with tight tracking (`.hero-num`), body 15–17 px, captions 13 px; an 8 px spacing grid.
- **Stat tiles:** an icon chip (`.tile-chip`), the value, a short label and, where there is one, a trend delta (`.delta-chip`: an arrow AND the number, with words for screen readers).
- **Calendar:** today is the strongest pill in This week (the session colour, taller, ringed); the other days step back. The month shows one 8 px dot a day: its colour is the day's type, its shape the state (filled done, ring planned, faded ring missed, a dash for a break or rest); only today shows the type's name, and every day keeps its full description for screen readers (type, state, cardio, weigh-in). The cardio and weigh-in marks are no longer drawn in the cells. One legend line replaces "Key". Workouts (vs the same days last month), Consistency (a ring; points vs last month) and Streak (a flame) sit in one row.
- **Weekly review:** the hero card: This week / Last week; the figure your goal leads with, big (`reviewFocus`), with its delta chip; then tiles for the rest (Sessions as a ring with "3/5" inside, PRs with a trophy chip, Bodyweight as a sparkline of the 7-day average, or a "Weigh in" chip with no weigh-ins); the one-line insight below the stats; PR rows (a trophy chip, the exercise, "41.8 kg est. 1RM", a "+1.3" chip), 3 then "See all". `weeklyReview` gives one PR row per exercise (`prItems`) from the numbers `prsForSession` now keeps beside its lines.
- **Charts:** the area under a line is a soft gradient (an SVG `linearGradient`, its fill set through CSSOM), the grid dashed and faint, the peak labelled when it isn't the latest point (the latest always is), bars with rounded ends, the current week's bar highlighted and the others muted. Progress → Charts: 1W / 1M / 3M / All (a saved 1Y reads as All).
- **Workout:** set rows a little taller with bigger numbers; the current set (the first not done, in the first open exercise, today only) is outlined and lifted, and marked `aria-current="step"`; done sets keep their tint, their target line quieter.
- **Bottom nav:** the same 5 tabs; the active one in a wider pill; the bar semi-opaque with a blur (solid where the browser has no backdrop blur) and a top hairline.
- **Motion:** the hero numbers count up once on their first view in a session (`countUp` in `ui.js`: the moving figure is drawn by CSS from a data attribute, so the element's text is always the real value); cards press in slightly. Nothing moves under reduced motion.

### Food screens (1.24.1)
- **Why:** the 1.23 Food screen put the day's meals three screens down, under Quick add and a long Frequent list; empty meals were dashed boxes; rows ran the amount into the name and had no macros; carbs and fat had no bars or targets; cards, buttons and type varied. 1.24.1 is a layout and polish pass on the same data (no new fields in a backup).
- **Design system** (light and dark, tokens only): spacing 4 / 8 / 12 / 16 / 24; cards 20 px; chips fully round; buttons 14 px with three styles only (primary indigo, secondary surface, ghost text); tabular numbers; type 28/700 screen title, 18/600 section, 15–16 body, 13 caption; Tabler icons at one size. New tokens: `--over` (amber, `#B45309` light / `#F59E0B` dark), `--over-soft`, the section dots `--sec-breakfast`, `--sec-lunch`, `--sec-snacks` (dinner is the indigo accent), `--carbs-tint`, `--fat-tint`, `--protein-band` (`js/theme.js` `FOOD_COLORS`, checked by a test).
- **Food screen**, top to bottom: the title row with back and a ⋯ menu (Copy yesterday and Copy day to… only when they apply, Edit targets); the **summary** (the date pill with arrows, a 12 px ring with rounded ends and what's left in the middle, Eaten / Target / Remaining beside it; over target the ring completes in amber and reads "120 over", neutral words; Target is tappable too; the ring draws in once on arrival, not under reduced motion); the **macro row** (Protein, Carbs, Fat cards, each with its dot, "98 / 155 g" and a bar; protein's low–high range shaded, marked and labelled; protein only shows protein alone); at most one **insight card**; the **meals** in one card (one-line headers: dot, name, kcal on the right, a 44 px +; an empty meal is one quiet "+ Add lunch" row); **This week**; and a **floating +** above the bottom nav (and the rest bar), clear of the safe area, that opens the add sheet with the meal for the time of day. The page leaves room at the bottom so the + never covers the last row, and toasts sit above the + on this screen.
- **Entry rows:** a rounded tile with the food's category glyph (protein, grain, dairy, fruit, veg, drink, snack, dish; the bowl when no word in the name tells; `foodCategory` in `js/foodui.js`, from whole words, two-word names first); the name on up to 2 lines with an ellipsis; "2 egg, 156 kcal" (what one serving is); macro chips "12P 1C 11F" in the macro colours with their letters (never colour alone; under 1 g with one decimal); the kcal in bold on the right; a −/+ stepper in half servings (0.5 to 20) that saves at once and updates every total; "×1.5" as a chip when not 1; ⋯ for Edit, Duplicate (right after it, with Undo), Delete (with Undo) and Move to. The amount is never in the name.
- **Carbs and fat targets:** there are no carbs or fat settings, so they're derived from the calorie target: fat about 25 % of calories, never under 0.6 g per kg of bodyweight (the weight in Settings → Nutrition, else the latest weigh-in), carbs the rest after protein's low end and fat, never below 0. No calorie target: "no target".
- **The insight card** (`foodInsight`, local rules only, today only, one at most): calories over target ("320 kcal over target", with "One day over is normal. The weekly average tells you more than any single day."); otherwise protein behind the pace for the time of day (none expected before 07:00, all of it by 21:00, evenly between; nothing before 11:00; the gap at least 15 g or a fifth of the low end), with your own frequent food or meal whose protein is nearest the gap (at least 8 g; the leaner one on a tie) and "+ Log" (e.g. "About 46 g behind for this time of day. Chicken breast (150 g) adds about 46 g."). × dismisses it for the rest of the day: kept on the phone (`localStorage`, like the appearance setting), never in your data or backups. No medical words.
- **This week:** slimmer bars (14 px at most), today outlined in indigo, the selected day on a light fill, a day over target amber and striped with an outline (not colour alone, and "over target" in its label), the dashed target line behind the bars and inside the plot (the scale reaches past the target and the tallest day, so nothing is cut off) with "Target 2,150" in the heading, and one caption: "Avg 1,248 kcal, 71 g protein, 2 days logged".
- **The add sheet:** a drag handle (a swipe down closes it; so do Escape and Close) and "Add food to [Lunch ▾]" in the title row; the search with an icon, focused; filter chips **All, My foods, Meals, Recent** in one scrolling row (they narrow a search too); **Quick add calories** first (kcal, protein, carbs, fat in a 2 × 2 grid, name optional; the 1.23 "More: name, carbs, fat, meal" link is gone); up to 8 **Frequent** chips of equal height in one sideways row (name and kcal; one tap logs one serving into the sheet's meal, the arrow or a long press picks ½–2); then the rows: tile, name, "1 serving, 250 kcal", macro chips, a small tag (**Mine**, or the pack's name: Indian, Global, Basic) and a + that logs at once; tapping a row opens its amount with a stepper and presets. All also lists your last 5 entries and the food packs to browse. A sticky footer: "3 added, 520 kcal", Undo, Done, and "Save these as a meal" with 2 or more.
- **Progress → Food:** Day (today), Week or Month. Tiles: kcal a day (logged days only), protein, the weekly bodyweight change (only with 3+ weigh-ins this week and the week before) and the days-logged streak (today not logged yet keeps yesterday's run). Week and Month: the four panels on one date axis as before, a day over target amber and striped with "Over target" in the legend and "(over)" in the table. Day: today by meal as a table. The macro split as a donut (share of calories, 4/4/9, whole percents adding to 100) with each part's percent and grams as text beside it; tap a part to read it. Empty states say what to do next.
- **Data:** nothing new is saved: no schema bump (still v12), no new fields. The dismissed insight is on the phone only.

### Food packs (1.24)
- **What:** 972 ready-made foods to search and log in two taps, in three packs: **Indian** (194: 168 home and restaurant dishes plus 26 starter foods), **American and global** (110: 106 dishes plus 4 starter foods) and **Basic ingredients** (668: 643 single foods per 100 g from USDA FoodData Central plus 25 starter foods). Settings → Food log → **Food packs** turns each one on or off (all on by default); a pack turned off leaves search and the Foods tab, and foods already in your foods stay.
- **A catalog, not your data:** the packs are read-only files (`data/foods/indian.json`, `global.json`, `basic.json`, 58 KB together, 22 KB gzipped) loaded when the picker or Settings first needs them (`js/foodpacks.js`), and precached by the service worker, so search works offline and under `/VANE/`. A pack food is copied into your foods (same id, with `pack`) only when you **log** it, **edit** it, **Add to my foods** (the star) or **Hide** it. From then on it's yours: a later version changing the pack never changes your copy or anything you logged (entries are snapshots anyway). JSON backups hold only your own and used foods, never the catalog. **Remove from my foods** drops your copy (the food stays in its pack); **Reset pack foods** puts edited copies back to the pack's numbers and shows hidden ones again (use counts and the last amount stay).
- **Search** (`searchAll`): case, accents and apostrophes ignored; every word you type must start a word of the name, a synonym or the food's extra words (or, from 3 letters, sit inside one: "nut" finds peanuts). Synonyms: roti / chapati / phulka, curd / dahi / yoghurt / yogurt, paneer / cottage cheese, capsicum / bell pepper, brinjal / eggplant / baingan / aubergine, okra / bhindi / lady finger, coriander / cilantro / dhania, maida / all-purpose flour, atta / whole wheat flour, ghee / clarified butter, chickpeas / chole / chana, kidney beans / rajma, lentils / dal, rice / chawal, potato / aloo, spinach / palak, soya chunks / soy nuggets, plus soy / soya, prawn / shrimp, mutton / goat, mince / keema, cauliflower / gobi, peas / matar, semolina / sooji / rava, fenugreek / methi, buttermilk / chaas, omelette / omelet, fries / french fries. **Ranking:** your meals and foods first (best match, then most used, then most recent), then recent entries that are not a saved meal or food, then the packs (best match, the everyday starter foods first, then shorter names). Each group is headed (Yours, Recent, Food packs); 50 rows show, then **Show 50 more**. Searching and drawing the full catalog takes under 50 ms a keystroke with the CPU slowed 4× (the browser suite checks it).
- **Rows:** every row shows kcal, protein, carbs and fat ("180 kcal · P 9 g · C 22 g · F 6.5 g"; a dash for a number you never entered; protein only hides kcal), and pack rows carry the pack's name as a small label (Indian, Global, Basic). The Foods tab lists **Your foods**, then the packs with a filter (All, Indian, Global, Basic).
- **Amounts:** a pack dish comes in portions: **Small, Regular, Large** (0.75, 1 and 1.5 of its unit, numbers given for Regular), and any other amount can be typed. A basic ingredient is per 100 g and starts at its usual amount (160 g of cooked rice, 50 g for an egg), in grams. The last amount you logged is remembered per food (on your copy).
- **Content:** Basic ingredients come from **USDA FoodData Central, SR Legacy (April 2018)**. Its API Guide states that "USDA FoodData Central data are in the public domain and they are not copyrighted", "published under CC0 1.0 Universal (CC0 1.0)", and that "No permission is needed for their use, but we request that users list FoodData Central as the source of the data" (checked on fdc.nal.usda.gov, December 2026). The numbers are USDA's per 100 g (kcal rounded to 1, grams to 0.1; carbs are "by difference", fibre included); the names are shortened, with Indian names in brackets where useful. The dishes are rounded typical values written for VANE, not copied from any database, with no brand names, and marked "approximate, edit to match yours"; their calories match their protein, carbs and fat (4/4/9) within 15%.
- **Credit:** Basic ingredients: U.S. Department of Agriculture, Agricultural Research Service. FoodData Central (SR Legacy, April 2018). fdc.nal.usda.gov. Public domain (CC0 1.0). Shown in Settings → Food log and Settings → About.
- **Rebuilding the packs:** `tools/foodpacks/` holds the lists (`basic.txt`: a name, a pattern for the USDA description and a usual amount per line; `indian.txt` and `global.txt`: the dishes). `node tools/foodpacks/build.mjs --usda <folder of the SR Legacy CSV files> [--csv table.csv]` checks them (unique ids, all four numbers, names that fit, dish numbers adding up) and writes `data/foods/*.json`; `--csv` also writes the whole table for review. The app never runs it and makes no network calls.
- **Data:** optional fields only, no schema bump (still v12). Saved foods gain `pack` (your copy of a pack food); `settings.food.packsOff` lists the packs turned off and is left out when none are. Starter foods gained carbs and fat; a starter food you used in 1.23 shows them while its numbers are unchanged (the saved copy isn't rewritten). Older data and backups read exactly as before.

### Food log (1.23)
1.24.1 laid these screens out again (see Food screens (1.24.1)): Quick add and Frequent moved into the add sheet, copying into the ⋯ menu; the rest of this section still describes what each part does.
- **Why:** adding food took too long (a form with kcal typed every time, meals that started empty, building a meal as a separate chore). 1.23 is a redesign of the same features, not new ones: logging something eaten before is 2 taps; several foods are one sheet, one tap each, then Done; a new food is a name, kcal and protein, and it's saved for next time.
- **Colour** (1.23.1): the food screens use the app's own indigo accent (ring, bars, Add, links), with no hue of their own; the 1.23.0 green is gone. Carbs and fat are amber (`--carbs`) and teal (`--fat`), always beside their label and number: light `#A3650E` / `#137A73`, dark `#D9A04E` / `#4DB8AC`, at least 4.2:1 on every card, page and well surface (`tests/theme.test.js` checks 3:1 or better, and that they're apart from each other and the accent).
- **Food screen** (`#/food/YYYY-MM-DD`), top to bottom:
  - **Header card** (1.23.1: a normal card on the card surface, no coloured block): a neutral date row (arrows and a pill); "1,840 kcal left" (or "320 kcal over", neutral words; past the target the ring turns dashed) with a ring holding the kcal eaten; **Target 2,150, edit** opens a small sheet to set or clear your own target, with "From your profile: 2,670" (blank = the profile's). Protein: "98 of 130–180 g, 32 g to go", the bar marked and **labelled** at the low and high ends ("130", "180"; one label "150–160" when they'd overlap). Carbs and fat (amber and teal dots, each with its label and grams) only when logged. Protein only hides the calories as before.
  - **This week:** 7 days from your week start, each day's kcal as an indigo bar; one dashed target line across the plot only (first bar to last, drawn above the columns) with a small "Target 2,150" label; today underlined; the shown day outlined in indigo with a bold label; days not logged as a short baseline tick; tap a day to go there. "Avg 1,980 kcal, 142 g protein, 5 of 7 days logged" (averages over logged days; "so far" while the week runs), or "Nothing logged yet this week".
  - **Quick add:** kcal, protein and Add, always there; **More** for name, carbs, fat and the meal. Enter adds and keeps the keyboard up. A name saves it to Foods (auto-saved) so next time it's two taps; Undo takes back the entry and the food it made.
  - **Frequent:** your most used foods and meals as big chips (most uses, then most recent). One tap logs one serving (a food at the amount you logged last time); the arrow, or a long press, logs ½, 1, 1½ or 2.
  - **Sections:** Breakfast, Lunch, Snacks, Dinner, each with its subtotal and its own +. The default comes from the time you log (4–11 Breakfast, 11–16 Lunch, 16–19 Snacks, 19–4 Dinner; entries from 1.22 go by the time they were logged); ⋯ → Move to changes it. Empty sections are one "+ Add" line. A meal entry expands to its ingredients; a food entry opens its amount; edit, delete and Undo as before.
  - **Copy yesterday** and **Copy day to…** show only when there's something to copy.
- **The picker** (any +, and the Day card's +): full height, search focused, the section preselected (changeable), tabs **Recent** (what you logged in the last 30 days and meals used lately, once each, newest first), **Meals** and **Foods**. Every row's + logs one serving at once; tapping the row opens its amount (units in half steps, weight foods in grams with ½–2 usual amounts, and a number field), plus Edit / Hide (starter) or Delete (yours), and for meals Change for this time, Edit, Copy and edit, Delete. The sheet stays open with "3 added, 520 kcal, 38 g protein", **Undo** (the last one) and **Done**; with 2 or more added, **Save these as a meal** (name prefilled from the section, "Breakfast", or "Breakfast (2)" if taken). A search that finds nothing offers **Create "paneer tikka"** with kcal and protein and **Save and add** (saved to Foods). The meal editor from 1.22 is still there for building or changing a meal by hand.
- **Starter foods** (`js/starterfoods.js`, 55): rounded typical numbers written for this app, not copied from any database, marked "approximate, edit to match yours". 1.24: they're part of the food packs (each in its pack, first in every list, with carbs and fat added) and are copied into your foods only when used, like every pack food; **Reset pack foods** replaced Reset starter foods. In 1.23 they were laid over your saved foods: editing one saves your copy under the same id (`starter: true`), hiding stores `hidden: true`, and Settings → Food log → **Reset starter foods** puts them back as shipped (your own foods, meals and logged entries stay; how often you used one stays). A fresh install shows them at once; nothing is written until you change or use one.
- **Day card:** two small rings (calories and protein) with their numbers inside, "453 of 2,150 kcal · 27 of 130 g protein", "103 g protein to go", and a + that opens the picker (section from the time). The body opens the Food screen. Nothing logged: "Log your first meal" and up to 3 frequent chips.
- **Progress → Food:** Week (the last 7 days) or Month (the last 30): averages over logged days and "5 of 7 days logged" as tiles; four inline-SVG panels on one date axis (never a dual axis): daily calories as bars with the target as a labelled dashed line and the 7-day average as a line, daily protein as bars with the target range as a labelled band, bodyweight's 7-day average (from the Body log) on its own scale, and a "days logged" dot row (outlined = not logged). Tap a day (or use the arrow keys) to read it in all four; **View as table** lists every day ("Not logged" where nothing was). The Cut check as tiles, and when there isn't enough data it says what it still needs. Nothing logged in the range: a friendly empty state with a link to log today.
- **Accessibility:** 44 px targets (the week strip's day columns are 41 px wide at 320 px, 44 px and up from 360 px), visible focus, numbers always as text beside bars and rings, the meal chooser 2 × 2 on narrow phones instead of scrolling, reduced motion respected (no sheet animation).
- **Data:** optional fields only, no schema bump (still v12). Entries: `section` (`breakfast` | `lunch` | `snacks` | `dinner`; missing = from the time) and `foodId` (the saved or starter food it came from). Saved foods (`foodIngredients`): `starter`, `hidden`, `auto` (saved by logging), `pack` (1.24: your copy of a pack food), `serving` (the usual amount of a g/ml food), `lastQty`, `uses`, `lastUsed`. Weight foods keep numbers per gram as in 1.22. Import cleans every one (wrong types dropped, `starter` only on a real starter id, no `__proto__` food links); 1.22 data and files read exactly as before.

**Starter foods** (approximate; per unit, or per 100 g / 100 ml with the usual amount; 1.24 adds carbs, fat and the pack):

| Food | Amount | kcal | Protein g | Carbs g | Fat g | Pack |
|---|---|---|---|---|---|---|
| Egg (boiled) | 1 egg | 78 | 6 | 0.6 | 5.3 | Basic ingredients |
| Egg white | 1 egg white | 17 | 3.5 | 0.2 | 0.1 | Basic ingredients |
| Omelette (2 eggs) | 1 omelette | 190 | 13 | 1.5 | 14.5 | American and global |
| Roti | 1 roti | 110 | 3 | 18 | 3 | Indian |
| Paratha (plain) | 1 paratha | 260 | 5 | 33 | 12 | Indian |
| Aloo paratha | 1 paratha | 300 | 6 | 40 | 13 | Indian |
| Cooked rice | 1 katori | 195 | 4 | 43 | 0.4 | Indian |
| Brown rice (cooked) | 1 katori | 165 | 4 | 34 | 1.3 | Indian |
| Dal | 1 katori | 150 | 8 | 20 | 4.5 | Indian |
| Rajma | 1 katori | 200 | 9 | 28 | 6 | Indian |
| Chole | 1 katori | 230 | 10 | 30 | 8 | Indian |
| Sambar | 1 katori | 110 | 5 | 15 | 3.5 | Indian |
| Khichdi | 1 katori | 200 | 7 | 32 | 5 | Indian |
| Vegetable sabzi (dry) | 1 katori | 150 | 3 | 14 | 9.5 | Indian |
| Palak paneer | 1 katori | 250 | 12 | 9 | 19 | Indian |
| Chicken curry | 1 katori | 240 | 20 | 8 | 14.5 | Indian |
| Idli | 1 idli | 40 | 2 | 8 | 0.2 | Indian |
| Plain dosa | 1 dosa | 135 | 3 | 20 | 5 | Indian |
| Masala dosa | 1 dosa | 300 | 6 | 42 | 12 | Indian |
| Poha | 1 plate | 250 | 5 | 40 | 8 | Indian |
| Upma | 1 plate | 250 | 6 | 36 | 9 | Indian |
| Moong dal chilla | 1 chilla | 120 | 7 | 15 | 3.5 | Indian |
| Moong sprouts | 1 katori | 80 | 6 | 13 | 0.4 | Indian |
| Green salad | 1 bowl | 30 | 1 | 6 | 0.2 | American and global |
| Bread (white) | 1 slice | 70 | 2.5 | 13 | 0.9 | Basic ingredients |
| Bread (brown) | 1 slice | 70 | 3 | 12 | 1 | Basic ingredients |
| Boiled potato | 1 potato | 130 | 3 | 30 | 0.2 | Basic ingredients |
| Sweet potato (boiled) | 1 sweet potato | 100 | 2 | 23 | 0.2 | Basic ingredients |
| Banana | 1 banana | 105 | 1 | 27 | 0.4 | Basic ingredients |
| Apple | 1 apple | 95 | 0.5 | 25 | 0.3 | Basic ingredients |
| Orange | 1 orange | 60 | 1 | 15 | 0.2 | Basic ingredients |
| Mango (sliced) | 1 cup | 100 | 1.5 | 25 | 0.6 | Basic ingredients |
| Peanut butter | 1 tbsp | 95 | 4 | 3.5 | 8 | Basic ingredients |
| Ghee | 1 tsp | 45 | 0 | 0 | 5 | Basic ingredients |
| Cooking oil | 1 tsp | 40 | 0 | 0 | 4.5 | Basic ingredients |
| Sugar | 1 tsp | 16 | 0 | 4 | 0 | Basic ingredients |
| Tea with milk and sugar | 1 cup | 70 | 2 | 10 | 2.3 | Indian |
| Buttermilk (chaas) | 1 glass | 50 | 3 | 5 | 2 | Indian |
| Protein bar | 1 bar | 200 | 20 | 18 | 6 | American and global |
| Whey protein | 1 scoop | 120 | 24 | 3 | 1.5 | American and global |
| Samosa | 1 samosa | 260 | 4 | 30 | 14 | Indian |
| Chicken biryani | 1 plate | 500 | 25 | 60 | 17 | Indian |
| Paneer | per 100 g (usual 100 g) | 265 | 18 | 1.2 | 20.8 | Basic ingredients |
| Tofu (firm) | per 100 g (usual 100 g) | 145 | 16 | 2.8 | 8.7 | Basic ingredients |
| Soya chunks (dry) | per 100 g (usual 30 g) | 345 | 52 | 33 | 0.5 | Basic ingredients |
| Chicken breast (cooked) | per 100 g (usual 100 g) | 165 | 31 | 0 | 3.6 | Basic ingredients |
| Fish (cooked) | per 100 g (usual 100 g) | 130 | 23 | 0 | 4 | Basic ingredients |
| Curd (dahi) | per 100 g (usual 100 g) | 60 | 3.5 | 4.7 | 3.3 | Basic ingredients |
| Greek yogurt (plain) | per 100 g (usual 100 g) | 75 | 10 | 3.6 | 2 | Basic ingredients |
| Milk (toned) | per 100 ml (usual 250 ml) | 58 | 3.1 | 4.7 | 3 | Basic ingredients |
| Oats (dry) | per 100 g (usual 40 g) | 380 | 13 | 67.7 | 6.5 | Basic ingredients |
| Peanuts (roasted) | per 100 g (usual 30 g) | 585 | 24 | 21.5 | 49.7 | Basic ingredients |
| Almonds | per 100 g (usual 20 g) | 580 | 21 | 21.6 | 49.9 | Basic ingredients |
| Roasted chana | per 100 g (usual 30 g) | 370 | 20 | 58 | 5.5 | Indian |
| Makhana (roasted) | per 100 g (usual 30 g) | 350 | 10 | 77 | 0.1 | Indian |

### Food log (1.22)
- **Off by default.** Settings → **Food log**: the switch (nothing food-related shows until it's on; switching off hides it all and deletes nothing), **Protein only** (hides every calorie number and asks for protein instead), optional target overrides, and **Export food as CSV**. No new tab: the Day screen gets a **Food** card ("1,420 / 2,150 kcal, protein 98 / 140 g") that opens the Food screen for that date (`#/food/YYYY-MM-DD`), and Progress gets a **Food** view (`#/progress/~food`).
- **Targets** reuse the app's own estimate (Settings → Nutrition, when it's on and set up): calories, and protein as its range (low–high g/kg). Overrides in Settings → Food log win; blank uses the estimate. The protein bar's track runs to the high end with the low end (the target) and the high end marked; the percent and "Protein left: 42 g" are measured against the low end. With no estimate and no override there are totals but no targets. Under-18s get no targets (as with Nutrition). A calorie target below the estimated BMR, or under 1,200 kcal, gets a gentle note; nothing ever suggests going lower. Bars always come with the numbers as text; the colours are the app's neutral accent, never red.
- **Food screen:** previous / next day and a date picker, totals, **Add**, the day's entries, **Copy yesterday**, **Copy this day to…**, and your saved meals and ingredients with one search box.
- **Add:** name (optional, 60 characters), calories (required; in Protein only, protein is), protein, and carbs and fat under "More", servings 0.5, 1, 1.5, 2 or any other amount, and **Save as a meal**. Decimal keypad, Enter adds. Calories left blank with macros given are worked out as 4 / 4 / 9 kcal per g and marked **calculated**. Limits: 0–5,000 kcal and 0–500 g of each macro per entry (per serving), servings above 0 up to 20; anything else is refused with a message.
- **Entries:** tap to edit (a meal entry opens its ingredient lines), ⋯ → Delete with **Undo**. A meal entry expands to show its ingredient lines.
- **Saved meals:** a title and up to 30 ingredients, each with a name, quantity, optional unit ("egg", "roti", "100 g", "scoop") and its calories and protein for that quantity (carbs and fat optional). The total is the sum and follows every change; a new quantity scales that line's numbers. A meal with no ingredients has its own numbers. Sorted by most used, then most recent. One tap logs 1 serving; ⋯ logs 0.5, 1.5, 2 or another amount, **Change for this time, then log** (for example without the rice; the saved meal stays as it is), Edit, Copy and edit, Delete (with Undo).
- **Saved ingredients:** per one unit ("1 egg = 78 kcal, 6 g protein", kept to 3 decimals so per-gram foods stay right). **Save to ingredients** on any ingredient line divides by its quantity; adding a saved one to a meal only asks for the quantity. One tap logs one unit; ⋯ logs an amount, edits, copies or deletes.
- **Snapshots:** a logged entry copies its title and ingredient lines, so editing or deleting a saved meal or ingredient never changes what you logged.
- **Progress → Food:** this week's average calories and protein over **logged days only** ("5 of 7 days logged"; this week counts the days so far), from your week start, and the last 4 weeks as a table; daily calorie and protein bars for the last 4 weeks with the target as a dashed line, each with View as table; **Bodyweight** from the Body log (the app's existing weigh-ins): weigh-ins with the 7-day average line, and the weekly change of that average only with at least 3 weigh-ins in the week and 3 the week before; the **Cut check** ("Bodyweight −1.4 kg, strength +2%", labelled "A guide"): the change in the 7-day-average bodyweight over 4 weeks (3+ weigh-ins at each end), next to the change in best est. 1RM, latest 2 weeks against the 2 before, for your 3 most-logged compound lifts that you've trained in those 4 weeks.
- **Data:** optional, in IndexedDB meta: `foodLog` (`{ date: [entry] }`, at most 100 a day), `meals` (up to 500), `foodIngredients` (up to 1,000) and `settings.food` (`enabled`, `proteinOnly`, `kcal`, `protein`). All in the JSON backup; "Replace all" takes the file's, merging adds the file's entries, meals and ingredients you don't have. Import cleans every field (text to 60 characters with control characters removed, numbers in range or empty, valid dates and ids, no `__proto__` keys) and refuses a file with more than 5,000 days of food. The update check before a data migration counts food entries, meals and ingredients, and the pre-update snapshot (and its export) carries them. No schema bump (still v12); older files import with no food. **Food CSV:** date, name, servings, kcal, kcal calculated, protein, carbs, fat (totals × servings), saved meal, and ingredients as text. The older Settings → Nutrition daily totals log is separate and unchanged.

### Dumbbells (1.21.1)
- **Per dumbbell:** an exercise whose equipment is dumbbell (from the library, or your own exercise's equipment) shows "kg each" / "lb each" under the weight, and screen readers hear "weight in kg per dumbbell". Logged weights, PRs, est. 1RM, the overload hint and next-set targets always use that per-dumbbell weight.
- **Count both dumbbells in volume:** a switch in a dumbbell exercise's ⋯ menu (not shown for other equipment). On: only that exercise's volume totals count weight × 2: the volume line, the workout summary's and the week's volume, the weekly review, Progress → Volume and the best-volume record. Stored weights, PRs, est. 1RM, targets and hints don't change; the Volume PR rule compares totals made the same way, so it gives the same answer.
- **Default** (`js/dumbbell.js`): on when the exercise's name (or its library entry's name) has one of *press, dumbbell bench, curl(s), hammer, lateral raise(s), laterals, fly / flye / flyes / flies, lunge(s), split squat(s), deadlift(s), RDL, Romanian, shrug(s)* and none of *one-arm / one arm, single, one-leg, concentration, goblet, pullover(s), kickback(s), wrist, triceps press*. So on for DB bench, incline and shoulder presses, Arnold press, curls and hammer curls, lateral raises, flyes (reverse flyes too), DB lunges and split squats (Bulgarian too), the stiff-legged DB deadlift (DB RDL) and DB shrugs; off for the goblet squat, one-arm rows and presses, pullovers, concentration and one-arm preacher curls, kickbacks, wrist curls, the seated triceps press, and anything not named above (e.g. Dumbbell Squat, Bent Over Two-Dumbbell Row, front raises, triceps extensions): switch those on yourself.
- **Data:** an optional `bothDumbbells: true | false` on the exercise's catalog record, only once you change it (absent = the default). In backups; no schema bump (still v12); older files import with the defaults.

### Cardio-only days (1.21)
- **Finish workout** is allowed with one ticked set or one finished cardio entry (Done needs its time). A template's default time is not a workout until it's Done; the warm-up alone isn't either. Nothing done: "Nothing done yet. Tick a set or mark a cardio entry Done."
- **Add cardio:** on any day, from the day's list (next to Add exercise), a Break day, a logged rest day or a day with nothing planned: pick Treadmill, Walking, Running (outdoors: time, distance optional), Jogging, Cycling, Rowing, Stairs or Other cardio. A rest or empty day becomes a **Cardio** day; a training day keeps its type.
- **Clock:** ticking a cardio entry Done on today starts the workout clock, from when it began (now minus its time), and so does its Start timer.
- **Counts:** a finished cardio-only day is done on the calendar and the week strip, counts for the streak, consistency, the weekly review and Settings → Stats, and adds its minutes (and distance) to the cardio totals. It adds nothing to volume, PRs or the body map.
- **Summary:** a day with only cardio done shows Duration, Cardio (minutes) and Distance (when entered), not sets or volume; the header reads "1 of 1 cardio".

### Follow this program (1.20.1)
- **Where:** the switch **Follow this program** on the program screen; **Stop following** (or the switch) ends it, with an Undo for a few seconds. The Planner's Programs card shows the status.
- **Starting:** always Week 1, with the e1RM and drop on the screen. An e1RM older than 8 weeks, or the 100 kg default with nothing logged, is never used silently: a sheet asks you to **Calibrate first** or to start with it anyway.
- **Which day:** the earliest day from today on with a Deadlift (Deadlift, Barbell Deadlift or Conventional Deadlift), no ticked Deadlift sets and not finished. One day only. If you remove or move the Deadlift, change the plan or a template, or add an earlier one, the week goes to the new next day and the old one gets its own sets back. Past days are never changed.
- **What:** exactly what "Use this week" writes (top set, back-off sets, the RPE note). It runs when a screen opens (so also when the app or a day opens) and when a day's exercises change. A day that's only in the weekly plan is filled in when you open it and saved when you change something, like the rest of its template.
- **Once:** sets you change are never overwritten. Sets still exactly as the program wrote them follow a new e1RM, drop or unit.
- **On the card:** "Week 2 applied from your program." with **Undo** (your sets from before; the week moves to the next Deadlift day, and that day is left alone from then on). No Undo once a set is ticked. The "Aim for +1 rep" suggestion and last time's targets are hidden; the targets and the rest bar show the program's loads. Your rest times stay. The "+1 rep" line is also hidden after "Use this week" by hand.
- **Moving on:** a week is done when its top set is ticked on a finished workout or on a past day; back-off sets are optional. Finished without the top set, or missed: the same week again. Unticked again on the same day: the week is open again. After Week 4: **Cycle done**, following stops, and "Re-estimate and start a new cycle" follows the new cycle from Week 1.
- **Controls:** **Repeat this week** (after its next workout it stays on the same week once; tap again to cancel), **Skip to next week**, **Go back a week**, **Stop following**. While following, "Use this week" is hidden, so a week can't be on two days.
- **Data:** optional fields in `settings.programs.deadlift`: `following`, `current` (week), `appliedOn` (date), `done` (`[{ week, on, run }]`), `repeat`, `run` (a number that tells this run of the program from an earlier one). An exercise the program filled has an optional `program`: `{ lift, week, run, top: [kg, reps], back: [kg, reps, sets], before: { sets, note } }`, or `{ lift, week, run, off: true }` once undone. All in backups; no schema bump (still v12); older files import unchanged.

### Warm-up: simpler, no clock times (1.19.1)
- **Every day** (today, past and planned) shows one **Start** button. Start runs the warm-up; the tick ends it. The card shows "In progress" and the live "Running 2:13" while it runs, and "Done, 12 min" once ticked. No start or end clock time is shown anywhere.
- **No times to type:** the Warm-up times editor (Start and End fields, Save times, "Add warm-up times", ⋯ → Edit start and end times) is gone. To record a warm-up done earlier or on another day, press Start, then tick.
- **The workout clock** still starts with Start (today only; another day never gets today's clock) and runs until Finish. A tick without Start marks it done without inventing times (today it starts the workout clock, as a ticked set would).
- **Old data:** start and end times typed in 1.18 still load as stored, still count toward the length and the workout total, are never shown as clock times, and survive an untick and tick. No data-format change (still v12).
- Still not a set, PR, volume or session.

### Warm-up: one Start button, the tick ends it (1.18.1, simplified in 1.19.1)
- **Where:** every day that has a workout: past, today and planned. A rest day only when it has exercises or cardio.
- **Today, not started:** one **Start warm-up** button and the tick. No End or Skip button. (1.19.1: just **Start**, on every day.)
- **Start** records the warm-up start and starts the workout clock (the header clock appears); the card counts up ("Running 2:13").
- **The tick while it runs** ends it: the end time and length show, and the screen scrolls to the first exercise. The workout clock keeps running through the lifts until Finish, so the total always includes the warm-up.
- **The tick without Start** (until 1.19.1) opened the times editor (End = now, Start = the workout start, or 5 minutes earlier) rather than stamping Start = End = now. Saved times are tappable to edit; an earlier start moves the workout start and total earlier (a later one never cuts off a set ticked before it).
- **Any other day** (until 1.19.1): **Add warm-up times** and the tick both opened the same editor for that date (Start = the workout's start that day or 07:00, End = Start + 5 min). Only today runs the live clock.
- **Never started:** the workout clock starts at the first ticked set, as before. "Require warm-up before logging" keeps its rules (today only).
- Still not a set, PR, volume or session, and out of Records, Consistency and stats. No data-format change.

### Warm-up times, reorder, search, Volume PRs, targets (1.18, data format still v12)
- **Why the warm-up didn't show (1.17):** the live site never got 1.17.0: its deploy failed in CI (headless Chrome took longer than the browser tests' 15 s to start), so phones stayed on 1.16. The CI browser tests now wait 45 s and print Chrome's own error. In 1.17 the card was also hidden on today's cardio-only days and on a workout with no exercises yet; it now shows on every training day today, with a cardio version of the checklist (easy pace, hips/knees/ankles, build up gradually) when there are no lifts.
- **Warm-up times** (the display and the editor were removed in 1.19.1): Start sets the start time, ticking sets the end; both show as hh:mm with the length ("12 min"). Tap either (or ⋯ → Edit start and end times) to type them, also after the fact; an end time marks it done. The workout's total runs from the warm-up start to Finish, warm-up included (1.18.1: an earlier typed start moves it earlier; a later one never cuts off a ticked set). An earlier day keeps its card once its warm-up was used, so the times stay editable there; ticking on an earlier day never stamps today's clock on it.
- **Reorder:** drag a card by its grip (the page scrolls near the edges), or focus the grip and press ↑/↓, or ⋯ → Move up / Move down. It changes that day only and is saved in the workout record, so it survives a refresh and a backup. The warm-up and cardio cards move the same way. "Save this order to the [type] template" reorders the template's own items into the day's order (in the slots they already hold); nothing is added or removed, and exercises not in the template are named in the toast. The warm-up's place isn't part of a template: each new day starts with it first.
- **Volume PR:** an exercise's total volume in a session (weight × reps over ticked working sets; warm-up sets and cardio never count) beats every earlier session of it, on the same or fewer working sets than the record session. It has its own outlined "Volume PR" badge, beside the existing set-level PRs (unchanged, and still what the "N PR" count shows). The card says "Volume +40 kg vs last time" once it's ahead (or when the exercise is done). Records show the best volume; the Progress chart marks Volume PRs on the Volume metric and in the history list.
- **Next-set targets:** each working set is compared with the same set last time (extra sets use the last one), using the overload rules below: all sets at the top of the range → + step at the bottom of the range; most sets short → − step; otherwise one more rep, up to the top. After you tick a set short of its target, the next one keeps that weight and aims for at least those reps. Ticked sets show "Target hit" or "Target was …". They're suggestions only and never change what you type.
- **Data:** no new data format or migration. Every new field is optional and only written when it has a value.

### Cardio in templates (1.16, data format v12)
- **Templates:** a session type's template (Planner → Templates) can hold cardio exercises from the same Cardio group, anywhere in the order: Treadmill first as a warm-up, or last. Each has an optional **default time**, and no sets, reps, rest or muscle. The Cardio type has a template too (Treadmill to start), and saved splits keep cardio items with the rest of their templates.
- **On the day:** a planned day opens with the template in order, cardio included, with Time pre-filled from the default. It isn't Done, and nothing is saved until you change something or tap Done.
- **Migration (v11 → v12):** the old **Default treadmill minutes** setting (before 1.14 it pre-filled the Treadmill chip on every training day, 20 by default) becomes a **Treadmill** item with that time at the end of every lifting template, on the Cardio type's Treadmill, and in saved splits' templates. If the setting was 0 (off), nothing is added. On a phone already on 1.15, where the setting is no longer in the settings, the snapshot taken before 1.15 supplies it. The migration check also makes sure no template loses an exercise.
- **Rest timer:** the rest bar no longer starts after the set that completes the workout, and a rest still running from the set before stops.

### Install and data safety (1.15)
- **Install:**
  - **Android/Chromium:** the browser's `beforeinstallprompt` is kept for an **Install VANE** button in Settings → App (above About) and a one-time, dismissible Calendar card.
  - **iPhone/iPad Safari** (which has no prompt): **Add to your home screen** opens the three steps (Share → Add to Home Screen → Add), with a note that it must be Safari.
  - **Elsewhere:** other iOS browsers can't install a web app, so nothing is offered. Once installed (or running standalone) Settings shows a quiet **Installed**.
  - **No nagging:** dismissing the Calendar card is remembered.
- **Updates never touch your data:** an update only replaces this app's own file caches (`workout-tracker-*`), never IndexedDB, localStorage or anyone else's caches on the same origin. In-flight edits are saved first, and the reload returns to the same screen.
- **Updates that change the data format:** the "Update ready" banner says **Export a backup before updating**, with an Export button. It asks the waiting version which format it brings; `SCHEMA` in `sw.js` matches `SCHEMA_VERSION`, and a test checks.
- **Migrations are snapshot-first and all-or-nothing** (`js/migrate.js`):
  1. **Snapshot:** before stored data is migrated, every store is copied into a `snapshots` store (IndexedDB v3). The last 2 are kept.
  2. **Migrate and check:** the migration runs in memory, then a check compares workouts, sets, session types, saved splits and Body log entries.
  3. **Write once:** only then is everything written in one transaction, with a `schemaVersion` marker.
  4. **If the check fails:** nothing is written. The app shows **VANE couldn't update your data**, with an Export button for the snapshot (an importable backup) and Try again.
- **Data from a newer version** (a stale cached copy of the app): nothing is read-modify-written. The app shows **Update VANE to open this data** and starts the update.
- **Storage:** VANE asks the browser to persist storage at first launch and after install. Settings → Backup shows **Storage protected: Yes / Not guaranteed** with a short explanation, plus the date of the last backup; the Calendar reminds you weekly.
- **Tests:**
  - `tests/migrate.test.js` upgrades realistic stored data from every format v1–v10 and deep-compares it, rolls back an interrupted migration, and round-trips export → import.
  - `npm run test:datasafety` covers real IndexedDB: snapshot, rollback, newer data and the 2-snapshot limit.
  - `npm run test:update` covers a data-changing update with a workout in progress and other sites' storage untouched.
  - `npm run test:install` covers every install state at 320/360/412 px in light and dark.

### Cardio (1.14)
- **Adding:** Add exercise has a **Cardio** group: Treadmill, Walking, Running, Jogging, Cycling, Rowing, Stairs and Other cardio. A cardio exercise can go on any day and is one entry, with no sets, kg or reps.
- **The card:**
  - **Time** (minutes) is the only thing **Done** needs. A Start/Stop timer can fill it in.
  - **Optional fields:** Distance (km or mi, per profile), Avg speed (km/h or mph), Incline % and Calories. Empty stays empty, never 0.
  - **Calculation:** with Time plus Distance or Speed, the other is worked out live and marked "calculated". It's shown, never stored. With only Time, Distance and Speed stay blank.
- **Part of the day:** a day with cardio is still one session, and cardio shows as a small badge on the day and on its calendar cell. A Cardio-type day opens with its template (Treadmill to start).
- **Totals:** weekly cardio minutes (finished entries) appear in Settings → Stats and in the Calendar's "This week". Distance totals count only entries that have a distance.
- **History:** Progress → Charts → Cardio has one history per activity. Time is always shown; Distance and Speed appear only when entries have them.
- **Backups:** JSON and CSV (`cardio` rows: minutes, distance km, speed km/h, incline %, calories) keep empty values empty.
- **Migration (v10 → v11):** a workout's old treadmill minutes became a Treadmill entry in that workout, marked done if the workout was done. The old "Default treadmill minutes" setting (which pre-filled 20 minutes on every workout) is gone.

### Saved splits (1.12)
- **Saving:** Planner → **Save as my split** names a snapshot of the current week: the 7 days, the session types it uses (name, short label, colour) and their templates (exercises, sets, rep ranges, rest and step).
- **Where they appear:** under "Start from a split", marked **Yours**, next to the presets. Each one can be applied, renamed, duplicated, updated ("Save the current week into this split") or deleted. You can keep up to 10.
- **Applying:** a confirm sheet says exactly what changes first. Your week is replaced from today, and the split's types and templates are restored exactly as saved: a type renamed, archived or deleted since comes back, and the sheet says which. Other lifting types are hidden, not deleted. Logged workouts and past days never change.
- **Elsewhere:** saved splits are in JSON export and import (schema v10), and in onboarding's split list when any exist.

### Security (1.13)
See [SECURITY.md](SECURITY.md) for the threat model, the CSP and its meta-tag limits, and the shared-origin caveat for `<username>.github.io`.
- **In short:** everything you type or import is rendered as text, and imports are size-, depth- and count-capped with prototype keys refused. Deep links go through an allow-list (`js/routes.js`). The strict CSP allows no inline script, no eval and no other hosts.
- **Service worker:** it handles same-origin GET requests inside its own path only.
- **CI:** the actions are pinned to commit SHAs, with least-privilege permissions and Dependabot.
- **Tests:** `npm run test:security` exercises all of this in a real browser.

### Recomp and nutrition (1.11)
- **Recomp goal:** "Recomp (lose fat, build muscle)" is a goal in onboarding and Profile. Its hints and weekly review judge waist, strength and the weight trend together; the review leads with waist.
- **Nutrition is opt-in:** Settings → Nutrition is off by default and also offered as a card on the Body tab. Every answer is optional and stays on the phone: sex (Male / Female / Prefer not to say), birth year, height, current weight (pre-filled from the Body log) and activity.
- **Adults only:** never shown or switched on under 18. With only a birth year, it assumes the youngest possible age.
- **Calculation** (`js/nutrition.js`):
  - Mifflin-St Jeor BMR (+5 male, −161 female, −78 "Prefer not to say", shown with a range spanning both) × activity factor (1.2, 1.375, 1.55 or 1.725).
  - Goal adjustment: Lose fat −10 to −25 % (−20 % default), Build muscle +5 to +10 %, Recomp 0 to −5 %, otherwise maintenance.
  - Limits: a loss is capped at about 1 % of bodyweight a week, with floors of 1,500 / 1,200 / 1,350 kcal.
  - Protein: 1.6–2.2 g/kg (1.8 by default); Lose fat and Recomp 2.0–2.2.
- **What you see:** an estimate with its ranges, a "How it's counted" sheet, a doctor note, a switch to hide all numbers, a prompt when Body log weight moves more than 2 kg, and an optional manual daily log (calories and protein totals) with progress bars.

### Exercise display names (1.9.1)

Library names can be long ("Barbell Bench Press - Medium Grip"), so the app shows a short form ("Bench Press") everywhere: the Day screen, Planner, Progress, Records, the body map and the weekly review. The picker shows the short name with the full library name on a detail line, and search matches either.
- **Which names change:** only names spelled exactly as in the library. Names you typed yourself are shown as you typed them, and stored names never change. The full name stays as a tooltip, and CSV and JSON keep full names.
- **How:** a curated list (`DISPLAY_NAMES` in `js/library.js`) plus a generic clean-up (drop " - variant" and "(…)", Dumbbell → DB).
- **Ambiguity:** a short name is used only when it's unambiguous. If two library entries would share it, or it matches a name you log yourself, the full name shows instead.

### Session types (1.9)

- **Planner → Session types:**
  - **Add or Edit:** name, short label (≤ 6 characters, for calendar cells), colour, and Hide.
  - **Delete:** a type with history (logged days or past plan days) is **archived** instead. It leaves the pickers and your plan from today, while past days keep its name and colour. A type without history is removed with its template.
  - **Templates:** each lifting type's template is edited in the Templates card, with exercises from the library and sets × rep range.
- **Presets** (Planner and onboarding): Push/Pull/Legs, Upper/Lower, Full body, **Bro split** (Chest + Triceps, Back + Biceps, Legs, Shoulders, Arms; Mon–Fri) and **Arnold split** (Chest + Back, Shoulders + Arms, Legs; 6 days).
  - **Applying one:** it reuses a type of the same name, creates the rest with starter templates, puts the preset's types first, and fills the week from today.
  - **Other types:** the remaining lifting types are hidden (their history stays). Cardio and Other are left alone.
- **Colours:** 8 slots (Red, Blue, Gold, Green, Violet, Orange, Cyan, Pink), validated with the dataviz `validate_palette.js` against the light (#FFFFFF) and dark (#1B2040) cards.
  - **Validator result:** lightness, chroma, contrast and normal-vision separation pass. Pink↔Cyan is a CVD WARN (7.8), which is allowed with a second cue.
  - **Assignment:** a new type takes the next colour no visible type uses. Beyond 8 it gets a neutral grey.
  - **Second cue:** every plate, pill and Consistency row shows the type's name or short label, so colour is never the only cue.
  - **Hidden types:** they keep their colour for their own history, so a reused colour can appear on old days next to a different label.

### Profile: what each answer changes

| answer | changes | from |
|---|---|---|
| Name | "Hi, Sam" on the Calendar | now |
| Units (kg / lb) | every weight and length shown or typed; the −/+ step converts (2.5 kg ↔ 5 lb, 1 kg ↔ 2.5 lb, 5 kg ↔ 10 lb) | now (data stays kg/cm) |
| Goal | a goal sentence after each overload hint; which figure leads the weekly review, plus a one-line headline | now |
| Experience | default step: New 2.5 kg / 5 lb, 1–3 years 2.5 kg / 5 lb, 3+ years 1 kg / 2.5 lb (1.19: no longer the rest; that goes by exercise type) | now (per-exercise values still win) |
| Split + sessions | fills the weekly plan from today from the existing templates (PPL, Upper/Lower or Full body, spread across the week); Custom leaves the plan alone and opens the Planner | today on; past days keep their plan |
| Sessions per week | the good-week minimum on Consistency (also editable there and in Settings) | now |
| Bodyweight / waist | the first Body log entry, dated today | once |
| Height | no longer asked (1.9.1); a value stored by 1.8 is kept in the profile and in backups | – |

The first-run flow (`#/welcome/1…5`) shows on a new install (and after "Erase all data") until it's finished or skipped through. Next saves that screen's answer; Skip moves on without saving it. Everything stays on the device, and nothing is sent anywhere (the browser test checks that no request leaves the app).

### Overload hint rules

In `js/progression.js`, comparing last session's ticked working sets with the rep range:

1. **All sets at the top of the range** → "Try +step kg" at the bottom of the range.
2. **2+ sets below the bottom** → "Repeat X kg", or "Drop to X − step" when ≥ 75% missed.
3. **Otherwise** → "Aim for +1 rep" at the same weight.

Each hint carries a `reason` listing last time's reps ("Last time: 8, 7, 7 reps.").

Since 1.21 "last session" is the one Targets by slot (1.21) picks: the same template slot first, so a heavy day's hint never moves because of a light day.

### Design

- **Direction.** Friendly, rounded cards with a bold, session-coloured header and big numerals. Icons on every nav item, action and category.
- **Themes.** Light (page `#F4F5FA`, cards `#FFFFFF`, text `#1E2140` / `#5F6485`, inputs `#F0F1F7`) and dark (page `#0A0C1C` since 1.23.1, a little darker than `#0F1226` so cards stand out more, cards `#1B2040`, rows `#232A55`, text `#F2F3FA` / `#A3A9D0`). Settings → Appearance: System, Light or Dark.
  - The choice is saved on the device (`localStorage`) and in settings (so it's in backups).
  - A small inline script in `index.html` applies it before the stylesheet renders, so there's no flash.
  - It keeps the `theme-color` tags in sync with the active theme.
- **Accent.** Indigo `#5B5BD6` (light) and `#8C8CF0` (dark) for links, the selected tab, toggles and the timer when no session is running.
- **Dark done-tints** keep each hue (OKLCH, L ≈ 0.33) instead of mixing with the navy card. Legs is darker and Full body more saturated, so they're ΔE 11 apart (they were 2.7); every other pair is ≥ 5. `tests/theme.test.js` enforces both.
- **Session colours** theme the day screen: the header, progress bar, primary buttons, rest bar and done tint.
  - Each hue has a darker **block** shade for white text (all ≥ 4.8:1; Upper is `#1E7A57`, 5.3:1) and a **tint** per theme for done rows.
  - `tests/theme.test.js` checks every pair.
- **Contrast.** Body and secondary text are ≥ 4.5:1 on every surface in both themes. Marks and icons are ≥ 3:1 on the cards they sit on.
- **Type.** Plus Jakarta Sans 500/600/700 for everything, with tabular numerals for weights, reps and timers. The set count is 32 px, set values 20–22 px and the timer 64 px+.
- **Shape.** Cards 20 px, set rows 13 px, pills fully round. Tonal separation; one light shadow on floating things (rest bar, toasts, sheets).
- **Motion.** Only in response to taps: the check pops, the progress bar fills and the count bumps, cards collapse, and the timer ring moves. No page-load animation. Everything is off with `prefers-reduced-motion`.
- **Charts.**
  - Marks: a 2 px line in the session colour with a 12% area fill; 8 px markers with a surface ring.
  - Reading values: a crosshair and tooltip on tap, hover or arrow keys; a direct label on the latest value; a "View as table" toggle.
  - Never a dual axis.

### Branding

- **Name:** VANE. It's used in the manifest, the `<title>`, the Apple home-screen title, the Calendar brand row and Settings → About. Internal names (IndexedDB `workout-tracker`, the backup's `app` field and the cache prefix) are unchanged, so existing data and backups keep working.
- **Mark:** a weather-vane arrow crossing a plate ring, in the indigo accent on `#0F1226` (the icon keeps this navy; the dark page is darker since 1.23.1). Original artwork, defined once in `js/brand.js`.
- **Icons:** `npm run icons` renders `icons/icon.svg`, the 192 and 512 icons, the maskable 512 (mark inside the 80 % safe circle) and the Apple touch icon with headless Chrome. It also syncs the inline splash in `index.html`, and a unit test fails if they drift.
- **Splash:** inline in `index.html`. It's visible from the first paint and removed as soon as the first screen renders; a 6 s timeout only matters if the app fails to start.
- **Manifest colours:** the light page colour, plus a `color_scheme_dark` block. That block is a proposed member that browsers which don't support it ignore; the runtime `theme-color` metas are what switch the status bar.
- **Home-screen preview:** `tests/browser/home-screen.html` shows the real icon files under iOS, circle and squircle masks.

### Body map rules

All in `js/volume.js`, shown in the app under "How it's counted":

- **What counts:** only ticked working sets (failure sets count; warm-ups, unticked and planned sets don't). Each set counts **1** for every main muscle group of its exercise and **0.5** for every group it also works.
- **Muscle groups:** 14 display groups. Lats, mid back and traps → Back; abductors and adductors → Adductors/Abductors. The library's own call is kept, e.g. its Deadlift is lower back first.
- **This week** runs from the first day of the week to today. **Last 4 weeks** is the four finished weeks before this one, ÷ 4.
- **Target:** 10 sets per week unless set in Settings.
  - **Status:** under 50% is **Undertrained** (↓); no sets is **No sets yet**.
  - **Fill:** 0 / ≤25% / ≤50% / <100% / ≥100% of target.
- **Ramp colours:** validated with `validate_palette.js --ordinal` in both themes: light `#A8A8EE → #3535A0` on white, dark `#4B50AE → #CECEFB` on the dark card. Every region also carries its name and number.
- **Planned this week** uses each day's own workout when it has exercises (its working sets), otherwise that day's template from the weekly plan.

### Consistency definitions

All in `js/consistency.js`, shown in the app under "How it's counted":

- **Planned:** a training day in the schedule version that applied on that date, from the first day of use, not Break and not a logged rest day.
- **Done:** a planned session completed on its own day, or covered by a workout on another day of the same week. A workout on an unplanned or Break day fills the week's earliest open planned session; each workout covers at most one.
- **Skipped:** a planned session in a finished week that nothing covered. Moving a session into the *next* week is a skip in the first week.
- **Extra:** a completed workout that covers nothing.
- **Weekly adherence** = done ÷ planned, pooled over the finished weeks in the range (each week is capped at 100% because a workout covers at most one session). **On the day** = done on the planned date ÷ planned.
- The running week is excluded and shown as "so far". Under 2 finished weeks with a plan there is no percentage.
- **Streaks:** a week hits when every planned session is done, or when it has at least `weeklyMin` workouts. Weeks with a target of zero (nothing planned, or the partial first week under a minimum) are neutral.

### Decisions

- **One session per day**, keyed by date. An import with two sessions on one date merges them.
- **Completed** means at least one ticked working set, Cardio minutes on a Cardio day, or a finished workout. Pre-filled numbers are only suggestions until ticked. Viewing a planned day saves nothing.
- **Streak** counts completed days back from today. Break, rest and unplanned days are skipped; a missed planned day ends it; today still planned doesn't break it.
- **Copy to another date** builds a planned day: same type and exercises, nothing ticked, weights from the latest time each exercise was logged before that date (or the source's own sets), and exercise notes kept.
- **Weigh-in marker:** a calendar cell is one 44 px tap target that opens the day. A second, smaller target inside it would be too small to hit reliably. So the day screen has a "Weigh-in 80.6 kg ›" row, and the calendar a "Log weigh-in" link, that open Progress → Body for that date.
- **Set row widths:**
  - At 360–399 px the ± buttons are 32 px wide and 46 px tall, so a value like "32.5 kg" fits on one row with the reps.
  - From 400 px they're 40 px wide.
  - Below 360 px the row splits onto two lines, so every button is 44 × 44.
  - Every other control is at least 44 px tall.
- **Toasts** only confirm things you did: import, export, share, copy, a weigh-in, finishing a workout, and deletes with Undo. Autosaves never toast; the day header already says "Saved".
  - One at a time, queued, in one place above the nav (and above the rest bar), each gone after 2 s.
  - Leaving a screen clears its toasts, so "Imported 12 workouts" only shows right after an import. A toast that announces the navigation itself ("Day cleared, Undo") survives that one move.
  - Every screen has bottom padding as tall as the toast slot, so the last row can always scroll clear of a toast.
  - The browser test refuses to take any screenshot while a toast covers text or a control.
- **"Nice, workout finished."** appears only when you tick the last open set (the day is then finished) or tap Finish workout. Unticking that last set straight away un-finishes it.
- **Clear or delete a day:** it asks first, then offers Undo.
- **Banners:** at most one at a time, the backup reminder first, then install.
- **Manifest colours are static.** The launch splash and the initial status bar use one value from the manifest (light `#F4F5FA`, accent `#5B5BD6`). Once the page loads, the `theme-color` tag follows the active theme: light and dark variants for System, and a single value when you pick Light or Dark.
- **Sticky progress:** the header block scrolls away with the page, and a slim bar in the session colour (name, sets, time) slides in at the top so progress stays visible.
- **Timer limits:** a web app can't fire alarms when suspended. The beep is scheduled on the audio clock while the app is open. After a lock, the bar shows "Go" and flashes instead of beeping late. Timer state lives in `localStorage` (device-local, short-lived).
- **Dates** are local calendar dates, never `toISOString()`. **Weights** accept `22,5`, are rounded to 0.01 kg, and `0` = bodyweight.
