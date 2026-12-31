import { describe, expect, it } from 'vitest';
import { workspaceOf } from './session-workspace';

const container = { friendlyName: 'Ubuntu' };
const host = { friendlyName: 'Office desktop', serverId: 'srv1' };
const other = { friendlyName: 'Lab', serverId: 'srv2' };
const all = [container, host, other];

describe('workspaceOf', () => {
  it('finds a container by its name', () => {
    expect(workspaceOf({ workspaceName: 'Ubuntu' }, all)).toBe(container);
    expect(workspaceOf({ workspaceName: 'Gone' }, all)).toBeUndefined();
  });

  it('finds a server by its id, since the session has the name of the host', () => {
    expect(workspaceOf({ workspaceName: 'pc-17', serverId: 'srv1' }, all)).toBe(host);
  });

  it('is not misled by a host that is named like another workspace', () => {
    expect(workspaceOf({ workspaceName: 'Lab', serverId: 'srv1' }, all)).toBe(host);
    expect(workspaceOf({ workspaceName: 'Ubuntu', serverId: 'srv9' }, all)).toBeUndefined();
  });

  it('takes the name to tell two workspaces of one server apart', () => {
    const second = { friendlyName: 'Office for guests', serverId: 'srv1' };
    expect(workspaceOf({ workspaceName: 'Office for guests', serverId: 'srv1' }, [...all, second])).toBe(second);
  });
});
