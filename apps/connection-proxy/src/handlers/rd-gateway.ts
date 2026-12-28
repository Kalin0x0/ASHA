import { EventEmitter } from 'node:events';
import { createLogger } from '@asha/logger';
import type { RawData, WebSocket } from 'ws';
import { isGatewayToken } from '../auth.js';
import { proxyEnv } from '../env.js';
import {
  AUTH_PAA,
  channelResponse,
  closeChannel,
  closeChannelResponse,
  dataPackets,
  handshakeResponse,
  type Packet,
  packet,
  PacketReader,
  parseData,
  parseHandshake,
  parseTunnelCreate,
  PKT,
  ProtocolError,
  STATUS,
  tunnelAuthResponse,
  tunnelResponse,
} from './rdg-protocol.js';
import { type Admission, admit, bridge, CLOSE_SESSION_ENDED, type TunnelClient, type TunnelStore } from './tunnel.js';

const log = createLogger('proxy:gateway');

/** From the first byte to the point where the desktop is dialled. */
const HANDSHAKE_MS = 30_000;
const API_TIMEOUT_MS = 10_000;
/** More than the four packets of a handshake never wait for an answer. */
const MAX_WAITING = 8;

/**
 * Be the Remote Desktop gateway that a downloaded `.rdp` file names, for any
 * client that speaks the protocol. It is the tunnel of the Windows app in other
 * clothes: the client's connection to Windows stays encrypted from end to end,
 * and the same rules decide who gets one.
 *
 * The token in the file is worth nothing here by itself. It is traded with the
 * API for a tunnel ticket on every connection, so a sign-out, an ended session
 * or a switched-off policy counts at once. And whichever host the client asks
 * for, it gets the one in the session record.
 */
export async function handleRdGateway(
  ws: WebSocket,
  store: TunnelStore,
  trade: (token: string) => Promise<string | null> = tradeToken,
): Promise<void> {
  const channel = new GatewayChannel(ws);
  const deadline = setTimeout(() => ws.close(1002, 'Handshake took too long'), HANDSHAKE_MS);
  try {
    await connect(channel, store, trade);
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'Gateway connection failed');
    ws.close(e instanceof ProtocolError ? 1002 : 1011, 'Connection failed');
  } finally {
    clearTimeout(deadline);
  }
}

async function connect(
  channel: GatewayChannel,
  store: TunnelStore,
  trade: (token: string) => Promise<string | null>,
): Promise<void> {
  if (!(parseHandshake(await channel.next(PKT.HANDSHAKE_REQUEST)) & AUTH_PAA)) {
    log.info('Remote Desktop client brought no connection file');
    return channel.refuse(handshakeResponse(STATUS.CAPABILITY_MISMATCH));
  }
  channel.reply(handshakeResponse(STATUS.OK));

  const token = parseTunnelCreate(await channel.next(PKT.TUNNEL_CREATE));
  let admission: Admission;
  try {
    const ticket = token && isGatewayToken(token) ? await trade(token) : null;
    if (!ticket) {
      log.info('Connection file no longer opens anything');
      return channel.refuse(tunnelResponse(STATUS.COOKIE_REJECTED));
    }
    admission = await admit(ticket, store);
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'No ticket for a connection file');
    return channel.refuse(tunnelResponse(STATUS.INTERNAL_ERROR));
  }
  channel.reply(tunnelResponse(STATUS.OK));

  await channel.next(PKT.TUNNEL_AUTH);
  channel.reply(tunnelAuthResponse(STATUS.OK));

  await channel.next(PKT.CHANNEL_CREATE);
  if (channel.readyState === channel.OPEN) bridge(channel, admission, store, () => channel.opened());
}

/** Null when the API says no. Throws when it says nothing, which is no reason to call a file invalid. */
async function tradeToken(token: string): Promise<string | null> {
  const res = await fetch(`${proxyEnv.apiUrl}/api/v1/native-client/gateway`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (res.ok) return ((await res.json()) as { ticket: string }).ticket;
  if (res.status >= 500 || res.status === 429) throw new Error(`API answered ${res.status}`);
  return null;
}

/** Unpacks what the client sends and packs what it gets, so that a bridge sees nothing but its bytes. */
class GatewayChannel extends EventEmitter implements TunnelClient {
  readonly OPEN: number;
  private readonly reader = new PacketReader();
  private readonly waiting: Packet[] = [];
  private wanted: ((packet: Packet | null) => void) | null = null;
  private open = false;

  constructor(private readonly ws: WebSocket) {
    super();
    this.OPEN = ws.OPEN;
    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (!isBinary) return;
      try {
        for (const p of this.reader.push(Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer))) {
          this.receive(p);
        }
      } catch (e) {
        log.warn({ err: (e as Error).message }, 'Unreadable gateway packet');
        ws.close(1002, 'Protocol error');
      }
    });
    // A close always follows, and that one is passed on.
    ws.on('error', () => undefined);
    ws.on('close', () => {
      this.wanted?.(null);
      this.emit('close');
    });
  }

  private receive(p: Packet): void {
    if (p.type === PKT.KEEPALIVE) return;
    if (this.open) {
      if (p.type === PKT.DATA) this.emit('message', parseData(p.body), true);
      if (p.type === PKT.CLOSE_CHANNEL) {
        this.reply(closeChannelResponse(STATUS.OK));
        this.ws.close(1000, 'Connection closed');
      }
      return;
    }
    if (this.wanted) {
      this.wanted(p);
      this.wanted = null;
    } else if (this.waiting.push(p) > MAX_WAITING) {
      throw new ProtocolError('Too many packets before the connection');
    }
  }

  /** The next packet of the handshake, which has to be of this type. */
  async next(type: number): Promise<Buffer> {
    const p =
      this.waiting.shift() ??
      (this.readyState === this.OPEN
        ? await new Promise<Packet | null>((resolve) => {
            this.wanted = resolve;
          })
        : null);
    if (!p) throw new ProtocolError('Client hung up');
    if (p.type !== type) throw new ProtocolError(`Expected packet ${type}, got ${p.type}`);
    return p.body;
  }

  reply(response: Buffer): void {
    if (this.readyState === this.OPEN) this.ws.send(response, { binary: true });
  }

  /** The response tells the client why, before the connection goes. */
  refuse(response: Buffer): void {
    this.reply(response);
    this.ws.close(1000, 'Refused');
  }

  opened(): void {
    this.open = true;
    this.reply(channelResponse(STATUS.OK));
  }

  get readyState(): number {
    return this.ws.readyState;
  }

  get bufferedAmount(): number {
    return this.ws.bufferedAmount;
  }

  pause(): void {
    this.ws.pause();
  }

  resume(): void {
    this.ws.resume();
  }

  /** The protocol's own keepalive, which every client answers. FreeRDP crashes on an empty WebSocket ping. */
  ping(): void {
    this.reply(packet(PKT.KEEPALIVE));
  }

  send(data: Buffer, options: { binary: true }, sent: () => void): void {
    const packets = dataPackets(data);
    packets.forEach((p, i) => this.ws.send(p, options, i === packets.length - 1 ? sent : undefined));
  }

  close(code: number, reason: string): void {
    if (!this.open) this.reply(channelResponse(STATUS.HOST_UNREACHABLE));
    else this.reply(closeChannel(code === CLOSE_SESSION_ENDED ? STATUS.ENDED_BY_ADMIN : STATUS.GRACEFUL_DISCONNECT));
    this.ws.close(code, reason);
  }
}
