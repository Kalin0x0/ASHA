import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { proxyEnv } from '../env.js';
import type { SessionRecord } from '../session-store.js';
import { CLOSE_HOST_UNREACHABLE, CLOSE_SESSION_ENDED, handleTunnel, type TunnelStore } from './tunnel.js';

const CLAIMS = { sub: 'u1', orgId: 'o1', kasmId: 'k1', typ: 'native', jti: 't1', sid: 's1' };
const sign = (claims: Record<string, unknown> = {}, expiresIn = 60) =>
  jwt.sign({ ...CLAIMS, ...claims }, proxyEnv.jwtSecret, { expiresIn });

/** Answers with what it was sent, so both directions are covered at once. */
function echoHost(): Promise<net.Server> {
  const server = net.createServer((s) => {
    s.on('error', () => undefined);
    s.pipe(s);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

describe('handleTunnel', () => {
  let host: net.Server;
  let proxy: http.Server;
  let record: SessionRecord | null;
  let store: { [K in keyof TunnelStore]: ReturnType<typeof vi.fn> };
  const clients: WebSocket[] = [];

  beforeEach(async () => {
    host = await echoHost();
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
    const used = new Set<string>();
    store = {
      get: vi.fn(async () => record),
      takeTicket: vi.fn(async (jti: string) => !used.has(jti) && Boolean(used.add(jti))),
      holdSession: vi.fn(async () => true),
      markStreamOpen: vi.fn(async () => undefined),
    };
    const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
    proxy = http.createServer();
    proxy.on('upgrade', (req, socket, head) =>
      wss.handleUpgrade(req, socket, head, (ws) => void handleTunnel(ws, req, 'k1', store as unknown as TunnelStore)),
    );
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const c of clients.splice(0)) c.terminate();
    proxy.close();
    host.close();
  });

  const dial = (token?: string, query = '') => {
    const { port } = proxy.address() as AddressInfo;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/tunnel/k1${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    clients.push(ws);
    return ws;
  };
  const closed = (ws: WebSocket) =>
    new Promise<{ code: number; reason: string }>((resolve) =>
      ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() })),
    );
  const received = (ws: WebSocket, bytes: number) =>
    new Promise<Buffer>((resolve) => {
      const parts: Buffer[] = [];
      ws.on('message', (d) => {
        parts.push(d as Buffer);
        const all = Buffer.concat(parts);
        if (all.length >= bytes) resolve(all);
      });
    });

  it('carries bytes both ways, including those sent before the host answered', async () => {
    const ws = dial(sign());
    const echo = received(ws, 5);
    ws.on('open', () => ws.send(Buffer.from('hello')));
    expect((await echo).toString()).toBe('hello');
    expect(store.markStreamOpen).toHaveBeenCalledWith('k1', 's1');
  });

  it('delivers a large transfer complete and in order', async () => {
    const payload = Buffer.alloc(12 * 1024 * 1024);
    for (let i = 0; i < payload.length; i += 4) payload.writeUInt32LE(i, i);
    const ws = dial(sign());
    const echo = received(ws, payload.length);
    ws.on('open', () => {
      for (let at = 0; at < payload.length; at += 64 * 1024) ws.send(payload.subarray(at, at + 64 * 1024));
    });
    expect((await echo).equals(payload)).toBe(true);
  });

  it('takes a ticket once', async () => {
    const token = sign();
    const first = dial(token);
    await new Promise((resolve) => first.on('open', resolve));
    await vi.waitFor(() => expect(store.get).toHaveBeenCalledTimes(1));
    expect(await closed(dial(token))).toEqual({ code: 4003, reason: 'Ticket already used' });
  });

  it.each([
    ['an access token', { typ: undefined, jti: undefined, kasmId: undefined }],
    ['a watch token', { typ: 'watch', mode: 'control' }],
    ['a ticket for another session', { kasmId: 'k2' }],
    ['a ticket that cannot be crossed off', { jti: undefined }],
    ['a ticket of another person', { sub: 'u2' }],
    ['a ticket of another organization', { orgId: 'o2' }],
  ])('refuses %s', async (_name, claims) => {
    expect((await closed(dial(sign(claims)))).code).toBe(4003);
  });

  it('refuses an expired ticket', async () => {
    expect((await closed(dial(sign({}, -5)))).code).toBe(4003);
  });

  it('does not read a ticket from the address, where it would end up in logs', async () => {
    expect((await closed(dial(undefined, `?token=${sign()}`))).code).toBe(4001);
  });

  it('serves Windows desktops only', async () => {
    record = { ...record!, protocol: 'SSH' };
    expect((await closed(dial(sign()))).code).toBe(4000);
  });

  it('says when the host does not answer', async () => {
    const gone = await echoHost();
    const { port } = gone.address() as AddressInfo;
    await new Promise((resolve) => gone.close(resolve));
    record = { ...record!, internalPort: port };
    expect((await closed(dial(sign()))).code).toBe(CLOSE_HOST_UNREACHABLE);
  });

  it('ends with the session, and not because Redis went quiet', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const ws = dial(sign());
    const end = closed(ws);
    await vi.waitFor(() => expect(store.markStreamOpen).toHaveBeenCalled());

    store.holdSession.mockResolvedValueOnce(null);
    vi.advanceTimersByTime(10_000);
    await vi.waitFor(() => expect(store.holdSession).toHaveBeenCalledTimes(1));
    expect(ws.readyState).toBe(WebSocket.OPEN);

    await new Promise((resolve) => setImmediate(resolve));
    store.holdSession.mockResolvedValueOnce(false);
    vi.advanceTimersByTime(10_000);
    expect((await end).code).toBe(CLOSE_SESSION_ENDED);
  });

  it('hangs up on the host when the app is gone', async () => {
    const left = new Promise<void>((resolve) => host.on('connection', (s) => s.on('close', () => resolve())));
    const ws = dial(sign());
    await vi.waitFor(() => expect(store.markStreamOpen).toHaveBeenCalled());
    ws.terminate();
    await left;
  });
});
