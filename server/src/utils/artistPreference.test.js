const test = require('node:test');
const assert = require('node:assert/strict');
const { artistKey, rememberArtist, chooseRecommendation: select, recommendationExclusions } = require('./artistPreference');
const chooseRecommendation = (...args) => select(...args, () => 0);
const { advanceRoom: productionAdvance } = require('./autoplay');
const advanceRoom=(room,options)=>productionAdvance(room,{popular:async()=>undefined,...options});
const { createRoom, addToQueue, deleteRoom } = require('./roomManager');

const song = (videoId, author) => ({ videoId, author });
test('database fallback walks rankings, resumes artist filtering, and survives queue trimming', async t => {
  const room = createRoom({ name: 'fallback', host: { socketId: 'host', userId: 'user' } });
  room.members.set('host', {});
  addToQueue(room, song('aaaaaaaaaaa', 'Seed'));
  t.after(() => deleteRoom(room.id));
  const ranked = ['bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee'].map(id => ({ ...song(id, id), databaseFallback: true }));
  let calls = 0;
  const popular = async (excluded, used) => {
    calls++;
    return ranked.find(s => !excluded.has(s.videoId) && !used.includes(s.videoId)) || ranked.find(s => !excluded.has(s.videoId));
  };
  const step = recommend => advanceRoom(room, { notify() {}, recommend, popular });
  await step(async () => []);
  assert.equal(room.queue[room.currentIndex].videoId, 'bbbbbbbbbbb');
  await step(async id => {
    assert.equal(id, 'bbbbbbbbbbb');
    return [song('fffffffffff', 'bbbbbbbbbbb')];
  });
  assert.equal(calls, 1);
  assert.equal(room.queue[room.currentIndex].videoId, 'fffffffffff');
  for (const expected of ['ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee']) {
    room.queue = [room.queue[room.currentIndex]]; room.currentIndex = 0;
    await step(async () => { throw Error('YouTube offline'); });
    assert.equal(room.queue[room.currentIndex].videoId, expected);
    assert.equal(room.autoplayError, '');
  }
  await step(async () => []);
  assert.equal(room.queue[room.currentIndex].videoId, 'bbbbbbbbbbb');
  assert.deepEqual(room.fallbackVideoIds, ['bbbbbbbbbbb']);
});

test('database SQL counts qualified plays, orders ties, excludes recent/queued and advances past used songs', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const { Pool } = require('pg');
  const { getPopularSong } = require('./artistPreference');
  const database = new Pool({ connectionString: process.env.TEST_DATABASE_URL, ssl: { rejectUnauthorized: true } });
  const client = await database.connect();
  try {
    await client.query('SET search_path TO pg_temp');
    await client.query('CREATE TEMP TABLE isolation_marker(id int)');
    await require('./musicHistory').initMusicHistory(client);
    await client.query(`INSERT INTO music_songs(video_id,raw_title,artist) VALUES
      ('aaaaaaaaaaa','Top','A'),('bbbbbbbbbbb','Second','B'),('ccccccccccc','Tie','C'),('ddddddddddd','Short','D');
      INSERT INTO music_playbacks(playback_id,video_id,room_session_id,listened_ms)
      SELECT gen_random_uuid(),id,gen_random_uuid(),ms FROM (VALUES
        ('aaaaaaaaaaa',30000),('aaaaaaaaaaa',30000),('bbbbbbbbbbb',30000),('ccccccccccc',30000),('ddddddddddd',29999)) AS p(id,ms)`);
    const pick = (excluded = [], used = []) => getPopularSong(new Set(excluded), used, client);
    assert.equal((await pick()).videoId, 'aaaaaaaaaaa');
    assert.equal((await pick([], ['aaaaaaaaaaa'])).videoId, 'bbbbbbbbbbb');
    assert.equal((await pick(['aaaaaaaaaaa', 'bbbbbbbbbbb'])).videoId, 'ccccccccccc');
    assert.equal(await pick(['aaaaaaaaaaa','bbbbbbbbbbb','ccccccccccc']), undefined);
    assert.equal((await pick([], ['aaaaaaaaaaa','bbbbbbbbbbb','ccccccccccc'])).videoId, 'aaaaaaaaaaa');
  } finally { client.release(); await database.end(); }
});
test('normalizes artist channel variants, case, accents and separators', () => {
  for (const author of ['Cá Hồi Hoang', 'CA HOI HOANG - Topic', 'Cá Hồi Hoang Official', 'Cá Hồi Hoang Official Channel']) {
    assert.equal(artistKey({author}), 'cahoihoang');
  }
  assert.equal(artistKey({author:'TaylorSwiftVEVO'}), artistKey({author:'Taylor Swift'}));
  assert.equal(artistKey({author:'Unknown'}), '');
  assert.equal(artistKey({title:'Artist - Song'}), '');
});
test('the current-artist group can be selected', () => {
  const room = {};
  rememberArtist(room, song('past', 'The Cassette'));
  const candidates = [song('other','Other'),song('past-new','The Cassette'),song('current-new','Cá Hồi Hoang - Topic')];
  assert.equal(chooseRecommendation(room, song('current','Cá Hồi Hoang'), candidates, new Set()).videoId,'current-new');
});
test('never falls back to session artists or other artists', () => {
  const room = {};
  rememberArtist(room,song('past','The Cassette'));
  rememberArtist(room,song('past2','Ngọt'));
  const candidates = [song('other','Other'),song('past-new','Ngọt'),song('past-new2','The Cassette')];
  assert.equal(chooseRecommendation(room,song('current','Cá Hồi Hoang'),candidates,new Set()),undefined);
});

test('randomizes only within current-artist candidates', () => {
  const room = {sessionArtists:new Set(['current','past'])};
  const current = song('now','Current');
  const candidates = [song('a','Current'),song('b','Current'),song('c','Current'),song('d','Past')];
  assert.equal(select(room,current,candidates,new Set(),()=>0.99).videoId,'c');
  assert.equal(select(room,current,candidates,new Set(),()=>0).videoId,'a');
});

test('deduplicates recommendation cards before random selection', () => {
  const candidates=[song('a','Current'),song('a','Current'),song('b','Current')];
  assert.equal(select({},song('now','Current'),candidates,new Set(),()=>0.5).videoId,'b');
});
test('excluded matching videos do not allow another artist through', () => {
  const candidates=[song('old','Ngọt'),song('other1','Other'),song('other2','Another')];
  assert.equal(chooseRecommendation({},song('current','Ngọt'),candidates,new Set(['old'])),undefined);
  assert.equal(chooseRecommendation({},song('current','Ngọt'),candidates,new Set(candidates.map(s=>s.videoId))),undefined);
});
test('unknown authors do not become matching artists and room histories stay separate', () => {
  const room = {};
  rememberArtist(room,song('unknown','Unknown'));
  rememberArtist(room,song('past','The Cassette'));
  const candidates=[song('other','Other'),song('past-new','The Cassette')];
  assert.equal(chooseRecommendation({},song('current','Unknown'),candidates,new Set()),undefined);
  assert.deepEqual([...room.sessionArtists],['thecassette']);
});
test('history survives queue trimming and unplayed queued artists are not favored', async t => {
  const room=createRoom({name:'Artist test',host:{socketId:'host',userId:'host'}});
  t.after(()=>deleteRoom(room.id));room.members.set('host',{});
  addToQueue(room,song('aaaaaaaaaaa','Ngọt'));
  addToQueue(room,song('bbbbbbbbbbb','The Cassette'));
  await advanceRoom(room,{notify:()=>{},recommend:()=>assert.fail('manual queue comes first')});
  assert.ok(room.sessionArtists.has('ngot'));
  assert.equal(room.sessionArtists.has('thecassette'),false);
  room.queue=[room.queue[1]];room.currentIndex=0;
  await advanceRoom(room,{notify:()=>{},recommend:async()=>[song('ccccccccccc','Ngọt'),song('ddddddddddd','The Cassette - Topic')]});
  assert.equal(room.queue[room.currentIndex].videoId,'ddddddddddd');
});

test('excludes current plus two previous songs and upcoming queue, but allows older songs', () => {
  const current = song('d', 'Artist');
  const room = { queue: ['a','b','c','d','e'].map(id => song(id, 'Artist')), currentIndex: 3, recentVideoIds: ['a','b','c'] };
  assert.deepEqual([...recommendationExclusions(room,current)], ['b','c','d','e']);
  room.recentVideoIds.push('d');
  assert.deepEqual([...recommendationExclusions(room,current)], ['b','c','d','e']);
  room.queue = [current]; room.currentIndex = 0;
  assert.deepEqual([...recommendationExclusions(room,current)], ['b','c','d']);
});
test('unplayable videos do not pollute session artist history',async t=>{
  const room=createRoom({name:'Artist test',host:{socketId:'host',userId:'host'}});
  t.after(()=>deleteRoom(room.id));room.members.set('host',{});
  addToQueue(room,song('aaaaaaaaaaa','Failed Artist'));room.autoplay=false;
  await advanceRoom(room,{notify:()=>{},failed:true});
  assert.equal(room.sessionArtists.size,0);
});
