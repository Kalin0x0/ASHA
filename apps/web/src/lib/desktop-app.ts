'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useSyncExternalStore } from 'react';

/**
 * What the ASHA app offers the pages it shows, as `window.ashaDesktop`. The
 * app has its own copy in desktop/src/bridge.ts. The two are updated separately,
 * so a page may meet an older app: ask `features` before using anything new.
 */
export interface NativeOptions {
  multimon: boolean;
  clipboard: boolean;
  drives: boolean;
  printers: boolean;
  smartcards: boolean;
  microphone: boolean;
}

export interface NativeRequest {
  sessionId: string;
  /** The workspace. Windows keeps saved sign-ins by it. */
  desktopId: string;
  name: string;
  user: string;
  nla: boolean;
  options: NativeOptions;
  ticket: string;
  path: string;
}

export interface DesktopBridge {
  readonly version: string;
  readonly features: readonly string[];
  openNative(request: NativeRequest): Promise<void>;
  /** Answer null once the desktop is gone for good. After an error the app tries again. */
  onTicket(handler: (sessionId: string) => Promise<{ ticket: string; path: string } | null>): void;
  setDesktops(desktops: Array<{ id: string; name: string }>): void;
  onLaunch(handler: (workspaceId: string) => void): void;
}

declare global {
  interface Window {
    ashaDesktop?: DesktopBridge;
  }
}

/** Where the installers of the current version live. */
export const WINDOWS_APP_URL = 'https://github.com/Kalin0x0/ASHA/releases/latest/download/ASHA-Setup.exe';
export const MAC_APP_URL = 'https://github.com/Kalin0x0/ASHA/releases/latest/download/ASHA.dmg';

export function desktopApp(): DesktopBridge | null {
  return typeof window === 'undefined' ? null : (window.ashaDesktop ?? null);
}

const never = () => () => undefined;

/** The app around this page, or null in a browser and while rendering on the server. */
export function useDesktopApp(): DesktopBridge | null {
  return useSyncExternalStore(never, desktopApp, () => null);
}

/** Open a viewer page: in a window of its own inside the app, in place elsewhere. */
export function useOpenDesktop(): (path: string) => void {
  const router = useRouter();
  return useCallback(
    (path) => {
      if (desktopApp()) window.open(path, '_blank', 'noopener');
      else router.push(path);
    },
    [router],
  );
}

// ── The last choice per desktop ──────────────────────────────────────────────

export interface LaunchChoice {
  mode: 'web' | 'native';
  options: NativeOptions;
}

export const DEFAULT_NATIVE_OPTIONS: NativeOptions = {
  multimon: false,
  clipboard: true,
  // Off as in Windows itself: a desktop should not see every disk unasked.
  drives: false,
  printers: true,
  smartcards: false,
  microphone: false,
};

const CHOICES_KEY = 'asha-desktop-launch';

export function parseChoices(text: string | null): Record<string, LaunchChoice> {
  const out: Record<string, LaunchChoice> = {};
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? '{}');
  } catch {
    return out;
  }
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, value] of Object.entries(raw as Record<string, Partial<LaunchChoice> | null>)) {
    if (value?.mode !== 'web' && value?.mode !== 'native') continue;
    const options = { ...DEFAULT_NATIVE_OPTIONS };
    for (const key of Object.keys(options) as Array<keyof NativeOptions>) {
      const on = value.options?.[key];
      if (typeof on === 'boolean') options[key] = on;
    }
    out[id] = { mode: value.mode, options };
  }
  return out;
}

export function rememberedChoice(workspaceId: string): LaunchChoice | null {
  try {
    return parseChoices(localStorage.getItem(CHOICES_KEY))[workspaceId] ?? null;
  } catch {
    return null;
  }
}

export function rememberChoice(workspaceId: string, choice: LaunchChoice): void {
  try {
    const all = parseChoices(localStorage.getItem(CHOICES_KEY));
    localStorage.setItem(CHOICES_KEY, JSON.stringify({ ...all, [workspaceId]: choice }));
  } catch {
    /* a full or blocked storage only costs the shortcut */
  }
}
