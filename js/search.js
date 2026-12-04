// Exercise search (1.18): synonyms, gym short forms, small typos and words in any order. Pure — no DOM.
// Used by the exercise picker (views/picker.js); tests in tests/round6.test.js.
//
//   "underhand row" = "supinated row" = "reverse grip row"  →  Reverse Grip Bent-Over Rows
//   "row db" → Dumbbell rows;  "pulldwon" → Pulldown;  "smith squat" → Smith Machine Squat;  "machine row" → Leverage Iso Row

/** One word for each idea: query words and exercise names are both mapped through this. */
const WORD = {
  db: 'dumbbell', dbs: 'dumbbell', bb: 'barbell', kb: 'kettlebell', kettlebells: 'kettlebell',
  supinated: 'underhand', supination: 'underhand',
  pronated: 'overhand', pronation: 'overhand',
  ezbar: 'ez', // "EZ-bar" and "e-z" (PHRASE) end up as "ez" too
  pulley: 'cable', cables: 'cable',
  leverage: 'machine', lever: 'machine', machines: 'machine',
  smith: 'smith',
  hex: 'trap', // hex bar = trap bar
  tricep: 'triceps', bicep: 'biceps',
};
/** Two-word phrases that mean one thing. */
const PHRASE = [
  [['reverse', 'grip'], 'underhand'],
  [['palms', 'up'], 'underhand'],
  [['palms', 'down'], 'overhand'],
  [['e', 'z'], 'ez'],
  [['body', 'only'], 'bodyweight'],
  [['body', 'weight'], 'bodyweight'],
];
/** The library's equipment values → the words people search with. */
const EQUIPMENT_WORDS = {
  barbell: ['barbell'], dumbbell: ['dumbbell'], cable: ['cable'], machine: ['machine'], 'body only': ['bodyweight'],
  kettlebells: ['kettlebell'], bands: ['band'], 'e-z curl bar': ['ez', 'bar'], 'medicine ball': ['medicine', 'ball'],
  'exercise ball': ['ball'], 'foam roll': ['foam'],
};

/** Plural → singular for the comparison only ("rows" → "row", "presses" → "press"). */
function singular(w) {
  if (w.length < 4 || w.endsWith('ss') || w.endsWith('us')) return w;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  return w.endsWith('s') ? w.slice(0, -1) : w;
}

/** Text → normalised words: lower case, punctuation out, phrases and short forms mapped, plurals singular. */
export function searchWords(text) {
  const raw = String(text ?? '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const pair = PHRASE.find(([[a, b]]) => raw[i] === a && raw[i + 1] === b);
    if (pair) { out.push(pair[1]); i++; continue; }
    const w = WORD[raw[i]] ?? raw[i];
    out.push(singular(w));
  }
  return out;
}

/**
 * Every word an item can be found by: its names' words, those words joined in pairs ("Pull-Ups" → "pullup", matched
 * exactly or by its start, never as a typo), and its equipment (ranks a little lower than the name).
 * → { words: Set, joined: Set, extra: Set }
 */
export function itemWords({ names = [], equipment = null } = {}) {
  const words = new Set();
  const joined = new Set();
  for (const n of names) {
    const ws = searchWords(n);
    ws.forEach((w, i) => { words.add(w); if (ws[i + 1]) joined.add(w + ws[i + 1]); });
  }
  return { words, joined, extra: new Set((EQUIPMENT_WORDS[equipment] ?? []).filter((w) => !words.has(w))) };
}

/** Edit distance with adjacent swaps (Damerau–Levenshtein, optimal string alignment), stopping early above `max`. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/** Typos allowed for a word of this length: none up to 4 letters, 1 up to 8 ("overhand" never finds "overhead"), then 2. */
const allowedTypos = (w) => (w.length <= 4 ? 0 : w.length <= 8 ? 1 : 2);

/**
 * How well one query word matches: 0 exact, 0.5 exact equipment, 1 start of a word, 1.5 start of a joined pair,
 * 2 inside a word (4+ letters), 3 typo, null none.
 * A typo also counts in a word still being typed ("pulld" → "pulldown").
 */
function wordScore(q, { words, joined = new Set(), extra = new Set() }) {
  if (words.has(q) || joined.has(q)) return 0;
  if (extra.has(q)) return 0.5;
  const typos = allowedTypos(q);
  let best = null;
  for (const w of words) {
    if (w.startsWith(q)) return 1;
    if (q.length >= 4 && w.includes(q)) best = 2; // "down" finds "pulldown"; "row" never finds "narrow"
    else if (best == null && typos && (editDistance(q, w, typos) <= typos || (w.length > q.length + 1 && editDistance(q, w.slice(0, q.length), 1) <= 1))) best = 3;
  }
  for (const w of joined) if (best == null && w.startsWith(q)) best = 1.5;
  return best;
}

/**
 * Score an item for a query (lower is better), or null when some word doesn't match. Words may come in any order.
 * `words` is itemWords(item); `name` is its shown name, for the exact-name and first-words bonuses.
 */
export function scoreItem(query, words, name = '') {
  const q = searchWords(query);
  if (!q.length) return 0;
  let total = 0;
  for (let i = 0; i < q.length; i++) {
    // "pull up" also finds "Pullups": two query words that together make one of the item's words.
    if (q[i + 1] && (words.words.has(q[i] + q[i + 1]) || words.joined?.has(q[i] + q[i + 1]))) { i++; continue; }
    const s = wordScore(q[i], words);
    if (s == null) return null;
    total += s;
  }
  const n = searchWords(name).join(' ');
  const joined = q.join(' ');
  const bonus = n === joined ? -3 : n.startsWith(`${joined} `) ? -2 : 0;
  return total + bonus + Math.min(name.length, 60) / 100; // shorter names first on a tie
}
