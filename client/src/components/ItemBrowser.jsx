import { useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import IdCardArtwork from './IdCardArtwork';
import timebox from '../assets/images/items/timebox.png';
import BadgeIcon from './BadgeIcon';

export const MUSIC_TCG_DEMO_ENABLED = false;

const catalogueOrigin = document.querySelector('meta[name=together-brand]') ? 'https://musictogether.alwaysdata.net' : '';
const artworkURL = source => source?.startsWith('/cards/') ? catalogueOrigin + source : source;

function CardRarity({ item }) {
  return <span className="music-card-rarity-code" aria-hidden="true">
    <span>{item.code}</span>
    <img src={artworkURL('/cards/rarity-super-rare.png')} alt="" draggable={false} />
  </span>;
}

function CardName({ item }) {
  return <span className="music-card-original-label" aria-hidden="true">
    <span className="music-card-original-name">{item.name}</span>
  </span>;
}

export function ItemArtwork({ item, className, showBack = false }) {
  if (MUSIC_TCG_DEMO_ENABLED && item.type === 'music-card' && !showBack && ['tcg-im1-b006-truant-fu', 'tcg-im1-b007', 'tcg-im1-s001'].includes(item.id)) return <span className={`${className} flex items-center justify-center`}>
    <span className="music-card-art">
      <img src={artworkURL(item.front)} alt={`${item.name} — mặt trước`} draggable={false} />
    </span>
  </span>;
  if (MUSIC_TCG_DEMO_ENABLED && item.type === 'music-card' && !showBack && ['tcg-im1-b005', 'tcg-im1-b006'].includes(item.id)) return <span className={`${className} flex items-center justify-center`}>
    <span className="music-card-art music-card-original-frame" role="img" aria-label={`${item.name} — mặt trước`}>
      <img src={artworkURL('/cards/im1-b001-the-cassette-front-v1.png')} alt="" className="cassette-front" draggable={false} />
      <span className="music-card-original-photo">
        <img src={artworkURL(item.front)} alt="" className={item.id === 'tcg-im1-b005' ? 'ciggarats-photo' : 'mck-photo'} draggable={false} />
      </span>
      <CardName item={item} />
      <CardRarity item={item} />
    </span>
  </span>;
  if (MUSIC_TCG_DEMO_ENABLED && item.type === 'music-card') return <span className={`${className} flex items-center justify-center`}>
    <span className={`music-card-art ${showBack ? 'music-card-art-back' : ''}`}>
      <img src={artworkURL(showBack ? item.back : item.front)} alt={`${item.name} — ${showBack ? 'mặt sau' : 'mặt trước'}`} className={showBack ? 'cassette-back' : item.id === 'tcg-im1-b001' ? 'cassette-front' : item.id === 'tcg-im1-b002' ? 'ca-hoi-hoang-front' : item.id === 'tcg-im1-b003' ? 'the-flob-front' : item.id === 'tcg-im1-b004' ? 'the-sans-front' : item.id === 'tcg-im1-b005' ? 'ciggarats-front' : item.id === 'tcg-im1-b006' ? 'mck-front' : ''} draggable={false} />
      {!showBack && item.id !== 'tcg-im1-b003' && <CardName item={item} />}
      {!showBack && item.rarity === 'super_rare' && <CardRarity item={item} />}
    </span>
  </span>;
  if (item.type === 'badge') return <BadgeIcon badge={item.id} className={className} />;
  return item.id === 'timebox' ? <img src={timebox} alt="Hộp thời gian" className={`${className} object-contain`} draggable={false} /> : <IdCardArtwork className={className} />;
}

function CardViewer({ item }) {
  const surface = useRef(null);
  const rotation = useRef({ x: 0, y: 0 });
  const gesture = useRef(null);
  const moved = useRef(false);
  function rotate(x, y) {
    rotation.current = { x, y };
    surface.current.style.transform = `rotateX(${x}deg) rotateY(${y}deg)`;
  }
  function finish(event) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    event.currentTarget.classList.remove('is-dragging');
    rotate(0, Math.round(rotation.current.y / 180) * 180);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  return <div role="group" tabIndex={0} aria-label={`${item.name}: kéo để xoay; phím mũi tên trái hoặc phải để xoay sang mặt khác`} title="Kéo để xoay" className="music-card-viewer"
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      moved.current = false;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, rotation: { ...rotation.current } };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.classList.add('is-dragging');
    }}
    onPointerMove={event => {
      const start = gesture.current;
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.hypot(dx, dy) > 5) moved.current = true;
      if (moved.current) rotate(Math.max(-60, Math.min(60, start.rotation.x - dy * 0.35)), start.rotation.y + dx * 0.6);
    }}
    onPointerUp={finish}
    onPointerCancel={finish}
    onLostPointerCapture={finish}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      rotate(0, Math.round(rotation.current.y / 180) * 180 + (event.key === 'ArrowRight' ? 180 : -180));
    }}>
    <span ref={surface} className="music-card-surface">
      <span aria-hidden="true" className="music-card-core" />
      {['top', 'right', 'bottom', 'left'].map(side => <span key={side} aria-hidden="true" className={`music-card-edge music-card-edge-${side}`} />)}
      <span className="music-card-face"><ItemArtwork item={item} className="h-full w-full" /></span>
      <span className="music-card-face music-card-face-back"><ItemArtwork item={item} showBack className="h-full w-full" /></span>
    </span>
  </div>;
}

export default function ItemBrowser({ items, inventory = false, cards: showCards = false, onAction, busy = false }) {
  const cards = MUSIC_TCG_DEMO_ENABLED && showCards;
  const [selectedId, setSelectedId] = useState(null);
  const selected = items.find(item => item.id === selectedId) || items[0];
  const groups = inventory ? [{ title: '', items }] : [
    { title: 'VẬT PHẨM', items: items.filter(item => item.type !== 'badge') },
    { title: 'HUY HIỆU', items: items.filter(item => item.type === 'badge') },
  ];
  return <div className="mt-6 grid overflow-hidden rounded-xl border border-dark-500 bg-dark-800 md:min-h-[480px] md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
    <section aria-label={cards ? 'Danh sách thẻ bài' : 'Danh sách vật phẩm'} className="min-w-0 p-3 sm:p-4">
      {groups.map(group => <div key={group.title} className={inventory ? '' : 'mb-6 last:mb-0'}>
        {group.title && <h3 className="mb-3 text-xs font-semibold tracking-widest text-dark-200">{group.title}</h3>}
        <div className={`flex content-start gap-2 ${inventory ? 'flex-wrap' : 'overflow-x-auto py-1'}`}>
        {group.items.map(item => <button key={item.id} type="button" title={item.name} aria-label={`Chọn ${item.name}`} aria-pressed={selected?.id === item.id}
          onClick={() => setSelectedId(item.id)} className={`relative flex shrink-0 items-center justify-center rounded-lg border transition ${cards ? 'h-[72px] w-32 sm:h-[84px] sm:w-36' : 'h-16 w-16 sm:h-[72px] sm:w-[72px]'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 ${selected?.id === item.id ? 'border-primary-400 bg-primary-600/15' : 'border-dark-500 bg-dark-900/60 hover:border-dark-300'}`}>
          <ItemArtwork item={item} className={`${cards ? 'h-full w-full p-1' : 'h-14 w-14'} ${!inventory && item.locked ? 'opacity-40 grayscale-[40%]' : ''}`} />
          {!inventory && item.locked && <span className="absolute bottom-0.5 right-0.5 rounded bg-dark-900/90 p-0.5 text-dark-200" aria-label="Chưa mở khóa"><Lock size={12} /></span>}
          {inventory && <span className="absolute bottom-0.5 right-1 rounded bg-dark-900/90 px-1 text-xs text-white">{item.type === 'badge' ? (item.equipped ? '✓' : '') : `×${item.quantity}`}</span>}
        </button>)}
        </div>
      </div>)}
      {!items.length && <p className="py-10 text-center text-sm text-dark-200">{cards ? 'Chưa có thẻ bài trong mục này.' : inventory ? 'Túi đồ đang trống.' : 'Chưa có vật phẩm.'}</p>}
    </section>
    <section aria-label={cards ? 'Chi tiết thẻ bài' : 'Chi tiết vật phẩm'} className="flex min-w-0 flex-col border-t border-dark-500 p-5 sm:p-6 md:border-l md:border-t-0">
      {selected ? <>
        {cards ? <CardViewer key={selected.id} item={selected} /> : <div className="flex aspect-[4/3] w-full items-center justify-center rounded-lg border border-dark-500 bg-dark-900/60">
          <ItemArtwork item={selected} className="h-40 w-40 max-w-[70%]" />
        </div>}
        <div className="py-6">
          <h3 className="text-lg font-semibold text-white">{selected.name}</h3>
          {cards ? <>
            {selected.code && <p className="mt-2 text-sm text-dark-200">{selected.code}</p>}
            <p className="mt-2 flex items-center gap-2 text-sm text-dark-100">{['super_rare', 'rare'].includes(selected.rarity) ? <img src={artworkURL(selected.rarity === 'rare' ? '/cards/rarity-rare.png' : '/cards/rarity-super-rare.png')} alt="" className="h-5 w-5" /> : <span aria-hidden="true" style={{ color: selected.rarityColor }}>{selected.raritySymbol}</span>}{selected.rarityLabel}</p>
          </> : <p className="mt-2 text-sm leading-relaxed text-dark-200">{selected.description}</p>}
          {!inventory && selected.locked && <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-sky-300"><Lock size={13} />Đã nghe {selected.unlockProgress ?? 0}/{selected.unlockTotal ?? 5} bài Easter Egg Giáng Sinh để mở khóa</p>}
          {inventory && <p className="mt-4 text-sm font-semibold text-dark-100">{selected.type === 'badge' ? (selected.equipped ? 'Đang trang bị' : 'Đã sở hữu') : `Đang có: ${selected.quantity}`}</p>}
        </div>
        {!cards && <button type="button" disabled={busy || (!inventory && ((selected.type === 'badge' && selected.owned) || selected.locked))} onClick={() => onAction(selected)} className="mt-auto w-full rounded-lg bg-primary-600 px-4 py-3 text-sm font-semibold text-white hover:bg-primary-500 disabled:opacity-50">
          {inventory ? (selected.type === 'badge' ? (selected.equipped ? 'Tháo huy hiệu' : 'Trang bị') : 'Sử dụng') : selected.type === 'badge' && selected.owned ? 'Đã sở hữu' : selected.locked ? `Chưa mở khóa (${selected.unlockProgress ?? 0}/${selected.unlockTotal ?? 5})` : `♪ ${selected.price} Notes`}
        </button>}
      </> : <div className="flex min-h-48 flex-1 items-center justify-center text-sm text-dark-200">{cards ? 'Chọn thẻ bài để xem chi tiết.' : 'Chọn vật phẩm để xem chi tiết.'}</div>}
    </section>
  </div>;
}
