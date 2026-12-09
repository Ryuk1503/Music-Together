import { useState, useCallback, useRef } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate, useParams, matchPath } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import GuestPage from './pages/GuestPage';
import RoomListPage from './pages/RoomListPage';
import RoomPage from './pages/RoomPage';
import AccountNotice from './components/AccountNotice';
import ProfilePage from './pages/ProfilePage';
import ShopPage from './pages/ShopPage';
import InventoryPage from './pages/InventoryPage';
import FavouriteSongsPage from './pages/FavouriteSongsPage';
import AdminPage from './pages/AdminPage';
import MobileBlocker, { isMobileDevice } from './components/MobileBlocker';
import AppUpdateChecker from './components/AppUpdateChecker';
import ChristmasOverlay from './components/ChristmasOverlay';

const MAINTENANCE_ENABLED = false;
const MAINTENANCE_ALLOW_PUBLIC_ID = 'admindeptrai';

function MaintenanceScreen({ user, authenticate, logout }) {
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const signedIn = await authenticate('login', username.trim(), password);
      if (String(signedIn?.publicId || '').toLowerCase() !== MAINTENANCE_ALLOW_PUBLIC_ID) {
        setError('Tài khoản này chưa được phép truy cập trong thời gian bảo trì.');
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Đăng nhập thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-dark-900 px-4">
      <div className="w-full max-w-md rounded-2xl border border-dark-500 bg-dark-800 p-8 text-center shadow-2xl">
        <img src="/music-together-logo.png" alt="Music Together" className="w-12 h-12 rounded-xl mx-auto mb-4" />
        <p className="text-base font-medium text-white leading-relaxed">
          Hiện tại ứng dụng đang bảo trì, vui lòng truy cập sau.
        </p>

        {user ? (
          <button
            type="button"
            onClick={logout}
            className="mt-5 px-4 py-2 rounded-lg bg-dark-600 hover:bg-dark-500 text-xs text-dark-200 hover:text-white transition"
          >
            Đăng xuất ({user.username})
          </button>
        ) : !showAdminLogin ? (
          <button
            type="button"
            onClick={() => setShowAdminLogin(true)}
            className="mt-5 text-xs text-dark-300 hover:text-dark-100 underline underline-offset-4 transition"
          >
            Đăng nhập quản trị
          </button>
        ) : (
          <form onSubmit={handleLogin} className="mt-5 space-y-3 text-left">
            {error && <p role="alert" className="text-xs text-red-400 text-center">{error}</p>}
            <input
              type="text"
              placeholder="Tên tài khoản"
              value={username}
              onChange={e => setUsername(e.target.value)}
              autoFocus
              className="w-full px-3 py-2 bg-dark-700 border border-dark-500 rounded-lg text-sm text-white placeholder-dark-300 focus:outline-none focus:border-primary-500"
            />
            <input
              type="password"
              placeholder="Mật khẩu"
              value={password}
              onChange={e => setPassword(e.target.value)}
              className="w-full px-3 py-2 bg-dark-700 border border-dark-500 rounded-lg text-sm text-white placeholder-dark-300 focus:outline-none focus:border-primary-500"
            />
            <button
              type="submit"
              disabled={submitting || !username.trim() || !password}
              className="w-full py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition"
            >
              {submitting ? 'Đang kiểm tra…' : 'Đăng nhập'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export function ListeningRoutes() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const isRoom = !!matchPath('/room/:roomId', location.pathname);
  const [roomLocation, setRoomLocation] = useState(() => isRoom ? location : null);
  const [previousLocation, setPreviousLocation] = useState(location);
  // Keep the same RoomPage mounted while the home route is visible.
  // Only navigation can activate a room. Clearing it on exit must not restore
  // the old room while the router's transition to home is still pending.
  if (previousLocation !== location) {
    setPreviousLocation(location);
    if (isRoom) setRoomLocation(location);
  }
  const exitRoom = useCallback((error) => {
    setRoomLocation(null);
    navigateRef.current('/', { replace: true, state: error ? { error } : null });
  }, []);
  return <>
    <div className={roomLocation && !isRoom ? 'pb-24' : ''}>
      <Routes>
        <Route path="/" element={<RoomListPage activeRoomLocation={roomLocation} />} />
        <Route path="/room/:roomId" element={null} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/shop" element={<ShopPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/favourites" element={<FavouriteSongsPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
    {roomLocation && <Routes location={roomLocation}>
      <Route path="/room/:roomId" element={<RoomPage key={roomLocation.pathname} minimized={!isRoom} onExit={exitRoom} />} />
    </Routes>}
  </>;
}

function GuestRoomRedirect() {
  const { roomId } = useParams();
  return <Navigate to="/" replace state={{ loginIntent: 'join', roomId }} />;
}

export default function App() {
  const { user, loading, authenticate, logout } = useAuth();


  if (isMobileDevice()) {
    return <MobileBlocker />;
  }
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-dark-900">
        <div className="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (MAINTENANCE_ENABLED && String(user?.publicId || '').toLowerCase() !== MAINTENANCE_ALLOW_PUBLIC_ID) {
    return <MaintenanceScreen user={user} authenticate={authenticate} logout={logout} />;
  }

  // Wrap all protected routes in a single SocketProvider so the socket
  // persists across page navigations (RoomList → Room, etc.)
  if (user) {
    return (
      <SocketProvider>
        <AccountNotice>
          <ListeningRoutes />
          <AppUpdateChecker />
          <ChristmasOverlay />
        </AccountNotice>
      </SocketProvider>
    );
  }

  return (
    <>
      <ChristmasOverlay />
      <Routes>
        <Route path="/" element={<GuestPage />} />
        <Route path="/login" element={<Navigate to="/" replace state={{ loginIntent: 'login' }} />} />
        <Route path="/register" element={<Navigate to="/" replace state={{ loginIntent: 'register' }} />} />
        <Route path="/room/:roomId" element={<GuestRoomRedirect />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
