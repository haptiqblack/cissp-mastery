export const CLIENT_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';

export interface AppUpdateState {
  clientBuildId: string;
  serverBuildId: string | null;
  updateAvailable: boolean;
  checking: boolean;
  lastCheckedAt: string | null;
}

type Listener = (state: AppUpdateState) => void;

let currentState: AppUpdateState = {
  clientBuildId: CLIENT_BUILD_ID,
  serverBuildId: null,
  updateAvailable: false,
  checking: false,
  lastCheckedAt: null,
};

const listeners = new Set<Listener>();
let initialized = false;
let lastCheckMs = 0;

function notify() {
  for (const fn of listeners) {
    fn(currentState);
  }
}

export function getAppUpdateState(): AppUpdateState {
  return currentState;
}

export function subscribeAppUpdate(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function checkForAppUpdate(): Promise<AppUpdateState> {
  if (currentState.checking) return currentState;
  lastCheckMs = Date.now();
  currentState = { ...currentState, checking: true };
  notify();

  try {
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      } catch {
        // Ignore on HTTP LAN or unsupported origins
      }
    }

    const res = await fetch(`/api/health?t=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'include',
    });
    if (res.ok) {
      const data = (await res.json()) as { buildId?: string | null };
      const serverBuildId = data.buildId ?? null;
      const updateAvailable = Boolean(
        serverBuildId && CLIENT_BUILD_ID !== 'dev' && serverBuildId !== CLIENT_BUILD_ID,
      );
      currentState = {
        ...currentState,
        serverBuildId,
        updateAvailable,
        lastCheckedAt: new Date().toISOString(),
      };
    }
  } catch {
    // Ignore transient offline / network errors
  } finally {
    currentState = { ...currentState, checking: false };
    notify();
  }

  return currentState;
}

export function initAppUpdateChecker(): void {
  if (initialized) return;
  initialized = true;

  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('_upd')) {
      url.searchParams.delete('_upd');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore
  }

  const maybeCheck = () => {
    if (Date.now() - lastCheckMs >= 30_000) {
      void checkForAppUpdate();
    }
  };

  void checkForAppUpdate();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      maybeCheck();
    }
  });
  window.addEventListener('focus', maybeCheck);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate();
    }
  }, 15 * 60 * 1000);

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) {
        void checkForAppUpdate();
      }
    });
  }
}

export async function applyAppUpdate(): Promise<void> {
  try {
    if ('caches' in window) {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name)));
    }
  } catch {
    // Ignore cache API failures on HTTP origins
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        await reg.unregister();
      }
    }
  } catch {
    // Ignore service worker failures on HTTP origins
  }

  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_upd', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}
