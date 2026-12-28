import { describe, expect, it } from 'vitest';
import {
  dataPackets,
  handshakeResponse,
  packet,
  PacketReader,
  parseData,
  parseHandshake,
  parseTunnelCreate,
  PKT,
  STATUS,
} from './rdg-protocol.js';

/** A tunnel request as a client writes it: capabilities, fields, reserved, cookie. */
const tunnelCreate = (cookie: string, claimed?: number) => {
  const text = Buffer.from(`${cookie}\0`, 'utf16le');
  const head = Buffer.from('3f00000001000000', 'hex');
  const length = Buffer.alloc(2);
  length.writeUInt16LE(claimed ?? text.length);
  return Buffer.concat([head, length, text]);
};

describe('PacketReader', () => {
  it('finds the packets wherever the messages were cut', () => {
    const stream = Buffer.concat([packet(PKT.HANDSHAKE_REQUEST, Buffer.from('010000000200', 'hex')), packet(PKT.KEEPALIVE)]);
    for (let cut = 0; cut <= stream.length; cut++) {
      const reader = new PacketReader();
      const packets = [...reader.push(stream.subarray(0, cut)), ...reader.push(stream.subarray(cut))];
      expect(packets.map((p) => p.type)).toEqual([PKT.HANDSHAKE_REQUEST, PKT.KEEPALIVE]);
      expect(parseHandshake(packets[0]!.body)).toBe(2);
    }
  });

  it.each([0, 7, 70_000, 0xffffffff])('refuses a packet that claims %i bytes', (size) => {
    const bad = packet(PKT.DATA);
    bad.writeUInt32LE(size, 4);
    expect(() => new PacketReader().push(bad)).toThrow(/packet size/);
  });
});

describe('packets', () => {
  it('answers a handshake in the layout clients expect', () => {
    expect(handshakeResponse(STATUS.OK).toString('hex')).toBe('020000001200000000000000010000000200');
    expect(handshakeResponse(STATUS.CAPABILITY_MISMATCH).readUInt32LE(8)).toBe(0x800759e9);
  });

  it('reads the token of a connection file, without the zero at its end', () => {
    expect(parseTunnelCreate(tunnelCreate('a.b.c'))).toBe('a.b.c');
    expect(parseTunnelCreate(Buffer.from('3f00000000000000', 'hex'))).toBeNull();
    expect(() => parseTunnelCreate(tunnelCreate('a.b.c', 500))).toThrow(/too short/);
  });

  it('carries a large chunk in several packets and loses nothing', () => {
    const chunk = Buffer.from(Array.from({ length: 20_000 }, (_, i) => i % 251));
    const packets = new PacketReader().push(Buffer.concat(dataPackets(chunk)));
    expect(packets.length).toBe(5);
    expect(Buffer.concat(packets.map((p) => parseData(p.body))).equals(chunk)).toBe(true);
    expect(() => parseData(Buffer.from('0500aa', 'hex'))).toThrow(/too short/);
  });
});
