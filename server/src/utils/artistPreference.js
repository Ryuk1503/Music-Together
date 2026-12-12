// YouTube cards expose channel names, not a verified recording-artist field.
// Normalize common artist-channel suffixes without guessing from song titles.
function artistKey(song) {
  const name = typeof song?.author === 'string' ? song.author : '';
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/(?:\s*[-–—|]?\s*(?:offic(?:ial|al)(?:\s+(?:channel|music))?|topic|vevo))+\s*$/i, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/^(unknown|variousartists|youtube)$/, '');
}

function rememberArtist(room, song) {
  const key = artistKey(song);
  if (key) {
    room.sessionArtists ??= new Set();
    room.sessionArtists.add(key);
  }
}

function chooseRecommendation(room, current, candidates, excluded, random = Math.random) {
  const currentArtist = artistKey(current);
  if (!currentArtist) return candidates.find(song => song.databaseFallback && !excluded.has(song.videoId));
  const currentGroup = [];
  const seen = new Set(excluded);
  for (const song of candidates) {
    if (seen.has(song.videoId)) continue;
    seen.add(song.videoId);
    const artist = artistKey(song);
    if (artist && artist === currentArtist) currentGroup.push(song);
  }
  return currentGroup.length ? currentGroup[Math.floor(random() * currentGroup.length)]
    : candidates.find(song => song.databaseFallback && !excluded.has(song.videoId));
}

function recommendationExclusions(room, current) {
  return new Set([
    ...(room.recentVideoIds || []),
    current.videoId,
    ...(room.songListening?.keys() || []),
    ...(room.blockedVideoIds || []),
    ...room.queue.map(song => song.videoId),
  ]);
}

async function getPopularSong(excluded, used, database = require('../config/db').pool) {
  const { rows } = await database.query(`
    SELECT s.video_id AS "videoId", s.raw_title AS title, s.artist AS author
    FROM music_songs s JOIN music_song_stats stats USING (video_id)
    WHERE stats.play_count > 0 AND NOT (s.video_id = ANY($1::text[]))
    ORDER BY (s.video_id = ANY($2::text[])), stats.play_count DESC, s.video_id
    LIMIT 1`, [[...excluded], used]);
  const song = rows[0];
  return song ? { ...song, thumbnail: `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`, databaseFallback: true } : undefined;
}

async function getRoomRecommendations(room, current, recommend, popular = getPopularSong, includeAll = false) {
  let candidates = [];
  try { candidates = await recommend(current.videoId); } catch { /* Try the local catalog. */ }
  const excluded = recommendationExclusions(room, current);
  const hasSuggestion = includeAll
    ? candidates.some(song => !excluded.has(song.videoId))
    : chooseRecommendation(room, current, candidates, excluded);
  if (hasSuggestion) return candidates;
  let song;
  try { song = await popular(excluded, room.fallbackVideoIds || []); }
  catch (error) { if (!includeAll) throw error; }
  return [...(includeAll ? candidates : []), ...(song ? [song] : [])];
}

function rememberRecommendation(room, song) {
  if (!song.databaseFallback) return;
  if (room.fallbackVideoIds?.includes(song.videoId)) room.fallbackVideoIds = [];
  room.fallbackVideoIds = [...(room.fallbackVideoIds || []), song.videoId];
}

module.exports = { artistKey, rememberArtist, chooseRecommendation, recommendationExclusions, getPopularSong, getRoomRecommendations, rememberRecommendation };
