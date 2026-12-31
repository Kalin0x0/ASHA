import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_NATIVE_OPTIONS,
  type DesktopScreen,
  parseChoices,
  platformOf,
  rememberChoice,
  rememberedChoice,
  rememberedSession,
  rememberScreens,
  rememberSession,
  screensConnected,
  screensToFill,
} from './desktop-app';

describe('parseChoices', () => {
  it('reads what was stored', () => {
    const choice = { mode: 'native' as const, options: { ...DEFAULT_NATIVE_OPTIONS, multimon: true }, screens: ['7'] };
    expect(parseChoices(JSON.stringify({ ws1: choice }))).toEqual({ ws1: choice });
  });

  it('starts over on anything it cannot read', () => {
    for (const text of [null, '', '{', 'null', '7', '{"ws1":null}', '{"ws1":{"mode":"other"}}']) {
      expect(parseChoices(text)).toEqual({});
    }
  });

  it('fills in options an earlier version did not know', () => {
    expect(parseChoices('{"ws1":{"mode":"native","options":{"drives":true,"printers":"yes"}}}')).toEqual({
      ws1: { mode: 'native', options: { ...DEFAULT_NATIVE_OPTIONS, drives: true }, screens: [] },
    });
  });
});

describe('a running desktop', () => {
  const native = { mode: 'native' as const, options: { ...DEFAULT_NATIVE_OPTIONS, drives: true }, screens: [] };

  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    });
    return () => vi.unstubAllGlobals();
  });

  it('opens again the way it was opened last', () => {
    expect(rememberedSession('s1')).toBeNull();
    rememberSession('s1', native);
    rememberSession('s2', { ...native, screens: ['7'] });
    expect(rememberedSession('s1')).toEqual(native);
    rememberSession('s1', null);
    expect(rememberedSession('s1')).toBeNull();
    expect(rememberedSession('s2')?.screens).toEqual(['7']);
  });

  it('forgets the oldest ones', () => {
    for (let i = 0; i < 30; i++) rememberSession(`s${i}`, native);
    rememberSession('s10', native);
    rememberSession('s30', native);
    expect(rememberedSession('s9')).toBeNull();
    expect(rememberedSession('s11')).toBeNull();
    for (const id of ['s10', 's12', 's29', 's30']) expect(rememberedSession(id)).toEqual(native);
  });

  it('keeps the screens it was moved to, for this session and the next', () => {
    rememberSession('s1', native);
    rememberChoice('ws1', { ...native, screens: ['1'] });
    rememberScreens({ sessionId: 's1', desktopId: 'ws1', screens: ['7', '8'] });
    const moved = { ...native, options: { ...native.options, multimon: true }, screens: ['7', '8'] };
    expect(rememberedSession('s1')).toEqual(moved);
    expect(rememberedChoice('ws1')).toEqual(moved);
  });
});

describe('screens', () => {
  const at = (id: string, x: number, y: number, width = 1920, height = 1080): DesktopScreen => ({
    id, x, y, width, height, pixelWidth: width, pixelHeight: height, primary: x === 0 && y === 0,
  });
  const main = at('main', 0, 0, 3440, 1440);
  const left = at('left', -1920, 117);
  const above = at('above', 756, -1080);
  const all = [left, above, main];

  it('takes screens that share an edge, directly or through another one', () => {
    expect(screensConnected([left, main])).toBe(true);
    expect(screensConnected([left, above, main])).toBe(true);
    expect(screensConnected([left, above])).toBe(false);
    expect(screensConnected([main, at('corner', 3440, 1440)])).toBe(false);
    expect(screensConnected([])).toBe(false);
  });

  it('forgives the rounding of scaled screens', () => {
    expect(screensConnected([main, at('right', 3441, 0)])).toBe(true);
    expect(screensConnected([main, at('right', 3460, 0)])).toBe(false);
  });

  it('asks for the chosen screens, and for all once the choice no longer fits', () => {
    expect(screensToFill(all, ['main', 'above'])).toEqual(['above', 'main']);
    expect(screensToFill(all, ['left', 'above', 'main'])).toEqual([]);
    expect(screensToFill(all, ['left', 'above'])).toEqual([]);
    expect(screensToFill(all, ['gone'])).toEqual([]);
    expect(screensToFill(all, ['gone', 'left'])).toEqual(['left']);
    expect(screensToFill([], ['left'])).toEqual([]);
  });
});

describe('platformOf', () => {
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

  it('knows the computers there is an app for', () => {
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10)).toBe('windows');
    expect(platformOf(MAC, 0)).toBe('mac');
  });

  it('does not take an iPad or a phone for one', () => {
    expect(platformOf(MAC, 5)).toBeNull();
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBeNull();
    expect(platformOf('Mozilla/5.0 (Linux; Android 16)', 5)).toBeNull();
  });
});
