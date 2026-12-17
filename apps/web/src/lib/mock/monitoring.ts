import type { ApiMonitoringReport, MonitoringRange } from '@/lib/api/endpoints';
import type { Agent, Zone } from '@/lib/types';

const SHAPE: Record<MonitoringRange, { bucketMinutes: number; buckets: number }> = {
  '24h': { bucketMinutes: 60, buckets: 24 },
  '7d': { bucketMinutes: 360, buckets: 28 },
  '30d': { bucketMinutes: 1440, buckets: 30 },
};

/** Small deterministic PRNG so the demo dashboard looks the same on every load. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Office-hours curve in 0..1 for a UTC timestamp. */
function load(ts: number): number {
  const d = new Date(ts);
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60;
  const weekday = d.getUTCDay() % 6 === 0 ? 0.45 : 1;
  return weekday * (0.18 + 0.82 * Math.max(0, Math.sin(((hour - 6) / 14) * Math.PI)));
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function buildMockMonitoring(
  range: MonitoringRange,
  allAgents: Agent[],
  workspaces: string[],
  now: number,
  opts: { zones?: Zone[]; zoneId?: string; agentId?: string } = {},
): ApiMonitoringReport {
  const zones = opts.zones ?? [];
  const zoneIdOf = (name: string) => zones.find((z) => z.name === name)?.id ?? name;
  const agents = allAgents.filter(
    (a) => (!opts.zoneId || zoneIdOf(a.zone) === opts.zoneId) && (!opts.agentId || a.id === opts.agentId),
  );
  // A narrowed view carries its agents' share of the fleet's traffic.
  const allOnline = allAgents.filter((a) => a.status === 'ONLINE').length;
  const share = allOnline ? agents.filter((a) => a.status === 'ONLINE').length / allOnline : 0;
  const { bucketMinutes, buckets } = SHAPE[range];
  const bucketMs = bucketMinutes * 60_000;
  const end = Math.floor(now / bucketMs) * bucketMs + bucketMs;
  const start = end - buckets * bucketMs;
  const rand = rng(range === '24h' ? 24 : range === '7d' ? 7 : 30);
  const perHour = bucketMinutes / 60;

  const stamps = Array.from({ length: buckets }, (_, i) => start + i * bucketMs);
  const activity = stamps.map((ts) => {
    const l = range === '24h' ? load(ts) : 0.55 + rand() * 0.35;
    const ok = Math.round((6 + l * 22) * perHour * (0.85 + rand() * 0.3) * share);
    const failed = rand() < 0.22 && ok > 0 ? Math.max(1, Math.round(ok * 0.04 * rand() * 3)) : 0;
    return { ok, failed };
  });
  const concurrency = stamps.map((ts) =>
    Math.round((4 + (range === '24h' ? load(ts) : 0.7 + rand() * 0.25) * 26 + rand() * 3) * share),
  );
  const hasGpu = agents.some((a) => a.gpuPct !== null);
  const resources = stamps.map((ts) => {
    const l = range === '24h' ? load(ts) : 0.5 + rand() * 0.3;
    return {
      cpu: r1(22 + l * 48 + rand() * 6),
      mem: r1(46 + l * 22 + rand() * 4),
      gpu: hasGpu ? r1(10 + l * 52 + rand() * 8) : null,
    };
  });
  const durations = stamps.map(() => {
    const p50 = r1(16 + rand() * 9);
    return { p50, p95: r1(p50 + 18 + rand() * 30) };
  });

  const launches = activity.reduce((n, b) => n + b.ok + b.failed, 0);
  const failedLaunches = activity.reduce((n, b) => n + b.failed, 0);
  const split = (share: number) => Math.round(launches * share);
  const online = agents.filter((a) => a.status === 'ONLINE');
  const active = online.reduce((n, a) => n + a.sessions, 0);
  const sortedP50 = durations.map((d) => d.p50).sort((a, b) => a - b);
  const sortedP95 = durations.map((d) => d.p95).sort((a, b) => a - b);

  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const host = (i: number) => online[i % Math.max(1, online.length)]?.hostname ?? null;
  const timeouts = Math.ceil(failedLaunches * 0.5);
  const auth = Math.round(failedLaunches * 0.25);
  const image = Math.round(failedLaunches * 0.15);
  const failures = [
    { reason: 'timeout', count: timeouts },
    { reason: 'authentication', count: auth },
    { reason: 'image', count: image },
    { reason: 'network', count: Math.max(0, failedLaunches - timeouts - auth - image) },
  ].filter((f) => f.count > 0);
  const ws = (i: number) => workspaces[i % Math.max(1, workspaces.length)] ?? null;
  const events: ApiMonitoringReport['events'] = [
    { id: 'e1', at: at(2), type: 'launched', severity: 'info', agent: host(0), ref: '4f2a91', protocol: 'KASMVNC', target: ws(0), durationSec: null, detail: null },
    { id: 'e2', at: at(6), type: 'ended', severity: 'info', agent: host(1), ref: 'b81c07', protocol: 'GUAC_RDP', target: ws(1), durationSec: 2710, detail: 'user_ended' },
    { id: 'e3', at: at(11), type: 'failed', severity: 'error', agent: host(2), ref: '9d3e55', protocol: 'KASMVNC', target: ws(2), durationSec: null, detail: 'Image pull timed out' },
    { id: 'e4', at: at(19), type: 'launched', severity: 'info', agent: host(1), ref: '70aa1c', protocol: 'NEKO_WEBRTC', target: ws(3), durationSec: null, detail: null },
    { id: 'e5', at: at(27), type: 'ended', severity: 'warning', agent: host(0), ref: 'c4e8f2', protocol: 'KASMVNC', target: ws(0), durationSec: 300, detail: 'launch_timeout' },
    { id: 'e6', at: at(41), type: 'ended', severity: 'info', agent: host(2), ref: '1b9d33', protocol: 'KASMVNC', target: ws(4), durationSec: 5412, detail: 'idle_timeout' },
    { id: 'e7', at: at(58), type: 'launched', severity: 'info', agent: host(0), ref: 'e02f6b', protocol: 'GUAC_SSH', target: ws(1), durationSec: null, detail: null },
    { id: 'e8', at: at(73), type: 'ended', severity: 'info', agent: host(1), ref: '5ac7d0', protocol: 'GUAC_RDP', target: ws(2), durationSec: 1810, detail: 'admin_terminate' },
  ];
  const offline = agents.find((a) => a.status !== 'ONLINE');
  if (offline && online.length) {
    events.splice(3, 0, {
      id: 'e-agent',
      at: at(15),
      type: 'agent_down',
      severity: 'warning',
      agent: offline.hostname,
      ref: null,
      protocol: null,
      target: null,
      durationSec: null,
      detail: offline.status,
    });
  }

  return {
    range,
    generatedAt: new Date(now).toISOString(),
    bucketMinutes,
    buckets: stamps.map((ts) => new Date(ts).toISOString()),
    kpis: {
      activeSessions: active,
      launches,
      failedLaunches,
      agentsOnline: online.length,
      agentsTotal: agents.length,
      peakConcurrent: Math.max(...concurrency),
      avgSessionMinutes: 47.5,
      medianSessionMinutes: 32,
    },
    activity,
    concurrency,
    resources,
    agentsOnlineSeries: stamps.map(() => online.length),
    protocols: [
      { protocol: 'KASMVNC', count: split(0.61) },
      { protocol: 'GUAC_RDP', count: split(0.24) },
      { protocol: 'NEKO_WEBRTC', count: split(0.1) },
      { protocol: 'GUAC_SSH', count: launches - split(0.61) - split(0.24) - split(0.1) },
    ].filter((p) => p.count > 0),
    launchDuration: {
      series: durations,
      p50: sortedP50[Math.floor(sortedP50.length / 2)] ?? null,
      p95: sortedP95[Math.floor(sortedP95.length * 0.95)] ?? null,
      samples: split(0.7),
    },
    endings: [
      { reason: 'user_ended', count: split(0.42) },
      { reason: 'idle_timeout', count: split(0.31) },
      { reason: 'admin_terminate', count: split(0.14) },
      { reason: 'failed', count: failedLaunches },
      { reason: 'launch_timeout', count: split(0.01) },
    ].filter((e) => e.count > 0),
    topTargets: workspaces.slice(0, 6).map((name, i) => ({ name, kind: 'workspace' as const, sessions: Math.round(launches * (0.3 / (i + 1))) })),
    agents: agents.map((a) => ({
      id: a.id,
      hostname: a.hostname,
      status: a.status,
      used: a.sessions,
      capacity: a.maxSessions,
      cpuPct: a.status === 'ONLINE' ? r1(a.cpuPct) : null,
      memPct: a.status === 'ONLINE' && a.memTotalMb > 0 ? r1((a.memUsedMb / a.memTotalMb) * 100) : null,
      lastHeartbeatAt: at(0.2),
    })),
    gpu: { total: hasGpu ? 4 : 0, inUse: hasGpu ? 2 : 0 },
    events: online.length ? events : events.filter((e) => e.type === 'agent_down'),
    failures,
    filters: {
      zoneId: opts.zoneId ?? null,
      agentId: opts.agentId ?? null,
      zones: zones.map((z) => ({ id: z.id, name: z.name })),
      agents: allAgents
        .map((a) => ({ id: a.id, hostname: a.hostname, zoneId: zoneIdOf(a.zone) }))
        .sort((a, b) => a.hostname.localeCompare(b.hostname)),
    },
  };
}
