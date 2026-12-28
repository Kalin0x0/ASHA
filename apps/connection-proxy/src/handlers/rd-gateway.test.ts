import net, { type AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { proxyEnv } from '../env.js';
import { createGatewayServer } from '../gateway-server.js';
import type { SessionRecord } from '../session-store.js';
import { handleRdGateway } from './rd-gateway.js';
import { dataPackets, packet, PacketReader, parseData, PKT, STATUS, type Packet } from './rdg-protocol.js';
import type { TunnelStore } from './tunnel.js';

const sign = (claims: Record<string, unknown>) =>
  jwt.sign({ sub: 'u1', orgId: 'o1', sid: 's1', ...claims }, proxyEnv.jwtSecret, { expiresIn: 60 });
const FILE = () => sign({ typ: 'gateway', sessionId: 'sess1' });
let nr = 0;
const ticket = (claims: Record<string, unknown> = {}) => sign({ typ: 'native', kasmId: 'k1', jti: `t${nr++}`, ...claims });

const HANDSHAKE = packet(PKT.HANDSHAKE_REQUEST, Buffer.from('010000000200', 'hex'));
const TUNNEL_AUTH = packet(PKT.TUNNEL_AUTH, Buffer.from('000004005000430000', 'hex'));
/** Asks for a host that has nothing to do with the session. */
const CHANNEL_CREATE = packet(PKT.CHANNEL_CREATE, Buffer.concat([Buffer.from('01003d0d03001000', 'hex'), Buffer.from('evil.ex\0', 'utf16le')]));
const tunnelCreate = (token: string) => {
  const text = Buffer.from(`${token}\0`, 'utf16le');
  const head = Buffer.from('3f000000010000000000', 'hex');
  head.writeUInt16LE(text.length, 8);
  return packet(PKT.TUNNEL_CREATE, Buffer.concat([head, text]));
};

describe('Remote Desktop gateway', () => {
  let host: net.Server;
  let gateway: ReturnType<typeof createGatewayServer>;
  let record: SessionRecord | null;
  let store: { [K in keyof TunnelStore]: ReturnType<typeof vi.fn> };
  let trade: ReturnType<typeof vi.fn>;
  const sockets: net.Socket[] = [];
  const clients: WebSocket[] = [];

  beforeEach(async () => {
    // Answers with what it was sent, so both directions are covered at once.
    host = net.createServer((s) => {
      s.on('error', () => undefined);
      s.pipe(s);
    });
    await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve));
    record = {
      sessionId: 'sess1',
      kasmId: 'k1',
      orgId: 'o1',
      userId: 'u1',
      protocol: 'RDP',
      status: 'RUNNING',
      internalHost: '127.0.0.1',
      internalPort: (host.address() as AddressInfo).port,
    };
    store = {
      get: vi.fn(async () => record),
      takeTicket: vi.fn(async () => true),
      holdSession: vi.fn(async () => true),
      markStreamOpen: vi.fn(async () => undefined),
    };
    trade = vi.fn(async () => ticket());
    gateway = createGatewayServer((ws) => void handleRdGateway(ws, store as unknown as TunnelStore, trade as never));
    await new Promise<void>((resolve) => gateway.server.listen(0, '127.0.0.1', resolve));
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const s of sockets.splice(0)) s.destroy();
    for (const c of clients.splice(0)) c.terminate();
    gateway.server.close();
    host.close();
  });

  /** Dials the way mstsc does, with its own method, and returns the head of the answer. */
  const dial = async (
    { method = 'RDG_OUT_DATA', path = '/remoteDesktopGateway/', upgrade = true, pieces = 1 } = {},
  ): Promise<string> => {
    const socket = net.connect((gateway.server.address() as AddressInfo).port, '127.0.0.1');
    sockets.push(socket);
    const lines = [`${method} ${path} HTTP/1.1`, 'Host: asha.test', 'RDG-Connection-Id: {1}'];
    if (upgrade) {
      lines.push('Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==');
    }
    const request = `${lines.join('\r\n')}\r\n\r\n`;
    if (pieces === 1) socket.write(request);
    else for (const char of request) await new Promise((resolve) => socket.write(char, resolve));
    return new Promise((resolve) => {
      let got = '';
      socket.on('data', (d) => {
        got += d.toString('latin1');
        if (got.includes('\r\n\r\n')) resolve(got);
      });
      socket.on('close', () => resolve(got));
    });
  };

  /** A client that has its WebSocket: sends packets, collects the answers. */
  const client = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${(gateway.server.address() as AddressInfo).port}/remoteDesktopGateway/`, {
      finishRequest: (req) => {
        req.method = 'RDG_OUT_DATA';
        req.end();
      },
    });
    clients.push(ws);
    await new Promise((resolve, reject) => ws.on('open', resolve).on('error', reject));
    const reader = new PacketReader();
    const got: Packet[] = [];
    ws.on('message', (d) => got.push(...reader.push(d as Buffer)));
    const closed = new Promise<number>((resolve) => ws.on('close', resolve));
    const next = async () => {
      await vi.waitFor(() => expect(got.length).toBeGreaterThan(0), { timeout: 3000 });
      return got.shift()!;
    };
    const ask = async (p: Buffer) => {
      ws.send(p);
      return next();
    };
    return { ws, got, next, ask, closed };
  };
  const connected = async () => {
    const c = await client();
    await c.ask(HANDSHAKE);
    await c.ask(tunnelCreate(FILE()));
    await c.ask(TUNNEL_AUTH);
    const channel = await c.ask(CHANNEL_CREATE);
    expect(channel.type).toBe(PKT.CHANNEL_RESPONSE);
    return { ...c, status: channel.body.readUInt32LE(0) };
  };

  it('takes the method of Remote Desktop clients, in one piece or byte by byte', async () => {
    expect(await dial()).toMatch(/^HTTP\/1\.1 101 /);
    expect(await dial({ pieces: 2 })).toMatch(/^HTTP\/1\.1 101 /);
  });

  it.each([
    ['a client without WebSocket', { upgrade: false }, /^HTTP\/1\.1 426 /],
    ['another path', { path: '/session/k1' }, /^$/],
    ['another path without WebSocket', { method: 'GET', path: '/', upgrade: false }, /^HTTP\/1\.1 404 /],
    ['a method nobody knows', { method: 'RDG_IN_DATA' }, /^HTTP\/1\.1 400 /],
  ])('turns away %s', async (_name, options, answer) => {
    expect(await dial(options)).toMatch(answer);
  });

  it('connects to the host of the session, whatever host the client names', async () => {
    const c = await connected();
    expect(c.status).toBe(STATUS.OK);
    expect(trade).toHaveBeenCalledTimes(1);
    expect(store.takeTicket).toHaveBeenCalledTimes(1);
    expect(store.markStreamOpen).toHaveBeenCalledWith('k1', 's1');

    const payload = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 253));
    for (const p of dataPackets(payload)) c.ws.send(p);
    const parts: Buffer[] = [];
    while (Buffer.concat(parts).length < payload.length) parts.push(parseData((await c.next()).body));
    expect(Buffer.concat(parts).equals(payload)).toBe(true);
  });

  it('answers a client that hangs up, and drops the connection to the host', async () => {
    const gone = new Promise((resolve) => host.once('connection', (s) => s.once('close', resolve)));
    const c = await connected();
    c.ws.send(packet(PKT.KEEPALIVE));
    expect((await c.ask(packet(PKT.CLOSE_CHANNEL, Buffer.alloc(4)))).type).toBe(PKT.CLOSE_CHANNEL_RESPONSE);
    await gone;
  });

  it('keeps a quiet connection alive in the words of its own protocol', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const c = await connected();
    const pinged = vi.fn();
    c.ws.on('ping', pinged);
    vi.advanceTimersByTime(20_000);
    expect(await c.next()).toEqual({ type: PKT.KEEPALIVE, body: Buffer.alloc(0) });
    expect(pinged).not.toHaveBeenCalled();
  });

  it('says so when the session is ended behind it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const c = await connected();
    store.holdSession.mockResolvedValue(false);
    await vi.advanceTimersByTimeAsync(10_000);
    const bye = await c.next();
    expect(bye.type).toBe(PKT.CLOSE_CHANNEL);
    expect(bye.body.readUInt32LE(0)).toBe(STATUS.ENDED_BY_ADMIN);
  });

  it('says so when the desktop does not answer', async () => {
    record = { ...record!, internalPort: 1 };
    const c = await connected();
    expect(c.status).toBe(STATUS.HOST_UNREACHABLE);
    await c.closed;
  });

  it.each([
    ['an access token', () => sign({})],
    ['a tunnel ticket', () => ticket()],
    ['a token signed by somebody else', () => jwt.sign({ typ: 'gateway', sub: 'u1', orgId: 'o1' }, 'other')],
    ['an expired one', () => jwt.sign({ typ: 'gateway', sub: 'u1', orgId: 'o1', exp: 1 }, proxyEnv.jwtSecret)],
    ['nonsense', () => 'nonsense'],
  ])('refuses %s without asking the API', async (_name, token) => {
    const c = await client();
    await c.ask(HANDSHAKE);
    const answer = await c.ask(tunnelCreate(token()));
    expect(answer.type).toBe(PKT.TUNNEL_RESPONSE);
    expect(answer.body.readUInt32LE(2)).toBe(STATUS.COOKIE_REJECTED);
    expect(trade).not.toHaveBeenCalled();
    await c.closed;
  });

  it.each([
    ['the API says no', () => trade.mockResolvedValue(null), STATUS.COOKIE_REJECTED],
    ['the API is away', () => trade.mockRejectedValue(new Error('away')), STATUS.INTERNAL_ERROR],
    ['the session is gone', () => void (record = null), STATUS.INTERNAL_ERROR],
    ['the ticket is for somebody else', () => trade.mockResolvedValue(ticket({ sub: 'u2' })), STATUS.INTERNAL_ERROR],
  ])('opens nothing when %s', async (_name, arrange, status) => {
    arrange();
    const c = await client();
    await c.ask(HANDSHAKE);
    expect((await c.ask(tunnelCreate(FILE()))).body.readUInt32LE(2)).toBe(status);
    await c.closed;
  });

  it('refuses a client that offers no token', async () => {
    const c = await client();
    const answer = await c.ask(packet(PKT.HANDSHAKE_REQUEST, Buffer.from('010000000000', 'hex')));
    expect(answer.body.readUInt32LE(0)).toBe(STATUS.CAPABILITY_MISMATCH);
    await c.closed;
  });

  it('does not connect a client that skips the sign-in', async () => {
    const c = await client();
    await c.ask(HANDSHAKE);
    c.ws.send(CHANNEL_CREATE);
    expect(await c.closed).toBe(1002);
    expect(store.get).not.toHaveBeenCalled();
  });
});
