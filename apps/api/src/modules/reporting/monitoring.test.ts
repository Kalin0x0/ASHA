import { describe, expect, it } from 'vitest';
import {
  type AgentRow,
  type SessionRow,
  aggregate,
  concurrencyPeaks,
  failureReason,
  fleetSamples,
  isFailedLaunch,
  parseId,
  parseRange,
  percentile,
  windowFor,
} from './monitoring';

const NOW = Date.parse('2026-12-16T12:30:00Z');
const at = (iso: string) => new Date(iso);

function session(over: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'cmsession000001',
    status: 'DESTROYED',
    connectionType: 'KASMVNC',
    workspaceId: 'w1',
    workspaceName: 'Ubuntu Desktop',
    serverId: null,
    agentId: 'a1',
    startedAt: at('2026-12-16T10:00:30Z'),
    destroyedAt: at('2026-12-16T11:00:00Z'),
    createdAt: at('2026-12-16T10:00:00Z'),
    updatedAt: at('2026-12-16T11:00:00Z'),
    terminationReason: 'user_ended',
    errorMessage: null,
    ...over,
  };
}

function agent(over: Partial<AgentRow> = {}): AgentRow {
  return {
    id: 'a1',
    hostname: 'agent-1',
    status: 'ONLINE',
    maxSessions: 10,
    currentSessions: 2,
    loadPercent: 42,
    memTotalMb: 16000,
    memFreeMb: 4000,
    lastHeartbeatAt: at('2026-12-16T12:29:50Z'),
    updatedAt: at('2026-12-16T12:29:50Z'),
    ...over,
  };
}

const base = { range: '24h' as const, now: NOW, agents: [agent()], samples: [], serverNames: new Map(), gpu: { total: 0, inUse: 0 } };

describe('monitoring helpers', () => {
  it('falls back to 24h for unknown ranges', () => {
    expect(parseRange('7d')).toBe('7d');
    expect(parseRange('30d')).toBe('30d');
    expect(parseRange('1y')).toBe('24h');
    expect(parseRange(undefined)).toBe('24h');
  });

  it('aligns buckets so the last one holds now', () => {
    const w = windowFor('24h', NOW);
    expect(new Date(w.start).toISOString()).toBe('2026-12-15T13:00:00.000Z');
    expect(w.buckets).toBe(24);
    expect(w.start + 24 * w.bucketMs).toBeGreaterThan(NOW);
  });

  it('picks nearest-rank percentiles', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([1, 2, 3, 4, 10], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 10], 95)).toBe(10);
  });

  it('counts overlap peaks per bucket and treats back-to-back sessions as sequential', () => {
    const w = windowFor('24h', NOW);
    const peaks = concurrencyPeaks(
      w,
      [
        session({ id: 's1', startedAt: at('2026-12-16T10:00:00Z'), destroyedAt: at('2026-12-16T10:30:00Z') }),
        session({ id: 's2', startedAt: at('2026-12-16T10:30:00Z'), destroyedAt: at('2026-12-16T11:30:00Z') }),
        session({ id: 's3', startedAt: at('2026-12-16T10:45:00Z'), destroyedAt: null, status: 'RUNNING' }),
      ],
      NOW,
    );
    const hour = (iso: string) => peaks[Math.floor((Date.parse(iso) - w.start) / w.bucketMs)];
    expect(hour('2026-12-16T09:00:00Z')).toBe(0);
    expect(hour('2026-12-16T10:00:00Z')).toBe(2);
    expect(hour('2026-12-16T11:00:00Z')).toBe(2);
    expect(hour('2026-12-16T12:00:00Z')).toBe(1);
  });
});

describe('aggregate', () => {
  it('splits launches into ok and failed and reports the KPIs', () => {
    const r = aggregate({
      ...base,
      sessions: [
        session({ id: 's1' }),
        session({ id: 's2', status: 'ERROR', startedAt: null, destroyedAt: null, errorMessage: 'no agent' }),
        session({ id: 's3', status: 'RUNNING', destroyedAt: null, createdAt: at('2026-12-16T12:10:00Z'), startedAt: at('2026-12-16T12:10:20Z') }),
      ],
    });
    expect(r.kpis).toMatchObject({ launches: 3, failedLaunches: 1, activeSessions: 1, agentsOnline: 1, agentsTotal: 1 });
    expect(r.activity.reduce((n, b) => n + b.ok, 0)).toBe(2);
    expect(r.activity.reduce((n, b) => n + b.failed, 0)).toBe(1);
    expect(r.endings).toEqual(
      expect.arrayContaining([
        { reason: 'user_ended', count: 1 },
        { reason: 'failed', count: 1 },
      ]),
    );
  });

  it('measures launch time only for container sessions', () => {
    const r = aggregate({
      ...base,
      sessions: [
        session({ id: 's1', createdAt: at('2026-12-16T10:00:00Z'), startedAt: at('2026-12-16T10:00:20Z') }),
        session({ id: 's2', createdAt: at('2026-12-16T10:05:00Z'), startedAt: at('2026-12-16T10:05:40Z') }),
        session({ id: 's3', serverId: 'srv1', connectionType: 'GUAC_RDP', createdAt: at('2026-12-16T10:06:00Z'), startedAt: at('2026-12-16T10:06:00Z') }),
      ],
    });
    expect(r.launchDuration.samples).toBe(2);
    expect(r.launchDuration.p50).toBe(20);
    expect(r.launchDuration.p95).toBe(40);
  });

  it('names server targets by hostname and ranks them', () => {
    const r = aggregate({
      ...base,
      serverNames: new Map([['srv1', 'win-11-ops']]),
      sessions: [
        session({ id: 's1', serverId: 'srv1', workspaceId: null, workspaceName: null }),
        session({ id: 's2', serverId: 'srv1', workspaceId: null, workspaceName: null }),
        session({ id: 's3' }),
      ],
    });
    expect(r.topTargets).toEqual([
      { name: 'win-11-ops', kind: 'server', sessions: 2 },
      { name: 'Ubuntu Desktop', kind: 'workspace', sessions: 1 },
    ]);
    expect(r.protocols[0]).toEqual({ protocol: 'KASMVNC', count: 3 });
  });

  it('averages system samples per bucket and leaves gaps as null', () => {
    const r = aggregate({
      ...base,
      sessions: [],
      samples: [
        { metric: 'cpu', value: 40, sampledAt: at('2026-12-16T12:05:00Z') },
        { metric: 'cpu', value: 60, sampledAt: at('2026-12-16T12:10:00Z') },
        { metric: 'mem', value: 70, sampledAt: at('2026-12-16T12:10:00Z') },
      ],
    });
    expect(r.resources.at(-1)).toEqual({ cpu: 50, mem: 70, gpu: null });
    expect(r.resources[0]).toEqual({ cpu: null, mem: null, gpu: null });
  });

  it('reports agent capacity and an event for agents that are down', () => {
    const r = aggregate({
      ...base,
      sessions: [],
      agents: [agent(), agent({ id: 'a2', hostname: 'agent-2', status: 'OFFLINE', lastHeartbeatAt: at('2026-12-16T11:00:00Z') })],
    });
    expect(r.agents[0]).toMatchObject({ hostname: 'agent-1', used: 2, capacity: 10, cpuPct: 42, memPct: 75 });
    expect(r.agents[1]).toMatchObject({ hostname: 'agent-2', cpuPct: null, memPct: null });
    expect(r.events[0]).toMatchObject({ type: 'agent_down', severity: 'warning', agent: 'agent-2' });
  });

  it('lists newest events first with a short session reference', () => {
    const r = aggregate({ ...base, sessions: [session({ id: 'cmabcdef123456' })] });
    expect(r.events.map((e) => e.type)).toEqual(['ended', 'launched']);
    expect(r.events[0]).toMatchObject({ ref: '123456', durationSec: 3570, detail: 'user_ended', agent: 'agent-1' });
  });
});

describe('failed launches', () => {
  const neverStarted = { startedAt: null, terminationReason: 'admin_terminate' } as const;

  it('counts sessions the reaper moved on from ERROR as failed', () => {
    expect(isFailedLaunch(session({ status: 'ERROR' }))).toBe(true);
    expect(isFailedLaunch(session({ ...neverStarted, errorMessage: 'Launch timed out before the workspace became ready.' }))).toBe(true);
    expect(isFailedLaunch(session({ startedAt: null, terminationReason: 'launch_timeout' }))).toBe(true);
  });

  it('leaves cancelled, running and reaped sessions alone', () => {
    expect(isFailedLaunch(session({ ...neverStarted, errorMessage: null }))).toBe(false);
    expect(isFailedLaunch(session({ status: 'PROVISIONING', startedAt: null, destroyedAt: null, errorMessage: 'retrying' }))).toBe(false);
    expect(isFailedLaunch(session({ errorMessage: 'Reaped: stale keepalive >1h' }))).toBe(false);
  });

  it('groups launch errors into reasons', () => {
    const reason = (errorMessage: string | null, terminationReason: string | null = null) =>
      failureReason({ errorMessage, terminationReason });
    expect(reason('Launch timed out before the workspace became ready.')).toBe('timeout');
    expect(reason(null, 'launch_timeout')).toBe('timeout');
    expect(reason('No deployment agent is online to run this workspace.')).toBe('no_agent');
    expect(reason('Provisioning is temporarily unavailable (message bus down).')).toBe('unavailable');
    expect(reason('RDP authentication failed')).toBe('authentication');
    expect(reason('pull access denied for repo/img')).toBe('authentication');
    expect(reason('manifest unknown')).toBe('image');
    expect(reason('connect ECONNREFUSED 10.0.0.1:3389')).toBe('network');
    expect(reason('something odd')).toBe('other');
    expect(reason(null)).toBe('other');
  });

  it('feeds failed launches into the KPIs, activity, reasons and events', () => {
    const r = aggregate({
      ...base,
      sessions: [
        session(),
        session({ id: 'cmsessionfail01', ...neverStarted, errorMessage: 'Launch timed out before the workspace became ready.' }),
      ],
    });
    expect(r.kpis.failedLaunches).toBe(1);
    expect(r.activity.reduce((n, b) => n + b.failed, 0)).toBe(1);
    expect(r.failures).toEqual([{ reason: 'timeout', count: 1 }]);
    expect(r.endings.find((e) => e.reason === 'failed')?.count).toBe(1);
    expect(r.events.filter((e) => e.type === 'failed')).toHaveLength(1);
    expect(r.events.some((e) => e.id === 'cmsessionfail01:end')).toBe(false);
  });
});

describe('filter helpers', () => {
  it('folds per-agent samples into one fleet sample per tick', () => {
    const t1 = at('2026-12-16T12:00:00Z');
    const t2 = at('2026-12-16T12:05:00Z');
    const rows = fleetSamples([
      { metric: 'cpu', value: 20, sampledAt: t1, refId: 'a1' },
      { metric: 'cpu', value: 40, sampledAt: t1, refId: 'a2' },
      { metric: 'mem', value: 50, sampledAt: t1, refId: 'a1' },
      { metric: 'cpu', value: 10, sampledAt: t2, refId: 'a1' },
    ]);
    const tick = (t: Date) =>
      Object.fromEntries(rows.filter((r) => r.sampledAt.getTime() === t.getTime()).map((r) => [r.metric, r.value]));
    expect(tick(t1)).toEqual({ agents_online: 2, cpu: 30, mem: 50 });
    expect(tick(t2)).toEqual({ agents_online: 1, cpu: 10 });
  });

  it('only passes cuid-like ids on', () => {
    expect(parseId('cmj7x0k2p0001abcd')).toBe('cmj7x0k2p0001abcd');
    expect(parseId(undefined)).toBeUndefined();
    expect(parseId('')).toBeUndefined();
    expect(parseId("x' OR 1=1")).toBeUndefined();
    expect(parseId('a'.repeat(64))).toBeUndefined();
  });
});
