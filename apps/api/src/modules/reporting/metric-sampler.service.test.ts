import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    agent: { findMany: vi.fn() },
    gpuDevice: { findMany: vi.fn() },
    session: { groupBy: vi.fn() },
    metricSample: { createMany: vi.fn(), deleteMany: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));

import { MetricSamplerService } from './metric-sampler.service';

describe('MetricSamplerService', () => {
  let svc: MetricSamplerService;
  const now = new Date('2026-12-16T12:00:00Z');

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new MetricSamplerService();
    prismaMock.metricSample.createMany.mockResolvedValue({ count: 0 });
  });

  it('writes one system sample per metric and org', async () => {
    prismaMock.agent.findMany.mockResolvedValue([
      { orgId: 'o1', status: 'ONLINE', loadPercent: 40, memTotalMb: 1000, memFreeMb: 500 },
      { orgId: 'o1', status: 'ONLINE', loadPercent: 80, memTotalMb: 1000, memFreeMb: 100 },
      { orgId: 'o1', status: 'OFFLINE', loadPercent: 99, memTotalMb: 1000, memFreeMb: 0 },
      { orgId: 'o2', status: 'OFFLINE', loadPercent: 0, memTotalMb: 0, memFreeMb: 0 },
    ]);
    prismaMock.gpuDevice.findMany.mockResolvedValue([
      { inUse: true, agent: { orgId: 'o1', status: 'ONLINE' } },
      { inUse: false, agent: { orgId: 'o1', status: 'ONLINE' } },
    ]);
    prismaMock.session.groupBy.mockResolvedValue([{ orgId: 'o1', _count: { _all: 3 } }]);

    await svc.sample(now);
    const rows = prismaMock.metricSample.createMany.mock.calls[0][0].data as Array<Record<string, unknown>>;
    const o1 = Object.fromEntries(rows.filter((r) => r.orgId === 'o1').map((r) => [r.metric, r.value]));
    expect(o1).toEqual({ agents_online: 2, sessions: 3, cpu: 60, mem: 70, gpu: 50 });
    const o2 = rows.filter((r) => r.orgId === 'o2').map((r) => r.metric);
    expect(o2).toEqual(['agents_online', 'sessions']);
    expect(rows.every((r) => r.scope === 'system' && r.sampledAt === now)).toBe(true);
  });

  it('skips the write when there is nothing to sample', async () => {
    prismaMock.agent.findMany.mockResolvedValue([]);
    prismaMock.gpuDevice.findMany.mockResolvedValue([]);
    prismaMock.session.groupBy.mockResolvedValue([]);
    expect(await svc.sample(now)).toBe(0);
    expect(prismaMock.metricSample.createMany).not.toHaveBeenCalled();
  });

  it('prunes system samples older than 35 days', async () => {
    prismaMock.metricSample.deleteMany.mockResolvedValue({ count: 4 });
    expect(await svc.prune(now)).toBe(4);
    const where = prismaMock.metricSample.deleteMany.mock.calls[0][0].where;
    expect(where.scope).toBe('system');
    expect(where.sampledAt.lt.toISOString()).toBe('2026-11-11T12:00:00.000Z');
  });

  it('never throws out of the scheduled tick', async () => {
    prismaMock.agent.findMany.mockRejectedValue(new Error('db down'));
    prismaMock.gpuDevice.findMany.mockResolvedValue([]);
    prismaMock.session.groupBy.mockResolvedValue([]);
    await expect(svc.tick()).resolves.toBe(0);
  });
});
