import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import SiteHeader from '../components/SiteHeader';
import { useSocket } from '../context/SocketContext';
import api from '../api';
import ArtistLeaderboard from '../components/ArtistLeaderboard';
import ListeningTimer from '../components/ListeningTimer';
import { isChristmasEnabled } from '../components/ChristmasOverlay';
import {
  Plus,
  Users,
  Lock,
  Unlock,
  Disc3,
} from 'lucide-react';

export default function RoomListPage({ activeRoomLocation, onRequireLogin }) {
  const socket = useSocket();
  const navigate = useNavigate();
  const location = useLocation();
  const guest = Boolean(onRequireLogin);

  const [rooms, setRooms] = useState([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [christmasOn, setChristmasOn] = useState(isChristmasEnabled);
  useEffect(() => {
    const sync = (e) => setChristmasOn(typeof e?.detail === 'boolean' ? e.detail : isChristmasEnabled());
    window.addEventListener('ytm:christmas-toggle', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('ytm:christmas-toggle', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [roomName, setRoomName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

  // Show error from redirect (e.g. room not found)
  useEffect(() => {
    if (location.state?.error) {
      setError(location.state.error);
      // Clear the state so it doesn't show again on refresh
      window.history.replaceState({}, '');
      const timer = setTimeout(() => setError(''), 5000);
      return () => clearTimeout(timer);
    }
  }, [location.state]);

  // Fetch rooms
  const fetchRooms = async () => {
    try {
      const res = await api.get('/rooms');
      setRooms(res.data.rooms.map(room => ({ ...room, listeningTime: { ...room.listeningTime, receivedAt: performance.now() } })));
    } catch (err) {
      console.error('Failed to fetch rooms:', err);
    }
  };

  useEffect(() => {
    fetchRooms();
    if (guest) {
      const timer = setInterval(fetchRooms, 8000);
      return () => clearInterval(timer);
    }
  }, [guest]);

  useEffect(() => {
    if (guest) return;
    const { loginIntent, roomId } = location.state ?? {};
    if (loginIntent === 'create') {
      setShowCreateModal(true);
      navigate('/', { replace: true });
      return;
    }
    if (loginIntent !== 'join' || !roomId) return;
    let active = true;
    api.get(`/rooms/${encodeURIComponent(roomId)}`).then(({ data: room }) => {
      if (!active) return;
      if (!room.hasPassword) {
        navigate(`/room/${room.id}`, { replace: true });
        return;
      }
      setSelectedRoom(room);
      setJoinPassword('');
      setShowPasswordModal(true);
      navigate('/', { replace: true });
    }).catch(() => {
      if (active) navigate('/', { replace: true, state: { error: 'Không mở được phòng này.' } });
    });
    return () => { active = false; };
  }, [guest, location.state, navigate]);

  // Listen for room updates
  useEffect(() => {
    if (!socket) return;
    socket.on('rooms:updated', fetchRooms);
    const updateTimers = ({ rooms: snapshots }) => {
      const timers = new Map(snapshots.map(room => [room.id, { ...room.listeningTime, receivedAt: performance.now() }]));
      setRooms(current => current.map(room => timers.has(room.id) ? { ...room, listeningTime: timers.get(room.id) } : room));
    };
    socket.on('rooms:listeningTime', updateTimers);
    socket.on('connect', fetchRooms);
    return () => { socket.off('rooms:updated', fetchRooms); socket.off('rooms:listeningTime', updateTimers); socket.off('connect', fetchRooms); };
  }, [socket]);

  // Create room
  const handleCreateRoom = () => {
    if (!roomName.trim() || creating) return;
    if (!socket?.connected) {
      setError('Chưa kết nối được với phòng nhạc. Vui lòng thử lại sau ít giây.');
      socket?.connect();
      return;
    }
    setCreating(true); setError('');

    socket.timeout(10000).emit('room:create', { name: roomName.trim(), password: roomPassword || null }, (err,res) => {
      setCreating(false);
      if (err || !res?.success) { setError(res?.error || 'Tạo phòng chưa thành công. Vui lòng thử lại.'); return; }
      if (res.success) {
        setShowCreateModal(false);
        setRoomName('');
        setRoomPassword('');
        navigate(`/room/${res.room.id}`, { state: { password: roomPassword || null } });
      }
    });
  };

  // Join room
  const handleJoinRoom = (room) => {
    if (guest) {
      onRequireLogin('join', room.id);
      return;
    }
    if (activeRoomLocation?.pathname === `/room/${room.id}`) {
      navigate(activeRoomLocation.pathname, { state: activeRoomLocation.state });
      return;
    }
    if (room.hasPassword) {
      setSelectedRoom(room);
      setJoinPassword('');
      setShowPasswordModal(true);
      setError('');
    } else {
      navigate(`/room/${room.id}`);
    }
  };

  const joinWithPassword = (roomId, password) => {
    // Pass password via router state so RoomPage can use it
    setShowPasswordModal(false);
    navigate(`/room/${roomId}`, { state: { password } });
  };

  return (
    <div className="min-h-screen bg-dark-900">
      {/* Header */}
      <SiteHeader onLogin={guest ? () => onRequireLogin('login') : undefined} />

      {/* Error banner */}
      {error && !showPasswordModal && (
        <div className="max-w-5xl mx-auto px-4 pt-4">
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        </div>
      )}

      {/* Content */}
      <main className="max-w-5xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-semibold text-white">Danh sách phòng</h2>
          <button
            onClick={() => guest ? onRequireLogin('create') : setShowCreateModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-lg transition"
          >
            <Plus size={18} />
            Tạo phòng
          </button>
        </div>

        {rooms.length === 0 ? (
          <div className="text-center py-20">
            <Disc3 className="w-16 h-16 text-dark-400 mx-auto mb-4" />
            <p className="text-dark-200 text-lg">Chưa có phòng nào</p>
            <p className="text-dark-300 text-sm mt-1">Hãy tạo phòng mới để bắt đầu!</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {rooms.map((room) => (
              <div
                key={room.id}
                className="room-card bg-dark-700 border border-primary-500/30 rounded-xl p-5 cursor-pointer group"
                onClick={() => handleJoinRoom(room)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    handleJoinRoom(room);
                  }
                }}
              >
                <div className="flex items-start justify-between mb-3">
                  <h3 className="text-white font-semibold text-lg truncate flex-1 mr-2">{room.name}</h3>
                  <div className="flex shrink-0 items-center gap-2">{room.hasPassword ? (
                    <Lock size={16} className="text-yellow-400 flex-shrink-0 mt-1" />
                  ) : (
                    <Unlock size={16} className="text-green-400 flex-shrink-0 mt-1" />
                  )}</div>
                </div>

                {room.currentSong ? (
                  <div className="flex items-center gap-2 mb-3">
                    <img
                      src={room.currentSong.thumbnail}
                      alt=""
                      className="w-10 h-10 rounded object-cover"
                    />
                    <p className="text-sm text-dark-100 truncate">{room.currentSong.title}</p>
                  </div>
                ) : (
                  <p className="text-sm text-dark-300 mb-3 italic">Chưa phát bài nào</p>
                )}

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-dark-200 text-sm">
                    <Users size={14} />
                    <span>{room.memberCount} người</span>
                  </div>
                  <ListeningTimer snapshot={room.listeningTime} connected={!!socket?.connected} />
                </div>
              </div>
            ))}
          </div>
        )}
        {!guest && <div className="mt-8">
          <hr className="border-0 border-t border-white/20 mb-8" />
          <ArtistLeaderboard socket={socket} />
        </div>}
      </main>

      {/* Create Room Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 px-4">
          <form
            onSubmit={(e) => { e.preventDefault(); if (roomName.trim() && !creating) handleCreateRoom(); }}
            className={`relative bg-dark-700 border rounded-2xl p-6 w-full max-w-md shadow-2xl ${christmasOn ? 'border-sky-300/35 shadow-[0_-2px_20px_rgba(186,230,253,0.14)]' : 'border-dark-500'}`}
          >
            {christmasOn && (
              <svg
                viewBox="0 0 420 26"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute -top-2.5 left-3 right-3 w-[calc(100%-1.5rem)] h-5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.35)]"
              >
                <path
                  d="M2 14 C14 5, 36 4, 54 11 C74 3, 108 2, 134 10 C156 4, 186 5, 206 11 C228 2, 266 2, 294 10 C318 4, 348 4, 370 11 C388 5, 406 6, 418 14 C415 19, 404 18, 396 15 C386 21, 372 22, 362 16 C352 19, 340 16, 330 14 C318 22, 300 24, 288 15 C276 18, 264 16, 252 14 C238 20, 222 19, 212 14 C198 22, 178 24, 166 15 C154 18, 140 16, 128 14 C114 21, 96 22, 84 15 C70 19, 54 17, 44 14 C32 20, 14 19, 2 14 Z"
                  fill="#eef6ff"
                />
              </svg>
            )}
            <h3 className="text-xl font-semibold text-white text-center mb-4">Tạo phòng mới</h3>
            {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-dark-100 mb-1.5">Tên phòng *</label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-dark-600 border border-dark-400 rounded-lg text-white placeholder-dark-200 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 transition"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-dark-100 mb-1.5">
                  Mật khẩu <span className="text-dark-300">(tùy chọn)</span>
                </label>
                <input
                  type="text"
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(e.target.value)}
                  className="w-full px-4 py-2.5 bg-dark-600 border border-dark-400 rounded-lg text-white placeholder-dark-200 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 transition"
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex-1 py-2.5 bg-dark-500 hover:bg-dark-400 text-white rounded-lg transition"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!roomName.trim() || creating}
                className="flex-1 py-2.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white font-medium rounded-lg transition"
              >
                Tạo phòng
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Password Modal */}
      {showPasswordModal && selectedRoom && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 px-4">
          <div className="bg-dark-700 border border-dark-500 rounded-2xl p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-xl font-semibold text-white mb-2">Nhập mật khẩu</h3>
            <p className="text-dark-200 text-sm mb-4">
              Phòng <span className="text-white font-medium">{selectedRoom.name}</span> yêu cầu mật khẩu
            </p>

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">
                {error}
              </div>
            )}

            <input
              type="password"
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              className="w-full px-4 py-2.5 bg-dark-600 border border-dark-400 rounded-lg text-white placeholder-dark-200 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 transition"
              placeholder="Mật khẩu phòng"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && joinWithPassword(selectedRoom.id, joinPassword)}
            />

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowPasswordModal(false)}
                className="flex-1 py-2.5 bg-dark-500 hover:bg-dark-400 text-white rounded-lg transition"
              >
                Hủy
              </button>
              <button
                onClick={() => joinWithPassword(selectedRoom.id, joinPassword)}
                className="flex-1 py-2.5 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-lg transition"
              >
                Vào phòng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
