import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateState } from './local';

const EVERY_MS = 6 * 60 * 60 * 1000;

/** New versions come from the project's GitHub releases and install on quit. */
export class Updates {
  ready = false;

  constructor(private readonly onReady: () => void) {}

  start(): void {
    if (!app.isPackaged) return;
    autoUpdater.on('update-downloaded', () => {
      if (this.ready) return;
      this.ready = true;
      this.onReady();
    });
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
      return found?.isUpdateAvailable ? 'updateLoading' : 'upToDate';
    } catch {
      return 'updateFailed';
    }
  }

  install(): void {
    if (this.ready) autoUpdater.quitAndInstall();
  }
}
