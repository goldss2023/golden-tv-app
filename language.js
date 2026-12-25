// English first. Providers mark language in names: "EN - You", "VOD | FR - LATEST MOVIES".
const ENGLISH = 'EN|UK|US|USA|AU|CA';
const OTHERS = 'ALB|SC|AR|FR|DE|ES|IT|PT|NL|PL|TR|RU|RO|GR|EL|AL|BG|HU|CZ|SK|SE|NO|DK|FI|IR|HI|IN|PK|CN|JP|KR|TH|VN|IL|EXYU|YU|BE|CH|AT|BR|LAT|LATAM|AF|SO|KU|ARM|AZ|PH|ID|MY|UA|LT|LV|EE|SI|HR|RS|MK|MT';
const tag = (codes) => new RegExp(`(?:^|\\|)\\s*(?:\\[|\\()?(?:4K-|HD-)?(?:${codes})(?:\\]|\\))?\\s*(?:[-|:]|$)`);
const english = tag(ENGLISH);
const other = tag(OTHERS);
// Category names often spell it out. Adult categories belong at the end as well.
const WORDS = /\b(albania|polish|poland|sweden|swedish|nordic|norway|denmark|finland|korean?|bollywood|indian?|hindi|punjabi|tamil|pakistan|brazil|portugal|portuguese|arabi?c?|africa|somali|kurdish|turkish|turkey|japan(ese)?|china|chinese|thai(land)?|french|france|german|germany|spanish|spain|latino|italian|italy|dutch|greek|greece|romanian?|russian?|persian|iran|hebrew|israel|vietnam|filipino|indonesia|malaysia|armenian|azerbaijan|ukraine|bulgaria|hungar(y|ian)|czech|serbian?|croatian?|bosnian?|macedonian?|ex ?yu|adult|xxx)\b/i;

/** 0 English, 1 not marked, 2 another language. The title's own mark counts before its category's. */
export function language(name, category = '') {
  if (!english.test(String(name)) && !english.test(String(category)) && WORDS.test(String(category))) return 2;
  for (const text of [String(name), String(category)]) {
    if (other.test(text) || /[\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Hebrew}]/u.test(text)) return 2;
    if (english.test(text)) return 0;
  }
  return 1;
}

/** Keeps the provider's order inside each language group. */
export function englishFirst(items, categoryName = () => '') {
  const groups = [[], [], []];
  for (const item of items) groups[language(item.name, categoryName(item))].push(item);
  return groups.flat();
}

const HOT = /latest|popular|trending|top ?\d+|imdb|new releases?|box office|in cinema/i;

/** The provider's own "latest" and "top" film categories, English or unmarked. */
export const popularCategories = (categories) => categories.filter((c) => HOT.test(c.name) && language('', c.name) < 2).slice(0, 4);

const year = (item) => Number(/\b((?:19|20)\d\d)\b\)?\s*$/.exec(item.name)?.[1] || String(item.released || '').slice(0, 4)) || 0;

/** Recent and well rated first. */
export function byPopularity(items) {
  const seen = new Set();
  const unique = items.filter((i) => !seen.has(i.key) && seen.add(i.key));
  const score = (i) => (year(i) || 2000) * 2 + Math.min(10, i.rating || 0);
  return englishFirst(unique.sort((a, b) => score(b) - score(a)));
}
