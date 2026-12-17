import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    session: { count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
    workspace: { count: vi.fn(), findMany: vi.fn() },
    agent: { count: vi.fn(), findMany: vi.fn() },
    recording: { count: vi.fn() },
    metricSample: { findMany: vi.fn() },
    gpuDevice: { findMany: vi.fn() },
    server: { findMany: vi.fn() },
    deploymentZone: { findMany: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));

import { ReportingService } from './reporting.service';

describe('ReportingService', () => {
  let svc: ReportingService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new ReportingService();
  });

  it('aggregates a platform summary scoped to the org', async () => {
    prismaMock.session.count.mockResolvedValueOnce(42).mockResolvedValueOnce(7);
    prismaMock.workspace.count.mockResolvedValue(5);
    prismaMock.agent.count.mockResolvedValueOnce(3).mockResolvedValueOnce(4);
    prismaMock.recording.count.mockResolvedValue(12);

    const res = await svc.summary('org1');
    expect(res).toEqual({
      totalSessions: 42,
      activeSessions: 7,
      totalWorkspaces: 5,
      agents: { online: 3, total: 4 },
      recordings: 12,
    });
    expect(prismaMock.session.count).toHaveBeenCalledWith(expect.objectContaining({ where: { orgId: 'org1' } }));
  });

  it('buckets sessions-over-time by day', async () => {
    prismaMock.session.findMany.mockResolvedValue([
      { createdAt: new Date('2026-05-01T10:00:00Z'), workspaceId: 'w1' },
      { createdAt: new Date('2026-05-01T14:00:00Z'), workspaceId: 'w1' },
      { createdAt: new Date('2026-05-02T09:00:00Z'), workspaceId: 'w2' },
    ]);
    const res = await svc.sessionsOverTime('org1', 30);
    expect(res.series).toEqual([
      { date: '2026-05-01', count: 2 },
      { date: '2026-05-02', count: 1 },
    ]);
  });

  it('clamps the day range to <= 365', async () => {
    prismaMock.session.findMany.mockResolvedValue([]);
    await svc.sessionsOverTime('org1', 99999);
    const arg = prismaMock.session.findMany.mock.calls[0][0];
    const since = new Date(arg.where.createdAt.gte).getTime();
    const maxAgoMs = 365 * 24 * 60 * 60 * 1000;
    // since should be no older than ~365 days ago
    expect(Date.now() - since).toBeLessThanOrEqual(maxAgoMs + 60_000);
  });

  it('joins top workspaces with their friendly names', async () => {
    prismaMock.session.groupBy.mockResolvedValue([
      { workspaceId: 'w1', _count: { _all: 9 } },
      { workspaceId: 'w2', _count: { _all: 4 } },
    ]);
    prismaMock.workspace.findMany.mockResolvedValue([
      { id: 'w1', name: 'ubuntu', friendlyName: 'Ubuntu Desktop' },
      { id: 'w2', name: 'chrome', friendlyName: '' },
    ]);
    const res = await svc.topWorkspaces('org1', 30, 10);
    expect(res).toEqual([
      { workspaceId: 'w1', name: 'Ubuntu Desktop', sessions: 9 },
      { workspaceId: 'w2', name: 'chrome', sessions: 4 },
    ]);
  });
  it('scopes every monitoring query to the org and resolves server names', async () => {
    prismaMock.session.findMany.mockResolvedValue([
      {
        id: 'cmsess0000001',
        status: 'RUNNING',
        connectionType: 'GUAC_RDP',
        workspaceId: null,
        workspaceName: null,
        serverId: 'srv1',
        agentId: null,
        startedAt: new Date(),
        destroyedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        terminationReason: null,
        errorMessage: null,
      },
    ]);
    prismaMock.agent.findMany.mockResolvedValue([]);
    prismaMock.metricSample.findMany.mockResolvedValue([]);
    prismaMock.gpuDevice.findMany.mockResolvedValue([]);
    prismaMock.server.findMany.mockResolvedValue([{ id: 'srv1', hostname: 'win-ops' }]);
    prismaMock.deploymentZone.findMany.mockResolvedValue([{ id: 'z1', name: 'Frankfurt' }]);

    const res = await svc.monitoring('org1', '7d');
    expect(prismaMock.session.findMany.mock.calls[0][0].where.orgId).toBe('org1');
    expect(prismaMock.agent.findMany.mock.calls[0][0].where).toEqual({ orgId: 'org1' });
    expect(prismaMock.metricSample.findMany.mock.calls[0][0].where).toMatchObject({ orgId: 'org1', scope: 'system' });
    expect(prismaMock.deploymentZone.findMany.mock.calls[0][0].where).toEqual({ orgId: 'org1' });
    expect(prismaMock.gpuDevice.findMany.mock.calls[0][0].where).toEqual({ agent: { orgId: 'org1' }, agentId: { in: [] } });
    expect(prismaMock.server.findMany.mock.calls[0][0].where).toEqual({ orgId: 'org1', id: { in: ['srv1'] } });
    expect(res.buckets).toHaveLength(28);
    expect(res.kpis.activeSessions).toBe(1);
    expect(res.topTargets).toEqual([{ name: 'win-ops', kind: 'server', sessions: 1 }]);
    expect(res.filters).toEqual({ zoneId: null, agentId: null, zones: [{ id: 'z1', name: 'Frankfurt' }], agents: [] });
  });

  it('narrows the monitoring report to one zone and reads per-agent samples', async () => {
    const seen = new Date();
    prismaMock.session.findMany.mockResolvedValue([]);
    prismaMock.agent.findMany.mockResolvedValue([
      { id: 'a1', zoneId: 'z1', hostname: 'fra-1', status: 'ONLINE', maxSessions: 4, currentSessions: 1, loadPercent: 30, memTotalMb: 100, memFreeMb: 50, lastHeartbeatAt: seen, updatedAt: seen },
      { id: 'a2', zoneId: 'z2', hostname: 'nyc-1', status: 'ONLINE', maxSessions: 4, currentSessions: 0, loadPercent: 10, memTotalMb: 100, memFreeMb: 90, lastHeartbeatAt: seen, updatedAt: seen },
    ]);
    prismaMock.deploymentZone.findMany.mockResolvedValue([]);
    prismaMock.metricSample.findMany.mockResolvedValue([
      { metric: 'cpu', value: 30, sampledAt: seen, refId: 'a1' },
    ]);
    prismaMock.gpuDevice.findMany.mockResolvedValue([]);
    prismaMock.server.findMany.mockResolvedValue([]);

    const res = await svc.monitoring('org1', '24h', { zoneId: 'z1' });
    const sessionWhere = prismaMock.session.findMany.mock.calls[0][0].where;
    expect(sessionWhere).toMatchObject({ orgId: 'org1', zoneId: 'z1' });
    expect(sessionWhere.agentId).toBeUndefined();
    expect(prismaMock.metricSample.findMany.mock.calls[0][0].where).toMatchObject({
      orgId: 'org1',
      scope: 'agent',
      refId: { in: ['a1'] },
    });
    expect(res.agents.map((a) => a.hostname)).toEqual(['fra-1']);
    expect(res.kpis.agentsTotal).toBe(1);
    expect(res.agentsOnlineSeries.filter((v) => v !== null)).toEqual([1]);
    expect(res.filters.agents.map((a) => a.hostname)).toEqual(['fra-1', 'nyc-1']);
    expect(res.filters.zoneId).toBe('z1');
  });
});
