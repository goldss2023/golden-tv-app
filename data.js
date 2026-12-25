// One shape for both kinds of playlist. An Xtream link is read a category at a time, so a huge list stays fast on a phone.
import { parsePlaylist, showName } from './core.js';

// Requests go through the app (or the preview server), because providers do not allow browsers to ask directly.
async function get(url, text = false) {
  const res = await fetch(`proxy?u=${encodeURIComponent(url)}`).catch(() => { throw new Error('Could not reach the playlist server. Check your internet connection.'); });
  if (!res.ok) throw new Error(`The playlist server answered with error ${res.status}.`);
  if (text) return res.text();
  return res.json().catch(() => { throw new Error('The provider sent an unreadable answer. Try again.'); });
}

export function xtreamAccount(url) {
  try {
    const u = new URL(url);
    const username = u.searchParams.get('username');
    const password = u.searchParams.get('password');
    if (!/\/get\.php$/i.test(u.pathname) || !username || !password) return null;
    return { base: u.origin + u.pathname.replace(/\/get\.php$/i, ''), username, password };
  } catch { return null; }
}

function xtream({ base, username, password }) {
  const cache = new Map();
  const lists = new Map(); // the same list is shaped only once
  const auth = `${encodeURIComponent(username)}/${encodeURIComponent(password)}`;
  const ask = (action, extra = {}) => {
    const q = new URLSearchParams({ username, password, ...(action && { action }), ...extra });
    const key = `${action}${JSON.stringify(extra)}`;
    if (!cache.has(key)) cache.set(key, get(`${base}/player_api.php?${q}`).catch((e) => { cache.delete(key); throw e; }));
    return cache.get(key);
  };
  const names = { live: ['get_live_categories', 'get_live_streams'], movie: ['get_vod_categories', 'get_vod_streams'], series: ['get_series_categories', 'get_series'] };
  const shape = (kind) => (s) => ({
    kind,
    name: String(s.name ?? 'Unnamed'),
    logo: s.stream_icon || s.cover || '',
    category: String(s.category_id),
    genre: s.genre || '',
    released: s.releaseDate || s.release_date || s.releasedate || s.year || '',
    added: Number(s.added || s.last_modified) || 0,
    rating: Number(s.rating) || 0,
    ...(kind === 'series' ? { seriesId: s.series_id, key: `series:${s.series_id}` }
      : { url: `${base}/${kind === 'live' ? 'live' : 'movie'}/${auth}/${s.stream_id}.${kind === 'live' ? 'm3u8' : s.container_extension || 'mp4'}`, streamId: s.stream_id }),
  });
  const withKey = (item) => ({ key: item.url, ...item });
  return {
    async check() {
      const { user_info: user } = await ask('');
      if (!user || !Number(user.auth)) throw new Error('The provider rejected the username or password in this link.');
      if (user.status && user.status !== 'Active') throw new Error(`The provider says this subscription is "${user.status}".`);
      return user.exp_date ? `Subscription ends ${new Date(user.exp_date * 1000).toISOString().slice(0, 10)}` : '';
    },
    async categories(kind) { return (await ask(names[kind][0])).map((c) => ({ id: String(c.category_id), name: c.category_name })); },
    async items(kind, category) {
      const key = `${kind}:${category || ''}`;
      if (!lists.has(key)) lists.set(key, (await ask(names[kind][1], category ? { category_id: category } : {})).map(shape(kind)).map(withKey));
      return lists.get(key);
    },
    async movie(item) {
      const { info = {} } = await ask('get_vod_info', { vod_id: item.streamId }).catch(() => ({}));
      return { plot: info.plot || info.description || '', facts: [info.releasedate?.slice(0, 4), info.genre, info.duration].filter(Boolean).join(' · '), backdrop: info.backdrop_path?.[0] || '' };
    },
    async show(item) {
      const data = await ask('get_series_info', { series_id: item.seriesId });
      const episodes = Object.values(data.episodes || {}).flat().map((e) => ({
        kind: 'series',
        name: e.title || `${item.name} S${e.season}E${e.episode_num}`,
        season: Number(e.season),
        logo: e.info?.movie_image || item.logo,
        url: `${base}/series/${auth}/${e.id}.${e.container_extension || 'mp4'}`,
        show: item.name,
        seriesId: item.seriesId, // so the next episodes are known when one is resumed by itself
      })).map(withKey);
      return { plot: data.info?.plot || '', facts: [data.info?.releaseDate?.slice(0, 4), data.info?.genre].filter(Boolean).join(' · '), backdrop: data.info?.backdrop_path?.[0] || '', episodes };
    },
  };
}

function m3u(url, text) {
  const { channels } = parsePlaylist(text, url || undefined);
  const byKind = { live: [], movie: [], series: [] };
  const shows = new Map();
  for (const c of channels) {
    const item = { ...c, key: c.url, category: c.group };
    if (c.kind !== 'series') { byKind[c.kind].push(item); continue; }
    const name = showName(c.name);
    if (!shows.has(name)) {
      shows.set(name, { kind: 'series', name, logo: c.logo, category: c.group, key: `series:${name}`, seriesId: name, episodes: [] });
      byKind.series.push(shows.get(name));
    }
    shows.get(name).episodes.push({ ...item, seriesId: name, show: name, season: Number(/S(\d{1,2})\s*E\d/i.exec(c.name)?.[1] ?? 1) });
  }
  return {
    async check() { return ''; },
    async categories(kind) { return [...new Set(byKind[kind].map((i) => i.category))].map((id) => ({ id, name: id })); },
    async items(kind, category) { return category ? byKind[kind].filter((i) => i.category === category) : byKind[kind]; },
    async movie() { return { plot: '', facts: '', backdrop: '' }; },
    async show(item) { return { plot: '', facts: '', backdrop: '', episodes: (shows.get(item.seriesId) || item).episodes || [] }; },
  };
}

export async function openPlaylist({ url }) {
  const account = xtreamAccount(url);
  if (account) return xtream(account);
  if (url === 'sample.m3u') return m3u('', await (await fetch('sample.m3u')).text());
  return m3u(url, await get(url, true));
}
