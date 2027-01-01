import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  dialog,
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  Menu,
  type MenuItemConstructorOptions,
  nativeImage,
  Notification,
  screen,
  session,
  type Session,
  shell,
  systemPreferences,
  Tray,
  type WebContents,
} from 'electron';
import {
  isOnServer,
  isViewer,
  isWebLink,
  leavesViewer,
  linkForWorkspace,
  serverOrigin,
  viewerKey,
  workspaceFromLink,
} from './addresses';
import {
  type DesktopEntry,
  type NativeRequest,
  type NativeTicket,
  readDesktops,
  readNativeRequest,
  readTicket,
  type ScreenChange,
} from './bridge';
import type { ConnectError, LocalSetting, LocalState } from './local';
import { macMenu } from './mac-menu';
import { NativeDesktops } from './native';
import { describeScreens, middlesOf, screensAt } from './screens';
import { SettingsStore, type WindowPlace } from './settings';
import { pickLanguage, stringsFor } from './strings';
import { Updates } from './updates';
import { APP_ID, type ScreenPoint } from './window-settings';

const MAC = process.platform === 'darwin';
const GROUND = '#160f24';
const TICKET_TIMEOUT_MS = 20_000;
/** What the server's own pages may use. Everything else is refused. */
const GRANTED = new Set([
  'automatic-fullscreen',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'keyboardLock',
  'notifications',
  'pointerLock',
  'screen-wake-lock',
  'speaker-selection',
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void start();
}

async function start(): Promise<void> {
  if (!MAC) {
    app.setAppUserModelId(APP_ID);
    // None of the usual menu shortcuts: they would take keys away from the desktop.
    Menu.setApplicationMenu(null);
  }

  let portal: BrowserWindow | null = null;
  let settingsWindow: BrowserWindow | null = null;
  let tray: Tray | null = null;
  let native: NativeDesktops | null = null;
  let quitting = false;
  let pendingLaunch: string | null = workspaceFromArgs(process.argv);
  let launchReady = false;
  const viewers = new Map<string, BrowserWindow>();

  app.on('second-instance', (_e, argv) => {
    const id = workspaceFromArgs(argv);
    if (id) launch(id);
    else showPortal();
  });
  // A Mac hands over links this way, also the one it started the app for.
  app.on('open-url', (e, url) => {
    e.preventDefault();
    const id = workspaceFromLink(url);
    if (!id) return;
    if (portal) launch(id);
    else pendingLaunch = id;
  });
  app.on('window-all-closed', () => {
    if (!tray && !MAC) app.quit();
  });
  app.on('before-quit', () => {
    quitting = true;
    native?.closeAll();
  });

  await app.whenReady();
  if (app.isPackaged) app.setAsDefaultProtocolClient('asha');

  const store = new SettingsStore(path.join(app.getPath('userData'), 'settings.json'));
  const language = pickLanguage(app.getPreferredSystemLanguages());
  const updates = new Updates(() => notifyUpdate());
  const strings = stringsFor(language, MAC, updates.automatic);
  const ses = session.fromPartition('persist:asha');
  // A Mac takes the icon of windows and messages from the app itself.
  const icon = MAC ? undefined : nativeImage.createFromPath(path.join(__dirname, 'icon.ico'));
  const atLogin = MAC ? app.getLoginItemSettings().wasOpenedAtLogin : process.argv.includes('--hidden');

  guardSession(ses);
  registerIpc();
  buildMenus();
  native = nativeFor(store.get().server);
  createPortal(!atLogin);
  if (MAC) {
    app.on('activate', (_e, hasVisibleWindows) => {
      if (!hasVisibleWindows) showPortal();
    });
  }
  updates.start();

  // ── Windows ──────────────────────────────────────────────────────────────

  function webPreferences(origin: string | null): BrowserWindowConstructorOptions['webPreferences'] {
    return {
      session: ses,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      additionalArguments: [
        `--asha-origin=${origin ?? ''}`,
        `--asha-version=${app.getVersion()}`,
        `--asha-system-keys=${store.get().systemKeys ? '1' : '0'}`,
      ],
    };
  }

  function createPortal(show: boolean): void {
    const { server, portal: place } = store.get();
    launchReady = false;
    const win = new BrowserWindow({
      ...placeOnScreen(place, 1280, 860),
      minWidth: 420,
      minHeight: 520,
      show: false,
      title: 'ASHA',
      icon,
      backgroundColor: GROUND,
      webPreferences: { ...webPreferences(server), backgroundThrottling: false },
    });
    portal = win;
    if (show) win.once('ready-to-show', () => reveal(win, place));
    remember(win, 'portal');
    // The page names itself after the route it is on; the taskbar needs no more.
    win.on('close', (e) => {
      // On a Mac an app outlives its windows, and the Dock brings this one back.
      if (quitting || (!MAC && (!store.get().tray || !tray))) return;
      e.preventDefault();
      if (MAC && win.isFullScreen()) {
        // Hidden right away, it would leave an empty black screen behind.
        win.once('leave-full-screen', () => win.hide());
        win.setFullScreen(false);
        return;
      }
      win.hide();
      if (!MAC && !store.get().trayExplained) {
        store.update({ trayExplained: true });
        tray?.displayBalloon({ title: 'ASHA', content: strings.trayNote, icon });
      }
    });
    win.on('closed', () => {
      if (portal === win) portal = null;
    });
    guardContents(win.webContents, server);
    // On a Mac the menu has them.
    if (!MAC) addBrowserKeys(win.webContents);
    if (server) loadServer(win, `${server}/`);
    else void win.loadFile(path.join(__dirname, 'app.html'), { hash: 'setup' });
  }

  function showPortal(): void {
    if (!portal) createPortal(true);
    else {
      if (portal.isMinimized()) portal.restore();
      portal.show();
      portal.focus();
    }
  }

  function openViewer(url: string, origin: string): void {
    const key = viewerKey(url);
    const open = viewers.get(key);
    if (open) {
      if (open.isMinimized()) open.restore();
      open.focus();
      return;
    }
    const win = new BrowserWindow({ ...viewerOptions(origin) });
    win.once('ready-to-show', () => reveal(win, store.get().viewer));
    adoptViewer(win, origin);
    loadServer(win, url);
  }

  function viewerOptions(origin: string): BrowserWindowConstructorOptions {
    return {
      ...placeOnScreen(store.get().viewer, 1440, 900, viewers.size * 28),
      minWidth: 480,
      minHeight: 360,
      show: false,
      title: 'ASHA',
      icon,
      backgroundColor: GROUND,
      webPreferences: { ...webPreferences(origin), backgroundThrottling: false },
    };
  }

  /** Everything a desktop window needs, whether we opened it or the page did. */
  function adoptViewer(win: BrowserWindow, origin: string): void {
    const contents = win.webContents;
    let key: string | null = null;
    remember(win, 'viewer');
    guardContents(contents, origin);
    if (MAC) keepMacKeys(win);
    const moved = (url: string) => {
      if (isOnServer(url, origin) && isViewer(url)) {
        const next = viewerKey(url);
        const other = viewers.get(next);
        if (other && other !== win && !other.isDestroyed()) {
          // The page has opened a desktop that is already on screen.
          other.focus();
          win.destroy();
          return;
        }
        if (key) viewers.delete(key);
        key = next;
        viewers.set(key, win);
      } else if (leavesViewer(url, origin)) {
        // "Back" and "End" lead to the portal, and that has a window already.
        win.close();
        showPortal();
      }
    };
    contents.on('did-navigate', (_e, url) => moved(url));
    contents.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (isMainFrame) moved(url);
    });
    win.on('closed', () => {
      if (key && viewers.get(key) === win) viewers.delete(key);
    });
  }

  function loadServer(win: BrowserWindow, url: string): void {
    const contents = win.webContents;
    contents.on('did-fail-load', (_e, code, _text, failed, isMainFrame) => {
      // -3 is a load we replaced ourselves.
      if (!isMainFrame || code === -3 || failed.startsWith('file:')) return;
      void win.loadFile(path.join(__dirname, 'app.html'), { hash: 'offline', query: { to: failed } });
    });
    contents.on('render-process-gone', (_e, details) => {
      if (details.reason !== 'clean-exit') void win.loadURL(url);
    });
    void win.loadURL(url).catch(() => undefined);
  }

  function reveal(win: BrowserWindow, place: WindowPlace): void {
    if (place.maximized) win.maximize();
    win.show();
  }

  function placeOnScreen(place: WindowPlace, width: number, height: number, shift = 0): Partial<Electron.Rectangle> {
    const { x, y } = place;
    const known = x !== undefined && y !== undefined;
    const area = (known ? screen.getDisplayNearestPoint({ x, y }) : screen.getPrimaryDisplay()).workArea;
    const size = {
      width: Math.min(place.width ?? width, area.width),
      height: Math.min(place.height ?? height, area.height),
    };
    if (!known) return size;
    // The monitor it was on may have been unplugged since.
    return {
      ...size,
      x: Math.min(Math.max(x + shift, area.x), area.x + area.width - size.width),
      y: Math.min(Math.max(y + shift, area.y), area.y + area.height - size.height),
    };
  }

  function remember(win: BrowserWindow, key: 'portal' | 'viewer'): void {
    win.on('close', () => {
      if (win.isFullScreen() || win.isMinimized()) return;
      store.update({ [key]: { ...win.getNormalBounds(), maximized: win.isMaximized() } });
    });
  }

  // ── What pages may do ────────────────────────────────────────────────────

  function guardContents(contents: WebContents, origin: string | null): void {
    contents.setWindowOpenHandler(({ url }) => {
      if (origin && (url === '' || url === 'about:blank')) {
        // The launcher opens an empty window first and fills in the desktop once
        // it has started.
        return { action: 'allow', overrideBrowserWindowOptions: viewerOptions(origin) };
      }
      if (origin && isOnServer(url, origin)) {
        if (isViewer(url)) openViewer(url, origin);
        else if (portal) {
          loadPortalPath(url);
          showPortal();
        }
      } else if (isWebLink(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('did-create-window', (win) => {
      if (!origin) return;
      win.once('ready-to-show', () => reveal(win, store.get().viewer));
      adoptViewer(win, origin);
    });
    contents.on('will-navigate', (e) => {
      if (!e.isMainFrame || e.url.startsWith('file:')) return;
      const from = contents.getURL();
      // On a company's sign-in page every step is its own business.
      if (origin && from && !isOnServer(from, origin) && isWebLink(from)) return;
      if (origin && isOnServer(e.url, origin)) return;
      e.preventDefault();
      if (isWebLink(e.url)) void shell.openExternal(e.url);
    });
    contents.on('will-redirect', (e) => {
      if (e.isMainFrame && !isWebLink(e.url)) e.preventDefault();
    });
    contents.on('will-attach-webview', (e) => e.preventDefault());
    // A page that asks "really leave?" would otherwise keep its window for good.
    contents.on('will-prevent-unload', (e) => e.preventDefault());
    contents.on('context-menu', (_e, p) => {
      if (!p.isEditable && !p.selectionText) return;
      Menu.buildFromTemplate([
        ...(p.isEditable ? [{ role: 'cut' as const, enabled: p.editFlags.canCut }] : []),
        { role: 'copy', enabled: p.editFlags.canCopy },
        ...(p.isEditable ? [{ role: 'paste' as const, enabled: p.editFlags.canPaste }] : []),
      ]).popup();
    });
  }

  function loadPortalPath(url: string): void {
    void portal?.loadURL(url).catch(() => undefined);
  }

  /** Reload, zoom and back, in the main window only: elsewhere they belong to the desktop. */
  function addBrowserKeys(contents: WebContents): void {
    contents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return;
      const key = input.key.toLowerCase();
      if (key === 'f5' || (input.control && !input.alt && key === 'r')) contents.reload();
      else if (input.alt && key === 'arrowleft') contents.navigationHistory.goBack();
      else if (input.alt && key === 'arrowright') contents.navigationHistory.goForward();
      else if (input.control && !input.alt && (key === '+' || key === '=')) contents.zoomLevel += 0.5;
      else if (input.control && !input.alt && key === '-') contents.zoomLevel -= 0.5;
      else if (input.control && !input.alt && key === '0') contents.zoomLevel = 0;
      else return;
      e.preventDefault();
    });
  }

  /**
   * A desktop takes every shortcut it is given, ⌘ as Ctrl. These stay with the Mac,
   * or there would be no way out of a desktop by keyboard.
   */
  function keepMacKeys(win: BrowserWindow): void {
    win.webContents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown' || !input.meta) return;
      // Under a Persian or Cyrillic layout the letter is another one, the key is not.
      const key = (/^[a-z]$/i.test(input.key) ? input.key : input.code.replace('Key', '')).toLowerCase();
      if (key === 'q') app.quit();
      else if (key === 'h') app.hide();
      else if (key === 'm') win.minimize();
      else if (key === 'f' && input.control) win.setFullScreen(!win.isFullScreen());
      else return;
      e.preventDefault();
    });
  }

  function guardSession(s: Session): void {
    const fromServer = (url: string | undefined) => {
      const { server } = store.get();
      return Boolean(server && url && isOnServer(url, server));
    };
    s.setPermissionCheckHandler((_c, permission, origin) => {
      if (!fromServer(origin)) return false;
      return permission === 'media' ? store.get().microphone : GRANTED.has(permission);
    });
    s.setPermissionRequestHandler((contents, permission, done, details) => {
      if (!fromServer(details.requestingUrl)) return done(false);
      if (permission !== 'media') return done(GRANTED.has(permission));
      const types = ('mediaTypes' in details ? details.mediaTypes : undefined) ?? [];
      if (types.includes('video')) return done(false);
      if (store.get().microphone) return done(true);
      void askForMicrophone(BrowserWindow.fromWebContents(contents)).then(done);
    });
    s.on('will-download', (_e, item) => {
      item.once('done', (_done, state) => {
        if (state !== 'completed') return;
        const file = item.getSavePath();
        const note = new Notification({ title: strings.downloaded, body: path.basename(file), icon });
        note.on('click', () => shell.showItemInFolder(file));
        note.show();
      });
    });
  }

  async function askForMicrophone(win: BrowserWindow | null): Promise<boolean> {
    if (MAC) {
      const status = systemPreferences.getMediaAccessStatus('microphone');
      if (status === 'denied' || status === 'restricted') return false;
      if (status === 'not-determined') {
        // macOS puts the same question itself, and once is enough.
        const allowed = await systemPreferences.askForMediaAccess('microphone');
        if (allowed) store.update({ microphone: true });
        return allowed;
      }
    }
    const question = {
      type: 'question' as const,
      message: strings.microphone,
      detail: strings.microphoneDetail,
      buttons: [strings.allow, strings.deny],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const { response } = win ? await dialog.showMessageBox(win, question) : await dialog.showMessageBox(question);
    if (response === 0) store.update({ microphone: true });
    return response === 0;
  }

  // ── Requests from pages ──────────────────────────────────────────────────

  function fromPortal(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
    const { server } = store.get();
    const frame = e.senderFrame;
    return Boolean(server && frame && frame === e.sender.mainFrame && isOnServer(frame.url, server));
  }

  function fromLocalPage(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
    const frame = e.senderFrame;
    return Boolean(frame && frame === e.sender.mainFrame && frame.url.startsWith('file:'));
  }

  function registerIpc(): void {
    ipcMain.handle('native:open', async (e, value: unknown) => {
      const request = fromPortal(e) ? readNativeRequest(value) : null;
      if (!request || !native) throw new Error('Request refused');
      const screens = middlesOf(request.screens, screen.getAllDisplays(), toPixels);
      await native.show(request, screens, store.get(), strings, language === 'fa');
    });
    ipcMain.handle('screens', (e) => {
      if (!fromPortal(e)) throw new Error('Request refused');
      return describeScreens(screen.getAllDisplays(), screen.getPrimaryDisplay().id);
    });
    ipcMain.on('desktops', (e, value: unknown) => {
      if (!fromPortal(e)) return;
      const desktops = readDesktops(value);
      if (JSON.stringify(desktops) === JSON.stringify(store.get().desktops)) return;
      store.update({ desktops });
      buildMenus();
    });
    ipcMain.on('launch:ready', (e) => {
      if (!fromPortal(e) || e.sender !== portal?.webContents) return;
      launchReady = true;
      if (pendingLaunch) launch(pendingLaunch);
    });

    ipcMain.handle('local:state', (e): LocalState => {
      if (!fromLocalPage(e)) throw new Error('Request refused');
      const { server, tray: inTray, systemKeys } = store.get();
      return {
        strings,
        language,
        version: app.getVersion(),
        server,
        managed: store.policyServer !== null,
        settings: { autostart: autostart(), tray: inTray, systemKeys },
        updateReady: updates.ready,
      };
    });
    ipcMain.handle('local:connect', async (e, address: unknown): Promise<ConnectError | null> => {
      if (!fromLocalPage(e) || store.policyServer) throw new Error('Request refused');
      return connect(String(address), BrowserWindow.fromWebContents(e.sender));
    });
    ipcMain.handle('local:set', (e, key: LocalSetting, value: unknown) => {
      if (!fromLocalPage(e) || typeof value !== 'boolean') throw new Error('Request refused');
      if (key === 'autostart') app.setLoginItemSettings({ openAtLogin: value, ...(MAC ? {} : { args: ['--hidden'] }) });
      else if (key === 'tray' || key === 'systemKeys') store.update({ [key]: value });
      if (key === 'tray') buildTray();
    });
    ipcMain.on('local:retry', (e) => {
      if (!fromLocalPage(e)) return;
      const { server } = store.get();
      const to = new URL(e.senderFrame?.url ?? '').searchParams.get('to');
      if (server) void e.sender.loadURL(to && isOnServer(to, server) ? to : `${server}/`).catch(() => undefined);
    });
    ipcMain.on('local:settings', (e) => {
      if (fromLocalPage(e)) openSettings();
    });
    ipcMain.handle('local:update', (e) => {
      if (!fromLocalPage(e)) throw new Error('Request refused');
      return updates.check();
    });
    ipcMain.on('local:restart', (e) => {
      if (fromLocalPage(e)) restartForUpdate();
    });
  }

  /**
   * Only the page that is signed in can get a ticket, so it is asked for each one.
   * Null when the desktop is gone and asking again is pointless.
   */
  function askForTicket(sessionId: string): Promise<NativeTicket | null> {
    return new Promise((resolve, reject) => {
      const contents = portal?.webContents;
      if (!contents || !launchReady) return reject(new Error('Not signed in'));
      const reply = `ticket:${randomUUID()}`;
      const finish = (settle: () => void) => {
        clearTimeout(timer);
        ipcMain.removeAllListeners(reply);
        settle();
      };
      const timer = setTimeout(() => finish(() => reject(new Error('No ticket in time'))), TICKET_TIMEOUT_MS);
      ipcMain.on(reply, (e, answer: { ok?: boolean; value?: unknown; reason?: unknown } | null) => {
        if (e.sender !== contents || !fromPortal(e)) return;
        const over = answer?.ok === true && answer.value === null;
        const ticket = answer?.ok ? readTicket(answer.value) : null;
        finish(() => (ticket || over ? resolve(ticket) : reject(new Error(String(answer?.reason ?? 'No ticket')))));
      });
      contents.send('ticket:request', reply, sessionId);
    });
  }

  function toPixels(point: ScreenPoint): ScreenPoint {
    return screen.dipToScreenPoint(point);
  }

  /** The page remembers which screens a desktop fills, so it has to hear about other ones. */
  function tellScreens({ sessionId, desktopId }: NativeRequest, points: ScreenPoint[]): void {
    if (!portal || !launchReady) return;
    const change: ScreenChange = { sessionId, desktopId, screens: screensAt(points, screen.getAllDisplays(), toPixels) };
    portal.webContents.send('screens:changed', change);
  }

  /** Windows' own Remote Desktop client; there is none to embed on a Mac. */
  function nativeFor(server: string | null): NativeDesktops | null {
    return server && !MAC ? new NativeDesktops(server, ses, askForTicket, tellScreens) : null;
  }

  // ── Server ───────────────────────────────────────────────────────────────

  async function connect(address: string, win: BrowserWindow | null): Promise<ConnectError | null> {
    const origin = serverOrigin(address);
    if (!origin) return 'addressInvalid';
    const before = store.get().server;
    if (origin !== before) {
      const problem = await probe(origin);
      if (problem) return problem;
      if (before && win) {
        const { response } = await dialog.showMessageBox(win, {
          type: 'question',
          message: strings.changeServerConfirm,
          detail: strings.changeServerDetail,
          buttons: [strings.changeServerYes, strings.cancel],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        });
        if (response !== 0) return null;
      }
      native?.closeAll();
      for (const viewer of [...viewers.values()]) viewer.destroy();
      store.update({ server: origin, desktops: [], microphone: false });
      native = nativeFor(origin);
      buildMenus();
    }
    // The bridge of a window belongs to the server it was made for.
    const old = portal;
    portal = null;
    createPortal(true);
    old?.destroy();
    settingsWindow?.close();
    return null;
  }

  async function probe(origin: string): Promise<ConnectError | null> {
    try {
      const res = await ses.fetch(`${origin}/api/v1/health/live`, {
        signal: AbortSignal.timeout(10_000),
        credentials: 'omit',
        cache: 'no-store',
      });
      const body = (await res.json().catch(() => null)) as { service?: unknown } | null;
      return res.ok && body?.service === 'asha-api' ? null : 'notAsha';
    } catch (e) {
      return /ERR_CERT/.test(String(e)) ? 'untrusted' : 'unreachable';
    }
  }

  // ── Around the windows ───────────────────────────────────────────────────

  function launch(id: string): void {
    showPortal();
    if (launchReady && portal) {
      pendingLaunch = null;
      portal.webContents.send('launch', id);
    } else pendingLaunch = id;
  }

  function openSettings(): void {
    if (settingsWindow) {
      settingsWindow.focus();
      return;
    }
    const win = new BrowserWindow({
      width: 560,
      height: 680,
      resizable: false,
      maximizable: false,
      show: false,
      title: strings.settings,
      icon,
      backgroundColor: GROUND,
      webPreferences: webPreferences(null),
    });
    settingsWindow = win;
    guardContents(win.webContents, null);
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => {
      settingsWindow = null;
    });
    void win.loadFile(path.join(__dirname, 'app.html'), { hash: 'settings' });
  }

  /** Every place outside the windows that lists the desktops. */
  function buildMenus(): void {
    buildTray();
    if (MAC) {
      app.dock?.setMenu(Menu.buildFromTemplate(desktopItems()));
      Menu.setApplicationMenu(macMenu(language, strings, desktopItems(), openSettings));
    } else buildJumpList();
  }

  function desktopItems(): MenuItemConstructorOptions[] {
    const { desktops, server } = store.get();
    const entries = (list: DesktopEntry[]) =>
      list.map((d) => ({ label: d.name.replace(/&/g, '&&'), click: () => launch(d.id) }));
    return [
      { label: strings.open, click: showPortal },
      ...(server && desktops.length > 0
        ? [
            { type: 'separator' as const },
            ...entries(desktops.slice(0, 8)),
            ...(desktops.length > 8 ? [{ label: strings.desktops, submenu: entries(desktops.slice(8)) }] : []),
          ]
        : []),
    ];
  }

  function buildTray(): void {
    if (MAC && !store.get().tray) {
      tray?.destroy();
      tray = null;
      return;
    }
    if (!tray) {
      tray = new Tray(icon ?? path.join(__dirname, 'trayTemplate.png'));
      tray.setToolTip('ASHA');
      if (!MAC) {
        tray.on('click', showPortal);
        tray.on('balloon-click', showPortal);
      }
    }
    tray.setContextMenu(
      Menu.buildFromTemplate([
        ...desktopItems(),
        { type: 'separator' },
        { label: strings.settings, click: openSettings },
        { label: strings.quit, click: () => app.quit() },
      ]),
    );
  }

  /** The desktops on a right click of the taskbar button. */
  function buildJumpList(): void {
    if (!app.isPackaged) return;
    const { desktops, server } = store.get();
    app.setJumpList(
      server && desktops.length > 0
        ? [
            {
              type: 'custom',
              name: strings.desktops,
              items: desktops.slice(0, 10).map((d) => ({
                type: 'task' as const,
                title: d.name,
                description: d.name,
                program: process.execPath,
                args: linkForWorkspace(d.id),
                iconPath: process.execPath,
                iconIndex: 0,
              })),
            },
          ]
        : null,
    );
  }

  function autostart(): boolean {
    return app.getLoginItemSettings(MAC ? undefined : { args: ['--hidden'] }).openAtLogin;
  }

  function notifyUpdate(): void {
    const note = new Notification({ title: strings.updateReady, body: strings.updateReadyDetail, icon });
    note.on('click', openSettings);
    note.show();
  }

  function restartForUpdate(): void {
    quitting = updates.automatic;
    updates.install();
  }
}

function workspaceFromArgs(argv: readonly string[]): string | null {
  for (const arg of argv) {
    const id = workspaceFromLink(arg);
    if (id) return id;
  }
  return null;
}
