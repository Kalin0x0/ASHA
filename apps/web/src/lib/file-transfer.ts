import type { OutputStream, Status } from 'guacamole-common-js';

/** Status codes the proxy and guacd answer a file stream with. */
export const TRANSFER_STATUS = {
  SERVER_BUSY: 0x0201,
  CLIENT_FORBIDDEN: 0x0303,
  CLIENT_OVERRUN: 0x030d,
} as const;

export type TransferErrorKey = 'tooLarge' | 'forbidden' | 'noSpace' | 'failed';

/** The viewer's message for a refused or broken transfer. */
export function transferErrorKey(code: number | null): TransferErrorKey {
  if (code === TRANSFER_STATUS.CLIENT_OVERRUN) return 'tooLarge';
  if (code === TRANSFER_STATUS.CLIENT_FORBIDDEN) return 'forbidden';
  if (code === TRANSFER_STATUS.SERVER_BUSY) return 'noSpace';
  return 'failed';
}

export class TransferError extends Error {
  constructor(
    readonly code: number | null,
    message: string,
  ) {
    super(message);
  }
}

/** Bytes per blob. guacd reads instructions of at most 8 KB; 6048 bytes are 8064 in base64. */
export const CHUNK_BYTES = 6048;
/** Blobs sent ahead of their acks: one ack per round trip would hold an upload to 6 KB per round trip. */
export const UPLOAD_WINDOW = 32;
/** Read from the file this much at a time, then cut into blobs. */
const READ_BYTES = CHUNK_BYTES * 64;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * Upload one file onto the desktop's drive. guacd answers the `file`
 * instruction before it takes any data, so a refusal costs one round trip and
 * no bytes; after that up to `window` blobs are on their way at once.
 */
export function sendFile(
  client: { createFileStream(mimetype: string, filename: string): OutputStream },
  file: Blob & { name: string },
  opts: { onProgress?: (sent: number) => void; window?: number } = {},
): Promise<void> {
  const window = opts.window ?? UPLOAD_WINDOW;
  return new Promise((resolve, reject) => {
    let settled = false;
    let opened = false;
    let reading = false;
    let readAt = 0;
    let acked = 0;
    const ready: Array<{ data: string; bytes: number }> = [];
    const inFlight: number[] = [];
    let stream: OutputStream;

    const fail = (code: number | null, message: string) => {
      if (settled) return;
      settled = true;
      reject(new TransferError(code, message));
    };

    const read = () => {
      reading = true;
      file
        .slice(readAt, readAt + READ_BYTES)
        .arrayBuffer()
        .then((buf) => {
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.length; i += CHUNK_BYTES) {
            const chunk = bytes.subarray(i, i + CHUNK_BYTES);
            ready.push({ data: toBase64(chunk), bytes: chunk.length });
          }
          readAt += bytes.length;
          reading = false;
          pump();
        })
        .catch((e: Error) => fail(null, e.message || 'read failed'));
    };

    const pump = () => {
      if (settled || !opened) return;
      while (inFlight.length < window && ready.length > 0) {
        const chunk = ready.shift()!;
        stream.sendBlob(chunk.data);
        inFlight.push(chunk.bytes);
      }
      if (reading) return;
      if (readAt < file.size && ready.length < window) {
        read();
        return;
      }
      if (readAt >= file.size && ready.length === 0 && inFlight.length === 0) {
        settled = true;
        stream.sendEnd();
        resolve();
      }
    };

    try {
      stream = client.createFileStream(file.type || 'application/octet-stream', file.name);
    } catch (e) {
      fail(null, (e as Error).message);
      return;
    }
    stream.onack = (status: Status) => {
      if (settled) return;
      if (status.isError()) return fail(status.code, status.message);
      if (!opened) {
        opened = true;
      } else {
        acked += inFlight.shift() ?? 0;
        opts.onProgress?.(acked);
      }
      pump();
    };
  });
}

export interface Transfer {
  id: string;
  direction: 'upload' | 'download';
  name: string;
  /** Known for an upload; guacd does not announce a download's size. */
  size: number | null;
  done: number;
  state: 'queued' | 'active' | 'completed' | 'failed';
  error?: TransferErrorKey;
}

export type TransferAction =
  | { type: 'add'; transfer: Transfer }
  | { type: 'start'; id: string }
  | { type: 'progress'; id: string; done: number }
  | { type: 'complete'; id: string }
  | { type: 'fail'; id: string; error: TransferErrorKey }
  | { type: 'clear' };

/** Rows kept in the list; the oldest finished ones go first. */
export const TRANSFER_ROWS = 20;

export function transfersReducer(state: Transfer[], action: TransferAction): Transfer[] {
  const update = (id: string, patch: Partial<Transfer>) =>
    state.map((t) => (t.id === id ? { ...t, ...patch } : t));
  switch (action.type) {
    case 'add': {
      const next = [action.transfer, ...state];
      if (next.length <= TRANSFER_ROWS) return next;
      // Never drop one still moving to make room.
      const keep = next.filter((t, i) => i < TRANSFER_ROWS || t.state === 'queued' || t.state === 'active');
      return keep;
    }
    case 'start':
      return update(action.id, { state: 'active' });
    case 'progress':
      return update(action.id, { done: action.done });
    case 'complete':
      return state.map((t) => (t.id === action.id ? { ...t, state: 'completed', done: t.size ?? t.done } : t));
    case 'fail':
      return update(action.id, { state: 'failed', error: action.error });
    case 'clear':
      return state.filter((t) => t.state === 'queued' || t.state === 'active');
  }
}
