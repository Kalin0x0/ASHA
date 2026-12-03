/**
 * guacd targets for the RDP/VNC bridge.
 *
 * A pool lets guacd run as more than one replica, so a single daemon crashing or
 * being restarted no longer drops EVERY live RDP/VNC session at once — only the
 * share pinned to that daemon, which the viewer then reconnects.
 *
 * A session is pinned to ONE target by a stable hash of its kasmId. That pinning
 * is what keeps observer JOINs correct: the connection uuid guacd hands out in
 * `ready` lives inside one guacd process, so the owner's stream and every
 * observer that joins it must reach the SAME daemon. Because the hash is
 * deterministic and holds no state, every connection-proxy replica resolves the
 * same target for a given kasmId — so pinning survives proxy replicas too.
 *
 * Configuration (both optional; a single target is the default and behaves
 * exactly as the old single GUACD_HOST did):
 *   GUACD_HOSTS = "guacd:4822,guacd2:4822"   the pool, comma-separated host:port
 *   GUACD_HOST / GUACD_PORT                  single-target fallback
 */
export interface GuacdTarget {
  host: string;
  port: number;
}

const DEFAULT_PORT = 4822;

/** Parse the configured pool. Exported for tests; the module reads env once below. */
export function parseGuacdPool(env: NodeJS.ProcessEnv = process.env): GuacdTarget[] {
  const raw = env.GUACD_HOSTS?.trim();
  if (raw) {
    const parsed = raw
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const idx = entry.lastIndexOf(':');
        if (idx === -1) return { host: entry, port: DEFAULT_PORT };
        const host = entry.slice(0, idx);
        const port = Number(entry.slice(idx + 1));
        return { host, port: Number.isFinite(port) && port > 0 ? port : DEFAULT_PORT };
      })
      .filter((t) => t.host.length > 0);
    if (parsed.length > 0) return parsed;
  }
  return [
    { host: env.GUACD_HOST ?? 'localhost', port: Number(env.GUACD_PORT ?? DEFAULT_PORT) || DEFAULT_PORT },
  ];
}

export const GUACD_POOL: GuacdTarget[] = parseGuacdPool();

/**
 * The guacd a given session is pinned to. Stable (FNV-1a over the kasmId) so the
 * same session always lands on the same daemon — across reconnects and across
 * proxy replicas — which is what keeps an observer's JOIN on the one process
 * that holds the live connection. A single-target pool always returns that target.
 */
export function guacdTargetFor(kasmId: string, pool: GuacdTarget[] = GUACD_POOL): GuacdTarget {
  if (pool.length <= 1) return pool[0]!;
  let hash = 0x811c9dc5;
  for (let i = 0; i < kasmId.length; i++) {
    hash ^= kasmId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return pool[(hash >>> 0) % pool.length]!;
}
