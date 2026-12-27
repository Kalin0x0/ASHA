import { createHash } from 'node:crypto';
import net, { type AddressInfo } from 'node:net';

const HANDSHAKE_MS = 15_000;
/** Unsent bytes at which the local side has to wait. */
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;
const DRAIN_MS = 10;

export interface Ticket {
  ticket: string;
  url: string;
}

/** The standard WebSocket, as far as a tunnel uses it. */
export interface Socket {
  binaryType: string;
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: Uint8Array): void;
  close(): void;
  onopen: ((e: never) => unknown) | null;
  onmessage: ((e: never) => unknown) | null;
  onclose: ((e: never) => unknown) | null;
  onerror: ((e: never) => unknown) | null;
}

const OPEN = 1;
/** The server's codes for a session that was ended, before or during the connection. */
const OVER = [4004, 4011];

export interface TunnelOptions {
  host: string;
  /**
   * One ticket per connection: called again whenever the client redials. Null
   * when there is no desktop left to connect to.
   */
  ticket: () => Promise<Ticket | null>;
  dial: (url: string, headers: Record<string, string>) => Socket;
  /** The desktop is gone; dialling again will not bring it back. */
  onOver?: () => void;
  onError?: (reason: string) => void;
}

export interface Tunnel {
  port: number;
  close(): void;
}

/**
 * A loopback address of its own for every desktop. Windows files saved sign-ins
 * under the address that was dialled, so with one address for all of them the
 * password of one desktop would be offered to the next.
 */
export function loopbackFor(desktop: string): string {
  const [a = 0, b = 0, c = 0] = createHash('sha256').update(desktop).digest();
  return `127.${64 + (a % 64)}.${b}.${1 + (c % 254)}`;
}

/**
 * The local end of a tunnel: a port on this computer that leads to one Windows
 * desktop. The Remote Desktop control can only dial an address, so it dials this.
 *
 * Open for as long as the desktop window is, and for one connection at a time.
 * A second one is somebody else: the control closes its old connection before it
 * redials.
 */
export function openTunnel(options: TunnelOptions): Promise<Tunnel> {
  let current: net.Socket | null = null;

  const server = net.createServer({ pauseOnConnect: true }, (local) => {
    if (current) {
      local.destroy();
      return;
    }
    current = local;
    local.setNoDelay(true);
    local.on('error', () => undefined);
    local.on('close', () => {
      if (current === local) current = null;
    });
    carry(local, options).catch((e: Error) => {
      options.onError?.(e.message);
      local.destroy();
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, options.host, () => {
      resolve({
        port: (server.address() as AddressInfo).port,
        close: () => {
          server.close();
          current?.destroy();
        },
      });
    });
  });
}

async function carry(local: net.Socket, { ticket, dial, onOver, onError }: TunnelOptions): Promise<void> {
  const next = await ticket();
  if (!next) {
    onOver?.();
    local.destroy();
    return;
  }
  if (local.destroyed) return;

  const remote = dial(next.url, { Authorization: `Bearer ${next.ticket}` });
  remote.binaryType = 'arraybuffer';
  const handshake = setTimeout(() => {
    onError?.('The server did not answer');
    local.destroy();
  }, HANDSHAKE_MS);
  let drain: ReturnType<typeof setTimeout> | undefined;

  // The standard interface has no event for an emptied buffer.
  const waitForRoom = () => {
    drain = setTimeout(() => {
      if (remote.bufferedAmount < LOW_WATER) local.resume();
      else waitForRoom();
    }, DRAIN_MS);
  };

  local.on('data', (chunk) => {
    if (remote.readyState !== OPEN) return;
    remote.send(chunk);
    if (remote.bufferedAmount > HIGH_WATER) {
      local.pause();
      waitForRoom();
    }
  });
  local.on('close', () => {
    clearTimeout(handshake);
    clearTimeout(drain);
    remote.close();
  });

  remote.onopen = () => {
    clearTimeout(handshake);
    // Windows' client speaks first; what it said has been waiting in the socket.
    local.resume();
  };
  remote.onmessage = (e: { data: ArrayBuffer }) => {
    if (!local.destroyed) local.write(Buffer.from(e.data));
  };
  remote.onerror = () => undefined; // always followed by a close
  remote.onclose = (e: { code: number; reason: string }) => {
    if (OVER.includes(e.code)) onOver?.();
    if (!local.destroyed && e.code !== 1000) onError?.(e.reason || `Connection lost (${e.code})`);
    // Let what has arrived reach the client before hanging up. Without a connection
    // the socket is still paused, and would never notice the client hanging up too.
    local.resume();
    local.end();
  };
}
