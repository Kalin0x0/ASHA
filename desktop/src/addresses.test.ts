import { describe, expect, it } from 'vitest';
import {
  isOnServer,
  isViewer,
  isWebLink,
  leavesViewer,
  linkForWorkspace,
  serverOrigin,
  tunnelUrl,
  viewerKey,
  workspaceFromLink,
} from './addresses';

const ORIGIN = 'https://asha.example.com';

describe('serverOrigin', () => {
  it.each([
    ['asha.example.com', ORIGIN],
    ['  https://asha.example.com/login?next=/  ', ORIGIN],
    ['asha.example.com:8443', 'https://asha.example.com:8443'],
    ['http://localhost:3000', 'http://localhost:3000'],
    ['http://127.0.0.1:3000/', 'http://127.0.0.1:3000'],
  ])('reads %s', (input, origin) => expect(serverOrigin(input)).toBe(origin));

  it.each([
    [''],
    ['not an address'],
    // The sign-in would cross the network readable.
    ['http://asha.example.com'],
    ['http://127.0.0.1.example.com'],
    ['https://user:secret@asha.example.com'],
    ['javascript:alert(1)'],
    ['file:///C:/Windows'],
  ])('refuses %s', (input) => expect(serverOrigin(input)).toBeNull());
});

describe('desktop windows', () => {
  it('recognises the pages that show a desktop', () => {
    expect(isViewer(`${ORIGIN}/connect/abc`)).toBe(true);
    expect(isViewer(`${ORIGIN}/session/abc?x=1`)).toBe(true);
    expect(isViewer(`${ORIGIN}/`)).toBe(false);
    expect(isViewer(`${ORIGIN}/sessions`)).toBe(false);
  });

  it('knows the same desktop by its path', () => {
    expect(viewerKey(`${ORIGIN}/connect/abc?x=1`)).toBe(viewerKey(`${ORIGIN}/connect/abc/`));
  });

  it('leaves for the portal, but not to sign in again', () => {
    expect(leavesViewer(`${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(leavesViewer(`${ORIGIN}/workstation`, ORIGIN)).toBe(true);
    expect(leavesViewer(`${ORIGIN}/login?next=/connect/abc`, ORIGIN)).toBe(false);
    expect(leavesViewer('about:blank', ORIGIN)).toBe(false);
    expect(leavesViewer('https://login.example.org/', ORIGIN)).toBe(false);
  });
});

it('does not mistake a lookalike for the server', () => {
  expect(isOnServer(`${ORIGIN}/x`, ORIGIN)).toBe(true);
  expect(isOnServer('https://asha.example.com.evil.test/', ORIGIN)).toBe(false);
  expect(isOnServer('http://asha.example.com/', ORIGIN)).toBe(false);
});

it('hands only web links to the browser', () => {
  expect(isWebLink('https://example.org')).toBe(true);
  for (const url of ['file:///C:/x.exe', 'ms-settings:', 'asha://open/x', 'nonsense']) expect(isWebLink(url)).toBe(false);
});

it('reads links to a desktop and nothing else', () => {
  expect(workspaceFromLink(linkForWorkspace('cm1_x-2'))).toBe('cm1_x-2');
  // Windows adds the slash when a browser passes the link on.
  expect(workspaceFromLink('asha://open/cm1/')).toBe('cm1');
  for (const link of ['asha://open/', 'asha://open/a/b', 'asha://other/a', 'asha://open/a"--flag', 'https://open/a']) {
    expect(workspaceFromLink(link)).toBeNull();
  }
});

it('keeps tunnels on the server', () => {
  expect(tunnelUrl(ORIGIN, '/proxy/tunnel/abc1')).toBe('wss://asha.example.com/proxy/tunnel/abc1');
  expect(tunnelUrl('http://localhost:3000', '/proxy/tunnel/abc1')).toBe('ws://localhost:3000/proxy/tunnel/abc1');
  for (const path of ['.evil.test/proxy/tunnel/a', '/proxy/tunnel/../../x', '/proxy/tunnel/a?b=c', '/other']) {
    expect(tunnelUrl(ORIGIN, path)).toBeNull();
  }
});
