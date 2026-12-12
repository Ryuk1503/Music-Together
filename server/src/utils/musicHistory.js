const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pool } = require('../config/db');
const { artistKey } = require('./artistPreference');
const { searchText } = require('./listeningPersonalization');
const { durationSeconds } = require('./autoplay');
const LISTENING_BUCKET_MS = 15 * 60 * 1000;

function initMusicHistory(database) {
  return database.query(fs.readFileSync(path.join(__dirname, '../config/musicHistory.sql'), 'utf8'));
}

async function savePlayback({ playbackId, song, sessionId, listenedMs, accountId, roomPlaybackId, listeningSpans = [] }, database = pool) {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '5s'");
    await client.query(`INSERT INTO music_songs(video_id,raw_title,artist) VALUES($1,$2,$3)
      ON CONFLICT(video_id) DO UPDATE SET updated_at=NOW()`,
    [song.videoId, song.title || song.videoId, song.author || null]);
    await client.query(`INSERT INTO music_playbacks(playback_id,video_id,room_session_id,listened_ms)
      VALUES($1,$2,$3,$4) ON CONFLICT(playback_id) DO UPDATE SET
      listened_ms=GREATEST(music_playbacks.listened_ms,EXCLUDED.listened_ms),last_heard_at=NOW()
      WHERE music_playbacks.video_id=EXCLUDED.video_id AND music_playbacks.room_session_id=EXCLUDED.room_session_id`,
    [playbackId, song.videoId, sessionId, listenedMs]);
    const duration = Math.floor(durationSeconds(song.duration));
    if (accountId && roomPlaybackId && listenedMs >= (duration && duration < 30 ? duration * 800 : 30000)) {
      const title = song.title || song.videoId;
      await client.query(`INSERT INTO account_music_playbacks
        (account_id, playback_id, video_id, title, author, search_title, artist_key, duration_seconds, listened_ms, personalization_eligible)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT (account_id, playback_id) DO UPDATE
        SET listened_ms=EXCLUDED.listened_ms, last_heard_at=NOW()
        WHERE account_music_playbacks.video_id=EXCLUDED.video_id
          AND account_music_playbacks.listened_ms < EXCLUDED.listened_ms`,
      [accountId, roomPlaybackId, song.videoId, title, song.author || '', searchText(title),
        artistKey(song), duration, listenedMs, song.personalizationEligible !== false]);
    }
    if (accountId && roomPlaybackId && listeningSpans.length) {
      await client.query(`WITH spans AS (
        SELECT start_ms, end_ms FROM unnest($5::bigint[], $6::bigint[]) AS s(start_ms, end_ms)
      ), slices AS (
        SELECT bucket * $7::bigint AS bucket_start_ms,
          int8range(GREATEST(start_ms, bucket * $7::bigint), LEAST(end_ms, (bucket + 1) * $7::bigint)) AS span
        FROM spans CROSS JOIN LATERAL generate_series(start_ms / $7::bigint, (end_ms - 1) / $7::bigint) AS b(bucket)
      )
      INSERT INTO account_listening_intervals AS saved
        (account_id, room_playback_id, room_session_id, video_id, bucket_start_ms, listened_ranges)
      SELECT $1, $2, $3, $4, bucket_start_ms, range_agg(span)
      FROM slices GROUP BY bucket_start_ms ORDER BY bucket_start_ms
      ON CONFLICT (account_id, bucket_start_ms, room_playback_id) DO UPDATE
      SET listened_ranges = saved.listened_ranges + EXCLUDED.listened_ranges
      WHERE NOT (saved.listened_ranges @> EXCLUDED.listened_ranges)`,
      [accountId, roomPlaybackId, sessionId, song.videoId,
        listeningSpans.map(([start]) => start), listeningSpans.map(([, end]) => end), LISTENING_BUCKET_MS]);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

// Each room serializes writes and retains checkpoints across socket reconnects.
function createHistoryRecorder(save = savePlayback, now = Date.now) {
  let busy = false;
  let retryTimer;
  const pending = new Map();
  const progress = new Map();
  function enqueue(key, entry) {
    const queued = pending.get(key);
    pending.set(key, queued ? {
      ...(queued.listenedMs > entry.listenedMs ? queued : entry),
      listeningSpans: [...queued.listeningSpans, ...entry.listeningSpans],
      retries: Math.max(queued.retries, entry.retries),
    } : entry);
    if (pending.size > 100) pending.delete(pending.keys().next().value);
  }
  async function drain() {
    if (busy || retryTimer) return;
    busy = true;
    const failed = [];
    try {
      while (pending.size) {
        const [key, entry] = pending.entries().next().value;
        pending.delete(key);
        try { await save(entry); }
        catch {
          if (entry.retries < 2) failed.push([key, { ...entry, retries: entry.retries + 1 }]);
          else console.error('[music:history] write failed after retries');
        }
      }
    } finally {
      busy = false;
      for (const [key, entry] of failed) enqueue(key, entry);
      if (pending.size) {
        retryTimer = setTimeout(() => { retryTimer = null; void drain(); }, 1000);
        retryTimer.unref();
      }
    }
  }
  return (room, user, payload) => {
    const song = room?.queue[room.currentIndex];
    if (!song || !payload || payload.videoId !== song.videoId ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payload.playbackId) ||
      !Number.isSafeInteger(payload.listenedMs) || payload.listenedMs < 0 || payload.listenedMs > 86400000) return;
    const time = now();
    if (room.historyPlayback?.song !== song) room.historyPlayback = { song, id: randomUUID() };
    const roomPlaybackId = room.historyPlayback.id;
    const key = `${user.userId}:${payload.playbackId}`;
    const previous = progress.get(key);
    if (previous && (previous.videoId !== song.videoId || previous.sessionId !== room.sessionId ||
      payload.listenedMs < previous.total || payload.listenedMs - previous.total > time - previous.at + 5000)) return;
    if (!previous && payload.listenedMs > 30000) return;
    // Anchor the reported increase to the server's most recent sample window.
    const elapsed = previous?.roomPlaybackId === roomPlaybackId
      ? Math.min(payload.listenedMs - previous.total, time - previous.at) : 0;
    progress.set(key, { videoId: song.videoId, sessionId: room.sessionId, roomPlaybackId, total: payload.listenedMs, at: time });
    if (progress.size > 500) progress.delete(progress.keys().next().value);
    enqueue(`${roomPlaybackId}:${key}`, {
      playbackId: payload.playbackId, song: { ...song }, sessionId: room.sessionId,
      accountId: user.userId, roomPlaybackId, listenedMs: payload.listenedMs,
      listeningSpans: elapsed > 0 ? [[time - elapsed, time]] : [], retries: 0 });
    void drain();
  };
}
module.exports = { initMusicHistory, savePlayback, createHistoryRecorder };
