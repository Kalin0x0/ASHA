import type { NativeRequest } from './bridge';
import type { Settings } from './settings';
import type { Strings } from './strings';

/**
 * Groups all windows under one taskbar button; the installer's shortcut has it too.
 * On a Mac it is the bundle identifier, and the name of the app's preferences.
 */
export const APP_ID = 'com.asha.desktop';

/** What the desktop window is told, one key=value per line, ended by an empty one. */
export function windowSettings(
  request: NativeRequest,
  address: { host: string; port: number },
  settings: Pick<Settings, 'systemKeys'>,
  strings: Strings,
  rtl: boolean,
): string {
  const bit = (on: boolean) => (on ? '1' : '0');
  const values: Record<string, string> = {
    appId: APP_ID,
    host: address.host,
    port: String(address.port),
    title: request.name,
    user: request.user,
    nla: bit(request.nla),
    multimon: bit(request.options.multimon),
    clipboard: bit(request.options.clipboard),
    drives: bit(request.options.drives),
    printers: bit(request.options.printers),
    smartcards: bit(request.options.smartcards),
    microphone: bit(request.options.microphone),
    systemKeys: bit(settings.systemKeys),
    rtl: bit(rtl),
    'text.connecting': strings.nativeConnecting,
    'text.disconnected': strings.nativeDisconnected,
    'text.lost': strings.nativeLost,
    'text.lostDetail': strings.nativeLostDetail,
    'text.over': strings.nativeOver,
    'text.failed': strings.nativeFailed,
    'text.idle': strings.nativeIdle,
    'text.reconnect': strings.nativeReconnect,
    'text.close': strings.close,
  };
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value.replace(/[\r\n]+/g, ' ')}`)
    .join('\n')}\n\n`;
}
