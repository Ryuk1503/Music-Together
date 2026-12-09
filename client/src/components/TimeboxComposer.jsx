import { useEffect, useRef, useState } from 'react';
import api from '../api';

const minimumDate = () => {
  const date = new Date(Math.ceil((Date.now() + 14 * 86400000) / 60000) * 60000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function TimeboxComposer({ action, username, onClose, onSent }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState('');
  const [recipients, setRecipients] = useState([]);
  const [recipient, setRecipient] = useState(null);
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [sender, setSender] = useState(username || '');
  const [deliverAt, setDeliverAt] = useState(minimumDate);
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    if (recipient || query.trim().length < 2) { setRecipients([]); setSearching(false); return; }
    const controller = new AbortController();
    setSearching(true); setSearchError('');
    const timer = setTimeout(() => {
      api.get('/shop/recipients', { params: { q: query.trim() }, signal: controller.signal })
        .then(({ data }) => setRecipients(data.recipients))
        .catch(() => { if (!controller.signal.aborted) setSearchError('Chưa tìm được người nhận. Hãy thử lại.'); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, recipient]);
  async function submit(event) {
    event.preventDefault();
    if (!recipient || !deliverAt) return;
    const result = await action.perform('/shop/use', {
      itemId: 'timebox', recipientId: recipient.id, title, content, sender,
      deliverAt: new Date(deliverAt).toISOString(),
    });
    if (result) onSent(result);
  }
  const inputStyle = 'mt-2 w-full rounded-lg border border-dark-500 bg-dark-900 px-3 py-2 text-white outline-none focus:border-primary-400';
  return <dialog ref={dialog} onCancel={event => { if (action.busy) event.preventDefault(); else onClose(); }}
    className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-dark-500 bg-dark-800 p-5 sm:p-6 text-dark-100 backdrop:bg-black/70">
    <form onSubmit={submit}>
      <h3 className="text-lg font-semibold text-white">Viết thư · Hộp thời gian</h3>
      <p className="mt-2 text-sm text-dark-200">Một lá thư dành riêng cho một người, được mở vào ngày bạn hẹn.</p>
      <fieldset disabled={action.busy}>
        <label htmlFor="timebox-recipient" className="mt-4 block text-sm">Người nhận</label>
        <input id="timebox-recipient" value={query} onChange={event => { setQuery(event.target.value); setRecipient(null); }}
          autoComplete="off" placeholder="Tìm bằng ID hoặc tên hiển thị" className={inputStyle} maxLength={100} />
        {searching && <p className="mt-2 text-xs text-dark-300">Đang tìm…</p>}
        {searchError && <p role="alert" className="mt-2 text-xs text-red-400">{searchError}</p>}
        {!recipient && recipients.length > 0 && <ul className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-dark-500">
          {recipients.map(person => <li key={person.id}><button type="button" onClick={() => { setRecipient(person); setQuery(`${person.display_name} (${person.public_id})`); }}
            className="w-full px-3 py-2 text-left text-sm hover:bg-dark-600">
            {person.display_name} <span className="text-dark-300">· {person.public_id}</span>
          </button></li>)}
        </ul>}
        {!recipient && !searching && !searchError && query.trim().length >= 2 && !recipients.length && <p className="mt-2 text-xs text-dark-300">Không tìm thấy người nhận.</p>}
        {recipient && <p className="mt-2 text-xs text-green-400">Đã chọn: {recipient.display_name} · {recipient.public_id}</p>}
        <label htmlFor="timebox-title" className="mt-4 block text-sm">Tiêu đề</label>
        <input id="timebox-title" value={title} onChange={event => setTitle(event.target.value)} required maxLength={200} className={inputStyle} />
        <label htmlFor="timebox-content" className="mt-4 block text-sm">Nội dung thư</label>
        <textarea id="timebox-content" value={content} onChange={event => setContent(event.target.value)} required maxLength={5000} rows={6} className={inputStyle} />
        <label htmlFor="timebox-sender" className="mt-4 block text-sm">Ký tên</label>
        <input id="timebox-sender" value={sender} onChange={event => setSender(event.target.value)} maxLength={100} className={inputStyle} />
        <label htmlFor="timebox-date" className="mt-4 block text-sm">Ngày và giờ nhận</label>
        <input id="timebox-date" type="datetime-local" value={deliverAt} min={minimumDate()} onChange={event => setDeliverAt(event.target.value)} required className={`${inputStyle} [color-scheme:dark]`} />
        <p className="mt-2 text-xs leading-relaxed text-dark-200">Ít nhất 14 ngày kể từ lúc cất thư. Giờ hiển thị theo thiết bị của bạn. Thư lưu ngày viết và chỉ người nhận đã chọn được đọc khi đến hạn.</p>
        <p className="mt-3 text-xs text-dark-300">Cất thư thành công sẽ dùng 1 Hộp thời gian. Thư đã cất không thể sửa hoặc thu hồi.</p>
      </fieldset>
      {action.error && <p role="alert" className="mt-3 text-sm text-red-400">{action.error}</p>}
      <div className="mt-5 flex justify-end gap-3">
        <button type="button" disabled={action.busy} onClick={onClose} className="rounded-lg bg-dark-600 px-4 py-2 text-sm disabled:opacity-50">Hủy</button>
        <button disabled={action.busy || !recipient || !title.trim() || !content.trim()} className="rounded-lg bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50">{action.busy ? 'Đang cất thư…' : 'Cất thư'}</button>
      </div>
    </form>
  </dialog>;
}
