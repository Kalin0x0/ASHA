import { describe, expect, it } from 'vitest';
import { createKeyboardWatch } from './soft-keyboard';

/** Feeds a run of visible-page sizes and reports which of them read as "gone". */
const run = (sizes: Array<[number, number]>) => {
  const gone = createKeyboardWatch();
  return sizes.map(([w, h]) => gone(w, h));
};

describe('createKeyboardWatch', () => {
  it('notices the keyboard closing without our button', () => {
    // Heights recorded on Chrome for Android with GBoard.
    expect(run([[411, 834], [411, 498], [411, 834]])).toEqual([false, false, true]);
  });

  it('stays quiet while the keyboard opens or changes its height a little', () => {
    expect(run([[411, 834], [411, 640], [411, 498], [411, 560], [411, 498]])).not.toContain(true);
  });

  it('does not mistake the address bar sliding away for the keyboard', () => {
    expect(run([[914, 331], [914, 387]])).toEqual([false, false]);
  });

  it('starts over when the phone is turned', () => {
    expect(run([[411, 498], [914, 70], [411, 498]])).toEqual([false, false, false]);
    expect(run([[411, 498], [914, 70], [914, 331]])).toEqual([false, false, true]);
  });

  it('never fires for a keyboard that takes no room, as a floating one does', () => {
    expect(run([[800, 1200], [800, 1200], [800, 1190]])).not.toContain(true);
  });
});
