const { pool } = require('../config/db');
const { artistKey, recommendationExclusions } = require('./artistPreference');

function searchText(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function historyVideo(row) {
  const duration = row.duration > 0
    ? `${Math.floor(row.duration / 60)}:${String(row.duration % 60).padStart(2, '0')}` : '';
  return {
    videoId: row.videoId,
    title: row.title,
    author: row.author,
    thumbnail: `https://i.ytimg.com/vi/${row.videoId}/hqdefault.jpg`,
    duration,
  };
}

async function getSearchHistory(accountId, query, database = pool) {
  const phrase = searchText(query);
  if (!phrase) return [];
  const { rows } = await database.query(`
    WITH matching AS (
      SELECT *, artist_key <> '' AND artist_key = $3 AS artist_match, search_title = $2 AS title_match
      FROM account_music_playbacks
      WHERE account_id = $1 AND personalization_eligible AND (
        strpos(' ' || search_title || ' ', ' ' || $2 || ' ') > 0 OR (artist_key <> '' AND artist_key = $3)
      )
    ), ranked AS (
      SELECT video_id, bool_or(artist_match) AS artist_match, bool_or(title_match) AS title_match,
        count(*) AS plays, sum(listened_ms) AS elapsed, max(last_heard_at) AS last_heard
      FROM matching GROUP BY video_id
      HAVING count(*) >= 2
      ORDER BY artist_match DESC, title_match DESC, plays DESC, elapsed DESC, last_heard DESC, video_id
      LIMIT 10
    )
    SELECT r.video_id AS "videoId", m.title, m.author, m.duration_seconds AS duration
    FROM ranked r CROSS JOIN LATERAL (
      SELECT title, author, duration_seconds FROM matching m WHERE m.video_id = r.video_id
      ORDER BY last_heard_at DESC, playback_id LIMIT 1
    ) m
    ORDER BY r.artist_match DESC, r.title_match DESC, r.plays DESC, r.elapsed DESC, r.last_heard DESC, r.video_id`,
  [accountId, phrase, artistKey({ author: query })]);
  return rows.map(historyVideo);
}

function memberIds(room) {
  return [...new Set([...room.members.values()].map(member => member.userId).filter(Boolean))].sort();
}

async function getRoomHistory(accounts, database) {
  const { rows } = await database.query(`
    WITH ranked AS (
      SELECT account_id, video_id, count(*) AS plays, max(last_heard_at) AS last_heard,
        row_number() OVER (PARTITION BY account_id ORDER BY count(*) DESC, max(last_heard_at) DESC, video_id) AS rank
      FROM account_music_playbacks WHERE account_id = ANY($1::uuid[]) AND personalization_eligible
      GROUP BY account_id, video_id
    )
    SELECT r.account_id AS "accountId", r.video_id AS "videoId", r.plays, m.title, m.author,
      m.artist_key AS "artistKey", m.duration_seconds AS duration
    FROM ranked r CROSS JOIN LATERAL (
      SELECT title, author, artist_key, duration_seconds FROM account_music_playbacks m
      WHERE m.account_id = r.account_id AND m.video_id = r.video_id AND m.personalization_eligible
      ORDER BY last_heard_at DESC, playback_id LIMIT 1
    ) m WHERE r.rank <= 100`, [accounts]);
  return rows;
}

async function choosePersonalizedSong(room, current, suggestions, database = pool) {
  const accounts = memberIds(room);
  if (!accounts.length) return undefined;
  let history = await getRoomHistory(accounts, database);
  const currentAccounts = memberIds(room);
  if (currentAccounts.join() !== accounts.join()) {
    if (!currentAccounts.length) return undefined;
    history = await getRoomHistory(currentAccounts, database);
    if (memberIds(room).join() !== currentAccounts.join()) return undefined;
  }

  const songs = new Map();
  const artists = new Map();
  const candidates = new Map(suggestions.map(song => [song.videoId, song]));
  for (const row of history) {
    if (!songs.has(row.videoId)) songs.set(row.videoId, new Map());
    songs.get(row.videoId).set(row.accountId, Number(row.plays));
    if (row.artistKey) {
      if (!artists.has(row.artistKey)) artists.set(row.artistKey, new Set());
      artists.get(row.artistKey).add(row.accountId);
    }
    if (!candidates.has(row.videoId)) candidates.set(row.videoId, historyVideo(row));
  }

  const excluded = recommendationExclusions(room, current);
  const minimumListeners = Math.min(2, currentAccounts.length);
  const currentArtist = artistKey(current);
  const ranked = [];
  for (const song of candidates.values()) {
    if (excluded.has(song.videoId)) continue;
    const listeners = songs.get(song.videoId) || new Map();
    const artist = artistKey(song);
    const artistListeners = artists.get(artist) || new Set();
    const overlap = new Set([...listeners.keys(), ...artistListeners]).size;
    if (overlap < minimumListeners) continue;
    const plays = [...listeners.values()].reduce((sum, count) => sum + Math.min(count, 10), 0);
    ranked.push({ song, overlap, sharedSong: listeners.size, sameArtist: Boolean(artist && artist === currentArtist), plays });
  }
  ranked.sort((a, b) => b.overlap - a.overlap || b.sharedSong - a.sharedSong
    || Number(b.sameArtist) - Number(a.sameArtist) || b.plays - a.plays);
  return ranked[0]?.song;
}

module.exports = { searchText, getSearchHistory, choosePersonalizedSong };
