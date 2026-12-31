import { describe, expect, it } from 'vitest';
import { type NativeRequest, readDesktops, readNativeRequest, readTicket } from './bridge';
import { parseSettings } from './settings';
import { pickLanguage, stringsFor } from './strings';
import { windowSettings } from './window-settings';

const OPTIONS = { multimon: true, clipboard: true, drives: false, printers: true, smartcards: false, microphone: false };
const REQUEST: NativeRequest = {
  sessionId: 'sess1',
  desktopId: 'ws1',
  name: 'Accounting',
  user: 'CORP\\ada',
  nla: true,
  options: OPTIONS,
  screens: ['2528732444', '-7'],
  ticket: 'aaa.bbb.ccc',
  path: '/proxy/tunnel/k1',
};

describe('readNativeRequest', () => {
  it('takes a complete request as it is', () => {
    expect(readNativeRequest(REQUEST)).toEqual(REQUEST);
  });

  it.each([
    ['nothing', null],
    ['no session', { ...REQUEST, sessionId: undefined }],
    ['a session id with a path in it', { ...REQUEST, sessionId: '../x' }],
    ['no name', { ...REQUEST, name: '' }],
    ['a ticket that would end the header', { ...REQUEST, ticket: 'a.b.c\r\nX: 1' }],
  ])('refuses %s', (_name, value) => expect(readNativeRequest(value)).toBeNull());

  it('shares nothing that was not asked for', () => {
    const { options } = readNativeRequest({ ...REQUEST, options: { drives: 'yes', clipboard: 1 } })!;
    expect(Object.values(options)).toEqual([false, false, false, false, false, false]);
  });

  it('uses every screen when an older page names none, and drops what is not one', () => {
    const { screens: _, ...older } = REQUEST;
    expect(readNativeRequest(older)?.screens).toEqual([]);
    expect(readNativeRequest({ ...REQUEST, screens: ['1', 2, 'x', '3\nport=1'] })?.screens).toEqual(['1']);
  });
});

it('gives the desktop window one setting per line, whatever the name contains', () => {
  const request = readNativeRequest({ ...REQUEST, name: 'Books\nport=1' })!;
  const text = windowSettings(request, { host: '127.70.1.2', port: 50123, screens: [{ x: 1720, y: 720 }, { x: -960, y: 657 }] }, { systemKeys: true }, stringsFor('de'), false);
  const lines = text.split('\n');
  expect(lines.slice(-2)).toEqual(['', '']);
  expect(lines.filter((l) => l.startsWith('port='))).toEqual(['port=50123']);
  expect(lines).toContain('title=Books port=1');
  expect(lines).toContain('user=CORP\\ada');
  expect(lines).toContain('screens=1720,720;-960,657');
  // An empty line ends the settings, so there must be no other one.
  expect(lines.indexOf('')).toBe(lines.length - 2);
});

it('sends the texts of the monitor choice with their places for numbers', () => {
  for (const language of ['en', 'de', 'fa'] as const) {
    const place = { host: '127.70.1.2', port: 50123, screens: [] };
    const lines = windowSettings(REQUEST, place, { systemKeys: true }, stringsFor(language), language === 'fa').split('\n');
    expect(lines.find((l) => l.startsWith('text.screen='))).toContain('{0}');
    expect(lines.find((l) => l.startsWith('text.screensSome='))).toMatch(/\{0\}.*\{1\}|\{1\}.*\{0\}/);
  }
});

it('reads a renewed ticket', () => {
  expect(readTicket({ ticket: 'a.b.c', path: '/p', extra: 1 })).toEqual({ ticket: 'a.b.c', path: '/p' });
  expect(readTicket({ ticket: 'a.b.c' })).toBeNull();
});

it('keeps the desktop list clean', () => {
  expect(readDesktops('x')).toEqual([]);
  expect(readDesktops([{ id: 'a', name: 'A' }, { id: 'a', name: 'again' }, null, { id: '"--x', name: 'B' }, { id: 'c' }])).toEqual([
    { id: 'a', name: 'A' },
  ]);
});

describe('parseSettings', () => {
  it('starts without a server when there is no file or a broken one', () => {
    for (const text of ['', '{', 'null', '[]']) expect(parseSettings(text)).toMatchObject({ server: null, tray: true });
  });

  it('drops what does not belong there', () => {
    const s = parseSettings(
      JSON.stringify({ server: 'http://asha.example.com', tray: 'no', systemKeys: false, viewer: { x: 1, width: '9', maximized: true } }),
    );
    expect(s).toMatchObject({ server: null, tray: true, systemKeys: false, viewer: { x: 1, maximized: true } });
    expect(s.viewer).not.toHaveProperty('width');
  });
});

it('speaks the first language it knows', () => {
  expect(pickLanguage(['fr-FR', 'de-AT', 'en-US'])).toBe('de');
  expect(pickLanguage(['fa-IR'])).toBe('fa');
  expect(pickLanguage(['fr'])).toBe('en');
});
