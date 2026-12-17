/**
 * Pure aggregation for the monitoring dashboard. Everything here works on rows
 * the service has already loaded for one org, so it can be tested without a
 * database and never widens a query on its own.
 */
import { ACTIVE_SESSION_STATUSES } from '@asha/contracts';

export type MonitoringRange = '24h' | '7d' | '30d';

export const MONITORING_RANGES: Record<MonitoringRange, { bucketMinutes: number; buckets: number }> = {
  '24h': { bucketMinutes: 60, buckets: 24 },
  '7d': { bucketMinutes: 360, buckets: 28 },
  '30d': { bucketMinutes: 1440, buckets: 30 },
};

export function parseRange(v?: string): MonitoringRange {
  return v === '7d' || v === '30d' ? v : '24h';
}

export interface MonitoringFilter {
  zoneId?: string;
  agentId?: string;
}

/** Ids are cuids; anything else is dropped rather than passed on to a query. */
export function parseId(v?: string): string | undefined {
  return v && /^[a-z0-9]{8,40}$/i.test(v) ? v : undefined;
}

export const ACTIVE_STATUSES = ACTIVE_SESSION_STATUSES;

export interface Window {
  start: number;
  bucketMs: number;
  buckets: number;
}

/** Buckets aligned to the bucket size; the last one holds `now`. */
export function windowFor(range: MonitoringRange, now: number): Window {
  const { bucketMinutes, buckets } = MONITORING_RANGES[range];
  const bucketMs = bucketMinutes * 60_000;
  const end = Math.floor(now / bucketMs) * bucketMs + bucketMs;
  return { start: end - buckets * bucketMs, bucketMs, buckets };
}

export function bucketOf(w: Window, t: number): number {
  const i = Math.floor((t - w.start) / w.bucketMs);
  return i >= 0 && i < w.buckets ? i : -1;
}

export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface SessionRow {
  id: string;
  status: string;
  connectionType: string;
  workspaceId: string | null;
  workspaceName: string | null;
  serverId: string | null;
  agentId: string | null;
  startedAt: Date | null;
  destroyedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  terminationReason: string | null;
  errorMessage: string | null;
}

export interface AgentRow {
  id: string;
  hostname: string;
  status: string;
  maxSessions: number;
  currentSessions: number;
  loadPercent: number;
  memTotalMb: number;
  memFreeMb: number;
  lastHeartbeatAt: Date | null;
  updatedAt: Date;
}

export interface SampleRow {
  metric: string;
  value: number;
  sampledAt: Date;
}

/** A per-agent sample (scope `agent`), written alongside the fleet-wide one. */
export interface AgentSampleRow extends SampleRow {
  refId: string | null;
}

/**
 * Folds per-agent samples into one fleet sample per tick, so a view narrowed to
 * a zone or an agent draws the same series as the unfiltered one: cpu/mem/gpu
 * averaged over the agents sampled at that tick, plus how many agents reported.
 */
export function fleetSamples(rows: AgentSampleRow[]): SampleRow[] {
  const ticks = new Map<number, { agents: Set<string>; sums: Map<string, { sum: number; n: number }> }>();
  for (const r of rows) {
    const key = r.sampledAt.getTime();
    const tick = ticks.get(key) ?? { agents: new Set<string>(), sums: new Map() };
    if (r.refId) tick.agents.add(r.refId);
    const acc = tick.sums.get(r.metric) ?? { sum: 0, n: 0 };
    acc.sum += r.value;
    acc.n += 1;
    tick.sums.set(r.metric, acc);
    ticks.set(key, tick);
  }
  const out: SampleRow[] = [];
  for (const [key, tick] of ticks) {
    const sampledAt = new Date(key);
    out.push({ metric: 'agents_online', value: tick.agents.size, sampledAt });
    for (const [metric, acc] of tick.sums) out.push({ metric, value: acc.sum / acc.n, sampledAt });
  }
  return out;
}

export type EventType = 'launched' | 'ended' | 'failed' | 'agent_down';
export type Severity = 'info' | 'warning' | 'error';

export interface MonitoringEvent {
  id: string;
  at: string;
  type: EventType;
  severity: Severity;
  agent: string | null;
  ref: string | null;
  protocol: string | null;
  target: string | null;
  durationSec: number | null;
  detail: string | null;
}

const isActive = (status: string) => (ACTIVE_STATUSES as readonly string[]).includes(status);

/**
 * A launch failed when the session errored, or when it was torn down without
 * ever running and left an error behind. The reaper moves ERROR sessions on to
 * DESTROYED, so the status alone misses most failures.
 */
export function isFailedLaunch(s: SessionRow): boolean {
  if (s.status === 'ERROR') return true;
  if (s.startedAt || isActive(s.status)) return false;
  return s.errorMessage !== null || s.terminationReason === 'launch_timeout';
}

export type FailureReason = 'timeout' | 'no_agent' | 'unavailable' | 'authentication' | 'image' | 'network' | 'other';

const FAILURE_PATTERNS: Array<[FailureReason, RegExp]> = [
  ['no_agent', /\bno (?:deployment |online |healthy )?agent|without (?:an? )?agent/i],
  ['timeout', /timed? ?out|timeout|deadline/i],
  ['unavailable', /temporarily unavailable|message bus|service unavailable/i],
  ['authentication', /auth|credential|password|log ?in|logon|access denied|permission denied|unauthori[sz]ed|forbidden/i],
  ['image', /\bimage\b|\bpull|manifest|registry/i],
  ['network', /connect|refused|unreachable|network|\bdns\b|resolve|econn|ehost|socket/i],
];

/** Groups free-text launch errors into a handful of reasons a chart can rank. */
export function failureReason(s: Pick<SessionRow, 'errorMessage' | 'terminationReason'>): FailureReason {
  if (s.terminationReason === 'launch_timeout') return 'timeout';
  const msg = s.errorMessage ?? '';
  return FAILURE_PATTERNS.find(([, re]) => re.test(msg))?.[0] ?? 'other';
}

/** When the session stopped holding a desktop, or `now` while it still does. */
function endOf(s: SessionRow, now: number): number {
  if (s.destroyedAt) return s.destroyedAt.getTime();
  return isActive(s.status) ? now : s.updatedAt.getTime();
}

/** Highest number of desktops held at the same moment, per bucket. */
export function concurrencyPeaks(w: Window, sessions: SessionRow[], now: number): number[] {
  const edges: Array<[number, number]> = [];
  for (const s of sessions) {
    if (!s.startedAt) continue;
    const from = s.startedAt.getTime();
    const to = endOf(s, now);
    if (to <= from) continue;
    edges.push([from, 1], [to, -1]);
  }
  // Ends sort before starts at the same instant, so back-to-back sessions don't
  // read as overlapping.
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const peaks = new Array<number>(w.buckets).fill(0);
  let level = 0;
  let next = 0;
  for (let i = 0; i < w.buckets; i++) {
    const from = w.start + i * w.bucketMs;
    const to = from + w.bucketMs;
    if (from > now) break;
    while (next < edges.length && (edges[next]?.[0] ?? 0) < from) level += edges[next++]?.[1] ?? 0;
    let peak = level;
    while (next < edges.length && (edges[next]?.[0] ?? 0) < to) {
      level += edges[next++]?.[1] ?? 0;
      peak = Math.max(peak, level);
    }
    peaks[i] = peak;
  }
  return peaks;
}

export function aggregate(input: {
  range: MonitoringRange;
  now: number;
  sessions: SessionRow[];
  agents: AgentRow[];
  samples: SampleRow[];
  serverNames: Map<string, string>;
  gpu: { total: number; inUse: number };
}) {
  const { range, now, sessions, agents, samples, serverNames } = input;
  const w = windowFor(range, now);
  const inWindow = (d: Date | null) => !!d && d.getTime() >= w.start && d.getTime() <= now;

  const launched = sessions.filter((s) => inWindow(s.createdAt));
  const activity = Array.from({ length: w.buckets }, () => ({ ok: 0, failed: 0 }));
  for (const s of launched) {
    const i = bucketOf(w, s.createdAt.getTime());
    if (i < 0) continue;
    const slot = activity[i];
    if (!slot) continue;
    if (isFailedLaunch(s)) slot.failed += 1;
    else slot.ok += 1;
  }

  const concurrency = concurrencyPeaks(w, sessions, now);

  // Launch time only means something for container desktops: a server session
  // is marked started the moment it is created.
  const durations: number[][] = Array.from({ length: w.buckets }, () => []);
  for (const s of launched) {
    if (s.serverId || !s.startedAt) continue;
    const sec = (s.startedAt.getTime() - s.createdAt.getTime()) / 1000;
    if (sec < 0 || sec > 3600) continue;
    durations[bucketOf(w, s.createdAt.getTime())]?.push(sec);
  }
  const allDurations = durations.flat().sort((a, b) => a - b);
  const launchSeries = durations.map((d) => {
    const sorted = [...d].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    return { p50: p50 === null ? null : round1(p50), p95: p95 === null ? null : round1(p95) };
  });
  const p50 = percentile(allDurations, 50);
  const p95 = percentile(allDurations, 95);

  const protocols = new Map<string, number>();
  for (const s of launched) protocols.set(s.connectionType, (protocols.get(s.connectionType) ?? 0) + 1);

  const endings = new Map<string, number>();
  const lengths: number[] = [];
  const failures = new Map<FailureReason, number>();
  for (const s of sessions) {
    if (isFailedLaunch(s)) {
      if (inWindow(s.createdAt)) {
        endings.set('failed', (endings.get('failed') ?? 0) + 1);
        const reason = failureReason(s);
        failures.set(reason, (failures.get(reason) ?? 0) + 1);
      }
      continue;
    }
    if (!inWindow(s.destroyedAt)) continue;
    const reason = s.terminationReason ?? 'unknown';
    endings.set(reason, (endings.get(reason) ?? 0) + 1);
    if (s.startedAt && s.destroyedAt) {
      const min = (s.destroyedAt.getTime() - s.startedAt.getTime()) / 60_000;
      if (min >= 0) lengths.push(min);
    }
  }
  lengths.sort((a, b) => a - b);

  const targetName = (s: SessionRow) =>
    (s.serverId ? serverNames.get(s.serverId) : null) ?? s.workspaceName ?? null;
  const targets = new Map<string, { name: string; kind: 'workspace' | 'server'; sessions: number }>();
  for (const s of launched) {
    const name = targetName(s);
    if (!name) continue;
    const key = `${s.serverId ? 'server' : 'workspace'}:${s.serverId ?? s.workspaceId ?? name}`;
    const entry = targets.get(key) ?? { name, kind: s.serverId ? ('server' as const) : ('workspace' as const), sessions: 0 };
    entry.sessions += 1;
    targets.set(key, entry);
  }

  const resources = Array.from({ length: w.buckets }, () => ({
    cpu: { sum: 0, n: 0 },
    mem: { sum: 0, n: 0 },
    gpu: { sum: 0, n: 0 },
    agents_online: { sum: 0, n: 0 },
  }));
  for (const sample of samples) {
    const i = bucketOf(w, sample.sampledAt.getTime());
    const slot = resources[i];
    if (!slot || !(sample.metric in slot)) continue;
    const acc = slot[sample.metric as keyof typeof slot];
    acc.sum += sample.value;
    acc.n += 1;
  }
  const avg = (a: { sum: number; n: number }) => (a.n ? round1(a.sum / a.n) : null);

  const agentName = new Map(agents.map((a) => [a.id, a.hostname]));
  const ref = (id: string) => id.slice(-6);
  const events: MonitoringEvent[] = [];
  for (const s of sessions) {
    const base = {
      agent: s.agentId ? agentName.get(s.agentId) ?? null : null,
      ref: ref(s.id),
      protocol: s.connectionType,
      target: targetName(s),
    };
    if (inWindow(s.createdAt)) {
      const failed = isFailedLaunch(s);
      events.push({
        ...base,
        id: `${s.id}:start`,
        at: s.createdAt.toISOString(),
        type: failed ? 'failed' : 'launched',
        severity: failed ? 'error' : 'info',
        durationSec: null,
        detail: failed ? s.errorMessage?.slice(0, 160) ?? null : null,
      });
    }
    if (!isFailedLaunch(s) && inWindow(s.destroyedAt) && s.destroyedAt) {
      const from = (s.startedAt ?? s.createdAt).getTime();
      events.push({
        ...base,
        id: `${s.id}:end`,
        at: s.destroyedAt.toISOString(),
        type: 'ended',
        severity: s.terminationReason === 'launch_timeout' ? 'warning' : 'info',
        durationSec: Math.max(0, Math.round((s.destroyedAt.getTime() - from) / 1000)),
        detail: s.terminationReason,
      });
    }
  }
  for (const a of agents) {
    if (a.status === 'ONLINE') continue;
    events.push({
      id: `${a.id}:${a.status}`,
      at: (a.lastHeartbeatAt ?? a.updatedAt).toISOString(),
      type: 'agent_down',
      severity: a.status === 'DRAINING' ? 'info' : 'warning',
      agent: a.hostname,
      ref: null,
      protocol: null,
      target: null,
      durationSec: null,
      detail: a.status,
    });
  }
  events.sort((a, b) => b.at.localeCompare(a.at));

  const online = agents.filter((a) => a.status === 'ONLINE');
  const failedLaunches = launched.filter(isFailedLaunch).length;

  return {
    range,
    generatedAt: new Date(now).toISOString(),
    bucketMinutes: w.bucketMs / 60_000,
    buckets: Array.from({ length: w.buckets }, (_, i) => new Date(w.start + i * w.bucketMs).toISOString()),
    kpis: {
      activeSessions: sessions.filter((s) => isActive(s.status)).length,
      launches: launched.length,
      failedLaunches,
      agentsOnline: online.length,
      agentsTotal: agents.length,
      peakConcurrent: Math.max(0, ...concurrency),
      avgSessionMinutes: lengths.length ? round1(lengths.reduce((a, b) => a + b, 0) / lengths.length) : null,
      medianSessionMinutes: lengths.length ? round1(percentile(lengths, 50) ?? 0) : null,
    },
    activity,
    concurrency,
    resources: resources.map((r) => ({ cpu: avg(r.cpu), mem: avg(r.mem), gpu: avg(r.gpu) })),
    agentsOnlineSeries: resources.map((r) => avg(r.agents_online)),
    protocols: [...protocols.entries()]
      .map(([protocol, count]) => ({ protocol, count }))
      .sort((a, b) => b.count - a.count),
    launchDuration: {
      series: launchSeries,
      p50: p50 === null ? null : round1(p50),
      p95: p95 === null ? null : round1(p95),
      samples: allDurations.length,
    },
    endings: [...endings.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    failures: [...failures.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    topTargets: [...targets.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 6),
    agents: agents
      .map((a) => ({
        id: a.id,
        hostname: a.hostname,
        status: a.status,
        used: a.currentSessions,
        capacity: a.maxSessions,
        cpuPct: a.status === 'ONLINE' ? round1(a.loadPercent) : null,
        memPct:
          a.status === 'ONLINE' && a.memTotalMb > 0 ? round1(((a.memTotalMb - a.memFreeMb) / a.memTotalMb) * 100) : null,
        lastHeartbeatAt: a.lastHeartbeatAt?.toISOString() ?? null,
      }))
      .sort((a, b) => a.hostname.localeCompare(b.hostname)),
    gpu: input.gpu,
    events: events.slice(0, 12),
  };
}

export type MonitoringReport = ReturnType<typeof aggregate>;
