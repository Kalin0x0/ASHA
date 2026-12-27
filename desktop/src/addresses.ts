/** Everything the app decides from an address. Kept free of Electron so it can be tested. */

/**
 * What somebody typed as the server, turned into an origin. Null when it is not
 * one. Plain http is only for a server on this very computer: the sign-in and the
 * desktops would otherwise cross the network readable.
 */
export function serverOrigin(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password || !url.hostname) return null;
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:' && isLoopback(url.hostname)) return url.origin;
  return null;
}

function isLoopback(host: string): boolean {
  return host === 'localhost' || host.endsWith('.localhost') || /^127(\.\d{1,3}){3}$/.test(host) || host === '[::1]';
}

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function isOnServer(url: string, origin: string): boolean {
  return parse(url)?.origin === origin;
}

/** Pages that show a desktop, and therefore get a window of their own. */
const VIEWER = /^\/(connect|session|observe|share|cast)\/[^/]+\/?$/;

export function isViewer(url: string): boolean {
  const u = parse(url);
  return u !== null && VIEWER.test(u.pathname);
}

/** The same desktop opened twice should bring its window forward, not open a second one. */
export function viewerKey(url: string): string {
  const u = parse(url);
  return u ? u.pathname.replace(/\/$/, '') : url;
}

/**
 * Whether a desktop window has arrived somewhere that belongs in the main window:
 * its "back" and "end" buttons lead to the portal. Signing in again stays, since
 * that leads straight back to the desktop.
 */
export function leavesViewer(url: string, origin: string): boolean {
  const u = parse(url);
  if (!u || u.origin !== origin) return false;
  return !VIEWER.test(u.pathname) && !u.pathname.startsWith('/login');
}

/** Links other programs may hand to the browser on the user's behalf. */
export function isWebLink(url: string): boolean {
  const u = parse(url);
  return u !== null && (u.protocol === 'https:' || u.protocol === 'http:');
}

/** `asha://open/<workspace>` from a shortcut, the jump list or a web page. */
export function workspaceFromLink(link: string): string | null {
  return /^asha:\/\/open\/([a-z0-9_-]{1,64})\/?$/i.exec(link)?.[1] ?? null;
}

export function linkForWorkspace(id: string): string {
  return `asha://open/${id}`;
}

/** Where a tunnel may lead. The path comes from the page, the server from the settings. */
export function tunnelUrl(origin: string, path: string): string | null {
  if (!/^\/proxy\/tunnel\/[a-z0-9]+$/i.test(path)) return null;
  return origin.replace(/^http/, 'ws') + path;
}
