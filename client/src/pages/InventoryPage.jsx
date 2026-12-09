import { useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import SiteHeader from '../components/SiteHeader';
import ItemBrowser, { MUSIC_TCG_DEMO_ENABLED } from '../components/ItemBrowser';
import TimeboxComposer from '../components/TimeboxComposer';
import { useShopData, useShopAction } from '../hooks/useShop';

const RARITIES = [
  { id: 'ultra_rare', label: 'Ultra Rare', symbol: '★★', color: '#E3B84E' },
  { id: 'super_rare', label: 'Super Rare', symbol: '★', color: '#3B82F6' },
  { id: 'rare', label: 'Rare', symbol: '◆', color: '#55B982' },
  { id: 'common', label: 'Common', symbol: '●', color: '#A0A0A0' },
];

export default function InventoryPage({ companion }) {
  const { user, updateUser } = useAuth();
  const { data, error, reload } = useShopData('/shop/inventory');
  const action = useShopAction();
  const dialog = useRef(null);
  const [newId, setNewId] = useState('');
  const [message, setMessage] = useState('');
  const [writingLetter, setWritingLetter] = useState(false);
  const [tab, setTab] = useState('items');
  const [rarity, setRarity] = useState('all');
  const [sort, setSort] = useState('rarity-desc');
  const cards = MUSIC_TCG_DEMO_ENABLED ? (data?.cards || [])
    .filter(card => rarity === 'all' || card.rarity === rarity)
    .sort((a, b) => {
      const byCode = a.code.localeCompare(b.code, 'en', { numeric: true });
      if (sort === 'code') return byCode;
      if (sort === 'name') return a.name.localeCompare(b.name, 'vi') || byCode;
      const byRarity = RARITIES.findIndex(item => item.id === a.rarity) - RARITIES.findIndex(item => item.id === b.rarity);
      return (sort === 'rarity-asc' ? -byRarity : byRarity) || byCode;
    })
    .map(card => {
      const level = RARITIES.find(item => item.id === card.rarity);
      return { ...card, rarityLabel: level?.label, raritySymbol: level?.symbol, rarityColor: level?.color };
    }) : [];
  async function equipBadge(item) {
    const result = await action.perform('/shop/use', { itemId: item.id, equipped: !item.equipped });
    if (result) {
      updateUser(current => ({ ...current, equippedBadge: result.equippedBadge }));
      setMessage(item.equipped ? 'Đã tháo huy hiệu.' : `Đã trang bị ${item.name}.`); reload();
    }
  }
  async function useCard(event) {
    event.preventDefault();
    const result = await action.perform('/shop/use', { itemId: 'id-change-card', newId });
    if (result) {
      updateUser(current => ({ ...current, publicId: result.publicId }));
      dialog.current.close(); setMessage(`Đã đổi ID thành ${result.publicId}.`); reload();
    }
  }
  return <div className="min-h-screen bg-dark-900 text-dark-100">
    <SiteHeader companion={companion} />
    <main className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-2xl font-bold text-white">Túi đồ</h2>
      </div>
      {MUSIC_TCG_DEMO_ENABLED && <div role="tablist" aria-label="Túi đồ và thẻ bài" className="mt-6 flex gap-2 border-b border-dark-500">
        {[['items', 'Túi đồ'], ['cards', 'Thẻ bài']].map(([id, label]) => <button key={id} type="button" role="tab" id={`inventory-tab-${id}`} aria-controls={`inventory-panel-${id}`} aria-selected={tab === id}
          onClick={() => setTab(id)} className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${tab === id ? 'border-primary-400 text-primary-300' : 'border-transparent text-dark-200 hover:text-white'}`}>{label}</button>)}
      </div>}
      {message && <p role="status" className="mt-5 text-sm text-green-400">{message}</p>}
      {action.error && <p role="alert" className="mt-5 text-sm text-red-400">{action.error}</p>}
      {error && <p role="alert" className="mt-5 text-sm text-red-400">{error} <button onClick={reload} className="underline">Thử lại</button></p>}
      {!data && !error && <p className="mt-8 text-sm text-dark-200">Đang tải túi đồ…</p>}
      {data && <section role={MUSIC_TCG_DEMO_ENABLED ? 'tabpanel' : undefined} id={MUSIC_TCG_DEMO_ENABLED ? `inventory-panel-${tab}` : undefined} aria-labelledby={MUSIC_TCG_DEMO_ENABLED ? `inventory-tab-${tab}` : undefined}>
        {MUSIC_TCG_DEMO_ENABLED && tab === 'cards' ? <>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-dark-100" htmlFor="card-rarity">Độ hiếm
              <select id="card-rarity" value={rarity} onChange={event => setRarity(event.target.value)} className="rounded-lg border border-dark-500 bg-dark-800 px-3 py-2 text-white outline-none focus:border-primary-400">
                <option value="all">Tất cả</option>
                {RARITIES.map(level => <option key={level.id} value={level.id}>{level.label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-dark-100" htmlFor="card-sort">Sắp xếp
              <select id="card-sort" value={sort} onChange={event => setSort(event.target.value)} className="rounded-lg border border-dark-500 bg-dark-800 px-3 py-2 text-white outline-none focus:border-primary-400">
                <option value="rarity-desc">Độ hiếm giảm dần</option>
                <option value="rarity-asc">Độ hiếm tăng dần</option>
                <option value="code">Mã thẻ</option>
                <option value="name">Tên A–Z</option>
              </select>
            </label>
          </div>
          <ItemBrowser key="cards" items={cards} inventory cards />
        </> : <ItemBrowser key="items" items={data.items} inventory busy={action.busy} onAction={item => {
        action.clearError();
        if (item.type === 'badge') equipBadge(item);
        else if (item.id === 'timebox') setWritingLetter(true);
        else { setNewId(''); dialog.current.showModal(); }
      }} />}
      </section>}
    </main>
    {writingLetter && <TimeboxComposer action={action} username={user?.username} onClose={() => setWritingLetter(false)} onSent={result => {
      setWritingLetter(false); reload();
      setMessage(`Đã cất thư cho ${result.recipientName}. Ngày viết: ${new Date(result.writtenAt).toLocaleString('vi-VN')}. Thư sẽ đến vào ${new Date(result.deliverAt).toLocaleString('vi-VN')}.`);
    }} />}
    <dialog ref={dialog} onCancel={event => { if (action.busy) event.preventDefault(); }} className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-dark-500 bg-dark-800 p-6 text-dark-100 backdrop:bg-black/70">
      <form onSubmit={useCard}>
        <h3 className="text-center text-lg font-semibold text-white">Đổi ID</h3>
        <p className="mt-3 break-all text-sm text-dark-200">ID hiện tại: {data?.publicId}</p>
        <label className="mt-4 block text-sm" htmlFor="new-public-id">ID mới</label>
        <input id="new-public-id" value={newId} onChange={event => setNewId(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} required minLength={3} maxLength={24} disabled={action.busy}
          className="mt-2 w-full rounded-lg border border-dark-500 bg-dark-900 px-3 py-2 text-white outline-none focus:border-primary-400" />
        <p className="mt-2 text-xs leading-relaxed text-dark-200">3–24 ký tự: chữ không dấu, số, dấu - hoặc _. Đổi thành công sẽ dùng 1 thẻ. Tên đăng nhập giữ nguyên.</p>
        {action.error && <p role="alert" className="mt-3 text-sm text-red-400">{action.error}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" disabled={action.busy} onClick={() => dialog.current.close()} className="rounded-lg bg-dark-600 px-4 py-2 text-sm disabled:opacity-50">Hủy</button>
          <button disabled={action.busy} className="rounded-lg bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50">{action.busy ? 'Đang đổi…' : 'Đổi ID'}</button>
        </div>
      </form>
    </dialog>
  </div>;
}
