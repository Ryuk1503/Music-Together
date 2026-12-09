import { useState, useEffect , useRef } from 'react';
import VideoPanel from './VideoPanel';
import {
  Play,
  Pause,
  SkipForward,
  Radio,
  Repeat1,
  Shuffle,
  Volume2,
  VolumeX,
  Music,
  Maximize2,
  Video,
  VideoOff,
  Snowflake,
} from 'lucide-react';

const CHRISTMAS_EASTER_EGG_IDS = new Set([
  'KypuJGsZ8pQ',
  'uAywPOLQ3Z4',
  'apuvocdbcXU',
  'tIRcoEg2V_Q',
  'bOvd6IwT6LE',
]);

function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function Player({
  showVideoAt,
  currentSong,
  isPlaying,
  currentTime,
  duration,
  volume,
  isHost,
  autoplay,
  autoplayLoading,
  autoplayError,
  playbackError,
  retryWait,
  onPlay,
  onPause,
  onSeek,
  onNext,
  onVolumeChange,
  onToggleAutoplay,
  playbackMode = 'off',
  onCycleMode,
  hideVideo = false,
  onToggleHideVideo,
}) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const safeProgress = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0));
  const isChristmasSong = Boolean(currentSong && (currentSong.easterEgg === 'christmas' || CHRISTMAS_EASTER_EGG_IDS.has(currentSong.videoId)));

  useEffect(() => {
    if (!currentSong || hideVideo) setIsFullscreen(false);
  }, [currentSong, hideVideo]);

  const handleSeekChange = (e) => {
    const newTime = (parseFloat(e.target.value) / 100) * duration;
    onSeek(newTime);
  };

  const handleVolumeChange = (e) => {
    const v = parseFloat(e.target.value) / 100;
    onVolumeChange(v);
  };

  const lastVolumeRef = useRef(volume > 0 ? volume : 0.7);
  useEffect(() => {
    if (volume > 0) lastVolumeRef.current = volume;
  }, [volume]);

  const toggleMute = () => {
    onVolumeChange(volume > 0 ? 0 : lastVolumeRef.current || 0.7);
  };

  return (
    <div className={`px-4 ${hideVideo ? 'pt-3' : 'pt-6'} pb-4 flex-shrink-0`}>
      {!hideVideo && <div className={`relative mx-auto aspect-video min-h-[200px] max-h-[240px] bg-black rounded-xl overflow-hidden mb-5 ${currentSong ? 'cursor-pointer group' : ''}`}
        onClick={() => { if (currentSong) setIsFullscreen(true); }}>
        {currentSong ? <VideoPanel
          showVideoAt={showVideoAt} duration={duration} currentTime={currentTime}
          isFullscreen={isFullscreen} onCloseFullscreen={() => setIsFullscreen(false)}
          currentSong={currentSong} isPlaying={isPlaying} volume={volume} isHost={isHost}
          onPlay={onPlay} onPause={onPause} onSeek={onSeek} onNext={onNext} onVolumeChange={onVolumeChange}
        /> : <div className="absolute inset-0 flex flex-col items-center justify-center text-dark-300 bg-dark-600">
          <Music size={48} className="mb-2" /><span className="text-sm">Chưa có bài hát nào</span>
        </div>}
        {currentSong && <button type="button" onClick={event => { event.stopPropagation(); setIsFullscreen(true); }}
          aria-label="Phóng to toàn màn hình" title="Phóng to toàn màn hình"
          className="absolute top-2 right-2 z-20 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity bg-dark-900/80 hover:bg-dark-900 text-white p-1.5 rounded-lg backdrop-blur-sm">
          <Maximize2 size={16} />
        </button>}
      </div>}

      {/* Song info */}
      <div className="mb-2 min-h-[44px]">
        <h3 className="text-white font-semibold text-base truncate">
          {currentSong?.title || ''}
        </h3>
        <p className="text-dark-200 text-sm truncate">
          {currentSong?.author || ''}
        </p>
      </div>

      {/* Seek bar */}
      <div className="mb-3">
        {isChristmasSong ? (
          <div className="relative flex items-center h-6 select-none">
            <div className="relative w-full h-1 rounded-full bg-[#373a40]">
              {/* Played solid blue bar */}
              <div
                className="absolute inset-y-0 left-0 rounded-full pointer-events-none"
                style={{
                  width: `${safeProgress}%`,
                  backgroundColor: '#5c7cfa',
                }}
              />
              {/* Snow layer resting on top of played portion */}
              <div
                className="absolute left-0 bottom-[2px] h-[12px] overflow-hidden pointer-events-none"
                style={{ width: `${safeProgress}%` }}
                aria-hidden="true"
              >
                <svg
                  width="640"
                  height="12"
                  viewBox="0 0 640 12"
                  className="block w-[640px] max-w-none h-[12px] drop-shadow-[0_-1px_2px_rgba(186,230,253,0.45)]"
                >
                  <path d="M0,12 L0,7.5 C18,5.8 34,3.2 58,4.6 C78,5.8 92,8.4 114,7.2 C138,5.8 156,2.2 186,3.4 C212,4.4 228,8.0 254,6.8 C278,5.6 298,2.6 326,4.0 C350,5.2 368,8.2 396,6.4 C422,4.6 446,2.0 476,3.6 C502,5.0 522,8.0 548,6.6 C574,5.2 598,2.8 624,4.4 C632,4.9 637,5.8 640,6.6 L640,12 Z" fill="#bfd8f8" fillOpacity="0.6" />
                  <path d="M0,12 L0,8.6 C14,6.4 30,4.2 50,5.4 C68,6.5 82,9.2 104,8.0 C124,6.8 144,3.4 172,4.2 C196,4.9 214,8.6 238,7.8 C260,7.0 278,4.0 304,4.8 C328,5.6 348,9.0 374,7.4 C398,5.9 420,3.2 450,4.4 C476,5.4 494,8.8 520,7.6 C546,6.4 568,3.8 596,5.0 C616,5.8 628,7.4 640,8.0 L640,12 Z" fill="#e8f3ff" />
                  <path d="M0,12 L0,10.2 C42,9.6 88,10.6 136,9.8 C186,9.0 232,10.5 284,9.8 C336,9.2 386,10.6 442,9.8 C498,9.0 554,10.4 610,9.8 L640,10.1 L640,12 Z" fill="#93b9f5" fillOpacity="0.45" />
                  <path d="M2,8.2 C16,6.2 30,4.3 50,5.4 C68,6.5 82,9.1 104,7.9 C124,6.7 144,3.5 172,4.2 C196,4.9 214,8.5 238,7.7 C260,6.9 278,4.1 304,4.8 C328,5.6 348,8.9 374,7.3 C398,5.8 420,3.3 450,4.4 C476,5.4 494,8.7 520,7.5 C546,6.3 568,3.9 596,5.0 C616,5.8 628,7.3 639,7.9" fill="none" stroke="#ffffff" strokeWidth="1.15" strokeLinecap="round" />
                  <circle cx="36" cy="5.4" r="0.85" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '0s' }} />
                  <circle cx="108" cy="8.2" r="0.75" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '0.7s' }} />
                  <circle cx="164" cy="4.6" r="0.9" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '1.3s' }} />
                  <circle cx="234" cy="8.1" r="0.75" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '0.4s' }} />
                  <circle cx="298" cy="5.1" r="0.85" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '1.8s' }} />
                  <circle cx="370" cy="7.6" r="0.75" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '0.9s' }} />
                  <circle cx="444" cy="4.6" r="0.9" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '1.5s' }} />
                  <circle cx="518" cy="7.8" r="0.75" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '0.2s' }} />
                  <circle cx="588" cy="5.2" r="0.85" fill="#ffffff" className="christmas-snow-sparkle" style={{ animationDelay: '1.1s' }} />
                </svg>
              </div>
              {/* Snowflake thumb */}
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none flex items-center justify-center z-10"
                style={{ left: `${safeProgress}%` }}
                aria-hidden="true"
              >
                <span className={`relative flex items-center justify-center christmas-seek-snowflake ${isPlaying ? '' : 'christmas-seek-snowflake--paused'}`}>
                  <Snowflake
                    size={20}
                    strokeWidth={4.6}
                    className="absolute text-[#101113]"
                  />
                  <Snowflake
                    size={20}
                    strokeWidth={2.2}
                    className="relative text-[#7dd3fc] drop-shadow-[0_0_4px_rgba(125,211,252,0.75)]"
                  />
                </span>
              </div>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="0.1"
              value={safeProgress}
              onChange={handleSeekChange}
              disabled={!isHost || !currentSong}
              aria-label="Thanh thời gian bài hát Giáng Sinh"
              className="christmas-seek-input absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default z-20"
            />
          </div>
        ) : (
          <input
            type="range"
            min="0"
            max="100"
            value={progress}
            onChange={handleSeekChange}
            disabled={!isHost || !currentSong}
            className="w-full h-1 disabled:opacity-40"
            style={{
              background: `linear-gradient(to right, #5c7cfa ${progress}%, #373a40 ${progress}%)`,
            }}
          />
        )}
        <div className="flex justify-between text-xs text-dark-200 mt-1">
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      {(autoplayLoading || autoplayError) && (
        <p role="status" className="text-xs text-dark-200 mb-3">
          {autoplayLoading ? 'Đang tìm bài YouTube đề xuất…' : autoplayError}
        </p>
      )}
      {retryWait > 0 ? (
        <p role="status" className="text-sm text-red-400 mb-3">
          Nguồn nhạc đang bận. Sẽ thử lại sau {retryWait} giây...
        </p>
      ) : playbackError ? (
        <div role="alert" className="text-sm text-red-400 mb-3">
          <p>{playbackError}</p>
          {currentSong && <a href={`https://www.youtube.com/watch?v=${currentSong.videoId}`} target="_blank" rel="noreferrer" className="inline-block mt-1 text-primary-300 underline">Mở trên YouTube</a>}
        </div>
      ) : null}
      {/* Controls */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {/* Play/Pause */}
          <button
            onClick={isPlaying ? onPause : onPlay}
            disabled={!currentSong}
            className="w-11 h-11 bg-primary-600 hover:bg-primary-700 disabled:bg-dark-500 disabled:cursor-not-allowed text-white rounded-full flex items-center justify-center transition"
          >
            {isPlaying ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
          </button>

          {/* Next */}
          <button
            onClick={onNext}
            disabled={!isHost || !currentSong}
            aria-label="Bài tiếp theo"
            title={!isHost ? 'Chỉ chủ phòng có thể chuyển bài' : 'Bài tiếp theo'}
            className="w-9 h-9 text-dark-100 hover:text-white disabled:text-dark-400 disabled:cursor-not-allowed hover:bg-dark-600 rounded-full flex items-center justify-center transition"
          >
            <SkipForward size={18} />
          </button>

          <span className="w-px h-5 bg-dark-500/80 mx-0.5" aria-hidden="true" />
          <button onClick={onCycleMode} disabled={!isHost} aria-pressed={playbackMode !== 'off'}
            aria-label={playbackMode === 'repeat' ? 'Lặp lại bài hiện tại' : playbackMode === 'shuffle' ? 'Trộn bài' : 'Chế độ lặp lại và trộn bài'}
            title={!isHost ? 'Chỉ chủ phòng có thể đổi chế độ' : playbackMode === 'repeat' ? 'Đang lặp bài · Bấm để trộn bài' : playbackMode === 'shuffle' ? 'Đang trộn bài · Bấm để tắt' : 'Bật lặp lại bài hiện tại'}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition disabled:cursor-not-allowed ${playbackMode !== 'off' ? 'text-primary-400 bg-primary-400/10 hover:bg-primary-400/20' : 'text-dark-100 hover:text-white hover:bg-dark-600 disabled:text-dark-400'}`}>
            {playbackMode === 'shuffle' ? <Shuffle size={16} /> : <Repeat1 size={16} />}
          </button>
          {/* Radio */}
          <button
            onClick={onToggleAutoplay}
            disabled={!isHost}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition disabled:cursor-not-allowed ${
              autoplay
                ? 'text-primary-400 bg-primary-400/10 hover:bg-primary-400/20'
                : 'text-dark-100 hover:text-white hover:bg-dark-600 disabled:text-dark-400'
            }`}
            aria-pressed={autoplay}
            aria-label="Tự động phát bài YouTube đề xuất"
            title={autoplay ? 'Tắt tự động phát' : 'Bật tự động phát'}
          >
            <Radio size={16} />
          </button>
        </div>

        {/* Personal controls: Video & Volume */}
        <div className="flex items-center gap-2">
          {/* Hide/Show Video */}
          <button
            type="button"
            onClick={onToggleHideVideo}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
              hideVideo
                ? 'text-primary-400 bg-primary-400/10 hover:bg-primary-400/20'
                : 'text-dark-100 hover:text-white hover:bg-dark-600'
            }`}
            aria-pressed={hideVideo}
            aria-label={hideVideo ? 'Hiện video' : 'Ẩn video'}
            title={hideVideo ? 'Hiện video' : 'Ẩn video'}
          >
            {hideVideo ? <VideoOff size={16} /> : <Video size={16} />}
          </button>
          <button onClick={toggleMute} className="text-dark-200 hover:text-white transition">
            {volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <input
            type="range"
            min="0"
            max="100"
            value={volume * 100}
            onChange={handleVolumeChange}
            className="w-12 sm:w-20 h-1"
            style={{
              background: `linear-gradient(to right, #5c7cfa ${volume * 100}%, #373a40 ${volume * 100}%)`,
            }}
          />
        </div>
      </div>

    </div>
  );
}
