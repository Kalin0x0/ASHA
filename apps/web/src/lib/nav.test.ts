import { describe, expect, it } from 'vitest';
import { landingPage, sessionLanding, canAccessRoute, findNavItem, visibleNavGroups } from './nav';

const itemsFor = (perms: string[] | undefined, isSystemAdmin = false) =>
  visibleNavGroups(perms, isSystemAdmin).flatMap((g) => g.items.map((i) => i.href));

describe('assignments navigation', () => {
  it('is reachable by anyone who may edit a workspace', () => {
    // Access management is useless if the person who does it cannot find the
    // page. WORKSPACE_EDIT is exactly the permission the grant endpoints require,
    // so anyone allowed to make the change is allowed to see the screen.
    expect(itemsFor(['WORKSPACE_EDIT'])).toContain('/assignments');
  });

  it('is hidden from someone who may only look at the catalog', () => {
    expect(itemsFor(['WORKSPACE_VIEW'])).not.toContain('/assignments');
  });

  it('is visible to a system admin', () => {
    expect(itemsFor([], true)).toContain('/assignments');
  });

  it('resolves the route back to its nav entry, so the sidebar highlights it', () => {
    const hit = findNavItem('/assignments');
    expect(hit?.item.key).toBe('assignments');
    expect(hit?.group.key).toBe('access');
  });
});

describe('live monitor navigation', () => {
  it('needs observing AND listing, because the wall is a session list first', () => {
    // SESSION_OBSERVE opens the observation windows, but every tile comes from
    // GET /sessions, which is SESSION_VIEW_ANY. Offered on the first alone, an
    // Operator lands on a wall the API refuses to fill and reads the empty
    // state as "nobody is working".
    expect(itemsFor(['SESSION_OBSERVE', 'SESSION_VIEW_ANY'])).toContain('/sessions/monitor');
    expect(itemsFor(['SESSION_OBSERVE'])).not.toContain('/sessions/monitor');
  });

  it('is hidden from someone who may only list sessions', () => {
    expect(itemsFor(['SESSION_VIEW_ANY'])).not.toContain('/sessions/monitor');
  });

  it('turns a deep link away from someone who may observe but not list', () => {
    expect(canAccessRoute('/sessions/monitor', ['SESSION_OBSERVE'], false)).toBe(false);
    expect(canAccessRoute('/sessions/monitor', ['SESSION_OBSERVE', 'SESSION_VIEW_ANY'], false)).toBe(true);
  });

  it('leaves the plain OR items alone', () => {
    // The extra requirement is per item; nothing else may start demanding two
    // permissions because the wall does.
    expect(itemsFor(['REPORTING_VIEW'])).toContain('/dashboard');
  });

  it('is visible to a system admin', () => {
    expect(itemsFor([], true)).toContain('/sessions/monitor');
  });

  it('resolves the route back to its nav entry, so the sidebar highlights it', () => {
    // A nested route must resolve to its own entry, never a broader one that is
    // only a prefix — the sidebar highlights whatever findNavItem returns.
    const hit = findNavItem('/sessions/monitor');
    expect(hit?.item.key).toBe('monitor');
    expect(hit?.group.key).toBe('sessions');
  });
});

describe('navigation after sign-in', () => {
  it('respects session privileges on the legacy route', () => {
    expect(sessionLanding(['SESSION_VIEW_ANY'], false)).toBe('/sessions/history');
    expect(sessionLanding(['SESSION_OBSERVE', 'SESSION_VIEW_ANY'], false)).toBe('/sessions/monitor');
    expect(sessionLanding(['SESSION_VIEW'], false)).toBe('/');
  });
  it('retains the requested local path and selection', () => {
    expect(landingPage(['SESSION_VIEW_ANY'], false, '/sessions/history?q=ws')).toBe('/sessions/history?q=ws');
    expect(landingPage(['SESSION_VIEW'], false, '/share/abcd')).toBe('/share/abcd');
    expect(landingPage(['SESSION_LAUNCH'], false, '/cast/abcd')).toBe('/cast/abcd');
    expect(landingPage(['SESSION_VIEW'], false, '/dashboard')).toBe('/');
    expect(landingPage(['SESSION_VIEW_ANY'], false, '/sessions/monitor')).toBe('/dashboard');
  });
  it('rejects external destinations and sign-in loops', () => {
    for (const url of ['//example.org', 'https://example.org', '/\\example.org', '/login', '/\t/example.org']) {
      expect(landingPage([], true, url)).toBe('/dashboard');
    }
  });
  it('lands a narrowly scoped admin on a usable tool', () => {
    expect(landingPage(['USER_VIEW'], false)).toBe('/users');
    expect(landingPage(['APIKEY_MANAGE'], false)).toBe('/developer/api-keys');
  });
});
