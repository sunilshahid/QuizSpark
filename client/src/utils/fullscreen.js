import { useEffect, useState, useCallback } from 'react';

export function useFullscreen() {
  const isSupported =
    typeof document !== 'undefined' &&
    Boolean(
      document.fullscreenEnabled ||
        document.webkitFullscreenEnabled ||
        document.documentElement?.requestFullscreen ||
        document.documentElement?.webkitRequestFullscreen
    );

  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement || document.webkitFullscreenElement)
  );

  useEffect(() => {
    function onChange() {
      setIsFullscreen(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
    }
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      const current = document.fullscreenElement || document.webkitFullscreenElement;
      if (!current) {
        const el = document.documentElement;
        if (el.requestFullscreen) {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      }
    } catch {
      // Ignore browser gesture/policy errors silently
    }
  }, []);

  return { isFullscreen, isSupported, toggleFullscreen };
}

let deferredPromptGlobal = null;
const listeners = new Set();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPromptGlobal = e;
    listeners.forEach((fn) => fn(deferredPromptGlobal));
  });
  window.addEventListener('appinstalled', () => {
    deferredPromptGlobal = null;
    listeners.forEach((fn) => fn(null));
  });
}

export function usePwaInstall() {
  const [promptEvent, setPromptEvent] = useState(() => deferredPromptGlobal);

  useEffect(() => {
    const handler = (ev) => setPromptEvent(ev);
    listeners.add(handler);
    return () => listeners.delete(handler);
  }, []);

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true);

  const promptInstall = useCallback(async () => {
    if (!promptEvent) return false;
    try {
      promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        deferredPromptGlobal = null;
        setPromptEvent(null);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }, [promptEvent]);

  return {
    canInstall: Boolean(promptEvent) && !isStandalone,
    isStandalone,
    promptInstall,
  };
}
