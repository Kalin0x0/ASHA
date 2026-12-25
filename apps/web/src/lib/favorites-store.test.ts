import { describe, expect, it } from 'vitest';
import { dockWorkspaces } from './favorites-store';
import type { Workspace } from './types';

const ws = (id: string, friendlyName: string, enabled = true) => ({ id, friendlyName, enabled }) as Workspace;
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
