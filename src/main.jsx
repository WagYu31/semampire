import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';
import './styles/semampire-motion.css';
import { registerPwaServiceWorker } from './utils/pwa';

// Auto-recover when a freshly deployed Vercel build invalidates an old lazy-loaded JS/CSS chunk
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'sm_chunk_reload_at';
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < 15000) return;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // ignore
  }
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .finally(() => window.location.reload());
  } else {
    window.location.reload();
  }
});

registerPwaServiceWorker();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
