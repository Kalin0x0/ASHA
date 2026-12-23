import { describe, expect, it } from 'vitest';
import { createStickyModifiers } from './sticky-modifiers';
import { KEYSYMS } from './touch-keyboard';

function harness() {
  const sent: string[] = [];
  let shown: number[] = [];
  const sticky = createStickyModifiers({
    press: (k) => sent.push(`+${k.toString(16)}`),
    release: (k) => sent.push(`-${k.toString(16)}`),
    onChange: (held) => {
      shown = held;
    },
  });
  return { sticky, sent, shown: () => shown };
}

describe('createStickyModifiers', () => {
  it('holds a modifier until the next key has gone out', () => {
    const h = harness();
    h.sticky.toggle(KEYSYMS.CTRL);
    expect(h.sent).toEqual(['+ffe3']);
    expect(h.shown()).toEqual([KEYSYMS.CTRL]);

    // The letter comes from the phone's keyboard; the bar never sees it.
    h.sticky.keySent(0x63);
    expect(h.sent).toEqual(['+ffe3', '-ffe3']);
    expect(h.shown()).toEqual([]);

    // The next letter is just a letter.
    h.sticky.keySent(0x61);
    expect(h.sent).toHaveLength(2);
  });

  it('combines several modifiers and lets go of all of them', () => {
    const h = harness();
    h.sticky.toggle(KEYSYMS.CTRL);
    h.sticky.toggle(KEYSYMS.SHIFT);
    h.sticky.keySent(KEYSYMS.ESCAPE);
    expect(h.sent).toEqual(['+ffe3', '+ffe1', '-ffe3', '-ffe1']);
  });

  it('lets go of a modifier tapped a second time', () => {
    const h = harness();
    h.sticky.toggle(KEYSYMS.SUPER);
    h.sticky.toggle(KEYSYMS.SUPER);
    expect(h.sent).toEqual(['+ffeb', '-ffeb']);
    expect(h.shown()).toEqual([]);
  });

  it('is not completed by another modifier key', () => {
    const h = harness();
    h.sticky.toggle(KEYSYMS.CTRL);
    h.sticky.keySent(KEYSYMS.SHIFT);
    expect(h.shown()).toEqual([KEYSYMS.CTRL]);
  });

  it('releases what is held when the bar goes away, once', () => {
    const h = harness();
    h.sticky.toggle(KEYSYMS.ALT);
    h.sticky.releaseAll();
    h.sticky.releaseAll();
    expect(h.sent).toEqual(['+ffe9', '-ffe9']);
  });
});
