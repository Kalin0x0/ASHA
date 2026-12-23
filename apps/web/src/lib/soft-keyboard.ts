/**
 * Has the phone's keyboard gone away without our button?
 *
 * Android's back gesture and the keyboard's own arrow close it silently: the
 * field keeps its focus and no event says so. The only trace is the visible part
 * of the page growing back, so that is what this watches.
 */

/** Smaller than any soft keyboard, larger than the browser's address bar. */
const KEYBOARD_MIN = 120;

/**
 * Feed it every size of the visible page while the keyboard is meant to be open,
 * in CSS pixels at zoom 1. True once it has grown back by a keyboard's height.
 * Turning the phone starts over: heights before and after do not compare.
 */
export function createKeyboardWatch(): (width: number, height: number) => boolean {
  let lastWidth = -1;
  let lowest = Infinity;
  return (width, height) => {
    if (Math.abs(width - lastWidth) > 1) {
      lastWidth = width;
      lowest = height;
      return false;
    }
    lowest = Math.min(lowest, height);
    return height - lowest >= KEYBOARD_MIN;
  };
}
