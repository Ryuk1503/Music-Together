const { pool } = require('../config/db');
const { summaryArtists } = require('./summaryArtists');

function leaderboardSongTitle(rawTitle, artists) {
  const key = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/[^\p{L}\p{N}]/gu, '');
  const names = new Set([...artists.values()].map(artist => key(artist.name)));
  const title = rawTitle
    .replace(/\s*[([]\s*(?:offic(?:ial|al)|music\s+video|mv|lyrics?|audio|visuali[sz]er|video|ft\.?|feat\.?|featuring)\b[^)\]]*[)\]]/giu, '')
    .replace(/\s+(?:offic(?:ial|al)(?:\s+(?:music\s+video|video|audio|lyrics?|visuali[sz]er))?|music\s+video|lyrics?\s+video)\s*$/iu, '')
    .split(/\s+[-–—]\s+|\s*\|\s*/u)
    .map(part => part.trim())
    .filter(part => part && !/^(?:offic(?:ial|al)(?:\s+.*)?|music\s+video|mv|lyrics?|audio|visuali[sz]er)$/iu.test(part))
    .filter(part => {
      const credits = part.split(/\s+(?:ft\.?|feat\.?|featuring|x|×)\s+|\s*[,&]\s*/iu);
      return !names.has(key(part)) && !names.has(key(credits[0]));
    })
    .map(part => part.replace(/\s+(?:ft\.?|feat\.?|featuring)\s+.+$/iu, '').trim())
    .join(' - ');
  return title || rawTitle;
}

async function saveSession(room, database = pool) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '5s'");
    const inserted = await client.query('INSERT INTO listening_sessions (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [room.sessionId]);
    if (inserted.rowCount) {
      for (const [key, artist] of room.artistListening || []) {
        const elapsed = Math.floor(artist.elapsedMs);
        if (elapsed > 0) await client.query(
          'INSERT INTO session_artist_listening (session_id, artist_key, artist_name, elapsed_ms) VALUES ($1, $2, $3, $4)',
          [room.sessionId, key, artist.name, elapsed]);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function getLeaderboard(database = pool) {
  // One source of truth: persisted listening checkpoints, including ongoing rooms.
  const result = await database.query(`
    SELECT s.artist, s.video_id, s.raw_title, SUM(p.listened_ms)::text AS elapsed,
      COUNT(*) FILTER (WHERE p.listened_ms >= 30000)::text AS play_count
    FROM music_playbacks p JOIN music_songs s USING(video_id)
    WHERE p.listened_ms > 0 AND s.artist IS NOT NULL
    GROUP BY s.artist, s.video_id, s.raw_title
  `);
  const totals = new Map();
  for (const row of result.rows) {
    const artists = new Map();
    // Explicit featuring credits count for each artist; preserve band ampersands.
    for (const name of row.artist.split(/\s+(?:feat\.?|ft\.?|featuring)\s+/iu)) {
      for (const artist of summaryArtists({ author: name, channelNames: [name], title: '' })) artists.set(artist.key, artist);
    }
    const title = leaderboardSongTitle(row.raw_title, artists);
    for (const artist of artists.values()) {
      const total = totals.get(artist.key) || { ...artist, elapsedMs: 0 };
      total.elapsedMs += Number(row.elapsed);
      const song = { videoId: row.video_id, title, playCount: Number(row.play_count) };
      if (!total.topSong || song.playCount > total.topSong.playCount ||
          (song.playCount === total.topSong.playCount && song.videoId < total.topSong.videoId)) total.topSong = song;
      totals.set(artist.key, total);
    }
  }
  return [...totals.values()].sort((a, b) => b.elapsedMs - a.elapsedMs || a.key.localeCompare(b.key)).slice(0, 3);
}
module.exports = { saveSession, getLeaderboard };
