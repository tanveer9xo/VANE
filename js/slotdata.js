// 1.21: optional fields on template items and on the exercises of a day built from them. No imports, so the data model
// (model.js) and the split snapshots (splits.js) can both use it. Everything here is optional: data from before 1.21
// has none of it and needs no migration.
//
//   template item: { …, slot, heavy?: true, note?: '…', bodyweight?: true }
//   exercise:      { …, slot?, heavy?: true }   (slot and heavy are copied from the item the day was built from)
//
// slot: which planned exercise this is. Leg Press on Monday's template and Leg Press on Thursday's are two slots, so the
// numbers each one suggests come from its own last time (slots.js). An item without one gets a slot worked out from its
// type and name, the same every time, so it never changes between loads, devices or a backup and its import. Once
// saved it stays with the item, through a rename too.
// heavy: the item is tagged "Heavy" (shown on the exercise card). The rep range is unchanged.
// note: the item's note (e.g. "Every set to failure"); it shows on the day until you write your own note there.
// bodyweight: a bodyweight exercise; a first time starts its sets at 0 (bodyweight) rather than empty.

const SLOT_RE = /^[A-Za-z0-9_-]{1,40}$/;
const keyOf = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80).toLowerCase();

/** A slot id as stored, or null. */
export const normalizeSlot = (v) => (typeof v === 'string' && SLOT_RE.test(v) ? v : null);

/** FNV-1a, 32 bit, base 36: short and stable. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** The slot an item gets when it has none: from its type and exercise name (`n` > 1 for a repeat in one template). */
export const slotId = (typeId, name, n = 1) => `sl-${hash(`${typeId}\u0000${keyOf(name)}${n > 1 ? `\u0000${n}` : ''}`)}`;

/** The 1.21 fields of a lifting template item, cleaned: only the ones that are set. */
export function itemExtras(raw) {
  const out = {};
  const slot = normalizeSlot(raw?.slot);
  if (slot) out.slot = slot;
  if (raw?.heavy === true) out.heavy = true;
  const note = typeof raw?.note === 'string' ? raw.note.trim().slice(0, 200) : '';
  if (note) out.note = note;
  if (raw?.bodyweight === true) out.bodyweight = true;
  return out;
}

/** Give each lifting item of one type's template a slot, unique within it. Items are changed in place. */
export function withSlots(typeId, items) {
  const seen = new Set();
  for (const it of items) {
    if (!it || it.kind === 'cardio') continue;
    let slot = it.slot && !seen.has(it.slot) ? it.slot : null;
    for (let n = 1; !slot; n++) { const s = slotId(typeId, it.name, n); if (!seen.has(s)) slot = s; }
    it.slot = slot;
    seen.add(slot);
  }
  return items;
}

/** The 1.21 fields of a day's exercise, cleaned: only the ones that are set. */
export function exerciseExtras(raw) {
  const slot = normalizeSlot(raw?.slot);
  return { ...(slot ? { slot } : {}), ...(raw?.heavy === true ? { heavy: true } : {}) };
}
