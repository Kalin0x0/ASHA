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
  /** The screens to fill with `multimon`. None means all of them. */
  screens: string[];
  ticket: string;
  path: string;
}

/** A screen of the computer the app runs on. */
export interface DesktopScreen {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
  primary: boolean;
}

/** Other screens were picked in the window of a running desktop. */
export interface ScreenChange {
  sessionId: string;
  desktopId: string;
  /** None means all of them. */
  screens: string[];
}

export interface DesktopBridge {
  readonly version: string;
  readonly features: readonly string[];
  openNative(request: NativeRequest): Promise<void>;
  /** With the feature `screens`. */
  screens?(): Promise<DesktopScreen[]>;
  /** With the feature `change-screens`. */
  onScreens?(handler: (change: ScreenChange) => void): void;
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

export type Platform = 'windows' | 'mac';

/** Where the installers of the current version live. */
export const INSTALLERS: Record<Platform, string> = {
  windows: 'https://github.com/Kalin0x0/ASHA/releases/latest/download/ASHA-Setup.exe',
  mac: 'https://github.com/Kalin0x0/ASHA/releases/latest/download/ASHA.dmg',
};

/** The kind of computer behind a browser, or null where no app exists. */
export function platformOf(userAgent: string, touchPoints: number): Platform | null {
  if (/Windows NT/.test(userAgent)) return 'windows';
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/Macintosh/.test(userAgent) && touchPoints === 0) return 'mac';
  return null;
}

export function desktopApp(): DesktopBridge | null {
  return typeof window === 'undefined' ? null : (window.ashaDesktop ?? null);
}

const never = () => () => undefined;

/** The app around this page, or null in a browser and while rendering on the server. */
export function useDesktopApp(): DesktopBridge | null {
  return useSyncExternalStore(never, desktopApp, () => null);
}

/** The computer this page runs on, or null elsewhere and while rendering on the server. */
export function usePlatform(): Platform | null {
  return useSyncExternalStore(
    never,
    () => platformOf(navigator.userAgent, navigator.maxTouchPoints),
    () => null,
  );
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

// ── Screens ─────────────────────────────────────────────────────────────────

/** The screens to choose from, or none where the app cannot tell. */
export async function listScreens(app: DesktopBridge | null): Promise<DesktopScreen[]> {
  if (!app?.features.includes('screens') || !app.screens) return [];
  return app.screens().catch(() => []);
}

function touch(a: DesktopScreen, b: DesktopScreen): boolean {
  const between = (from: number, size: number, other: number, otherSize: number) =>
    Math.max(from, other) - Math.min(from + size, other + otherSize);
  const x = between(a.x, a.width, b.x, b.width);
  const y = between(a.y, a.height, b.y, b.height);
  // Scaled sizes are rounded, so neighbours may be a pixel or two apart.
  return (x <= 2 && y < 0) || (y <= 2 && x < 0);
}

/** Windows wants one connected area: every screen reached from the first over shared edges. */
export function screensConnected(screens: DesktopScreen[]): boolean {
  const [first, ...rest] = screens;
  if (!first) return false;
  const reached = [first];
  for (const from of reached) {
    for (const s of rest) if (!reached.includes(s) && touch(from, s)) reached.push(s);
  }
  return reached.length === screens.length;
}

/**
 * What to ask the app for, given a choice that may be from another day: none, which
 * means all screens, once the chosen ones are gone or have been moved apart.
 */
export function screensToFill(all: DesktopScreen[], chosen: string[]): string[] {
  const there = all.filter((s) => chosen.includes(s.id));
  return there.length < all.length && screensConnected(there) ? there.map((s) => s.id) : [];
}

// ── The last choice per desktop ──────────────────────────────────────────────

export interface LaunchChoice {
  mode: 'web' | 'native';
  options: NativeOptions;
  /** None means all of them, also those that are connected later. */
  screens: string[];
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
    const screens = Array.isArray(value.screens) ? value.screens.filter((s) => typeof s === 'string') : [];
    out[id] = { mode: value.mode, options, screens };
  }
  return out;
}

function stored(key: string): Record<string, LaunchChoice> {
  try {
    return parseChoices(localStorage.getItem(key));
  } catch {
    return {};
  }
}

function store(key: string, choices: Record<string, LaunchChoice>): void {
  try {
    localStorage.setItem(key, JSON.stringify(choices));
  } catch {
    /* a full or blocked storage only costs the shortcut */
  }
}

export function rememberedChoice(workspaceId: string): LaunchChoice | null {
  return stored(CHOICES_KEY)[workspaceId] ?? null;
}

export function rememberChoice(workspaceId: string, choice: LaunchChoice): void {
  store(CHOICES_KEY, { ...stored(CHOICES_KEY), [workspaceId]: choice });
}

// ── The running desktops ─────────────────────────────────────────────────────

const SESSIONS_KEY = 'asha-desktop-sessions';
/** Ended sessions are never taken out one by one, the oldest just drop off. */
const SESSIONS_KEPT = 20;

/** How this computer opened a running desktop last. Null means in the viewer. */
export function rememberedSession(sessionId: string): LaunchChoice | null {
  return stored(SESSIONS_KEY)[sessionId] ?? null;
}

/** Null once it was opened in the viewer: the last way counts. */
export function rememberSession(sessionId: string, choice: LaunchChoice | null): void {
  const { [sessionId]: last, ...others } = stored(SESSIONS_KEY);
  if (!last && !choice) return;
  const kept = Object.entries(others).slice(-(SESSIONS_KEPT - 1));
  store(SESSIONS_KEY, { ...Object.fromEntries(kept), ...(choice ? { [sessionId]: choice } : {}) });
}

/** The next time, the desktop goes to the screens it was moved to while it ran. */
export function rememberScreens({ sessionId, desktopId, screens }: ScreenChange): void {
  const last = rememberedSession(sessionId) ?? rememberedChoice(desktopId);
  const choice: LaunchChoice = {
    mode: 'native',
    options: { ...(last?.options ?? DEFAULT_NATIVE_OPTIONS), multimon: true },
    screens,
  };
  rememberSession(sessionId, choice);
  rememberChoice(desktopId, choice);
}
