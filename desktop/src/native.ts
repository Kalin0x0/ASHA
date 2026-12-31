import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { app, net, type Session } from 'electron';
import { tunnelUrl } from './addresses';
import type { NativeRequest, NativeTicket } from './bridge';
import { readScreenPoints } from './screens';
import type { Settings } from './settings';
import type { Strings } from './strings';
import { loopbackFor, openTunnel, type Socket, type Tunnel } from './tunnel';
import { type ScreenPoint, windowSettings } from './window-settings';

interface Open {
  child: ChildProcess;
  tunnel: Tunnel;
}

/** The desktops that are open in Windows' own Remote Desktop client. */
export class NativeDesktops {
  private readonly open = new Map<string, Open>();

  constructor(
    private readonly origin: string,
    private readonly session: Session,
    private readonly nextTicket: (sessionId: string) => Promise<NativeTicket | null>,
    private readonly onScreens: (request: NativeRequest, points: ScreenPoint[]) => void,
  ) {}

  async show(request: NativeRequest, screens: ScreenPoint[], settings: Settings, strings: Strings, rtl: boolean): Promise<void> {
    const running = this.open.get(request.sessionId);
    if (running) {
      running.child.stdin?.write('focus\n');
      return;
    }

    let first: NativeTicket | null = { ticket: request.ticket, path: request.path };
    const host = loopbackFor(`${this.origin} ${request.desktopId}`);
    const tunnel = await openTunnel({
      host,
      ticket: async () => {
        const next = first ?? (await this.nextTicket(request.sessionId));
        first = null;
        if (!next) return null;
        const url = tunnelUrl(this.origin, next.path);
        if (!url) throw new Error('The server sent an address that leads nowhere');
        return { ticket: next.ticket, url };
      },
      dial: (url, headers) => new net.WebSocket(url, { headers, session: this.session }) as unknown as Socket,
      onOver: () => this.open.get(request.sessionId)?.child.stdin?.write('over\n'),
      onError: (reason) => console.warn(`desktop ${request.sessionId}: ${reason}`),
    });

    const child = spawn(helperPath(), [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: false });
    this.open.set(request.sessionId, { child, tunnel });
    const gone = () => {
      tunnel.close();
      if (this.open.get(request.sessionId)?.child === child) this.open.delete(request.sessionId);
    };
    child.on('exit', gone);
    child.stdin.on('error', () => undefined);
    createInterface({ input: child.stdout }).on('line', (line) => {
      console.info(`desktop ${request.sessionId}: ${line}`);
      const points = readScreenPoints(line);
      if (points) this.onScreens(request, points);
    });

    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', (e) => {
        gone();
        reject(e);
      });
    });
    child.stdin.write(windowSettings(request, { host, port: tunnel.port, screens }, settings, strings, rtl));
  }

  closeAll(): void {
    // The end of its input tells a window that the app is gone.
    for (const { child } of this.open.values()) child.stdin?.end();
  }
}

function helperPath(): string {
  const dir = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'dist');
  return path.join(dir, 'native', 'AshaDesktop.exe');
}
