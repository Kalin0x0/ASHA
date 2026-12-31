import { contextBridge, ipcRenderer } from 'electron';
import { type DesktopBridge, FEATURES, type ScreenChange, WINDOWS_ONLY } from './bridge';
import type { LocalBridge, LocalState } from './local';

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? '';

/**
 * A window shows the ASHA server's pages, the app's own, and during single
 * sign-on a company's sign-in page. Each gets its own bridge; the last gets none.
 */
if (process.isMainFrame) {
  if (window.location.protocol === 'file:') exposeLocal();
  else if (window.location.origin === arg('asha-origin')) exposeDesktop();
}

function exposeLocal(): void {
  const bridge: LocalBridge = {
    state: () => ipcRenderer.invoke('local:state') as Promise<LocalState>,
    connect: (address) => ipcRenderer.invoke('local:connect', address) as ReturnType<LocalBridge['connect']>,
    set: (key, value) => ipcRenderer.invoke('local:set', key, value) as Promise<void>,
    retry: () => ipcRenderer.send('local:retry'),
    openSettings: () => ipcRenderer.send('local:settings'),
    checkForUpdates: () => ipcRenderer.invoke('local:update') as ReturnType<LocalBridge['checkForUpdates']>,
    restart: () => ipcRenderer.send('local:restart'),
  };
  contextBridge.exposeInMainWorld('ashaLocal', bridge);
}

function exposeDesktop(): void {
  let ticket: ((sessionId: string) => Promise<unknown>) | undefined;
  let launch: ((workspaceId: string) => void) | undefined;
  let changed: ((change: ScreenChange) => void) | undefined;

  ipcRenderer.on('ticket:request', (_e, reply: string, sessionId: string) => {
    void (async () => {
      try {
        if (!ticket) throw new Error('Not signed in');
        ipcRenderer.send(reply, { ok: true, value: await ticket(sessionId) });
      } catch (e) {
        ipcRenderer.send(reply, { ok: false, reason: e instanceof Error ? e.message : String(e) });
      }
    })();
  });
  ipcRenderer.on('launch', (_e, workspaceId: string) => launch?.(workspaceId));
  ipcRenderer.on('screens:changed', (_e, change: ScreenChange) => changed?.(change));

  const bridge: DesktopBridge = {
    version: arg('asha-version'),
    features: process.platform === 'win32' ? FEATURES : FEATURES.filter((f) => !WINDOWS_ONLY.includes(f)),
    openNative: (request) => ipcRenderer.invoke('native:open', request) as Promise<void>,
    screens: () => ipcRenderer.invoke('screens') as ReturnType<DesktopBridge['screens']>,
    onScreens: (handler) => {
      changed = handler;
    },
    onTicket: (handler) => {
      ticket = handler;
    },
    setDesktops: (desktops) => ipcRenderer.send('desktops', desktops),
    onLaunch: (handler) => {
      launch = handler;
      // A link may have started the app; it waits until somebody can act on it.
      ipcRenderer.send('launch:ready');
    },
  };
  contextBridge.exposeInMainWorld('ashaDesktop', bridge);

  // In full screen the desktop gets the keys Windows would otherwise take for
  // itself: the Windows key, Alt+Tab, Ctrl+Esc. On a Mac that is only Esc.
  // Holding Esc still gets out.
  if (arg('asha-system-keys') === '1') {
    const keyboard = (navigator as Navigator & { keyboard?: { lock(): Promise<void>; unlock(): void } }).keyboard;
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) void keyboard?.lock().catch(() => undefined);
      else keyboard?.unlock();
    });
  }
}
