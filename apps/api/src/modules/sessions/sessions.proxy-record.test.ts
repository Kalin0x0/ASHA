import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    session: { findFirst: vi.fn(), update: vi.fn() },
    workspace: { findUnique: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));
vi.mock('../../common/audit.service', () => ({ AuditService: class {} }));
vi.mock('../../common/redis.service', () => ({ RedisService: class {} }));
vi.mock('./scheduler.service', () => ({ SchedulerService: class {} }));

import { SessionsService } from './sessions.service';

const SESSION = {
  id: 'sess1',
  kasmId: 'kid1',
  orgId: 'org1',
  userId: 'user1',
  serverId: 'srv1',
  workspaceId: null,
  status: 'RUNNING',
  connectionUrl: null,
  errorMessage: null,
  streamProfile: {},
};

const RECORD = 'asha:proxy:session:kid1';
const JOIN = 'asha:proxy:guac:kid1';
const OWNER = { sub: 'user1', orgId: 'org1', isSystemAdmin: false } as never;
const ADMIN = { sub: 'admin1', orgId: 'org1', isSystemAdmin: true } as never;

/**
 * The proxy dials a desktop from a Redis record that lives for an hour. Nothing
 * renewed it, so a stream that dropped later than that could not come back: the
 * viewer retried forever against "session not found".
 */
describe('SessionsService — the proxy record lasts as long as the desktop is used', () => {
  let svc: SessionsService;
  let redis: { get: ReturnType<typeof vi.fn>; expire: ReturnType<typeof vi.fn> };
  let servers: { restoreProxyRecord: ReturnType<typeof vi.fn> };
  let rbac: { effectivePermissions: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    redis = { get: vi.fn().mockResolvedValue(null), expire: vi.fn().mockResolvedValue(true) };
    servers = { restoreProxyRecord: vi.fn().mockResolvedValue(true) };
    rbac = { effectivePermissions: vi.fn().mockResolvedValue(new Set(['SESSION_LAUNCH'])) };
    svc = new SessionsService(
      {} as never, // scheduler
      redis as never,
      { record: vi.fn() } as never, // audit
      undefined, undefined, undefined, undefined,
      servers as never,
      undefined,
      rbac as never,
    );
    prismaMock.session.findFirst.mockResolvedValue(SESSION);
    prismaMock.session.update.mockResolvedValue({});
  });

  it('renews the record and the join uuid on every keepalive', async () => {
    await svc.keepalive('sess1', OWNER);
    expect(redis.expire).toHaveBeenCalledWith(RECORD, 3600);
    expect(redis.expire).toHaveBeenCalledWith(JOIN, 3600);
    expect(servers.restoreProxyRecord).not.toHaveBeenCalled();
  });

  it('writes the record again when a keepalive finds it gone', async () => {
    redis.expire.mockResolvedValue(false);
    await svc.keepalive('sess1', OWNER);
    expect(servers.restoreProxyRecord).toHaveBeenCalledWith(SESSION);
  });

  it('restores it for a viewer that asks to connect, before reading the file switches', async () => {
    redis.expire.mockResolvedValue(false);
    servers.restoreProxyRecord.mockImplementation(async () => {
      redis.get.mockResolvedValue({ fileTransfer: { upload: false, download: true } });
      return true;
    });
    const out = await svc.connection('sess1', OWNER);
    expect(out.fileTransfer).toEqual({ upload: false, download: true });
  });

  it.each(['TERMINATING', 'DESTROYED', 'ERROR', 'PAUSED'])('leaves a %s session undialable', async (status) => {
    prismaMock.session.findFirst.mockResolvedValue({ ...SESSION, status });
    redis.expire.mockResolvedValue(false);
    await svc.keepalive('sess1', OWNER);
    await svc.connection('sess1', OWNER);
    expect(redis.expire).not.toHaveBeenCalledWith(RECORD, expect.anything());
    expect(servers.restoreProxyRecord).not.toHaveBeenCalled();
  });

  it('does not restore it for a user who may no longer launch', async () => {
    redis.expire.mockResolvedValue(false);
    rbac.effectivePermissions.mockResolvedValue(new Set(['SESSION_VIEW']));
    await svc.connection('sess1', OWNER);
    expect(servers.restoreProxyRecord).not.toHaveBeenCalled();

    await svc.connection('sess1', ADMIN);
    expect(servers.restoreProxyRecord).toHaveBeenCalledTimes(1);
  });

  it('cannot rebuild a container session, whose credentials only the agent had', async () => {
    prismaMock.session.findFirst.mockResolvedValue({ ...SESSION, serverId: null });
    redis.expire.mockResolvedValue(false);
    await svc.connection('sess1', OWNER);
    expect(servers.restoreProxyRecord).not.toHaveBeenCalled();
  });
});
