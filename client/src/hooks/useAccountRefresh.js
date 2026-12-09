import { useEffect, useRef } from 'react';

export default function useAccountRefresh(refresh, enabled = true) {
  const callback = useRef(refresh);
  callback.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    const load = () => {
      if (document.visibilityState === 'visible') callback.current();
    };
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    const timer = setInterval(load, 15000);
    return () => {
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', load);
      clearInterval(timer);
    };
  }, [enabled]);
}
