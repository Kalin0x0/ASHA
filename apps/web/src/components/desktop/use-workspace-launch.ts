'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  desktopApp,
  listScreens,
  type NativeOptions,
  rememberChoice,
  screensToFill,
  useOpenDesktop,
} from '@/lib/desktop-app';
import { useLaunchableWorkspaces, useLaunchSession, useNativeTicket } from '@/lib/hooks';
import { launchTransition } from '@/lib/launch-overlay-store';
import type { SessionRow, Workspace } from '@/lib/types';

/** RDP-capable desktops open a chooser first: in the page, in a tab, or in the native client. */
export function hasLaunchChoice(ws: Workspace | undefined): ws is Workspace {
  return ws?.type === 'SERVER' && ws.protocol === 'RDP';
}

/**
 * Shared workspace-launch flow for every launcher: the classic catalog, the OS
 * desktops (dock + Launchpad + windows) and the Windows app's shortcuts.
 *  - containers → streaming viewer (/session/:id)
 *  - server-backed RDP → the "Web Native vs RDP Client" chooser first
 *  - other server protocols (VNC/SSH) → the remote-desktop viewer (/connect/:kasmId)
 */
export function useWorkspaceLaunch() {
  const t = useTranslations('portal');
  const openDesktop = useOpenDesktop();
  const workspaces = useLaunchableWorkspaces();
  const launch = useLaunchSession();
  const nativeTicket = useNativeTicket();
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  // RDP-capable desktops open a chooser ("Web Native" vs "RDP Client") first.
  const [launchTarget, setLaunchTarget] = useState<Workspace | null>(null);

  const viewerPath = (ws: Workspace | undefined, session: SessionRow) =>
    ws && ws.type !== 'CONTAINER' ? `/connect/${session.kasmId}` : `/session/${session.id}`;

  const launchWebNative = async (id: string) => {
    setLaunchingId(id);
    const ws = workspaces.find((w) => w.id === id);
    const session = await launch(id);
    if (!session) {
      toast.error(t('launcher.launchError'));
      setLaunchingId(null);
      return;
    }
    setLaunchTarget(null);
    // In the Windows app the launcher stays on screen and has to be usable again.
    if (desktopApp()) setLaunchingId(null);
    launchTransition(
      {
        name: ws?.friendlyName ?? session.workspaceName,
        iconUrl: ws?.iconUrl,
        dockerImage: ws?.dockerImage,
        category: ws?.category,
      },
      () => openDesktop(viewerPath(ws, session)),
    );
  };

  // Same as launchWebNative, but delivers the viewer into a pre-opened browser
  // tab (`win`) instead of navigating the current one — the desktop stays put.
  // `win` is opened synchronously on click to dodge the pop-up blocker; we point
  // it at the session URL once the launch resolves.
  const launchWebNativeInTab = async (id: string, win: Window | null) => {
    setLaunchingId(id);
    const ws = workspaces.find((w) => w.id === id);
    const session = await launch(id);
    setLaunchingId(null);
    if (!session) {
      win?.close();
      toast.error(t('launcher.launchError'));
      return;
    }
    setLaunchTarget(null);
    const url = `${window.location.origin}${viewerPath(ws, session)}`;
    if (win) win.location.href = url;
    else window.open(url, '_blank', 'noopener'); // fallback if the tab was blocked
  };

  // The Windows app only: the desktop opens in Windows' own Remote Desktop client,
  // through a tunnel that this ticket opens.
  const launchNative = async (id: string, options: NativeOptions, screens: string[]) => {
    const app = desktopApp();
    const ws = workspaces.find((w) => w.id === id);
    if (!app || !ws) return;
    setLaunchingId(id);
    const session = await launch(id);
    if (!session) {
      toast.error(t('launcher.launchError'));
      setLaunchingId(null);
      return;
    }
    try {
      const { ticket, path, user, nla } = await nativeTicket(session.id);
      await app.openNative({
        sessionId: session.id,
        desktopId: id,
        name: ws.friendlyName,
        user: user ?? '',
        nla,
        options,
        screens: options.multimon ? screensToFill(await listScreens(app), screens) : [],
        ticket,
        path,
      });
      rememberChoice(id, { mode: 'native', options, screens });
      setLaunchTarget(null);
    } catch (e) {
      // The session runs, so the viewer is one click away.
      toast.error(t('openIn.nativeError'), {
        description: e instanceof Error ? e.message : undefined,
        action: { label: t('openIn.appWindow'), onClick: () => openDesktop(viewerPath(ws, session)) },
      });
    } finally {
      setLaunchingId(null);
    }
  };

  const onLaunch = (id: string) => {
    const ws = workspaces.find((w) => w.id === id);
    // RDP desktops offer a choice: stream in the browser ("Web Native") or
    // download a `.rdp` for the native client (multi-monitor, clipboard, drives).
    if (hasLaunchChoice(ws)) {
      setLaunchTarget(ws);
      return;
    }
    void launchWebNative(id);
  };

  return {
    workspaces,
    launchingId,
    launchTarget,
    setLaunchTarget,
    onLaunch,
    launchWebNative,
    launchWebNativeInTab,
    launchNative,
  };
}
