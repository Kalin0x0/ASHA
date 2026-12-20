import { describe, expect, it } from 'vitest';
import { HYPERVISOR_STALE_MS, mapUsage } from './api/map';
import { UNKNOWN, usageView } from './session-usage';

const NOW = Date.parse('2026-12-20T15:00:00.000Z');
const at = (agoMs: number) => new Date(NOW - agoMs).toISOString();

describe('mapUsage', () => {
  it('keeps the agent figures of a container session, against the workspace limit', () => {
    expect(mapUsage({ cpuPct: 12.4, memMb: 900.4 }, 2048, NOW)).toEqual({
      cpuPct: 12,
      memMb: 900,
      memLimitMb: 2048,
      usageSource: 'agent',
      memKnown: true,
    });
  });

  it('marks a session nobody measures, instead of reading it as idle', () => {
    const none = mapUsage({}, 0, NOW);
    expect(none.usageSource).toBeUndefined();
    expect(none.memKnown).toBe(false);
    expect(mapUsage(null, 0, NOW).usageSource).toBeUndefined();
  });

  it('takes a fresh hypervisor reading with the VM own memory size', () => {
    const r = { cpuPct: 23.7, memMb: 1843, memLimitMb: 24576, source: 'hypervisor' as const, at: at(5_000) };
    expect(mapUsage(r, 0, NOW)).toEqual({
      cpuPct: 24,
      memMb: 1843,
      memLimitMb: 24576,
      usageSource: 'hypervisor',
      memKnown: true,
    });
  });

  it('keeps CPU but drops memory the guest does not report', () => {
    const r = { cpuPct: 32.5, memMb: null, memLimitMb: 32768, source: 'hypervisor' as const, at: at(5_000) };
    expect(mapUsage(r, 0, NOW)).toMatchObject({ usageSource: 'hypervisor', cpuPct: 33, memKnown: false, memLimitMb: 32768 });
  });

  it('treats a stale, undated or empty hypervisor reading as none', () => {
    const base = { cpuPct: 50, memMb: 1000, memLimitMb: 2000, source: 'hypervisor' as const };
    expect(mapUsage({ ...base, at: at(HYPERVISOR_STALE_MS + 1) }, 0, NOW).usageSource).toBeUndefined();
    expect(mapUsage(base, 0, NOW).usageSource).toBeUndefined();
    expect(mapUsage({ ...base, cpuPct: null, at: at(1_000) }, 0, NOW).usageSource).toBeUndefined();
  });
});

describe('usageView', () => {
  const row = { cpuPct: 0, memMb: 0, memLimitMb: 0 };

  it('shows dashes for an unmeasured session and says why on a fixed server', () => {
    expect(usageView({ ...row, serverBacked: true })).toEqual({
      cpuText: UNKNOWN,
      cpuPct: 0,
      memText: UNKNOWN,
      memPct: 0,
      note: 'unlinked',
    });
    expect(usageView(row).note).toBeNull();
  });

  it('shows the VM figures and flags them as the whole VM', () => {
    expect(
      usageView({ cpuPct: 24, memMb: 1843, memLimitMb: 24576, usageSource: 'hypervisor', memKnown: true, serverBacked: true }),
    ).toEqual({ cpuText: '24%', cpuPct: 24, memText: '1.8 / 24 GB', memPct: (1843 / 24576) * 100, note: 'vm' });
  });

  it('keeps the memory size but not a made-up usage when the guest hides it', () => {
    const v = usageView({ cpuPct: 33, memMb: 0, memLimitMb: 32768, usageSource: 'hypervisor', memKnown: false });
    expect(v.memText).toBe(`${UNKNOWN} / 32 GB`);
    expect(v.memPct).toBe(0);
    expect(v.note).toBe('vmNoMemory');
  });

  it('shows a container with no memory limit without a divide by zero', () => {
    const v = usageView({ cpuPct: 5, memMb: 512, memLimitMb: 0, usageSource: 'agent', memKnown: true });
    expect(v).toMatchObject({ cpuText: '5%', memText: '0.5 GB', memPct: 0, note: null });
  });
});
