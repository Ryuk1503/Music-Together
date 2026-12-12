const { changed } = require('./roomManager');
const { randomUUID } = require('node:crypto');
const { durationSeconds } = require('./autoplay');

const ENABLED = true;
const INITIAL_CHANCE = 0.03; // 3% on first song
const STEP_CHANCE = 0.03;    // +3% after each missed song (3% -> 6% -> 9% -> ...)
const MAX_CHANCE = 1.0;
const TRIGGER_WINDOW_SECONDS = 10;
const MAX_QUEUE_SIZE = 200;

const CHRISTMAS_SONGS = [
  {
    videoId: 'KypuJGsZ8pQ',
    title: 'Ngọt - Em Trang Trí',
    author: 'Ngọt',
    duration: '3:29',
    thumbnail: 'https://i.ytimg.com/vi/KypuJGsZ8pQ/hqdefault.jpg',
  },
  {
    videoId: 'uAywPOLQ3Z4',
    title: 'The Cassette - December',
    author: 'The Cassette',
    duration: '3:54',
    thumbnail: 'https://i.ytimg.com/vi/uAywPOLQ3Z4/hqdefault.jpg',
  },
  {
    videoId: 'apuvocdbcXU',
    title: 'Dấu Vân Tay - Giáng Sinh Tuyệt Vời',
    author: 'Dấu Vân Tay',
    duration: '4:32',
    thumbnail: 'https://i.ytimg.com/vi/apuvocdbcXU/hqdefault.jpg',
  },
  {
    videoId: 'tIRcoEg2V_Q',
    title: 'Lope Dope - Nốt Đêm Nay',
    author: 'Lope Dope',
    duration: '4:28',
    thumbnail: 'https://i.ytimg.com/vi/tIRcoEg2V_Q/hqdefault.jpg',
  },
  {
    videoId: 'bOvd6IwT6LE',
    title: 'The Sans - Đã Đến Giờ',
    author: 'The Sans',
    duration: '4:23',
    thumbnail: 'https://i.ytimg.com/vi/bOvd6IwT6LE/hqdefault.jpg',
  },
];

const CHRISTMAS_VIDEO_IDS = new Set(CHRISTMAS_SONGS.map(song => song.videoId));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isChristmasEasterEggVideo(videoId) {
  return typeof videoId === 'string' && CHRISTMAS_VIDEO_IDS.has(videoId);
}

async function getUserChristmasProgress(db, accountId) {
  const ids = CHRISTMAS_SONGS.map(song => song.videoId);
  const total = ids.length;
  if (!db || !UUID_RE.test(String(accountId || '')) || !total) {
    return { heardCount: 0, total, unlocked: false };
  }
  const { rows } = await db.query(
    'SELECT COUNT(DISTINCT video_id)::int AS heard_count FROM account_christmas_easter_eggs WHERE account_id = $1 AND video_id = ANY($2::text[])',
    [accountId, ids]
  );
  const heardCount = rows[0]?.heard_count || 0;
  return { heardCount, total, unlocked: heardCount >= total };
}

async function initChristmasEasterEggs(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS account_christmas_easter_eggs (
      account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      video_id TEXT NOT NULL CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
      heard_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, video_id)
    );
  `);
}

function roomUserIds(room) {
  return [...new Set(
    [...room.members.values()]
      .map(member => String(member.userId || ''))
      .filter(id => UUID_RE.test(id))
  )];
}

async function getHeardByAllVideoIds(db, userIds) {
  if (!db || !userIds.length) return new Set();
  const { rows } = await db.query(
    `SELECT video_id
     FROM account_christmas_easter_eggs
     WHERE account_id = ANY($1::uuid[])
     GROUP BY video_id
     HAVING COUNT(DISTINCT account_id) >= $2`,
    [userIds, userIds.length]
  );
  return new Set(rows.map(row => row.video_id));
}

async function recordEasterEggHeard(db, userIds, videoId) {
  if (!db || !userIds.length || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
  await db.query(
    `INSERT INTO account_christmas_easter_eggs (account_id, video_id)
     SELECT unnest($1::uuid[]), $2
     ON CONFLICT (account_id, video_id) DO NOTHING`,
    [userIds, videoId]
  );
}

async function maybeTriggerChristmasEasterEgg(room, {
  db,
  notify = () => {},
  isCurrent = () => true,
  now = Date.now(),
  random = Math.random,
  songs = CHRISTMAS_SONGS,
} = {}) {
  if (!ENABLED || !songs.length) return null;
  const current = room.queue[room.currentIndex];
  if (!current || room.playbackMode === 'repeat' || !room.isPlaying || room.ending || !room.members.size) return null;
  if (room.easterEggCheckedSong === current || room.easterEggInFlight) return null;

  const duration = room.audioClock?.song === current ? room.audioClock.duration : durationSeconds(current.duration);
  const position = room.currentTime + Math.max(0, now - room.lastSyncedAt) / 1000;
  if (!duration || duration - position > TRIGGER_WINDOW_SECONDS) return null;

  // Mark checked once per song so the 1s server timer doesn't roll 10 times in the last 10s.
  room.easterEggCheckedSong = current;

  // Don't chain an Easter Egg immediately after another Easter Egg.
  if (current.easterEgg === 'christmas' || isChristmasEasterEggVideo(current.videoId)) return null;

  const chance = typeof room.easterEggChance === 'number' ? room.easterEggChance : INITIAL_CHANCE;
  if (random() >= chance) {
    room.easterEggChance = Math.min(MAX_CHANCE, Number((chance + STEP_CHANCE).toFixed(4)));
    return null;
  }

  // Rolled a hit! Find songs that AT LEAST ONE current member in this room has NOT heard yet.
  room.easterEggInFlight = true;
  try {
    const userIds = roomUserIds(room);
    const heardByAll = await getHeardByAllVideoIds(db, userIds);
    if (!isCurrent() || room.ending || room.playbackMode === 'repeat' || !room.isPlaying ||
        !room.members.size || room.queue[room.currentIndex] !== current) {
      return null;
    }

    const upcomingIds = new Set(room.queue.slice(room.currentIndex).map(item => item.videoId));
    const eligible = songs.filter(song => !heardByAll.has(song.videoId) && !upcomingIds.has(song.videoId));
    if (!eligible.length) {
      room.easterEggChance = INITIAL_CHANCE;
      return null;
    }

    const chosen = eligible[Math.floor(random() * eligible.length)];
    if (room.queue.length >= MAX_QUEUE_SIZE && room.currentIndex > 0) {
      room.queue.splice(0, room.currentIndex);
      room.currentIndex = 0;
    }
    if (room.queue.length >= MAX_QUEUE_SIZE) return null;

    const entry = {
      ...chosen,
      queueId: randomUUID(),
      addedBy: 'Quà Giáng Sinh',
      recommended: true,
      easterEgg: 'christmas',
    };
    room.queue.splice(room.currentIndex + 1, 0, entry);
    room.queueVersion = (room.queueVersion || 0) + 1;
    room.easterEggChance = INITIAL_CHANCE;
    changed();

    // Persist for all current room members so none of them will roll this song again in any session.
    const latestUserIds = roomUserIds(room);
    await recordEasterEggHeard(db, latestUserIds, chosen.videoId).catch(error => {
      console.error('Christmas easter egg record failed:', error.message);
    });

    notify(entry);
    return entry;
  } finally {
    room.easterEggInFlight = false;
  }
}

module.exports = {
  CHRISTMAS_SONGS,
  CHRISTMAS_VIDEO_IDS,
  INITIAL_CHANCE,
  STEP_CHANCE,
  isChristmasEasterEggVideo,
  getUserChristmasProgress,
  initChristmasEasterEggs,
  recordEasterEggHeard,
  maybeTriggerChristmasEasterEgg,
};
