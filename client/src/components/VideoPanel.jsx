import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Play, Pause, SkipForward, Volume2, VolumeX, Minimize2 } from 'lucide-react';

function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function VideoPanel({ duration, currentTime, showVideoAt, isFullscreen = false, onCloseFullscreen, currentSong, isPlaying, volume = 0.7, isHost = false, onPlay, onPause, onSeek, onNext, onVolumeChange }) {
  const [showControls, setShowControls] = useState(true);
  const controlsTimerRef = useRef(null);
  const videoRef = useRef(null);
  const fullscreenVideoRef = useRef(null);

  useEffect(() => {
    if (!currentSong) return;
    const target = isFullscreen ? fullscreenVideoRef.current : videoRef.current;
    return target ? showVideoAt(target) : undefined;
  }, [!!currentSong, isFullscreen, showVideoAt]);

  // Keyboard controls in fullscreen (Esc to exit, Space to toggle play/pause)
  useEffect(() => {
    if (!isFullscreen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseFullscreen?.();
      } else if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
        e.preventDefault();
        if (isPlaying) onPause?.();
        else onPlay?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, isPlaying, onPause, onPlay, onCloseFullscreen]);

  // Auto-hide controls in fullscreen MV mode after 3.5s of inactivity
  useEffect(() => {
    if (!isFullscreen) return;
    setShowControls(true);
    const resetTimer = () => {
      setShowControls(true);
      clearTimeout(controlsTimerRef.current);
      if (isPlaying) {
        controlsTimerRef.current = setTimeout(() => setShowControls(false), 3500);
      }
    };
    resetTimer();
    window.addEventListener('mousemove', resetTimer);
    window.addEventListener('pointerdown', resetTimer);
    return () => {
      clearTimeout(controlsTimerRef.current);
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('pointerdown', resetTimer);
    };
  }, [isFullscreen, isPlaying]);

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

  const handleSeekChange = (e) => {
    const newTime = (parseFloat(e.target.value) / 100) * duration;
    onSeek?.(newTime);
  };

  const handleVolumeChange = (e) => {
    const v = parseFloat(e.target.value) / 100;
    onVolumeChange?.(v);
  };

  const toggleMute = () => {
    onVolumeChange?.(volume > 0 ? 0 : 0.7);
  };

  const renderFullscreenPortal = () => {
    if (!isFullscreen) return null;
      return (
        <>
          {createPortal(
            <div className="fixed inset-0 z-50 bg-black pointer-events-none select-none">
              <div className="w-full h-full flex items-center justify-center">
                <div
                  ref={fullscreenVideoRef}
                  data-fullscreen="true"
                  className="w-full aspect-video max-h-full max-w-full"
                  role="img"
                  aria-label="Video YouTube toàn màn hình"
                />
              </div>
            </div>,
            document.body
          )}
          {createPortal(
            <div
              className={`fixed inset-0 z-[70] flex flex-col select-none transition-opacity duration-300 ${
                showControls || !isPlaying ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {/* Transparent tap layer (pointer-events only where no button) */}
              <div
                className="absolute inset-0"
                onClick={() => setShowControls(prev => !prev)}
              />

              {/* Big center play icon on pause */}
              {!isPlaying && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlay?.();
                    }}
                    aria-label="Phát"
                    className="pointer-events-auto w-16 h-16 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center backdrop-blur-sm transition border border-white/20 shadow-xl"
                  >
                    <Play size={28} className="ml-1" />
                  </button>
                </div>
              )}

              {/* Bottom Bar Controls */}
              <footer className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-4 sm:p-6">
                <div className="max-w-4xl mx-auto flex flex-col gap-2">
                  {/* Seekbar */}
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-white/80 tabular-nums w-10 text-right">{formatTime(currentTime)}</span>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={progress}
                      onChange={handleSeekChange}
                      disabled={!isHost || !currentSong}
                      className="flex-1 h-1 disabled:opacity-40"
                      style={{
                        background: `linear-gradient(to right, #5c7cfa ${progress}%, rgba(255,255,255,0.2) ${progress}%)`,
                      }}
                    />
                    <span className="text-xs text-white/80 tabular-nums w-10">{formatTime(duration)}</span>
                  </div>

                  {/* Song info below seekbar */}
                  <div className="flex items-center justify-between pt-0.5">
                    <div className="min-w-0 pr-4">
                      <h2 className="text-white text-sm sm:text-base font-semibold truncate max-w-xs sm:max-w-lg">
                        {currentSong?.title || 'Đang phát'}
                      </h2>
                      <p className="text-white/60 text-xs truncate max-w-xs sm:max-w-lg">
                        {currentSong?.author || ''}
                      </p>
                    </div>
                  </div>

                  {/* Actions row */}
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={isPlaying ? onPause : onPlay}
                        disabled={!currentSong}
                        className="w-10 h-10 bg-primary-600 hover:bg-primary-700 disabled:bg-dark-500 disabled:cursor-not-allowed text-white rounded-full flex items-center justify-center transition shadow-md"
                      >
                        {isPlaying ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={onNext}
                        disabled={!isHost || !currentSong}
                        aria-label="Bài tiếp theo"
                        title={!isHost ? 'Chỉ chủ phòng có thể chuyển bài' : 'Bài tiếp theo'}
                        className="w-9 h-9 text-white/80 hover:text-white disabled:text-white/30 disabled:cursor-not-allowed hover:bg-white/10 rounded-full flex items-center justify-center transition"
                      >
                        <SkipForward size={18} />
                      </button>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="hidden sm:flex items-center gap-2">
                        <button type="button" onClick={toggleMute} className="text-white/80 hover:text-white transition p-1">
                          {volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
                        </button>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={volume * 100}
                          onChange={handleVolumeChange}
                          className="w-16 sm:w-24 h-1"
                          style={{
                            background: `linear-gradient(to right, #5c7cfa ${volume * 100}%, rgba(255,255,255,0.2) ${volume * 100}%)`,
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseFullscreen?.();
                        }}
                        aria-label="Thoát toàn màn hình"
                        title="Thoát toàn màn hình (Esc)"
                        className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition"
                      >
                        <Minimize2 size={20} />
                      </button>
                    </div>
                  </div>
                </div>
              </footer>
            </div>,
            document.body
          )}
        </>
      );
  };

  return <>
    <div ref={videoRef} className="absolute inset-0 bg-black" role="img" aria-label="Video YouTube, hiển thị phụ đề nếu có" />
    {renderFullscreenPortal()}
  </>;
}
