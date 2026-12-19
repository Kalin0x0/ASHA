import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isChunkLoadError,
  isModuleMismatch,
  isStaleBuildError,
  markBuildReplaced,
  reloadForNewBuild,
  resetStaleBuild,
} from './stale-build';

describe('isChunkLoadError', () => {
  it('matches what webpack throws for a chunk that is gone', () => {
    expect(isChunkLoadError('ChunkLoadError', 'Loading chunk 9734 failed.')).toBe(true);
    expect(isChunkLoadError('Error', 'Loading CSS chunk app-layout failed.')).toBe(true);
    // Error boundaries sometimes only see the message.
    expect(isChunkLoadError(undefined, 'Loading chunk 437 failed. (error: https://x/_next/static/chunks/437.js)')).toBe(true);
  });

  it('leaves ordinary errors alone', () => {
    expect(isChunkLoadError('TypeError', "Cannot read properties of undefined (reading 'id')")).toBe(false);
    expect(isChunkLoadError(undefined, undefined)).toBe(false);
  });
});

describe('isModuleMismatch', () => {
  it('matches a compiled import call into a module from another build', () => {
    expect(isModuleMismatch('(0 , s.KU) is not a function')).toBe(true);
    expect(isModuleMismatch('(0,$a.b) is not a function')).toBe(true);
  });

  it('does not match an ordinary call on a missing value', () => {
    expect(isModuleMismatch('s.KU is not a function')).toBe(false);
    expect(isModuleMismatch('onkeyup is not a function')).toBe(false);
  });
});

describe('isStaleBuildError', () => {
  afterEach(() => resetStaleBuild());

  it('treats any error as stale once a newer build took over the tab', () => {
    expect(isStaleBuildError('TypeError', "Cannot read properties of undefined (reading 'id')")).toBe(false);
    markBuildReplaced();
    expect(isStaleBuildError('TypeError', "Cannot read properties of undefined (reading 'id')")).toBe(true);
  });

  it('recognises the two signatures without a service worker change', () => {
    expect(isStaleBuildError('ChunkLoadError', 'Loading chunk 9734 failed.')).toBe(true);
    expect(isStaleBuildError('TypeError', '(0 , s.KU) is not a function')).toBe(true);
  });
});

describe('reloadForNewBuild', () => {
  let store: Map<string, string>;
  let reload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    store = new Map();
    reload = vi.fn();
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
      location: { reload },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('reloads once, then reports instead of looping', () => {
    expect(reloadForNewBuild(1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    // The same error right after the reload is not a stale build any more.
    expect(reloadForNewBuild(1_030_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('may reload again after the guard window', () => {
    expect(reloadForNewBuild(1_000_000)).toBe(true);
    expect(reloadForNewBuild(1_000_000 + 61_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not reload without storage to guard the loop', () => {
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: () => {
          throw new Error('denied');
        },
      },
      location: { reload },
    });
    expect(reloadForNewBuild()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
