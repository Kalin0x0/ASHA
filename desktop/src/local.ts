import type { Language, Strings } from './strings';

/** What the app's own pages (setup, settings, no connection) can ask for. */
export interface LocalState {
  strings: Strings;
  language: Language;
  version: string;
  server: string | null;
  managed: boolean;
  settings: Record<LocalSetting, boolean>;
  updateReady: boolean;
}

export type LocalSetting = 'autostart' | 'tray' | 'systemKeys';

export type ConnectError = 'addressInvalid' | 'unreachable' | 'untrusted' | 'notAsha';
export type UpdateState = 'upToDate' | 'updateLoading' | 'updateReady' | 'updateFailed';

export interface LocalBridge {
  state(): Promise<LocalState>;
  /** Null when it worked; the window then moves on by itself. */
  connect(address: string): Promise<ConnectError | null>;
  set(key: LocalSetting, value: boolean): Promise<void>;
  retry(): void;
  openSettings(): void;
  checkForUpdates(): Promise<UpdateState>;
  restart(): void;
}
