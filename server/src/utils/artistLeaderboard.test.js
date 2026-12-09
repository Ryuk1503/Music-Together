const { test } = require('node:test');
const assert = require('node:assert/strict');
const { saveSession, getLeaderboard } = require('./artistLeaderboard');

test('live leaderboard derives from history, merges channel aliases and splits explicit featuring credits', async () => {
  let rows = [
    { artist: 'Cá Hồi Hoang', elapsed: '10000', video_id: 'song-a', raw_title: 'Bài A', play_count: '2' },
    { artist: 'Cá Hồi Hoang Official', elapsed: '5000', video_id: 'song-b', raw_title: 'Bài B', play_count: '3' },
    { artist: 'Cá Hồi Hoang feat Phùng Khánh Linh', elapsed: '3000', video_id: 'song-c', raw_title: 'Bài C', play_count: '1' },
    { artist: 'Simon & Garfunkel', elapsed: '2000', video_id: 'song-d', raw_title: 'Bài D', play_count: '0' },
  ];
  const database = { query: async sql => {
    assert.match(sql, /FROM music_playbacks/);
    assert.doesNotMatch(sql, /session_artist_listening/);
    return { rows };
  } };
  let result = await getLeaderboard(database);
  assert.deepEqual(result.map(a => a.elapsedMs), [18000, 3000, 2000]);
  assert.equal(result[1].name, 'Phùng Khánh Linh');
  assert.equal(result[2].name, 'Simon & Garfunkel');
  assert.deepEqual(result[0].topSong, { videoId: 'song-b', title: 'Bài B', playCount: 3 });
  assert.equal(result[1].topSong.title, 'Bài C');
  assert.equal(result[2].topSong.playCount, 0);
  rows = [
    { artist: 'Other', elapsed: '25000', video_id: 'song-b', raw_title: 'Bài B', play_count: '2' },
    { artist: 'Other', elapsed: '10000', video_id: 'song-a', raw_title: 'Bài A', play_count: '2' },
  ];
  assert.equal((await getLeaderboard(database))[0].name, 'Other');
  assert.equal((await getLeaderboard(database))[0].topSong.videoId, 'song-a');
  rows.reverse();
  assert.equal((await getLeaderboard(database))[0].topSong.videoId, 'song-a');
  rows = [];
  assert.deepEqual(await getLeaderboard(database), []);
});
test('writes every artist once, skips duplicate sessions, and rolls back failed writes', async () => {
  for (const mode of ['new','duplicate','failure']) {
    const calls=[];let released=false;
    const client={ release(){released=true;}, async query(sql,params){
      calls.push({sql,params});
      if(sql.startsWith('INSERT INTO listening_sessions')) return {rowCount:mode==='duplicate'?0:1};
      if(sql.startsWith('INSERT INTO session_artist') && mode==='failure') throw Error('Database unavailable');
      return {};
    }};
    const task=saveSession({sessionId:'id',artistListening:new Map([['a',{name:'A',elapsedMs:5000}],['b',{name:'B',elapsedMs:2000}]])},{connect:async()=>client});
    if(mode==='failure') { await assert.rejects(task,/unavailable/);assert.equal(calls.at(-1).sql,'ROLLBACK'); }
    else { await task;assert.equal(calls.at(-1).sql,'COMMIT');assert.equal(calls.filter(c=>c.sql.startsWith('INSERT INTO session_artist')).length,mode==='new'?2:0); }
    assert.ok(released);
  }
});

test('leaderboard song titles omit upload labels and artist credits while preserving song punctuation', async () => {
  const cases = [
    ['The Cassette', 'The Cassette - Khoảng Cách (Official Music Video)', 'Khoảng Cách'],
    ['The Flob feat Đỗ Hoàng Hiệp', 'LẦU LÂM BA - The Flob ft. Đỗ Hoàng Hiệp | OFFICIAL VISUALIZER', 'LẦU LÂM BA'],
    ['The Sans', 'The Sans - Tỉnh Giấc [Official Music Video]', 'Tỉnh Giấc'],
    ['Cá Hồi Hoang', 'CÁ HỒI HOANG | Ngày Ấy Và Sau Này (OFFICAL VIDEO)', 'Ngày Ấy Và Sau Này'],
    ['The Sans', 'Tỉnh Giấc|The Sans|Official Audio', 'Tỉnh Giấc'],
    ['Cá Hồi Hoang', 'Cá Hồi Hoang - Chờ (Điều Tốt Nhất) [Lyrics]', 'Chờ (Điều Tốt Nhất)'],
    ['Simon & Garfunkel', 'Simon & Garfunkel - The Sound of Silence (Official Audio)', 'The Sound of Silence'],
    ['The Flob feat Đỗ Hoàng Hiệp', 'The Flob ft. Đỗ Hoàng Hiệp - LẦU LÂM BA', 'LẦU LÂM BA'],
    ['The Flob', 'LẦU LÂM BA - The Flob ft. Đỗ Hoàng Hiệp | OFFICIAL VISUALIZER', 'LẦU LÂM BA'],
    ['The Sans', 'Tỉnh Giấc Official Music Video', 'Tỉnh Giấc'],
    ['The Sans', 'Bài Hát - Phần Hai', 'Bài Hát - Phần Hai'],
    ['The Sans', 'The Sans', 'The Sans'],
  ];
  for (const [artist, raw_title, expected] of cases) {
    const result = await getLeaderboard({ query: async () => ({ rows: [{ artist, raw_title, video_id: 'test', elapsed: '30000', play_count: '1' }] }) });
    assert.equal(result[0].topSong.title, expected, raw_title);
  }
});
