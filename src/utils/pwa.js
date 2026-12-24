import { useCallback, useEffect, useState } from 'react';

let deferredInstallPrompt = null;
const listeners = new Set();

function notifyListeners() {
  for (const fn of listeners) fn();
}

// Capture beforeinstallprompt early so we never miss it before a page mounts
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    notifyListeners();
  });
}

export function isRunningStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.navigator?.standalone === true
  );
}

export function registerPwaServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // ignore SW registration failure in unsupported/private contexts
    });
  });
}

export function usePwaInstall() {
  const [canPrompt, setCanPrompt] = useState(() => Boolean(deferredInstallPrompt));
  const [isInstalled, setIsInstalled] = useState(() => isRunningStandalone());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const sync = () => {
      setCanPrompt(Boolean(deferredInstallPrompt));
      setIsInstalled(isRunningStandalone());
    };
    listeners.add(sync);

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onModeChange = () => setIsInstalled(isRunningStandalone());
    mq?.addEventListener?.('change', onModeChange);

    sync();
    return () => {
      listeners.delete(sync);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      mq?.removeEventListener?.('change', onModeChange);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredInstallPrompt) return 'manual';
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    notifyListeners();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        setIsInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'manual';
    }
  }, []);

  return { canPrompt, isInstalled, isOnline, promptInstall };
}
