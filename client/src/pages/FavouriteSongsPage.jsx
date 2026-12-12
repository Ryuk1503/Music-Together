import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock3, Heart, Trash2, Pencil, X, Radio, Loader2 } from 'lucide-react';
import SiteHeader from '../components/SiteHeader';
import ProfileImagePicker from '../components/ProfileImagePicker';
import SearchPanel from '../components/SearchPanel';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import api from '../api';

function formatDuration(seconds) {
  if (!seconds) return '—';
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function FavouriteSongsPage() {
  const { user } = useAuth();
  const socket = useSocket();
  const navigate = useNavigate();
  const [creatingRoom, setCreatingRoom] = useState(false);
  const pendingRoom = useRef(null);
  useEffect(() => () => {
    if (pendingRoom.current && socket?.connected) socket.emit('room:cancelCreate', { requestId: pendingRoom.current });
    pendingRoom.current = null;
  }, [socket]);
  const [songs, setSongs] = useState(null);
  const [playlist, setPlaylist] = useState({ title: 'Favourite Song', cover_url: '', background_url: '' });
  const [editing, setEditing] = useState(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => api.get('/favourites').then(({ data }) => {
      if (active) { setSongs(data.songs); setPlaylist(data.playlist); setError(''); }
    }).catch(err => { if (active) setError(err.response?.data?.error || 'Chưa tải được Favourite Song.'); });
    const visible = () => { if (document.visibilityState === 'visible') load(); };
    load();
    socket?.on('favourites:updated', load);
    socket?.on('connect', load);
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      socket?.off('favourites:updated', load);
      socket?.off('connect', load);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [socket, user.id]);

  useEffect(() => {
    if (!editing) return;
    const escape = event => { if (event.key === 'Escape' && !saving) setEditing(null); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [editing, saving]);

  const cover = playlist.cover_url || songs?.[0]?.thumbnail;
  useEffect(() => setCoverFailed(false), [cover]);
  const totalSeconds = (songs || []).reduce((total, song) => total + song.duration, 0);

  function openEditor(field) {
    setEditError(''); setTitleDraft(playlist.title); setEditing(field);
  }

  async function saveSearchSong(song) {
    if (busy || creatingRoom) return;
    setBusy(song.videoId); setError(''); setNotice('');
    try {
      const { data } = await api.post('/favourites', song);
      const refreshed = await api.get('/favourites');
      setSongs(refreshed.data.songs); setPlaylist(refreshed.data.playlist);
      setNotice(data.alreadySaved ? 'Bài hát đã có trong playlist.' : `Đã thêm “${song.title}” vào playlist.`);
    } catch (err) { setError(err.response?.data?.error || 'Chưa lưu được bài hát. Vui lòng thử lại.'); }
    finally { setBusy(''); }
  }

  function startPlaylistRoom() {
    if (creatingRoom || busy || !songs?.length) return;
    if (!socket?.connected) { setError('Chưa kết nối được với phòng nhạc. Vui lòng thử lại sau ít giây.'); socket?.connect(); return; }
    setCreatingRoom(true); setError(''); setNotice('');
    const requestId = crypto.randomUUID();
    pendingRoom.current = requestId;
    socket.timeout(10000).emit('room:create', { fromPlaylist: true, requestId }, (err, result) => {
      if (requestId !== pendingRoom.current) return;
      pendingRoom.current = null;
      if (err && socket.connected) socket.emit('room:cancelCreate', { requestId });
      setCreatingRoom(false);
      if (err || !result?.success) { setError(result?.error || 'Chưa tạo được phòng. Vui lòng thử lại.'); return; }
      navigate(`/room/${result.room.id}`);
    });
  }

  async function savePlaylist(field, value) {
    setSaving(true); setEditError('');
    try {
      const { data } = await api.patch('/favourites/playlist', { field, value });
      setPlaylist(data.playlist); setEditing(null);
    } catch (err) {
      setEditError(err.response?.data?.error || 'Chưa lưu được playlist. Vui lòng thử lại.');
    } finally { setSaving(false); }
  }

  async function removeSong(song) {
    if (busy) return;
    setBusy(song.videoId); setError(''); setNotice('');
    try {
      await api.delete(`/favourites/${song.videoId}`);
      setSongs(current => current.filter(item => item.videoId !== song.videoId));
      setNotice('Đã bỏ bài hát khỏi Favourite Song.');
    } catch (err) { setError(err.response?.data?.error || 'Chưa bỏ được bài hát. Vui lòng thử lại.'); }
    finally { setBusy(''); }
  }

  return <div className="min-h-screen bg-dark-900 text-dark-100">
    <SiteHeader />
    <main className="mx-auto max-w-6xl sm:px-6 sm:py-8">
      <section className="bg-dark-800 sm:rounded-2xl sm:border sm:border-dark-500">
        <header className="group/banner relative isolate flex flex-col gap-6 overflow-hidden bg-gradient-to-b from-primary-600/50 to-dark-800 px-5 pb-8 pt-10 sm:flex-row sm:items-end sm:rounded-t-2xl sm:px-8 sm:pb-10">
          {playlist.background_url && <div className="pointer-events-none absolute inset-0 -z-10"><img src={playlist.background_url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /><div className="absolute inset-0 bg-gradient-to-b from-black/30 via-dark-800/50 to-dark-800" /></div>}
          <button type="button" disabled={!songs} onClick={() => openEditor('background_url')} aria-label="Đổi ảnh nền playlist" title="Đổi ảnh nền playlist" className="absolute right-3 top-3 z-10 rounded-lg bg-black/50 p-2 text-white opacity-0 transition hover:bg-black/70 focus-visible:opacity-100 group-hover/banner:opacity-100 [@media(hover:none)]:opacity-100"><Pencil size={18} /></button>
          <div className="group/cover relative flex aspect-square w-40 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-primary-500 to-primary-900 shadow-2xl sm:w-52">
            {cover && !coverFailed ? <img src={cover} alt="Ảnh bìa Favourite Song" onError={() => setCoverFailed(true)} className="h-full w-full object-cover" /> : <Heart size={72} fill="currentColor" className="text-white/90" />}
            {cover && !coverFailed && <div className="absolute inset-0 flex items-end justify-end bg-gradient-to-t from-black/60 to-transparent p-3"><Heart size={28} fill="currentColor" className="text-white" /></div>}
            <button type="button" disabled={!songs} onClick={() => openEditor('cover_url')} aria-label="Đổi ảnh bìa playlist" title="Đổi ảnh bìa playlist" className="absolute right-2 top-2 rounded-lg bg-black/50 p-2 text-white opacity-0 transition hover:bg-black/70 focus-visible:opacity-100 group-hover/cover:opacity-100 [@media(hover:none)]:opacity-100"><Pencil size={18} /></button>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary-100">Danh sách phát cá nhân</p>
            <div className="group/title relative mt-3 w-fit max-w-full pr-10">
              <h1 className="break-words text-4xl font-black tracking-tight text-white sm:text-6xl lg:text-7xl">{playlist.title}</h1>
              <button type="button" disabled={!songs} onClick={() => openEditor('title')} aria-label="Đổi tên playlist" title="Đổi tên playlist" className="absolute right-0 top-0 rounded-lg bg-black/30 p-2 text-white opacity-0 transition hover:bg-black/50 focus-visible:opacity-100 group-hover/title:opacity-100 [@media(hover:none)]:opacity-100"><Pencil size={18} /></button>
            </div>
            <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-dark-100">
              <span className="font-semibold text-white">{user.username}</span><span aria-hidden="true">·</span>
              <span>{songs?.length || 0} bài hát</span>
              {!!totalSeconds && <><span aria-hidden="true">·</span><span>{Math.floor(totalSeconds / 3600) > 0 ? `${Math.floor(totalSeconds / 3600)} giờ ` : ''}{Math.floor(totalSeconds / 60) % 60} phút{songs.some(song => !song.duration) ? '+' : ''}</span></>}
            </p>
          </div>
        </header>
        <div className="px-4 py-6 sm:px-8">
          <div className="mb-5 flex items-start gap-3">
            <div className="min-w-0 flex-1"><SearchPanel compact onAddToQueue={saveSearchSong} addLabel="Thêm vào playlist" /></div>
            <button type="button" onClick={startPlaylistRoom} disabled={!songs?.length || creatingRoom || !!busy} aria-label="Bắt đầu một phòng với Playlist này" title="Bắt đầu một phòng với Playlist này" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-primary-600 text-white transition hover:bg-primary-700 disabled:bg-dark-500 disabled:opacity-50">{creatingRoom ? <Loader2 size={20} className="animate-spin" /> : <Radio size={20} />}</button>
          </div>
          {error && <p role="alert" className="mb-4 text-sm text-red-300">{error}</p>}
          {notice && <p role="status" className="mb-4 text-sm text-primary-300">{notice}</p>}
          {!songs && !error && <p role="status" className="py-12 text-center text-dark-200">Đang tải danh sách…</p>}
          {!!songs?.length && <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead><tr className="border-b border-dark-500 text-xs text-dark-200">
                <th className="w-8 py-3 pr-2 font-normal">#</th><th className="py-3 font-normal">Tiêu đề</th>
                <th className="hidden w-36 py-3 font-normal sm:table-cell">Ngày thêm</th>
                <th className="w-12 py-3 text-right font-normal"><Clock3 size={16} className="ml-auto" aria-label="Thời lượng" /></th>
                <th className="w-10 py-3"><span className="sr-only">Thao tác</span></th>
              </tr></thead>
              <tbody>{songs.map((song, index) => <tr key={song.videoId} className="group hover:bg-dark-600/50">
                <td className="py-3 pr-2 tabular-nums text-dark-200">{index + 1}</td>
                <td className="max-w-0 py-3 pr-3"><div className="flex items-center gap-3">
                  <img src={song.thumbnail} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded object-cover" />
                  <div className="min-w-0"><p className="truncate font-medium text-white" title={song.title}>{song.title}</p><p className="mt-1 truncate text-xs text-dark-200">{song.author}</p></div>
                </div></td>
                <td className="hidden py-3 text-dark-200 sm:table-cell">{new Date(song.addedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</td>
                <td className="py-3 text-right tabular-nums text-dark-200">{formatDuration(song.duration)}</td>
                <td className="py-3 pl-2"><div className="flex justify-end gap-1">
                  <button type="button" disabled={!!busy} onClick={() => removeSong(song)} aria-label={`Bỏ ${song.title} khỏi Favourite Song`} title="Bỏ khỏi Favourite Song" className="rounded-lg p-2 text-dark-200 hover:bg-red-400/10 hover:text-red-300 disabled:opacity-30"><Trash2 size={16} /></button>
                </div></td>
              </tr>)}</tbody>
            </table>
          </div>}
        </div>
      </section>
    </main>
    {editing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={event => { if (event.target === event.currentTarget && !saving) setEditing(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="playlist-edit-title" className="w-full max-w-sm rounded-2xl border border-dark-500 bg-dark-800 p-5 shadow-2xl">
        <div className="mb-5 flex items-center justify-between gap-3"><h2 id="playlist-edit-title" className="font-semibold text-white">{editing === 'title' ? 'Đổi tên playlist' : editing === 'cover_url' ? 'Đổi ảnh bìa playlist' : 'Đổi ảnh nền playlist'}</h2><button type="button" autoFocus disabled={saving} onClick={() => setEditing(null)} aria-label="Đóng" className="rounded-lg p-1 text-dark-200 hover:text-white"><X size={20} /></button></div>
        {editing === 'title' ? <form onSubmit={event => { event.preventDefault(); savePlaylist('title', titleDraft); }}>
          <input aria-label="Tên playlist" required maxLength={100} value={titleDraft} disabled={saving} onChange={event => setTitleDraft(event.target.value)} className="w-full rounded-lg border border-dark-400 bg-dark-900 px-3 py-2 text-white outline-none focus:border-primary-400" />
          <div className="mt-4 flex justify-end gap-2"><button type="button" disabled={saving} onClick={() => setEditing(null)} className="rounded-lg bg-dark-500 px-4 py-2 text-sm">Hủy</button><button disabled={saving || !titleDraft.trim()} className="rounded-lg bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu'}</button></div>
        </form> : <ProfileImagePicker label={editing === 'cover_url' ? 'Ảnh bìa' : 'Ảnh nền'} cover={editing === 'background_url'} value={playlist[editing]} disabled={saving} onSave={value => savePlaylist(editing, value)} onError={setEditError} />}
        {editError && <p role="alert" className="mt-4 text-sm text-red-300">{editError}</p>}
      </section>
    </div>}
  </div>;
}
