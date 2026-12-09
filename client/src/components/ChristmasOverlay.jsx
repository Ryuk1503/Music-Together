import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'ytm-christmas-off';
const EVENT_NAME = 'ytm:christmas-toggle';
const BULB_COLORS = ['#f6c453', '#e05263', '#49b68b', '#748ffc'];
const BULB_COUNT = 26;

export function isChristmasEnabled() {
  try { return localStorage.getItem(STORAGE_KEY) !== '1'; } catch { return true; }
}

export function setChristmasEnabled(next) {
  try { localStorage.setItem(STORAGE_KEY, next ? '0' : '1'); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: next }));
}

export default function ChristmasOverlay() {
  const [enabled, setEnabled] = useState(isChristmasEnabled);
  const canvasRef = useRef(null);

  useEffect(() => {
    const sync = (e) => setEnabled(typeof e?.detail === 'boolean' ? e.detail : isChristmasEnabled());
    window.addEventListener(EVENT_NAME, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = null;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const flakeCount = width < 640 ? 26 : 44;
    const flakes = Array.from({ length: flakeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1.1 + Math.random() * 2.2,
      speedY: 0.35 + Math.random() * 0.75,
      drift: (Math.random() - 0.5) * 0.35,
      phase: Math.random() * Math.PI * 2,
      opacity: 0.2 + Math.random() * 0.45,
    }));

    const draw = (step) => {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        if (step) {
          f.y += f.speedY;
          f.phase += 0.012;
          f.x += f.drift + Math.sin(f.phase) * 0.28;
          if (f.y > height + 6) {
            f.y = -6;
            f.x = Math.random() * width;
          }
          if (f.x < -8) f.x = width + 8;
          else if (f.x > width + 8) f.x = -8;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(235, 244, 255, ${f.opacity})`;
        ctx.fill();
      }
    };

    if (reducedMotion) {
      draw(false);
      window.addEventListener('resize', resize);
      return () => window.removeEventListener('resize', resize);
    }

    const loop = () => {
      if (document.visibilityState === 'visible') draw(true);
      rafId = requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !rafId) {
        rafId = requestAnimationFrame(loop);
      } else if (document.visibilityState !== 'visible' && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    rafId = requestAnimationFrame(loop);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <>
      <div className="christmas-ambient" aria-hidden="true" />
      <div className="christmas-lights" aria-hidden="true">
        {Array.from({ length: BULB_COUNT }, (_, i) => {
          const color = BULB_COLORS[i % BULB_COLORS.length];
          return (
            <span
              key={i}
              className="christmas-bulb"
              style={{
                '--bulb-color': color,
                animationDelay: `${(i % 6) * 0.45}s`,
              }}
            />
          );
        })}
      </div>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-50"
      />
    </>
  );
}
