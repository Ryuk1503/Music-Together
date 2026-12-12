const { advanceRoom, cancelAutoplay, prepareQueueEnd } = require('../utils/autoplay');
const { maybeTriggerChristmasEasterEgg, recordEasterEggHeard, isChristmasEasterEggVideo } = require('../utils/christmasEasterEgg');
const { rememberArtist } = require('../utils/artistPreference');
const { buildSessionSummary } = require('../utils/sessionSummary');
const { prepareArtistMetadata, finalizeArtistListening } = require('../utils/artistMetadata');
const { addAutomaticSong } = require('../utils/automaticQueue');
const { resolveSession, allowedSocketRequest } = require('../middleware/auth');
const { randomUUID } = require('node:crypto');
const { claimAttachment } = require('../routes/chatMedia');
const { createHistoryRecorder, savePlayback } = require('../utils/musicHistory');
const { pool } = require('../config/db');
const { replyToEcho } = require('../utils/echoBot');
const {
  createRoom,
  deleteRoom,
  getRoom,
  getAllRooms,
  joinRoom,
  leaveRoom,
  findRoomBySocket,
  getPlaybackState,
  durationSeconds,
  getListeningTime,
  newPlayback,
  updatePlaybackState,
  addToQueue,
  removeFromQueue,
  toggleAutoplay,
  cyclePlaybackMode,
  moveInQueue,
  kickMember,
  restrictMember,
  unrestrictMember,
  transferHost,
  isRestricted,
  changed,
} = require('../utils/roomManager');

const safeObject = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const safeReply = callback => (result => { if (typeof callback === 'function') callback(result); });
const MAX_ACTIVE_ROOMS = 200;
const sleepDue = room => !!room.sleepAfter && room.sleepAfter.playbackId === room.playbackId && room.sleepAfter.userId === room.hostId;
const hostState = room => ({
  hostId: room.hostId, hostSocketId: room.hostSocketId, sleepAfter: sleepDue(room) ? room.playbackId : null,
});
const queueState = room => ({ queue: room.queue, currentIndex: room.currentIndex, queueVersion: room.queueVersion });
const uniqueMembers = room => [...new Map(Array.from(room.members.values(), member => [member.userId, member])).values()];
const matchesPlayback = (room, payload) => (!payload.roomId || payload.roomId === room.id)
  && (payload.playbackId === undefined || payload.playbackId === room.playbackId)
  && (!payload.videoId || payload.videoId === room.queue[room.currentIndex]?.videoId);

function matchesQueue(room, payload, index) {
  return (!payload.roomId || room.id === payload.roomId)
    && room.queueVersion === payload.queueVersion && !!payload.queueId && room.queue[index]?.queueId === payload.queueId;
}

const getPlaylist = userId => Promise.all([
  pool.query(`SELECT video_id AS "videoId", title, author, thumbnail_url AS thumbnail, duration_seconds AS duration
    FROM account_favourite_songs WHERE account_id=$1 ORDER BY added_at DESC, video_id LIMIT 201`, [userId]),
  pool.query('SELECT title FROM account_playlists WHERE account_id=$1', [userId]),
]);

function sanitizeSong(input) {
  const song = safeObject(input);
  if (typeof song.videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(song.videoId)) return null;
  const clean = { videoId: song.videoId };
  if (typeof song.title === 'string') clean.title = song.title.trim().slice(0, 500);
  if (typeof song.author === 'string') clean.author = song.author.trim().slice(0, 200);
  if (typeof song.views === 'string') clean.views = song.views.trim().slice(0, 100);
  if (typeof song.duration === 'number' && Number.isFinite(song.duration) && song.duration >= 0 && song.duration <= 604800) {
    clean.duration = song.duration;
  } else if (typeof song.duration === 'string') {
    clean.duration = song.duration.trim().slice(0, 20);
  }
  if (typeof song.thumbnail === 'string' && song.thumbnail.trim()) {
    const thumb = song.thumbnail.trim();
    if (thumb.length <= 500) {
      try {
        const parsed = new URL(thumb);
        if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) clean.thumbnail = thumb;
      } catch { /* ignore invalid thumbnail URL */ }
    }
  }
  if (isChristmasEasterEggVideo(clean.videoId)) clean.easterEgg = 'christmas';
  return clean;
}

function setupSocket(io, { recommend, personalize, loadPlaylist = getPlaylist, persistSession = async () => {}, artistMetadata = prepareArtistMetadata, prefetch = () => {}, persistPlayback = savePlayback, authenticateSession = socket => resolveSession(socket.handshake.headers), originAllowed = allowedSocketRequest, allowAccount = () => true, roomHistory = { opened: async () => {}, closed: async () => {} } } = {}) {
  let leaderboardNotification;
  // A reconnect burst must not cause one global fan-out and lobby fetch per
  // socket. Only the lobby invalidation is delayed, never room events or ACKs.
  let lobbyTimer;
  const notifyLobby = () => {
    if (lobbyTimer) return;
    lobbyTimer = setTimeout(() => {
      lobbyTimer = null;
      io.emit('rooms:updated');
    }, 200);
    lobbyTimer.unref?.();
  };
  io.httpServer?.once('close', () => clearTimeout(lobbyTimer));
  const leave = (socket, options) => handleLeaveRoom(socket, io, notifyLobby, options);
  const persistAndNotify = async entry => {
    await persistPlayback(entry);
    // Coalesce listeners/rooms; notify only after a successful database commit.
    if (!leaderboardNotification) {
      leaderboardNotification = setTimeout(() => {
        leaderboardNotification = null;
        io.emit('leaderboard:updated');
      }, 1000);
      leaderboardNotification.unref?.();
    }
  };
  io.httpServer?.once('close', () => clearTimeout(leaderboardNotification));
  const prepareAudio = room => {
    if (!room.ending && room.members.size) prefetch(room.queue[room.currentIndex + 1]?.videoId);
  };
  const prepareArtists = room => {
    const song = room.queue[room.currentIndex];
    if (!song) return;
    room.artistMetadata ||= new Map();
    if (!room.artistMetadata.has(song.videoId)) {
      const pending = Promise.resolve().then(() => artistMetadata(song)).then(metadata => {
        if (metadata && typeof metadata.loudnessDb === 'number' && Number.isFinite(metadata.loudnessDb)) {
          song.loudnessDb = metadata.loudnessDb;
          if (getRoom(room.id) === room && room.queue[room.currentIndex]?.videoId === song.videoId) {
            io.to(room.id).emit('player:loudness', { videoId: song.videoId, loudnessDb: metadata.loudnessDb });
          }
        }
        return metadata;
      }).catch(() => null);
      room.artistMetadata.set(song.videoId, pending);
    }
  };
  const recordCurrentEasterEgg = (room) => {
    const current = room.queue[room.currentIndex];
    if (!current) return;
    if (current.easterEgg === 'christmas' || isChristmasEasterEggVideo(current.videoId)) {
      current.easterEgg = 'christmas';
      const ids = [...new Set([...room.members.values()].map(m => String(m.userId || '')))];
      recordEasterEggHeard(pool, ids, current.videoId).catch(() => {});
    }
  };
  const publish = (room) => {
    prepareAudio(room);
    prepareArtists(room);
    recordCurrentEasterEgg(room);
    io.to(room.id).emit('player:songChanged', { playbackState: getPlaybackState(room) });
    notifyLobby();
  };
  const endRoom = async (room, callback) => {
    if (room.ending) return;
    room.ending = true;
    room.sleepAfter = null;
    cancelAutoplay(room);
    updatePlaybackState(room, { isPlaying: false });
    publish(room);
    io.to(room.id).emit('player:pause', { currentTime: room.currentTime, playbackId: room.playbackId });
    let summary;
    try {
      await finalizeArtistListening(room);
      summary = buildSessionSummary(room);
      await persistSession(room);
    } catch (error) {
      room.ending = false;
      console.error('Session save failed:', error.message);
      const message = 'Chưa lưu được tổng kết. Phòng vẫn được giữ, hãy thử Kết thúc lại.';
      if (!callback && room.hostSocketId) io.to(room.hostSocketId).emit('room:endFailed', message);
      return safeReply(callback)({ success: false, error: message });
    }
    io.to(room.id).emit('room:ended', summary);
    io.in(room.id).socketsLeave(room.id);
    deleteRoom(room.id);
    notifyLobby();
    io.emit('leaderboard:updated');
    safeReply(callback)({ success: true, summary });
  };
  const advance = (room, failed = false) => sleepDue(room) ? endRoom(room) : advanceRoom(room, {
    failed, recommend, personalize, notify: () => publish(room), isCurrent: () => getRoom(room.id) === room,
  }).catch(error => console.error('Autoplay failed:', error.message));
  const trackEnded = (room, duration) => {
    if (!room.isPlaying || room.finished || room.ending) return;
    if (room.playbackMode === 'repeat' && !sleepDue(room)) {
      cancelAutoplay(room);
      newPlayback(room);
      updatePlaybackState(room, { isPlaying: true, currentTime: 0 });
      io.to(room.id).emit('room:listeningTime', getListeningTime(room));
      publish(room);
      return;
    }
    room.finished = true;
    const end = Number.isFinite(duration) && duration > 0 && duration <= 604800 ? duration : undefined;
    updatePlaybackState(room, { isPlaying: false, currentTime: end });
    advance(room);
  };
  const earlyAutoplayTimer = setInterval(() => {
    const roomTimers = [];
    for (const { id } of getAllRooms()) {
      const room = getRoom(id);
      roomTimers.push({ id, listeningTime: getListeningTime(room) });
      if (room.isPlaying && !room.ending && room.members.size && room.queue[room.currentIndex]) {
        const song = room.queue[room.currentIndex];
        const currentTime = getPlaybackState(room).currentTime;
        const clock = room.audioClock?.song === song ? room.audioClock : null;
        const duration = clock?.duration || durationSeconds(song.duration);
        // Wait for a progressing host behind the room clock, never for a disconnected one.
        const hostActive = room.hostSocketId && clock && Date.now() - clock.progressAt < 10000;
        if (duration > 0 && currentTime >= duration + (room.hostSocketId ? 2 : 0) &&
            (!hostActive || clock.position >= duration - 1)) {
          trackEnded(room, duration);
          continue;
        }
        io.to(id).emit('player:clock', { videoId: song.videoId, playbackId: room.playbackId, currentTime });
      }
      maybeTriggerChristmasEasterEgg(room, {
        db: pool,
        isCurrent: () => getRoom(id) === room,
        notify: () => {
          prepareAudio(room);
          io.to(id).emit('queue:updated', queueState(room));
        },
      }).catch(error => console.error('Christmas easter egg failed:', error.message));
      prepareQueueEnd(room, {
        recommend, deferSelection: Boolean(personalize), isCurrent: () => getRoom(id) === room,
        notify: () => {
          prepareAudio(room);
          io.to(id).emit('queue:updated', queueState(room));
        },
      }).catch(error => console.error('Early autoplay failed:', error.message));
    }
    io.emit('rooms:listeningTime', { rooms: roomTimers });
  }, 1000);
  earlyAutoplayTimer.unref();
  io.httpServer?.once('close', () => clearInterval(earlyAutoplayTimer));
  // Authenticate socket connections
  io.use(async (socket, next) => {
    try {
      if(!originAllowed(socket.handshake.headers))return next(new Error('Invalid origin'));
      const account=await authenticateSession(socket);
      if(!account)return next(new Error('Authentication required'));
      if(!allowAccount(account))return next(new Error('Hiện tại ứng dụng đang bảo trì, vui lòng truy cập sau.'));
      socket.user={userId:account.id,username:account.username,type:'account',isAdmin:!!account.is_admin,equippedBadge:account.equipped_badge || null,nameColor:account.name_color || ''};
      socket.sessionHash=account.token_hash;
      socket.sessionHeaders=socket.handshake.headers;
      next();
    }catch{next(new Error('Authentication unavailable'));}
  });

  io.on('connection', (socket) => {
    let eventWindow=Date.now(), eventCount=0;
    let pendingAuthentication;
    socket.use(async (packet,next)=>{
      const fail = (error, code) => {
        const acknowledge = packet.at(-1);
        if (typeof acknowledge === 'function') acknowledge({ success: false, error, code });
        else next(new Error(error));
      };
      if(Date.now()-eventWindow>60000){eventWindow=Date.now();eventCount=0;}
      if(++eventCount>240)return fail('Bạn thao tác quá nhanh. Hãy chờ một chút rồi thử lại.', 'RATE_LIMIT');
      try {
        // Concurrent packets share only the lookup currently in flight, never a cached session.
        pendingAuthentication ||= Promise.resolve().then(() => authenticateSession(socket)).finally(() => { pendingAuthentication = null; });
        const account=await pendingAuthentication;
        if(!account){fail('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'SESSION_EXPIRED');socket.disconnect(true);return;}
        socket.user.username=account.username;
        socket.user.isAdmin=!!account.is_admin;
        socket.user.equippedBadge=account.equipped_badge || null;
        socket.user.nameColor=account.name_color || '';
        next();
      }catch{fail('Chưa kiểm tra được phiên đăng nhập. Vui lòng thử lại.', 'AUTH_UNAVAILABLE');}
    });

    socket.on('listening:progress', payload => {
      const room = findRoomBySocket(socket.id);
      if (room && !room.ending) {
        room.recordHistory ||= createHistoryRecorder(persistAndNotify);
        room.recordHistory(room, socket.user, payload);
      }
    });
    socket.use(([event, ...args], next) => {
      const room = findRoomBySocket(socket.id);
      if (room?.ending && event !== 'room:leave') {
        const callback = args.at(-1);
        if (typeof callback === 'function') callback({ success: false, error: 'Phòng đang lưu tổng kết. Vui lòng chờ.' });
        return;
      }
      next();
    });
    console.log(`🔌 Connected: ${socket.user.username} (${socket.id})`);

    // --- ROOM EVENTS ---

    // Create a new room
    let creatingRoom = null;
    socket.on('room:cancelCreate', payload => {
      if (creatingRoom && payload?.requestId === creatingRoom.requestId) creatingRoom = null;
    });
    socket.on('room:create', async (payload, callback) => {
      const reply = safeReply(callback);
      let { name, password, fromPlaylist } = safeObject(payload);
      if (creatingRoom) return reply({ success: false, error: 'Đang tạo phòng. Vui lòng chờ.' });
      if (fromPlaylist !== true) {
        if (typeof name !== 'string' || !name.trim() || name.trim().length > 60 || /[\p{Cc}\p{Cf}]/u.test(name)) {
          return reply({ success: false, error: 'Tên phòng cần 1–60 ký tự.' });
        }
        if (password !== undefined && password !== null && (typeof password !== 'string' || password.length > 100)) {
          return reply({ success: false, error: 'Mật khẩu phòng không hợp lệ.' });
        }
        name = name.trim();
        password = typeof password === 'string' && password.length ? password : null;
      }
      if (getAllRooms().length >= MAX_ACTIVE_ROOMS) {
        return reply({ success: false, error: 'Số lượng phòng đang đạt giới hạn. Vui lòng thử lại sau.' });
      }
      const request = { requestId: payload.requestId, expiresAt: Date.now() + 9500, previous: findRoomBySocket(socket.id) };
      creatingRoom = request;
      try {
        let playlistSongs = [];
        if (fromPlaylist === true) {
          const [songs, playlist] = await loadPlaylist(socket.user.userId);
          if (!socket.connected) return;
          if (creatingRoom !== request || Date.now() >= request.expiresAt ||
              request.previous !== findRoomBySocket(socket.id) || request.previous?.ending ||
              getAllRooms().length >= MAX_ACTIVE_ROOMS) {
            return reply({ success: false, error: 'Yêu cầu tạo phòng đã hết hiệu lực. Hãy thử lại.' });
          }
          if (!songs.rows.length) return safeReply(callback)({ success: false, error: 'Thêm bài vào playlist trước khi bắt đầu phòng.' });
          if (songs.rows.length > 200) return safeReply(callback)({ success: false, error: 'Phòng hỗ trợ tối đa 200 bài. Hãy giảm số bài trong playlist trước khi bắt đầu.' });
          playlistSongs = songs.rows;
          name = playlist.rows[0]?.title || 'Favourite Song';
          password = null;
        }
        leave(socket);
        const room = createRoom({
          name,
          password,
          host: { socketId: socket.id, userId: socket.user.userId, username: socket.user.username },
        });

        // Host auto-joins
        joinRoom(room.id, socket.id, socket.user);
        for (const song of playlistSongs) addToQueue(room, { ...song, addedBy: socket.user.username, recommended: false, ...(isChristmasEasterEggVideo(song.videoId) ? { easterEgg: 'christmas' } : {}) }, socket.user.userId);
        if (playlistSongs.length) {
          updatePlaybackState(room, { isPlaying: true, currentTime: 0 });
          prepareAudio(room);
          prepareArtists(room);
    recordCurrentEasterEgg(room);
          rememberArtist(room, room.queue[room.currentIndex]);
        }
        room.onHostChanged = () => io.to(room.id).emit('room:hostChanged', hostState(room));
        socket.join(room.id);
        room.onClosed = (closedRoom, reason) => {
          roomHistory.closed(closedRoom, reason).catch(error => console.error('Room history close failed:', error.message));
        };
        roomHistory.opened(room).catch(error => console.error('Room history open failed:', error.message));

        reply({
          success: true,
          room: {
            id: room.id,
            name: room.name,
            ...hostState(room),
          },
        });

        // Broadcast updated room list
        notifyLobby();
        console.log(`🏠 Room created: ${room.name} (${room.id}) by ${socket.user.username}`);
      } catch (error) {
        console.error('Room creation failed:', error.message);
        safeReply(callback)({ success: false, error: 'Chưa tạo được phòng. Vui lòng thử lại.' });
      } finally { if (creatingRoom === request) creatingRoom = null; }
    });

    // Join an existing room
    socket.on('room:join', (payload, callback) => {
      const reply = safeReply(callback);
      const { roomId, password } = safeObject(payload);
      if (typeof roomId !== 'string') return reply({ success: false, error: 'Room not found' });
      const room = getRoom(roomId);
      if (!room) return reply({ success: false, error: 'Room not found' });
      if (room.ending) return reply({ success: false, error: 'Phòng đang kết thúc.' });

      const isAlreadyMember = room.members.has(socket.id);

      // Check password only for new members
      if (!isAlreadyMember && room.password && room.password !== password) {
        return reply({ success: false, error: 'Wrong password' });
      }

      const previousRoom = findRoomBySocket(socket.id);
      if (previousRoom !== room) creatingRoom = null;
      if (previousRoom && previousRoom !== room) leave(socket);

      const previousHost = room.hostSocketId;
      room.onHostChanged = () => io.to(room.id).emit('room:hostChanged', hostState(room));
      joinRoom(roomId, socket.id, socket.user);
      socket.join(roomId);
      if (previousHost !== room.hostSocketId) room.onHostChanged();

      // Get current state for the new joiner
      const playbackState = getPlaybackState(room);
      const members = uniqueMembers(room);

      reply({
        success: true,
        room: {
          id: room.id,
          name: room.name,
          ...hostState(room),
        },
        playbackState,
        members,
        messages: room.messages.slice(-50), // Last 50 messages
        restricted: Array.from(room.restricted),
      });

      // Notify others only if new member
      if (!isAlreadyMember) {
        const current = room.queue[room.currentIndex];
        if (current && (current.easterEgg === 'christmas' || isChristmasEasterEggVideo(current.videoId))) {
          recordEasterEggHeard(pool, [String(socket.user.userId || '')], current.videoId).catch(() => {});
        }
        socket.to(roomId).emit('member:joined', {
          userId: socket.user.userId,
          username: socket.user.username,
          equippedBadge: socket.user.equippedBadge,
          nameColor: socket.user.nameColor,
        });
        notifyLobby();
        console.log(`➡️ ${socket.user.username} joined room ${room.name}`);
      }
    });

    // Leave room
    socket.on('room:leave', (payload) => {
      const { roomId } = safeObject(payload);
      if (roomId && findRoomBySocket(socket.id)?.id !== roomId) return;
      leave(socket);
    });

    // --- PLAYBACK EVENTS ---
    socket.on('player:sync', (callback) => {
      const reply = safeReply(callback);
      const room = findRoomBySocket(socket.id);
      if (!room || room.ending) return reply({ success: false });
      const state = getPlaybackState(room);
      reply({ success: true, playbackId: room.playbackId, videoId: state.currentSong?.videoId, currentTime: state.currentTime, isPlaying: state.isPlaying });
    });

    socket.on('player:clock', (payload) => {
      const { videoId, currentTime, duration } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      const song = room?.queue[room.currentIndex];
      if (!room || room.hostSocketId !== socket.id || !room.isPlaying || !song || song.videoId !== videoId ||
          !Number.isFinite(duration) || duration <= 0 || duration > 604800 ||
          !Number.isFinite(currentTime) || currentTime < 0 || currentTime > duration) return;
      if (!matchesPlayback(room, payload)) return;
      const previous = room.audioClock;
      const progressAt = previous?.song === song && previous.position === currentTime ? previous.progressAt : Date.now();
      room.audioClock = { song, duration, position: currentTime, progressAt };
      // Media reports supply duration; only explicit seeks can move the room clock.
    });
    socket.on('room:sleepAfterTrack', (payload, callback) => {
      const room = findRoomBySocket(socket.id);
      if (!room || room.hostSocketId !== socket.id || !payload || !matchesPlayback(room, payload) ||
          (payload.enabled && (!room.playbackId || room.finished))) return safeReply(callback)({ success: false });
      room.sleepAfter = payload.enabled ? { playbackId: room.playbackId, userId: room.hostId } : null;
      safeReply(callback)({ success: true });
    });
    socket.on('room:end', (callback) => {
      const room = findRoomBySocket(socket.id);
      if (!room || room.hostSocketId !== socket.id) {
        return safeReply(callback)({ success: false, error: 'Chỉ host mới có thể kết thúc phòng.' });
      }
      return endRoom(room, callback);
    });

    const play = (payload, callback) => {
      const room = findRoomBySocket(socket.id);
      if (!room?.queue[room.currentIndex] || !matchesPlayback(room, safeObject(payload))) return safeReply(callback)({ success: false });
      // Anyone can play/pause
      cancelAutoplay(room);
      const replay = room.finished;
      const currentTime = replay ? 0 : getPlaybackState(room).currentTime;
      if (replay) newPlayback(room);
      updatePlaybackState(room, { isPlaying: true, currentTime });
      io.to(room.id).emit('room:listeningTime', getListeningTime(room));
      rememberArtist(room, room.queue[room.currentIndex]);
      if (replay) publish(room);
      else {
        prepareAudio(room);
        prepareArtists(room);
        recordCurrentEasterEgg(room);
        io.to(room.id).emit('player:play', { currentTime, playbackId: room.playbackId });
      }
      safeReply(callback)({ success: true });
    };
    socket.on('player:play', play);

    const pause = (payload, callback) => {
      const room = findRoomBySocket(socket.id);
      if (!room?.queue[room.currentIndex] || !matchesPlayback(room, safeObject(payload))) return safeReply(callback)({ success: false });
      // Anyone can pause
      cancelAutoplay(room);
      const currentTime = getPlaybackState(room).currentTime;
      updatePlaybackState(room, { isPlaying: false, currentTime });
      io.to(room.id).emit('room:listeningTime', getListeningTime(room));
      io.to(room.id).emit('player:autoplayChanged', { autoplay: room.autoplay, autoplayLoading: false, autoplayError: '' });
      io.to(room.id).emit('player:pause', { currentTime, playbackId: room.playbackId });
      safeReply(callback)({ success: true });
    };
    socket.on('player:pause', pause);

    const seek = (payload, callback) => {
      const { currentTime } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      if (!room?.queue[room.currentIndex] || room.hostSocketId !== socket.id ||
          !matchesPlayback(room, safeObject(payload)) || !Number.isFinite(currentTime) ||
          currentTime < 0 || currentTime > 604800) return safeReply(callback)({ success: false });

      cancelAutoplay(room);
      room.finished = false;
      updatePlaybackState(room, { currentTime });
      io.to(room.id).emit('player:seek', { currentTime, playbackId: room.playbackId });
      safeReply(callback)({ success: true });
    };
    socket.on('player:seek', seek);

    for (const event of ['player:next', 'player:ended', 'player:errorSkip']) {
      socket.on(event, (rawPayload) => {
        const payload = safeObject(rawPayload);
        const room = findRoomBySocket(socket.id);
        if (!room || room.hostSocketId !== socket.id) return;
        const current = room.queue[room.currentIndex];
        if (!current || !matchesPlayback(room, payload)) return;
        if (event === 'player:ended') {
          if (!payload.playbackId && room.playbackMode === 'repeat') {
            if (Date.now() - (room.lastRepeatEndedAt || 0) < 1500) return;
            room.lastRepeatEndedAt = Date.now();
          }
          return trackEnded(room, payload.duration || room.audioClock?.duration || durationSeconds(current.duration));
        }
        if (event === 'player:errorSkip') {
          if (room.lastErrorSong === current) return;
          room.lastErrorSong = current;
          if ([101, 150].includes(payload.errorCode)) {
            room.blockedVideoIds ||= new Set();
            room.blockedVideoIds.add(current.videoId);
          }
        }
        console.log('[player:advance]', JSON.stringify({
          roomId: room.id, videoId: current.videoId, event,
          currentTime: Number.isFinite(payload.currentTime) ? payload.currentTime : null,
          duration: Number.isFinite(payload.duration) ? payload.duration : null,
          errorCode: Number.isInteger(payload.errorCode) ? payload.errorCode : null,
        }));
        advance(room, event === 'player:errorSkip');
      });
    }

    // --- QUEUE EVENTS ---

    socket.on('queue:autoAdd', async (callback) => {
      const room = findRoomBySocket(socket.id);
      if (!room) return safeReply(callback)({ success: false, error: 'Bạn chưa ở trong phòng.' });
      const result = await addAutomaticSong(room, socket.id, socket.user, {
        recommend, isCurrent: () => getRoom(room.id) === room,
      });
      if (result.success) {
        prepareAudio(room);
        io.to(room.id).emit('queue:updated', queueState(room));
      }
      safeReply(callback)(result);
    });

    const addSong = (song, callback) => {
      const reply = safeReply(callback);
      const room = findRoomBySocket(socket.id);
      if (!room || (song?.roomId && song.roomId !== room.id)) return reply({ success: false });
      const cleanSong = sanitizeSong(song);
      if (!cleanSong) return reply({ success: false, error: 'Bài hát không hợp lệ.' });

      const newSong = {
        ...cleanSong,
        addedBy: socket.user.username,
        recommended: false,
      };

      const result = addToQueue(room, newSong, socket.user.userId);
      if (result === 'restricted') return reply({ success: false, error: 'Bạn đã bị hạn chế thêm nhạc' });
      if (!result) return reply({ success: false, error: 'Hàng đợi đã đầy' });
      prepareAudio(room);

      io.to(room.id).emit('queue:updated', queueState(room));

      // If this is the first song, notify about song change
      if (room.queue.length === 1) {
        updatePlaybackState(room, { isPlaying: true, currentTime: 0 });
        prepareArtists(room);
    recordCurrentEasterEgg(room);
        rememberArtist(room, room.queue[room.currentIndex]);
        io.to(room.id).emit('player:songChanged', {
          playbackState: getPlaybackState(room),
        });
      }

      reply({ success: true });
      console.log(`🎵 ${socket.user.username} added "${cleanSong.title}" to queue`);
    };
    socket.on('queue:add', addSong);

    socket.on('queue:remove', (payload, callback) => {
      const reply = safeReply(callback);
      const { index } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      if (!room) return reply({ success: false });
      if (isRestricted(room, socket.user.userId)) return reply({ success: false, error: 'Bạn đã bị hạn chế thao tác hàng đợi' });
      if (!Number.isInteger(index)) return reply({ success: false, error: 'Cannot remove this song' });

      if (!matchesQueue(room, payload, index)) {
        socket.emit('queue:updated', queueState(room));
        return reply({ success: false, code: 'STALE_QUEUE', error: 'Hàng đợi đã thay đổi. Hãy chọn lại bài.' });
      }
      const result = removeFromQueue(room, index);
      if (!result) return reply({ success: false, error: 'Cannot remove this song' });
      prepareAudio(room);

      io.to(room.id).emit('queue:updated', queueState(room));

      safeReply(callback)({ success: true });
    });

    socket.on('queue:move', (payload, callback) => {
      const reply = safeReply(callback);
      const { fromIndex, toIndex } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      if (!room) return reply({ success: false });
      if (isRestricted(room, socket.user.userId)) return reply({ success: false, error: 'Bạn đã bị hạn chế thao tác hàng đợi' });
      if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) return reply({ success: false, error: 'Cannot move this song' });

      if (!matchesQueue(room, payload, fromIndex)) {
        socket.emit('queue:updated', queueState(room));
        return reply({ success: false, code: 'STALE_QUEUE', error: 'Hàng đợi đã thay đổi. Hãy chọn lại bài.' });
      }
      const result = moveInQueue(room, fromIndex, toIndex);
      if (!result) return reply({ success: false, error: 'Cannot move this song' });
      prepareAudio(room);

      io.to(room.id).emit('queue:updated', queueState(room));

      safeReply(callback)({ success: true });
    });

    // --- AUTOPLAY ---

    const changeMode = (callback, targetMode) => {
      const room = findRoomBySocket(socket.id);
      if (!room || room.hostSocketId !== socket.id) return safeReply(callback)({ success: false });
      cancelAutoplay(room);
      cyclePlaybackMode(room, targetMode);
      prepareAudio(room);
      publish(room);
      io.to(room.id).emit('queue:updated', queueState(room));
      safeReply(callback)({ success: true, playbackMode: room.playbackMode });
    };
    socket.on('player:cycleMode', callback => changeMode(callback));

    socket.on('queue:addPlaylist', async (callback) => {
      const room = findRoomBySocket(socket.id);
      if (!room || room.ending || isRestricted(room, socket.user.userId)) return safeReply(callback)({ success: false, error: 'Chưa thể thêm bài vào phòng.' });
      try {
        const { rows } = await pool.query(`SELECT video_id AS "videoId", title, author, thumbnail_url AS thumbnail, duration_seconds AS duration
          FROM account_favourite_songs WHERE account_id=$1 ORDER BY added_at DESC, video_id LIMIT 201`, [socket.user.userId]);
        if (!socket.connected || findRoomBySocket(socket.id) !== room || room.ending || isRestricted(room, socket.user.userId)) return safeReply(callback)({ success: false, error: 'Chưa thể thêm bài vào phòng.' });
        if (!rows.length) return safeReply(callback)({ success: false, error: 'Playlist chưa có bài hát.' });
        if (rows.length + room.queue.length - Math.max(0, room.currentIndex) > 200) return safeReply(callback)({ success: false, error: 'Hàng đợi không đủ chỗ để thêm toàn bộ playlist (tối đa 200 bài).' });
        const wasEmpty = room.currentIndex === -1;
        for (const song of rows) addToQueue(room, { ...song, addedBy: socket.user.username, recommended: false }, socket.user.userId);
        prepareAudio(room);
        if (wasEmpty) {
          updatePlaybackState(room, { isPlaying: true, currentTime: 0 });
          rememberArtist(room, room.queue[room.currentIndex]);
          publish(room);
        }
        io.to(room.id).emit('queue:updated', queueState(room));
        safeReply(callback)({ success: true, count: rows.length });
      } catch { safeReply(callback)({ success: false, error: 'Chưa thêm được playlist. Vui lòng thử lại.' }); }
    });

    const changeAutoplay = (callback) => {
      const room = findRoomBySocket(socket.id);
      if (!room || room.hostSocketId !== socket.id) return safeReply(callback)({ success: false });

      const autoplay = toggleAutoplay(room);
      if (!autoplay) cancelAutoplay(room);
      room.autoplayError = '';
      io.to(room.id).emit('player:autoplayChanged', { autoplay, autoplayLoading: room.autoplayLoading, autoplayError: '' });
      safeReply(callback)({ success: true, autoplay });
    };
    socket.on('player:toggleAutoplay', changeAutoplay);

    // --- MEMBER MANAGEMENT (Host only) ---

    socket.on('member:kick', (payload, callback) => {
      const reply = safeReply(callback);
      const { targetUserId } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      if (!room || room.hostSocketId !== socket.id || typeof targetUserId !== 'string' || !targetUserId) return reply({ success: false });
      if (String(targetUserId) === String(room.hostId)) return safeReply(callback)({ success: false, error: 'Cannot kick yourself' });

      let kickedSocketId = kickMember(room, targetUserId);
      if (!kickedSocketId) return safeReply(callback)({ success: false, error: 'Member not found' });
      while (kickedSocketId) {
        const kickedSocket = io.sockets.sockets.get(kickedSocketId);
        kickedSocket?.leave(room.id);
        kickedSocket?.emit('room:kicked');
        kickedSocketId = kickMember(room, targetUserId);
      }

      io.to(room.id).emit('member:left', { userId: targetUserId });
      io.to(room.id).emit('member:listUpdated', { members: uniqueMembers(room), restricted: Array.from(room.restricted) });
      notifyLobby();
      safeReply(callback)({ success: true });
    });

    socket.on('member:restrict', (payload, callback) => {
      const reply = safeReply(callback);
      const { targetUserId } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      if (!room || room.hostSocketId !== socket.id || typeof targetUserId !== 'string' || !targetUserId) return reply({ success: false });
      if (String(targetUserId) === String(room.hostId)) return safeReply(callback)({ success: false });

      if (isRestricted(room, targetUserId)) {
        unrestrictMember(room, targetUserId);
      } else {
        restrictMember(room, targetUserId);
      }

      io.to(room.id).emit('member:listUpdated', { members: uniqueMembers(room), restricted: Array.from(room.restricted) });
      safeReply(callback)({ success: true, restricted: Array.from(room.restricted) });
    });

    socket.on('member:transferHost', (payload, callback) => {
      const reply = safeReply(callback);
      const { targetUserId } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      if (!room || room.hostSocketId !== socket.id || typeof targetUserId !== 'string' || !targetUserId) return reply({ success: false });
      if (String(targetUserId) === String(room.hostId)) return safeReply(callback)({ success: false });

      const transferred = transferHost(room, targetUserId);
      if (!transferred) return safeReply(callback)({ success: false });

      io.to(room.id).emit('room:hostChanged', hostState(room));
      io.to(room.id).emit('member:listUpdated', { members: uniqueMembers(room), restricted: Array.from(room.restricted) });
      safeReply(callback)({ success: true });
    });

    // --- CHAT EVENTS ---

    let lastTypingAt = 0;
    socket.on('chat:typing', (payload) => {
      const { roomId, typing } = safeObject(payload);
      const room = findRoomBySocket(socket.id);
      if (!room || room.ending || room.id !== roomId || typeof typing !== 'boolean') return;
      if (typing && Date.now() - lastTypingAt < 1000) return;
      if (typing) lastTypingAt = Date.now();
      socket.to(room.id).emit('chat:typing', { roomId: room.id, socketId: socket.id,
        userId: String(socket.user.userId), username: socket.user.username, typing });
    });

    socket.on('chat:message', (payload, callback) => {
      const { text, replyToId, attachmentId, requestId, roomId } = safeObject(payload);
      const reply = result => { if (typeof callback === 'function') callback(result); };
      const room = findRoomBySocket(socket.id);
      if (!room || (roomId && room.id !== roomId)) return reply({ success: false, error: 'Đang kết nối lại với phòng. Hãy thử lại.', code: 'ROOM_NOT_JOINED' });
      if (!room || room.ending || typeof text !== 'string' || (!text.trim() && !attachmentId)) return reply({ success: false, error: 'Nhập tin nhắn hoặc chọn ảnh/video.' });
      if (requestId !== undefined && (typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId))) return reply({ success: false, error: 'Yêu cầu không hợp lệ.' });
      const previous = requestId && room.messages.find(message => message.requestId === requestId && message.userId === String(socket.user.userId));
      if (previous) return reply({ success: true });
      const attachment = attachmentId ? claimAttachment(attachmentId, room, socket.user.userId) : null;
      if (attachmentId && !attachment) return reply({ success: false, error: 'Tệp đã hết hạn. Hãy chọn lại tệp.', code: 'ATTACHMENT_EXPIRED' });

      const original = typeof replyToId === 'string' ? room.messages.find(message => message.id === replyToId) : null;

      const message = {
        id: randomUUID(),
        ...(requestId ? { requestId } : {}),
        ...(attachment ? { attachment } : {}),
        userId: String(socket.user.userId),
        hearts: [],
        username: socket.user.username,
        isAdmin: !!socket.user.isAdmin,
        equippedBadge: socket.user.equippedBadge,
        nameColor: socket.user.nameColor,
        text: text.trim().slice(0, 500),
        replyTo: original ? { id: original.id, userId: original.userId, username: original.username, nameColor: original.nameColor || '', text: original.text || (original.attachment?.type.startsWith('video/') ? 'Video' : 'Ảnh') } : null,
        timestamp: Date.now(),
      };

      room.messages.push(message);
      // Keep only last 200 messages
      if (room.messages.length > 200) {
        room.messages = room.messages.slice(-200);
      }
      changed();

      io.to(room.id).emit('chat:message', message);
      socket.to(room.id).emit('chat:typing', { roomId: room.id, socketId: socket.id,
        userId: String(socket.user.userId), username: socket.user.username, typing: false });
      reply({ success: true });
      const currentSong = room.queue[room.currentIndex];
      const executeRoomAction = async (action, args) => {
        if (!socket.connected || findRoomBySocket(socket.id) !== room || room.ending) return { success: false, error: 'Người gọi không còn ở trong phòng.' };
        if (action === 'add_music') {
          let result;
          addSong(args.song, value => { result = value; });
          return result;
        }
        if (!['play', 'pause', 'skip', 'seek', 'set_mode', 'set_autoplay'].includes(action)) return { success: false, error: 'Thao tác không hợp lệ.' };
        if (!['play', 'pause'].includes(action) && room.hostSocketId !== socket.id) return { success: false, error: 'Chỉ chủ phòng có quyền thực hiện thao tác này.' };
        if (['play', 'pause', 'skip', 'seek'].includes(action) && (!currentSong || room.queue[room.currentIndex] !== currentSong)) return { success: false, error: 'Bài đang phát đã thay đổi hoặc chưa có bài hát. Hãy yêu cầu lại.' };
        if (action === 'play') play();
        else if (action === 'pause') pause();
        else if (action === 'skip') {
          if (room.autoplayRequest && room.currentIndex + 1 >= room.queue.length) return { success: false, error: 'Đang chờ tìm bài tiếp theo.' };
          await advance(room);
          return { success: room.queue[room.currentIndex] !== currentSong, currentSong: room.queue[room.currentIndex]?.title || null,
            error: room.queue[room.currentIndex] === currentSong ? 'Không có bài tiếp theo để chuyển.' : undefined };
        } else if (action === 'seek') {
          if (!Number.isFinite(args.seconds) || args.seconds < 0 || args.seconds > 604800) return { success: false, error: 'Thời gian tua không hợp lệ.' };
          seek({ currentTime: args.seconds });
        } else if (action === 'set_mode') {
          if (!['off', 'repeat', 'shuffle'].includes(args.mode)) return { success: false, error: 'Chế độ không hợp lệ.' };
          let result;
          changeMode(value => { result = value; }, args.mode);
          return result;
        } else if (action === 'set_autoplay') {
          if (typeof args.enabled !== 'boolean') return { success: false, error: 'Trạng thái tự động phát không hợp lệ.' };
          if (room.autoplay !== args.enabled) changeAutoplay();
        }
        return { success: true, action, autoplay: room.autoplay, isPlaying: room.isPlaying };
      };
      void replyToEcho(io, room, message, executeRoomAction).catch(() => console.warn('[echo] Reply failed'));
    });

    for (const action of ['edit', 'delete', 'heart']) {
      socket.on(`chat:${action}`, (rawPayload, callback) => {
        const payload = safeObject(rawPayload);
        const reply = result => { if (typeof callback === 'function') callback(result); };
        const room = findRoomBySocket(socket.id);
        const message = room?.messages.find(item => item.id === payload?.messageId);
        if (!message) return reply({ success: false, error: 'Tin nhắn không còn tồn tại.' });
        const userId = String(socket.user.userId);
        if (action !== 'heart' && message.userId !== userId) {
          return reply({ success: false, error: 'Bạn chỉ có thể sửa hoặc xóa tin nhắn của mình.' });
        }
        if (action === 'heart') {
          if (typeof payload.liked !== 'boolean') return reply({ success: false, error: 'Thao tác không hợp lệ.' });
          const hearts = new Set(message.hearts || []);
          if (payload.liked) hearts.add(userId); else hearts.delete(userId);
          message.hearts = [...hearts];
        } else if (action === 'edit') {
          if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.trim().length > 500) {
            return reply({ success: false, error: 'Tin nhắn cần từ 1 đến 500 ký tự.' });
          }
          message.text = payload.text.trim();
          message.editedAt = Date.now();
          for (const item of room.messages) if (item.replyTo?.id === message.id) item.replyTo.text = message.text;
        } else {
          room.messages = room.messages.filter(item => item.id !== message.id);
          for (const item of room.messages) if (item.replyTo?.id === message.id) {
            item.replyTo = { ...item.replyTo, text: '', deleted: true };
          }
        }
        changed();
        io.to(room.id).emit('chat:updated', { messages: room.messages });
        reply({ success: true });
      });
    }

    // --- DISCONNECT ---

    socket.on('disconnect', (reason) => {
      leave(socket, { reconnecting: reason !== 'server namespace disconnect' });
      console.log(`🔌 Disconnected: ${socket.user.username}`);
    });
  });
}

function handleLeaveRoom(socket, io, notifyLobby, options) {
  const room = findRoomBySocket(socket.id);
  if (!room) return;

  const roomId = room.id;
  socket.to(roomId).emit('chat:typing', { roomId, socketId: socket.id,
    userId: String(socket.user.userId), username: socket.user.username, typing: false });
  const previousHost = room.hostSocketId;
  const result = leaveRoom(roomId, socket.id, options);
  if (!room.members.size) cancelAutoplay(room);

  socket.leave(roomId);

  if (result && !result.deleted) {
    if (![...room.members.values()].some(member => member.userId === socket.user.userId)) socket.to(roomId).emit('member:left', {
      userId: socket.user.userId,
      username: socket.user.username,
    });

    // If host changed, notify
    if (result.room.hostSocketId !== previousHost) {
      io.to(roomId).emit('room:hostChanged', hostState(result.room));
    }
  }

  notifyLobby();
}

module.exports = { setupSocket };
