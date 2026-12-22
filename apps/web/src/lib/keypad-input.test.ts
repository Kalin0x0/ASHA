import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isKeypadCharacter, keepsBrowserDefault } from './remote-keys';

/**
 * Drives the real guacamole-common-js keyboard the way Chrome on Windows does
 * while the viewer's hidden paste target has focus: keydown, then — unless the
 * default was cancelled — keypress and the `input` event carrying the typed
 * text, then keyup. Whatever reaches onkeydown/onkeyup is what goes on the wire.
 */

interface FakeEvent {
  type: string;
  defaultPrevented: boolean;
  preventDefault(): void;
  [field: string]: unknown;
}
type Listener = (e: FakeEvent) => void;

/** Stands in for `document`: keeps the listeners the library registers and fires them. */
function fakeDocument() {
  const listeners = new Map<string, Listener[]>();
  return {
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((l) => l !== fn),
      );
    },
    fire(type: string, init: Record<string, unknown>): FakeEvent {
      const e: FakeEvent = {
        type,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        getModifierState: () => false,
        ...init,
      };
      for (const fn of [...(listeners.get(type) ?? [])]) fn(e);
      return e;
    },
  };
}

interface Key {
  key: string;
  keyCode: number;
  /** 3 is the number pad. */
  location: number;
  /** What the browser types into the focused field. */
  text: string;
}

const NUMPAD_1: Key = { key: '1', keyCode: 97, location: 3, text: '1' };
const NUMPAD_DECIMAL_DE: Key = { key: ',', keyCode: 110, location: 3, text: ',' };
const NUMPAD_PLUS: Key = { key: '+', keyCode: 107, location: 3, text: '+' };
const DIGIT_1: Key = { key: '1', keyCode: 49, location: 0, text: '1' };
const LETTER_A: Key = { key: 'a', keyCode: 65, location: 0, text: 'a' };

type Doc = ReturnType<typeof fakeDocument>;

function press(doc: Doc, k: Key) {
  const fields = { key: k.key, keyCode: k.keyCode, which: k.keyCode, location: k.location };
  const down = doc.fire('keydown', fields);
  if (!down.defaultPrevented) {
    const code = k.text.charCodeAt(0);
    const keypress = doc.fire('keypress', { ...fields, keyCode: code, which: code, charCode: code });
    if (!keypress.defaultPrevented) doc.fire('input', { data: k.text, isComposing: false, inputType: 'insertText' });
  }
  doc.fire('keyup', fields);
}

const hex = (keysym: number) => keysym.toString(16);

let Guacamole: typeof import('guacamole-common-js').default;

beforeAll(async () => {
  // The library schedules its key repeat on `window` and picks its quirks from
  // `navigator.platform`; Node 20 has no `navigator` at all. Pin Windows.
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
  Guacamole = (await import('guacamole-common-js')).default;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** A keyboard on a fresh fake document; `sent` lists what went to the desktop. */
function wire(keepDefault: (keysym: number) => boolean) {
  const doc = fakeDocument();
  const keyboard = new Guacamole.Keyboard(doc as unknown as Document);
  const sent: string[] = [];
  keyboard.onkeydown = (keysym) => {
    sent.push(`down ${hex(keysym)}`);
    return keepDefault(keysym);
  };
  keyboard.onkeyup = (keysym) => {
    sent.push(`up ${hex(keysym)}`);
  };
  return { doc, sent };
}

describe('keypad keys through guacamole-common-js', () => {
  it('sent a number-pad digit twice while the browser kept its default', () => {
    // The bug: KP_1 from the key, then "1" again from the library's input handler.
    const { doc, sent } = wire(() => true);
    press(doc, NUMPAD_1);
    expect(sent).toEqual(['down ffb1', 'down 31', 'up 31', 'up ffb1']);
  });

  it('sends a number-pad digit once', () => {
    const { doc, sent } = wire(keepsBrowserDefault);
    press(doc, NUMPAD_1);
    expect(sent).toEqual(['down ffb1', 'up ffb1']);
  });

  it('sends the number-pad decimal key and operators once', () => {
    const { doc, sent } = wire(keepsBrowserDefault);
    press(doc, NUMPAD_DECIMAL_DE);
    press(doc, NUMPAD_PLUS);
    expect(sent).toEqual(['down ffae', 'up ffae', 'down ffab', 'up ffab']);
  });

  it('sends top-row digits and letters once, as before', () => {
    const { doc, sent } = wire(keepsBrowserDefault);
    press(doc, DIGIT_1);
    press(doc, LETTER_A);
    expect(sent).toEqual(['down 31', 'up 31', 'down 61', 'up 61']);
  });
});

describe('keepsBrowserDefault', () => {
  it('cancels the default for every keypad key that types a character', () => {
    // * + , - . / 0–9 and =
    const keypad = [0xffaa, 0xffab, 0xffac, 0xffad, 0xffae, 0xffaf, 0xffbd];
    for (let k = 0xffb0; k <= 0xffb9; k++) keypad.push(k);
    for (const keysym of keypad) {
      expect(isKeypadCharacter(keysym)).toBe(true);
      expect(keepsBrowserDefault(keysym)).toBe(false);
    }
  });

  it('keeps it for everything else', () => {
    // Top-row 1, a, Enter, keypad Enter, Ctrl, V (Ctrl+V must still raise `paste`), F5.
    for (const keysym of [0x31, 0x61, 0xff0d, 0xff8d, 0xffe3, 0x76, 0xffc2]) {
      expect(keepsBrowserDefault(keysym)).toBe(true);
    }
  });
});
