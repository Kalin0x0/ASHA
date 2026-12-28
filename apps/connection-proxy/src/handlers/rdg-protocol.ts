/**
 * The packets of the Remote Desktop Gateway protocol ([MS-TSGU], HTTP transport)
 * that one desktop needs. All of it is little-endian, behind a header of type,
 * two reserved bytes and the length of the whole packet.
 */
export const PKT = {
  HANDSHAKE_REQUEST: 0x1,
  HANDSHAKE_RESPONSE: 0x2,
  TUNNEL_CREATE: 0x4,
  TUNNEL_RESPONSE: 0x5,
  TUNNEL_AUTH: 0x6,
  TUNNEL_AUTH_RESPONSE: 0x7,
  CHANNEL_CREATE: 0x8,
  CHANNEL_RESPONSE: 0x9,
  DATA: 0xa,
  KEEPALIVE: 0xd,
  CLOSE_CHANNEL: 0x10,
  CLOSE_CHANNEL_RESPONSE: 0x11,
} as const;

/** What the client turns into the message its user reads. */
export const STATUS = {
  OK: 0,
  INTERNAL_ERROR: 0x800759d8,
  CAPABILITY_MISMATCH: 0x800759e9,
  COOKIE_REJECTED: 0x800759f8,
  HOST_UNREACHABLE: 0x000059dd,
  GRACEFUL_DISCONNECT: 0x000004ca,
  ENDED_BY_ADMIN: 0x000004d4,
} as const;

/** The client signs in with the token of its `.rdp` file ("pluggable authentication"). */
export const AUTH_PAA = 0x2;

const HEADER = 8;
/** A data packet counts its bytes in 16 bits, and nothing else is larger. */
const MAX_PACKET = HEADER + 2 + 0xffff;
/** Bytes of the desktop in one data packet; what clients are used to getting. */
const DATA_CHUNK = 4086;

const TUNNEL_FIELD_COOKIE = 0x1;
const TUNNEL_RESPONSE_FIELDS = 0x1 | 0x2; // tunnel id, capabilities
const CAPABILITY_IDLE_TIMEOUT = 0x2;
const TUNNEL_AUTH_RESPONSE_FIELDS = 0x1 | 0x2; // redirection flags, idle timeout
const REDIRECT_ALL = 0x80000000;
const CHANNEL_RESPONSE_FIELDS = 0x1; // channel id; Windows insists on it
const CHANNEL_ID = 1;

export interface Packet {
  type: number;
  body: Buffer;
}

export class ProtocolError extends Error {}

/** Cuts the stream into packets, however the client spread them over its messages. */
export class PacketReader {
  private rest: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): Packet[] {
    let buf = this.rest.length > 0 ? Buffer.concat([this.rest, chunk]) : chunk;
    const packets: Packet[] = [];
    while (buf.length >= HEADER) {
      const size = buf.readUInt32LE(4);
      if (size < HEADER || size > MAX_PACKET) throw new ProtocolError(`Invalid packet size ${size}`);
      if (buf.length < size) break;
      packets.push({ type: buf.readUInt16LE(0), body: buf.subarray(HEADER, size) });
      buf = buf.subarray(size);
    }
    this.rest = buf;
    return packets;
  }
}

export function packet(type: number, body: Buffer = Buffer.alloc(0)): Buffer {
  const header = Buffer.alloc(HEADER);
  header.writeUInt16LE(type, 0);
  header.writeUInt32LE(HEADER + body.length, 4);
  return Buffer.concat([header, body]);
}

/** Fields of 1, 2 or 4 bytes, in the order they go out. */
function fields(...parts: Array<[bytes: 1 | 2 | 4, value: number]>): Buffer {
  const buf = Buffer.alloc(parts.reduce((sum, [bytes]) => sum + bytes, 0));
  let at = 0;
  for (const [bytes, value] of parts) at = buf.writeUIntLE(value, at, bytes);
  return buf;
}

/** The ways to authenticate that the client offers. */
export function parseHandshake(body: Buffer): number {
  if (body.length < 6) throw new ProtocolError('Handshake too short');
  return body.readUInt16LE(4);
}

export function handshakeResponse(status: number): Buffer {
  const auth = status === STATUS.OK ? AUTH_PAA : 0;
  return packet(PKT.HANDSHAKE_RESPONSE, fields([4, status], [1, 1], [1, 0], [2, 0], [2, auth]));
}

/** The token from the `.rdp` file, null when the client sent none. */
export function parseTunnelCreate(body: Buffer): string | null {
  if (body.length < 8) throw new ProtocolError('Tunnel request too short');
  if (!(body.readUInt16LE(4) & TUNNEL_FIELD_COOKIE)) return null;
  if (body.length < 10) throw new ProtocolError('Tunnel request too short');
  const length = body.readUInt16LE(8);
  if (body.length < 10 + length) throw new ProtocolError('Tunnel request too short');
  return body.toString('utf16le', 10, 10 + length).replace(/\0+$/, '');
}

export function tunnelResponse(status: number): Buffer {
  return packet(
    PKT.TUNNEL_RESPONSE,
    fields([2, 0], [4, status], [2, TUNNEL_RESPONSE_FIELDS], [2, 0], [4, 1], [4, CAPABILITY_IDLE_TIMEOUT]),
  );
}

export function tunnelAuthResponse(status: number): Buffer {
  return packet(
    PKT.TUNNEL_AUTH_RESPONSE,
    fields([4, status], [2, TUNNEL_AUTH_RESPONSE_FIELDS], [2, 0], [4, REDIRECT_ALL], [4, 0]),
  );
}

export function channelResponse(status: number): Buffer {
  return packet(PKT.CHANNEL_RESPONSE, fields([4, status], [2, CHANNEL_RESPONSE_FIELDS], [2, 0], [4, CHANNEL_ID]));
}

export function closeChannel(status: number): Buffer {
  return packet(PKT.CLOSE_CHANNEL, fields([4, status]));
}

export function closeChannelResponse(status: number): Buffer {
  return packet(PKT.CLOSE_CHANNEL_RESPONSE, fields([4, status], [2, CHANNEL_RESPONSE_FIELDS], [2, 0], [4, CHANNEL_ID]));
}

export function dataPackets(chunk: Buffer): Buffer[] {
  const out: Buffer[] = [];
  for (let at = 0; at < chunk.length; at += DATA_CHUNK) {
    const part = chunk.subarray(at, at + DATA_CHUNK);
    out.push(packet(PKT.DATA, Buffer.concat([fields([2, part.length]), part])));
  }
  return out;
}

export function parseData(body: Buffer): Buffer {
  if (body.length < 2 || body.length < 2 + body.readUInt16LE(0)) throw new ProtocolError('Data packet too short');
  return body.subarray(2, 2 + body.readUInt16LE(0));
}
