/**
 * Ctrl, Alt, Shift and Win held from the on-screen key bar.
 *
 * A modifier tapped there stays down on the desktop until the next key has gone
 * out, wherever that key came from: the bar, the phone's keyboard or a real one.
 * The bar used to keep this to itself and saw only its own keys, so Ctrl, then C
 * on the phone's keyboard left Ctrl down and turned every later letter into a
 * shortcut.
 */

export interface StickyModifiers {
  /** Hold a modifier, or let go of one already held. */
  toggle: (keysym: number) => void;
  /** A key has gone out: the shortcut is complete, let go of the modifiers. */
  keySent: (keysym: number) => void;
  /** Let go of everything, as when the bar goes away. */
  releaseAll: () => void;
}

/** X11 modifier keysyms: Shift_L … Hyper_R. */
const isModifier = (keysym: number) => keysym >= 0xffe1 && keysym <= 0xffee;

export function createStickyModifiers({
  press,
  release,
  onChange,
}: {
  press: (keysym: number) => void;
  release: (keysym: number) => void;
  onChange: (held: number[]) => void;
}): StickyModifiers {
  let held: number[] = [];

  const set = (next: number[]) => {
    held = next;
    onChange(next);
  };

  const releaseAll = () => {
    if (held.length === 0) return;
    held.forEach(release);
    set([]);
  };

  return {
    toggle: (keysym) => {
      if (held.includes(keysym)) {
        release(keysym);
        set(held.filter((k) => k !== keysym));
      } else {
        press(keysym);
        set([...held, keysym]);
      }
    },
    keySent: (keysym) => {
      if (!isModifier(keysym)) releaseAll();
    },
    releaseAll,
  };
}
