import { openPlaylist, xtreamAccount } from './data.js';
import { buildIndex, order, search as search_ } from './search.js';
import { byPopularity, englishFirst, language, popularCategories } from './language.js';
import { footballGroups, hasFootball } from './football.js';
import { genresOf, inGenreOrder, sortItems, sortsFor, SORTS } from './filters.js';

const $ = (id) => document.getElementById(id);
const native = window.webkit?.messageHandlers?.native;
const view = $('view');
const sheet = $('sheet');
const PAGE = 60;
const TITLES = { home: 'Golden TV', live: 'Live', movie: 'Movies', series: 'Series', search: 'Search', favorites: 'Favorites' };

// On the phone the app keeps this in its own storage; the browser preview uses localStorage.
const saved = window.__saved ?? JSON.parse(localStorage.getItem('gtv') || '{}');
// The app file this needs for casting, controls and live buffering. Older apps cannot get those by updating the screens.
const NEWEST_APP = '1.4';
const outdated = Boolean(native) && (window.__app || '0') < NEWEST_APP;
const appNotice = () => (outdated ? note(`Your app file is old${window.__app ? ` (${window.__app})` : ''}. Casting, player controls and smooth live TV need Golden TV ${NEWEST_APP}: add the new GoldenTV.ipa in LiveContainer.`, true) : null);
const state = { playlists: [], sel: 0, favs: [], recents: [], progress: {}, pin: '', locked: [], ...saved };
// Each theme is a set of colours in app.css; the dot shows its background and accent.
const THEMES = [['', 'Gold', '#000', '#d4ac57'], ['midnight', 'Midnight', '#050a17', '#2997ff'], ['aurora', 'Aurora', '#0b0714', '#bf8bff'],
  ['ember', 'Ember', '#000', '#ff453a'], ['graphite', 'Graphite', '#1d1d1f', '#f5f5f7'], ['daylight', 'Daylight', '#f5f5f7', '#0066cc'],
  ['ocean', 'Ocean', '#03141a', '#40c8e0'], ['forest', 'Forest', '#07120b', '#30d158'], ['rose', 'Rose', '#14080e', '#ff6fa5'],
  ['sunset', 'Sunset', '#130b06', '#ff9f0a'], ['sand', 'Sand', '#f7f2ea', '#8a5a00']];
function applyTheme() { document.documentElement.dataset.theme = state.theme || ''; }
applyTheme();
function themePicker() {
  const box = el('div', 'themes');
  const draw = () => box.replaceChildren(...THEMES.map(([id, label, paper, accent]) => {
    const on = (state.theme || '') === id;
    const dot = el('i');
    dot.style.background = `linear-gradient(135deg, ${paper} 50%, ${accent} 50%)`;
    const b = button(on ? 'on' : '', () => { state.theme = id; save(); applyTheme(); draw(); }, dot, label);
    b.setAttribute('aria-pressed', on);
    return b;
  }));
  draw();
  return box;
}

function save() {
  const data = JSON.stringify(state);
  if (native) native.postMessage({ cmd: 'save', data });
  else localStorage.setItem('gtv', data);
}

let source = null; // the open playlist
let account = '';
let tab = 'home';
let unlocked = false;
let turn = 0; // ignores answers that arrive after the screen has changed

const el = (tag, cls, ...kids) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return node;
};
const button = (cls, onClick, ...kids) => { const b = el('button', cls, ...kids); b.type = 'button'; b.onclick = onClick; return b; };
const note = (text, bad) => el('p', bad ? 'note bad' : 'note', text);
const catKey = (kind, id) => `${state.sel}:${kind}:${id}`;
const isLocked = (kind, id) => !unlocked && state.locked.includes(catKey(kind, id));
const remember = (list, item) => [item, ...list.filter((i) => i.key !== item.key)];
const fraction = (item) => { const p = state.progress[item.key]; return p?.dur ? Math.min(1, p.pos / p.dur) : 0; };

function art(item, cls = '') {
  const box = el('span', `art ${cls}`, item.name.replace(/^[A-Z]{2} - /, ''));
  if (/^https?:/.test(item.logo)) {
    const img = Object.assign(new Image(), { loading: 'lazy', decoding: 'async', alt: '', referrerPolicy: 'no-referrer', src: item.logo });
    img.onerror = () => img.remove();
    box.append(img);
  }
  if (fraction(item)) { const bar = el('span', 'track', el('i')); bar.firstChild.style.width = `${fraction(item) * 100}%`; box.append(bar); }
  return box;
}

const isFav = (item) => state.favs.some((f) => f.key === item.key);
function paint(b, on) {
  b.classList.toggle('on', on);
  b.textContent = on ? '♥' : '♡';
  b.setAttribute('aria-pressed', on);
}
// Every heart for the same title changes together.
function heart(item) {
  const b = button('heart', () => {
    state.favs = isFav(item) ? state.favs.filter((f) => f.key !== item.key) : remember(state.favs, item);
    save();
    const on = isFav(item);
    for (const other of document.querySelectorAll('.heart')) if (other.dataset.key === item.key) paint(other, on);
    if (tab === 'favorites' && !sheet.open) favourites();
  });
  b.dataset.key = item.key;
  b.setAttribute('aria-label', `Favorite ${item.name}`);
  paint(b, isFav(item));
  return b;
}

// The heart sits beside the tile, because one button cannot hold another.
const card = (item, cls = '') => el('div', `tile ${cls}`, button('card', () => open(item), art(item, item.kind === 'live' ? 'logo' : ''), el('b', '', item.name)), heart(item));
const row = (item, sub, onClick) => button('row', onClick, art(item, item.kind === 'live' ? 'logo' : ''), el('span', '', el('b', '', item.name), el('small', '', sub)));
const channel = (item) => el('div', 'line', row(item, 'Live', () => play(item)), heart(item));

// Adds a long list a screenful at a time.
function paged(box, list, make) {
  let shown = 0;
  const end = el('div');
  const more = () => {
    for (const item of list.slice(shown, shown + PAGE)) box.append(make(item));
    shown += PAGE;
    if (shown >= list.length) watch.disconnect();
  };
  const watch = new IntersectionObserver((entries) => entries[0].isIntersecting && more(), { rootMargin: '600px' });
  more();
  queueMicrotask(() => { box.after(end); if (shown < list.length) watch.observe(end); });
  return box;
}

// ---- Playing ----

// An episode resumed from Home or Favorites still needs the ones after it, to play them next.
async function season(item) {
  const show = item.seriesId ? { seriesId: item.seriesId, name: item.show, logo: item.logo }
    : [...state.recents, ...state.favs].find((i) => i.kind === 'series' && !i.url && i.name === item.show);
  if (!show || !source) return [item];
  const found = await source.show(show).catch(() => null);
  const episodes = (found?.episodes || []).sort((a, b) => a.season - b.season);
  return episodes.some((e) => e.key === item.key) ? episodes : [item];
}
let queued = []; // what the player is working through

async function play(item, queue = [item], cmd = 'play') {
  if (item.show && queue.length === 1) queue = await season(item);
  queued = queue;
  state.recents = remember(state.recents, item).slice(0, 30);
  save();
  const items = queue.map((i) => ({ key: i.key, url: i.url, title: i.name, live: i.kind === 'live', start: i.kind === 'live' ? 0 : Math.floor(state.progress[i.key]?.pos || 0), userAgent: i.userAgent || '', referrer: i.referrer || '' }));
  const index = Math.max(0, queue.findIndex((i) => i.key === item.key));
  if (native) return native.postMessage({ cmd, items, index });
  if (cmd !== 'play') return alert('Casting works in the installed app.');
  const video = Object.assign(document.createElement('video'), { controls: true, autoplay: true, playsInline: true, src: items[index].url });
  let at = index;
  video.onended = () => { if (at + 1 < items.length && !items[at].live) video.src = items[++at].url; };
  const box = el('div', '', button('', () => { box.remove(); refreshHome(); }, 'Done'), video);
  box.id = 'preview';
  document.body.append(box);
}

// The native player reports how far it got.
window.onPlayer = ({ type, key, pos, dur, message }) => {
  if (type === 'update') { const line = $('updateLine'); if (line) line.textContent = message; }
  if (type === 'progress' && key) {
    if (pos < 10 || (dur && pos > dur - 30)) delete state.progress[key];
    else state.progress[key] = { pos: Math.floor(pos), dur: Math.floor(dur) };
    // An episode that started by itself becomes the one to continue.
    const playing = queued.find((i) => i.key === key);
    if (playing && pos >= 10 && state.recents[0]?.key !== key) state.recents = remember(state.recents, playing).slice(0, 30);
    save();
  }
  if (type === 'closed') { refreshHome(); if (sheet.open) sheet.refresh?.(); }
};

// ---- Detail sheet ----

function showSheet(...kids) {
  sheet.refresh = null;
  $('sheetBody').replaceChildren(...kids);
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
$('sheetClose').onclick = () => sheet.close();
sheet.onclose = () => { refreshHome(); if (tab === 'favorites') favourites(); };
const toTV = (item, queue) => [
  button('pill plain', () => play(item, queue, 'cast'), 'Cast to TV'),
  button('pill plain', () => play(item, queue, 'airplay'), 'AirPlay'),
];
// Only Home changes after watching; other screens keep their place.
function refreshHome() { if (tab === 'home' && source) home(); }

const poster = (src) => {
  const box = el('div', 'poster');
  if (/^https?:/.test(src)) { const img = Object.assign(new Image(), { src, alt: '', referrerPolicy: 'no-referrer' }); img.onerror = () => img.remove(); box.append(img); }
  return box;
};

async function open(item) {
  if (item.kind === 'live') return play(item);
  if (item.kind === 'series' && item.url) return play(item);
  if (item.kind === 'movie') return openMovie(item);
  return openShow(item);
}

async function openMovie(item) {
  const draw = (info) => {
    const resume = state.progress[item.key];
    showSheet(poster(info.backdrop || item.logo), el('h1', '', item.name),
      info.facts ? note(info.facts) : null,
      el('div', 'actions', button('pill', () => play(item), resume ? '▶ Resume' : '▶ Play'), ...toTV(item), heart(item)),
      info.plot ? note(info.plot) : null);
    sheet.refresh = () => draw(info);
  };
  draw({ plot: '', facts: '', backdrop: '' });
  const here = $('sheetBody').firstChild;
  const info = await source.movie(item).catch(() => null);
  if (info && here.isConnected) draw(info);
}

async function openShow(item) {
  showSheet(poster(item.logo), el('h1', '', item.name), note('Loading seasons…'));
  const here = $('sheetBody').firstChild;
  let show;
  try { show = await source.show(item); } catch (e) { if (here.isConnected) showSheet(poster(item.logo), el('h1', '', item.name), note(e.message, true)); return; }
  if (!here.isConnected) return;
  state.recents = remember(state.recents, item).slice(0, 30);
  save();
  const episodes = show.episodes.sort((a, b) => a.season - b.season);
  const seasons = [...new Set(episodes.map((e) => e.season))];
  const last = () => state.recents.find((r) => r.show === item.name && episodes.some((e) => e.key === r.key));
  let season = last()?.season ?? seasons[0];
  const draw = () => {
    const next = episodes.find((e) => e.key === last()?.key) || episodes[0];
    const list = el('div', 'rows');
    for (const e of episodes.filter((x) => x.season === season)) list.append(row(e, fraction(e) ? `${Math.round(fraction(e) * 100)}% watched` : `Season ${e.season}`, () => play(e, episodes)));
    const chips = el('div', 'chips', ...seasons.map((s) => button(s === season ? 'on' : '', () => { season = s; draw(); }, `Season ${s}`)));
    const top = sheet.scrollTop;
    showSheet(poster(show.backdrop || item.logo), el('h1', '', item.name),
      show.facts ? note(show.facts) : null,
      el('div', 'actions', next ? button('pill', () => play(next, episodes), state.progress[next.key] ? '▶ Resume' : '▶ Play') : null, ...(next ? toTV(next, episodes) : []), heart(item)),
      show.plot ? note(show.plot) : null,
      el('h2', '', `${seasons.length} season${seasons.length === 1 ? '' : 's'}`), chips, list);
    sheet.scrollTop = top;
    sheet.refresh = draw;
  };
  draw();
}

// ---- Screens ----

function home() {
  const playable = state.recents.filter((i) => i.url);
  const resume = playable.find((i) => state.progress[i.key]) || playable[0];
  const brand = Object.assign(new Image(), { src: 'logo.png', alt: 'Golden TV', className: 'brand' });
  const hero = button('hero rise', () => (resume ? play(resume) : go('live')), brand);
  if (resume && resume.kind !== 'live' && /^https?:/.test(resume.logo)) brand.replaceWith(Object.assign(new Image(), { src: resume.logo, alt: '', className: 'back', referrerPolicy: 'no-referrer' }));
  hero.append(el('span', 'over', el('strong', '', resume ? resume.name : 'Ready when you are.'), el('span', 'pill', resume ? (state.progress[resume.key] ? '▶ Resume' : '▶ Watch again') : '▶ Watch live')));
  const rail = (title, list, cls) => (list.length ? [el('h2', '', title), el('div', 'rail', ...list.slice(0, 20).map((i) => card(i, cls)))] : []);
  view.replaceChildren(...heading('Golden TV'), ...(outdated ? [appNotice()] : []), hero,
    ...rail('Continue watching.', playable.filter((i) => state.progress[i.key]), 'wide'),
    ...rail('Your favorites.', state.favs),
    ...rail('Recently watched.', state.recents),
    account ? note(account) : '');
  addPopular().catch(() => {});
}

// The newest and best rated films, one tap from Home.
async function addPopular() {
  const mine = turn;
  const from = source;
  const categories = (await from.categories('movie')).filter((c) => !isLocked('movie', c.id));
  const hot = popularCategories(categories);
  if (!hot.length) return;
  const items = byPopularity((await Promise.all(hot.map((c) => from.items('movie', c.id)))).flat());
  if (mine !== turn || tab !== 'home' || from !== source || !items.length || $('popular')) return;
  const box = el('div', '', el('h2', '', 'Popular movies.'), el('div', 'rail', ...items.slice(0, 20).map((i) => card(i))));
  box.id = 'popular';
  view.querySelector('.hero')?.after(box);
}

// What is picked on each tab. cats: null means the first category, which loads quickest; empty means all.
let picks = {};

async function browse(kind) {
  const mine = ++turn;
  view.replaceChildren(...heading(TITLES[kind]), note('Loading…'));
  const categories = englishFirst(await source.categories(kind));
  if (mine !== turn) return;
  if (!categories.length) return view.replaceChildren(el('h1', '', TITLES[kind]), note('This playlist has nothing here.'));

  const pick = (picks[kind] ??= { cats: null, genres: new Set(), sort: '' });
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const hot = kind === 'movie' ? popularCategories(categories.filter((c) => !isLocked(kind, c.id))) : [];
  const sports = kind === 'live' && hasFootball(categories);
  const catRow = el('div', 'chips');
  const genreRow = el('div', 'chips genres');
  const tools = el('div', 'tools');
  const body = el('div');
  view.replaceChildren(...heading(TITLES[kind]), catRow, genreRow, tools, body);
  let drawing = 0;
  let full = null; // every title of this kind, once loaded

  // Genre chips appear for what this playlist really has.
  const drawGenres = () => {
    const found = new Set(pick.genres);
    for (const c of categories) if (!isLocked(kind, c.id)) for (const g of genresOf({}, c.name)) found.add(g);
    for (const item of full || []) if (item.genre && !isLocked(kind, item.category)) for (const g of genresOf(item)) found.add(g);
    genreRow.replaceChildren(...inGenreOrder(found).map((g) => button(pick.genres.has(g) ? 'on' : '', () => {
      if (!pick.genres.delete(g)) pick.genres.add(g);
      draw();
    }, g)));
  };

  const draw = async () => {
    const current = ++drawing;
    const live = () => current === drawing && body.isConnected;
    const first = categories.find((c) => !isLocked(kind, c.id))?.id;
    const popular = hot.length > 0 && !pick.cats && !pick.genres.size; // the opening view of Movies
    const football = sports && !pick.cats && !pick.genres.size; // the opening view of Live
    const chosen = pick.cats ? [...pick.cats] : pick.genres.size || !first || popular || football ? [] : [first];
    const cats = chosen.filter((id) => names.has(id) && !isLocked(kind, id));
    catRow.replaceChildren(
      ...(hot.length ? [button(popular ? 'on' : '', () => { pick.cats = null; pick.genres.clear(); draw(); }, '🔥 Popular')] : []),
      ...(sports ? [button(football ? 'on' : '', () => { pick.cats = null; pick.genres.clear(); draw(); }, '⚽ Football')] : []),
      button(cats.length || popular || football ? '' : 'on', () => { pick.cats = new Set(); draw(); }, 'All'),
      ...categories.map((c) => button(cats.includes(c.id) ? 'on' : '', async () => {
        if (isLocked(kind, c.id) && !await askPin()) return;
        // The first tap swaps the default category; further taps add and remove.
        const next = new Set(pick.cats ? cats : []);
        if (!next.delete(c.id)) next.add(c.id);
        pick.cats = next;
        draw();
      }, isLocked(kind, c.id) ? `🔒 ${c.name}` : c.name)));
    drawGenres();
    body.replaceChildren(note('Loading…'));
    try {
      if (football) {
        const all = await source.items(kind);
        if (!live()) return;
        const hidden = new Set(categories.filter((c) => isLocked(kind, c.id)).map((c) => c.id));
        const groups = footballGroups(all.filter((i) => !hidden.has(i.category)), (i) => names.get(i.category));
        tools.replaceChildren(el('small', '', 'UK channels in English'));
        body.replaceChildren(...(groups.length ? groups.flatMap((g) => [el('h2', '', g.title), note(g.about), el('div', 'rows', ...g.items.map(channel))]) : [note('No UK football channels in this playlist.')]));
        full = all;
        drawGenres();
        return;
      }
      let items;
      if (popular) items = byPopularity((await Promise.all(hot.map((c) => source.items(kind, c.id)))).flat());
      else if (cats.length === 1 && !pick.genres.size) items = await source.items(kind, cats[0]);
      else {
        const hidden = new Set(categories.filter((c) => isLocked(kind, c.id)).map((c) => c.id));
        const wanted = new Set(cats);
        items = (await source.items(kind)).filter((i) => !hidden.has(i.category)
          && (!wanted.size || wanted.has(i.category))
          && (!pick.genres.size || genresOf(i, names.get(i.category)).some((g) => pick.genres.has(g))));
        items = englishFirst(items, (i) => names.get(i.category));
      }
      if (!live()) return;

      const sorts = sortsFor(items);
      const select = el('select', '', ...SORTS.filter((s) => sorts.includes(s) || s[0] === pick.sort).map(([id, label]) => Object.assign(el('option', '', label), { value: id })));
      select.value = pick.sort;
      select.setAttribute('aria-label', 'Sort');
      select.onchange = () => { pick.sort = select.value; draw(); };
      const changed = pick.cats !== null || pick.genres.size || pick.sort;
      tools.replaceChildren(el('small', '', `${items.length.toLocaleString()} title${items.length === 1 ? '' : 's'}`),
        ...(changed ? [button('clear', () => { pick.cats = null; pick.genres.clear(); pick.sort = ''; draw(); catRow.scrollLeft = genreRow.scrollLeft = 0; }, 'Clear filters')] : []),
        select);

      const box = kind === 'live' ? el('div', 'rows') : el('div', 'grid rise');
      body.replaceChildren(box);
      // Whatever the sort, other languages stay after English.
      if (items.length) paged(box, pick.sort ? englishFirst(sortItems(items, pick.sort), (i) => names.get(i.category)) : items, kind === 'live' ? channel : card);
      else body.replaceChildren(note(first ? 'Nothing matches these filters.' : 'Every category is locked.'));
      if (state.pin && cats.length === 1) {
        const key = catKey(kind, cats[0]);
        body.append(el('div', 'stack', button('pill plain', () => {
          state.locked = state.locked.includes(key) ? state.locked.filter((k) => k !== key) : [...state.locked, key];
          unlocked = false; pick.cats = null; save(); draw();
        }, state.locked.includes(key) ? 'Unlock this category' : `Lock ${names.get(cats[0])}`)));
      }

      // The full list is fetched once, after the first screen is up.
      if (!full) source.items(kind).then((all) => { if (body.isConnected) { full = all; drawGenres(); } }).catch(() => {});
    } catch (e) { if (live()) body.replaceChildren(note(e.message, true)); }
  };
  await draw();
}

const KINDS = [['live', 'Live'], ['movie', 'Movies'], ['series', 'Series']];
const SHOWN = 30; // of each group, until "Show all"
const indexes = new WeakMap(); // playlist -> { live, movie, series }
let query = '';

// Each full list is loaded and prepared once; typing then searches on the phone.
function indexOf(kind) {
  const from = source;
  if (!indexes.has(from)) indexes.set(from, {});
  const made = indexes.get(from);
  made[kind] ??= Promise.all([from.items(kind), from.categories(kind)])
    .then(([items, categories]) => {
      const names = new Map(categories.map((c) => [c.id, c.name]));
      return { index: buildIndex(items, (i) => names.get(i.category)), categories };
    })
    .catch((e) => { delete made[kind]; throw e; });
  return made[kind];
}

// Looks like a search field on the other screens and opens the real one.
const searchBar = () => button('search fake', () => go('search'), 'Search channels, movies, series');
const heading = (title) => [searchBar(), el('h1', '', title)];

function search() {
  ++turn;
  const input = Object.assign(el('input', 'search'), { type: 'search', placeholder: 'Channels, movies, series', value: query, enterKeyHint: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const results = el('div');
  let timer;
  let latest = 0;
  const run = async () => {
    query = input.value;
    const mine = ++latest;
    const current = () => mine === latest && results.isConnected;
    if (!query.trim()) return results.replaceChildren(note('Find a channel, a film or a show.'));
    if (!results.querySelector('.card')) results.replaceChildren(note('Searching… the first search loads your full list.'));
    try {
      const groups = await Promise.all(KINDS.map(async ([kind, title]) => {
        const { index, categories } = await indexOf(kind);
        const hidden = new Set(categories.filter((c) => isLocked(kind, c.id)).map((c) => c.id));
        return { kind, title, found: search_(index, query).filter((m) => !hidden.has(m.item.category)) };
      }));
      if (!current()) return;
      const out = [];
      for (const { title, found } of order(groups)) {
        const items = found.map((m) => m.item);
        const grid = el('div', 'grid', ...items.slice(0, SHOWN).map((i) => card(i)));
        out.push(el('h2', '', `${title} (${items.length.toLocaleString()})`), grid);
        if (items.length > SHOWN) {
          const more = button('pill plain', () => { more.parentNode.remove(); grid.replaceChildren(); paged(grid, items, (i) => card(i)); }, `Show all ${items.length.toLocaleString()}`);
          out.push(el('div', 'stack', more));
        }
      }
      results.replaceChildren(...(out.length ? out : [note('Nothing found. Check the spelling or try fewer words.')]));
    } catch (e) { if (current()) results.replaceChildren(note(e.message, true)); }
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 200); };
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
  view.replaceChildren(el('h1', '', 'Search'), input, results);
  run();
  if (!query) {
    input.focus();
    // Load the lists while the first word is being typed, so results appear at once.
    (async () => { for (const kind of ['series', 'movie', 'live']) await indexOf(kind).catch(() => {}); })();
  }
}

let shelf = 'live'; // which kind the Favorites screen shows

function favourites() {
  ++turn;
  const list = state.favs.filter((f) => f.kind === shelf && !isLocked(f.kind, f.category));
  const segments = el('div', 'segments', ...KINDS.map(([kind, title]) => button(kind === shelf ? 'on' : '', () => { shelf = kind; favourites(); }, title)));
  const box = el('div', shelf === 'live' ? 'rows' : 'grid');
  const at = scrollY;
  view.replaceChildren(el('h1', '', 'Favorites'), segments, box);
  if (list.length) paged(box, list, shelf === 'live' ? channel : card);
  else view.append(note('Nothing here yet. Tap ♡ on a title to keep it.'));
  scrollTo(0, at);
}

async function render() {
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === tab);
  $('barTitle').textContent = TITLES[tab];
  if (!state.playlists.length) return welcome();
  if (!source) return;
  if (tab === 'home') { ++turn; return home(); }
  if (tab === 'search') { if (!view.querySelector('input.search')) search(); return; }
  if (tab === 'favorites') return favourites();
  await browse(tab).catch((e) => view.replaceChildren(el('h1', '', TITLES[tab]), note(e.message, true)));
}

function go(next) {
  tab = next;
  view.replaceChildren();
  scrollTo(0, 0);
  render();
}
$('tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.tab); };
addEventListener('scroll', () => $('bar').classList.toggle('solid', scrollY > 24), { passive: true });

// ---- Playlists and settings ----

async function hash(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`goldentv:${text}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function askPin() {
  const entered = prompt('Enter parental PIN');
  if (entered !== null && await hash(entered) === state.pin) { unlocked = true; return true; }
  if (entered !== null) alert('Wrong PIN');
  return false;
}

function addForm() {
  const name = Object.assign(el('input'), { placeholder: 'My channels', autocomplete: 'off' });
  const url = Object.assign(el('input'), { type: 'url', placeholder: 'https://…', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const status = note('');
  const add = async (entry) => {
    status.className = 'note';
    status.textContent = 'Checking the playlist…';
    try {
      const opened = await openPlaylist(entry);
      account = await opened.check();
      if (!xtreamAccount(entry.url)) await opened.categories('live');
      source = opened;
      state.playlists.push(entry);
      state.sel = state.playlists.length - 1;
      save();
      sheet.close();
      go('home');
    } catch (e) { status.className = 'note bad'; status.textContent = e.message; }
  };
  const submit = el('button', 'pill', 'Add playlist');
  const form = el('form', '', el('label', '', 'Name', name), el('label', '', 'M3U address', url),
    el('div', 'stack', submit, button('pill plain', () => add({ name: 'Test channels', url: 'sample.m3u' }), 'Try with test channels')), status);
  form.onsubmit = (e) => { e.preventDefault(); if (url.value.trim()) add({ name: name.value.trim() || `Playlist ${state.playlists.length + 1}`, url: url.value.trim() }); };
  return form;
}

function welcome() {
  view.replaceChildren(el('h1', '', 'Your TV, in your pocket.'), note('Add the playlist address from your provider.'), addForm());
}

async function use(index) {
  state.sel = index;
  source = null;
  picks = {};
  account = '';
  save();
  const entry = state.playlists[index];
  if (!entry) return render();
  view.replaceChildren(el('h1', '', 'Golden TV'), note('Loading your playlist…'));
  try {
    source = await openPlaylist(entry);
    account = await source.check();
    render();
  } catch (e) {
    view.replaceChildren(el('h1', '', 'Golden TV'), note(e.message, true), el('div', 'stack', button('pill', () => use(index), 'Try again'), button('pill plain', settings, 'Playlists')));
  }
}

function settings() {
  const lists = el('div', 'rows', ...state.playlists.map((p, i) => button('row', () => { sheet.close(); tab = 'home'; use(i); }, el('span', '', el('b', '', p.name), el('small', '', i === state.sel ? 'In use' : 'Tap to use')))));
  const current = state.playlists[state.sel];
  const versionLine = note('');
  fetch('version.json').then((r) => r.json()).then((v) => { versionLine.textContent = `${native ? `App ${window.__app || 'older than 1.4'} · ` : ''}Screens version ${v.version}`; }).catch(() => {});
  showSheet(el('h2', '', 'Themes.'), themePicker(), el('h2', '', 'Playlists.'), lists,
    el('div', 'stack',
      current ? button('pill plain', () => { if (!confirm(`Remove "${current.name}"?`)) return; state.playlists.splice(state.sel, 1); sheet.close(); use(0); }, `Remove "${current.name}"`) : null,
      button('pill plain', async () => {
        if (state.pin && !await askPin()) return;
        const next = prompt(state.pin ? 'New PIN (leave empty to remove)' : 'Choose a PIN (4 or more digits)');
        if (next === null) return;
        if (next && !/^\d{4,}$/.test(next)) return alert('Use at least 4 digits.');
        state.pin = next ? await hash(next) : '';
        if (!state.pin) state.locked = [];
        unlocked = false; save(); settings();
      }, state.pin ? 'Change parental PIN' : 'Set a parental PIN')),
    el('h2', '', 'Add another.'), addForm(),
    el('h2', '', 'On your TV.'), note('Every film and episode has Cast to TV and AirPlay buttons, and so does the player. Keep the phone on the same Wi-Fi as the TV.'),
    ...(native ? [el('h2', '', 'App.'), el('div', 'stack', button('pill plain', () => { $('updateLine').textContent = 'Checking…'; native.postMessage({ cmd: 'update' }); }, 'Check for updates')), Object.assign(note(''), { id: 'updateLine' })] : []), versionLine);
}
$('gear').onclick = settings;

use(state.playlists[state.sel] ? state.sel : 0);
native?.postMessage({ cmd: 'ready' });
