'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { LaunchDialog } from '@/components/composite/launch-dialog';
import { hasLaunchChoice, useWorkspaceLaunch } from '@/components/desktop/use-workspace-launch';
import { useAuth } from '@/lib/api/auth-context';
import { ApiError } from '@/lib/api/client';
import { isLive } from '@/lib/api/mode';
import { type DesktopBridge, rememberedChoice, rememberScreens, useDesktopApp } from '@/lib/desktop-app';
import { useNativeClient, useNativeTicket } from '@/lib/hooks';

/** Ended, no longer allowed, or not running. Everything else may pass. */
const OVER = [403, 404, 409];

const VIEWER = /^\/(connect|session|observe|share|cast)\//;

/**
 * This side of the ASHA app: hands it the desktops for its menus in the taskbar
 * or the Dock, starts the one that was picked there, and gets a new ticket whenever a
 * native desktop has to reconnect. Renders nothing in a browser.
 */
export function DesktopAppHost() {
  const app = useDesktopApp();
  const { user } = useAuth();
  const pathname = usePathname();
  // Desktop windows have the same pages, but the app only listens to the main one.
  if (!app || (isLive && !user) || VIEWER.test(pathname)) return null;
  return <Host app={app} />;
}

function Host({ app }: { app: DesktopBridge }) {
  const nativeTicket = useNativeTicket();
  const native = useNativeClient();
  const { workspaces, launchingId, launchTarget, setLaunchTarget, launchWebNative, launchWebNativeInTab, launchNative } =
    useWorkspaceLaunch();

  useEffect(() => {
    if (workspaces.length === 0) return;
    app.setDesktops(workspaces.filter((w) => w.enabled).map((w) => ({ id: w.id, name: w.friendlyName })));
  }, [app, workspaces]);

  // Picked from a menu there is one click and no second question: what was chosen
  // for this desktop last time, or the dialog when there is something to choose.
  const start = (id: string) => {
    const ws = workspaces.find((w) => w.id === id);
    if (!ws) return;
    const last = rememberedChoice(id);
    if (!hasLaunchChoice(ws) || !native || last?.mode === 'web') void launchWebNative(id);
    else if (last) void launchNative(id, last.options, last.screens);
    else setLaunchTarget(ws);
  };
  const latest = useRef(start);
  latest.current = start;

  const ready = workspaces.length > 0;
  useEffect(() => {
    app.onTicket((sessionId) =>
      nativeTicket(sessionId).catch((e: unknown) => {
        if (e instanceof ApiError && OVER.includes(e.status)) return null;
        throw e;
      }),
    );
    app.onScreens?.(rememberScreens);
    if (ready) app.onLaunch((id) => latest.current(id));
  }, [app, nativeTicket, ready]);

  return (
    <LaunchDialog
      workspace={launchTarget}
      open={launchTarget !== null}
      onOpenChange={(o) => !o && setLaunchTarget(null)}
      onWebNative={(ws) => void launchWebNative(ws.id)}
      onWebNewTab={(ws, win) => void launchWebNativeInTab(ws.id, win)}
      onNative={(ws, options, screens) => void launchNative(ws.id, options, screens)}
      launching={launchingId !== null}
    />
  );
}
