import { useEffect, useRef, useState } from 'react';
import { Music, Trash2, Heart } from 'lucide-react';
import api from '../api';

export default function Queue({ roomId, queue, currentIndex, onRemove, onMove, autoAddError }) {
  const upcoming = queue.slice(currentIndex + 1);
  const currentSong = currentIndex >= 0 ? queue[currentIndex] : null;

  const scrollRef = useRef(null);
  const rowsRef = useRef(null);
  const gestureRef = useRef(null);
  const [drag, setDrag] = useState(null);
  const [favouriteNotice, setFavouriteNotice] = useState('');
  const [favouriteError, setFavouriteError] = useState('');
  const savingFavourite = useRef(false);
  const addFavourite = async song => {
    if (savingFavourite.current) return;
    savingFavourite.current = true;
    setFavouriteNotice(''); setFavouriteError('');
    try {
      const { data } = await api.post('/favourites', { roomId, videoId: song.videoId });
      const playlistTitle = data.playlistTitle || 'Favourite Song';
      setFavouriteNotice(data.alreadySaved ? `Bài hát đã có trong ${playlistTitle}.` : `Đã thêm vào ${playlistTitle}.`);
    } catch (error) { setFavouriteError(error.response?.data?.error || 'Chưa lưu được bài hát. Hãy thử lại.'); }
    finally { savingFavourite.current = false; }
  };

  const cancelDrag = () => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    clearTimeout(gesture?.holdTimer);
    if (gesture?.element.hasPointerCapture(gesture.pointerId)) {
      gesture.element.releasePointerCapture(gesture.pointerId);
    }
    setDrag(null);
  };

  useEffect(() => {
    cancelDrag();
    return () => {
      clearTimeout(gestureRef.current?.holdTimer);
      gestureRef.current = null;
    };
  }, [queue, currentIndex]);

  useEffect(() => {
    if (!drag) return;
    let frame;
    const update = () => {
      const gesture = gestureRef.current;
      if (!gesture) return;
      if (gesture.axis === 'y') {
        const scroller = scrollRef.current;
        const bounds = scroller.getBoundingClientRect();
        const edge = 40;
        const speed = gesture.y < bounds.top + edge
          ? -Math.min(12, (bounds.top + edge - gesture.y) / 3)
          : gesture.y > bounds.bottom - edge
            ? Math.min(12, (gesture.y - bounds.bottom + edge) / 3) : 0;
        scroller.scrollTop += speed;
        const dy = Math.max(gesture.centers[0] - gesture.center, Math.min(
          gesture.centers[gesture.centers.length - 1] - gesture.center,
          gesture.y - gesture.startY + scroller.scrollTop - gesture.scrollTop,
        ));
        const center = gesture.center + dy;
        let target = gesture.index;
        gesture.centers.forEach((rowCenter, index) => {
          if (index < gesture.index && center < rowCenter) target = Math.min(target, index);
          if (index > gesture.index && center > rowCenter) target = Math.max(target, index);
        });
        gesture.target = target;
        setDrag({ index: gesture.index, axis: 'y', dy, target, step: gesture.step });
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [!!drag]);

  const startDrag = (event, index) => {
    if (!event.isPrimary || event.button !== 0 || gestureRef.current) return;
    const element = event.currentTarget;
    const rects = Array.from(rowsRef.current.children, row => row.getBoundingClientRect());
    const gesture = {
      element, pointerId: event.pointerId, index, target: index, queue, currentIndex,
      startX: event.clientX, startY: event.clientY, y: event.clientY,
      scrollTop: scrollRef.current.scrollTop, center: rects[index].top + rects[index].height / 2,
      centers: rects.map(rect => rect.top + rect.height / 2),
      step: rects[index].height + 4, threshold: Math.min(56, rects[index].width * 0.2),
      axis: null, dx: 0, held: event.pointerType !== 'touch',
    };
    gestureRef.current = gesture;
    element.setPointerCapture(event.pointerId);
    if (!gesture.held) {
      gesture.holdTimer = setTimeout(() => {
        if (gestureRef.current !== gesture || gesture.axis) return;
        gesture.held = true;
        setDrag({ index, axis: 'hold' });
      }, 250);
    }
  };

  const moveDrag = event => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    gesture.y = event.clientY;
    if (!gesture.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
      clearTimeout(gesture.holdTimer);
      gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : gesture.held ? 'y' : 'scroll';
    }
    if (gesture.axis === 'scroll') {
      scrollRef.current.scrollTop = gesture.scrollTop - dy;
    } else if (gesture.axis === 'x') {
      gesture.dx = Math.max(-gesture.threshold * 1.4, Math.min(gesture.threshold * 1.4, dx));
      setDrag({ index: gesture.index, axis: 'x', dx: gesture.dx, threshold: gesture.threshold });
    } else if (gesture.axis === 'y') {
      setDrag(previous => previous?.axis === 'y' ? previous : { index: gesture.index, axis: 'y', dy: 0, target: gesture.index, step: gesture.step });
    }
  };

  const endDrag = event => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const valid = gesture.queue === queue && gesture.currentIndex === currentIndex;
    if (gesture.axis === 'x') gesture.dx = event.clientX - gesture.startX;
    if (gesture.axis === 'y') {
      const center = gesture.center + event.clientY - gesture.startY + scrollRef.current.scrollTop - gesture.scrollTop;
      gesture.target = gesture.index;
      gesture.centers.forEach((rowCenter, index) => {
        if (index < gesture.index && center < rowCenter) gesture.target = Math.min(gesture.target, index);
        if (index > gesture.index && center > rowCenter) gesture.target = Math.max(gesture.target, index);
      });
    }
    cancelDrag();
    if (!valid) return;
    const index = currentIndex + 1 + gesture.index;
    if (gesture.axis === 'x' && Math.abs(gesture.dx) >= gesture.threshold) {
      if (gesture.dx > 0) addFavourite(upcoming[gesture.index]);
      else onRemove(index);
    }
    if (gesture.axis === 'y' && gesture.target !== gesture.index) onMove(index, currentIndex + 1 + gesture.target);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {autoAddError && <p role="status" className="px-4 pt-2 text-xs text-red-400">{autoAddError}</p>}
      {favouriteNotice && <p role="status" className="px-4 pt-2 text-xs text-primary-300">{favouriteNotice}</p>}
      {favouriteError && <p role="alert" className="px-4 pt-2 text-xs text-red-400">{favouriteError}</p>}

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3">
        {queue.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-dark-300">
            <Music size={36} className="mb-3" />
            <p className="text-sm">Chưa có bài hát trong hàng đợi</p>
            <p className="text-xs text-dark-400 mt-1">Tìm kiếm và thêm bài hát vào hàng đợi</p>
          </div>
        ) : (
          <div className="space-y-1">
            {/* Currently playing */}
            {currentSong && (
              <div className="mb-3">
                <p className="text-xs text-dark-300 uppercase font-semibold tracking-wider mb-2">
                  Đang phát
                </p>
                <div className="flex items-center gap-3 p-2.5 bg-primary-600/10 border border-primary-600/20 rounded-lg">
                  <img
                    src={currentSong.thumbnail}
                    alt=""
                    className="w-12 h-9 rounded object-cover flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-white font-medium truncate">{currentSong.title}</p>
                    <p className="text-xs text-dark-200 truncate">
                      {currentSong.author} • Thêm bởi {currentSong.addedBy}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Upcoming songs */}
            {upcoming.length > 0 && (
              <div className="mb-3">
                <p className="text-xs text-dark-300 uppercase font-semibold tracking-wider mb-2">
                  Tiếp theo ({upcoming.length})
                </p>
                <div ref={rowsRef} className="space-y-1">
                  {upcoming.map((song, i) => {
                    const actualIndex = currentIndex + 1 + i;
                    const active = drag?.index === i;
                    const swiping = active && drag.axis === 'x';
                    const deleting = swiping && Math.abs(drag.dx) >= drag.threshold;
                    const favouriting = swiping && drag.dx > 0;
                    const swipeProgress = swiping ? Math.min(1, Math.abs(drag.dx) / drag.threshold) : 0;
                    const redLevel = Math.min(6, Math.floor(swipeProgress * 6));
                    let offsetY = 0;
                    if (drag?.axis === 'y') {
                      if (active) offsetY = drag.dy;
                      else if (i > drag.index && i <= drag.target) offsetY = -drag.step;
                      else if (i < drag.index && i >= drag.target) offsetY = drag.step;
                    }
                    return (
                      <div
                        key={song.queueId || `${song.videoId}-${actualIndex}`}
                        className={`relative rounded-lg ${active ? 'z-10' : ''}`}
                        style={{ transform: `translateY(${offsetY}px)`, transition: active ? 'none' : 'transform 150ms ease' }}
                      >
                        <div className="overflow-hidden rounded-lg">
                          {swiping && (
                            <div aria-hidden="true" className={`absolute inset-0 flex items-center px-4 rounded-lg transition-colors duration-150 ${drag.dx < 0 ? 'justify-end' : 'justify-start'} ${deleting ? 'text-white' : favouriting ? 'text-primary-300' : 'text-red-300'}`}
                              style={{ backgroundColor: `rgba(${favouriting ? '76, 110, 245' : '220, 38, 38'}, ${[0.08, 0.18, 0.32, 0.48, 0.64, 0.82, 1][redLevel]})` }}>
                              {favouriting ? <Heart size={20} fill={deleting ? 'currentColor' : 'none'} /> : <Trash2 size={20} />}
                            </div>
                          )}
                          <div
                            tabIndex={0}
                            title="Kéo thả để đổi thứ tự. Vuốt trái để xóa. Vuốt phải để thêm vào playlist."
                            aria-label={`${song.title}. Vuốt trái để xóa, vuốt phải để thêm vào playlist. Bàn phím: Alt và mũi tên lên hoặc xuống để di chuyển, Delete để xóa, F để lưu yêu thích.`}
                            onKeyDown={event => {
                              if (event.key === 'Escape') { cancelDrag(); return; }
                              if (gestureRef.current || event.repeat) return;
                              if (event.key.toLowerCase() === 'f' && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); addFavourite(song); }
                              if (event.key === 'Delete') { event.preventDefault(); onRemove(actualIndex); }
                              if (event.altKey && event.key === 'ArrowUp' && i > 0) { event.preventDefault(); onMove(actualIndex, actualIndex - 1); }
                              if (event.altKey && event.key === 'ArrowDown' && i < upcoming.length - 1) { event.preventDefault(); onMove(actualIndex, actualIndex + 1); }
                            }}
                            onPointerDown={event => startDrag(event, i)}
                            onPointerMove={moveDrag}
                            onPointerUp={endDrag}
                            onPointerCancel={cancelDrag}
                            onLostPointerCapture={() => { if (gestureRef.current?.index === i) cancelDrag(); }}
                            onContextMenu={event => event.preventDefault()}
                            className={`relative flex items-center gap-3 p-2 rounded-lg select-none touch-none cursor-grab focus-visible:outline focus-visible:outline-primary-400 ${active ? 'bg-dark-600 ring-1 ring-primary-400/50 cursor-grabbing' : 'bg-dark-800 hover:bg-dark-600'}`}
                            style={{ transform: `translateX(${swiping ? drag.dx : 0}px)`, transition: swiping ? 'none' : 'transform 150ms ease' }}
                          >
                            <span className="w-5 text-xs text-dark-300 text-center flex-shrink-0">{i + 1}</span>
                            <img src={song.thumbnail} alt="" draggable={false} className="w-10 h-7 rounded object-cover flex-shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-white truncate">{song.title}</p>
                              <p className="text-xs text-dark-200 truncate">{song.author} • {song.addedBy}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}


          </div>
        )}
      </div>
    </div>
  );
}
