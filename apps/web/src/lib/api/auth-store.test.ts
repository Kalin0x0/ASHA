import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'asha.auth.v1';
const user = (id: string) => ({ id, orgId: 'o', email: `${id}@x`, username: id, displayName: null, isSystemAdmin: false });
const pair = (n: number) => ({ accessToken: `a${n}`, refreshToken: `r${n}`, expiresIn: 900, tokenType: 'Bearer' });
const entry = (n: number, id = 'u1') => JSON.stringify({ tokens: pair(n), user: user(id) });

/** One browser: a storage every tab shares, and a tab per fresh copy of the module. */
function browser() {
  const items = new Map<string, string>();
  const tabs: ((e: { key: string }) => void)[] = [];
  const localStorage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  vi.stubGlobal('window', {
    localStorage,
    addEventListener: (_type: string, fn: (e: { key: string }) => void) => tabs.push(fn),
  });
  return {
    items,
    localStorage,
    /** What the other tabs get told after a write. */
    notify: () => {
      for (const fn of tabs) fn({ key: KEY });
    },
    openTab: async () => {
      vi.resetModules();
      const tab = await import('./auth-store');
      tab.getAuth();
      return tab;
    },
  };
}

/**
 * Every tab holds its own copy of the sign-in. Left alone, the copies drift: the
 * first tab to renew makes the others' refresh token a spent one, and a tab that
 * comes back with that is refused — and used to take the good sign-in with it.
 */
describe('the sign-in across tabs', () => {
  let b: ReturnType<typeof browser>;

  beforeEach(() => {
    b = browser();
    b.items.set(KEY, entry(1));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('takes over what another tab renewed', async () => {
    const viewer = await b.openTab();
    const dashboard = await b.openTab();
    const heard = vi.fn();
    viewer.subscribeAuth(heard);

    dashboard.setTokens(pair(2));
    b.notify();

    expect(viewer.getAccessToken()).toBe('a2');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('stays with its own account when another one signs in next door', async () => {
    const viewer = await b.openTab();
    const dashboard = await b.openTab();

    dashboard.setAuth(pair(7), user('u2'));
    b.notify();

    expect(viewer.getRefreshToken()).toBe('r1');
  });

  it('does not end a newer sign-in with its own', async () => {
    const viewer = await b.openTab();
    const dashboard = await b.openTab();
    dashboard.setAuth(pair(7), user('u2'));

    viewer.clearAuth();
    expect(b.items.get(KEY)).toBe(entry(7, 'u2'));
    viewer.setTokens(pair(2));
    expect(b.items.get(KEY)).toBe(entry(7, 'u2'));
  });

  it('does not put a sign-in back that another tab ended', async () => {
    const viewer = await b.openTab();
    const dashboard = await b.openTab();
    dashboard.clearAuth();

    viewer.setTokens(pair(2));
    expect(b.items.has(KEY)).toBe(false);
  });

  it('keeps the newer tokens in memory when storage is full', async () => {
    const tab = await b.openTab();
    b.localStorage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    tab.setTokens(pair(2));
    // Storage still holds the spent pair; nobody else wrote it, so it is not news.
    tab.adoptStoredAuth();
    expect(tab.getRefreshToken()).toBe('r2');
  });

  it('clears storage on a sign-out', async () => {
    const tab = await b.openTab();
    tab.clearAuth();
    expect(b.items.has(KEY)).toBe(false);
  });
});

describe('holdsPermission', () => {
  let store: typeof import('./auth-store');

  beforeEach(async () => {
    store = await import('./auth-store');
  });

  it('keeps an ordinary account off the org-wide lists', () => {
    const member = { ...user('u1'), permissions: ['SESSION_VIEW', 'WORKSPACE_VIEW'] };
    expect(store.holdsPermission(member, 'SESSION_VIEW')).toBe(true);
    expect(store.holdsPermission(member, 'SESSION_VIEW_ANY')).toBe(false);
    expect(store.holdsPermission({ ...member, permissions: [] }, 'AGENT_VIEW')).toBe(false);
  });

  it('lets a system admin read everything, listed or not', () => {
    expect(store.holdsPermission({ ...user('u1'), isSystemAdmin: true, permissions: [] }, 'AGENT_VIEW')).toBe(true);
  });

  it('leaves it to the server while the rights are not known yet', () => {
    expect(store.holdsPermission(user('u1'), 'SESSION_VIEW_ANY')).toBe(true);
  });

  it('asks for nothing when nobody is signed in', () => {
    expect(store.holdsPermission(null, 'SESSION_VIEW')).toBe(false);
  });
});
