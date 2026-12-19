import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { prisma } from '@asha/db';
import { FILE_TRANSFER_AUDIT_KEY, type FileTransferEvent } from '@asha/events';
import { z } from 'zod';
import { AuditService } from '../../common/audit.service';
import { RedisService } from '../../common/redis.service';

/** Entries taken off the list per pass. */
const BATCH = 200;

const eventSchema = z.object({
  orgId: z.string().min(1),
  sessionId: z.string().min(1),
  kasmId: z.string().min(1),
  userId: z.string().nullable(),
  direction: z.enum(['upload', 'download']),
  name: z.string().max(512),
  mimetype: z.string().max(255),
  bytes: z.number().int().nonnegative(),
  status: z.enum(['completed', 'refused', 'too_large', 'cancelled', 'failed']),
  reason: z.string().max(255).optional(),
  at: z.string(),
}) satisfies z.ZodType<FileTransferEvent>;

/**
 * Moves the connection-proxy's file-transfer entries into the audit log. The
 * proxy has no database; it pushes each transfer onto a Redis list, and this
 * drains it. RPOP is atomic, so a second API replica never writes one twice.
 */
@Injectable()
export class FileTransferAuditService {
  private readonly logger = new Logger(FileTransferAuditService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  @Interval('file-transfer-audit', 5_000)
  async drain(): Promise<number> {
    let raw: string[] | null;
    try {
      raw = await this.redis.client.rpop(FILE_TRANSFER_AUDIT_KEY, BATCH);
    } catch (e) {
      this.logger.warn(`could not read file transfers: ${(e as Error).message}`);
      return 0;
    }
    if (!raw?.length) return 0;

    const events: FileTransferEvent[] = [];
    for (const line of raw) {
      try {
        events.push(eventSchema.parse(JSON.parse(line)));
      } catch {
        this.logger.warn('dropped a file transfer entry that is not one');
      }
    }

    // An entry names its org and session; it is written only where the two
    // belong together, so a stray entry cannot land in another tenant's log.
    const owned = await prisma.session.findMany({
      where: { id: { in: [...new Set(events.map((e) => e.sessionId))] } },
      select: { id: true, orgId: true },
    });
    const orgOf = new Map(owned.map((s) => [s.id, s.orgId]));

    let written = 0;
    for (const e of events) {
      if (orgOf.get(e.sessionId) !== e.orgId) {
        this.logger.warn(`dropped a file transfer for session ${e.sessionId}: not in org ${e.orgId}`);
        continue;
      }
      await this.audit.record({
        orgId: e.orgId,
        actorUserId: e.userId ?? undefined,
        action: e.direction === 'upload' ? 'session.file_upload' : 'session.file_download',
        targetType: 'Session',
        targetId: e.sessionId,
        metadata: {
          name: e.name,
          mimetype: e.mimetype,
          bytes: e.bytes,
          status: e.status,
          ...(e.reason ? { reason: e.reason } : {}),
          at: e.at,
        },
      });
      written += 1;
    }
    return written;
  }
}
