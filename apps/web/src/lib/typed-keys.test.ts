import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { characterKeysym, createKeyTranslator, latinKey, type PhysicalKey } from './typed-keys';
import { forwardsToRemote, keepsBrowserDefault } from './remote-keys';

const CTRL = 0xffe3;
const SHIFT = 0xffe1;
const ALT = 0xffe9;
/** How guacamole-common-js writes a character beyond Latin-1. */
const u = (ch: string) => 0x1000000 + ch.charCodeAt(0);
const KEY_C: PhysicalKey = { keyCode: 67, code: 'KeyC' };

describe('characterKeysym', () => {
  it('writes every printable Latin-1 character in its Unicode form', () => {
    for (const ch of 'azAZ09!?-_:;"\'/\\@{}[]|~ßäÖ§µ²°') expect(characterKeysym(ch.charCodeAt(0))).toBe(u(ch));
  });

  it('leaves the space bar, keys that type nothing and other characters alone', () => {
    for (const k of [0x20, 0xff0d, 0xff08, 0xff09, 0xff51, 0xffbe, 0xffb1, CTRL, SHIFT, u('ش'), u('€')]) {
      expect(characterKeysym(k)).toBe(k);
    }
  });
});

describe('latinKey', () => {
  it('goes by the virtual key, which follows the Latin layout in use', () => {
    // The key right of T on a German keyboard: local programs undo with it.
    expect(latinKey({ keyCode: 90, code: 'KeyY' })).toBe('z');
    expect(latinKey({ keyCode: 53, code: 'Digit5' })).toBe('5');
  });

  it('falls back to the position when the browser has no virtual key', () => {
    expect(latinKey({ keyCode: 0, code: 'KeyV' })).toBe('v');
    expect(latinKey({ keyCode: 0, code: 'Digit0' })).toBe('0');
    expect(latinKey({ keyCode: 188, code: 'Comma' })).toBeNull();
  });
});

describe('createKeyTranslator', () => {
  const typed = { asCharacter: true };

  it('releases what it pressed, even when the modifier has changed in between', () => {
    const keys = createKeyTranslator();
    keys.down(CTRL, typed);
    expect(keys.down(0x63, typed)).toBe(0x63);
    keys.up(CTRL);
    expect(keys.up(0x63)).toBe(0x63);
    expect(keys.down(0x63, typed)).toBe(u('c'));
    keys.down(CTRL, typed);
    expect(keys.up(0x63)).toBe(u('c'));
  });

  it('presses keys for the shortcuts of Ctrl, Alt and Win, but not for Shift', () => {
    for (const modifier of [CTRL, 0xffe4, ALT, 0xffea, 0xffe7, 0xffeb]) {
      const keys = createKeyTranslator();
      keys.down(modifier, typed);
      expect(keys.down(0x7a, typed)).toBe(0x7a);
    }
    const keys = createKeyTranslator();
    keys.down(SHIFT, typed);
    expect(keys.down(0x5a, typed)).toBe(u('Z'));
  });

  it('finds the key of a shortcut under a layout without Latin letters', () => {
    const keys = createKeyTranslator();
    keys.down(CTRL, typed);
    expect(keys.down(u('ز'), { ...typed, key: KEY_C })).toBe(0x63);
    expect(keys.up(u('ز'))).toBe(0x63);
    keys.down(SHIFT, typed);
    expect(keys.down(u('ژ'), { ...typed, key: KEY_C })).toBe(0x43);
  });

  it('does so whichever way text is typed', () => {
    const keys = createKeyTranslator();
    keys.down(CTRL, { asCharacter: false });
    expect(keys.down(u('с'), { asCharacter: false, key: KEY_C })).toBe(0x63);
  });

  it("types with the desktop's layout when asked to", () => {
    const keys = createKeyTranslator();
    expect(keys.down(0x7a, { asCharacter: false })).toBe(0x7a);
  });
});

/**
 * The same through the real guacamole-common-js keyboard, wired like the viewer.
 * What `sent` lists is what guacd receives.
 */
type Listener = (e: Record<string, unknown>) => void;
let Guacamole: typeof import('guacamole-common-js').default;

beforeAll(async () => {
  // The library picks its quirks from `navigator.platform`. Pin Windows.
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
  Guacamole = (await import('guacamole-common-js')).default;
});
afterAll(() => {
  vi.unstubAllGlobals();
});

function desktop() {
  const listeners = new Map<string, Listener[]>();
  const doc = {
    addEventListener: (type: string, fn: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: () => {},
  };
  const keyboard = new Guacamole.Keyboard(doc as unknown as Document);
  const keys = createKeyTranslator();
  const sent: string[] = [];
  let key: PhysicalKey | null = null;
  const name = (k: number) => (k > 0x1000000 ? `“${String.fromCharCode(k - 0x1000000)}”` : k < 0xff ? `[${String.fromCharCode(k)}]` : k.toString(16));

  keyboard.onkeydown = (keysym) => {
    if (!forwardsToRemote(keysym)) return true;
    const out = keys.down(keysym, { asCharacter: true, key });
    sent.push(`+${name(out)}`);
    return keepsBrowserDefault(out);
  };
  keyboard.onkeyup = (keysym) => {
    if (forwardsToRemote(keysym)) sent.push(`-${name(keys.up(keysym))}`);
  };

  const fire = (type: string, init: Record<string, unknown>) => {
    const e: Record<string, unknown> & { defaultPrevented: boolean } = {
      type,
      defaultPrevented: false,
      location: 0,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      getModifierState: () => false,
      ...init,
    };
    e.preventDefault = () => {
      e.defaultPrevented = true;
    };
    if (type === 'keydown') key = { keyCode: init.keyCode as number, code: init.code as string };
    for (const fn of listeners.get(type) ?? []) fn(e);
    return e;
  };
  const stroke = (ch: string, code: string, keyCode: number, mods: Record<string, unknown> = {}) => {
    const fields = { key: ch, code, keyCode, which: keyCode, ...mods };
    const types = !mods.ctrlKey && !mods.altKey;
    const down = fire('keydown', fields);
    if (types && !down.defaultPrevented) {
      const cp = ch.charCodeAt(0);
      const press = fire('keypress', { ...fields, keyCode: cp, which: cp, charCode: cp });
      if (!press.defaultPrevented) fire('input', { data: ch, isComposing: false, inputType: 'insertText' });
    }
    fire('keyup', fields);
  };
  return { fire, stroke, sent };
}

describe('through guacamole-common-js', () => {
  it('types each character once, as a character', () => {
    const { stroke, sent } = desktop();
    stroke('z', 'KeyY', 90);
    stroke('ß', 'Minus', 219);
    stroke('ش', 'KeyA', 65);
    stroke(' ', 'Space', 32);
    expect(sent).toEqual(['+“z”', '-“z”', '+“ß”', '-“ß”', '+“ش”', '-“ش”', '+[ ]', '-[ ]']);
  });

  it('types a capital with Shift held', () => {
    const { fire, stroke, sent } = desktop();
    const shift = { key: 'Shift', code: 'ShiftLeft', keyCode: 16, which: 16, location: 1 };
    fire('keydown', { ...shift, shiftKey: true });
    stroke('Y', 'KeyZ', 89, { shiftKey: true });
    fire('keyup', shift);
    expect(sent).toEqual(['+ffe1', '+“Y”', '-“Y”', '-ffe1']);
  });

  it('copies with Ctrl+C under a Persian layout', () => {
    const { fire, stroke, sent } = desktop();
    const ctrl = { key: 'Control', code: 'ControlLeft', keyCode: 17, which: 17, location: 1 };
    fire('keydown', { ...ctrl, ctrlKey: true });
    stroke('ز', 'KeyC', 67, { ctrlKey: true });
    fire('keyup', ctrl);
    expect(sent).toEqual(['+ffe3', '+[c]', '-[c]', '-ffe3']);
  });

  it('types @ from AltGr+Q, not a shortcut', () => {
    // Windows reports AltGr as Ctrl+Alt.
    const { fire, sent } = desktop();
    const mods = { ctrlKey: true, altKey: true };
    fire('keydown', { key: 'Control', code: 'ControlLeft', keyCode: 17, which: 17, location: 1, ctrlKey: true });
    fire('keydown', { key: 'AltGraph', code: 'AltRight', keyCode: 18, which: 18, location: 2, ...mods });
    const q = { key: '@', code: 'KeyQ', keyCode: 81, which: 81, ...mods };
    fire('keydown', q);
    fire('keypress', { ...q, keyCode: 64, which: 64, charCode: 64 });
    fire('keyup', q);
    expect(sent.filter((s) => s.includes('@'))).toEqual(['+“@”', '-“@”']);
    expect(sent.indexOf('-ffe3')).toBeLessThan(sent.indexOf('+“@”'));
  });
});
