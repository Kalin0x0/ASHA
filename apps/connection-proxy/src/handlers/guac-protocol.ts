/**
 * Minimal Guacamole protocol codec.
 *
 * The Guacamole wire protocol is a stream of instructions, each of the form:
 *   LENGTH.VALUE,LENGTH.VALUE,…;
 * where LENGTH is the number of UTF-8 characters in VALUE. The first element is
 * the opcode, the rest are arguments. Instructions are terminated by ';'.
 *
 * This codec is deliberately small — just enough to drive the guacd handshake
 * (select → args → size/audio/video/image → connect) before the proxy switches
 * to raw byte-bridging between the browser and guacd.
 */

/** Encode an instruction from an opcode + args into the wire format. */
export function encodeInstruction(opcode: string, ...args: string[]): string {
  const parts = [opcode, ...args].map((p) => `${[...p].length}.${p}`);
  return `${parts.join(',')};`;
}

/**
 * Raised for input that is not a Guacamole stream at all — as opposed to an
 * instruction that is simply not here in full yet. The two look the same to a
 * parser that only ever waits for more, which is why they are told apart here.
 */
export class GuacamoleProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuacamoleProtocolError';
  }
}

/**
 * Ceiling on data held for an instruction that has not completed yet. guacd caps
 * a single instruction at 8 KB, so many times that with nothing parseable in it
 * is not a slow sender — it is a client with no intention of finishing one.
 */
export const MAX_PENDING = 64 * 1024;

/**
 * Incremental parser. Feed it chunks; it emits fully-parsed instructions
 * (arrays where [0] is the opcode). Leftover partial data is buffered.
 *
 * It is strict on purpose: in view mode the browser feeds it, and treating a
 * malformed frame like an incomplete one leaves those bytes at the front of the
 * buffer for good — nothing parses behind them again, and every frame that
 * follows makes the buffer bigger.
 */
export class GuacamoleParser {
  private buffer = '';

  /**
   * Append a chunk and return any instructions that are now complete. Throws
   * GuacamoleProtocolError when the stream cannot go on; the caller closes the
   * connection, because nothing that follows can be interpreted either.
   */
  push(chunk: string): string[][] {
    this.buffer += chunk;
    const instructions: string[][] = [];

    for (;;) {
      const parsed = this.parseOne();
      if (!parsed) break;
      instructions.push(parsed.elements);
      this.buffer = this.buffer.slice(parsed.consumed);
    }
    // Every complete instruction was just consumed, so what is left is a single
    // instruction in flight — it cannot reach this size on legitimate traffic.
    if (this.buffer.length > MAX_PENDING) {
      this.fail(`no complete instruction in ${this.buffer.length} buffered characters`);
    }
    return instructions;
  }

  /**
   * Try to parse a single complete instruction from the front of the buffer.
   * null means "not all here yet"; input that can never complete throws.
   */
  private parseOne(): { elements: string[]; consumed: number } | null {
    const elements: string[] = [];
    let i = 0;

    for (;;) {
      // Read LENGTH up to the '.'
      const dot = this.buffer.indexOf('.', i);
      if (dot === -1) return null; // incomplete
      const raw = this.buffer.slice(i, dot);
      // Digits, nothing else: Number() also takes ' 12', '0x0a', '1e9' and '-4',
      // and a negative length moves the cursor BACKWARDS — the loop then reads
      // the same offset for ever, and the proxy stops serving anyone at all.
      if (!/^\d+$/.test(raw)) this.fail(`length prefix is not a number: ${JSON.stringify(raw.slice(0, 32))}`);
      const len = Number(raw);
      if (len > MAX_PENDING) this.fail(`element of ${len} characters is past the ceiling`);

      const valueStart = dot + 1;
      const valueEnd = valueStart + len;
      if (this.buffer.length < valueEnd + 1) return null; // value + separator not all here yet

      elements.push(this.buffer.slice(valueStart, valueEnd));
      const sep = this.buffer[valueEnd];
      i = valueEnd + 1;

      if (sep === ';') return { elements, consumed: i };
      if (sep !== ',') this.fail(`expected ',' or ';' after an element, got ${JSON.stringify(sep)}`);
    }
  }

  /** Give up and drop what is buffered: a broken stream cannot resynchronize. */
  private fail(reason: string): never {
    this.buffer = '';
    throw new GuacamoleProtocolError(reason);
  }
}

/**
 * Values up to this many characters are counted in code points, as the protocol
 * defines LENGTH. Longer ones are image and file data in base64, which is ASCII,
 * so a UTF-16 index is already exact and walking them would only cost time.
 */
const EXACT_VALUE_LIMIT = 1024;

/**
 * Index just past a value of `len` code points starting at `start`, or -1 when
 * the text ends first. A file name with an emoji is one code point per emoji in
 * guacd's count and two UTF-16 units in JavaScript's.
 */
export function valueEnd(s: string, start: number, len: number): number {
  if (len > EXACT_VALUE_LIMIT) {
    const end = start + len;
    return end <= s.length ? end : -1;
  }
  let i = start;
  for (let n = 0; n < len; n++) {
    if (i >= s.length) return -1;
    const c = s.charCodeAt(i);
    const next = s.charCodeAt(i + 1);
    i += c >= 0xd800 && c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff ? 2 : 1;
  }
  return i <= s.length ? i : -1;
}

/** An instruction located in a string, its elements as [start, end) offsets. */
export interface ScannedInstruction {
  start: number;
  /** Just past the terminating ';'. */
  end: number;
  /** [start, end) of every element; the first is the opcode. */
  parts: Array<[number, number]>;
}

/**
 * Locate the whole instructions at the front of `s` without copying them, so a
 * frame carrying a megabyte of image data can be looked through for the few
 * instructions that matter. `consumed` is where the first incomplete one starts.
 * Throws GuacamoleProtocolError on text that can never become an instruction.
 */
export function scanInstructions(s: string, from = 0): { instructions: ScannedInstruction[]; consumed: number } {
  const instructions: ScannedInstruction[] = [];
  let consumed = from;
  let i = from;
  outer: while (i < s.length) {
    const parts: Array<[number, number]> = [];
    let j = i;
    for (;;) {
      const dot = s.indexOf('.', j);
      if (dot === -1) break outer;
      const raw = s.slice(j, dot);
      if (!/^\d+$/.test(raw)) throw new GuacamoleProtocolError(`length prefix is not a number: ${JSON.stringify(raw.slice(0, 32))}`);
      const len = Number(raw);
      if (len > MAX_PENDING) throw new GuacamoleProtocolError(`element of ${len} characters is past the ceiling`);
      const end = valueEnd(s, dot + 1, len);
      if (end === -1 || end >= s.length) break outer;
      parts.push([dot + 1, end]);
      const sep = s[end];
      j = end + 1;
      if (sep === ';') break;
      if (sep !== ',') throw new GuacamoleProtocolError(`expected ',' or ';' after an element, got ${JSON.stringify(sep)}`);
    }
    instructions.push({ start: i, end: j, parts });
    consumed = j;
    i = j;
  }
  return { instructions, consumed };
}
