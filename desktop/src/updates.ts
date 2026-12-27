import { app, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateState } from './local';

const EVERY_MS = 6 * 60 * 60 * 1000;
const MAC = process.platform === 'darwin';
const MAC_APP_URL = 'https://github.com/Kalin0x0/ASHA/releases/latest/download/ASHA.dmg';

/**
 * New versions come from the project's GitHub releases. On Windows they install on
 * quit. macOS lets an app replace itself only when it is signed with an Apple
 * developer certificate, which ASHA is not: there the user is told, and downloads it.
 */
export class Updates {
  /** Downloaded on Windows, available on a Mac. */
  ready = false;

  constructor(private readonly onReady: () => void) {}

  start(): void {
    if (!app.isPackaged) return;
    const ready = () => {
      if (this.ready) return;
      this.ready = true;
      this.onReady();
    };
    autoUpdater.autoDownload = !MAC;
    if (MAC) autoUpdater.on('update-available', ready);
    else autoUpdater.on('update-downloaded', ready);
    autoUpdater.on('error', (e) => console.warn('update:', e.message));
    const look = () => void autoUpdater.checkForUpdates().catch(() => undefined);
    setTimeout(look, 30_000);
    setInterval(look, EVERY_MS);
  }

  async check(): Promise<UpdateState> {
    if (this.ready) return 'updateReady';
    if (!app.isPackaged) return 'upToDate';
    try {
      const found = await autoUpdater.checkForUpdates();
      if (!found?.isUpdateAvailable) return 'upToDate';
      return MAC ? 'updateReady' : 'updateLoading';
    } catch {
      return 'updateFailed';
    }
  }

  install(): void {
    if (!this.ready) return;
    if (MAC) void shell.openExternal(MAC_APP_URL);
    else autoUpdater.quitAndInstall();
  }
}
