import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Rectangle } from 'electron';
import { serverOrigin } from './addresses';
import { type DesktopEntry, readDesktops } from './bridge';

export interface WindowPlace extends Partial<Rectangle> {
  maximized?: boolean;
}

export interface Settings {
  server: string | null;
  /** Give the desktop the Windows key and Alt+Tab while it fills the screen. */
  systemKeys: boolean;
  /** Closing the main window leaves ASHA in the notification area. */
  tray: boolean;
  trayExplained: boolean;
  microphone: boolean;
  portal: WindowPlace;
  viewer: WindowPlace;
  /** Shown in the tray before the portal has loaded. */
  desktops: DesktopEntry[];
}

const DEFAULTS: Settings = {
  server: null,
  systemKeys: true,
  tray: true,
  trayExplained: false,
  microphone: false,
  portal: {},
  viewer: {},
  desktops: [],
};

/** Read defensively: people edit this file, and disks fill up while it is written. */
export function parseSettings(text: string): Settings {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { ...DEFAULTS };
  }
  if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
  const flag = (key: 'systemKeys' | 'tray' | 'trayExplained' | 'microphone') =>
    typeof raw[key] === 'boolean' ? raw[key] : DEFAULTS[key];
  return {
    server: typeof raw.server === 'string' ? serverOrigin(raw.server) : null,
    systemKeys: flag('systemKeys'),
    tray: flag('tray'),
    trayExplained: flag('trayExplained'),
    microphone: flag('microphone'),
    portal: place(raw.portal),
    viewer: place(raw.viewer),
    desktops: readDesktops(raw.desktops),
  };
}

function place(value: unknown): WindowPlace {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const out: WindowPlace = {};
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (Number.isInteger(v[key])) out[key] = v[key] as number;
  }
  if (v.maximized === true) out.maximized = true;
  return out;
}

export class SettingsStore {
  private current: Settings;
  /** Set by an administrator; then the address is not for the user to change. */
  readonly policyServer: string | null;

  constructor(private readonly file: string) {
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      /* first start */
    }
    this.current = parseSettings(text);
    const policy =
      registryValue('HKLM\\Software\\Policies\\ASHA', 'Server') ??
      registryValue('HKCU\\Software\\Policies\\ASHA', 'Server');
    this.policyServer = policy ? serverOrigin(policy) : null;
    if (this.policyServer) this.current.server = this.policyServer;
    else if (!this.current.server) {
      // Left by the installer when it was given an address.
      const preset = registryValue('HKCU\\Software\\ASHA', 'Server') ?? registryValue('HKLM\\Software\\ASHA', 'Server');
      this.current.server = preset ? serverOrigin(preset) : null;
    }
  }

  get(): Readonly<Settings> {
    return this.current;
  }

  update(change: Partial<Settings>): void {
    this.current = { ...this.current, ...change };
    if (this.policyServer) this.current.server = this.policyServer;
    try {
      writeFileSync(`${this.file}.new`, JSON.stringify(this.current, null, 2));
      renameSync(`${this.file}.new`, this.file);
    } catch (e) {
      console.error('settings not saved:', (e as Error).message);
    }
  }
}

function registryValue(key: string, name: string): string | null {
  try {
    const out = execFileSync('reg.exe', ['query', key, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    return /\sREG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(out)?.[1] ?? null;
  } catch {
    return null;
  }
}
