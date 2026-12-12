import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Dices, Film } from 'lucide-react';
import api from './api';
import { AuthProvider, useAuth } from './context/AuthContext';
import AccountNotice from './components/AccountNotice';
import ProfilePage from './pages/ProfilePage';
import InventoryPage from './pages/InventoryPage';
import ShopPage from './pages/ShopPage';
import ChristmasOverlay from './components/ChristmasOverlay';
import './index.css';
import './together-theme.css';

const base = document.querySelector('meta[name=together-base]').content;
const brand = document.querySelector('meta[name=together-brand]').content;
const companion = {
  name: brand === 'boardgame' ? 'Boardgame Together' : 'Movie Together',
  icon: brand === 'boardgame' ? <Dices size={22} /> : <Film size={22} />,
  home: `${base}/`,
  adminUrl: brand === 'movie' ? `${base}/admin` : undefined,
};
api.defaults.baseURL = `${base}/account-ui/api`;
document.documentElement.dataset.togetherBrand = brand;
document.title = `Together Account · ${companion.name}`;

function AccountPages() {
  const { user, loading } = useAuth();
  useEffect(() => {
    if (!loading && !user) location.replace(companion.home);
  }, [loading, user?.id]);

  if (!user) return <p role="status" className="mx-auto max-w-5xl px-4 py-8">Đang mở Together Account…</p>;
  return <AccountNotice>
    <ChristmasOverlay />
    <Routes>
      <Route path="/profile" element={<ProfilePage companion={companion} />} />
      <Route path="/inventory" element={<InventoryPage companion={companion} />} />
      <Route path="/shop" element={<ShopPage companion={companion} />} />
    </Routes>
  </AccountNotice>;
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter basename={base || '/'}>
    <AuthProvider><AccountPages /></AuthProvider>
  </BrowserRouter>,
);
