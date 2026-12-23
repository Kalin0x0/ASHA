import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { attachTextEntry } from './touch-keyboard';

/**
 * The viewer's whole keyboard stack — the real guacamole-common-js keyboard on
 * `document` plus the text-entry bridge on the hidden sink — driven with the
 * event order Chrome on Android produced for GBoard. The library listens to key
 * events in the capture phase and to `input`/`compositionend` in the bubble
 * phase, so the fake page dispatches in that order: document capture, sink,
 * document bubble.
 */

interface FakeEvent {
  type: string;
  defaultPrevented: boolean;
  stopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  [field: string]: unknown;
}
type Listener = (e: FakeEvent) => void;

function fakePage() {
  const docCapture = new Map<string, Listener[]>();
  const docBubble = new Map<string, Listener[]>();
  const onSink = new Map<string, Listener[]>();
  const add = (map: Map<string, Listener[]>, type: string, fn: Listener) => map.set(type, [...(map.get(type) ?? []), fn]);
  const remove = (map: Map<string, Listener[]>, type: string, fn: Listener) =>
    map.set(
      type,
      (map.get(type) ?? []).filter((l) => l !== fn),
    );
  const doc = {
    addEventListener: (type: string, fn: Listener, capture?: boolean) => add(capture ? docCapture : docBubble, type, fn),
    removeEventListener: (type: string, fn: Listener, capture?: boolean) =>
      remove(capture ? docCapture : docBubble, type, fn),
  };
  const sink = {
    value: '',
    addEventListener: (type: string, fn: Listener) => add(onSink, type, fn),
    removeEventListener: (type: string, fn: Listener) => remove(onSink, type, fn),
  };
  /** Dispatch an event targeted at the sink. */
  const fire = (type: string, init: Record<string, unknown> = {}): FakeEvent => {
    const e: FakeEvent = {
      type,
      defaultPrevented: false,
      stopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.stopped = true;
      },
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      getModifierState: () => false,
      ...init,
    };
    for (const stage of [docCapture, onSink, docBubble]) {
      for (const fn of [...(stage.get(type) ?? [])]) fn(e);
      if (e.stopped) break;
    }
    return e;
  };
  return { doc, sink: sink as unknown as HTMLTextAreaElement, fire };
}

type Page = ReturnType<typeof fakePage>;

/** GBoard tapping one key, as recorded on Chrome for Android: a keydown nobody can name, then the text. */
function gboardKey(page: Page, text: string) {
  page.fire('keydown', { key: 'Unidentified', keyCode: 229, which: 229, isComposing: false });
  page.fire('beforeinput', { inputType: 'insertText', data: text, isComposing: false });
  page.sink.value += text;
  page.fire('input', { inputType: 'insertText', data: text, isComposing: false });
  page.fire('keyup', { key: 'Unidentified', keyCode: 229, which: 229, isComposing: false });
}

/** A keyboard that composes the word first (Samsung, SwiftKey, IMEs), then commits it. */
function composeWord(page: Page, word: string) {
  for (let i = 1; i <= word.length; i++) {
    const draft = word.slice(0, i);
    page.fire('keydown', { key: 'Unidentified', keyCode: 229, which: 229, isComposing: i > 1 });
    if (i === 1) page.fire('compositionstart', { data: '' });
    page.fire('compositionupdate', { data: draft });
    page.sink.value = draft;
    page.fire('input', { inputType: 'insertCompositionText', data: draft, isComposing: true });
    page.fire('keyup', { key: 'Unidentified', keyCode: 229, which: 229, isComposing: true });
  }
  page.fire('compositionend', { data: word });
}

/** A hardware key while the sink has focus, as Chrome delivers it. */
function hardwareKey(page: Page, key: string, keyCode: number) {
  const fields = { key, keyCode, which: keyCode, location: 0, isComposing: false };
  const down = page.fire('keydown', fields);
  if (!down.defaultPrevented && key.length === 1) {
    const code = key.charCodeAt(0);
    const press = page.fire('keypress', { ...fields, keyCode: code, which: code, charCode: code });
    if (!press.defaultPrevented) page.fire('input', { inputType: 'insertText', data: key, isComposing: false });
  }
  page.fire('keyup', fields);
}

let Guacamole: typeof import('guacamole-common-js').default;

beforeAll(async () => {
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {
    platform: 'Linux armv8l',
    userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36',
  });
  Guacamole = (await import('guacamole-common-js')).default;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** The viewer's wiring: what reaches the desktop, as key presses (releases left out). */
function viewer(withBridge = true) {
  const page = fakePage();
  const pressed: string[] = [];
  const keyboard = new Guacamole.Keyboard(page.doc as unknown as Document);
  keyboard.onkeydown = (keysym) => {
    pressed.push(String.fromCodePoint(keysym > 0xff ? keysym & 0xffff : keysym));
    return true;
  };
  keyboard.onkeyup = () => true;
  const entry = withBridge
    ? attachTextEntry({
        sink: page.sink,
        tap: (keysym) => pressed.push(String.fromCodePoint(keysym >= 0x01000000 ? keysym - 0x01000000 : keysym)),
      })
    : null;
  return { page, pressed, entry, typed: () => pressed.join('') };
}

describe('soft keyboard through the real Guacamole keyboard', () => {
  it('the library alone types the sink text on its own', () => {
    // Why the bridge has to stop the event: without it, this copy goes out too.
    const v = viewer(false);
    gboardKey(v.page, 'h');
    expect(v.typed()).toBe('h');
  });

  it('sends every GBoard character once', () => {
    const v = viewer();
    for (const ch of 'hallo 12') gboardKey(v.page, ch);
    expect(v.typed()).toBe('hallo 12');
  });

  it('sends a composed word once and keeps it in the sink until it is done', () => {
    const v = viewer();
    const page = v.page;
    page.fire('keydown', { key: 'Unidentified', keyCode: 229, which: 229, isComposing: false });
    page.fire('compositionstart', { data: '' });
    page.sink.value = 'ha';
    page.fire('input', { inputType: 'insertCompositionText', data: 'ha', isComposing: true });
    v.entry!.clear(); // the viewer's periodic drain
    expect(page.sink.value).toBe('ha');
    expect(v.typed()).toBe('');
    page.sink.value = 'hallo';
    page.fire('input', { inputType: 'insertCompositionText', data: 'hallo', isComposing: true });
    page.fire('compositionend', { data: 'hallo' });
    expect(v.typed()).toBe('hallo');
    expect(page.sink.value).toBe('');
  });

  it('types composed words and directly committed characters in a row', () => {
    const v = viewer();
    composeWord(v.page, 'hallo');
    gboardKey(v.page, ' ');
    composeWord(v.page, 'welt');
    gboardKey(v.page, '!');
    expect(v.typed()).toBe('hallo welt!');
  });

  it('does not send a word twice when the browser repeats it after compositionend', () => {
    const v = viewer();
    composeWord(v.page, 'salam');
    v.page.fire('input', { inputType: 'insertText', data: 'salam', isComposing: false });
    expect(v.typed()).toBe('salam');
  });

  it('still sends each hardware key once while the sink has focus', () => {
    const v = viewer();
    hardwareKey(v.page, 'a', 65);
    hardwareKey(v.page, 'b', 66);
    expect(v.typed()).toBe('ab');
  });

  it('sends GBoard Enter and Backspace once — they arrive as real keys', () => {
    const v = viewer();
    v.page.fire('keydown', { key: 'Enter', keyCode: 13, which: 13, isComposing: false });
    v.page.fire('beforeinput', { inputType: 'insertLineBreak', data: null, isComposing: false });
    v.page.fire('input', { inputType: 'insertLineBreak', data: null, isComposing: false });
    v.page.fire('keyup', { key: 'Enter', keyCode: 13, which: 13, isComposing: false });
    v.page.fire('keydown', { key: 'Backspace', keyCode: 8, which: 8, isComposing: false });
    v.page.fire('beforeinput', { inputType: 'deleteContentBackward', data: null, isComposing: false });
    v.page.fire('keyup', { key: 'Backspace', keyCode: 8, which: 8, isComposing: false });
    expect(v.pressed.map((k) => k.codePointAt(0))).toEqual([0xff0d, 0xff08]);
  });
});
