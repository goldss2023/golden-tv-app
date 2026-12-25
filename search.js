// Forgiving search over a list that is already on the device.
import { language } from './language.js';

/** Lower case, no accents, punctuation and extra spaces reduced to single spaces. */
export const clean = (text) => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "EN - You (2018)" is the title "You": providers put a language or quality tag around names. */
export const titleOf = (name) => String(name)
  .replace(/^(?:\s*(?:\[[^\]]{1,12}\]|\|[^|]{1,12}\||[A-Z0-9+]{2,6}(?:-[A-Z0-9]{2,4})?\s*(?:\||-\s)))+\s*/, '')
  .replace(/(?:\s*(?:[([](?:(?:19|20)\d\d|[A-Z]{2,3})[)\]]|\b(?:4K|UHD|FHD|HD|SD|HEVC)\b))+\s*$/, '')
  .trim();

// One letter wrong, missing, added or swapped counts as one mistake.
function mistakes(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > limit) return limit + 1;
    before = last;
    last = row;
  }
  return last[b.length];
}

/** Do the slow cleaning once per list, not once per letter typed. */
export function buildIndex(items, categoryName = () => '') {
  const words = new Set();
  const entries = items.map((item) => {
    const title = clean(titleOf(item.name)) || clean(item.name);
    const full = clean(item.name);
    const own = full.split(' ');
    for (const w of own) words.add(w);
    const foreign = language(item.name, categoryName(item));
    return { item, title, words: own, squashed: full.replaceAll(' ', ''), foreign };
  });
  return { entries, words: [...words] };
}

// Words in the list that are close enough to a typed word. Short words must be exact.
function near(token, words) {
  const limit = token.length >= 8 ? 2 : token.length >= 4 ? 1 : 0;
  const found = new Set();
  if (!limit || /\d/.test(token)) return found; // a wrong number is a different title
  for (const w of words) {
    if (w.length < token.length - limit) continue;
    // Skip quickly unless one of the first two letters lines up.
    if (w[0] !== token[0] && w[1] !== token[1] && w[0] !== token[1] && w[1] !== token[0]) continue;
    // The whole word, or its beginning while the word is still being typed.
    if (mistakes(token, w, limit) <= limit || (w.length > token.length && mistakes(token, w.slice(0, token.length), limit) <= limit)) found.add(w);
  }
  return found;
}

/** Matches with a rank, best first: 0 is the exact title. */
export function search(index, typed) {
  const q = clean(typed);
  if (!q) return [];
  const squashed = q.replaceAll(' ', '');
  const tokens = q.split(' ');
  const short = squashed.length < 2;
  const rank = (e) => {
    if (e.title === q) return 0;
    if (e.title.startsWith(`${q} `)) return 1;
    if (e.title.startsWith(q)) return 2;
    if (short) return null;
    if (e.words.includes(q)) return 3;
    if (tokens.every((t) => e.words.some((w) => w.startsWith(t)))) return 4;
    if (e.squashed.includes(squashed) || tokens.every((t) => e.words.some((w) => w.includes(t)))) return 5;
    return null;
  };
  const out = [];
  const rest = [];
  const add = (e, r) => out.push({ item: e.item, rank: r, foreign: e.foreign, length: e.title.length });
  for (const e of index.entries) {
    const r = rank(e);
    if (r === null) rest.push(e);
    else add(e, r);
  }
  // Look for typos only when little was found as typed.
  if (!short && out.length < 20) {
    const close = tokens.map((t) => near(t, index.words));
    for (const e of rest) if (tokens.every((t, i) => e.words.some((w) => w.includes(t) || close[i].has(w)))) add(e, 6);
  }
  return out.sort((a, b) => a.foreign - b.foreign || a.rank - b.rank || a.length - b.length);
}

/** Live, Movies, Series, except that a group holding a better match moves up. */
export function order(groups) {
  const best = (g) => g.found[0].rank;
  // Between exact titles a series comes before a film, and a film before a channel.
  const tie = (g) => (best(g) === 0 ? ['series', 'movie', 'live'] : ['live', 'movie', 'series']).indexOf(g.kind);
  return groups.filter((g) => g.found.length).sort((a, b) => best(a) - best(b) || tie(a) - tie(b));
}
