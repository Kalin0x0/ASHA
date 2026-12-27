'use client';

/**
 * Token + user persistence for live mode. Holds the JWT pair and the current
 * user in localStorage, with a tiny pub/sub so the auth context and the fetch
 * client share one source of truth. SSR-safe: all storage access is guarded.
 */

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  orgId: string;
  isSystemAdmin: boolean;
  avatarUrl?: string | null;
  locale?: string;
  groups?: string[];
  permissions?: string[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
}

interface AuthState {
  tokens: AuthTokens | null;
  user: AuthUser | null;
}

const STORAGE_KEY = 'asha.auth.v1';

let state: AuthState = { tokens: null, user: null };
let hydrated = false;
const listeners = new Set<() => void>();
/** What this tab last read from or wrote to storage; anything else there is another tab's. */
let seen: string | null = null;

function hydrate(): void {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  try {
    seen = window.localStorage.getItem(STORAGE_KEY);
    if (seen) state = JSON.parse(seen) as AuthState;
  } catch {
    state = { tokens: null, user: null };
  }
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) adoptStoredAuth();
  });
}

/**
 * Take over the tokens another tab of the same account has renewed since. Every
 * tab keeps its own copy, and a renewal makes the copies in the others useless:
 * a tab that went on with its old one was signed out for it.
 *
 * A different account, or no account, is left where it is. This tab keeps the
 * sign-in it was opened with until the server refuses it.
 */
export function adoptStoredAuth(): void {
  if (typeof window === 'undefined') return;
  hydrate();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw || raw === seen) return;
    const stored = JSON.parse(raw) as AuthState;
    if (!stored.tokens || !state.tokens || stored.user?.id !== state.user?.id) return;
    seen = raw;
    state = stored;
  } catch {
    return;
  }
  emit();
}

/** `takeOver` is a new sign-in; anything less never replaces what another tab stored. */
function persist(takeOver = false): void {
  if (typeof window === 'undefined') return;
  try {
    if (!takeOver && window.localStorage.getItem(STORAGE_KEY) !== seen) return;
    const raw = state.tokens ? JSON.stringify(state) : null;
    if (raw) window.localStorage.setItem(STORAGE_KEY, raw);
    else window.localStorage.removeItem(STORAGE_KEY);
    seen = raw;
  } catch {
    /* storage unavailable (private mode); state stays in memory */
  }
}

function emit(): void {
  for (const l of listeners) l();
}

export function getAuth(): AuthState {
  hydrate();
  return state;
}

export function getAccessToken(): string | null {
  return getAuth().tokens?.accessToken ?? null;
}

export function getRefreshToken(): string | null {
  return getAuth().tokens?.refreshToken ?? null;
}

/** May this account read what `permission` guards? One whose rights have not arrived yet asks and is told. */
export function holdsPermission(user: AuthUser | null, permission: string): boolean {
  if (!user) return false;
  return user.isSystemAdmin || !user.permissions || user.permissions.includes(permission);
}

export function setAuth(tokens: AuthTokens, user: AuthUser): void {
  hydrate();
  state = { tokens, user };
  persist(true);
  emit();
}

/** Update tokens after a refresh, keeping the existing user. */
export function setTokens(tokens: AuthTokens): void {
  state = { ...state, tokens };
  persist();
  emit();
}

export function setUser(user: AuthUser): void {
  state = { ...state, user };
  persist();
  emit();
}

export function clearAuth(): void {
  hydrate();
  state = { tokens: null, user: null };
  persist();
  emit();
}

export function subscribeAuth(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
