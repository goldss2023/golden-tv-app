// Genre chips and sorting, worked out on the device.
import { clean, titleOf } from './search.js';

// Providers rarely give films a genre, but their category names usually say it.
const GENRES = [
  ['Action', /\baction\b/], ['Adventure', /adventure/], ['Animation', /\banim|cartoon/], ['Comedy', /comed/], ['Crime', /\bcrime/],
  ['Documentary', /\bdocu/], ['Drama', /drama/], ['Family', /family/], ['Fantasy', /fantasy/], ['Horror', /horror/],
  ['Kids', /\bkids?\b|child|cartoon/], ['Mystery', /mystery/], ['Romance', /roman/], ['Sci-Fi', /\bsci ?fi\b|science fiction/],
  ['Thriller', /thriller/], ['Sport', /\bsports?\b|football|soccer/], ['News', /\bnews\b/], ['Music', /\bmusic/],
];

/** The genres of one title, from its own genre text and its category's name. */
export function genresOf(item, categoryName = '') {
  const text = clean(`${item.genre || ''} ${categoryName}`);
  return GENRES.filter(([, test]) => test.test(text)).map(([name]) => name);
}
export const inGenreOrder = (found) => GENRES.map(([name]) => name).filter((name) => found.has(name));

const released = (item) => String(item.released || '') || (/\b((?:19|20)\d\d)\b\)?\s*$/.exec(item.name)?.[1] ?? '');
const KEYS = { newest: released, added: (item) => item.added || '', rating: (item) => item.rating || '' };
export const SORTS = [['', 'Provider order'], ['az', 'A–Z'], ['newest', 'Newest'], ['added', 'Recently Added'], ['rating', 'Top rated']];

/** Which sorts mean something for this list. */
export const sortsFor = (items) => SORTS.filter(([id]) => !KEYS[id] || items.some((i) => KEYS[id](i)));

export function sortItems(items, sort) {
  if (sort === 'az') {
    const order = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    return items.map((i) => [titleOf(i.name) || i.name, i]).sort((a, b) => order.compare(a[0], b[0])).map((pair) => pair[1]);
  }
  const key = KEYS[sort];
  // Titles without a date keep their order at the end.
  return key ? items.map((i) => [sort === 'rating' ? (i.rating ? i.rating.toFixed(2).padStart(6, '0') : '') : String(key(i)), i]).sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0)).map((pair) => pair[1]) : items;
}
