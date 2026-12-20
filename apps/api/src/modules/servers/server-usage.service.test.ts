import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    session: { findMany: vi.fn(), updateMany: vi.fn() },
    server: { findMany: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock, runUnscoped: <T>(fn: () => T) => fn() }));

import { ServerUsageService, toResources } from './server-usage.service';

const NOW = new Date('2026-12-20T15:00:00.000Z');
const guest = (ref: string, over: Partial<Record<string, unknown>> = {}) => ({
  ref,
  running: true,
  cpuPct: 23.74,
  memUsedMb: 1843.2,
  memTotalMb: 24576,
  ...over,
});

describe('ServerUsageService', () => {
  let guestUsage: ReturnType<typeof vi.fn>;
  let providers: { usageDriverFor: ReturnType<typeof vi.fn> };
  let svc: ServerUsageService;

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.session.updateMany.mockResolvedValue({ count: 1 });
    guestUsage = vi.fn();
    providers = { usageDriverFor: vi.fn().mockResolvedValue({ guestUsage }) };
    svc = new ServerUsageService(providers as never);
  });

  it('does nothing without a running server session', async () => {
    prismaMock.session.findMany.mockResolvedValue([]);
    expect(await svc.poll(NOW)).toBe(0);
    expect(prismaMock.server.findMany).not.toHaveBeenCalled();
    expect(providers.usageDriverFor).not.toHaveBeenCalled();
  });

  it('asks each provider once and writes the figures onto every session of the server', async () => {
    prismaMock.session.findMany.mockResolvedValue([
      { id: 's1', orgId: 'org1', serverId: 'desk-1' },
      { id: 's2', orgId: 'org1', serverId: 'shared-host' },
      { id: 's3', orgId: 'org1', serverId: 'shared-host' },
    ]);
    prismaMock.server.findMany.mockResolvedValue([
      { id: 'desk-1', orgId: 'org1', vmProviderId: 'pve', vmRef: '102' },
      { id: 'shared-host', orgId: 'org1', vmProviderId: 'pve', vmRef: '100' },
    ]);
    guestUsage.mockResolvedValue(
      new Map([
        ['102', guest('102', { memUsedMb: null, memTotalMb: 16384 })],
        ['100', guest('100')],
      ]),
    );

    expect(await svc.poll(NOW)).toBe(3);

    expect(prismaMock.session.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'RUNNING', serverId: { not: null } } }),
    );
    expect(providers.usageDriverFor).toHaveBeenCalledTimes(1);
    expect(providers.usageDriverFor).toHaveBeenCalledWith('org1', 'pve');
    expect(guestUsage).toHaveBeenCalledWith(expect.arrayContaining(['102', '100']));
    expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
      where: { id: 's1', orgId: 'org1' },
      data: {
        resources: { cpuPct: 23.7, memMb: null, memLimitMb: 16384, source: 'hypervisor', at: NOW.toISOString() },
      },
    });
    expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
      where: { id: 's3', orgId: 'org1' },
      data: {
        resources: { cpuPct: 23.7, memMb: 1843, memLimitMb: 24576, source: 'hypervisor', at: NOW.toISOString() },
      },
    });
  });

  it('keeps each org on its own provider and never crosses a session onto a foreign server', async () => {
    prismaMock.session.findMany.mockResolvedValue([
      { id: 's1', orgId: 'org1', serverId: 'a' },
      { id: 's2', orgId: 'org2', serverId: 'a' },
      { id: 's3', orgId: 'org2', serverId: 'b' },
    ]);
    prismaMock.server.findMany.mockResolvedValue([
      { id: 'a', orgId: 'org1', vmProviderId: 'p1', vmRef: '1' },
      { id: 'b', orgId: 'org2', vmProviderId: 'p2', vmRef: '1' },
    ]);
    guestUsage.mockResolvedValue(new Map([['1', guest('1')]]));

    expect(await svc.poll(NOW)).toBe(2);
    expect(providers.usageDriverFor).toHaveBeenCalledWith('org1', 'p1');
    expect(providers.usageDriverFor).toHaveBeenCalledWith('org2', 'p2');
    const ids = prismaMock.session.updateMany.mock.calls.map(([q]) => (q as { where: { id: string } }).where.id);
    expect(ids.sort()).toEqual(['s1', 's3']);
  });

  it('writes an empty reading for a guest that is off or unknown, not zeros', async () => {
    prismaMock.session.findMany.mockResolvedValue([
      { id: 's1', orgId: 'org1', serverId: 'off' },
      { id: 's2', orgId: 'org1', serverId: 'gone' },
    ]);
    prismaMock.server.findMany.mockResolvedValue([
      { id: 'off', orgId: 'org1', vmProviderId: 'pve', vmRef: '108' },
      { id: 'gone', orgId: 'org1', vmProviderId: 'pve', vmRef: '777' },
    ]);
    guestUsage.mockResolvedValue(new Map([['108', guest('108', { running: false })]]));

    await svc.poll(NOW);
    const empty = { cpuPct: null, memMb: null, memLimitMb: null, source: 'hypervisor', at: NOW.toISOString() };
    expect(prismaMock.session.updateMany).toHaveBeenCalledWith({ where: { id: 's1', orgId: 'org1' }, data: { resources: empty } });
    expect(prismaMock.session.updateMany).toHaveBeenCalledWith({ where: { id: 's2', orgId: 'org1' }, data: { resources: empty } });
  });

  it('leaves the last reading alone when the provider is down or switched off', async () => {
    prismaMock.session.findMany.mockResolvedValue([
      { id: 's1', orgId: 'org1', serverId: 'a' },
      { id: 's2', orgId: 'org1', serverId: 'b' },
    ]);
    prismaMock.server.findMany.mockResolvedValue([
      { id: 'a', orgId: 'org1', vmProviderId: 'down', vmRef: '1' },
      { id: 'b', orgId: 'org1', vmProviderId: 'disabled', vmRef: '2' },
    ]);
    providers.usageDriverFor.mockImplementation(async (_org: string, id: string) =>
      id === 'down' ? { guestUsage: vi.fn().mockRejectedValue(new Error('ETIMEDOUT')) } : null,
    );

    expect(await svc.poll(NOW)).toBe(0);
    expect(prismaMock.session.updateMany).not.toHaveBeenCalled();
  });

  it('skips a tick while the previous one is still waiting on a provider', async () => {
    let release: () => void = () => undefined;
    prismaMock.session.findMany.mockReturnValue(new Promise((r) => (release = () => r([]))));
    const first = svc.tick();
    expect(await svc.tick()).toBe(0);
    release();
    await first;
    expect(prismaMock.session.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('toResources', () => {
  it('rounds CPU to a tenth and memory to whole MB', () => {
    expect(toResources(guest('1', { cpuPct: 4.449, memUsedMb: 1843.6, memTotalMb: 24575.9 }) as never, NOW)).toEqual({
      cpuPct: 4.4,
      memMb: 1844,
      memLimitMb: 24576,
      source: 'hypervisor',
      at: NOW.toISOString(),
    });
  });
});
