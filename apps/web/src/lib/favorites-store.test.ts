import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dockWorkspaces, reorderVisible } from './favorites-store';
import type { Workspace } from './types';

const KEY = 'asha-favorites';

const ws = (id: string, friendlyName: string, enabled = true) =>
  ({ id, friendlyName, enabled }) as Workspace;
const all = [ws('z', 'Zed'), ws('b', 'Blender'), ws('f', 'Firefox'), ws('g', 'GIMP', false)];
const shown = (ids: string[], chosen: boolean, running: string[] = []) =>
  dockWorkspaces(all, { ids, chosen }, new Set(running)).map((w) => w.id);

describe('dockWorkspaces', () => {
  it('offers every enabled workspace to someone who never picked a favorite', () => {
    expect(shown([], false)).toEqual(['b', 'f', 'z']);
  });

  it('shows only the favorites once there are some, in the order of the user', () => {
    expect(shown(['z', 'b'], true)).toEqual(['z', 'b']);
  });

  it('counts favorites saved before the choice was recorded', () => {
    expect(shown(['z'], false)).toEqual(['z']);
  });

  it('stays empty when the last favorite is removed', () => {
    expect(shown([], true)).toEqual([]);
  });

  it('keeps a running workspace in reach, once, behind the favorites', () => {
    expect(shown(['z'], true, ['Blender', 'Zed'])).toEqual(['z', 'b']);
    expect(shown([], true, ['Firefox'])).toEqual(['f']);
  });

  it('falls back to every workspace when an old list names none that is left', () => {
    expect(shown(['gone'], false)).toEqual(['b', 'f', 'z']);
  });
});

/** Tabs of one browser: a shared storage, and a fresh copy of the store per tab. */
describe('favorites across tabs', () => {
  const items = new Map<string, string>();
  let tabs: ((e: { key: string }) => void)[] = [];
  const openTab = async () => {
    vi.resetModules();
    return (await import('./favorites-store')).useFavorites;
  };
  /** The browser tells every tab but the one that wrote. */
  const notify = () => tabs.forEach((fn) => fn({ key: KEY }));

  beforeEach(() => {
    items.clear();
    tabs = [];
    const localStorage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', {
      localStorage,
      addEventListener: (_type: string, fn: (e: { key: string }) => void) => tabs.push(fn),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('does not bring back a favorite that another tab removed', async () => {
    items.set(KEY, JSON.stringify({ state: { ids: ['z', 'b'] }, version: 0 }));
    const first = await openTab();
    const second = await openTab();

    first.getState().toggle('z');
    notify();
    expect(second.getState().ids).toEqual(['b']);

    second.getState().toggle('f');
    expect(JSON.parse(items.get(KEY)!).state).toEqual({ ids: ['b', 'f'], chosen: true });
  });

  it('remembers over a reload that the empty list was chosen', async () => {
    items.set(KEY, JSON.stringify({ state: { ids: ['z'] }, version: 0 }));
    (await openTab()).getState().toggle('z');
    expect((await openTab()).getState()).toMatchObject({ ids: [], chosen: true });
  });
});

it('leaves favorites outside the current search in place', () => {
  expect(reorderVisible(['a', 'b', 'c', 'd'], ['d', 'b'])).toEqual(['a', 'd', 'c', 'b']);
});
