/**
 * File transfer through the ASHA drive of an RDP desktop.
 *
 * guacd does the transfer itself: with `enable-drive` it redirects a folder of
 * its own into the Windows session, where it shows up as the drive "ASHA". A
 * file the browser sends lands in that folder; a file the user drops into its
 * `Download` subfolder is streamed to the browser. Every session gets its own
 * folder, `<root>/<kasmId>`, so two people on one Windows host never see each
 * other's files.
 *
 * The proxy decides which sessions get the drive, holds an upload to a size and
 * the server to a reserve of free disk, and writes every transfer — refused ones
 * included — to the audit log. It only looks at the file streams; the desktop
 * stream passes through untouched unless a transfer is open.
 */

import { promises as fs, statfsSync } from 'node:fs';
import path from 'node:path';
import type { FileTransferEvent } from '@asha/events';
import { createLogger } from '@asha/logger';
import type { SessionRecord } from '../session-store.js';
import { encodeInstruction, GuacamoleProtocolError, MAX_PENDING, scanInstructions } from './guac-protocol.js';

const log = createLogger('proxy:file-transfer');

/** What Windows calls the drive: "ASHA on <host>" in Explorer. */
export const DRIVE_NAME = 'ASHA';

/** A directory listing answered to a `get`, not a file anybody downloaded. */
const STREAM_INDEX_MIMETYPE = 'application/vnd.glyptodon.guacamole.stream-index+json';

/** Guacamole status codes, sent in the `ack` that refuses a stream. */
export const STATUS = {
  SERVER_BUSY: 0x0201,
  CLIENT_FORBIDDEN: 0x0303,
  CLIENT_OVERRUN: 0x030d,
} as const;
const ERROR_FLOOR = 0x0100;

/** A folder name guacd can use as is. kasmIds are cuids; anything else gets no drive. */
const DRIVE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface DriveConfig {
  /** Where the drives live, the same path inside guacd and the proxy. */
  root: string;
  maxUploadBytes: number;
  /** An upload is refused below this much free disk. */
  minFreeBytes: number;
  /** A drive nobody has been connected to for this long is deleted. */
  idleMs: number;
}

const MB = 1024 * 1024;

function positive(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * The drive is on when GUAC_DRIVE_ROOT names an absolute folder that guacd and
 * the proxy both mount. Unset, no session gets a drive, which is what an
 * installation without that volume needs.
 */
export function driveConfig(env: NodeJS.ProcessEnv = process.env): DriveConfig | null {
  const root = env.GUAC_DRIVE_ROOT?.trim().replace(/\/+$/, '');
  if (!root || !root.startsWith('/')) return null;
  return {
    root,
    maxUploadBytes: positive(env.GUAC_UPLOAD_MAX_MB, 1024) * MB,
    minFreeBytes: positive(env.GUAC_DRIVE_MIN_FREE_MB, 5120) * MB,
    idleMs: positive(env.GUAC_DRIVE_IDLE_MINUTES, 120) * 60_000,
  };
}

export interface DrivePolicy {
  enabled: boolean;
  upload: boolean;
  download: boolean;
  /** This session's folder, as guacd sees it. */
  path: string | null;
}

/** Whether this session gets the ASHA drive, and which way files may move. */
export function drivePolicy(session: SessionRecord, env: NodeJS.ProcessEnv = process.env): DrivePolicy {
  const config = driveConfig(env);
  const upload = session.fileTransfer?.upload !== false;
  const download = session.fileTransfer?.download !== false;
  const enabled = Boolean(config) && session.protocol === 'RDP' && DRIVE_ID.test(session.kasmId) && (upload || download);
  return {
    enabled,
    upload: enabled && upload,
    download: enabled && download,
    path: enabled && config ? `${config.root}/${session.kasmId}` : null,
  };
}

/** The value of one of guacd's drive parameters, or undefined for any other name. */
export function driveParam(name: string, session: SessionRecord): string | undefined {
  switch (name) {
    case 'enable-drive':
      return drivePolicy(session).enabled ? 'true' : 'false';
    case 'drive-name':
      return DRIVE_NAME;
    case 'drive-path':
      return drivePolicy(session).path ?? '';
    case 'create-drive-path':
      return drivePolicy(session).enabled ? 'true' : 'false';
    // Second lock next to the proxy's own refusal: guacd refuses on its own too.
    case 'disable-upload':
      return drivePolicy(session).upload ? 'false' : 'true';
    case 'disable-download':
      return drivePolicy(session).download ? 'false' : 'true';
    default:
      return undefined;
  }
}

/** Free bytes under `root`, or null when it is not mounted here — then nothing is refused for it. */
export function freeBytes(root: string): number | null {
  try {
    const s = statfsSync(root);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/** Decoded size of the base64 value at [start, end) of `s`. */
function base64Bytes(s: string, start: number, end: number): number {
  const len = end - start;
  if (len <= 0) return 0;
  const pad = (s[end - 1] === '=' ? 1 : 0) + (s[end - 2] === '=' ? 1 : 0);
  return Math.max(0, Math.floor((len * 3) / 4) - pad);
}

interface OpenTransfer {
  name: string;
  mimetype: string;
  bytes: number;
  /** Refused: its remaining instructions are dropped, and it is already audited. */
  refused: boolean;
  /** When an upload was stopped; it is forgotten REFUSED_LINGER_MS later. */
  refusedAt?: number;
}

/**
 * How long a stopped upload is remembered, so that what is still in flight for
 * it — the browser's next blobs, guacd's ack of the closing `end` — is dropped
 * instead of landing on a new stream that reuses the index.
 */
const REFUSED_LINGER_MS = 30_000;

/** guacd starting to send a file, anywhere in a frame. */
const FILE_OPENER = /4\.(?:file|body),/;

/** Opcodes that open a stream, their index at this element position. */
const STREAM_OPENERS: Record<string, number> = {
  img: 1,
  audio: 1,
  video: 1,
  clipboard: 1,
  pipe: 1,
  argv: 1,
  file: 1,
  put: 2,
  body: 2,
};

export interface TransferMonitorOptions {
  session: SessionRecord;
  /** Whose hands the transfer is in: the token's subject. */
  actorUserId: string | null;
  policy: DrivePolicy;
  config: DriveConfig;
  sink?: { recordTransfer(event: FileTransferEvent): void };
  /** Free disk where the drives are, null when unknown. */
  freeBytes?: () => number | null;
  /** An upload stopped half-way: delete what guacd wrote of it. */
  onAbandonedUpload?: (name: string) => void;
  now?: () => Date;
}

/** What to send on after looking at a chunk: onward, and back to where it came from. */
export interface Routed {
  forward: string;
  reply: string;
}

/**
 * Watches the file streams of one connection in both directions. Instructions
 * that belong to nothing it tracks are passed on byte for byte.
 */
export class TransferMonitor {
  private readonly uploads = new Map<string, OpenTransfer>();
  private readonly downloads = new Map<string, OpenTransfer>();
  /** Browser input not yet a whole instruction. */
  private pendingIn = '';

  constructor(private readonly opts: TransferMonitorOptions) {}

  /** Transfers in flight, for tests and logs. */
  get open(): number {
    return this.uploads.size + this.downloads.size;
  }

  /**
   * Browser → guacd. Input it cannot read goes on to guacd unchanged, exactly
   * as it did before the drive existed: guacd is the one that judges it, and the
   * owner's desktop is not closed over the proxy's bookkeeping.
   */
  fromBrowser(text: string): Routed {
    this.forgetStopped();
    const s = this.pendingIn + text;
    let scanned;
    try {
      scanned = scanInstructions(s);
      if (s.length - scanned.consumed > MAX_PENDING) throw new GuacamoleProtocolError('no complete instruction from the browser');
    } catch (e) {
      log.warn({ kasmId: this.opts.session.kasmId, err: (e as Error).message }, 'browser input not readable — passed on as is');
      this.pendingIn = '';
      return { forward: s, reply: '' };
    }
    const { instructions, consumed } = scanned;
    this.pendingIn = s.slice(consumed);

    let forward = '';
    let reply = '';
    let copiedTo = 0;
    let rewritten = false;
    const drop = (start: number, end: number, insert = '') => {
      forward += s.slice(copiedTo, start) + insert;
      copiedTo = end;
      rewritten = true;
    };

    for (const inst of instructions) {
      const arg = (n: number) => (inst.parts[n] ? s.slice(inst.parts[n][0], inst.parts[n][1]) : '');
      const opcode = arg(0);
      switch (opcode) {
        case 'file':
        case 'put': {
          const at = opcode === 'file' ? 1 : 2;
          const index = arg(at);
          const transfer: OpenTransfer = { name: arg(at + 2), mimetype: arg(at + 1), bytes: 0, refused: false };
          this.uploads.set(index, transfer);
          const refusal = this.uploadRefusal();
          if (refusal) {
            transfer.refused = true;
            transfer.refusedAt = this.clock();
            drop(inst.start, inst.end);
            reply += encodeInstruction('ack', index, refusal.message, String(refusal.code));
            this.emit('upload', transfer, 'refused', refusal.message);
          }
          break;
        }
        case 'blob': {
          const up = this.uploads.get(arg(1));
          if (!up) break;
          if (up.refused) {
            drop(inst.start, inst.end);
            break;
          }
          const data = inst.parts[2];
          up.bytes += data ? base64Bytes(s, data[0], data[1]) : 0;
          if (up.bytes > this.opts.config.maxUploadBytes) {
            const index = arg(1);
            up.refused = true;
            up.refusedAt = this.clock();
            // guacd closes the file; the browser is told why its upload stopped.
            drop(inst.start, inst.end, encodeInstruction('end', index));
            const limit = `${Math.round(this.opts.config.maxUploadBytes / MB)} MB`;
            reply += encodeInstruction('ack', index, `File is larger than ${limit}`, String(STATUS.CLIENT_OVERRUN));
            this.emit('upload', up, 'too_large', `larger than ${limit}`);
            this.opts.onAbandonedUpload?.(up.name);
          }
          break;
        }
        case 'end': {
          const index = arg(1);
          const up = this.uploads.get(index);
          if (!up) break;
          if (up.refused) {
            drop(inst.start, inst.end);
            break;
          }
          this.uploads.delete(index);
          this.emit('upload', up, 'completed');
          break;
        }
        case 'ack': {
          const index = arg(1);
          const down = this.downloads.get(index);
          if (!down) break;
          // A download is acked here, next to guacd (see fromGuacd); the
          // browser's own acks would only be duplicates. An error is a cancel.
          if (Number(arg(3)) < ERROR_FLOOR) {
            drop(inst.start, inst.end);
            break;
          }
          this.downloads.delete(index);
          if (!down.refused) this.emit('download', down, 'cancelled', arg(2));
          break;
        }
        default: {
          // A clipboard or argv stream reusing an index frees whatever had it.
          const at = STREAM_OPENERS[opcode];
          if (at !== undefined) this.uploads.delete(arg(at));
        }
      }
    }

    if (!rewritten) return { forward: s.slice(0, consumed), reply };
    forward += s.slice(copiedTo, consumed);
    return { forward, reply };
  }

  /**
   * guacd → browser, a frame of whole instructions. Never throws: bookkeeping
   * that cannot read a frame must not cost the user the desktop.
   */
  fromGuacd(frame: string): Routed {
    this.forgetStopped();
    // The desktop stream, with no transfer open: one search and out.
    if (this.uploads.size === 0 && this.downloads.size === 0 && !FILE_OPENER.test(frame)) {
      return { forward: frame, reply: '' };
    }
    let instructions;
    try {
      ({ instructions } = scanInstructions(frame));
    } catch (e) {
      log.warn({ kasmId: this.opts.session.kasmId, err: (e as Error).message }, 'could not read a frame for file transfers');
      return { forward: frame, reply: '' };
    }

    let forward = '';
    let reply = '';
    let copiedTo = 0;
    const drop = (start: number, end: number) => {
      forward += frame.slice(copiedTo, start);
      copiedTo = end;
    };

    for (const inst of instructions) {
      const arg = (n: number) => (inst.parts[n] ? frame.slice(inst.parts[n][0], inst.parts[n][1]) : '');
      const opcode = arg(0);
      switch (opcode) {
        case 'file':
        case 'body': {
          const at = opcode === 'file' ? 1 : 2;
          const index = arg(at);
          const mimetype = arg(at + 1);
          if (opcode === 'body' && mimetype === STREAM_INDEX_MIMETYPE) {
            this.downloads.delete(index);
            break;
          }
          const transfer: OpenTransfer = { name: arg(at + 2), mimetype, bytes: 0, refused: false };
          this.downloads.set(index, transfer);
          if (!this.opts.policy.download) {
            transfer.refused = true;
            drop(inst.start, inst.end);
            const message = 'Downloads are disabled for this desktop';
            reply += encodeInstruction('ack', index, message, String(STATUS.CLIENT_FORBIDDEN));
            this.emit('download', transfer, 'refused', message);
            break;
          }
          // guacd sends the next blob only once the last one is acked. Acked
          // from the browser, every 6 KB would cost a round trip over the
          // internet; acked here it costs one on the LAN, and the WebSocket's
          // own backpressure is what slows guacd down.
          reply += encodeInstruction('ack', index, 'OK', '0');
          break;
        }
        case 'blob': {
          const down = this.downloads.get(arg(1));
          if (!down) break;
          if (down.refused) {
            drop(inst.start, inst.end);
            break;
          }
          const data = inst.parts[2];
          down.bytes += data ? base64Bytes(frame, data[0], data[1]) : 0;
          reply += encodeInstruction('ack', arg(1), 'OK', '0');
          break;
        }
        case 'end': {
          const index = arg(1);
          const down = this.downloads.get(index);
          if (!down) break;
          this.downloads.delete(index);
          if (down.refused) drop(inst.start, inst.end);
          else this.emit('download', down, 'completed');
          break;
        }
        case 'ack': {
          // guacd answering an upload: an error code means it did not take it.
          const index = arg(1);
          const up = this.uploads.get(index);
          if (!up) break;
          // Stopped here already, and the browser has its answer: guacd's ack of
          // the closing `end` would land on whatever stream reuses the index.
          if (up.refused) {
            drop(inst.start, inst.end);
            break;
          }
          if (Number(arg(3)) >= ERROR_FLOOR) {
            this.uploads.delete(index);
            this.emit('upload', up, 'refused', arg(2));
          }
          break;
        }
        default: {
          const at = STREAM_OPENERS[opcode];
          if (at !== undefined) this.downloads.delete(arg(at));
        }
      }
    }

    if (copiedTo === 0) return { forward: frame, reply };
    forward += frame.slice(copiedTo);
    return { forward, reply };
  }

  /** The socket is gone: whatever was still moving did not arrive. */
  close(): void {
    for (const up of this.uploads.values()) if (!up.refused) this.emit('upload', up, 'failed', 'connection closed');
    for (const down of this.downloads.values()) if (!down.refused) this.emit('download', down, 'failed', 'connection closed');
    this.uploads.clear();
    this.downloads.clear();
  }

  private clock(): number {
    return (this.opts.now?.() ?? new Date()).getTime();
  }

  private forgetStopped(): void {
    if (this.uploads.size === 0) return;
    const now = this.clock();
    for (const [index, up] of this.uploads) {
      if (up.refusedAt !== undefined && now - up.refusedAt > REFUSED_LINGER_MS) this.uploads.delete(index);
    }
  }

  private uploadRefusal(): { message: string; code: number } | null {
    if (!this.opts.policy.upload) {
      return { message: 'Uploads are disabled for this desktop', code: STATUS.CLIENT_FORBIDDEN };
    }
    const free = this.opts.freeBytes?.() ?? null;
    if (free !== null && free < this.opts.config.minFreeBytes) {
      return { message: 'Not enough free space on the server', code: STATUS.SERVER_BUSY };
    }
    return null;
  }

  private emit(
    direction: FileTransferEvent['direction'],
    t: OpenTransfer,
    status: FileTransferEvent['status'],
    reason?: string,
  ): void {
    const { session } = this.opts;
    const event: FileTransferEvent = {
      orgId: session.orgId,
      sessionId: session.sessionId,
      kasmId: session.kasmId,
      userId: this.opts.actorUserId,
      direction,
      name: t.name.slice(0, 512),
      mimetype: t.mimetype.slice(0, 255),
      bytes: t.bytes,
      status,
      ...(reason ? { reason: reason.slice(0, 255) } : {}),
      at: (this.opts.now?.() ?? new Date()).toISOString(),
    };
    log.info(
      { kasmId: session.kasmId, direction, status, bytes: t.bytes },
      'file transfer',
    );
    this.opts.sink?.recordTransfer(event);
  }
}

/**
 * Delete what guacd wrote of an upload that was stopped. guacd puts an upload
 * in the drive's root under its own name with every slash and backslash turned
 * into an underscore, so that is the one file this can reach.
 */
export async function removeAbandonedUpload(drivePath: string, name: string): Promise<void> {
  const file = name.replace(/[\\/]/g, '_');
  if (!file || file === '.' || file === '..') return;
  await fs.rm(path.join(drivePath, file), { force: true }).catch(() => undefined);
}

/**
 * Mark the drive as in use. Its folder's modification time is the clock the
 * sweeper reads, so a live connection keeps its files however long it lasts.
 */
export async function touchDrive(drivePath: string, now = new Date()): Promise<void> {
  await fs.utimes(drivePath, now, now).catch(() => undefined);
}

/**
 * Delete the drives nobody has been connected to for `idleMs`. Returns the
 * folders it removed. Both proxy replicas run it; deleting twice is harmless.
 */
export async function sweepDrives(root: string, idleMs: number, now = Date.now()): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const removed: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !DRIVE_ID.test(entry.name)) continue;
    const dir = `${root}/${entry.name}`;
    try {
      const { mtimeMs } = await fs.stat(dir);
      if (now - mtimeMs < idleMs) continue;
      await fs.rm(dir, { recursive: true, force: true });
      removed.push(entry.name);
    } catch (e) {
      log.warn({ dir: entry.name, err: (e as Error).message }, 'could not sweep a drive');
    }
  }
  return removed;
}
