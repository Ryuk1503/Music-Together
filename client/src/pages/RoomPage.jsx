import { useState, useEffect, useCallback, useRef , useMemo } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { subscribeToSession, controlsRoom } from '../roomSession';
import useYouTubePlayer from '../hooks/useYouTubePlayer';
import Player from '../components/Player';
import SearchPanel from '../components/SearchPanel';
import Queue from '../components/Queue';
import Chat from '../components/Chat';
import MemberList from '../components/MemberList';
import RoomPlaylist from '../components/RoomPlaylist';
import ListeningTimer from '../components/ListeningTimer';
import SessionSummary from '../components/SessionSummary';
import { ArrowLeft, Crown, Users, Music, ListMusic, LogOut, Play, Pause, MoreVertical, Timer } from 'lucide-react';
import { Capacitor, registerPlugin } from '@capacitor/core';

const MusicControls = registerPlugin('MusicControls');
const hasNativeControls = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MusicControls');

export default function RoomPage({ minimized = false, onExit } = {}) {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [summary, setSummary] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(`room-summary:${roomId}`)); } catch { return null; }
  });
  const endedRef = useRef(!!summary);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState('');
  const { user } = useAuth();
  const socket = useSocket();
  const yt = useYouTubePlayer();

  const [room, setRoom] = useState(null);
  const [members, setMembers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [queue, setQueue] = useState([]);
  const [queueVersion, setQueueVersion] = useState();
  const [playbackId, setPlaybackId] = useState();
  const [reconnecting, setReconnecting] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [currentSong, setCurrentSong] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => {
    try {
      const saved = parseFloat(localStorage.getItem('ytm-volume'));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 1) return saved;
    } catch { /* ignore */ }
    return 0.7;
  });
  const [songLoudnessDb, setSongLoudnessDb] = useState(null);
  const currentSongIdRef = useRef(null);
  currentSongIdRef.current = currentSong?.videoId || null;
  const [isHost, setIsHost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showMembers, setShowMembers] = useState(false);
  const [showPlaylist, setShowPlaylist] = useState(false);
  const closePlaylist = useCallback(() => setShowPlaylist(false), []);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [sleepTimer, setSleepTimer] = useState(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0);
  const sleepMenuRef = useRef(null);
  const [hideVideo, setHideVideo] = useState(() => {
    try { return localStorage.getItem('ytm-hide-video') === '1'; } catch { return false; }
  });
  const handleToggleHideVideo = useCallback(() => {
    setHideVideo(prev => {
      const next = !prev;
      try { localStorage.setItem('ytm-hide-video', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }, []);
  useEffect(() => {
    const updateBadge = ({ userId, equippedBadge }) => {
      setMembers(current => current.map(member => member.userId === userId ? { ...member, equippedBadge } : member));
      setMessages(current => current.map(message => message.userId === userId ? { ...message, equippedBadge } : message));
    };
    socket?.on('account:badgeUpdated', updateBadge);
    const updateLoudness = ({ videoId, loudnessDb }) => {
      if (videoId && videoId === currentSongIdRef.current && typeof loudnessDb === 'number' && Number.isFinite(loudnessDb)) {
        setSongLoudnessDb(loudnessDb);
      }
    };
    socket?.on('player:loudness', updateLoudness);
    const updateNameColor = ({ userId, nameColor }) => {
      setMembers(current => current.map(member => String(member.userId) === String(userId) ? { ...member, nameColor } : member));
    };
    socket?.on('account:nameColorUpdated', updateNameColor);
    return () => { socket?.off('account:badgeUpdated', updateBadge); socket?.off('player:loudness', updateLoudness); socket?.off('account:nameColorUpdated', updateNameColor); };
  }, [socket]);
  const [showRoomOptions, setShowRoomOptions] = useState(false);
  const roomOptionsRef = useRef(null);
  useEffect(() => {
    if (!showRoomOptions) return;
    const closeOutside = event => {
      if (!roomOptionsRef.current?.contains(event.target)) setShowRoomOptions(false);
    };
    const closeOnEscape = event => {
      if (event.key === 'Escape') {
        setShowRoomOptions(false);
        roomOptionsRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [showRoomOptions]);
  const [listeningTime, setListeningTime] = useState(null);
  const [timerConnected, setTimerConnected] = useState(false);
  const receiveListeningTime = (snapshot) => {
    setListeningTime({ ...snapshot, receivedAt: performance.now() });
    setTimerConnected(true);
  };
  const [autoplay, setAutoplay] = useState(true);
  const [playbackMode, setPlaybackMode] = useState('off');
  const [autoplayLoading, setAutoplayLoading] = useState(false);
  const [autoplayError, setAutoplayError] = useState('');
  const [restricted, setRestricted] = useState([]);
  const [autoAdding, setAutoAdding] = useState(false);
  const [autoAddError, setAutoAddError] = useState('');
  const [mobileTab, setMobileTab] = useState('player'); // 'player' | 'queue' | 'members' | 'playlist'
  const [searchFocused, setSearchFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const maxWindowHeightRef = useRef(typeof window !== 'undefined' ? window.innerHeight : 800);
  const pendingSeekRef = useRef(0); // for syncing playback position on join
  const clockCorrectionRef = useRef(null);
  const lastClockProbeRef = useRef(-Infinity);
  const desiredPlayingRef = useRef(false);
  const nativeActionsRef = useRef({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      if (window.innerHeight > maxWindowHeightRef.current) {
        maxWindowHeightRef.current = window.innerHeight;
      }
      const vv = window.visualViewport;
      const currentHeight = vv ? vv.height : window.innerHeight;
      const isKeyboard = maxWindowHeightRef.current - currentHeight > 140;
      setKeyboardOpen(isKeyboard);
    };

    window.addEventListener('resize', handleResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleResize);
      }
    };
  }, []);

  const hideQueueOnMobile = searchFocused || keyboardOpen;

  const rawSongTitle = currentSong?.title?.trim() || '';
  const cleanSongTitle = rawSongTitle
    .replace(/\s*(?:\[[^\]]*\]|［[^］]*］|【[^】]*】|\([^)]*\)|（[^）]*）)/g, '')
    .replace(/\s*[|｜].*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || rawSongTitle;

  // Media Session API — lock screen controls & metadata
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentSong) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: cleanSongTitle,
      artist: currentSong.author || '',
      artwork: currentSong.thumbnail ? [{ src: currentSong.thumbnail, sizes: '480x360', type: 'image/jpeg' }] : [],
    });
  }, [currentSong?.videoId]);

  useEffect(() => {
    document.title = (!summary && cleanSongTitle) || 'Music Together';
    return () => { document.title = 'Music Together'; };
  }, [cleanSongTitle, summary]);

  // Join room on mount
  useEffect(() => {
    if (!socket || endedRef.current) return;

    const password = location.state?.password || null;
    return subscribeToSession(socket, { roomId, password }, (res) => {
      setReconnecting(false);
      setRoom(res.room);
      setMembers(res.members);
      setMessages(res.messages || []);
      const canControl = controlsRoom(res.room, socket, user.id);
      setIsHost(canControl);
      if (canControl) setSleepTimer(timer => res.room.sleepAfter ? { mode: 'song' } : timer?.mode === 'time' ? timer : null);
      setRestricted(res.restricted || []);

      if (res.playbackState) {
        receiveListeningTime(res.playbackState.listeningTime);
        setQueue(res.playbackState.queue);
        setQueueVersion(res.playbackState.queueVersion);
        setPlaybackId(res.playbackState.playbackId);
        setCurrentIndex(res.playbackState.currentIndex);
        setCurrentSong(res.playbackState.currentSong);
        setIsPlaying(res.playbackState.isPlaying);
        setCurrentTime(res.playbackState.currentTime);
        setAutoplay(res.playbackState.autoplay ?? true);
        setPlaybackMode(res.playbackState.playbackMode || 'off');
        setAutoplayLoading(res.playbackState.autoplayLoading || false);
        setAutoplayError(res.playbackState.autoplayError || '');
        pendingSeekRef.current = res.playbackState.currentTime || 0;
        desiredPlayingRef.current = res.playbackState.isPlaying;
        if (res.playbackState.currentSong) yt.loadVideo(res.playbackState.currentSong.videoId, pendingSeekRef.current, desiredPlayingRef.current, { preservePosition: true, playbackId: res.playbackState.playbackId });
      }

      setLoading(false);
    }, (error) => {
      if (onExit) onExit(error);
      else navigate('/', { replace: true, state: { error } });
    }, () => setReconnecting(true));
  }, [socket, roomId, user.id, location.state?.password, navigate, onExit]);

  // Socket snapshots load the video; the hook queues them until IFrame readiness.
  useEffect(() => {
    setDuration(0);
    setSongLoudnessDb(typeof currentSong?.loudnessDb === 'number' && Number.isFinite(currentSong.loudnessDb) ? currentSong.loudnessDb : null);
  }, [currentSong?.videoId]);

  const effectiveVolume = useMemo(() => {
    if (volume <= 0) return 0;
    if (typeof songLoudnessDb === 'number' && Number.isFinite(songLoudnessDb) && songLoudnessDb < 0) {
      const boostDb = Math.min(12, -songLoudnessDb);
      return Math.min(1, volume * Math.pow(10, boostDb / 20));
    }
    return volume;
  }, [volume, songLoudnessDb]);

  useEffect(() => { yt.setVolume(effectiveVolume); }, [effectiveVolume, yt.setVolume]);

  useEffect(() => {
    if (!socket || !isHost || !yt.ready || !currentSong || summary) return;
    const sync = () => {
      if (socket.connected && desiredPlayingRef.current) socket.emit('player:clock', {
        roomId, playbackId, videoId: currentSong.videoId, currentTime: yt.getCurrentTime(), duration: yt.getDuration(),
      });
    };
    sync();
    const timer = setInterval(sync, 2000);
    return () => clearInterval(timer);
  }, [socket, isHost, yt.ready, roomId, playbackId, currentSong?.videoId, summary, yt.getCurrentTime, yt.getDuration]);

  // Track the native player position for the page and system media controls
  useEffect(() => {
    if (!yt.ready) return;
    const interval = setInterval(() => {
      const ct = yt.getCurrentTime();
      const dur = yt.getDuration();
      if (yt.foreground && ct > 0) setCurrentTime(ct);
      if (dur > 0) {
        if (yt.foreground) setDuration(dur);
        try { navigator.mediaSession?.setPositionState({ duration: dur, playbackRate: 1, position: Math.min(ct, dur) }); } catch { /* Unsupported API. */ }
      }
    }, yt.foreground ? 500 : 1000);
    return () => clearInterval(interval);
  }, [yt.ready, yt.foreground, yt.getCurrentTime, yt.getDuration]);

  // Local playback events update this device; room commands are explicit actions.
  useEffect(() => {
    yt.onProgressRef.current = payload => {
      if (socket?.connected && !endedRef.current) socket.emit('listening:progress', payload);
    };
    yt.onPlayingRef.current = () => {
      if (endedRef.current) { yt.pause(); return; }
      setIsPlaying(true);
      if (isHost && socket?.connected) socket.emit('player:clock', {
        roomId, playbackId, videoId: currentSong?.videoId, currentTime: yt.getCurrentTime(), duration: yt.getDuration(),
      });
    };
    yt.onPausedRef.current = () => {
      setIsPlaying(false);
      // A local interruption (screen lock, buffering, call) must not pause the room.
    };
    yt.onEndedRef.current = () => {
      setIsPlaying(false);
      if (isHost && socket?.connected) socket.emit('player:ended', {
        roomId, playbackId, videoId: currentSong?.videoId, currentTime: yt.getCurrentTime(), duration: yt.getDuration(),
      });
    };
    yt.onErrorRef.current = (errorCode) => {
      if (isHost && socket?.connected) socket.emit('player:errorSkip', {
        roomId, playbackId, videoId: currentSong?.videoId, currentTime: yt.getCurrentTime(), duration: yt.getDuration(), errorCode,
      });
    };
  }, [roomId, playbackId, currentSong?.videoId, isHost, socket, yt.onPlayingRef, yt.onPausedRef, yt.onEndedRef, yt.onErrorRef, yt]);

  // Socket event listeners
  useEffect(() => {
    let playbackRevision = 0;
    let driftSince = null;
    let driftDirection = 0;
    if (!socket) return;

    const onMemberJoined = (member) => {
      setMembers((prev) => [...prev.filter((m) => m.userId !== member.userId), member]);
    };

    const onMemberLeft = (member) => {
      setMembers((prev) => prev.filter((m) => m.userId !== member.userId));
    };

    const onHostChanged = (host) => {
      const canControl = controlsRoom(host, socket, user.id);
      setIsHost(canControl);
      if (canControl && host.sleepAfter) setSleepTimer({ mode: 'song' });
      setRoom((prev) => (prev ? { ...prev, ...host } : prev));
    };

    const onPlayerPlay = ({ currentTime: ct }) => {
      playbackRevision++;
      desiredPlayingRef.current = true;
      setIsPlaying(true);
      setCurrentTime(ct);
      yt.seekTo(ct);
      yt.play();
    };

    const onPlayerPause = ({ currentTime: ct }) => {
      playbackRevision++;
      desiredPlayingRef.current = false;
      setIsPlaying(false);
      setCurrentTime(ct);
      yt.seekTo(ct);
      yt.pause();
    };

    const onPlayerSeek = ({ currentTime: ct }) => {
      playbackRevision++;
      setCurrentTime(ct);
      yt.seekTo(ct);
    };

    const onPlayerClock = ({ videoId, playbackId: id, currentTime: ct }) => {
      if ((id && id !== playbackId) || videoId !== currentSong?.videoId || !desiredPlayingRef.current || !Number.isFinite(ct) ||
          !socket.connected || document.visibilityState !== 'visible' || !yt.isSyncReady() ||
          Math.abs(yt.getCurrentTime() - ct) <= 3) { driftSince = null; return; }
      const direction = Math.sign(yt.getCurrentTime() - ct);
      if (driftSince == null || direction !== driftDirection) {
        driftSince = performance.now(); driftDirection = direction; return;
      }
      if (performance.now() - driftSince < 3000 || clockCorrectionRef.current || performance.now() - lastClockProbeRef.current < 5000) return;
      const probe = { startedAt: performance.now(), revision: playbackRevision };
      clockCorrectionRef.current = probe;
      lastClockProbeRef.current = probe.startedAt;
      socket.timeout(3000).emit('player:sync', (err, result) => {
        if (clockCorrectionRef.current !== probe) return;
        clockCorrectionRef.current = null;
        const roundTrip = performance.now() - probe.startedAt;
        if (!active || err || !result?.success || !result.isPlaying || result.videoId !== videoId ||
            (result.playbackId && result.playbackId !== playbackId) ||
            !Number.isFinite(result.currentTime) || roundTrip > 1500 || playbackRevision !== probe.revision ||
            !desiredPlayingRef.current || document.visibilityState !== 'visible' || !yt.isSyncReady()) return;
        yt.loadVideo(videoId, result.currentTime + roundTrip / 2000, true, { preservePosition: true, synchronize: true });
      });
    };

    const onSongChanged = ({ playbackState }, { snapshot = false } = {}) => {
      playbackRevision++;
      receiveListeningTime(playbackState.listeningTime);
      setQueue(playbackState.queue);
      setQueueVersion(playbackState.queueVersion);
      setPlaybackId(playbackState.playbackId);
      setCurrentIndex(playbackState.currentIndex);
      setCurrentSong(playbackState.currentSong);
      setIsPlaying(playbackState.isPlaying);
      setCurrentTime(playbackState.currentTime);
      setAutoplay(playbackState.autoplay ?? true);
      setPlaybackMode(playbackState.playbackMode || 'off');
      setAutoplayLoading(playbackState.autoplayLoading || false);
      setAutoplayError(playbackState.autoplayError || '');
      desiredPlayingRef.current = playbackState.isPlaying;
      pendingSeekRef.current = playbackState.currentTime || 0;
      if (playbackState.currentSong) {
        yt.loadVideo(playbackState.currentSong.videoId, playbackState.currentTime || 0, playbackState.isPlaying, { preservePosition: true, synchronize: !snapshot, playbackId: playbackState.playbackId });
      }
    };

    const onQueueUpdated = ({ queue: q, currentIndex: ci, queueVersion: version }) => {
      setQueueVersion(version);
      setQueue(q);
      setCurrentIndex(ci);
    };

    const onChatMessage = (message) => {
      setMessages((prev) => [...prev, message].slice(-200));
    };
    const onChatUpdated = ({ messages: updated }) => setMessages(updated);

    const onAutoplayChanged = ({ autoplay: r, autoplayLoading: busy, autoplayError: error }) => {
      setAutoplay(r);
      setAutoplayLoading(!!busy);
      setAutoplayError(error || '');
    };

    const onMemberListUpdated = ({ members: m, restricted: r }) => {
      setMembers(m);
      setRestricted(r || []);
    };

    const onKicked = () => {
      alert('Bạn đã bị đuổi khỏi phòng');
      if (onExit) onExit(); else navigate('/');
    };

    const onRoomEnded = (result) => {
      endedRef.current = true;
      yt.pause();
      setCurrentSong(null);
      setIsPlaying(false);
      setTimerConnected(false);
      setLoading(false);
      setSummary(result);
      try { sessionStorage.setItem(`room-summary:${roomId}`, JSON.stringify(result)); } catch { /* Storage may be unavailable. */ }
    };
    const onEndFailed = message => { setSleepTimer(null); setEndError(message); };
    socket.on('room:endFailed', onEndFailed);
    socket.on('room:ended', onRoomEnded);
    const onTimerDisconnect = () => setTimerConnected(false);
    socket.on('room:listeningTime', receiveListeningTime);
    socket.on('disconnect', onTimerDisconnect);
    let active = true;
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !socket.connected || endedRef.current) return;
      const revision = playbackRevision;
      const startedAt = performance.now();
      socket.timeout(10000).emit('room:join', { roomId, password: location.state?.password || null }, (error, res) => {
        if (!active || error || endedRef.current || document.visibilityState !== 'visible') return;
        if (res?.code === 'AUTH_UNAVAILABLE' || res?.code === 'RATE_LIMIT') return;
        if (!res?.success) {
          const error = res?.error || 'Phòng không còn tồn tại.';
          if (onExit) onExit(error); else navigate('/', { replace: true, state: { error } });
          return;
        }
        setIsHost(controlsRoom(res.room, socket, user.id));
        setMembers(res.members);
        setMessages(res.messages || []);
        setRestricted(res.restricted || []);
        if (playbackRevision !== revision) return;
        if (performance.now() - startedAt > 1500 && res.playbackState.playbackId === playbackId && res.playbackState.currentSong?.videoId === currentSong?.videoId
            && res.playbackState.isPlaying && desiredPlayingRef.current) return;
        if (res.playbackState.isPlaying) res.playbackState.currentTime += (performance.now() - startedAt) / 2000;
        pendingSeekRef.current = res.playbackState.currentTime || 0;
        onSongChanged(res, { snapshot: true });
        if (!res.playbackState.isPlaying) { yt.seekTo(res.playbackState.currentTime || 0); yt.pause(); }
      });
    };
    document.addEventListener('visibilitychange', onVisible);
    socket.on('member:joined', onMemberJoined);
    socket.on('member:left', onMemberLeft);
    socket.on('room:hostChanged', onHostChanged);
    socket.on('player:play', onPlayerPlay);
    socket.on('player:pause', onPlayerPause);
    socket.on('player:seek', onPlayerSeek);
    socket.on('player:clock', onPlayerClock);
    socket.on('player:songChanged', onSongChanged);
    socket.on('queue:updated', onQueueUpdated);
    socket.on('chat:message', onChatMessage);
    socket.on('chat:updated', onChatUpdated);
    socket.on('player:autoplayChanged', onAutoplayChanged);
    socket.on('member:listUpdated', onMemberListUpdated);
    socket.on('room:kicked', onKicked);

    return () => {
      active = false;
      clockCorrectionRef.current = null;
      document.removeEventListener('visibilitychange', onVisible);
      socket.off('room:endFailed', onEndFailed);
      socket.off('room:ended', onRoomEnded);
      socket.off('room:listeningTime', receiveListeningTime);
      socket.off('disconnect', onTimerDisconnect);
      socket.off('member:joined', onMemberJoined);
      socket.off('member:left', onMemberLeft);
      socket.off('room:hostChanged', onHostChanged);
      socket.off('player:play', onPlayerPlay);
      socket.off('player:pause', onPlayerPause);
      socket.off('player:seek', onPlayerSeek);
      socket.off('player:clock', onPlayerClock);
      socket.off('player:songChanged', onSongChanged);
      socket.off('queue:updated', onQueueUpdated);
      socket.off('chat:message', onChatMessage);
      socket.off('chat:updated', onChatUpdated);
      socket.off('player:autoplayChanged', onAutoplayChanged);
      socket.off('member:listUpdated', onMemberListUpdated);
      socket.off('room:kicked', onKicked);
    };
  }, [socket, user, roomId, location.state?.password, navigate, onExit, isHost, playbackId, currentSong?.videoId]);

  // Playback controls — anyone can play/pause
  const sendPlayback = useCallback((event, extra = {}) => {
    if (!socket?.connected || reconnecting || !currentSong) return;
    const target = { roomId, playbackId, videoId: currentSong.videoId, ...extra };
    socket.timeout(5000).emit(event, target, (error, result) => {
      if (!error && result?.success) return setEndError('');
      if (!socket.connected) return;
      setEndError(result?.error || 'Lệnh phát chưa được xác nhận. Hãy thử lại.');
      if (event === 'player:play' && !desiredPlayingRef.current) yt.pause();
    });
  }, [socket, reconnecting, currentSong, roomId, playbackId, yt.pause]);

  const handlePlay = useCallback(() => {
    if (!socket?.connected || reconnecting || !currentSong) return;
    sendPlayback('player:play');
    // Keep the gesture for browsers that require it to unlock audio.
    yt.play();
  }, [socket, reconnecting, currentSong, sendPlayback, yt.play]);

  const handlePause = useCallback(() => {
    sendPlayback('player:pause');
  }, [sendPlayback]);

  const handleSeek = useCallback(
    (time) => {
      if (!isHost || !socket?.connected) return;
      clockCorrectionRef.current = null;
      lastClockProbeRef.current = performance.now();
      sendPlayback('player:seek', { currentTime: time });
    },
    [isHost, socket, sendPlayback]
  );

  const handleNext = useCallback(() => {
    if (!isHost || !socket?.connected || reconnecting || !currentSong) return;
    socket.emit('player:next', { roomId, playbackId, videoId: currentSong.videoId });
  }, [isHost, socket, reconnecting, roomId, playbackId, currentSong]);

  nativeActionsRef.current = currentSong && !summary ? {
    play: handlePlay,
    pause: handlePause,
    nexttrack: isHost ? handleNext : null,
    seekto: isHost ? ({ position }) => {
      if (Number.isFinite(position)) handleSeek(position);
    } : null,
  } : {};

  useEffect(() => {
    if (!hasNativeControls()) return;
    let disposed = false;
    let listener;
    MusicControls.addListener('control', event => {
      if (!disposed) nativeActionsRef.current[event.action]?.(event);
    }).then(handle => {
      if (disposed) handle.remove();
      else listener = handle;
    }).catch(error => console.error('Native music controls listener:', error));
    return () => {
      disposed = true;
      listener?.remove();
      MusicControls.stop().catch(error => console.error('Native music controls stop:', error));
    };
  }, []);

  useEffect(() => {
    if (!hasNativeControls()) return;
    if (!currentSong || summary) {
      MusicControls.stop().catch(error => console.error('Native music controls stop:', error));
      return;
    }
    const update = () => MusicControls.update({
      title: cleanSongTitle,
      artist: currentSong.author || '',
      playing: desiredPlayingRef.current,
      buffering: desiredPlayingRef.current && !yt.isActuallyPlaying(),
      canNavigate: isHost,
      position: yt.getCurrentTime(),
      duration: yt.getDuration(),
    }).catch(error => console.error('Native music controls update:', error));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [currentSong, summary, isPlaying, isHost, yt.getCurrentTime, yt.getDuration, yt.isActuallyPlaying]);

  // System media controls call the same explicit actions as the page buttons.
  useEffect(() => {
    if (hasNativeControls() || !('mediaSession' in navigator)) return;
    const actions = {
      play: currentSong && !summary ? handlePlay : null,
      pause: currentSong && !summary ? handlePause : null,
      nexttrack: currentSong && isHost && !summary ? handleNext : null,
      seekto: currentSong && isHost && !summary ? ({ seekTime }) => {
        if (Number.isFinite(seekTime)) handleSeek(seekTime);
      } : null,
    };
    for (const [action, handler] of Object.entries(actions)) {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* Not supported by every browser. */ }
    }
    navigator.mediaSession.playbackState = !currentSong || summary ? 'none' : isPlaying ? 'playing' : 'paused';
    return () => {
      for (const action of Object.keys(actions)) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch { /* Unsupported action. */ }
      }
    };
  }, [currentSong, summary, isPlaying, isHost, handlePlay, handlePause, handleNext, handleSeek]);

  const handleVolumeChange = useCallback((v) => {
    setVolume(v);
    try { localStorage.setItem('ytm-volume', String(v)); } catch { /* ignore */ }
  }, []);

  // Keyboard shortcuts when not typing in inputs/chat
  const lastUnmutedVolumeRef = useRef(volume > 0 ? volume : 0.7);
  useEffect(() => {
    if (volume > 0) lastUnmutedVolumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    const isTypingTarget = (el) => {
      if (!el) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable || el.closest?.('[contenteditable="true"]')) return true;
      return false;
    };
    const onKeyDown = (e) => {
      if (summary || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        const tag = e.target?.tagName;
        if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return;
        if (!currentSong) return;
        e.preventDefault();
        if (isPlaying) handlePause(); else handlePlay();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!isHost || !currentSong) return;
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? 10 : -10;
        const base = yt.getCurrentTime() || currentTime || 0;
        const max = duration > 0 ? duration : base + 10;
        handleSeek(Math.max(0, Math.min(max, base + delta)));
      } else if (key === 'n') {
        if (!isHost || !currentSong || e.repeat) return;
        e.preventDefault();
        handleNext();
      } else if (key === 'm') {
        if (e.repeat) return;
        e.preventDefault();
        handleVolumeChange(volume > 0 ? 0 : (lastUnmutedVolumeRef.current || 0.7));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [summary, currentSong, isPlaying, isHost, currentTime, duration, volume, yt, handlePlay, handlePause, handleSeek, handleNext, handleVolumeChange]);

  const handleAddToQueue = useCallback(
    (song) => {
      if (!socket?.connected || reconnecting) return setAutoAddError('Chờ kết nối lại để thêm bài hát.');
      setAutoAddError('');
      socket.timeout(5000).emit('queue:add', { ...song, roomId }, (error, res) => {
        if (error || !res?.success) setAutoAddError(res?.error || 'Chưa xác nhận được thao tác thêm bài.');
      });
    },
    [socket, roomId, reconnecting]
  );

  const handleAutoAdd = useCallback(() => {
    if (!socket?.connected || autoAdding) return;
    setAutoAdding(true);
    setAutoAddError('');
    socket.timeout(25000).emit('queue:autoAdd', (error, res) => {
      setAutoAdding(false);
      if (error || !res?.success) {
        setAutoAddError(res?.error || 'Không thể thêm bài lúc này. Vui lòng thử lại.');
      }
    });
  }, [socket, autoAdding]);

  const editQueue = useCallback((event, index, positions) => {
    if (!socket?.connected || reconnecting || !queue[index]) return;
    setAutoAddError('');
    socket.timeout(5000).emit(event, { roomId, queueId: queue[index].queueId, queueVersion, ...positions }, (error, result) => {
      if (error || !result?.success) setAutoAddError(result?.error || 'Chưa cập nhật được hàng đợi. Hãy thử lại.');
    });
  }, [socket, roomId, queue, queueVersion, reconnecting]);
  const handleRemoveFromQueue = useCallback(index => editQueue('queue:remove', index, { index }), [editQueue]);
  const handleMoveInQueue = useCallback((fromIndex, toIndex) =>
    editQueue('queue:move', fromIndex, { fromIndex, toIndex }), [editQueue]);

  const handleToggleAutoplay = useCallback(() => {
    if (!isHost || !socket) return;
    socket.emit('player:toggleAutoplay', (res) => {
      if (!res.success) console.error('Failed to toggle autoplay');
    });
  }, [isHost, socket]);

  const handleKick = useCallback(
    (targetUserId) => {
      if (!isHost || !socket) return;
      socket.emit('member:kick', { targetUserId }, (res) => {
        if (!res.success) console.error('Failed to kick');
      });
    },
    [isHost, socket]
  );

  const handleRestrict = useCallback(
    (targetUserId) => {
      if (!isHost || !socket) return;
      socket.emit('member:restrict', { targetUserId }, (res) => {
        if (!res.success) console.error('Failed to restrict');
      });
    },
    [isHost, socket]
  );

  const handleTransferHost = useCallback(
    (targetUserId) => {
      if (!isHost || !socket) return;
      if (!confirm('Bạn có chắc muốn trao quyền Host?')) return;
      socket.emit('member:transferHost', { targetUserId }, (res) => {
        if (!res.success) console.error('Failed to transfer host');
      });
    },
    [isHost, socket]
  );

  const handleSendMessage = useCallback(
    (text, replyToId, attachmentId, requestId) => new Promise((resolve, reject) => {
      if (!socket?.connected) { reject(new Error('Chưa kết nối với phòng.')); return; }
      let settled = false;
      let timer;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.off('chat:message', confirmed);
        socket.off('disconnect', disconnected);
        if (error) reject(error); else resolve();
      };
      const confirmed = message => {
        if (requestId && message.requestId === requestId && String(message.userId) === String(user.id)) finish();
      };
      const disconnected = () => finish(new Error('Mất kết nối với phòng. Hãy gửi lại khi kết nối trở lại.'));
      const send = attempt => {
        if (settled) return;
        if (!socket.connected) { disconnected(); return; }
        socket.timeout(10000).emit('chat:message', { roomId, text, replyToId, attachmentId, requestId }, (error, result) => {
          if (settled) return;
          if (!error && result?.success) { finish(); return; }
          if (requestId && attempt < 1 && (error || ['AUTH_UNAVAILABLE', 'ROOM_NOT_JOINED'].includes(result?.code))) {
            timer = setTimeout(() => send(attempt + 1), 750); return;
          }
          finish(Object.assign(new Error(result?.error || 'Máy chủ chưa xác nhận tin nhắn. Bạn có thể gửi lại.'), { code: result?.code }));
        });
      };
      socket.on('chat:message', confirmed);
      socket.on('disconnect', disconnected);
      send(0);
    }),
    [socket, roomId, user.id]
  );

  const handleLeaveRoom = () => {
    if (socket) socket.emit('room:leave', { roomId });
    if (onExit) onExit(); else navigate('/');
  };

  const handleChatAction = (action, payload) => new Promise((resolve, reject) => {
    if (!socket?.connected) { reject(new Error('Chưa kết nối với phòng.')); return; }
    socket.timeout(10000).emit(`chat:${action}`, payload, (error, result) => {
      if (error || !result?.success) reject(new Error(result?.error || 'Chưa thực hiện được. Hãy thử lại.'));
      else resolve();
    });
  });


  const triggerEndRoom = useCallback((requireConfirm = true) => {
    if (!socket?.connected || ending || !isHost) return;
    if (requireConfirm && !window.confirm('Kết thúc phòng? Nhạc sẽ dừng và tất cả thành viên sẽ thấy tổng kết phiên nghe.')) return;
    setSleepTimer(null);
    setShowSleepMenu(false);
    setEnding(true);
    setEndError('');
    socket.timeout(30000).emit('room:end', (error, result) => {
      setEnding(false);
      if (error || !result?.success) setEndError(result?.error || 'Chưa thể kết thúc phòng. Vui lòng thử lại.');
    });
  }, [socket, ending, isHost]);

  const handleEndRoom = () => triggerEndRoom(true);

  useEffect(() => {
    if (!isHost || summary) {
      setSleepTimer(null);
      setShowSleepMenu(false);
    }
  }, [isHost, summary]);

  useEffect(() => {
    if (sleepTimer?.mode !== 'time') { setSleepRemainingSec(0); return; }
    const tick = () => {
      const left = Math.max(0, Math.ceil((sleepTimer.endAt - Date.now()) / 1000));
      setSleepRemainingSec(left);
      if (left <= 0) {
        setSleepTimer(null);
        triggerEndRoom(false);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sleepTimer, triggerEndRoom]);

  const changeSleepTimer = next => {
    setShowSleepMenu(false);
    if (next?.mode !== 'song' && sleepTimer?.mode !== 'song') return setSleepTimer(next);
    if (!socket?.connected || reconnecting) return setEndError('Chờ kết nối lại để đổi hẹn giờ.');
    socket.timeout(5000).emit('room:sleepAfterTrack', { roomId, playbackId, enabled: next?.mode === 'song' }, (error, result) => {
      if (error || !result?.success) setEndError('Chưa xác nhận được hẹn giờ. Hãy thử lại.');
      else setSleepTimer(next);
    });
  };

  const formatSleepCountdown = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  if (minimized) return (
    <aside aria-label="Phòng đang nghe" className="fixed bottom-0 inset-x-0 z-40 bg-dark-800 border-t border-primary-500/40 px-4 py-3 flex items-center gap-3 shadow-xl">
      <Music size={22} className="text-primary-400 shrink-0" />
      <button onClick={() => navigate(`/room/${roomId}`, { state: location.state })} className="flex-1 min-w-0 text-left" title="Quay lại phòng">
        <p className="text-white text-sm font-medium truncate">{summary ? 'Buổi nghe đã kết thúc — xem tổng kết' : currentSong?.title || room?.name || 'Đang kết nối phòng…'}</p>
          <p className="text-dark-200 text-xs truncate">{room?.name} · {summary ? 'Xem tổng kết' : reconnecting ? 'Đang kết nối lại…' : 'Quay lại phòng'}</p>
      </button>
      {!summary && currentSong && <button onClick={isPlaying ? handlePause : handlePlay} className="p-2 text-white rounded-lg hover:bg-dark-600" aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}>
        {isPlaying ? <Pause size={20} /> : <Play size={20} />}
      </button>}
      <button onClick={handleLeaveRoom} className="p-2 text-dark-200 hover:text-red-400 rounded-lg" title="Rời phòng" aria-label="Rời phòng"><LogOut size={20} /></button>
    </aside>
  );
  if (summary) return <SessionSummary summary={summary} onClose={handleLeaveRoom} />;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-dark-900">
        <div className="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
          {reconnecting && <button className="ml-3 text-white" onClick={handleLeaveRoom}>Đang kết nối lại… Rời phòng</button>}
      </div>
    );
  }

  const playerProps = {
    showVideoAt: yt.showVideoAt,
    playbackId,
    currentSong,
    isPlaying,
    currentTime,
    duration,
    volume,
    isHost,
    autoplay,
    autoplayLoading,
    autoplayError,
    playbackError: yt.error,
    retryWait: yt.retryWait,
    onPlay: handlePlay,
    onPause: handlePause,
    onSeek: handleSeek,
    onNext: handleNext,
    onVolumeChange: handleVolumeChange,
    onToggleAutoplay: handleToggleAutoplay,
    playbackMode,
    onCycleMode: () => socket?.emit('player:cycleMode'),
    hideVideo,
    onToggleHideVideo: handleToggleHideVideo,
  };

  const memberListProps = {
    roomId,
    members,
    hostId: room?.hostId,
    restricted,
    isHost,
    currentUserId: user?.id,
    onKick: handleKick,
    onRestrict: handleRestrict,
    onTransferHost: handleTransferHost,
  };

  const queueProps = {
    roomId,
    queue, currentIndex, onRemove: handleRemoveFromQueue, onMove: handleMoveInQueue,
    onAutoAdd: handleAutoAdd, autoAdding, autoAddError,
    canAutoAdd: !!socket?.connected && !restricted.map(String).includes(String(user.id)),
  };

  return (
    <div className="h-screen flex flex-col bg-dark-900 overflow-hidden">
      {reconnecting && <p role="status" className="text-center py-1 text-sm text-amber-300">Mất kết nối. Đang vào lại phòng…</p>}

      {/* Header */}
      <header className="bg-dark-800 border-b border-dark-500 px-3 sm:px-4 py-3 flex gap-2 items-center flex-shrink-0">
        <div className="flex flex-1 items-center gap-2 min-w-0">
          <button
            onClick={() => { setShowRoomOptions(false); navigate('/'); }}
            title="Về trang chủ, tiếp tục nghe"
            aria-label="Về trang chủ, tiếp tục nghe"
            className="p-3 shrink-0 text-dark-200 hover:text-white hover:bg-dark-600 rounded-lg transition"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {isHost && <Crown size={16} className="shrink-0 text-yellow-400" aria-label="Chủ phòng" />}
              <h1 className="text-lg font-bold text-white truncate" title={room?.name}>{room?.name}</h1>
            </div>
            <div className="mt-1"><ListeningTimer snapshot={listeningTime} connected={timerConnected} /></div>
          </div>
        </div>

        {/* Desktop members button */}
        <button
          onClick={() => { setShowPlaylist(false); setShowMembers(!showMembers); }}
          aria-label={`Thành viên: ${members.length}`}
          className="hidden md:flex shrink-0 items-center gap-2 px-3 py-2 text-dark-100 hover:text-white hover:bg-dark-600 rounded-lg transition"
        >
          <Users size={18} />
          <span className="text-sm font-medium">{members.length}</span>
        </button>
        <button onClick={() => { setShowMembers(false); setShowRoomOptions(false); setShowPlaylist(value => !value); }} aria-label="Playlist" title="Playlist" aria-expanded={showPlaylist}
          className={`hidden md:flex shrink-0 items-center justify-center rounded-lg p-3 transition hover:bg-dark-600 ${showPlaylist ? 'text-primary-400' : 'text-dark-100 hover:text-white'}`}><ListMusic size={20} /></button>
        {isHost && (
          <div ref={sleepMenuRef} className="relative shrink-0" onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setShowSleepMenu(false);
          }}>
            <button
              type="button"
              onClick={() => { setShowRoomOptions(false); setShowMembers(false); setShowPlaylist(false); setShowSleepMenu(v => !v); }}
              aria-label="Hẹn giờ kết thúc phòng"
              aria-expanded={showSleepMenu}
              title={sleepTimer ? (sleepTimer.mode === 'song' ? 'Kết thúc phòng khi hết bài hiện tại' : `Tự kết thúc phòng sau ${formatSleepCountdown(sleepRemainingSec)}`) : 'Hẹn giờ kết thúc phòng'}
              className={`shrink-0 flex items-center justify-center gap-1.5 rounded-lg transition ${
                sleepTimer
                  ? 'px-2.5 py-2 text-primary-400 bg-primary-400/10 hover:bg-primary-400/20'
                  : 'p-3 text-dark-100 hover:text-white hover:bg-dark-600'
              }`}
            >
              <Timer size={19} />
              {sleepTimer && (
                <span className="text-xs font-medium tabular-nums">
                  {sleepTimer.mode === 'song' ? 'Hết bài' : formatSleepCountdown(sleepRemainingSec)}
                </span>
              )}
            </button>
            {showSleepMenu && (
              <div className="absolute right-0 top-full mt-2 z-50 w-52 rounded-xl border border-dark-500 bg-dark-800 p-2 shadow-xl">
                <p className="px-3 py-2 text-xs text-dark-200">Hẹn giờ kết thúc phòng</p>
                {[15, 30, 45, 60].map(mins => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      changeSleepTimer({ mode: 'time', endAt: Date.now() + mins * 60 * 1000 });
                      setShowSleepMenu(false);
                    }}
                    className="w-full rounded-lg px-3 py-2.5 text-left text-sm text-dark-100 hover:bg-dark-600"
                  >
                    Sau {mins} phút
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!currentSong}
                  onClick={() => {
                    if (currentSong) changeSleepTimer({ mode: 'song' });
                    setShowSleepMenu(false);
                  }}
                  className="w-full rounded-lg px-3 py-2.5 text-left text-sm text-dark-100 hover:bg-dark-600 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Hết bài hiện tại
                </button>
                {sleepTimer && (
                  <button
                    type="button"
                    onClick={() => changeSleepTimer(null)}
                    className="mt-1 w-full rounded-lg px-3 py-2.5 text-left text-sm text-red-400 hover:bg-red-400/10"
                  >
                    Hủy hẹn giờ
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <div ref={roomOptionsRef} className="relative shrink-0" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setShowRoomOptions(false);
        }}>
          <button onClick={() => setShowRoomOptions(value => !value)} aria-label="Tùy chọn phòng"
            aria-expanded={showRoomOptions} aria-controls="room-options"
            className="p-3 text-dark-200 hover:text-white hover:bg-dark-600 rounded-lg transition">
            <MoreVertical size={20} />
          </button>
          {showRoomOptions && <div id="room-options" className="absolute right-0 top-full mt-2 z-50 w-52 rounded-xl border border-dark-500 bg-dark-800 p-2 shadow-xl">
            <p className="px-3 py-2 text-xs text-dark-200 select-text">ID: {roomId}</p>
            <button onClick={() => { setShowRoomOptions(false); handleLeaveRoom(); }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-3 text-sm text-dark-100 hover:bg-dark-600">
              <LogOut size={16} />Rời phòng
            </button>
            {isHost && <button onClick={() => { setShowRoomOptions(false); handleEndRoom(); }} disabled={ending}
              className="w-full rounded-lg px-3 py-3 text-left text-sm text-red-400 hover:bg-red-400/10 disabled:opacity-50">
              {ending ? 'Đang kết thúc…' : 'Kết thúc phòng'}
            </button>}
          </div>}
        </div>
      </header>
      {endError && <p role="alert" className="text-red-400 px-4 py-2 text-sm">{endError}</p>}

      {/* ===== DESKTOP LAYOUT (md+) ===== */}
      <div className="hidden md:flex flex-1 overflow-hidden">
        <div className="w-[420px] flex flex-col border-r border-dark-500 flex-shrink-0">
          <Player {...playerProps} />
          <Queue {...queueProps} />
        </div>
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <SearchPanel onAddToQueue={handleAddToQueue} />
          <Chat roomId={roomId} messages={messages} onSendMessage={handleSendMessage} username={user?.username} userId={user?.id} onAction={handleChatAction} />
        </div>
      </div>

      {showMembers && (
        <div className="hidden md:block">
          <MemberList {...memberListProps} onClose={() => setShowMembers(false)} />
        </div>
      )}
      {showPlaylist && <div className="hidden md:block"><RoomPlaylist canAdd={queueProps.canAutoAdd} onClose={closePlaylist} /></div>}

      {/* ===== MOBILE LAYOUT (<md) ===== */}
      <div className="flex md:hidden flex-1 flex-col overflow-hidden">
        <div className={`flex-1 flex flex-col overflow-hidden ${mobileTab === 'player' ? '' : 'hidden'}`}>
          <Player {...playerProps} />
          <Chat roomId={roomId} messages={messages} onSendMessage={handleSendMessage} username={user?.username} userId={user?.id} onAction={handleChatAction} />
        </div>

        <div className={`flex-1 flex flex-col overflow-hidden ${mobileTab === 'queue' ? '' : 'hidden'}`}>
          <SearchPanel
            onAddToQueue={handleAddToQueue}
            onFocusChange={setSearchFocused}
            isExpandedMobile={hideQueueOnMobile}
          />
          {!hideQueueOnMobile && <Queue {...queueProps} />}
        </div>

        <div className={`flex-1 flex flex-col overflow-hidden ${mobileTab === 'members' ? '' : 'hidden'}`}>
          <MemberList {...memberListProps} inline />
        </div>
        {mobileTab === 'playlist' && <div className="flex min-h-0 flex-1 flex-col overflow-hidden"><RoomPlaylist canAdd={queueProps.canAutoAdd} inline /></div>}

        {/* Mobile bottom tab bar */}
        <nav className="flex-shrink-0 bg-dark-800 border-t border-dark-500 flex">
          <button
            onClick={() => setMobileTab('player')}
            className={`flex-1 flex flex-col items-center gap-1 py-3 transition ${
              mobileTab === 'player' ? 'text-primary-400' : 'text-dark-300'
            }`}
          >
            <Music size={20} />
            <span className="text-[10px] font-medium">Phát nhạc</span>
          </button>
          <button
            onClick={() => setMobileTab('queue')}
            className={`flex-1 flex flex-col items-center gap-1 py-3 transition ${
              mobileTab === 'queue' ? 'text-primary-400' : 'text-dark-300'
            }`}
          >
            <ListMusic size={20} />
            <span className="text-[10px] font-medium">Hàng đợi</span>
          </button>
          <button
            onClick={() => setMobileTab('members')}
            className={`flex-1 flex flex-col items-center gap-1 py-3 transition ${
              mobileTab === 'members' ? 'text-primary-400' : 'text-dark-300'
            }`}
          >
            <Users size={20} />
            <span className="text-[10px] font-medium">{members.length} TV</span>
          </button>
          <button onClick={() => setMobileTab('playlist')} className={`flex-1 flex flex-col items-center gap-1 py-3 transition ${mobileTab === 'playlist' ? 'text-primary-400' : 'text-dark-300'}`}>
            <ListMusic size={20} /><span className="text-[10px] font-medium">Playlist</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
