import { Crown } from 'lucide-react';
import snowmanBadge from '../assets/images/items/badge-snowman.png';

export default function BadgeIcon({ badge, isAdmin = false, size = 18, className = '' }) {
  const names = { 'badge-cat': 'Mèo nghe nhạc', 'badge-vinyl': 'Đĩa than', 'badge-whale': 'Cá voi nhỏ', 'badge-moon': 'Trăng khuyết', 'badge-jellyfish': 'Sứa', 'badge-lily': 'Hoa Ly', 'badge-snowman': 'Người tuyết' };
  if (!names[badge]) return isAdmin ? <Crown size={size} aria-label="Quản trị viên" className={`inline-block shrink-0 align-middle text-amber-300 fill-amber-300/20 ${className}`} /> : null;
  if (badge === 'badge-snowman') {
    const hasSizeClass = /\b[wh]-/.test(className);
    return <img
      src={snowmanBadge}
      alt={`Huy hiệu: ${names[badge]}`}
      title={`Huy hiệu: ${names[badge]}`}
      draggable={false}
      style={hasSizeClass ? undefined : { width: size, height: size }}
      className={`inline-block shrink-0 align-middle object-contain ${className}`}
    />;
  }
  return <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={`Huy hiệu: ${names[badge]}`}
    className={`inline-block shrink-0 align-middle ${className}`} fill="none" stroke={{ 'badge-cat': '#F4B942', 'badge-vinyl': '#A7ADB5', 'badge-whale': '#4FA3C7', 'badge-moon': '#F6D365', 'badge-jellyfish': '#B39DDB', 'badge-lily': '#FFF3D9', 'badge-snowman': '#EAF4FF' }[badge]} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" xmlns="http://www.w3.org/2000/svg">
    <title>{`Huy hiệu: ${names[badge]}`}</title>
    {badge === 'badge-cat' && <>
      <path d="M12 25V10l9 6h6l9-6v15m-24 9c3 7 21 7 24 0" />
      <path d="M6 27v-5a18 18 0 0 1 36 0v5" stroke="#5B7DBD" />
      <rect x="4" y="25" width="8" height="11" rx="3" stroke="#5B7DBD" /><rect x="36" y="25" width="8" height="11" rx="3" stroke="#5B7DBD" />
      <path d="M19 28h1m8 0h1" />
    </>}
    {badge === 'badge-vinyl' && <>
      <circle cx="24" cy="24" r="19" />
      <circle cx="24" cy="24" r="5" stroke="#E8664A" />
      <path d="M11 21a14 14 0 0 1 10-10m6 26a14 14 0 0 0 10-10" />
    </>}
    {badge === 'badge-whale' && <>
      <path d="M34 28c0-9-6-14-14-14S5 20 5 28c0 9 8 14 17 14 12 0 19-9 19-17m0 0c-5 0-8-4-8-8 4 0 8 3 8 8Zm0 0c0-5 2-8 5-9" />
      <path d="M14 27h1" />
      <path d="M20 8V4m-5 5-2-3" stroke="#8EDDE5" />
    </>}
    {badge === 'badge-moon' && <>
      <path d="M29 5a19 19 0 1 0 14 27A18 18 0 0 1 29 5Z" />
      <path d="M29 5a18 18 0 0 0 14 27" stroke="#FFF0B3" />
    </>}
    {badge === 'badge-jellyfish' && <>
      <path d="M8 25C8 13 14 6 24 6s16 7 16 19c-4 4-7-3-11 0s-6 3-10 0-7 4-11 0Z" />
      <path d="M14 29c-5 6 5 8 0 14m10-14c-5 6 5 8 0 14m10-14c-5 6 5 8 0 14" stroke="#D9CFF0" />
    </>}
    {badge === 'badge-lily' && <g>
      <path d="M24 29v15" stroke="#78CF94" strokeWidth="3.5" />
      <path d="M23 40C14 41 9 35 8 30c8 0 14 4 15 10Zm2-4c1-7 7-10 15-10-2 7-7 11-15 10Z" fill="#78CF94" stroke="none" />
      <path d="M24 3c-6 6-9 12-7 18C13 16 8 13 3 14c2 10 8 17 21 19 13-2 19-9 21-19-5-1-10 2-14 7 2-6-1-12-7-18Z" fill="#FFF3D9" stroke="none" />
      <path d="M24 27V17" stroke="#78CF94" strokeWidth="3" />
    </g>}
    {badge === 'badge-snowman' && <>
      {/* Branch arms */}
      <path d="M12.5 29.5L7.5 25m2.5 2.3L9.5 23.5" />
      <path d="M35.5 29.5L40.5 25m-2.5 2.3l.5-3.8" />
      {/* Body & head outline */}
      <path d="M16 28.5A12 11.2 0 1 0 32 28.5" />
      <path d="M16.5 24.5a8.5 8 0 0 1-.8-7.5m16.6 0a8.5 8 0 0 1-.8 7.5" />
      {/* Beanie with pom-pom & cuff */}
      <circle cx="21.5" cy="7.5" r="2.6" fill="#74C0FC" stroke="none" />
      <path d="M15.5 14.5c1-4.2 5.2-6 9.5-5.2 3.2.6 5.5 2.6 6.2 5.2" stroke="#74C0FC" />
      <path d="M14 17.5c-.7-1.6.3-3.2 2.4-3.7 5.2-1.2 10.6-1.2 14.4.1 1.8.6 2.5 2.2 1.8 3.6-.5 1-1.6 1.2-2.7.9-4.5-.9-9.5-.8-13.4.5-1.1.3-2-.3-2.5-1.4Z" stroke="#74C0FC" />
      {/* Eyes & carrot nose */}
      <circle cx="21" cy="20.5" r="1.35" fill="#EAF4FF" stroke="none" />
      <circle cx="27" cy="19.8" r="1.35" fill="#EAF4FF" stroke="none" />
      <path d="M23.8 22.3l4.2-.6-3.8 1.9Z" fill="#F59E0B" stroke="#F59E0B" strokeWidth="1.4" />
      {/* Red scarf with hanging tail */}
      <path d="M16.2 26.2c4.5 1.8 11.2 1.8 15.6-.4.9-.4 1.6.4 1.4 1.4-.2 1.1-.9 1.9-1.9 2.3-4.6 1.8-11 1.8-15.4.1-1-.4-1.5-1.3-1.2-2.3.3-.9.9-1.4 1.5-1.1Z" fill="#E05263" stroke="#E05263" strokeWidth="1.2" />
      <path d="M27.8 29.8l.6 7.4 4.2-.5-.8-7.4" fill="#E05263" stroke="#E05263" strokeWidth="1.6" />
      <path d="M28.6 37.2v1.6m1.9-1.8v1.6m1.9-1.8v1.5" stroke="#E05263" strokeWidth="1.6" />
      {/* Blue belly buttons */}
      <circle cx="23.5" cy="34.2" r="1.5" fill="#74C0FC" stroke="none" />
      <circle cx="23.5" cy="38.6" r="1.5" fill="#74C0FC" stroke="none" />
    </>}
  </svg>;
}
