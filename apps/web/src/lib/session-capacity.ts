import type { ApiMonitoringReport } from './api/endpoints';

type AgentCapacity = Pick<
  ApiMonitoringReport['agents'][number],
  'id' | 'hostname' | 'status' | 'capacity' | 'used'
>;

/** Keep the gauge and the host breakdown on the same definition of an available slot. */
export function sessionCapacity(agents: readonly AgentCapacity[]) {
  const rows = agents
    .filter((a) => a.status === 'ONLINE' && a.capacity > 0)
    .map(({ id, hostname, capacity, used }) => ({
      id,
      hostname,
      capacity,
      free: Math.max(0, capacity - Math.max(0, used)),
    }))
    .sort((a, b) => b.free - a.free);
  const free = rows.reduce((sum, row) => sum + row.free, 0);
  const capacity = rows.reduce((sum, row) => sum + row.capacity, 0);
  return { rows, free, capacity };
}
