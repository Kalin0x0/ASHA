import type { SessionRow } from '@/lib/types';

/** Shown for a figure nobody measures — never a 0 that looks like an idle machine. */
export const UNKNOWN = '—';

/**
 * Why a session's figures look the way they do, for the line under them:
 * `vm` — the hypervisor's, for the whole VM; `vmNoMemory` — the same, but the
 * guest hides its memory; `unlinked` — a fixed server nobody has linked to its
 * VM, so there is nothing to show.
 */
export type UsageNote = 'vm' | 'vmNoMemory' | 'unlinked' | null;

export interface UsageView {
  cpuText: string;
  /** Bar fill, 0 when unknown. */
  cpuPct: number;
  memText: string;
  memPct: number;
  note: UsageNote;
}

const gb = (mb: number, digits: number) => (mb / 1024).toFixed(digits);

export function usageView(
  s: Pick<SessionRow, 'cpuPct' | 'memMb' | 'memLimitMb' | 'usageSource' | 'memKnown' | 'serverBacked'>,
): UsageView {
  if (!s.usageSource) {
    return { cpuText: UNKNOWN, cpuPct: 0, memText: UNKNOWN, memPct: 0, note: s.serverBacked ? 'unlinked' : null };
  }
  const memKnown = s.memKnown !== false;
  const limit = s.memLimitMb > 0 ? ` / ${gb(s.memLimitMb, 0)} GB` : '';
  return {
    cpuText: `${Math.round(s.cpuPct)}%`,
    cpuPct: s.cpuPct,
    memText: memKnown ? `${gb(s.memMb, 1)}${limit || ' GB'}` : `${UNKNOWN}${limit}`,
    memPct: memKnown && s.memLimitMb > 0 ? (s.memMb / s.memLimitMb) * 100 : 0,
    note: s.usageSource === 'hypervisor' ? (memKnown ? 'vm' : 'vmNoMemory') : null,
  };
}
