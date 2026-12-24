/**
 * What a key press sends to a remote desktop, so that it types what the local
 * keyboard types.
 *
 * guacd turns a character into key positions of the layout the desktop is said
 * to have, and Windows turns those positions back with the layout it is really
 * using at that moment. The two part ways as soon as somebody switches the input
 * language on either side — Alt+Shift often switches both — or the host was never
 * set up with that layout. The desktop then types something else.
 *
 * guacd has a second way in: a character its layout does not know is handed to
 * Windows as that character, whatever the layout. Only the plain Latin-1 keysyms
 * are in those layouts. The same character in X11's Unicode form is not, so
 * writing it that way is all it takes.
 *
 * Shortcuts cannot go that way. Windows matches them by key, not by character,
 * so while Ctrl, Alt or Win is held the key itself has to be pressed.
 */

/** Ctrl, Meta, Alt and Super, left and right. Shift only picks the character. */
const SHORTCUT_MODIFIERS = new Set([0xffe3, 0xffe4, 0xffe7, 0xffe8, 0xffe9, 0xffea, 0xffeb, 0xffec]);
const SHIFT = new Set([0xffe1, 0xffe2]);

const UNICODE = 0x1000000;

/** The parts of a DOM key event that say which key it was. */
export interface PhysicalKey {
  keyCode: number;
  code: string;
}

/** The letter or digit on that key in a Latin layout, or null for any other key. */
export function latinKey({ keyCode, code }: PhysicalKey): string | null {
  // On Windows this is the virtual key, the very thing local programs match
  // Ctrl+C against, so it already follows QWERTZ and AZERTY.
  if ((keyCode >= 65 && keyCode <= 90) || (keyCode >= 48 && keyCode <= 57)) {
    return String.fromCharCode(keyCode).toLowerCase();
  }
  return /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code)?.slice(1).find(Boolean)?.toLowerCase() ?? null;
}

/**
 * The keysym guacd passes on as a character rather than as a key. The space bar
 * stays a key: it is the same one everywhere, and it also presses buttons.
 */
export function characterKeysym(keysym: number): number {
  const latin1 = (keysym > 0x20 && keysym < 0x7f) || (keysym >= 0xa0 && keysym <= 0xff);
  return latin1 ? UNICODE + keysym : keysym;
}

/**
 * The keysym to press for a shortcut. Under a Persian, Arabic or Cyrillic layout
 * Ctrl+C reports the letter on that key, which no Latin layout has, and the
 * desktop saw Ctrl and nothing else.
 */
export function shortcutKeysym(keysym: number, key: PhysicalKey | null, shift: boolean): number {
  if (keysym < UNICODE || !key) return keysym;
  const latin = latinKey(key);
  if (!latin) return keysym;
  return (shift ? latin.toUpperCase() : latin).charCodeAt(0);
}

export interface KeyTranslator {
  /** The keysym to press for this one. */
  down: (keysym: number, how: { asCharacter: boolean; key?: PhysicalKey | null }) => number;
  /** The keysym to release: whatever was pressed for it. */
  up: (keysym: number) => number;
}

/** One per connection: it remembers what is held on that desktop. */
export function createKeyTranslator(): KeyTranslator {
  const held = new Map<number, number>();
  const holds = (keys: Set<number>) => [...held.values()].some((k) => keys.has(k));

  return {
    down: (keysym, { asCharacter, key = null }) => {
      const out = holds(SHORTCUT_MODIFIERS)
        ? shortcutKeysym(keysym, key, holds(SHIFT))
        : asCharacter
          ? characterKeysym(keysym)
          : keysym;
      held.set(keysym, out);
      return out;
    },
    up: (keysym) => {
      const out = held.get(keysym) ?? keysym;
      held.delete(keysym);
      return out;
    },
  };
}
