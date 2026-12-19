import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FileTransferEvent } from '@asha/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionRecord } from '../session-store.js';
import { encodeInstruction } from './guac-protocol.js';
import {
  driveConfig,
  driveParam,
  drivePolicy,
  removeAbandonedUpload,
  STATUS,
  sweepDrives,
  TransferMonitor,
  type DriveConfig,
} from './file-transfer.js';

const SESSION = {
  sessionId: 's1',
  kasmId: 'ckasm1',
  orgId: 'o1',
  userId: 'u1',
  protocol: 'RDP',
  internalHost: '10.0.0.5',
  internalPort: 3389,
  status: 'RUNNING',
} as unknown as SessionRecord;

const ENV = { GUAC_DRIVE_ROOT: '/drive' } as NodeJS.ProcessEnv;

const CONFIG: DriveConfig = { root: '/drive', maxUploadBytes: 12, minFreeBytes: 100, idleMs: 60_000 };

const ins = (...parts: string[]) => encodeInstruction(parts[0], ...parts.slice(1));
const b64 = (bytes: number) => Buffer.alloc(bytes, 7).toString('base64');

function monitor(over: { upload?: boolean; download?: boolean; free?: number | null } = {}) {
  const clock = { now: new Date('2026-12-19T12:00:00Z').getTime() };
  const events: FileTransferEvent[] = [];
  const abandoned: string[] = [];
  const m = new TransferMonitor({
    session: SESSION,
    actorUserId: 'u1',
    policy: { enabled: true, upload: over.upload ?? true, download: over.download ?? true, path: '/drive/ckasm1' },
    config: CONFIG,
    sink: { recordTransfer: (e) => events.push(e) },
    freeBytes: () => (over.free === undefined ? 1_000 : over.free),
    onAbandonedUpload: (name) => abandoned.push(name),
    now: () => new Date(clock.now),
  });
  return { m, events, abandoned, clock };
}

describe('drivePolicy — who gets the ASHA drive', () => {
  it('gives an RDP session its own folder under the root', () => {
    expect(drivePolicy(SESSION, ENV)).toEqual({ enabled: true, upload: true, download: true, path: '/drive/ckasm1' });
  });

  it('is off without GUAC_DRIVE_ROOT, or with a relative one', () => {
    expect(drivePolicy(SESSION, {} as NodeJS.ProcessEnv).enabled).toBe(false);
    expect(drivePolicy(SESSION, { GUAC_DRIVE_ROOT: 'drive' } as NodeJS.ProcessEnv).enabled).toBe(false);
  });

  it('is off for anything but RDP', () => {
    expect(drivePolicy({ ...SESSION, protocol: 'VNC' } as SessionRecord, ENV).enabled).toBe(false);
    expect(drivePolicy({ ...SESSION, protocol: 'SSH' } as SessionRecord, ENV).enabled).toBe(false);
  });

  it('never builds a path from a kasmId that is not a plain name', () => {
    expect(drivePolicy({ ...SESSION, kasmId: '../etc' } as SessionRecord, ENV)).toMatchObject({ enabled: false, path: null });
    expect(drivePolicy({ ...SESSION, kasmId: 'a/b' } as SessionRecord, ENV).enabled).toBe(false);
  });

  it('follows the workspace switches, and drops the drive when both are off', () => {
    const upOnly = { ...SESSION, fileTransfer: { upload: true, download: false } } as SessionRecord;
    expect(drivePolicy(upOnly, ENV)).toMatchObject({ enabled: true, upload: true, download: false });
    const none = { ...SESSION, fileTransfer: { upload: false, download: false } } as SessionRecord;
    expect(drivePolicy(none, ENV).enabled).toBe(false);
  });
});

describe('driveParam — what guacd is told', () => {
  beforeEach(() => {
    process.env.GUAC_DRIVE_ROOT = '/drive';
  });
  afterEach(() => {
    delete process.env.GUAC_DRIVE_ROOT;
  });

  it('turns the drive on with the session folder', () => {
    expect(driveParam('enable-drive', SESSION)).toBe('true');
    expect(driveParam('drive-name', SESSION)).toBe('ASHA');
    expect(driveParam('drive-path', SESSION)).toBe('/drive/ckasm1');
    expect(driveParam('create-drive-path', SESSION)).toBe('true');
    expect(driveParam('disable-upload', SESSION)).toBe('false');
    expect(driveParam('disable-download', SESSION)).toBe('false');
  });

  it('locks a switched-off direction in guacd too', () => {
    const s = { ...SESSION, fileTransfer: { upload: false, download: true } } as SessionRecord;
    expect(driveParam('disable-upload', s)).toBe('true');
    expect(driveParam('disable-download', s)).toBe('false');
  });

  it('leaves every other parameter alone', () => {
    expect(driveParam('hostname', SESSION)).toBeUndefined();
  });

  it('sends no path when the drive is off', () => {
    delete process.env.GUAC_DRIVE_ROOT;
    expect(driveParam('enable-drive', SESSION)).toBe('false');
    expect(driveParam('drive-path', SESSION)).toBe('');
  });
});

describe('driveConfig', () => {
  it('reads the limits in MB and minutes', () => {
    const c = driveConfig({ GUAC_DRIVE_ROOT: '/drive/', GUAC_UPLOAD_MAX_MB: '10', GUAC_DRIVE_IDLE_MINUTES: '5' } as NodeJS.ProcessEnv);
    expect(c).toMatchObject({ root: '/drive', maxUploadBytes: 10 * 1024 * 1024, idleMs: 5 * 60_000 });
  });
});

describe('TransferMonitor — uploads', () => {
  it('passes an upload through untouched and audits it when it ends', () => {
    const { m, events } = monitor();
    const text = ins('file', '3', 'text/plain', 'notes.txt') + ins('blob', '3', b64(6)) + ins('end', '3');
    expect(m.fromBrowser(text)).toEqual({ forward: text, reply: '' });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      direction: 'upload',
      name: 'notes.txt',
      bytes: 6,
      status: 'completed',
      sessionId: 's1',
      orgId: 'o1',
      userId: 'u1',
    });
    expect(m.open).toBe(0);
  });

  it('reads instructions split across WebSocket frames', () => {
    const { m, events } = monitor();
    const text = ins('file', '3', 'text/plain', 'a.txt') + ins('blob', '3', b64(3)) + ins('end', '3');
    const cut = text.length - 4;
    const first = m.fromBrowser(text.slice(0, cut));
    const second = m.fromBrowser(text.slice(cut));
    expect(first.forward + second.forward).toBe(text);
    expect(events.map((e) => e.status)).toEqual(['completed']);
  });

  it('refuses an upload where uploads are off, without guacd seeing it', () => {
    const { m, events } = monitor({ upload: false });
    const routed = m.fromBrowser(ins('file', '3', 'text/plain', 'a.txt') + ins('blob', '3', b64(3)) + ins('end', '3'));
    expect(routed.forward).toBe('');
    expect(routed.reply).toBe(ins('ack', '3', 'Uploads are disabled for this desktop', String(STATUS.CLIENT_FORBIDDEN)));
    expect(events.map((e) => e.status)).toEqual(['refused']);
  });

  it('refuses an upload when the server is short on disk', () => {
    const { m, events } = monitor({ free: 50 });
    const routed = m.fromBrowser(ins('file', '3', 'text/plain', 'a.txt'));
    expect(routed.forward).toBe('');
    expect(routed.reply).toContain(String(STATUS.SERVER_BUSY));
    expect(events[0]).toMatchObject({ status: 'refused', reason: 'Not enough free space on the server' });
  });

  it('stops an upload past the size limit and removes what was written', () => {
    const { m, events, abandoned } = monitor();
    const open = m.fromBrowser(ins('file', '3', 'application/zip', 'big.zip') + ins('blob', '3', b64(9)));
    expect(open.reply).toBe('');
    const over = m.fromBrowser(ins('blob', '3', b64(9)));
    // guacd gets an `end` in place of the blob; the browser is told why.
    expect(over.forward).toBe(ins('end', '3'));
    expect(over.reply).toContain(String(STATUS.CLIENT_OVERRUN));
    expect(events.map((e) => e.status)).toEqual(['too_large']);
    expect(abandoned).toEqual(['big.zip']);
    // Whatever the browser still sends for it goes nowhere…
    expect(m.fromBrowser(ins('blob', '3', b64(3)) + ins('end', '3')).forward).toBe('');
    // …and guacd's ack of the `end` does not reach the next stream on index 3.
    expect(m.fromGuacd(ins('ack', '3', 'OK (STREAM END)', '0')).forward).toBe('');
  });

  it('forgets a stopped upload after a while', () => {
    const { m, events, clock } = monitor();
    m.fromBrowser(ins('file', '3', 'application/zip', 'big.zip') + ins('blob', '3', b64(15)));
    expect(m.open).toBe(1);
    clock.now += 31_000;
    expect(m.fromGuacd(ins('sync', '1')).forward).toBe(ins('sync', '1'));
    expect(m.open).toBe(0);
    m.close();
    expect(events.map((e) => e.status)).toEqual(['too_large']);
  });

  it('audits an upload guacd turned down', () => {
    const { m, events } = monitor();
    m.fromBrowser(ins('file', '3', 'text/plain', 'a.txt'));
    const answer = ins('ack', '3', 'FAIL (CANNOT OPEN)', String(STATUS.CLIENT_FORBIDDEN));
    expect(m.fromGuacd(answer).forward).toBe(answer);
    expect(events[0]).toMatchObject({ status: 'refused', reason: 'FAIL (CANNOT OPEN)' });
  });

  it('records an upload cut off by the connection closing', () => {
    const { m, events } = monitor();
    m.fromBrowser(ins('file', '3', 'text/plain', 'a.txt') + ins('blob', '3', b64(3)));
    m.close();
    expect(events[0]).toMatchObject({ status: 'failed', bytes: 3, reason: 'connection closed' });
  });

  it('forgets an upload whose index a clipboard stream took over', () => {
    const { m, events } = monitor();
    m.fromBrowser(ins('file', '3', 'text/plain', 'a.txt'));
    m.fromBrowser(ins('clipboard', '3', 'text/plain'));
    m.close();
    expect(events).toEqual([]);
  });

  it('passes unreadable input on rather than closing the desktop', () => {
    const { m } = monitor();
    expect(m.fromBrowser('x.bad;')).toEqual({ forward: 'x.bad;', reply: '' });
  });
});

describe('TransferMonitor — downloads', () => {
  it('acks every blob next to guacd and drops the browser’s own acks', () => {
    const { m, events } = monitor();
    const open = m.fromGuacd(ins('file', '5', 'application/pdf', 'report.pdf'));
    expect(open.forward).toBe(ins('file', '5', 'application/pdf', 'report.pdf'));
    expect(open.reply).toBe(ins('ack', '5', 'OK', '0'));
    const blob = m.fromGuacd(ins('blob', '5', b64(12)));
    expect(blob.reply).toBe(ins('ack', '5', 'OK', '0'));
    expect(m.fromBrowser(ins('ack', '5', 'OK', '0')).forward).toBe('');
    m.fromGuacd(ins('end', '5'));
    expect(events[0]).toMatchObject({ direction: 'download', name: 'report.pdf', bytes: 12, status: 'completed' });
  });

  it('refuses a download where downloads are off', () => {
    const { m, events } = monitor({ download: false });
    const routed = m.fromGuacd(ins('file', '5', 'application/pdf', 'report.pdf') + ins('blob', '5', b64(3)));
    expect(routed.forward).toBe('');
    expect(routed.reply).toBe(ins('ack', '5', 'Downloads are disabled for this desktop', String(STATUS.CLIENT_FORBIDDEN)));
    expect(events.map((e) => e.status)).toEqual(['refused']);
  });

  it('passes a cancel from the browser to guacd and audits it', () => {
    const { m, events } = monitor();
    m.fromGuacd(ins('file', '5', 'application/pdf', 'report.pdf'));
    const cancel = ins('ack', '5', 'Cancelled', String(0x0202));
    expect(m.fromBrowser(cancel).forward).toBe(cancel);
    expect(events[0]).toMatchObject({ status: 'cancelled' });
  });

  it('leaves the desktop stream alone while nothing is moving', () => {
    const { m } = monitor();
    const frame = ins('img', '1', '14', '0', 'image/png', '0', '0') + ins('blob', '1', 'AAAA') + ins('end', '1') + ins('sync', '123');
    expect(m.fromGuacd(frame)).toEqual({ forward: frame, reply: '' });
  });

  it('does not count a directory listing as a download', () => {
    const { m, events } = monitor();
    m.fromGuacd(ins('body', '2', '7', 'application/vnd.glyptodon.guacamole.stream-index+json', '/'));
    m.close();
    expect(events).toEqual([]);
  });
});

describe('drive folders on disk', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'asha-drive-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('sweeps drives idle past the limit and keeps the rest', async () => {
    const now = Date.now();
    await mkdir(path.join(root, 'old1'));
    await mkdir(path.join(root, 'fresh1'));
    await mkdir(path.join(root, 'not a drive'));
    const old = new Date(now - 3 * 60 * 60_000);
    await utimes(path.join(root, 'old1'), old, old);
    await utimes(path.join(root, 'not a drive'), old, old);
    expect(await sweepDrives(root, 2 * 60 * 60_000, now)).toEqual(['old1']);
    expect((await readdir(root)).sort()).toEqual(['fresh1', 'not a drive']);
  });

  it('returns nothing when the root is not there', async () => {
    expect(await sweepDrives(path.join(root, 'missing'), 1)).toEqual([]);
  });

  it('removes an abandoned upload under the name guacd gave it, and nothing else', async () => {
    const drive = path.join(root, 'k1');
    await mkdir(drive);
    await writeFile(path.join(drive, 'big.zip'), 'x');
    await writeFile(path.join(drive, 'sub_part.bin'), 'x');
    await writeFile(path.join(root, 'outside.txt'), 'x');
    await removeAbandonedUpload(drive, '../outside.txt');
    await removeAbandonedUpload(drive, '..');
    await removeAbandonedUpload(drive, 'big.zip');
    await removeAbandonedUpload(drive, 'sub/part.bin');
    expect(await readdir(drive)).toEqual([]);
    expect(await readdir(root)).toContain('outside.txt');
  });
});

