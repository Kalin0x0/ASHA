/**
 * What the app offers the ASHA web client, as `window.ashaDesktop`. The web side
 * keeps its own copy in apps/web/src/lib/desktop-app.ts; servers and apps are
 * updated separately, so change this only by adding to it.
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
  /** Stays the same from one session to the next; saved sign-ins are kept by it. */
  desktopId: string;
  name: string;
  /** Who usually signs in there, if ASHA knows. Never a password. */
  user: string;
  /** False when Windows asks for the sign-in on its own screen. */
  nla: boolean;
  options: NativeOptions;
  /** The screens to fill with `multimon`, by `DesktopScreen.id`. None means all of them. */
  screens: string[];
  /** For the first connection. Later ones ask `onTicket`. */
  ticket: string;
  path: string;
}

export interface NativeTicket {
  ticket: string;
  path: string;
}

/** A screen of this computer. Its place and size are in Windows' scaled units. */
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
  /** Like in the request: none means all of them. */
  screens: string[];
}

export interface DesktopEntry {
  id: string;
  name: string;
}

export interface DesktopBridge {
  readonly version: string;
  /** What this app can do, so an older one is not asked for more. */
  readonly features: readonly string[];
  openNative(request: NativeRequest): Promise<void>;
  /** With the feature `screens`. */
  screens(): Promise<DesktopScreen[]>;
  /** With the feature `change-screens`. */
  onScreens(handler: (change: ScreenChange) => void): void;
  /** The handler answers null once the desktop is gone for good; an error means: try again. */
  onTicket(handler: (sessionId: string) => Promise<NativeTicket | null>): void;
  /** The desktops for the tray, the jump list and shortcuts. */
  setDesktops(desktops: DesktopEntry[]): void;
  onLaunch(handler: (workspaceId: string) => void): void;
}

export const FEATURES = ['native-rdp', 'screens', 'change-screens', 'windows', 'quick-launch'] as const;
/** What only Windows' own Remote Desktop client can do. */
export const WINDOWS_ONLY: readonly string[] = ['native-rdp', 'screens', 'change-screens'];

const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,64}$/i.test(v);
const isScreen = (v: unknown): v is string => typeof v === 'string' && /^-?\d{1,20}$/.test(v);
const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length > 0 ? v.replace(/[\r\n\t\0]+/g, ' ').slice(0, max) : null;

/** The page is only as trustworthy as the server it came from, so nothing is taken as is. */
export function readNativeRequest(value: unknown): NativeRequest | null {
  const v = value as Partial<NativeRequest> | null;
  if (!v || typeof v !== 'object') return null;
  const name = text(v.name, 80);
  const ticket = readTicket(v);
  if (!isId(v.sessionId) || !isId(v.desktopId) || !name || !ticket) return null;
  const o = (v.options ?? {}) as Partial<Record<keyof NativeOptions, unknown>>;
  return {
    sessionId: v.sessionId,
    desktopId: v.desktopId,
    name,
    user: text(v.user, 255) ?? '',
    nla: v.nla !== false,
    screens: Array.isArray(v.screens) ? v.screens.filter(isScreen).slice(0, 16) : [],
    ...ticket,
    options: {
      multimon: o.multimon === true,
      clipboard: o.clipboard === true,
      drives: o.drives === true,
      printers: o.printers === true,
      smartcards: o.smartcards === true,
      microphone: o.microphone === true,
    },
  };
}

export function readTicket(value: unknown): NativeTicket | null {
  const v = value as Partial<NativeTicket> | null;
  if (!v || typeof v !== 'object' || typeof v.ticket !== 'string' || typeof v.path !== 'string') return null;
  // A JWT, and nothing that could end a header line.
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(v.ticket)) return null;
  return { ticket: v.ticket, path: v.path };
}

export function readDesktops(value: unknown): DesktopEntry[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: DesktopEntry[] = [];
  for (const item of value.slice(0, 200) as Array<Partial<DesktopEntry> | null>) {
    const name = text(item?.name, 80);
    if (!item || !isId(item.id) || !name || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({ id: item.id, name });
  }
  return out;
}
