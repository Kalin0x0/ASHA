'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  desktopApp,
  type LaunchChoice,
  listScreens,
  rememberedSession,
  rememberSession,
  screensToFill,
  useDesktopApp,
  useOpenDesktop,
} from '@/lib/desktop-app';
import { useLaunchableWorkspaces, useNativeClient, useNativeTicket, useResumeSession } from '@/lib/hooks';
import { launchTransition } from '@/lib/launch-overlay-store';
import { workspaceOf } from '@/lib/session-workspace';
import type { SessionRow, Workspace } from '@/lib/types';

const GUAC = new Set(['RDP', 'VNC', 'SSH']);

/** Route to the right viewer for a session (guacd protocols vs KasmVNC). */
export function sessionViewerPath(s: SessionRow): string {
  return GUAC.has(s.connectionType) ? `/connect/${s.kasmId}` : `/session/${s.id}`;
}

/**
 * The Windows app only: show a session in Windows' own Remote Desktop client,
 * through a tunnel that the ticket opens. Answers whether it is on screen.
 */
export function useOpenNative() {
  const t = useTranslations('portal');
  const openDesktop = useOpenDesktop();
  const nativeTicket = useNativeTicket();

  return async (session: SessionRow, ws: Workspace, choice: Omit<LaunchChoice, 'mode'>): Promise<boolean> => {
    const app = desktopApp();
    if (!app) return false;
    const { options, screens } = choice;
    try {
      const { ticket, path, user, nla } = await nativeTicket(session.id);
      await app.openNative({
        sessionId: session.id,
        desktopId: ws.id,
        name: ws.friendlyName,
        user: user ?? '',
        nla,
        options,
        screens: options.multimon ? screensToFill(await listScreens(app), screens) : [],
        ticket,
        path,
      });
      rememberSession(session.id, { mode: 'native', ...choice });
      return true;
    } catch (e) {
      // The session runs, so the viewer is one click away.
      toast.error(t('openIn.nativeError'), {
        description: e instanceof Error ? e.message : undefined,
        action: {
          label: t('openIn.appWindow'),
          onClick: () => {
            rememberSession(session.id, null);
            openDesktop(sessionViewerPath(session));
          },
        },
      });
      return false;
    }
  };
}

/** Go back to a running session, the way it was opened last on this computer. */
export function useOpenSession(): (session: SessionRow) => void {
  const app = useDesktopApp();
  const native = useNativeClient(app !== null);
  const workspaces = useLaunchableWorkspaces();
  const openDesktop = useOpenDesktop();
  const openNative = useOpenNative();
  const resume = useResumeSession();

  return (s) => {
    // A session that did not resume gets no ticket, and then the message says so.
    const resumed = s.status === 'PAUSED' ? resume(s.id).catch(() => undefined) : Promise.resolve();
    const ws = workspaceOf(s, workspaces);
    const last = app?.features.includes('native-rdp') && native ? rememberedSession(s.id) : null;
    launchTransition(
      { name: s.workspaceName, iconUrl: ws?.iconUrl, dockerImage: ws?.dockerImage, category: ws?.category },
      () => {
        if (ws && last?.mode === 'native') void resumed.then(() => openNative(s, ws, last));
        else openDesktop(sessionViewerPath(s));
      },
    );
  };
}
