import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, renewSignIn, signInLapsed, worthRetrying } from './client';
import { clearAuth, getAccessToken, getAuth, getRefreshToken, setAuth } from './auth-store';

/**
 * `fetch` never times out on its own. A request to an API that accepts the
 * socket and then goes quiet — a dead gateway, a dropped VPN, a proxy holding
 * the connection — stays pending for the life of the tab, and every caller
 * awaiting it hangs with it.
 *
 * That is how "End session" became a dead button: the viewer awaited the DELETE
 * (correctly — a fire-and-forget call gets dropped by the navigation that
 * follows), disabled the button for the duration, and then waited forever. No
 * error, no toast, no way back. A bounded wait turns silence into something the
 * user can see and retry.
 */
describe('apiFetch timeouts', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearAuth();
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('also bounds a stalled refresh after an authenticated 401', async () => {
    setAuth({ accessToken: 'a', refreshToken: 'r', expiresIn: 900, tokenType: 'Bearer' }, { id: 'u', orgId: 'o', email: 'u@x', username: 'u', displayName: null, isSystemAdmin: false });
    const seen = hangingFetch();
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    const pending = apiFetch('/sessions');
    const result = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await result).toBeInstanceOf(ApiError);
    expect(seen.some((signal) => signal.aborted)).toBe(true);
  });

  /** A fetch that never settles until its abort signal fires. */
  function hangingFetch() {
    const seen: AbortSignal[] = [];
    globalThis.fetch = vi.fn((_url: unknown, init?: { signal?: AbortSignal }) => {
      const signal = init?.signal;
      if (signal) seen.push(signal);
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true });
      });
    }) as unknown as typeof fetch;
    return seen;
  }

  it('gives up on a request that never answers', async () => {
    hangingFetch();
    const pending = apiFetch('/sessions/abc', { method: 'DELETE', auth: false });
    const assertion = expect(pending).rejects.toBeInstanceOf(ApiError);
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
  });

  it('reports the timeout as a 408 with a readable message, not a bare AbortError', async () => {
    hangingFetch();
    const pending = apiFetch('/sessions/abc', { method: 'DELETE', auth: false });
    const assertion = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    const err = (await assertion) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(408);
    // Viewers render `e.message` in the failure toast, so it has to be prose.
    expect(err.message).toMatch(/did not respond/i);
  });

  it('honours a shorter per-call budget', async () => {
    hangingFetch();
    const pending = apiFetch('/sessions/abc/pause', { method: 'POST', auth: false, timeoutMs: 8_000 });
    const assertion = expect(pending).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(8_000);
    await assertion;
  });

  it('still lets a caller abort on its own terms', async () => {
    hangingFetch();
    const ctrl = new AbortController();
    const reason = new Error('caller went away');
    const pending = apiFetch('/sessions', { auth: false, signal: ctrl.signal });
    const assertion = expect(pending).rejects.toBe(reason);
    ctrl.abort(reason);
    await assertion;
  });

  it('does not leave a timer armed after a normal response', async () => {
    globalThis.fetch = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    await expect(apiFetch('/sessions/abc', { method: 'DELETE', auth: false })).resolves.toBeUndefined();
    // A leaked 30s timer would keep the event loop (and, in a browser, the tab's
    // timer budget) busy for every request the app ever makes.
    expect(vi.getTimerCount()).toBe(0);
  });
});

/**
 * A renewal that did not get through says nothing about the sign-in. Taking it
 * for a refusal is what threw people out of the dashboard on every lost line,
 * gateway restart and reload that happened to meet one.
 */
describe('apiFetch and the sign-in', () => {
  const originalFetch = globalThis.fetch;
  const user = { id: 'u', orgId: 'o', email: 'u@x', username: 'u', displayName: null, isSystemAdmin: false };
  const pair = (n: number) => ({ accessToken: `a${n}`, refreshToken: `r${n}`, expiresIn: 900, tokenType: 'Bearer' });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  /** An API that knows only the access token `good`, and answers a renewal with `renew`. */
  function api(good: string, renew: () => Response | Promise<Response>) {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
      const path = url.replace(/^.*\/api\/v1/, '');
      calls.push(path);
      if (path === '/auth/refresh') return renew();
      return init.headers.authorization === `Bearer ${good}` ? json({ ok: true }) : json({ message: 'Unauthorized' }, 401);
    }) as unknown as typeof fetch;
    return calls;
  }

  // Every test starts an hour after the last one: past any pause it left behind.
  let clock = Date.now();

  beforeEach(() => {
    vi.useFakeTimers({ now: (clock += 3_600_000) });
    setAuth(pair(1), user);
  });

  afterEach(() => {
    clearAuth();
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it.each([
    ['the line drops', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the page is reloaded', () => Promise.reject(new DOMException('aborted', 'AbortError'))],
    ['the gateway is restarting', () => new Response('Bad Gateway', { status: 502 })],
    ['the route is gone for a moment', () => new Response('404 page not found', { status: 404 })],
    ['too many people renew at once', () => json({ message: 'Too many requests' }, 429)],
    ['the answer is cut off', () => new Response('{"accessTok', { status: 200 })],
  ])('keeps the sign-in when %s', async (_what, renew) => {
    api('a2', renew);
    await expect(apiFetch('/sessions')).rejects.toMatchObject({ name: 'ApiError', status: 503 });
    expect(getAuth()).toEqual({ tokens: pair(1), user });
  });

  it('renews with the next request once the API is back', async () => {
    let up = false;
    api('a2', () => (up ? json(pair(2)) : new Response('', { status: 503 })));
    await expect(apiFetch('/sessions')).rejects.toBeInstanceOf(ApiError);
    up = true;
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(apiFetch('/sessions')).resolves.toEqual({ ok: true });
    expect(getRefreshToken()).toBe('r2');
  });

  it('does not ask again for every request while there is no answer', async () => {
    const calls = api('a2', () => new Response('', { status: 429 }));
    const renewals = () => calls.filter((path) => path === '/auth/refresh').length;
    for (let i = 0; i < 12; i++) await apiFetch('/sessions').catch(() => undefined);
    expect(renewals()).toBe(1);

    // A dashboard left open through a minute of it, polling every second.
    for (let i = 0; i < 60; i++) {
      await vi.advanceTimersByTimeAsync(1_000);
      await apiFetch('/sessions').catch(() => undefined);
    }
    expect(renewals()).toBeLessThanOrEqual(10);
    expect(getRefreshToken()).toBe('r1');
  });

  it('signs out when the server refuses the sign-in', async () => {
    api('a2', () => json({ message: 'Refresh token expired' }, 401));
    await expect(apiFetch('/sessions')).rejects.toMatchObject({ status: 401 });
    expect(getAuth()).toEqual({ tokens: null, user: null });
  });

  it('does not renew again for a request that was sent before the renewal', async () => {
    const calls = api('a2', () => json(pair(2)));
    let release: (r: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => (release = resolve));
    vi.mocked(globalThis.fetch).mockReturnValueOnce(slow);
    const late = apiFetch('/late');
    await apiFetch('/sessions');
    release(json({ message: 'Unauthorized' }, 401));
    await expect(late).resolves.toEqual({ ok: true });
    expect(calls.filter((path) => path === '/auth/refresh')).toHaveLength(1);
  });

  it('does not bring a sign-in back that was ended during the renewal', async () => {
    api('a2', () => {
      clearAuth();
      return json(pair(2));
    });
    await expect(apiFetch('/sessions')).rejects.toBeInstanceOf(ApiError);
    expect(getAccessToken()).toBeNull();
  });
});

/**
 * A stream cannot answer a 401: it is dialled with whatever token is there and
 * turned away. After a break that token is always a spent one.
 */
describe('renewing before a stream is dialled', () => {
  const originalFetch = globalThis.fetch;
  const user = { id: 'u', orgId: 'o', email: 'u@x', username: 'u', displayName: null, isSystemAdmin: false };
  let clock = Date.now() + 90 * 24 * 3_600_000;

  /** An access token that is good for `seconds` from now, unpadded base64url like the real ones. */
  const access = (seconds: number) => {
    const claims = { sub: 'ü?>', exp: Math.floor(Date.now() / 1000) + seconds };
    return `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
  };
  const signIn = (accessToken: string, refreshToken = 'r1') =>
    setAuth({ accessToken, refreshToken, expiresIn: 900, tokenType: 'Bearer' }, user);
  const answer = (fn: () => Promise<Response>) => {
    globalThis.fetch = vi.fn(fn) as unknown as typeof fetch;
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: (clock += 3_600_000) });
  });

  afterEach(() => {
    clearAuth();
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('swaps a spent token for a fresh one', async () => {
    const fresh = access(900);
    signIn(access(-60));
    answer(async () => new Response(JSON.stringify({ accessToken: fresh, refreshToken: 'r2', expiresIn: 900, tokenType: 'Bearer' })));
    expect(signInLapsed()).toBe(true);
    await renewSignIn(5_000);
    expect(getAccessToken()).toBe(fresh);
    expect(signInLapsed()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['is still good', () => signIn(access(60))],
    ['cannot be read', () => signIn('a1')],
    ['cannot be renewed', () => signIn(access(-60), '')],
    ['is not there', () => clearAuth()],
  ])('sends nothing when the token %s', async (_what, prepare) => {
    prepare();
    answer(async () => new Response('{}', { status: 500 }));
    await renewSignIn(5_000);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('does not hold the dial up on a line that gives no answer', async () => {
    signIn(access(-60));
    answer(() => new Promise(() => {}));
    const done = vi.fn();
    void renewSignIn(5_000).then(done);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
    expect(getRefreshToken()).toBe('r1');
    await vi.advanceTimersByTimeAsync(30_000);
  });
});

describe('worthRetrying', () => {
  it.each([400, 401, 403, 404, 409, 429])('takes a %i for an answer', (status) => {
    expect(worthRetrying(0, new ApiError(status, 'no'))).toBe(false);
  });

  it.each([
    ['a gateway error', new ApiError(502, 'Bad Gateway')],
    ['a timeout', new ApiError(408, 'The server did not respond in time.')],
    ['a lost line', new TypeError('Failed to fetch')],
  ])('asks once more after %s', (_what, error) => {
    expect(worthRetrying(0, error)).toBe(true);
    expect(worthRetrying(1, error)).toBe(false);
  });
});
