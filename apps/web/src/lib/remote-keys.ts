/**
 * Which keysyms may be forwarded to a remote desktop.
 *
 * Guacamole's browser keyboard reports what the user's LOCAL layout produced,
 * as an X11 keysym. guacd then works out which scancodes and modifiers reach
 * that character in the REMOTE layout. Local modifiers that only exist to
 * produce the character in the first place must therefore stay on this side —
 * forwarding them makes guacd apply the modifier twice.
 */

/** ISO_Level3_Shift, which guacamole-common-js emits for the AltGr key. */
export const KEYSYM_ALTGR = 0xfe03;

/**
 * True when a keysym belongs on the wire.
 *
 * AltGr is the one exception. guacamole-common-js already treats it as local:
 * Windows reports the key as Ctrl+Alt, and the library's `release_simulated_altgr`
 * lifts that pair again before the character goes out. What it does not lift is
 * the ISO_Level3_Shift it synthesised itself, so the character reaches guacd with
 * AltGr held — while guacd is about to press AltGr on its own, because that is
 * how the character is typed in the server's layout. The two cancel out and
 * nothing arrives.
 *
 * Measured against a German keyboard on a German Windows desktop: "@" typed
 * plainly arrives, "@" typed as AltGr+Q arrives as nothing, and the same holds
 * for the rest of the row — \ | { } [ ] ~ € — which is most of what anyone
 * writing code or an e-mail address needs.
 */
export function forwardsToRemote(keysym: number): boolean {
  return keysym !== KEYSYM_ALTGR;
}

/** X11 keysyms for the left/right Meta key — the ⌘ keys on a Mac keyboard. */
export const KEYSYM_META_L = 0xffe7;
export const KEYSYM_META_R = 0xffe8;
/** X11 keysyms for the left/right Control key. */
export const KEYSYM_CTRL_L = 0xffe3;
export const KEYSYM_CTRL_R = 0xffe4;

/** True when the keysym is a left or right Meta (⌘) key. */
export function isMetaKeysym(keysym: number): boolean {
  return keysym === KEYSYM_META_L || keysym === KEYSYM_META_R;
}

/**
 * The keysym that actually belongs on the wire, given whether the local machine
 * is a Mac.
 *
 * guacamole-common-js reports the Mac Command key as Meta. Forwarded unchanged
 * it reaches the desktop as the Super/Windows key, so ⌘+L becomes Win+L and
 * locks the screen, while ⌘+C / ⌘+V do nothing because Super+C / Super+V are
 * not copy/paste on Windows. Remapping Meta→Ctrl puts every Mac shortcut on the
 * key the Windows side expects: ⌘+C copies, ⌘+V pastes, ⌘+L no longer locks.
 *
 * Off a Mac the keysym is returned untouched, so a genuine Windows/Super key
 * press from a PC still reaches the desktop as Super.
 */
export function remoteKeysym(keysym: number, mac: boolean): number {
  if (!mac) return keysym;
  if (keysym === KEYSYM_META_L) return KEYSYM_CTRL_L;
  if (keysym === KEYSYM_META_R) return KEYSYM_CTRL_R;
  return keysym;
}

/** X11 keysyms of the keypad keys that type a character: * + , - . / 0–9 =. */
export function isKeypadCharacter(keysym: number): boolean {
  return (keysym >= 0xffaa && keysym <= 0xffb9) || keysym === 0xffbd;
}

/**
 * Whether the browser may go ahead with its default action for a key that has
 * just been sent — the `onkeydown` return value guacamole-common-js expects.
 *
 * The viewer keeps its hidden paste target focused, so the browser types into
 * it, and guacamole-common-js types the text of every `input` event it sees as
 * well. For an ordinary key that second pass does nothing: the character's
 * keysym is the one still held, and the library does not press a held key
 * twice. A keypad key is different. The library sends it as KP_1, the browser
 * types "1", and "1" is not KP_1 — so the desktop received both, and every
 * digit typed on the number pad arrived twice. Cancelling the default keeps the
 * text out of the paste target; the keypad keysym alone types the digit.
 */
export function keepsBrowserDefault(keysym: number): boolean {
  return !isKeypadCharacter(keysym);
}
