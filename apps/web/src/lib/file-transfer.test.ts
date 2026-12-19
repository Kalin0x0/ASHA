import { describe, expect, it } from 'vitest';
import type { OutputStream, Status } from 'guacamole-common-js';
import {
  CHUNK_BYTES,
  sendFile,
  toBase64,
  TRANSFER_ROWS,
  TRANSFER_STATUS,
  TransferError,
  transferErrorKey,
  transfersReducer,
  type Transfer,
} from './file-transfer';

const ok = { code: 0, message: 'OK', isError: () => false } as Status;
const err = (code: number, message = 'no') => ({ code, message, isError: () => true }) as Status;

/** A guacd stand-in: records what the browser sends and acks on demand. */
function fakeClient() {
  const sent: string[] = [];
  let ended = false;
  let opened: { mimetype: string; name: string } | null = null;
  const stream = {
    index: 3,
    onack: null as ((s: Status) => void) | null,
    sendBlob: (data: string) => sent.push(data),
    sendEnd: () => {
      ended = true;
    },
  };
  return {
    client: {
      createFileStream(mimetype: string, name: string) {
        opened = { mimetype, name };
        return stream as unknown as OutputStream;
      },
    },
    ack: (status: Status = ok) => stream.onack?.(status),
    sent,
    get ended() {
      return ended;
    },
    get opened() {
      return opened;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('sendFile', () => {
  it('sends nothing before guacd accepts the file', async () => {
    const g = fakeClient();
    const done = sendFile(g.client, new File(['hello'], 'a.txt', { type: 'text/plain' }));
    await flush();
    expect(g.opened).toEqual({ mimetype: 'text/plain', name: 'a.txt' });
    expect(g.sent).toEqual([]);
    g.ack();
    await flush();
    expect(g.sent).toEqual([toBase64(new TextEncoder().encode('hello'))]);
    expect(g.ended).toBe(false);
    g.ack();
    await done;
    expect(g.ended).toBe(true);
  });

  it('keeps a window of blobs in flight and reports what was acked', async () => {
    const g = fakeClient();
    const size = CHUNK_BYTES * 5 + 10;
    const progress: number[] = [];
    const done = sendFile(g.client, new File([new Uint8Array(size)], 'b.bin'), { window: 2, onProgress: (n) => progress.push(n) });
    g.ack();
    await flush();
    expect(g.sent).toHaveLength(2);
    for (let i = 0; i < 6; i++) {
      g.ack();
      await flush();
    }
    await done;
    expect(g.sent).toHaveLength(6);
    expect(progress.at(-1)).toBe(size);
    expect(g.opened?.mimetype).toBe('application/octet-stream');
  });

  it('finishes an empty file on the first ack', async () => {
    const g = fakeClient();
    const done = sendFile(g.client, new File([], 'empty.txt'));
    g.ack();
    await done;
    expect(g.sent).toEqual([]);
    expect(g.ended).toBe(true);
  });

  it('fails with the code of a refusal and stops sending', async () => {
    const g = fakeClient();
    const done = sendFile(g.client, new File([new Uint8Array(CHUNK_BYTES * 3)], 'c.bin'), { window: 1 });
    g.ack();
    await flush();
    g.ack(err(TRANSFER_STATUS.CLIENT_OVERRUN, 'File is larger than 1 MB'));
    await expect(done).rejects.toMatchObject({ code: TRANSFER_STATUS.CLIENT_OVERRUN });
    await flush();
    expect(g.sent).toHaveLength(1);
    expect(g.ended).toBe(false);
  });

  it('fails when guacd refuses the file outright', async () => {
    const g = fakeClient();
    const done = sendFile(g.client, new File(['x'], 'd.txt'));
    g.ack(err(TRANSFER_STATUS.CLIENT_FORBIDDEN));
    await expect(done).rejects.toBeInstanceOf(TransferError);
  });
});

describe('transferErrorKey', () => {
  it('names the refusals the proxy and guacd send', () => {
    expect(transferErrorKey(0x030d)).toBe('tooLarge');
    expect(transferErrorKey(0x0303)).toBe('forbidden');
    expect(transferErrorKey(0x0201)).toBe('noSpace');
    expect(transferErrorKey(0x0200)).toBe('failed');
    expect(transferErrorKey(null)).toBe('failed');
  });
});

describe('transfersReducer', () => {
  const row = (id: string, state: Transfer['state'] = 'completed'): Transfer => ({
    id,
    direction: 'upload',
    name: `${id}.txt`,
    size: 10,
    done: 0,
    state,
  });

  it('puts the newest first and walks it through its states', () => {
    let s = transfersReducer([], { type: 'add', transfer: row('a', 'queued') });
    s = transfersReducer(s, { type: 'add', transfer: row('b', 'queued') });
    expect(s.map((t) => t.id)).toEqual(['b', 'a']);
    s = transfersReducer(s, { type: 'start', id: 'a' });
    s = transfersReducer(s, { type: 'progress', id: 'a', done: 4 });
    expect(s[1]).toMatchObject({ state: 'active', done: 4 });
    s = transfersReducer(s, { type: 'complete', id: 'a' });
    expect(s[1]).toMatchObject({ state: 'completed', done: 10 });
    s = transfersReducer(s, { type: 'fail', id: 'b', error: 'tooLarge' });
    expect(s[0]).toMatchObject({ state: 'failed', error: 'tooLarge' });
  });

  it('caps the list but never drops a transfer still moving', () => {
    let s: Transfer[] = [row('moving', 'active')];
    for (let i = 0; i < TRANSFER_ROWS + 5; i++) s = transfersReducer(s, { type: 'add', transfer: row(`d${i}`) });
    expect(s).toHaveLength(TRANSFER_ROWS + 1);
    expect(s.some((t) => t.id === 'moving')).toBe(true);
  });

  it('clears the finished ones only', () => {
    const s = transfersReducer([row('a'), row('b', 'active'), row('c', 'failed')], { type: 'clear' });
    expect(s.map((t) => t.id)).toEqual(['b']);
  });
});
