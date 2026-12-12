import { useEffect, useRef, useState, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { createListeningProgress } from '../listeningProgress';

const CONTAINER_ID = 'yt-player-persistent';

export default function useYouTubePlayer() {
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const currentVideoIdRef = useRef(null);
  const currentPlaybackRef = useRef(null);
  const desiredPlayingRef = useRef(false);
  const pendingLoadRef = useRef(null);
  const volumeRef = useRef(0.7);
  const lastSeekAtRef = useRef(-Infinity);
  const playingSinceRef = useRef(null);
  const [videoTargets, setVideoTargets] = useState([]);
  const [foreground, setForeground] = useState(() => document.visibilityState === 'visible' && document.hasFocus());

  useEffect(() => {
    let focusTimer;
    const update = () => setForeground(document.visibilityState === 'visible' && document.hasFocus());
    const blur = () => { clearTimeout(focusTimer); focusTimer = setTimeout(update, 0); };
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    window.addEventListener('blur', blur);
    update();
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const showVideoAt = useCallback(element => {
    if (!element) return;
    setVideoTargets(targets => [...targets, element]);
    return () => setVideoTargets(targets => targets.filter(target => target !== element));
  }, []);

  useEffect(() => {
    if (!videoTargets.length) return;
    const container = document.getElementById(CONTAINER_ID);
    if (!container) return;
    if (!foreground) return;
    const hiddenStyle = container.style.cssText;
    let frame;
    let previous = '';
    // Position the existing iframe without moving its DOM node (which reloads playback).
    const position = () => {
      const activeTargets = videoTargets.filter(target => target.isConnected);
      const fullscreenTarget = activeTargets.find(t => t.dataset.fullscreen === 'true');
      const target = fullscreenTarget || activeTargets.find(t => {
        const b = t.getBoundingClientRect();
        return b.width > 0 && b.height > 0;
      });
      const rect = target ? target.getBoundingClientRect() : null;
      const visible = rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
      const isFullscreen = target?.dataset.fullscreen === 'true' || (rect && rect.width >= window.innerWidth && rect.height >= window.innerHeight);
      const next = visible ? `${rect.left},${rect.top},${rect.width},${rect.height},${isFullscreen}` : '';
      if (next !== previous) {
        if (visible) Object.assign(container.style, {
          left: `${rect.left}px`, top: `${rect.top}px`, bottom: 'auto', right: 'auto',
          width: `${rect.width}px`, height: `${rect.height}px`, opacity: '1',
          zIndex: isFullscreen ? '60' : '10',
          borderRadius: isFullscreen ? '0px' : '12px',
          overflow: 'hidden',
        });
        else container.style.cssText = hiddenStyle;
        previous = next;
      }
      frame = requestAnimationFrame(position);
    };
    position();
    return () => {
      cancelAnimationFrame(frame);
      container.style.cssText = hiddenStyle;
    };
  }, [videoTargets, ready, foreground]);

  const onEndedRef = useRef(null);
  const onPlayingRef = useRef(null);
  const onPausedRef = useRef(null);
  const onErrorRef = useRef(null);
  const onProgressRef = useRef(null);

  const history = useRef(null);
  if (!history.current) {
    history.current = createListeningProgress(payload => onProgressRef.current?.(payload));
  }

  useEffect(() => {
    let destroyed = false;

    // Ensure hidden persistent container on body
    let container = document.getElementById(CONTAINER_ID);
    if (!container) {
      container = document.createElement('div');
      container.id = CONTAINER_ID;
      Object.assign(container.style, {
        position: 'fixed',
        bottom: '0px',
        right: '0px',
        width: '200px',
        height: '200px',
        opacity: '0.001',
        pointerEvents: 'none',
        zIndex: '-9999',
      });
      const innerDiv = document.createElement('div');
      innerDiv.id = 'yt-player-iframe-slot';
      container.appendChild(innerDiv);
      document.body.appendChild(container);
    }

    if (!document.getElementById('yt-player-persistent-style')) {
      const style = document.createElement('style');
      style.id = 'yt-player-persistent-style';
      style.textContent = '#yt-player-persistent iframe { width: 100% !important; height: 100% !important; border: 0; display: block; }';
      document.head.appendChild(style);
    }

    // Load YouTube IFrame API script once
    if (!document.getElementById('yt-iframe-api')) {
      const tag = document.createElement('script');
      tag.id = 'yt-iframe-api';
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }

    const initPlayer = () => {
      if (destroyed || playerRef.current || !window.YT?.Player) return;
      const slot = document.getElementById('yt-player-iframe-slot');
      if (!slot) return;

      playerRef.current = new window.YT.Player('yt-player-iframe-slot', {
        height: '100%',
        width: '100%',
        playerVars: {
          autoplay: 0,
          controls: 0,
          cc_load_policy: 1,
          cc_lang_pref: 'vi',
          hl: 'vi',
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (destroyed) return;
            setVolume(volumeRef.current);
            readyRef.current = true;
            setReady(true);
            if (pendingLoadRef.current) {
              const { id, seconds, playing, receivedAt, playbackId } = pendingLoadRef.current;
              pendingLoadRef.current = null;
              loadVideo(id, seconds + (playing ? (performance.now() - receivedAt) / 1000 : 0), playing, { playbackId });
            }
          },
          onStateChange: (event) => {
            if (destroyed) return;
            playingSinceRef.current = event.data === window.YT.PlayerState.PLAYING ? performance.now() : null;
            if (event.data === window.YT.PlayerState.PLAYING) {
              setVolume(volumeRef.current);
              setError('');
              if ('mediaSession' in navigator) {
                navigator.mediaSession.playbackState = 'playing';
              }
              onPlayingRef.current?.();
            } else if (event.data === window.YT.PlayerState.PAUSED) {
              // Nếu đang chạy native app và phòng đang muốn phát nhạc mà YouTube lại tự pause
              // (xảy ra khi tắt màn hình hoặc chuyển app trên mobile):
              if (Capacitor.isNativePlatform() && desiredPlayingRef.current) {
                setTimeout(() => {
                  if (desiredPlayingRef.current && playerRef.current?.playVideo) {
                    playerRef.current.playVideo();
                  }
                }, 120);
                return;
              }
              if ('mediaSession' in navigator) {
                navigator.mediaSession.playbackState = 'paused';
              }
              onPausedRef.current?.();
            } else if (event.data === window.YT.PlayerState.ENDED) {
              const ct = playerRef.current?.getCurrentTime?.() || 0;
              const dur = playerRef.current?.getDuration?.() || 0;
              history.current?.finish({ currentTime: ct, duration: dur, paused: true });
              onEndedRef.current?.();
            }
          },
          onError: (event) => {
            if (destroyed) return;
            console.error('YT Player error code:', event.data);
            if (event.data === 101 || event.data === 150) {
              setError('Chủ video không cho phép phát nhúng. Hãy chọn một bản khác của bài hát.');
            } else {
              setError('Không thể phát video này từ YouTube.');
            }
            onErrorRef.current?.(event.data);
          },
        },
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        initPlayer();
      };
    }

    // Interval to track listening progress
    const progressInterval = setInterval(() => {
      if (!playerRef.current?.getCurrentTime) return;
      const state = playerRef.current.getPlayerState?.();
      const ct = playerRef.current.getCurrentTime() || 0;
      const dur = playerRef.current.getDuration() || 0;
      const isPlaying = state === window.YT?.PlayerState?.PLAYING;
      history.current?.sample({
        currentTime: ct,
        duration: dur,
        paused: !isPlaying,
        seeking: false,
      });
    }, 1000);

    return () => {
      destroyed = true;
      readyRef.current = false;
      clearInterval(progressInterval);
      if (playerRef.current?.destroy) {
        playerRef.current.destroy();
        playerRef.current = null;
      }
      const el = document.getElementById(CONTAINER_ID);
      if (el?.parentNode) el.parentNode.removeChild(el);
    };
  }, []);

  const loadVideo = useCallback((id, startSeconds = 0, playing = true, { preservePosition = false, synchronize = false, playbackId } = {}) => {
    desiredPlayingRef.current = playing;
    if (!readyRef.current || !playerRef.current?.loadVideoById) {
      pendingLoadRef.current = { id, seconds: startSeconds, playing, playbackId, receivedAt: performance.now() };
      return;
    }

    if (currentVideoIdRef.current === id && (!playbackId || currentPlaybackRef.current === playbackId)) {
      const state = playerRef.current.getPlayerState?.();
      const now = performance.now();
      // Let loading and previous corrections settle before following the room clock again.
      const canSyncPosition = !playing || (
        state === window.YT?.PlayerState?.PLAYING && now - lastSeekAtRef.current >= 10000
          && playingSinceRef.current != null && now - playingSinceRef.current >= 10000
      );
      if (!preservePosition || (canSyncPosition && (!playing || synchronize)
          && Math.abs((playerRef.current.getCurrentTime?.() || 0) - startSeconds) > 3)) {
        lastSeekAtRef.current = now;
        playerRef.current.seekTo?.(startSeconds, true);
      }
      if (playing && state !== window.YT?.PlayerState?.PLAYING &&
          state !== window.YT?.PlayerState?.BUFFERING) {
        playerRef.current.playVideo?.();
      } else if (!playing) {
        playerRef.current.pauseVideo?.();
      }
      return;
    }

    currentVideoIdRef.current = id;
    currentPlaybackRef.current = playbackId;
    playingSinceRef.current = null;
    lastSeekAtRef.current = performance.now();
    setError('');
    history.current?.begin(id);

    if (playing) {
      playerRef.current.loadVideoById({
        videoId: id,
        startSeconds: Math.max(0, Math.floor(startSeconds)),
      });
    } else {
      playerRef.current.cueVideoById({
        videoId: id,
        startSeconds: Math.max(0, Math.floor(startSeconds)),
      });
    }
  }, []);

  const play = useCallback(() => {
    desiredPlayingRef.current = true;
    if (pendingLoadRef.current && !pendingLoadRef.current.playing) {
      pendingLoadRef.current.playing = true;
      pendingLoadRef.current.receivedAt = performance.now();
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
    playerRef.current?.playVideo?.();
  }, []);

  const pause = useCallback(() => {
    desiredPlayingRef.current = false;
    if (pendingLoadRef.current?.playing) {
      pendingLoadRef.current.seconds += (performance.now() - pendingLoadRef.current.receivedAt) / 1000;
      pendingLoadRef.current.playing = false;
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
    playerRef.current?.pauseVideo?.();
  }, []);

  const seekTo = useCallback((seconds) => {
    lastSeekAtRef.current = performance.now();
    if (pendingLoadRef.current) {
      pendingLoadRef.current.seconds = seconds;
      pendingLoadRef.current.receivedAt = performance.now();
    }
    playerRef.current?.seekTo?.(seconds, true);
  }, []);

  const setVolume = useCallback((vol) => {
    volumeRef.current = vol;
    const p = playerRef.current;
    if (!p) return;
    if (vol <= 0) {
      p.mute?.();
    } else {
      p.unMute?.();
      p.setVolume?.(Math.round(vol * 100));
    }
  }, []);


  const getCurrentTime = useCallback(() => {
    return playerRef.current?.getCurrentTime?.() || 0;
  }, []);

  const getDuration = useCallback(() => {
    return playerRef.current?.getDuration?.() || 0;
  }, []);

  const isActuallyPlaying = useCallback(() => {
    return !!playerRef.current && playerRef.current.getPlayerState?.() === window.YT?.PlayerState?.PLAYING;
  }, []);
  const isSyncReady = useCallback(() => playingSinceRef.current != null
    && performance.now() - playingSinceRef.current >= 10000
    && playerRef.current?.getPlayerState?.() === window.YT?.PlayerState?.PLAYING, []);

  return {
    ready,
    foreground,
    error,
    retryWait: 0,
    loadVideo,
    play,
    pause,
    seekTo,
    setVolume,
    getCurrentTime,
    getDuration,
    isActuallyPlaying,
    isSyncReady,
    showVideoAt,
    onEndedRef,
    onPlayingRef,
    onPausedRef,
    onErrorRef,
    onProgressRef,
  };
}
