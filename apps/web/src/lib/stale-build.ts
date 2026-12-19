/**
 * A tab that stays open across a deploy keeps running the old build. The new
 * service worker takes over at once (skipWaiting + clients.claim) and drops
 * the old caches, and the server only has the new chunks — so the next lazy
 * import in that tab 404s (ChunkLoadError), or old and new modules meet and
 * call an export that is not there. Neither is a bug in the code; a reload
 * fixes both. These helpers let the error intake recognise that case and
 * reload once instead of filing a report.
 */

const RELOAD_KEY = 'asha-stale-reload';
/** A second stale-build error this soon after the reload is a real failure. */
const RELOAD_GUARD_MS = 60_000;

let replaced = false;

/** Called when a newer service worker took control of an already-running page. */
export function markBuildReplaced(): void {
  replaced = true;
}

export function isChunkLoadError(name?: string, message?: string): boolean {
  return name === 'ChunkLoadError' || /Loading (?:CSS )?chunk \S+ failed/i.test(message ?? '');
}

/**
 * `(0 , s.KU) is not a function` is how a compiled import call fails when the
 * module it reaches into comes from a different build. TypeScript rules this
 * out within one build, so it points at a mix of old and new chunks.
 */
export function isModuleMismatch(message?: string): boolean {
  return /^\(0\s*,\s*[\w$]+\.[\w$]+\) is not a function/.test(message ?? '');
}

/** True when the error most likely comes from running an outdated build. */
export function isStaleBuildError(name?: string, message?: string): boolean {
  return replaced || isChunkLoadError(name, message) || isModuleMismatch(message);
}

/**
 * Reload the page to pick up the current build — at most once a minute per tab,
 * so an error that survives the reload is reported instead of looping.
 * Returns false when it did not reload.
 */
export function reloadForNewBuild(now: number = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (now - last < RELOAD_GUARD_MS) return false;
    window.sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    // Without storage there is no loop guard, so do not reload at all.
    return false;
  }
  window.location.reload();
  return true;
}

/** Test hook. */
export function resetStaleBuild(): void {
  replaced = false;
}
