import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Send, Reply, X, Heart, Pencil, Trash2, Plus, Play, Loader2 } from 'lucide-react';
import BadgeIcon from './BadgeIcon';
import MemberProfileCard from './MemberProfileCard';
import { Capacitor } from '@capacitor/core';
import api from '../api';
import { useSocket } from '../context/SocketContext';

export default function Chat({ roomId, messages, onSendMessage, username, userId, onAction }) {
  const socket = useSocket();
  const [typingUsers, setTypingUsers] = useState([]);
  const typingRef = useRef({ active: false, sentAt: 0, timer: null });
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState('');
  const [mobileActiveId, setMobileActiveId] = useState(null);
  const [attachment, setAttachment] = useState(null);
  const [sending, setSending] = useState(false);
  const [outbox, setOutbox] = useState([]);
  const textSendingRef = useRef(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [viewer, setViewer] = useState(null);
  const [selectedProfile, setSelectedProfile] = useState(null);
  const fileInputRef = useRef(null);
  const requestIdRef = useRef(null);
  const sendingRef = useRef(false);
  const uploadControllerRef = useRef(null);
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const scrollRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const isLongPressRef = useRef(false);
  const touchRef = useRef(false);
  const pointerStartRef = useRef(null);
  const native = Capacitor.isNativePlatform();

  const stopTyping = () => {
    clearTimeout(typingRef.current.timer);
    if (typingRef.current.active && socket?.connected) socket.emit('chat:typing', { roomId, typing: false });
    typingRef.current.active = false;
  };
  const notifyTyping = value => {
    if (!value.trim()) { stopTyping(); return; }
    if (!socket?.connected) return;
    const now = Date.now();
    if (!typingRef.current.active || now - typingRef.current.sentAt >= 2000) {
      socket.emit('chat:typing', { roomId, typing: true });
      typingRef.current.sentAt = now;
      typingRef.current.active = true;
    }
    clearTimeout(typingRef.current.timer);
    typingRef.current.timer = setTimeout(stopTyping, 3000);
  };

  useEffect(() => {
    setTypingUsers([]);
    if (!socket) return;
    const active = new Map();
    const update = () => setTypingUsers([...active.values()].map(item => item.user));
    const remove = socketId => {
      clearTimeout(active.get(socketId)?.timer);
      active.delete(socketId);
      update();
    };
    const receive = user => {
      if (user.roomId !== roomId || String(user.userId) === String(userId)) return;
      clearTimeout(active.get(user.socketId)?.timer);
      if (!user.typing) { remove(user.socketId); return; }
      active.set(user.socketId, { user, timer: setTimeout(() => remove(user.socketId), 5000) });
      update();
    };
    const clear = () => {
      for (const item of active.values()) clearTimeout(item.timer);
      active.clear();
      update();
      typingRef.current.active = false;
      clearTimeout(typingRef.current.timer);
    };
    const leave = ({ userId: leavingId }) => {
      for (const [id, item] of active) if (String(item.user.userId) === String(leavingId)) remove(id);
    };
    const hidden = () => { if (document.visibilityState !== 'visible') stopTyping(); };
    socket.on('chat:typing', receive);
    socket.on('member:left', leave);
    socket.on('disconnect', clear);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      stopTyping();
      for (const item of active.values()) clearTimeout(item.timer);
      socket.off('chat:typing', receive);
      socket.off('member:left', leave);
      socket.off('disconnect', clear);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [socket, roomId, userId]);

  useEffect(() => {
    setOutbox([]);
    return () => { textSendingRef.current = null; };
  }, [roomId]);

  useEffect(() => {
    const message = outbox[0];
    if (!message || message.roomId !== roomId || message.error || textSendingRef.current) return;
    textSendingRef.current = message;
    // Acknowledgements update only the outbox, never the next draft being typed.
    onSendMessage(message.text, message.replyToId, undefined, message.requestId).then(() => {
      if (textSendingRef.current !== message) return;
      textSendingRef.current = null;
      setOutbox(current => current.filter(item => item.requestId !== message.requestId));
    }).catch(error => {
      if (textSendingRef.current !== message) return;
      textSendingRef.current = null;
      setOutbox(current => current.map(item => item.requestId === message.requestId
        ? { ...item, error: error.message || 'Chưa gửi được tin nhắn.' } : item));
    });
  }, [outbox, onSendMessage, roomId]);

  useEffect(() => {
    const confirmed = new Set(messages.filter(message => String(message.userId) === String(userId) && message.requestId).map(message => message.requestId));
    if (textSendingRef.current && confirmed.has(textSendingRef.current.requestId)) textSendingRef.current = null;
    setOutbox(current => current.some(message => confirmed.has(message.requestId))
      ? current.filter(message => !confirmed.has(message.requestId)) : current);
  }, [messages, userId]);

  useEffect(() => () => { if (attachment) URL.revokeObjectURL(attachment.url); }, [attachment?.url]);
  useEffect(() => () => uploadControllerRef.current?.abort(), []);
  useEffect(() => {
    if (!viewer) return;
    const previous = document.activeElement;
    dialogRef.current?.showModal();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [viewer]);
  useEffect(() => {
    if (viewer && !messages.some(message => message.id === viewer.messageId)) setViewer(null);
  }, [messages, viewer]);

  const removeAttachment = () => {
    if (sendingRef.current) return;
    if (attachment?.uploadedId) api.delete(`/rooms/${roomId}/media/${attachment.uploadedId}`).catch(() => {});
    setAttachment(null);
    requestIdRef.current = null;
  };

  const selectFile = file => {
    if (!file || sendingRef.current) return;
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm'].includes(file.type)) {
      setActionError('Chọn ảnh JPG, PNG, GIF, WebP hoặc video MP4, WebM.');
      return;
    }
    if (!file.size || file.size > 20 * 1024 * 1024) { setActionError('Chọn tệp có dung lượng từ 1 byte đến 20 MB.'); return; }
    removeAttachment();
    setActionError('');
    setAttachment({ file, url: URL.createObjectURL(file) });
    inputRef.current?.focus();
  };

  const handlePointerDown = (msgKey) => (e) => {
    touchRef.current = e.pointerType !== 'mouse' || native;
    if (!touchRef.current || (e.target.closest('button, input, form') && !e.target.closest('[data-chat-media]'))) return;
    clearTimeout(longPressTimerRef.current);
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    isLongPressRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      isLongPressRef.current = true;
      if (window.navigator?.vibrate) {
        try { window.navigator.vibrate(40); } catch (_) {}
      }
      setMobileActiveId(prev => prev === msgKey ? null : msgKey);
    }, 500);
  };

  const handlePointerUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => () => clearTimeout(longPressTimerRef.current), []);

  // Auto-scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.at(-1)?.id, messages.length]);

  useEffect(() => {
    if (editingId && !messages.some(message => message.id === editingId)) setEditingId(null);
    if (replyTo) {
      const updated = messages.find(message => message.id === replyTo.id);
      if (updated !== replyTo) setReplyTo(updated || null);
    }
  }, [messages, editingId, replyTo]);

  const actOnMessage = async (action, payload) => {
    if (pending) return;
    setPending(true);
    setActionError('');
    try {
      await onAction(action, payload);
      if (action === 'edit') setEditingId(null);
    } catch (error) { setActionError(error.message); }
    finally { setPending(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sendingRef.current || (!text.trim() && !attachment)) return;
    stopTyping();
    inputRef.current?.focus({ preventScroll: true });
    if (!attachment) {
      const message = { roomId, text: text.trim(), replyToId: replyTo?.id, requestId: crypto.randomUUID() };
      setOutbox(current => [...current, message]);
      setText('');
      setReplyTo(null);
      setActionError('');
      requestIdRef.current = null;
      return;
    }
    if (outbox.length) return;
    sendingRef.current = true;
    setSending(true);
    setActionError('');
    setUploadProgress(0);
    requestIdRef.current ||= crypto.randomUUID();
    try {
      let attachmentId = attachment?.uploadedId;
      if (attachment && !attachmentId) {
        const controller = new AbortController();
        uploadControllerRef.current = controller;
        const { data } = await api.post(`/rooms/${roomId}/media`, attachment.file, {
          headers: { 'Content-Type': attachment.file.type }, signal: controller.signal, timeout: 125000,
          onUploadProgress: progress => setUploadProgress(Math.round((progress.loaded / (progress.total || attachment.file.size)) * 100)),
        });
        attachmentId = data.id;
        setAttachment(previous => previous ? { ...previous, uploadedId: data.id } : null);
      }
      await onSendMessage(text.trim(), replyTo?.id, attachmentId, requestIdRef.current);
      setText('');
      setReplyTo(null);
      setAttachment(null);
      requestIdRef.current = null;
    } catch (error) {
      if (error.code === 'ATTACHMENT_EXPIRED') setAttachment(previous => previous ? { ...previous, uploadedId: null } : null);
      setActionError(error.response?.data?.error || error.message || 'Chưa gửi được tệp. Hãy thử lại.');
    } finally {
      sendingRef.current = false;
      setSending(false);
      uploadControllerRef.current = null;
    }
  };

  const formatTime = (timestamp) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className={`flex-1 flex flex-col border-t border-dark-500 min-h-0 ${native ? 'chat-native' : ''}`}>
      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 pt-3 min-h-0">
        {messages.length === 0 && (
          <p className="text-dark-400 text-xs text-center py-4">Chưa có tin nhắn</p>
        )}
        {messages.map((msg, i) => {
          const previous = messages[i - 1];
          const gap = previous ? new Date(msg.timestamp).getTime() - new Date(previous.timestamp).getTime() : NaN;
          const sameSender = previous && (previous.userId != null && msg.userId != null ? previous.userId === msg.userId : previous.username === msg.username);
          const continuation = sameSender && gap >= 0 && gap <= 3 * 60 * 1000;
          const own = userId != null && msg.userId != null && String(msg.userId) === String(userId);
          const liked = (msg.hearts || []).includes(String(userId));
          const actionClass = 'p-1.5 rounded text-dark-200 hover:text-white hover:bg-dark-500 disabled:opacity-40';
          const msgKey = msg.id || i;
          const isMobileActive = mobileActiveId === msgKey;
          return (
          <div
            key={msgKey}
            className={`chat-message text-sm group relative px-1 rounded hover:bg-dark-600/40 select-none ${i === 0 ? '' : continuation ? 'mt-0.5' : 'mt-3'} ${isMobileActive ? 'chat-message--active' : ''}`}
            onPointerDown={handlePointerDown(msgKey)}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerMove={event => {
              const start = pointerStartRef.current;
              if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) {
                handlePointerUp();
                touchRef.current = false;
              }
            }}
            onContextMenu={event => { if (native || touchRef.current) event.preventDefault(); }}
            onClick={event => {
              if (event.target.closest('button, input, form')) return;
              if (isLongPressRef.current) {
                isLongPressRef.current = false;
                return;
              }
              if (touchRef.current) setMobileActiveId(current => current === msgKey ? null : msgKey);
              else if (isMobileActive) setMobileActiveId(null);
            }}
          >
            {msg.id && editingId !== msg.id && <div role="toolbar" aria-label="Thao tác tin nhắn"
              className={`chat-actions absolute right-1 ${i === 0 ? 'top-0' : '-top-5'} z-10 flex items-center gap-0.5 p-0.5 bg-dark-800 border border-dark-400 rounded-lg shadow-lg`}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button type="button" disabled={sending} onClick={() => { setReplyTo(msg); requestIdRef.current = null; inputRef.current?.focus(); }} title="Trả lời" aria-label={`Trả lời ${msg.username}`} className={actionClass}><Reply size={16} /></button>
              <button type="button" disabled={pending} onClick={() => actOnMessage('heart', { messageId: msg.id, liked: !liked })} title={liked ? 'Bỏ tim' : 'Thả tim'} aria-label={liked ? 'Bỏ tim' : 'Thả tim'} aria-pressed={liked} className={`${actionClass} ${liked ? 'text-red-400' : ''}`}><Heart size={16} fill={liked ? 'currentColor' : 'none'} /></button>
              {own && <>
                <button type="button" disabled={pending} onClick={() => { setEditingId(msg.id); setEditText(msg.text); setActionError(''); }} title="Sửa" aria-label="Sửa tin nhắn" className={actionClass}><Pencil size={16} /></button>
                <button type="button" disabled={pending} onClick={() => actOnMessage('delete', { messageId: msg.id })} title="Xóa" aria-label="Xóa tin nhắn" className={`${actionClass} hover:!text-red-400`}><Trash2 size={16} /></button>
              </>}
            </div>}
            {!continuation && <><button type="button" disabled={!msg.userId || msg.isBot} aria-label={msg.isBot ? 'Echo, bot trò chuyện' : `Xem hồ sơ ${msg.username}`}
              onClick={event => {
                event.stopPropagation();
                setSelectedProfile({ member: { userId: msg.userId, username: msg.username }, anchor: event.currentTarget.getBoundingClientRect(), modal: true });
              }}
              style={{ color: msg.nameColor || undefined }}
              className={`font-medium ${
                (msg.userId != null ? own : msg.username === username) ? 'text-primary-400' : 'text-green-400'
              } rounded focus-visible:outline focus-visible:outline-primary-400 hover:underline`}
            >
              {msg.username}
            </button>
            {msg.isBot && <span className="ml-1 rounded bg-primary-500/20 px-1 py-0.5 text-[10px] font-semibold text-primary-300">BOT</span>}
            <BadgeIcon badge={msg.equippedBadge} isAdmin={msg.isAdmin} size={16} className="ml-1" />
            <span className="text-dark-400 text-xs ml-1.5">{formatTime(msg.timestamp)}</span></>}
            {msg.replyTo && <blockquote className="mt-1 mb-1 border-l-2 border-primary-400 bg-dark-600/50 rounded-r px-2 py-1 text-xs">
              <span className="text-primary-300 font-medium" style={{ color: msg.replyTo.nameColor || undefined }}>{msg.replyTo.username}</span>
              <p className="text-dark-200 line-clamp-2 break-words">{msg.replyTo.deleted ? 'Tin nhắn đã bị xóa' : msg.replyTo.text}</p>
            </blockquote>}
            {editingId === msg.id ? <form className="py-1" onSubmit={event => { event.preventDefault(); actOnMessage('edit', { messageId: msg.id, text: editText }); }}>
              <input autoFocus aria-label="Nội dung sửa" value={editText} maxLength={500} disabled={pending}
                onChange={event => setEditText(event.target.value)} onKeyDown={event => { if (event.key === 'Escape' && !pending) setEditingId(null); }}
                className="w-full px-2 py-1.5 bg-dark-600 border border-primary-500 rounded text-white text-sm focus:outline-none" />
              <div className="flex gap-3 mt-1 text-xs"><button type="submit" disabled={pending || !editText.trim()} className="text-primary-300 disabled:opacity-40">Lưu</button><button type="button" disabled={pending} onClick={() => setEditingId(null)} className="text-dark-200">Hủy</button></div>
            </form> : <p className="text-dark-100 break-words" title={formatTime(msg.timestamp)}>{msg.text}{msg.editedAt && <span className="text-dark-300 text-[10px] ml-1">(đã sửa)</span>}</p>}
            {msg.attachment && <button type="button" data-chat-media onClick={() => {
              if (isLongPressRef.current) { isLongPressRef.current = false; return; }
              setViewer({ ...msg.attachment, messageId: msg.id });
            }}
              aria-label={msg.attachment.type.startsWith('video/') ? 'Phóng to video' : 'Phóng to ảnh'}
              className="relative block mt-1 mb-1 max-w-full overflow-hidden rounded-lg border border-dark-400 bg-dark-900 focus-visible:outline-primary-400">
              {msg.attachment.type.startsWith('video/') ? <>
                <video src={msg.attachment.url} muted playsInline preload="metadata" className="h-24 max-w-full w-32 object-contain pointer-events-none" />
                <span className="absolute inset-0 flex items-center justify-center"><span className="rounded-full bg-black/65 p-3 text-white"><Play size={22} /></span></span>
                <span className="absolute bottom-1 right-2 text-xs text-white bg-black/65 rounded px-1">Video</span>
              </> : <img src={msg.attachment.url} alt="Ảnh trong tin nhắn" loading="lazy" className="h-24 max-w-full w-32 object-contain" />}
            </button>}
            {!!msg.hearts?.length && <button type="button" disabled={pending} onClick={() => actOnMessage('heart', { messageId: msg.id, liked: !liked })}
              aria-label={`${msg.hearts.length} tim${liked ? ', có bạn' : ''}`} aria-pressed={liked}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 mt-1 text-xs rounded border ${liked ? 'border-red-400/60 text-red-400 bg-red-400/10' : 'border-dark-400 text-dark-200'}`}><Heart size={12} fill={liked ? 'currentColor' : 'none'} />{msg.hearts.length}</button>}
          </div>
          );
        })}
      </div>

      {/* Input */}
      <div className="h-5 flex-shrink-0 px-3 text-xs text-dark-200 truncate" role="status" aria-live="polite">
        {typingUsers.length > 0 && `${[...new Set(typingUsers.map(user => user.username))].slice(0, 2).join(', ')}${typingUsers.length > 2 ? ` và ${typingUsers.length - 2} người khác` : ''} đang nhập...`}
      </div>
      <form onSubmit={handleSubmit} className="p-3 flex-shrink-0" onPaste={event => {
        const image = Array.from(event.clipboardData.items).find(item => item.kind === 'file' && item.type.startsWith('image/'));
        if (image) { event.preventDefault(); selectFile(image.getAsFile()); }
      }}>
        {actionError && <p role="alert" className="text-red-400 text-xs mb-2">{actionError}</p>}
        {outbox[0]?.error && <div role="alert" className="mb-2 rounded-lg border border-red-400/40 p-2 text-xs">
          <p className="text-red-400">{outbox[0].error}</p>
          <p className="text-dark-100 break-words line-clamp-2 mt-1">{outbox[0].text}</p>
          <div className="flex gap-3 mt-2">
            <button type="button" className="text-primary-300" onClick={() => setOutbox(current => current.map((item, index) => index === 0 ? { ...item, error: null } : item))}>Gửi lại</button>
            <button type="button" className="text-dark-200" onClick={() => setOutbox(current => current.slice(1))}>Bỏ tin này</button>
          </div>
        </div>}
        {replyTo && <div className="flex items-center gap-2 mb-2 border-l-2 border-primary-400 bg-dark-600 rounded-r px-2 py-1.5">
          <div className="min-w-0 flex-1 text-xs">
            <p className="text-primary-300">Đang trả lời {replyTo.username}</p>
            <p className="text-dark-200 truncate">{replyTo.text || (replyTo.attachment?.type.startsWith('video/') ? 'Video' : 'Ảnh')}</p>
          </div>
          <button type="button" disabled={sending} onClick={() => { setReplyTo(null); requestIdRef.current = null; }} aria-label="Hủy trả lời" title="Hủy trả lời" className="p-1 text-dark-200 hover:text-white"><X size={15} /></button>
        </div>}
        {attachment && <div className="relative mb-2 w-fit max-w-full rounded-lg border border-dark-400 bg-dark-900 p-2 pr-9">
          {attachment.file.type.startsWith('video/')
            ? <video src={attachment.url} muted playsInline preload="metadata" className="max-h-24 max-w-full rounded" />
            : <img src={attachment.url} alt="Ảnh chưa gửi" className="max-h-24 max-w-full rounded" />}
          <p className="text-xs text-dark-200 mt-1 max-w-48 truncate">{attachment.file.name}</p>
          <button type="button" disabled={sending} onClick={removeAttachment} aria-label="Bỏ tệp đính kèm" title="Bỏ tệp" className="absolute top-1 right-1 rounded-full bg-dark-600 p-1 text-white hover:bg-red-600 disabled:opacity-40"><X size={16} /></button>
        </div>}
        {sending && attachment && <p role="status" className="text-xs text-primary-300 mb-2">{!attachment.uploadedId ? `Đang tải tệp… ${uploadProgress}%` : 'Đang gửi…'}</p>}
        <div className="flex gap-2">
          <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm" className="hidden" onChange={event => { selectFile(event.target.files?.[0]); event.target.value = ''; }} />
          <button type="button" disabled={sending} onClick={() => fileInputRef.current?.click()} aria-label="Thêm ảnh hoặc video" title="Thêm ảnh hoặc video (tối đa 20 MB)" className="shrink-0 p-2 rounded-lg text-dark-200 hover:bg-dark-500 hover:text-white disabled:opacity-40"><Plus size={20} /></button>
          <input
            ref={inputRef}
            type="text"
            value={text}
            readOnly={sending}
            onChange={(e) => { setText(e.target.value); notifyTyping(e.target.value); requestIdRef.current = null; }}
            onBlur={stopTyping}
            className="flex-1 min-w-0 px-3 py-2 bg-dark-600 border border-dark-400 rounded-lg text-white placeholder-dark-300 focus:outline-none focus:border-primary-500 text-sm transition"
            placeholder="Nhập tin nhắn..."
            maxLength={500}
          />
          <button
            type="submit"
            disabled={sending || (attachment && outbox.length > 0) || (!text.trim() && !attachment)}
            aria-label="Gửi tin nhắn"
            className="p-2 bg-primary-600 hover:bg-primary-700 disabled:bg-dark-500 disabled:cursor-not-allowed text-white rounded-lg transition"
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </div>
      </form>
      {selectedProfile && <MemberProfileCard {...selectedProfile} roomId={roomId} onClose={() => setSelectedProfile(null)} />}
      {viewer && createPortal(<dialog ref={dialogRef} aria-label="Xem ảnh hoặc video" onCancel={() => setViewer(null)} onClose={() => setViewer(null)}
        onClick={event => { if (event.target === event.currentTarget) setViewer(null); }}
        className="fixed inset-0 m-auto w-[94vw] h-[90dvh] max-w-[1280px] max-h-[90dvh] overflow-hidden rounded-xl border border-dark-400 bg-dark-900 p-3 pt-12 shadow-2xl backdrop:bg-black/80">
        <button type="button" autoFocus onClick={() => setViewer(null)} aria-label="Đóng ảnh hoặc video" className="absolute right-2 top-2 rounded-full bg-dark-600 p-1.5 text-white hover:bg-dark-500"><X size={22} /></button>
        {viewer.type.startsWith('video/')
          ? <video src={viewer.url} controls autoPlay playsInline className="w-full h-full object-contain rounded-lg" />
          : <img src={viewer.url} alt="Ảnh phóng to" className="w-full h-full object-contain rounded-lg" />}
      </dialog>, document.body)}
    </div>
  );
}
