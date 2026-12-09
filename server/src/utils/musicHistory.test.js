const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistoryRecorder } = require('./musicHistory');
const { initMusicHistory, savePlayback } = require('./musicHistory');
const { Pool } = require('pg');
const tick = () => new Promise(resolve => setImmediate(resolve));
test('history stores anonymous global plays, ignores impossible progress and survives reconnect', async () => {
  const writes = []; let time = 0;
  const record = createHistoryRecorder(async entry => writes.push(entry), () => time);
  const room = { sessionId: 'session', currentIndex: 0, queue: [{ videoId: 'aaaaaaaaaaa', title: 'Song' }] };
  const user = { userId: 'actual', username: 'Listener' };
  const payload = { videoId: 'aaaaaaaaaaa', playbackId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', listenedMs: 0, duration: 180, listenerId: 'forged' };
  record(room, user, payload); await tick();
  assert.equal(writes[0].listenerId, undefined);
  assert.equal(writes[0].username, undefined);
  record(room, user, { ...payload, listenedMs: 60000 }); await tick();
  assert.equal(writes.length, 1);
  time = 30000; record(room, { ...user }, { ...payload, listenedMs: 30000 }); await tick();
  assert.equal(writes.at(-1).listenedMs, 30000);
  record(room, user, { ...payload, videoId: 'bbbbbbbbbbb' }); await tick();
  assert.equal(writes.length, 2);
});

test('count-only migration preserves listens and remains writable and repeatable', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const database = new Pool({ connectionString: process.env.TEST_DATABASE_URL, ssl: { rejectUnauthorized: true } });
  const client = await database.connect();
  try {
    // All DDL and fixtures are connection-local; never resolve production tables.
    await client.query('SET search_path TO pg_temp');
    await client.query('CREATE TEMP TABLE isolation_marker (id int)');
    assert.match((await client.query('SELECT current_schema() AS name')).rows[0].name, /^pg_temp_/);
    await initMusicHistory(client);
    await client.query(`ALTER TABLE music_songs ADD COLUMN song_title text,
      ADD COLUMN title_source text, ADD COLUMN album_tracks jsonb DEFAULT '[]',
      ADD COLUMN duration_seconds double precision, ADD COLUMN thumbnail_url text,
      ADD CHECK ((song_title IS NULL) = (title_source IS NULL));
      CREATE VIEW music_catalog AS SELECT video_id, song_title, album_tracks FROM music_songs;
      CREATE VIEW music_quiz_candidates AS SELECT * FROM music_catalog;`);
    const adapter = { connect: async () => ({ query: (...args) => client.query(...args), release() {} }) };
    const entry = { playbackId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      song: { videoId: 'aaaaaaaaaaa', title: 'Song', author: 'Artist' },
      sessionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', listenedMs: 30000 };
    await savePlayback(entry, adapter);
    await savePlayback({ ...entry, playbackId: 'cccccccc-cccc-cccc-cccc-cccccccccccc', listenedMs: 29999 }, adapter);
    await client.query(`UPDATE music_songs SET song_title='Answer', title_source='manual',
      album_tracks='[{"title":"Chapter","start":0,"end":180,"play_count":1}]'`);
    const before = (await client.query('SELECT * FROM music_song_stats')).rows;
    await initMusicHistory(client);
    await initMusicHistory(client);
    assert.deepEqual((await client.query('SELECT * FROM music_song_stats')).rows, before);
    assert.equal(before[0].play_count, '1');
    const columns = (await client.query(`SELECT column_name FROM information_schema.columns
      WHERE table_schema=current_schema() AND table_name='music_songs' ORDER BY column_name`)).rows.map(r => r.column_name);
    assert.deepEqual(columns, ['artist', 'created_at', 'raw_title', 'updated_at', 'video_id']);
    assert.equal((await client.query("SELECT to_regclass('music_quiz_candidates') AS name")).rows[0].name, null);
    assert.equal((await client.query("SELECT to_regclass('music_catalog') AS name")).rows[0].name, null);
    await savePlayback(entry, adapter);
    assert.equal((await client.query('SELECT play_count FROM music_song_stats')).rows[0].play_count, '1');
    await savePlayback({ ...entry, playbackId: 'cccccccc-cccc-cccc-cccc-cccccccccccc', listenedMs: 30000 }, adapter);
    const after = (await client.query('SELECT * FROM music_song_stats')).rows[0];
    assert.equal(after.play_count, '2');
    assert.equal(after.listened_ms, '60000');
    assert.equal((await client.query(`SELECT SUM(p.listened_ms)::text AS total FROM music_playbacks p
      JOIN music_songs s USING(video_id) WHERE s.artist='Artist'`)).rows[0].total, '60000');
  } finally {
    client.release(true);
    await database.end();
  }
});
