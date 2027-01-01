import { app, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateState } from './local';

const EVERY_MS = 6 * 60 * 60 * 1000;
const MAC = process.platform === 'darwin';
const MAC_APP_URL = 'https://github.com/Kalin0x0/ASHA/releases/latest/download/ASHA.dmg';

/**
 * New versions come from the project's GitHub releases and install on quit. A Mac
 * app can only be replaced in the Applications folder: started from anywhere else,
 * the disk image above all, it tells the user, who downloads the new version.
 */
export class Updates {
  /** Downloaded, or only available where the app cannot replace itself. */
  ready = false;
  readonly automatic = !MAC || app.isInApplicationsFolder();

  constructor(private readonly onReady: () => void) {}

  start(): void {
    if (!app.isPackaged) return;
    const ready = () => {
      if (this.ready) return;
      this.ready = true;
      this.onReady();
    };
    autoUpdater.autoDownload = this.automatic;
    if (this.automatic) autoUpdater.on('update-downloaded', ready);
    else autoUpdater.on('update-available', ready);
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
      return this.automatic ? 'updateLoading' : 'updateReady';
    } catch {
      return 'updateFailed';
    }
  }

  install(): void {
    if (!this.ready) return;
    if (this.automatic) autoUpdater.quitAndInstall();
    else void shell.openExternal(MAC_APP_URL);
  }
}
