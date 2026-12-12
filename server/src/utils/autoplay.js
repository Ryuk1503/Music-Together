const { nextSong, addToQueue, updatePlaybackState } = require('./roomManager');
const { getRecommendations } = require('./recommendations');
const { rememberArtist, chooseRecommendation, recommendationExclusions, getRoomRecommendations, rememberRecommendation } = require('./artistPreference');

function durationSeconds(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value !== 'string' || !/^\d+(?::[0-5]\d){1,2}$/.test(value)) return 0;
  return value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

// Called by the server clock, so screen-off browser timer throttling is irrelevant.
async function prepareQueueEnd(room, { recommend = getRecommendations, popular, deferSelection = false, notify = () => {}, isCurrent = () => true, now = Date.now() } = {}) {
  const current = room.queue[room.currentIndex];
  if (!current || room.playbackMode === 'repeat' || !room.autoplay || !room.isPlaying || room.ending || !room.members.size ||
      room.currentIndex + 1 < room.queue.length || room.autoplayRequest || room.earlyAutoplayRequest ||
      room.earlyAutoplayAttempt === current) return;
  const duration = room.audioClock?.song === current ? room.audioClock.duration : durationSeconds(current.duration);
  const position = room.currentTime + Math.max(0, now - room.lastSyncedAt) / 1000;
  if (!duration || duration - position > 10) return;
  room.earlyAutoplayAttempt = current;
  const request = { song: current, promise: Promise.resolve().then(() => getRoomRecommendations(room, current, recommend, popular, deferSelection)) };
  room.earlyAutoplayRequest = request;
  try {
    const candidates = await request.promise;
    if (deferSelection) return;
    if (room.earlyAutoplayRequest !== request || room.playbackMode === 'repeat' || !isCurrent() || room.ending || !room.autoplay ||
        !room.isPlaying || !room.members.size || room.queue[room.currentIndex] !== current ||
        room.currentIndex + 1 < room.queue.length) return;
    const excluded = recommendationExclusions(room, current);
    const song = chooseRecommendation(room, current, candidates, excluded);
    if (song && addToQueue(room, { ...song, addedBy: 'YouTube đề xuất', recommended: true, personalizationEligible: false })) {
      rememberRecommendation(room, song);
      notify();
    }
  } catch { /* Normal end-of-track autoplay remains the fallback. */ }
  finally {
    if (!deferSelection && room.earlyAutoplayRequest === request) room.earlyAutoplayRequest = null;
  }
}

// One outstanding selection per room; queue additions always take priority.
async function advanceRoom(room, { notify, recommend = getRecommendations, popular, personalize, isCurrent = () => true, failed = false }) {
  if (room.autoplayRequest) {
    // A manually queued track must remain skippable while recommendations load.
    if (room.currentIndex + 1 >= room.queue.length) return;
    cancelAutoplay(room);
  }
  const current = room.queue[room.currentIndex];
  if (!current) return;
  const prepared = room.earlyAutoplayRequest;
  room.earlyAutoplayRequest = null;
  if (!failed) rememberArtist(room, current);
  room.recentVideoIds ||= [];
  if (!room.recentVideoIds.includes(current.videoId)) room.recentVideoIds.push(current.videoId);
  room.autoplayError = '';
  if (room.currentIndex + 1 < room.queue.length) {
    nextSong(room);
    notify();
    return;
  }
  updatePlaybackState(room, { isPlaying: false });
  if (!room.autoplay) { notify(); return; }
  room.autoplayFailures = failed ? (room.autoplayFailures || 0) + 1 : 0;
  if (room.autoplayFailures >= 3) {
    room.autoplayError = 'Không phát được các bài đề xuất. Hãy thêm một bài khác.';
    notify();
    return;
  }
  const request = {};
  room.autoplayRequest = request;
  room.autoplayLoading = true;
  notify();
  let candidates = [];
  try { candidates = await (prepared?.song === current ? prepared.promise : getRoomRecommendations(room, current, recommend, popular, Boolean(personalize))); }
  catch { /* Stop quietly if both providers are unavailable. */ }
  let personalized;
  if (personalize && room.autoplayRequest === request && isCurrent() && !room.ending && room.autoplay &&
      room.queue[room.currentIndex] === current && room.currentIndex + 1 >= room.queue.length) {
    try { personalized = await personalize(room, current, candidates); }
    catch { /* The usual room recommendation still works without listening history. */ }
  }
  if (room.autoplayRequest !== request) return;
  room.autoplayRequest = null;
  room.autoplayLoading = false;
  if (!isCurrent() || room.ending || !room.autoplay || room.members.size === 0 || room.queue[room.currentIndex] !== current) {
    if (isCurrent()) notify();
    return;
  }
  if (room.currentIndex + 1 >= room.queue.length) {
    const excluded = recommendationExclusions(room, current);
    const preferredSong = personalized && !excluded.has(personalized.videoId) ? personalized : null;
    const song = preferredSong || (personalize
      ? candidates.find(song => !excluded.has(song.videoId))
      : chooseRecommendation(room, current, candidates, excluded));
    if (!song || !addToQueue(room, { ...song, addedBy: 'YouTube đề xuất', recommended: true,
      personalizationEligible: Boolean(preferredSong) })) {
      room.autoplayError = '';
      notify();
      return;
    }
    rememberRecommendation(room, song);
  }
  nextSong(room);
  notify();
}

function cancelAutoplay(room) {
  room.earlyAutoplayRequest = null;
  room.earlyAutoplayAttempt = null;
  room.autoplayRequest = null;
  room.autoplayLoading = false;
}

module.exports = { advanceRoom, cancelAutoplay, prepareQueueEnd, durationSeconds };
