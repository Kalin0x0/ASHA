import { describe, expect, it } from 'vitest';
import { DEFAULT_NATIVE_OPTIONS, parseChoices, platformOf } from './desktop-app';

describe('parseChoices', () => {
  it('reads what was stored', () => {
    const choice = { mode: 'native' as const, options: { ...DEFAULT_NATIVE_OPTIONS, multimon: true } };
    expect(parseChoices(JSON.stringify({ ws1: choice }))).toEqual({ ws1: choice });
  });

  it('starts over on anything it cannot read', () => {
    for (const text of [null, '', '{', 'null', '7', '{"ws1":null}', '{"ws1":{"mode":"other"}}']) {
      expect(parseChoices(text)).toEqual({});
    }
  });

  it('fills in options an earlier version did not know', () => {
    expect(parseChoices('{"ws1":{"mode":"native","options":{"drives":true,"printers":"yes"}}}')).toEqual({
      ws1: { mode: 'native', options: { ...DEFAULT_NATIVE_OPTIONS, drives: true } },
    });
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
