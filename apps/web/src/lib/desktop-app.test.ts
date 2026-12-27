import { describe, expect, it } from 'vitest';
import { DEFAULT_NATIVE_OPTIONS, parseChoices } from './desktop-app';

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
