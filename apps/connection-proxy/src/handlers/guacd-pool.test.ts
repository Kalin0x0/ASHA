import { describe, expect, it } from 'vitest';
import { type GuacdTarget, guacdTargetFor, parseGuacdPool } from './guacd-pool.js';

describe('parseGuacdPool — how guacd targets are configured', () => {
  it('reads a comma-separated GUACD_HOSTS pool, host:port each', () => {
    const pool = parseGuacdPool({ GUACD_HOSTS: 'guacd:4822, guacd2:4822 ,guacd3:5000' } as NodeJS.ProcessEnv);
    expect(pool).toEqual([
      { host: 'guacd', port: 4822 },
      { host: 'guacd2', port: 4822 },
      { host: 'guacd3', port: 5000 },
    ]);
  });

  it('defaults a missing or bad port to 4822', () => {
    expect(parseGuacdPool({ GUACD_HOSTS: 'guacd' } as NodeJS.ProcessEnv)).toEqual([{ host: 'guacd', port: 4822 }]);
    expect(parseGuacdPool({ GUACD_HOSTS: 'guacd:' } as NodeJS.ProcessEnv)).toEqual([{ host: 'guacd', port: 4822 }]);
    expect(parseGuacdPool({ GUACD_HOSTS: 'guacd:abc' } as NodeJS.ProcessEnv)).toEqual([{ host: 'guacd', port: 4822 }]);
  });

  it('falls back to the single GUACD_HOST/GUACD_PORT when no pool is set — the old behaviour', () => {
    expect(parseGuacdPool({ GUACD_HOST: 'guacd', GUACD_PORT: '4822' } as NodeJS.ProcessEnv)).toEqual([
      { host: 'guacd', port: 4822 },
    ]);
    // Nothing set at all → localhost:4822, same as before the pool existed.
    expect(parseGuacdPool({} as NodeJS.ProcessEnv)).toEqual([{ host: 'localhost', port: 4822 }]);
    // An empty pool string is not a pool — fall back rather than produce no target.
    expect(parseGuacdPool({ GUACD_HOSTS: ' , ', GUACD_HOST: 'guacd' } as NodeJS.ProcessEnv)).toEqual([
      { host: 'guacd', port: 4822 },
    ]);
  });
});

describe('guacdTargetFor — pinning a session to one guacd', () => {
  const pool: GuacdTarget[] = [
    { host: 'guacd', port: 4822 },
    { host: 'guacd2', port: 4822 },
  ];

  it('always returns the same target for the same kasmId (so a reconnect/join lands on it)', () => {
    const first = guacdTargetFor('cksessionabc123', pool);
    for (let i = 0; i < 50; i++) expect(guacdTargetFor('cksessionabc123', pool)).toEqual(first);
  });

  it('returns the only target when the pool has one — the single-guacd default', () => {
    const single: GuacdTarget[] = [{ host: 'guacd', port: 4822 }];
    expect(guacdTargetFor('anything', single)).toEqual({ host: 'guacd', port: 4822 });
    expect(guacdTargetFor('', single)).toEqual({ host: 'guacd', port: 4822 });
  });

  it('spreads sessions across the pool rather than piling them on one daemon', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 400; i++) {
      const { host } = guacdTargetFor(`ck_session_${i}`, pool);
      counts.set(host, (counts.get(host) ?? 0) + 1);
    }
    // Both daemons carry a real share — not a 400/0 split that would defeat the
    // point of running two. (A fair hash sits near 50/50; allow a wide margin.)
    expect(counts.get('guacd') ?? 0).toBeGreaterThan(80);
    expect(counts.get('guacd2') ?? 0).toBeGreaterThan(80);
    expect((counts.get('guacd') ?? 0) + (counts.get('guacd2') ?? 0)).toBe(400);
  });
});
