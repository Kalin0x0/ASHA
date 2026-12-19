/**
 * The size the viewer asks the remote desktop to take.
 *
 * Normally that is the viewer box itself, so the desktop fills the window 1:1.
 * A phone box is far smaller than any desktop OS is laid out for: 412 css px
 * wide gave a 640×860 Windows desktop, 480 px tall in landscape, and windows
 * and dialogs ran off its edge with nothing to scroll. On touch the box is
 * scaled up, aspect kept, to at least a 1280×768-class desktop; the viewer
 * fits it to the screen and pinch-zoom brings the detail back.
 */

/** Limits the proxy accepts for `w` / `h` (handlers/guacamole.ts). */
const MIN_W = 640;
const MAX_W = 3840;
const MIN_H = 480;
const MAX_H = 2160;

/** Smallest desktop on a touch screen, by its long and short side. */
const TOUCH_LONG = 1280;
const TOUCH_SHORT = 768;

export const clampEven = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, Math.round(v / 2) * 2));

export function remoteSize(boxW: number, boxH: number, touch: boolean): { w: number; h: number } {
  let w = boxW;
  let h = boxH;
  if (touch && w > 0 && h > 0) {
    const up = Math.max(1, TOUCH_LONG / Math.max(w, h), TOUCH_SHORT / Math.min(w, h));
    // Scaling up must not push one side past what the proxy accepts, or the
    // clamp below would cut it and the desktop would no longer match the screen.
    const fits = Math.min(MAX_W / w, MAX_H / h);
    const s = Math.min(up, Math.max(1, fits));
    w *= s;
    h *= s;
  }
  return { w: clampEven(w, MIN_W, MAX_W), h: clampEven(h, MIN_H, MAX_H) };
}
