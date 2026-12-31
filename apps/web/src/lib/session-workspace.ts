import type { SessionRow, Workspace } from './types';

/**
 * The workspace a session belongs to. A session on a fixed server is named after
 * the host, and the workspace in front of it often is not.
 */
export function workspaceOf<T extends Pick<Workspace, 'friendlyName' | 'serverId'>>(
  session: Pick<SessionRow, 'workspaceName' | 'serverId'>,
  workspaces: T[],
): T | undefined {
  const named = (w: T) => w.friendlyName === session.workspaceName;
  if (!session.serverId) return workspaces.find(named);
  const onServer = workspaces.filter((w) => w.serverId === session.serverId);
  return onServer.find(named) ?? onServer[0];
}
