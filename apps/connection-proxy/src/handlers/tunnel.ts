import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import { createLogger } from '@asha/logger';
import type { RawData, WebSocket } from 'ws';
import { AuthError, verifyNativeTicket } from '../auth.js';
import type { SessionRecord } from '../session-store.js';

const log = createLogger('proxy:tunnel');

/** The Windows host did not answer. The app offers another try instead of a new sign-in. */
export const CLOSE_HOST_UNREACHABLE = 4010;
/** The session was ended while the tunnel was open. */
export const CLOSE_SESSION_ENDED = 4011;

const CONNECT_TIMEOUT_MS = 10_000;
/** How often the session behind an open tunnel is looked up. */
const SESSION_POLL_MS = 10_000;
/** An idle desktop sends nothing, and reverse proxies drop a silent socket after a minute. */
const PING_MS = 20_000;
/** Unsent bytes at which the faster side has to wait. */
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;

/** The part of the store a tunnel needs. */
export interface TunnelStore {
  get(kasmId: string): Promise<SessionRecord | null>;
  /** True only for the first caller. An unreachable Redis counts as a refusal. */
  takeTicket(jti: string): Promise<boolean>;
  /** Keep the session dialable; false once it is gone, null when unknown. */
  holdSession(kasmId: string): Promise<boolean | null>;
  markStreamOpen(kasmId: string, sid: string): Promise<void>;
}

/**
 * Carry one Remote Desktop connection of the Windows app to its host.
 *
 * The bytes are the client's own TLS with Windows, so nothing in here can read,
 * filter or draw on them. Whether that is acceptable was decided by the API when
 * it minted the ticket; this side only checks that the ticket is genuine, unused
 * and meant for this session. The target always comes from the session record,
 * never from the request.
 *
 * The ticket travels in the Authorization header, which a web page cannot set on
 * a WebSocket. That keeps it out of access logs and keeps browsers out of here.
 */
export async function handleTunnel(
  ws: WebSocket,
  req: IncomingMessage,
  kasmId: string,
  store: TunnelStore,
): Promise<void> {
  // The client speaks first in RDP, and it does so while we are still looking
  // things up. Paused, those bytes wait in the socket instead of getting lost.
  ws.pause();
  const refuse = (code: number, reason: string) => {
    ws.resume();
    ws.close(code, reason);
  };

  const header = req.headers.authorization;
  const raw = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  if (!raw) return refuse(4001, 'Missing ticket');

  let admission: Admission;
  try {
    admission = await admit(raw, store, kasmId);
  } catch (e) {
    if (e instanceof Refusal) return refuse(e.code, e.message);
    throw e;
  }

  // Whoever hung up in the meantime does not need a connection to the host.
  if (ws.readyState !== ws.OPEN) return;
  bridge(ws, admission, store);
}

/** A connection that may be made: which session, for which sign-in, to which host. */
export interface Admission {
  kasmId: string;
  sid?: string;
  target: { host: string; port: number };
}

/** Why a ticket opens nothing, with the code the WebSocket is closed with. */
export class Refusal extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** Use up a ticket and look up where it leads. `kasmId`: the session the client asked for, if it named one. */
export async function admit(raw: string, store: TunnelStore, kasmId?: string): Promise<Admission> {
  let ticket;
  try {
    ticket = verifyNativeTicket(raw);
  } catch (e) {
    log.warn({ kasmId, err: (e as Error).message }, 'Tunnel ticket rejected');
    throw new Refusal(4003, e instanceof AuthError ? e.message : 'Auth error');
  }
  const seen = { kasmId: kasmId ?? ticket.kasmId, userId: ticket.sub };
  if (ticket.kasmId !== seen.kasmId) {
    log.warn(seen, 'Tunnel ticket is for another session');
    throw new Refusal(4003, 'Unauthorized');
  }
  if (!(await store.takeTicket(ticket.jti))) {
    log.warn(seen, 'Tunnel ticket already used');
    throw new Refusal(4003, 'Ticket already used');
  }

  const session = await store.get(ticket.kasmId);
  if (!session) throw new Refusal(4004, 'Session not found or not yet ready');
  if (session.orgId !== ticket.orgId || session.userId !== ticket.sub) {
    log.warn(seen, 'Tunnel ticket does not belong to the session owner');
    throw new Refusal(4003, 'Unauthorized');
  }
  if (session.protocol !== 'RDP' || !session.internalHost) throw new Refusal(4000, 'Not a Windows desktop');
  return {
    kasmId: ticket.kasmId,
    sid: ticket.sid,
    target: { host: session.internalHost, port: session.internalPort ?? 3389 },
  };
}

/** The client's end of a bridge: the app's WebSocket as it is, or a gateway channel on top of one. */
export interface TunnelClient {
  readonly readyState: number;
  readonly OPEN: number;
  readonly bufferedAmount: number;
  pause(): void;
  resume(): void;
  ping(): void;
  send(data: Buffer, options: { binary: true }, sent: () => void): void;
  close(code: number, reason: string): void;
  on(event: 'message', listener: (data: RawData, isBinary: boolean) => void): unknown;
  on(event: 'close' | 'error', listener: () => void): unknown;
}

export function bridge(
  ws: TunnelClient,
  { kasmId, sid, target }: Admission,
  store: Pick<TunnelStore, 'holdSession' | 'markStreamOpen'>,
  onConnected?: () => void,
): void {
  const socket = net.connect({ host: target.host, port: target.port });
  socket.setNoDelay(true);
  socket.setTimeout(CONNECT_TIMEOUT_MS);

  const startedAt = Date.now();
  let connected = false;
  let up = 0;
  let down = 0;
  let checking = false;
  const timers: Array<ReturnType<typeof setInterval>> = [];

  const finish = (code: number, reason: string) => {
    for (const t of timers.splice(0)) clearInterval(t);
    socket.destroy();
    if (ws.readyState === ws.OPEN) {
      // A paused socket never reads the close frame that answers this one.
      ws.resume();
      ws.close(code, reason);
    }
  };

  socket.on('connect', () => {
    connected = true;
    socket.setTimeout(0);
    socket.setKeepAlive(true, 30_000);
    log.info({ kasmId }, 'Tunnel open');
    onConnected?.();
    ws.resume();
    timers.push(
      setInterval(() => {
        if (ws.readyState === ws.OPEN) ws.ping();
      }, PING_MS),
      setInterval(() => {
        if (checking) return;
        checking = true;
        void store
          .holdSession(kasmId)
          .then((alive) => {
            // An outage of Redis is no reason to throw somebody off their desktop.
            if (alive === false) finish(CLOSE_SESSION_ENDED, 'Session ended');
          })
          .finally(() => {
            checking = false;
          });
      }, SESSION_POLL_MS),
    );
    if (sid) {
      void store.markStreamOpen(kasmId, sid);
      timers.push(setInterval(() => void store.markStreamOpen(kasmId, sid), 60_000));
    }
  });

  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    const chunk = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
    up += chunk.length;
    if (!socket.write(chunk)) ws.pause();
  });
  socket.on('drain', () => ws.resume());

  socket.on('data', (chunk) => {
    down += chunk.length;
    ws.send(chunk, { binary: true }, () => {
      if (socket.isPaused() && ws.bufferedAmount < LOW_WATER) socket.resume();
    });
    if (ws.bufferedAmount > HIGH_WATER) socket.pause();
  });

  socket.on('timeout', () => finish(CLOSE_HOST_UNREACHABLE, 'Desktop did not answer'));
  socket.on('error', (e) => {
    if (!connected) {
      log.warn({ kasmId, err: e.message }, 'Desktop unreachable');
      finish(CLOSE_HOST_UNREACHABLE, 'Desktop did not answer');
    } else {
      finish(1000, 'Connection closed');
    }
  });
  socket.on('close', () => finish(1000, 'Connection closed'));
  ws.on('error', () => finish(1011, 'Tunnel error'));
  ws.on('close', () => {
    finish(1000, 'Connection closed');
    if (connected) {
      log.info({ kasmId, seconds: Math.round((Date.now() - startedAt) / 1000), up, down }, 'Tunnel closed');
    }
  });
}
