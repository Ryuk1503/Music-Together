const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  CHRISTMAS_SONGS,
  INITIAL_CHANCE,
  STEP_CHANCE,
  isChristmasEasterEggVideo,
  getUserChristmasProgress,
  maybeTriggerChristmasEasterEgg,
} = require('./christmasEasterEgg');

function makeFakeDb(initialHeard = []) {
  const rows = new Set(initialHeard.map(([u, v]) => `${u}|${v}`));
  return {
    rows,
    async query(sql, params) {
      if (sql.includes('HAVING COUNT(DISTINCT account_id)')) {
        const users = new Set(params[0]);
        const needed = params[1];
        const counts = new Map();
        for (const entry of rows) {
          const [u, v] = entry.split('|');
          if (users.has(u)) {
            if (!counts.has(v)) counts.set(v, new Set());
            counts.get(v).add(u);
          }
        }
        const heardByAll = [...counts.entries()]
          .filter(([, set]) => set.size >= needed)
          .map(([video_id]) => ({ video_id }));
        return { rows: heardByAll };
      }
      if (sql.includes('COUNT(DISTINCT video_id)')) {
        const userId = params[0];
        const allowed = new Set(params[1]);
        const found = new Set();
        for (const entry of rows) {
          const [u, v] = entry.split('|');
          if (u === userId && allowed.has(v)) found.add(v);
        }
        return { rows: [{ heard_count: found.size }] };
      }
      if (sql.includes('INSERT INTO account_christmas_easter_eggs')) {
        for (const u of params[0]) rows.add(`${u}|${params[1]}`);
        return { rowCount: params[0].length };
      }
      return { rows: [] };
    },
  };
}

function makeRoom(song, members = ['11111111-1111-4111-8111-111111111111']) {
  return {
    id: 'test-room',
    isPlaying: true,
    ending: false,
    playbackMode: 'off',
    currentIndex: 0,
    currentTime: 195, // 5s left on a 200s song
    lastSyncedAt: Date.now(),
    queue: [song, { videoId: 'zzzzzzzzzzz', title: 'Queued Next', duration: 200 }],
    members: new Map(members.map((id, i) => [`sock-${i}`, { userId: id, username: `User${i}` }])),
  };
}

test('pity escalates on miss, rolls only once per song, inserts next on hit, and resets chance', async () => {
  const u1 = '11111111-1111-4111-8111-111111111111';
  const db = makeFakeDb();
  const s1 = { videoId: 'aaaaaaaaaaa', title: 'Song 1', duration: 200 };
  const room = makeRoom(s1, [u1]);

  // First song misses (0.99 >= 0.03) -> chance increases to 0.06
  assert.equal(await maybeTriggerChristmasEasterEgg(room, { db, random: () => 0.99 }), null);
  assert.equal(room.easterEggChance, Number((INITIAL_CHANCE + STEP_CHANCE).toFixed(4)));

  // Calling again during the same 10s window of song 1 must NOT re-roll or increase chance
  assert.equal(await maybeTriggerChristmasEasterEgg(room, { db, random: () => 0.0 }), null);
  assert.equal(room.easterEggChance, Number((INITIAL_CHANCE + STEP_CHANCE).toFixed(4)));

  // Advance to song 2 -> hits (0.01 < 0.06) -> inserts into slot currentIndex + 1, resets chance
  const s2 = { videoId: 'bbbbbbbbbbb', title: 'Song 2', duration: 200 };
  room.queue = [s2, { videoId: 'zzzzzzzzzzz', title: 'User Queued', duration: 200 }];
  room.currentIndex = 0;
  let notified = false;
  const hit = await maybeTriggerChristmasEasterEgg(room, {
    db,
    random: () => 0.01,
    notify: () => { notified = true; },
  });
  assert.ok(hit);
  assert.equal(notified, true);
  assert.equal(room.easterEggChance, INITIAL_CHANCE);
  assert.equal(room.queue[1].videoId, hit.videoId);
  assert.equal(room.queue[1].easterEgg, 'christmas');
  assert.equal(room.queue[2].videoId, 'zzzzzzzzzzz', 'existing queued song is shifted, not overwritten');
  assert.ok(db.rows.has(`${u1}|${hit.videoId}`), 'persisted for member in DB');
});

test('rolls any Christmas song that at least one room member has NOT heard yet', async () => {
  const u1 = '11111111-1111-4111-8111-111111111111';
  const u2 = '22222222-2222-4222-8222-222222222222';
  // u1 heard all 5; u2 heard songs 0,1,2,3 -> song 4 is STILL eligible because u2 has not heard it!
  const db = makeFakeDb([
    [u1, CHRISTMAS_SONGS[0].videoId],
    [u1, CHRISTMAS_SONGS[1].videoId],
    [u1, CHRISTMAS_SONGS[2].videoId],
    [u1, CHRISTMAS_SONGS[3].videoId],
    [u1, CHRISTMAS_SONGS[4].videoId],
    [u2, CHRISTMAS_SONGS[0].videoId],
    [u2, CHRISTMAS_SONGS[1].videoId],
    [u2, CHRISTMAS_SONGS[2].videoId],
    [u2, CHRISTMAS_SONGS[3].videoId],
  ]);
  const room = makeRoom({ videoId: 'aaaaaaaaaaa', title: 'Song 1', duration: 200 }, [u1, u2]);
  const hit = await maybeTriggerChristmasEasterEgg(room, { db, random: () => 0.0 });
  assert.equal(hit.videoId, CHRISTMAS_SONGS[4].videoId);
  assert.ok(db.rows.has(`${u1}|${CHRISTMAS_SONGS[4].videoId}`));
  assert.ok(db.rows.has(`${u2}|${CHRISTMAS_SONGS[4].videoId}`));

  // Next room with same members -> now BOTH have heard all 5 -> returns null!
  const room2 = makeRoom({ videoId: 'ccccccccccc', title: 'Song 3', duration: 200 }, [u1, u2]);
  assert.equal(await maybeTriggerChristmasEasterEgg(room2, { db, random: () => 0.0 }), null);
});

test('recognizes manual Easter Egg video IDs and tracks unlock progress accurately', async () => {
  assert.equal(isChristmasEasterEggVideo(CHRISTMAS_SONGS[0].videoId), true);
  assert.equal(isChristmasEasterEggVideo('dQw4w9WgXcQ'), false);

  const u1 = '11111111-1111-4111-8111-111111111111';
  const db = makeFakeDb([
    [u1, CHRISTMAS_SONGS[0].videoId],
    [u1, CHRISTMAS_SONGS[1].videoId],
    [u1, 'not-a-xmas1'], // ignored
  ]);

  let progress = await getUserChristmasProgress(db, u1);
  assert.deepEqual(progress, { heardCount: 2, total: CHRISTMAS_SONGS.length, unlocked: false });

  for (const s of CHRISTMAS_SONGS) db.rows.add(`${u1}|${s.videoId}`);
  progress = await getUserChristmasProgress(db, u1);
  assert.deepEqual(progress, { heardCount: CHRISTMAS_SONGS.length, total: CHRISTMAS_SONGS.length, unlocked: true });

  // Manually added Easter Egg playing right now should not chain another Easter Egg
  const room = makeRoom({ videoId: CHRISTMAS_SONGS[0].videoId, title: CHRISTMAS_SONGS[0].title, duration: 200 }, [u1]);
  assert.equal(await maybeTriggerChristmasEasterEgg(room, { db: makeFakeDb(), random: () => 0.0 }), null);
});
