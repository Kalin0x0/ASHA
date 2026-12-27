import { once } from 'node:events';
import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loopbackFor, openTunnel, type Socket, type Tunnel, type TunnelOptions } from './tunnel';

/** A server that is under the control of the test. */
class FakeSocket implements Socket {
  static all: FakeSocket[] = [];
  binaryType = 'blob';
  readyState = 0;
  bufferedAmount = 0;
  sent: Buffer[] = [];
  closed = false;
  onopen: Socket['onopen'] = null;
  onmessage: Socket['onmessage'] = null;
  onclose: Socket['onclose'] = null;
  onerror: Socket['onerror'] = null;

  constructor(
    readonly url: string,
    readonly headers: Record<string, string>,
  ) {
    FakeSocket.all.push(this);
  }
  send(data: Uint8Array) {
    this.sent.push(Buffer.from(data));
  }
  close() {
    this.closed = true;
  }
  accept() {
    this.readyState = 1;
    this.onopen?.({} as never);
  }
  receive(text: string) {
    this.onmessage?.({ data: new TextEncoder().encode(text).buffer } as never);
  }
  hangUp(code: number, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason } as never);
  }
  get text() {
    return Buffer.concat(this.sent).toString();
  }
}

const HOST = '127.0.0.1';
let tunnel: Tunnel | undefined;
const clients: net.Socket[] = [];

async function open(options: Partial<TunnelOptions> = {}) {
  let n = 0;
  tunnel = await openTunnel({
    host: HOST,
    ticket: async () => ({ ticket: `t${++n}`, url: 'wss://asha.example.com/proxy/tunnel/k1' }),
    dial: (url, headers) => new FakeSocket(url, headers),
    ...options,
  });
  return tunnel;
}

async function dial(port: number) {
  const client = net.connect(port, HOST);
  clients.push(client);
  client.on('error', () => undefined);
  await once(client, 'connect');
  return client;
}

const remote = (n: number) => vi.waitFor(() => FakeSocket.all[n] ?? Promise.reject(new Error(`no connection ${n}`)));

afterEach(() => {
  for (const c of clients.splice(0)) c.destroy();
  tunnel?.close();
  FakeSocket.all = [];
});

describe('openTunnel', () => {
  it('shows the ticket and keeps what the client says before the server is there', async () => {
    const { port } = await open();
    const client = await dial(port);
    client.write('hello');
    const socket = await remote(0);
    expect(socket.headers).toEqual({ Authorization: 'Bearer t1' });
    expect(socket.sent).toEqual([]);

    socket.accept();
    await vi.waitFor(() => expect(socket.text).toBe('hello'));

    const answer = once(client, 'data');
    socket.receive('welcome');
    expect(String((await answer)[0])).toBe('welcome');
  });

  it('gets a new ticket for every redial', async () => {
    const { port } = await open();
    const first = await dial(port);
    (await remote(0)).accept();
    first.destroy();
    await vi.waitFor(() => expect(FakeSocket.all[0]?.closed).toBe(true));

    await dial(port);
    expect((await remote(1)).headers).toEqual({ Authorization: 'Bearer t2' });
  });

  it('turns a second client away and leaves the first alone', async () => {
    const { port } = await open();
    const first = await dial(port);
    (await remote(0)).accept();
    const second = await dial(port);
    await once(second, 'close');
    expect(FakeSocket.all).toHaveLength(1);
    expect(first.destroyed).toBe(false);
  });

  it('delivers the last words before hanging up, and says why', async () => {
    const onError = vi.fn();
    const { port } = await open({ onError });
    const client = await dial(port);
    const socket = await remote(0);
    socket.accept();
    const heard: Buffer[] = [];
    client.on('data', (d) => heard.push(d));
    socket.receive('bye');
    socket.hangUp(4011, 'Session ended');
    await once(client, 'close');
    expect(Buffer.concat(heard).toString()).toBe('bye');
    expect(onError).toHaveBeenCalledWith('Session ended');
  });

  it('hangs up when there is no ticket', async () => {
    const onError = vi.fn();
    const { port } = await open({ ticket: () => Promise.reject(new Error('Not signed in')), onError });
    await once(await dial(port), 'close');
    expect(onError).toHaveBeenCalledWith('Not signed in');
    expect(FakeSocket.all).toEqual([]);
  });

  it('says so when the desktop is gone, before and during a connection', async () => {
    const onOver = vi.fn();
    const { port } = await open({ ticket: async () => null, onOver });
    await once(await dial(port), 'close');
    expect(onOver).toHaveBeenCalledTimes(1);
    expect(FakeSocket.all).toEqual([]);
    tunnel?.close();

    const second = await open({ onOver });
    (await dial(second.port)).resume();
    (await remote(0)).hangUp(1006);
    expect(onOver).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(FakeSocket.all[0]?.closed).toBe(true));
    await dial(second.port);
    (await remote(1)).hangUp(4011, 'Session ended');
    expect(onOver).toHaveBeenCalledTimes(2);
  });

  it('makes a fast client wait for a slow line', async () => {
    const { port } = await open();
    const client = await dial(port);
    const socket = await remote(0);
    socket.accept();
    socket.bufferedAmount = 8 * 1024 * 1024;
    client.write('a');
    await vi.waitFor(() => expect(socket.text).toBe('a'));
    client.write('b');
    await new Promise((r) => setTimeout(r, 60));
    expect(socket.text).toBe('a');
    socket.bufferedAmount = 0;
    await vi.waitFor(() => expect(socket.text).toBe('ab'));
  });

  it('is gone from the network once closed', async () => {
    const { port, close } = await open();
    const client = await dial(port);
    const gone = once(client, 'close');
    close();
    await gone;
    const again = net.connect(port, HOST);
    const [error] = (await once(again, 'error')) as [NodeJS.ErrnoException];
    expect(error.code).toBe('ECONNREFUSED');
  });
});

it('gives every desktop its own loopback address, and the same one next time', () => {
  const addresses = Array.from({ length: 200 }, (_, i) => loopbackFor(`https://asha.example.com ws${i}`));
  expect(new Set(addresses).size).toBeGreaterThan(195);
  for (const a of addresses) expect(a).toMatch(/^127\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.([1-9]\d{0,2})$/);
  expect(loopbackFor('x')).toBe(loopbackFor('x'));
});
