import { describe, expect, it } from 'vitest';
import { touchChrome, touchChromeStyle } from './touch-chrome';

describe('touchChrome', () => {
  it('leaves an ordinary phone page at its size', () => {
    expect(touchChrome(412, 1, 412)).toEqual({ zoom: 1, narrow: true, tight: true, edgeToEdge: true });
  });

  it('undoes the shrinking of a page laid out for a desktop', () => {
    const chrome = touchChrome(980, 0.42, 412);
    // A 44 px button ends up 44 px under the finger again, give or take one.
    expect(44 * chrome.zoom * 0.42).toBeCloseTo(44, 0);
    expect(chrome.narrow).toBe(true);
  });

  it('goes by the width the eye sees, not by the one laid out', () => {
    expect(touchChrome(980, 0.933, 914)).toMatchObject({ narrow: false, tight: true });
    expect(touchChrome(1180, 1, 1180)).toMatchObject({ narrow: false, tight: false });
  });

  it('does not shrink the controls when the user pinches into the page', () => {
    expect(touchChrome(412, 2.5, 412)).toEqual(touchChrome(412, 1, 412));
  });

  it('survives a browser that reports no scale', () => {
    expect(touchChrome(412, 0, 412).zoom).toBe(1);
  });
});

describe('touchChromeStyle', () => {
  it('keeps clear of the camera only where the page reaches it', () => {
    // Sideways with the browser's bars: the page already stops short of it.
    const beside = touchChromeStyle(touchChrome(735, 1, 780)) as Record<string, unknown>;
    expect(beside['--cutout-left']).toBe('0px');
    const under = touchChromeStyle(touchChrome(780, 1, 780)) as Record<string, unknown>;
    expect(under['--cutout-left']).toContain('safe-area-inset-left');
    expect(under['--cutout-right']).toContain('safe-area-inset-right');
  });
});
