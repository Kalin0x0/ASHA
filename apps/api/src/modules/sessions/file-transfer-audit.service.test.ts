import 'reflect-metadata';
import { FILE_TRANSFER_AUDIT_KEY, type FileTransferEvent } from '@asha/events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { session: { findMany: vi.fn() } },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));

import { FileTransferAuditService } from './file-transfer-audit.service';

const event = (over: Partial<FileTransferEvent> = {}): FileTransferEvent => ({
  orgId: 'o1',
  sessionId: 's1',
  kasmId: 'k1',
  userId: 'u1',
  direction: 'upload',
  name: 'report.pdf',
  mimetype: 'application/pdf',
  bytes: 1200,
  status: 'completed',
  at: '2026-12-19T12:00:00.000Z',
  ...over,
});

describe('FileTransferAuditService', () => {
  let rpop: ReturnType<typeof vi.fn>;
  let audit: { record: ReturnType<typeof vi.fn> };
  let svc: FileTransferAuditService;

  beforeEach(() => {
    vi.clearAllMocks();
    rpop = vi.fn();
    audit = { record: vi.fn().mockResolvedValue(undefined) };
    svc = new FileTransferAuditService({ client: { rpop } } as never, audit as never);
    prismaMock.session.findMany.mockResolvedValue([{ id: 's1', orgId: 'o1' }]);
  });

  it('writes each transfer to the audit log of its session', async () => {
    rpop.mockResolvedValue([
      JSON.stringify(event()),
      JSON.stringify(event({ direction: 'download', name: 'out.zip', status: 'refused', reason: 'Downloads are disabled' })),
    ]);
    expect(await svc.drain()).toBe(2);
    expect(rpop).toHaveBeenCalledWith(FILE_TRANSFER_AUDIT_KEY, 200);
    expect(audit.record).toHaveBeenNthCalledWith(1, {
      orgId: 'o1',
      actorUserId: 'u1',
      action: 'session.file_upload',
      targetType: 'Session',
      targetId: 's1',
      metadata: { name: 'report.pdf', mimetype: 'application/pdf', bytes: 1200, status: 'completed', at: '2026-12-19T12:00:00.000Z' },
    });
    expect(audit.record).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        action: 'session.file_download',
        metadata: expect.objectContaining({ status: 'refused', reason: 'Downloads are disabled' }),
      }),
    );
  });

  it('never writes an entry into an org its session is not in', async () => {
    rpop.mockResolvedValue([JSON.stringify(event({ orgId: 'o2' })), JSON.stringify(event({ sessionId: 'gone' }))]);
    expect(await svc.drain()).toBe(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('skips entries that are not transfers', async () => {
    rpop.mockResolvedValue(['not json', JSON.stringify({ hello: 'world' }), JSON.stringify(event())]);
    expect(await svc.drain()).toBe(1);
  });

  it('does nothing when the list is empty or Redis is down', async () => {
    rpop.mockResolvedValue(null);
    expect(await svc.drain()).toBe(0);
    rpop.mockRejectedValue(new Error('down'));
    expect(await svc.drain()).toBe(0);
    expect(prismaMock.session.findMany).not.toHaveBeenCalled();
  });
});
