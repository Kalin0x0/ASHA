/**
 * Turning a phone sideways gives the desktop the whole screen.
 *
 * Held sideways, a phone loses so much height to the browser's bars and our
 * toolbar that the desktop came out a third smaller than upright, so turning it
 * was no use at all. Without the bars it keeps its size and gets the shape of a
 * real monitor. Browsers normally want a tap before anything goes fullscreen,
 * but they accept the turn itself as well.
 */

/** Shorter side, in what the eye sees. Tablets are wide enough either way. */
const PHONE_SIDE = 600;

export function isPhone(): boolean {
  if (typeof window === 'undefined') return false;
  const { width, height } = window.screen;
  return window.matchMedia('(pointer: coarse)').matches && Math.min(width, height) < PHONE_SIDE;
}

export interface PhoneTurnOptions {
  /** What goes fullscreen. */
  root: HTMLElement;
  /** Is there a desktop to show? An error message needs no fullscreen. */
  ready: () => boolean;
  /** Take the viewer out of fullscreen. */
  leave: () => void;
  /** Sideways, but the browser keeps its bars: iPhones have no fullscreen. */
  onRefused: () => void;
  /** Upright again. */
  onUpright: () => void;
}

export function attachPhoneTurn({ root, ready, leave, onRefused, onUpright }: PhoneTurnOptions): () => void {
  const orientation = window.screen.orientation as ScreenOrientation | undefined;
  if (!orientation?.addEventListener || !isPhone()) return () => {};

  // Only what the turn started is ended by turning back. Fullscreen the user
  // asked for stays until they leave it.
  let ours = false;
  const sideways = () => orientation.type.startsWith('landscape');

  const onTurn = () => {
    if (!sideways()) {
      if (ours && document.fullscreenElement === root) leave();
      ours = false;
      onUpright();
      return;
    }
    if (document.fullscreenElement || !ready()) return;
    if (!document.fullscreenEnabled || typeof root.requestFullscreen !== 'function') {
      onRefused();
      return;
    }
    ours = true;
    root.requestFullscreen().then(
      () => {
        // Turned back before the browser got there.
        if (!sideways()) leave();
      },
      () => {
        ours = false;
        if (sideways()) onRefused();
      },
    );
  };
  const onFullscreen = () => {
    if (!document.fullscreenElement) ours = false;
  };

  orientation.addEventListener('change', onTurn);
  document.addEventListener('fullscreenchange', onFullscreen);
  return () => {
    orientation.removeEventListener('change', onTurn);
    document.removeEventListener('fullscreenchange', onFullscreen);
  };
}

/**
 * Fullscreen from a button. On a phone it also turns the picture sideways, which
 * works with the system's rotation lock on, where turning the phone does nothing.
 * The browser lets go of the orientation by itself when fullscreen ends.
 */
export async function enterFullscreen(root: HTMLElement): Promise<void> {
  await root.requestFullscreen();
  if (!isPhone()) return;
  // Missing from TypeScript's DOM types, and refused by some browsers.
  const orientation = window.screen.orientation as { lock?: (to: string) => Promise<void> } | undefined;
  await orientation?.lock?.('landscape').catch(() => {});
}
