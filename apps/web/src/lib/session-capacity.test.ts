import { describe, expect, it } from 'vitest';
import { sessionCapacity } from './session-capacity';

const agent = (id: string, capacity: number, used: number, status = 'ONLINE') => ({
  id,
  hostname: id,
  capacity,
  used,
  status,
});

describe('sessionCapacity', () => {
  it('calculates the available percentage by slot, not by server', () => {
    const result = sessionCapacity([agent('small', 2, 1), agent('large', 8, 2)]);
    expect(result.capacity).toBe(10);
    expect(result.free).toBe(7);
    expect(result.rows.map((row) => row.id)).toEqual(['large', 'small']);
  });
  it('does not count offline, disabled or zero-capacity agents', () => {
    expect(
      sessionCapacity([
        agent('a', 16, 5, 'OFFLINE'),
        agent('b', 0, 0),
        agent('c', 10, 1, 'DISABLED'),
      ]),
    ).toEqual({ rows: [], free: 0, capacity: 0 });
  });
  it('keeps the free slot count bounded on each host even if telemetry is stale', () => {
    const { free, capacity, rows } = sessionCapacity([agent('a', 5, 9), agent('b', 3, -3)]);
    expect(rows.map((row) => row.free)).toEqual([3, 0]);
    expect({ free, capacity }).toEqual({ free: 3, capacity: 8 });
  });
});
