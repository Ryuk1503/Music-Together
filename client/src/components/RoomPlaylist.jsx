import { useEffect, useRef, useState } from 'react';
import { Check, ListMusic, ListPlus, Loader2, Plus, X } from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import api from '../api';

export default function RoomPlaylist({ canAdd, onClose, inline }) {
  const socket = useSocket();
  const [songs, setSongs] = useState(null);
  const [title, setTitle] = useState('Favourite Song');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [added, setAdded] = useState({});
  const addedTimers = useRef(new Map());
  const mounted = useRef(false);
  const adding = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const timer of addedTimers.current.values()) clearTimeout(timer);
      addedTimers.current.clear();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => api.get('/favourites').then(({ data }) => {
      if (active) { setSongs(data.songs); setTitle(data.playlist.title); setError(''); }
    }).catch(err => { if (active) setError(err.response?.data?.error || 'Chưa tải được playlist.'); });
    const visible = () => { if (document.visibilityState === 'visible') load(); };
    load();
    socket?.on('favourites:updated', load);
    socket?.on('connect', load);
    document.addEventListener('visibilitychange', visible);
    const escape = event => { if (event.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', escape);
    return () => {
      active = false;
      socket?.off('favourites:updated', load);
      socket?.off('connect', load);
      document.removeEventListener('visibilitychange', visible);
      document.removeEventListener('keydown', escape);
    };
  }, [socket, onClose]);

  function addSong(song) {
    if (!canAdd || !socket?.connected || adding.current) return;
    adding.current = true; setBusy(song.videoId); setError(''); setNotice('');
    socket.timeout(10000).emit('queue:add', {
      videoId: song.videoId, title: song.title, author: song.author,
      thumbnail: song.thumbnail, duration: song.duration,
    }, (err, result) => {
      if (!mounted.current) return;
      adding.current = false; setBusy('');
      if (err || !result?.success) setError(result?.error || 'Chưa thêm được bài hát. Vui lòng thử lại.');
      else {
        clearTimeout(addedTimers.current.get(song.videoId));
        setAdded(current => ({ ...current, [song.videoId]: true }));
        addedTimers.current.set(song.videoId, setTimeout(() => {
          addedTimers.current.delete(song.videoId);
          setAdded(current => {
            const next = { ...current };
            delete next[song.videoId];
            return next;
          });
        }, 5000));
      }
    });
  }

  function addAll() {
    if (!canAdd || !socket?.connected || adding.current || !songs?.length) return;
    adding.current = true; setBusy('all'); setError(''); setNotice('');
    socket.timeout(10000).emit('queue:addPlaylist', (err, result) => {
      adding.current = false; setBusy('');
      if (err || !result?.success) setError(result?.error || 'Chưa thêm được playlist. Vui lòng thử lại.');
      else setNotice(`Đã thêm ${result.count} bài vào hàng đợi.`);
    });
  }

  const content = <>
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-dark-500 px-4 py-4">
      <h3 className="min-w-0 flex-1 truncate font-semibold text-white" title={`${title} (${songs?.length || 0})`}>{title} ({songs?.length || 0})</h3>
      <div className="flex shrink-0 items-center gap-1"><button type="button" onClick={addAll} disabled={!canAdd || !songs?.length || !!busy} aria-label="Thêm toàn bộ vào hàng đợi" title="Thêm toàn bộ vào hàng đợi" className="flex h-8 w-8 items-center justify-center rounded-lg text-primary-300 transition hover:bg-primary-600/20 disabled:opacity-30">{busy === 'all' ? <Loader2 size={18} className="animate-spin" /> : <ListPlus size={18} />}</button>
      {onClose && <button type="button" onClick={onClose} aria-label="Đóng playlist" className="rounded-lg p-1.5 text-dark-200 transition hover:bg-dark-600 hover:text-white"><X size={16} /></button>}</div>
    </div>
    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-4">
      {error && <p role="alert" className="mb-3 text-xs text-red-300">{error}</p>}
      {notice && <p role="status" className="mb-3 text-xs text-primary-300">{notice}</p>}
      {!songs && !error && <div role="status" aria-label="Đang tải playlist" className="flex justify-center py-6"><Loader2 size={22} className="animate-spin text-primary-400" /></div>}
      {songs?.length === 0 && <div className="flex justify-center py-6"><ListMusic size={32} className="text-dark-300" aria-label="Playlist trống" /></div>}
      {songs?.map(song => <div key={song.videoId} className="group flex items-center gap-3 rounded-lg px-2 py-2.5 transition hover:bg-dark-600">
        <img src={song.thumbnail} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded object-cover" />
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-white" title={song.title}>{song.title}</p><p className="mt-1 truncate text-xs text-dark-200">{song.author}</p></div>
        <button type="button" onClick={() => addSong(song)} disabled={!canAdd || !!busy} aria-label={added[song.videoId] ? `Đã thêm ${song.title} vào hàng đợi` : `Thêm ${song.title} vào hàng đợi`} title={added[song.videoId] ? 'Đã thêm vào hàng đợi' : canAdd ? 'Thêm vào hàng đợi' : 'Chưa thể thêm bài vào hàng đợi'} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition disabled:opacity-30 ${added[song.videoId] ? 'text-green-400 hover:bg-green-600/20' : 'text-primary-300 hover:bg-primary-600/20'}`}>{busy === song.videoId ? <Loader2 size={16} className="animate-spin" /> : added[song.videoId] ? <Check size={18} /> : <Plus size={18} />}</button>
      </div>)}
    </div>
  </>;

  if (inline) return <div className="flex h-full min-h-0 flex-col">{content}</div>;
  return <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
    <div className="absolute inset-0 bg-black/40" />
    <div className="relative flex h-full w-72 flex-col border-l border-dark-500 bg-dark-700 shadow-2xl" onClick={event => event.stopPropagation()}>{content}</div>
  </div>;
}
