import { describe, expect, it } from 'vitest';
import { remoteSize } from './remote-size';

describe('remoteSize', () => {
  it('matches the box 1:1 without touch', () => {
    expect(remoteSize(1600, 900, false)).toEqual({ w: 1600, h: 900 });
    // A small desktop window keeps the old floor, it is not scaled up.
    expect(remoteSize(500, 400, false)).toEqual({ w: 640, h: 480 });
  });

  it('gives a phone in portrait a desktop wide enough for real windows', () => {
    // Was 640×860: dialogs ran off the right edge with nothing to scroll.
    const { w, h } = remoteSize(412, 860, true);
    expect(w).toBe(768);
    expect(h).toBeGreaterThanOrEqual(1280);
    expect(w / h).toBeCloseTo(412 / 860, 2);
  });

  it('gives a phone in landscape a desktop tall enough for real windows', () => {
    // Was 914×480.
    const { w, h } = remoteSize(915, 360, true);
    expect(h).toBe(768);
    expect(w).toBeGreaterThanOrEqual(1280);
    expect(w / h).toBeCloseTo(915 / 360, 2);
  });

  it('keeps the aspect inside the limits the proxy accepts', () => {
    const { w, h } = remoteSize(300, 900, true);
    expect(h).toBe(2160);
    expect(w).toBe(720);
  });

  it('leaves a touch screen that is already desktop-sized alone', () => {
    expect(remoteSize(1366, 1024, true)).toEqual({ w: 1366, h: 1024 });
  });

  it('is stable when fed its own answer', () => {
    // The resize handler falls back to the requested size while the box is hidden.
    const first = remoteSize(412, 860, true);
    expect(remoteSize(first.w, first.h, true)).toEqual(first);
  });

  it('survives a box that has not laid out yet', () => {
    expect(remoteSize(0, 0, true)).toEqual({ w: 640, h: 480 });
  });
});
