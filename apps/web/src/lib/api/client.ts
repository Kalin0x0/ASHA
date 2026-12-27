'use client';

import {
  type AuthTokens,
  adoptStoredAuth,
  clearAuth,
  getAccessToken,
  getRefreshToken,
  setTokens,
} from './auth-store';
import { API_BASE_URL } from './mode';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Attach the bearer token (default true). Set false for login/refresh. */
  auth?: boolean;
  signal?: AbortSignal;
  /** Abort after this many ms. `null` waits forever. Defaults to 30s. */
  timeoutMs?: number | null;
}

/**
 * `fetch` on its own never gives up. A request to an unreachable API — a dead
 * gateway, a dropped VPN, a proxy that accepts the socket and then goes silent —
 * stays pending for as long as the tab lives, and every caller awaiting it hangs
 * with it. That is what turned "End session" into a dead button: the DELETE was
 * awaited, the button was disabled for the duration, and neither ever came back.
 * A bounded wait turns that into an error the user can see and retry.
 */
const DEFAULT_TIMEOUT_MS = 30_000;

/** Marker for a timeout we raised ourselves, so a caller's own abort still reads as an abort. */
class TimeoutError extends Error {}

function withTimeout(opts: RequestOptions): { signal?: AbortSignal; done: () => void; timedOut: () => boolean } {
  const ms = opts.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : opts.timeoutMs;
  if (ms === null) return { signal: opts.signal, done: () => {}, timedOut: () => false };

  const ctrl = new AbortController();
  let fired = false;
  const timer = setTimeout(() => {
    fired = true;
    ctrl.abort(new TimeoutError());
  }, ms);

  // Forward the caller's own abort. `AbortSignal.any` would do this in one line
  // but is younger than our browser floor, so wire it by hand.
  const forward = () => ctrl.abort(opts.signal?.reason);
  if (opts.signal) {
    if (opts.signal.aborted) forward();
    else opts.signal.addEventListener('abort', forward, { once: true });
  }

  return {
    signal: ctrl.signal,
    done: () => {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', forward);
    },
    timedOut: () => fired,
  };
}

/**
 * How an attempt to renew the sign-in ended. Only `refused` is an answer about
 * the sign-in itself. A reload, a lost line, a gateway restarting or a rate limit
 * say nothing about it, and used to sign people out all the same.
 */
type Renewal = 'renewed' | 'refused' | 'unavailable';

// Single-flight refresh: concurrent 401s share one refresh round-trip.
let refreshing: Promise<Renewal> | null = null;

/** Renew the sign-in after the API turned `rejected` down. */
async function refreshTokens(rejected: string | null): Promise<Renewal> {
  // Another tab, or a request ahead of this one, may have done it already.
  adoptStoredAuth();
  if (getAccessToken() !== rejected) return 'renewed';
  const refreshToken = getRefreshToken();
  if (!refreshToken) return 'refused';
  const clock = withTimeout({});
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      signal: clock.signal,
    });
    if (res.status === 401) {
      adoptStoredAuth();
      return getRefreshToken() === refreshToken ? 'refused' : 'renewed';
    }
    if (!res.ok) return 'unavailable';
    const tokens = (await res.json()) as AuthTokens;
    // Signed out, or in as somebody else, while the answer was on its way.
    if (getRefreshToken() === refreshToken) setTokens(tokens);
    return 'renewed';
  } catch {
    return 'unavailable';
  } finally {
    clock.done();
  }
}

/**
 * Pause between renewals that get no answer, doubling up to the cap. A page asks
 * for a dozen things at once and every one of them would try again, while the API
 * allows ten renewals and sign-ins a minute for everybody behind one address.
 */
const RENEWAL_PAUSE_MS = 1_000;
const RENEWAL_PAUSE_MAX_MS = 10_000;
let unanswered = 0;
let pausedUntil = 0;

async function ensureRefreshed(rejected: string | null): Promise<Renewal> {
  if (!refreshing && Date.now() < pausedUntil && getAccessToken() === rejected) return 'unavailable';
  refreshing ??= refreshTokens(rejected)
    .then((renewal) => {
      unanswered = renewal === 'unavailable' ? unanswered + 1 : 0;
      pausedUntil = unanswered
        ? Date.now() + Math.min(RENEWAL_PAUSE_MS * 2 ** (unanswered - 1), RENEWAL_PAUSE_MAX_MS)
        : 0;
      return renewal;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Has this access token run out? One that cannot be read is left to the server to judge. */
function hasLapsed(token: string): boolean {
  try {
    const claims = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(claims)) as { exp?: number };
    return typeof exp === 'number' && exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

/** Is the sign-in due for a renewal before it can open a stream? */
export function signInLapsed(): boolean {
  const token = getAccessToken();
  return Boolean(token && getRefreshToken() && hasLapsed(token));
}

/**
 * Renew a sign-in that ran out, for a caller that cannot answer a 401 by itself.
 * Settles after `waitMs` at the latest, renewed or not: on a line that just came
 * back the answer can take longer than anyone wants to look at a spinner.
 */
export async function renewSignIn(waitMs: number): Promise<void> {
  if (!signInLapsed()) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs);
  });
  await Promise.race([ensureRefreshed(getAccessToken()), limit]);
  clearTimeout(timer);
}

/** A 4xx is an answer, and asking again at once gets the same one. A 408 is our own timeout. */
export function worthRetrying(failures: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) return false;
  return failures < 1;
}

async function rawFetch(path: string, opts: RequestOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.auth !== false && token) headers.authorization = `Bearer ${token}`;
  const clock = withTimeout(opts);
  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: clock.signal,
    });
  } catch (e) {
    // 408 Request Timeout: an ApiError carries a message the UI already knows how
    // to show, where a bare DOMException would surface as "AbortError".
    if (clock.timedOut()) throw new ApiError(408, 'The server did not respond in time.');
    throw e;
  } finally {
    clock.done();
  }
}

/**
 * Typed API request. Attaches the bearer token, and on a 401 attempts a single
 * token refresh and retries once. A refused refresh clears auth so the app can
 * redirect to login; one that got no answer leaves it for the next request.
 */
export async function apiFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const token = getAccessToken();
  let res = await rawFetch(path, opts, token);

  if (res.status === 401 && opts.auth !== false && getRefreshToken()) {
    const renewal = await ensureRefreshed(token);
    if (renewal === 'unavailable') {
      throw new ApiError(503, 'Your sign-in could not be renewed. Please try again.');
    }
    if (renewal === 'renewed') res = await rawFetch(path, opts, getAccessToken());
    else clearAuth();
  }

  if (!res.ok) {
    let body: unknown;
    let message = `${res.status} ${res.statusText}`;
    try {
      body = await res.json();
      const m = (body as { message?: string | string[] })?.message;
      if (m) message = Array.isArray(m) ? m.join(', ') : m;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message, body);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
