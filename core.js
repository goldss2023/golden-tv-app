// Playlist parsing and library logic. Mirrored by android/.../Core.kt.

export class PlaylistError extends Error {}

const SCHEMES = /^(https?|rtsp):$/;
const MOVIE_EXT = /\.(mp4|mkv|avi|mov|m4v|webm)$/i;
const EPISODE = /^(.*?)[\s._-]*\bS(\d{1,2})\s*E(\d{1,3})\b/i;

// Index of the comma that ends the #EXTINF attributes (commas inside quotes don't count).
function titleComma(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ',' && !quoted) return i;
  }
  return -1;
}

export function kindOf(name, url) {
  let path = '';
  try { path = new URL(url).pathname; } catch { /* keep empty */ }
  if (/\/series\//i.test(path) || EPISODE.test(name)) return 'series';
  if (/\/movie\//i.test(path) || MOVIE_EXT.test(path)) return 'movie';
  return 'live';
}

export function showName(name) {
  const m = EPISODE.exec(name);
  return m && m[1].trim() ? m[1].trim() : name;
}

export function parsePlaylist(text, baseUrl) {
  text = text.replace(/^﻿/, '');
  const head = text.slice(0, 2000).trimStart();
  if (head.startsWith('<')) throw new PlaylistError('That address returned a web page, not a playlist.');
  if (/^#EXT-X-(TARGETDURATION|STREAM-INF)/m.test(text)) {
    // A single HLS stream was entered instead of a channel list.
    if (!baseUrl) throw new PlaylistError('This is a single video stream, not a channel list.');
    return { channels: [{ name: 'Stream', url: baseUrl, group: 'Ungrouped', logo: '', kind: 'live', userAgent: '', referrer: '' }], skipped: 0 };
  }
  const channels = [];
  let skipped = 0;
  let info = null;
  let extGroup = '';
  let userAgent = '';
  let referrer = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const comma = titleComma(line);
      const attrs = {};
      for (const m of line.slice(0, comma < 0 ? line.length : comma).matchAll(/([\w-]+)="([^"]*)"/g)) attrs[m[1].toLowerCase()] = m[2];
      info = {
        name: (comma < 0 ? '' : line.slice(comma + 1).trim()) || attrs['tvg-name'] || '',
        group: attrs['group-title'] || '',
        logo: attrs['tvg-logo'] || '',
      };
    } else if (line.startsWith('#EXTGRP:')) {
      extGroup = line.slice(8).trim();
    } else if (line.startsWith('#EXTVLCOPT:')) {
      const [key, ...rest] = line.slice(11).split('=');
      if (key === 'http-user-agent') userAgent = rest.join('=');
      if (key === 'http-referrer') referrer = rest.join('=');
    } else if (!line.startsWith('#')) {
      let url = null;
      try {
        // Without a base only absolute addresses are valid.
        const u = baseUrl ? new URL(line, baseUrl) : new URL(line);
        if (SCHEMES.test(u.protocol)) url = u.href;
      } catch { /* not a URL */ }
      if (url) {
        const name = info?.name || decodeURIComponent(url.split('?')[0].split('/').pop() || 'Channel');
        channels.push({ name, url, group: info?.group || extGroup || 'Ungrouped', logo: info?.logo || '', kind: kindOf(name, url), userAgent, referrer });
      } else skipped++;
      info = null; extGroup = ''; userAgent = ''; referrer = '';
    }
  }
  if (!channels.length) throw new PlaylistError('No playable entries found. Check that the address is an M3U playlist.');
  return { channels, skipped };
}

export function filterChannels(channels, { tab = 'live', group = '', query = '', favorites = new Set(), recents = [], hidden = new Set() } = {}) {
  const q = query.trim().toLowerCase();
  let list;
  if (tab === 'recent') list = recents.map((u) => channels.find((c) => c.url === u)).filter(Boolean);
  else if (tab === 'favorites') list = channels.filter((c) => favorites.has(c.url));
  else list = channels.filter((c) => c.kind === tab);
  return list.filter((c) => !hidden.has(c.group) && (!group || c.group === group) && (!q || c.name.toLowerCase().includes(q)));
}

// DLNA "protocolInfo" MIME type for a stream address.
export function mimeOf(url) {
  const path = url.split('?')[0].toLowerCase();
  if (path.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (path.endsWith('.mpd')) return 'application/dash+xml';
  if (path.endsWith('.mkv')) return 'video/x-matroska';
  if (path.endsWith('.webm')) return 'video/webm';
  if (path.endsWith('.ts')) return 'video/mp2t';
  return 'video/mp4';
}
