import { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Mail, Snowflake } from 'lucide-react';
import BadgeIcon from './BadgeIcon';
import { isChristmasEnabled, setChristmasEnabled } from './ChristmasOverlay';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import api from '../api';
import MailboxModal from './MailboxModal';

export default function SiteHeader({ onLogin, companion }) {
  const { user, logout } = useAuth();
  const socket = useSocket();
  const [accountMenu, setAccountMenu] = useState(false);
  const [mailboxOpen, setMailboxOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);
  const [christmasOn, setChristmasOn] = useState(isChristmasEnabled);
  const menuRef = useRef(null);

  useEffect(() => {
    const sync = (e) => setChristmasOn(typeof e?.detail === 'boolean' ? e.detail : isChristmasEnabled());
    window.addEventListener('ytm:christmas-toggle', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('ytm:christmas-toggle', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const navigate = useNavigate();

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setAccountMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!user || companion) return;
    let active = true;
    const check = () => api.get('/announcements')
      .then(({ data }) => {
        if (!active) return;
        let dismissed = [];
        try { dismissed = JSON.parse(localStorage.getItem(`ytm_dismissed_announcements:${user.id}`) || '[]'); } catch {}
        const list = (data.announcements || []).filter(item => !dismissed.includes(String(item.id)));
        const lastRead = localStorage.getItem(`ytm_last_read_announcement_id:${user.id}`);
        setHasUnread(!!list.length && String(list[0].id) !== lastRead);
      })
      .catch(() => {});
    const visible = () => { if (document.visibilityState === 'visible') check(); };
    check();
    const timer = setInterval(visible, 30000);
    socket?.on('connect', check);
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; clearInterval(timer); socket?.off('connect', check); document.removeEventListener('visibilitychange', visible); };
  }, [user?.id, socket, companion]);

  useEffect(() => {
    if (!socket) return;
    const onNew = () => {
      if (!mailboxOpen) {
        setHasUnread(true);
      }
    };
    socket.on('announcement:new', onNew);
    return () => socket.off('announcement:new', onNew);
  }, [socket, mailboxOpen]);

  const handleReadLatest = useCallback((latestId) => {
    if (latestId) {
      localStorage.setItem(`ytm_last_read_announcement_id:${user?.id}`, String(latestId));
      setHasUnread(false);
    }
  }, [user?.id]);
  const BrandLink = companion ? 'a' : Link;

  return (
    <>
      <header className="bg-dark-800 border-b border-dark-500">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <BrandLink {...(companion ? { href: companion.home } : { to: '/' })} className="flex items-center gap-3" aria-label={`${companion?.name || 'Music Together'} - Trang chủ`}>
            {companion ? <span className="together-brand-mark" aria-hidden="true">{companion.icon}</span>
              : <img src="/music-together-logo.png" alt="" className="w-10 h-10 rounded-xl shrink-0" />}
            <div>
              <h1 className="text-lg font-bold text-white">{companion?.name || 'Music Together'}</h1>
            </div>
          </BrandLink>

          {user ? <div ref={menuRef} className="flex items-center gap-2 sm:gap-3">
            {/* Mailbox button */}
            {!companion && <div className="relative">
              <button
                type="button"
                onClick={() => { setMailboxOpen(true); setAccountMenu(false); }}
                className="p-2 text-dark-200 hover:text-white hover:bg-dark-600 rounded-lg transition relative"
                title="Hòm thư"
                aria-label="Hòm thư"
              >
                <Mail size={18} />
                {hasUnread && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full animate-pulse ring-2 ring-dark-800" />
                )}
              </button>
            </div>}

            {/* Christmas snow & lights toggle */}
            {!companion && (
              <button
                type="button"
                onClick={() => setChristmasEnabled(!christmasOn)}
                aria-pressed={christmasOn}
                title={christmasOn ? 'Tắt hiệu ứng Giáng Sinh' : 'Bật hiệu ứng Giáng Sinh'}
                aria-label={christmasOn ? 'Tắt hiệu ứng Giáng Sinh' : 'Bật hiệu ứng Giáng Sinh'}
                className={`p-2 rounded-lg transition ${
                  christmasOn
                    ? 'text-sky-300 bg-sky-400/10 hover:bg-sky-400/20'
                    : 'text-dark-200 hover:text-white hover:bg-dark-600'
                }`}
              >
                <Snowflake size={18} />
              </button>
            )}

            {/* Account greeting & menu */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={accountMenu}
                onClick={() => setAccountMenu(!accountMenu)}
                className="text-sm text-dark-100 rounded-lg p-1 hover:bg-dark-600"
              >
                Xin chào, <span className="text-white font-medium">{user?.username}</span> <BadgeIcon badge={user?.equippedBadge} isAdmin={user?.isAdmin} size={16} />
              </button>
              {accountMenu && (
                <div className="absolute right-0 top-full z-30 mt-2 w-44 rounded-lg border border-dark-500 bg-dark-700 p-1 shadow-xl">
                  <button onClick={() => { setAccountMenu(false); navigate('/profile'); }} className="w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-dark-500">Hồ sơ</button>
                  <button onClick={() => { setAccountMenu(false); navigate('/inventory'); }} className="w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-dark-500">Túi đồ</button>
                  {!companion && <button onClick={() => { setAccountMenu(false); navigate('/favourites'); }} className="w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-dark-500">Playlist</button>}
                  <button onClick={() => { setAccountMenu(false); navigate('/shop'); }} className="w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-dark-500">Shop</button>
                  {companion?.adminUrl && user?.isAdmin && <a href={companion.adminUrl} className="block w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-dark-500">Admin</a>}
                  {!companion && user?.isAdmin && <button onClick={() => { setAccountMenu(false); navigate('/admin'); }} className="w-full rounded px-3 py-2 text-left text-sm text-white hover:bg-dark-500">Admin</button>}
                </div>
              )}
            </div>

            <button
              onClick={logout}
              className="p-2 text-dark-200 hover:text-red-400 hover:bg-dark-600 rounded-lg transition"
              title="Đăng xuất"
            >
              <LogOut size={18} />
            </button>
          </div> : <button
            type="button"
            onClick={onLogin}
            className="px-4 py-2 rounded-lg border border-dark-400 text-sm font-medium text-white hover:bg-dark-600"
          >
            Đăng nhập
          </button>}
        </div>
      </header>

      {/* Large Mailbox Window Modal */}
      {mailboxOpen && (
        <MailboxModal
          isOpen={mailboxOpen}
          onClose={() => setMailboxOpen(false)}
          onReadLatest={handleReadLatest}
        />
      )}
    </>
  );
}
