// Which channels show each competition in the UK (2026/27 season), English only, in the owner's order.
// Rights change between seasons: update the patterns here.
import { language } from './language.js';

// Each pattern is matched against the channel's plain name ("UK - TNT SPORTS 1 FHD ◉" becomes "tnt sports 1").
// feeds: categories whose channels are renamed for each match; only English ones with a match on are listed.
const GROUPS = [
  { title: 'Premier League.', about: 'Sky Sports and TNT Sports',
    names: [/^sky sports premier league$/, /^sky sports main event$/, /^tnt sports [1-5]$/, /^sky sports\+$/, /^supersport premier league$/], feeds: /^vip \| premier league/i },
  { title: 'Champions League.', about: 'TNT Sports',
    names: [/^tnt sports [1-5]$/], feeds: /uefa champions league|uefa ppv/i },
  { title: 'La Liga.', about: 'Premier Sports and LaLiga TV',
    names: [/^premier sports [12]$/, /^la ?liga tv$/, /^supersport la ?liga$/], feeds: /^vip \| la ?liga/i },
  { title: 'Ligue 1.', about: 'Paris Saint-Germain’s league, on English-language beIN Sports',
    names: [/^ligue 1\+? english/, /^bein sports [12] english$/], feeds: /^vip \| ligue ?1/i },
  { title: 'Bundesliga.', about: 'Sky Sports',
    names: [/^sky sports football$/, /^sky sports main event$/, /^sky sports mix$/], feeds: /^vip \| bundesliga/i },
  { title: 'Carabao Cup.', about: 'Sky Sports, with some ties on ITV',
    names: [/^sky sports football$/, /^sky sports main event$/, /^sky sports\+$/, /^itv ?1$/] },
  { title: 'Premier League clubs.', about: 'A channel for each team', names: [/^epl - (?!4k)/] },
  { title: 'Premier League extra feeds.', about: 'Used on busy match days', names: [/^hub premier \d/] },
];

const QUALITY = /\s*\b(uhd|fhd|hevc|hd|sd|4k)²?$/i;
const RANK = { fhd: 0, hd: 1, '': 1, hevc: 2, sd: 3, uhd: 4, '4k': 4 };

function read(name) {
  let text = String(name).replace(/[◉●]|\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  const prefix = /^(uk|en|ie)\s*-\s*/i.exec(text)?.[1].toLowerCase() || '';
  text = text.replace(/^(uk|en|ie)\s*-\s*/i, '');
  const quality = QUALITY.exec(text)?.[1].toLowerCase() || '';
  const label = text.replace(/^\(itvx\)\s*/i, '').replace(QUALITY, '').replace(/²/g, '').trim();
  // Irish copies and backups come after the UK ones.
  const rank = RANK[quality] + (prefix === 'ie' ? 10 : 0) + (/\[|²/.test(name) ? 2.5 : 0);
  return { label, plain: label.toLowerCase().replace(/\bsport\b/g, 'sports'), rank };
}

/** True when a playlist's live categories are worth showing a Football screen for. */
export const hasFootball = (categories) => categories.some((c) => /sport|football|premier league|la ?liga/i.test(c.name) && language('', c.name) < 2);

/** [{ title, about, items }] for the groups this playlist can fill, one channel per name in its best quality. */
export function footballGroups(channels, categoryName = () => '') {
  const usable = [];
  for (const item of channels) {
    const category = categoryName(item);
    // Divider rows, idle match feeds and empty event slots are not channels.
    if (/^\s*#|no match|:\s*$/i.test(item.name) || language(item.name, category) > 1) continue;
    usable.push({ item, category, ...read(item.name) });
  }
  return GROUPS.map(({ title, about, names, feeds }) => {
    const found = new Map();
    for (const c of usable) {
      let order = names.findIndex((n) => n.test(c.plain));
      if (order < 0 && feeds?.test(c.category)) order = names.length;
      if (order < 0) continue;
      const have = found.get(c.plain);
      if (!have || c.rank < have.rank) found.set(c.plain, { ...c, order });
    }
    const items = [...found.values()].sort((a, b) => a.order - b.order || a.plain.localeCompare(b.plain, 'en', { numeric: true })).map((c) => c.item);
    return { title, about, items };
  }).filter((g) => g.items.length);
}
