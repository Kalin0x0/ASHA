import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import type { Rectangle } from 'electron';
import { serverOrigin } from './addresses';
import { type DesktopEntry, readDesktops } from './bridge';
import { APP_ID } from './window-settings';

export interface WindowPlace extends Partial<Rectangle> {
  maximized?: boolean;
}

export interface Settings {
  server: string | null;
  /** Give the desktop the Windows key and Alt+Tab, or Esc on a Mac, while it fills the screen. */
  systemKeys: boolean;
  /** Closing the main window leaves ASHA in the notification area. On a Mac: show the menu bar icon. */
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
    const provided = process.platform === 'darwin' ? fromPreferences : fromRegistry;
    const policy = provided.policy();
    this.policyServer = policy ? serverOrigin(policy) : null;
    if (this.policyServer) this.current.server = this.policyServer;
    else if (!this.current.server) {
      const preset = provided.preset();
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

/** The address from outside the app: set by an administrator, or only suggested. */
const fromRegistry = {
  policy: () =>
    registryValue('HKLM\\Software\\Policies\\ASHA', 'Server') ??
    registryValue('HKCU\\Software\\Policies\\ASHA', 'Server'),
  // Left by the installer when it was given an address.
  preset: () => registryValue('HKCU\\Software\\ASHA', 'Server') ?? registryValue('HKLM\\Software\\ASHA', 'Server'),
};

const fromPreferences = {
  // Where a configuration profile from the device management ends up.
  policy: () =>
    preference(`/Library/Managed Preferences/${userInfo().username}/${APP_ID}`, 'Server') ??
    preference(`/Library/Managed Preferences/${APP_ID}`, 'Server'),
  preset: () => preference(APP_ID, 'Server') ?? preference(`/Library/Preferences/${APP_ID}`, 'Server'),
};

function preference(domain: string, name: string): string | null {
  try {
    const out = execFileSync('/usr/bin/defaults', ['read', domain, name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    return out.trim() || null;
  } catch {
    return null;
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
