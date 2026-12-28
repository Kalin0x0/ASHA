'use client';

import { useAudit } from '@/components/audit-ui';
import Guacamole, { type Client as GuacClient } from 'guacamole-common-js';
import {
  ArrowLeft,
  Camera,
  Check,
  ClipboardPaste,
  Command,
  Eye,
  Gauge,
  Keyboard as KeyboardIcon,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorX,
  MousePointer2,
  PanelTopClose,
  Pin,
  Power,
  RefreshCw,
  RotateCwSquare,
  Wifi,
  X,
  ZoomOut,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { AppIcon } from '@/components/composite/app-icon';
import { ObservationNotice } from '@/components/composite/observation-notice';
import { ControlRequestDialog, SessionControlNotice } from '@/components/composite/session-control-notice';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { CredentialPrompt } from '@/components/viewer/credential-prompt';
import { DropOverlay, FileTransferSection, useFileDrop, useFileTransfers } from '@/components/viewer/file-transfers';
import { MenuHandle } from '@/components/viewer/menu-handle';
import { TouchKeyBar } from '@/components/viewer/touch-key-bar';
import { ApiError, renewSignIn, signInLapsed } from '@/lib/api/client';
import { useAuth } from '@/lib/api/auth-context';
import { getSessionConnection, respondSessionControl, startSessionControl, stopSessionControl, terminateSession } from '@/lib/api/endpoints';
import { getAccessToken } from '@/lib/api/auth-store';
import { isLive } from '@/lib/api/mode';
import { captureCanvasThumb } from '@/lib/capture-thumb';
import { useAccount, useLaunchableWorkspaces, useOwnSessions, useSessions, useStartObservation, useStopObservation } from '@/lib/hooks';
import {
  isRemoteLayout,
  LAYOUT_CHOICES,
  LAYOUT_INHERIT,
  LAYOUT_LOCAL,
  layoutParam,
  type RemoteLayout,
} from '@/lib/keyboard-layout';
import { canAccessAdmin } from '@/lib/nav';
import {
  NO_OBSERVATION_NOTICE,
  OBSERVE_RENEW_MS,
  OBSERVE_THUMB_WIDTH,
  applyObservedPush,
  applyObservedRead,
  isRemintable,
  streamCloseReason,
  type StreamCloseReason,
} from '@/lib/observation';
import { createWindowId } from '@/lib/observation-windows';
import { credentialValues, signInIsStale } from '@/lib/rdp-credentials';
import { useThumbnails } from '@/lib/thumbnail-store';
import { clampEven, remoteSize } from '@/lib/remote-size';
import { createKeyboardWatch } from '@/lib/soft-keyboard';
import { createStickyModifiers, type StickyModifiers } from '@/lib/sticky-modifiers';
import { attachPhoneTurn, enterFullscreen } from '@/lib/phone-turn';
import { touchChromeStyle, useTouchChrome } from '@/lib/touch-chrome';
import { attachTouchInput, isTouchDevice } from '@/lib/touch-input';
import { forwardsToRemote, isMetaKeysym, keepsBrowserDefault, remoteKeysym } from '@/lib/remote-keys';
import { createKeyTranslator, type KeyTranslator, type PhysicalKey } from '@/lib/typed-keys';
import { attachTextEntry } from '@/lib/touch-keyboard';
import { imageTooLarge, MAX_CLIPBOARD_IMAGE_BYTES, pickImageBlob, pickImageMime } from '@/lib/clipboard-image';
import { useRealtimeEvents } from '@/lib/realtime';
import { planSessionExit } from '@/lib/session-exit';
import { useKeepalive } from '@/lib/use-keepalive';
import { cn } from '@/lib/utils';
import { INITIAL_VIEWER_MENU, menuDocked, menuFloating, menuHanging, viewerMenuReducer } from '@/lib/viewer-menu';

// X11 keysyms for the control-menu shortcuts.
const KEYSYM = { CTRL: 0xffe3, ALT: 0xffe9, DEL: 0xffff, V: 0x0076 } as const;

/** A refused renewal — the session ended, or policy changed under us — must not
 *  tear the picture down; the stream itself says when it is gone. */
const ignoreWindowError = (): void => {};


// Resolution presets for the toolbar (w:0 = fit the window).
const RESOLUTIONS = [
  { label: 'Fit window', w: 0, h: 0 },
  { label: '1280 × 720', w: 1280, h: 720 },
  { label: '1920 × 1080', w: 1920, h: 1080 },
  { label: '2560 × 1440', w: 2560, h: 1440 },
  { label: '3840 × 2160', w: 3840, h: 2160 },
];

/** A toolbar icon button with a tooltip (all wired to real guacamole actions). */
function ToolBtn({
  icon: Icon,
  label,
  onClick,
  active,
  className,
  ...rest
}: {
  icon: typeof Camera;
  label: string;
  onClick: () => void;
  active?: boolean;
  className?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'className'>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          {...rest}
          type="button"
          onClick={onClick}
          aria-label={label}
          className={cn(
            // 44px under a finger, the compact 36px for a mouse. Width alone does
            // not tell the two apart: a phone held sideways is a wide screen.
            'inline-flex size-11 shrink-0 items-center justify-center rounded-md transition-colors ring-gold-focus sm:size-9 pointer-coarse:size-11',
            className,
            active ? 'bg-gold-500/15 text-gold-300' : 'text-muted-foreground hover:bg-white/10 hover:text-foreground',
          )}
        >
          <Icon className="size-4 pointer-coarse:size-5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

// Reconnect backoff is capped in DELAY, not in attempts: as long as the session
// is still RUNNING the viewer keeps trying to come back, so a long network
// outage, a gateway restart or a laptop waking from sleep heals on its own
// instead of stranding the user on a dead "Reconnect" button. Retrying pauses
// while the tab is offline or hidden and resumes the moment it is back.
const RECONNECT_MAX_DELAY_MS = 15_000;
// Cap on re-minted watch tokens per connected stream. A grant that ends the
// moment it is opened — policy switched off, permission withdrawn — must not
// turn into a mint loop, each round of which writes an audit entry.
const MAX_WATCH_REMINTS = 3;
// If the stream hasn't reached 'connected' within this window, surface a clear
// error instead of an endless "Establishing connection" spinner. Covers a stuck
// remote RDP/NLA handshake (e.g. missing/blocked credentials) that the proxy's
// own guacd timeout can't see once the proxy↔guacd handshake itself completed.
const CONNECT_WATCHDOG_MS = 18_000;
/** How long a dial waits for a sign-in that ran out to be renewed. */
const SIGN_IN_RENEW_WAIT_MS = 5_000;
/** Visible height (CSS px at zoom 1) under which toolbar, key bar and desktop no
 *  longer fit together. An upright phone keeps about twice this above its keyboard. */
const CRAMPED_HEIGHT = 240;

type ViewState = 'connecting' | 'credentials' | 'connected' | 'disconnected' | 'error';

/** guacd's status for a logon the remote host refused (CLIENT_UNAUTHORIZED). */
const GUAC_STATUS_UNAUTHORIZED = 0x0301;
/** guacd heard nothing from this browser for 15 s (CLIENT_TIMEOUT). */
const GUAC_STATUS_CLIENT_TIMEOUT = 0x0308;

/** Guacamole.Tunnel.State.CLOSED */
const TUNNEL_CLOSED = 2;

/**
 * Answer guacd's `required`: one `argv` stream per parameter it asked for.
 * The values go straight down the tunnel to guacd — Asha keeps no copy.
 */
function sendCredentials(client: GuacClient, requiredArgs: readonly string[], account: string, password: string) {
  for (const [name, value] of credentialValues(requiredArgs, account, password)) {
    const writer = new Guacamole.StringWriter(client.createArgumentValueStream('text/plain', name));
    writer.sendText(value);
    writer.sendEnd();
  }
}

/** Full-viewport Guacamole (RDP/VNC/SSH) remote-desktop viewer. The proxy drives
 *  the guacd handshake server-side; here we just stream + relay input. */
export default function ConnectPage() {
  const ux = useAudit();
  const params = useParams<{ kasmId: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const t = useTranslations('viewer');
  // Localized callbacks should not reconnect a live desktop on locale changes.
  const viewerMessages = useRef(t);
  useEffect(() => { viewerMessages.current = t; }, [t]);
  const kasmId = params?.kasmId ?? '';
  // View-only "watch" mode (admin monitoring): the stream renders but no
  // keyboard/mouse/clipboard input is forwarded, so the user isn't disturbed.
  const searchParams = useSearchParams();
  // A watch token is what actually buys view-only access: the proxy grants the
  // stream on its `mode: 'view'` claim and drops every input instruction, so an
  // observer cannot reach the desktop even by editing the URL. `monitor=1`
  // stays only as the client-side hint that keeps this page's own input
  // handlers detached; on its own it authorizes nothing.
  const urlWatchToken = searchParams?.get('watch') ?? null;
  // A control (assist) session also arrives with a `watch` token, but the admin
  // holding it must SEND input — so it is deliberately not monitor mode. `assist`
  // is what tells the two apart, and it also marks this tab as the one that must
  // release the control grant when it goes away.
  const assist = searchParams?.get('assist') === '1';
  const monitor = (searchParams?.get('monitor') === '1' || urlWatchToken !== null) && !assist;
  // Someone else's desktop. Observing and assisting both arrive with a watch
  // token; either way the session on screen belongs to the person sitting at it,
  // so nothing here may act ON it — only on this view. `monitor` alone is the
  // wrong test: it is deliberately false in assist mode, which left the
  // destructive End live for an admin holding a control grant.
  const watching = monitor || assist;
  // The token in the URL lives 120 s; the observation lives as long as the
  // admin keeps watching. Every renewal below mints a fresh one, and the socket
  // adopts it the next time it opens — held in a ref rather than state so a
  // renewal does not rebuild a healthy tunnel every 20 s for a token it does
  // not need yet.
  const watchTokenRef = useRef(urlWatchToken);
  useEffect(() => {
    if (urlWatchToken) watchTokenRef.current = urlWatchToken;
  }, [urlWatchToken]);
  // Which of this observer's holds this viewer carries. It comes from whoever
  // opened the viewer, so a reload continues the same hold instead of opening a
  // second window on the same desktop.
  const [watchWindowId] = useState(() => searchParams?.get('win') || createWindowId('view'));

  const containerRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const clientRef = useRef<GuacClient | null>(null);
  // Hidden, focusable "clipboard sink" kept focused over the canvas so the
  // browser fires permission-free `paste` events on Ctrl+V (a <canvas> can't be
  // a paste target, so without this local→remote paste silently never captures).
  const sinkRef = useRef<HTMLTextAreaElement>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  // Set while connected: pushes a string to the remote clipboard (local → remote).
  const sendClipboardRef = useRef<((text: string) => void) | null>(null);
  // Set while connected: pushes an image onto the remote clipboard and issues the
  // paste. The write is chunked and acked, so a self-contained Ctrl+V fires only
  // once it completes — see where this is assigned.
  const sendClipboardImageRef = useRef<
    ((blob: Blob, mime: string, done?: { onDone?: () => void; onError?: () => void }) => void) | null
  >(null);
  // Last clipboard text synced in EITHER direction — guards against echoing the
  // remote's own clipboard back to it (would loop) and re-sending unchanged text.
  const lastClipRef = useRef<string>('');
  const [state, setState] = useState<ViewState>('connecting');
  const [errMsg, setErrMsg] = useState('');
  const [attempt, setAttempt] = useState(0);
  // What guacd asked for when the server has no credentials stored and wants
  // NLA. While set, keystrokes belong to the sign-in form, not the desktop.
  const [requiredArgs, setRequiredArgs] = useState<string[] | null>(null);
  const credentialPromptRef = useRef(false);
  const connectedDuringPromptRef = useRef(false);
  // When the form appeared, and the credentials a form answered too late are
  // carried in to the fresh connection that replaces it (see submitCredentials).
  const promptShownAtRef = useRef(0);
  const pendingSignInRef = useRef<{ account: string; password: string } | null>(null);
  // The socket under the current connection is gone, whatever the page still shows.
  const tunnelDownRef = useRef(false);
  // Hands the focus back to the paste sink once the form is gone.
  const focusSinkRef = useRef<(() => void) | null>(null);
  // Performance mode = the "Windows optimization": wallpaper/effects OFF to save
  // bandwidth. Persisted; toggling it reconnects with the new RDP experience.
  const [perfMode, setPerfMode] = useState(
    () => typeof window !== 'undefined' && window.localStorage.getItem('asha-rdp-perf') === '1',
  );
  // How typing reaches an RDP desktop: as the characters the local keyboard types
  // (the default), or as keys of the desktop's own layout — the one on its Server
  // row, or one picked here to overrule it. Which of the two is the user's way of
  // working and is remembered. A picked layout is NOT: it describes a machine, and
  // the machine's record is where a lasting answer belongs. Picking one reconnects:
  // RDP settles the layout in the handshake and never revisits it.
  const [layoutChoice, setLayoutChoice] = useState<string>(() =>
    typeof window !== 'undefined' && window.localStorage.getItem('asha-desktop-keys') === '1'
      ? LAYOUT_INHERIT
      : LAYOUT_LOCAL,
  );
  // Forced resolution (null = fit the viewport). Changing it reconnects.
  const [resOverride, setResOverride] = useState<{ w: number; h: number } | null>(null);
  const [resMenuOpen, setResMenuOpen] = useState(false);
  // The toolbar: docked above the desktop, floating over it, or folded away to a
  // pull-tab (lib/viewer-menu). Never a dependency of the connection effect —
  // showing or hiding a toolbar must not rebuild the tunnel.
  const [menu, dispatchMenu] = useReducer(viewerMenuReducer, INITIAL_VIEWER_MENU);
  const docked = menuDocked(menu);
  const floating = menuFloating(menu);
  const hanging = menuHanging(menu);
  // iPhone Safari has no element fullscreen at all; there, folding the toolbar
  // away is the only way to give the desktop the whole screen. Decided after
  // mount, like `touch` below.
  const [canFullscreen, setCanFullscreen] = useState(false);
  // Auto-reconnect bookkeeping: capped exponential backoff on a transient drop
  // or a "not ready yet" race. Reset to 0 once solidly connected.
  const [autoAttempts, setAutoAttempts] = useState(0);
  // Set the moment the user CHOOSES to leave (Back / End), before we tear the
  // client down. Our own disconnect() drives guacamole to state 5, which is
  // indistinguishable from a network drop — so without this the auto-reconnect
  // below would race the exit and rebuild the tunnel we just closed, which is
  // what users saw as "End/Back just reloads the session".
  const leavingRef = useRef(false);
  // Whether the current 'error' is worth retrying automatically. An auth
  // rejection or an unreachable host is not — it is left on its manual "Try
  // again". A transient one (the connect watchdog firing under load, the gateway
  // answering briefly unreadable, the tunnel failing to open) is, so it heals
  // on its own like a clean mid-session drop.
  const errorRetryableRef = useRef(false);
  // Reconnecting pauses while the browser is offline or the tab is hidden —
  // there is no point spending backoff attempts that cannot succeed — and fires
  // again the instant connectivity or focus returns.
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pageVisible, setPageVisible] = useState(true);
  // Touch mode is decided after mount: reading it during render would make the
  // server-rendered markup disagree with the client's.
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(isTouchDevice()), []);
  const chrome = useTouchChrome(touch);
  const { narrow, tight } = chrome;
  // Track connectivity + tab visibility so auto-reconnect pauses when it cannot
  // make progress and resumes immediately when it can. Going offline resets the
  // attempt counter so that regaining the network retries at once, not after a
  // long backoff accumulated while there was nothing to reach.
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => {
      setOnline(false);
      setAutoAttempts(0);
    };
    const onVis = () => setPageVisible(document.visibilityState === 'visible');
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', onVis);
    onVis();
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  // On-screen key bar + soft keyboard. Held in a ref as well because the resize
  // handler inside the connection effect has to see the current value.
  const [kbOpen, setKbOpen] = useState(false);
  const kbOpenRef = useRef(false);
  kbOpenRef.current = kbOpen;
  // Hardly any height left above the keyboard: a phone held sideways.
  const [cramped, setCramped] = useState(false);
  // Modifiers held from the key bar. The connection effect reports every key it
  // sends, so that a letter typed on the phone's keyboard completes a shortcut.
  const [heldModifiers, setHeldModifiers] = useState<number[]>([]);
  const modifiersRef = useRef<StickyModifiers | null>(null);
  // Every key goes out through this, from the keyboard, the phone's and the bar.
  const keysRef = useRef<KeyTranslator>(createKeyTranslator());
  const asCharacterRef = useRef(false);
  // Where the desktop was last pressed, in remote pixels: most likely the field
  // that is about to be typed into.
  const lastPressRef = useRef<{ x: number; y: number } | null>(null);
  const closeKeyboardRef = useRef<() => void>(() => {});
  const fullscreenForKeyboardRef = useRef(false);
  // Pinch zoom. `userZoomed` stops the automatic fit from undoing a zoom the
  // user chose when the remote or the window resizes.
  const [zoom, setZoom] = useState(1);
  const userZoomedRef = useRef(false);
  const setDisplayScaleRef = useRef<((scale: number) => void) | null>(null);
  const fitScaleRef = useRef<(() => number) | null>(null);

  // Resolve the session → workspace so the toolbar shows the name + description.
  // Check BOTH the admin list (/sessions, admins only) and the owner list
  // (/sessions/mine, everyone): a normal user can't read the admin list, so
  // without the own-sessions fallback `session` was undefined for them and the
  // End button had no id to terminate (and keepalive never fired).
  const adminSessions = useSessions();
  const ownSessions = useOwnSessions();
  const session = useMemo(
    () => adminSessions.find((s) => s.kasmId === kasmId) ?? ownSessions.find((s) => s.kasmId === kasmId),
    [adminSessions, ownSessions, kasmId],
  );
  const workspaces = useLaunchableWorkspaces();
  const ws = workspaces.find((w) => w.friendlyName === session?.workspaceName);
  const workspaceName = session?.workspaceName ?? 'Remote desktop';
  const workspaceDescription = ws?.description;
  const protocolLabel = session?.connectionType ?? 'RDP';
  // The layout this connection carries. Null = say nothing, so the Server row
  // and then the installation default answer — how every viewer behaved before.
  // An observer joins a connection whose layout was settled by whoever opened it,
  // so it has nothing to say either way.
  const layout = useMemo(() => (monitor ? null : layoutParam(layoutChoice)), [monitor, layoutChoice]);
  // Only RDP has a keyboard layout to announce — guacd's VNC client has no such
  // parameter, and a container desktop brings its own. Offering the control
  // there would be a knob that does nothing. The session list arrives after the
  // stream is already open, so this hides the control rather than deciding what
  // goes in the URL: making the URL wait would reconnect every desktop once.
  const layoutApplies = (session?.connectionType ?? 'RDP').toUpperCase() === 'RDP';
  // Characters only go to a fixed RDP server: a container's own RDP service may
  // not take them, and it would drop them without a word.
  asCharacterRef.current = layoutChoice === LAYOUT_LOCAL && layoutApplies && session?.serverBacked === true;
  const connected = state === 'connected';
  // The ASHA drive. guacd announces it as a filesystem once the RDP session is
  // up, and only to the owner; the switches are the workspace's, read back
  // with the connection.
  const [hasDrive, setHasDrive] = useState(false);
  const [fileSwitches, setFileSwitches] = useState<{ upload: boolean; download: boolean } | null>(null);
  const files = useFileTransfers(clientRef);
  const receiveFileRef = useRef(files.receive);
  receiveFileRef.current = files.receive;
  const canUpload = hasDrive && connected && !watching && fileSwitches?.upload !== false;
  const canDownload = hasDrive && !watching && fileSwitches?.download !== false;
  const drop = useFileDrop(canUpload, files.upload);
  // Only offer "fit to screen" while actually pinched in, so the control isn't
  // dead weight in every session.
  const zoomed = touch && zoom > (fitScaleRef.current?.() ?? Infinity) * 1.02;

  // Keep the session alive while connected so the idle reaper never terminates a
  // desktop the user is actively using (previously NOTHING refreshed keepalive).
  // Never on someone else's session: an admin who leaves a monitor tab open was
  // refreshing the watched user's lastKeepaliveAt every 60 s, so the idle reaper
  // could never collect it and their time budget kept burning.
  useKeepalive(session?.id, connected && !watching);

  // Told to whoever is at this desktop while an administrator watches it.
  const sessionId = session?.id;
  const [notice, setNotice] = useState(NO_OBSERVATION_NOTICE);
  const noticeRef = useRef(notice);
  noticeRef.current = notice;
  const observed = notice.observed;
  const myId = useAccount()?.id;
  // Support control: an admin sharing this desktop's keyboard/mouse. `requested`
  // asks the user first (approve mode); `active` is the banner while it runs. The
  // controller's own viewer must not be prompted or alarmed about its own grant,
  // so anything naming this user as the controller is ignored here.
  const [control, setControl] = useState<null | { state: 'requested' | 'active'; controllerName: string; since?: string }>(null);
  const realtime = useRealtimeEvents(
    (event) => {
      if (event.type === 'session.observed' && event.payload.sessionId === sessionId) {
        setNotice((current) => applyObservedPush(current, event.payload));
        return;
      }
      if (event.type === 'session.control' && event.payload.sessionId === sessionId) {
        const p = event.payload;
        if (p.controllerUserId === myId) {
          // The outcome of MY own take-control request (I am the admin). In
          // approve mode the user has now answered: allowed → open the control
          // viewer here; refused → say so. `granted` reaches only my observer
          // room, never the session room, so it cannot leak the token.
          if (p.state === 'granted' && p.watchUrl) router.push(`${p.watchUrl}&assist=1`);
          else if (p.state === 'denied') toast.error(t('connect.control.denied'));
          return;
        }
        if (p.state === 'requested') setControl({ state: 'requested', controllerName: p.controllerName });
        else if (p.state === 'active') setControl({ state: 'active', controllerName: p.controllerName, since: p.since });
        else setControl(null); // ended, denied — and granted never reaches the session room
      }
    },
    { sessionId, enabled: Boolean(sessionId) },
  );
  // An admin who is watching may escalate to shared control from here, instead
  // of going back to the wall — the one control affordance the live view was
  // missing. Only for a real observer (monitor mode, not the owner, not already
  // controlling) who holds the permission, and only on an RDP/VNC desktop, which
  // is the only kind a control grant can join.
  const { user } = useAuth();
  const canControlPerm = Boolean(user?.isSystemAdmin || user?.permissions?.includes('SESSION_CONTROL_ANY'));
  const controllableProto = ['RDP', 'VNC'].includes((session?.connectionType ?? '').toUpperCase());
  const canTakeControl = monitor && !assist && canControlPerm && controllableProto;
  const [takingControl, setTakingControl] = useState(false);
  const takeControl = useCallback(async () => {
    if (!sessionId) return;
    setTakingControl(true);
    try {
      const res = await startSessionControl(sessionId);
      // notify mode → control is live now, open the controlling viewer; approve
      // mode → the user is being asked, and `granted` above opens it if allowed.
      if (res.state === 'active' && res.watchUrl) router.push(`${res.watchUrl}&assist=1`);
      else if (res.state === 'requested') toast.info(t('connect.control.requested'));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('connect.control.failed'));
    } finally {
      setTakingControl(false);
    }
  }, [sessionId, router, t]);
  const answerControl = useCallback(
    (allow: boolean) => {
      // Clear the prompt at once; an allow is confirmed by the `active` push that
      // follows, a deny leaves nothing. A failed call falls back to no banner.
      setControl(allow ? (c) => (c ? { ...c, state: 'active' } : null) : null);
      if (isLive && sessionId) void respondSessionControl(sessionId, allow).catch(() => setControl(null));
    },
    [sessionId],
  );
  const endControl = useCallback(() => {
    setControl(null);
    if (isLive && sessionId) void stopSessionControl(sessionId).catch(() => undefined);
  }, [sessionId]);
  // The admin's own control tab releases the grant when it closes, so the user's
  // "being controlled" banner clears the moment support ends rather than lingering
  // until the token lapses. Bound to this tab by the `assist` marker.
  useEffect(() => {
    if (!assist || !isLive || !sessionId) return;
    return () => {
      void stopSessionControl(sessionId).catch(() => undefined);
    };
  }, [assist, sessionId]);
  // `session.observed` is pushed on the transition only. A viewer that reloaded
  // — or whose socket dropped — while somebody was already watching has no
  // event to replay, and used to spend the rest of the observation with no
  // banner at all. So the current watcher is read back here on mount and again
  // whenever the socket comes back, and any push that overtakes the read wins.
  const socketOpen = realtime === 'open';
  useEffect(() => {
    if (!isLive || !sessionId) return;
    let cancelled = false;
    const pushes = noticeRef.current.pushes;
    getSessionConnection(sessionId)
      .then((c) => {
        if (cancelled) return;
        setNotice((current) => applyObservedRead(current, sessionId, c.notice?.observedBy, pushes));
        setFileSwitches(c.fileTransfer ?? null);
      })
      .catch(() => {
        // Refused for an observer who is not a system admin — the connection
        // route is owner-scoped — and their banner comes from the room replay
        // instead. No banner is the degraded mode either way.
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, socketOpen]);

  // An observer arrives here with a watch token, and the observation window it
  // was minted from is what that notice is made of. The record behind it lapses
  // after 90 s, so the viewer doing the watching holds the window open for as
  // long as it is open itself and closes it on the way out: the notice then
  // tracks the live desktop on this screen rather than a thumbnail on a wall
  // nobody is in front of any more. Metadata only — the picture is already
  // here, and asking the agent for thumbnails would read the same desktop twice.
  const watchedSessionId = urlWatchToken ? sessionId : undefined;
  const startObservation = useStartObservation();
  const stopObservation = useStopObservation();
  const stopObservationRef = useRef(stopObservation);
  stopObservationRef.current = stopObservation;
  useEffect(() => {
    if (!watchedSessionId) return;
    const hold = () =>
      void startObservation(
        watchedSessionId,
        { intervalMs: 0, thumbWidth: OBSERVE_THUMB_WIDTH },
        watchWindowId,
      )
        .then((win) => {
          // Every renewal mints a fresh 120 s token. Keeping the one from the
          // URL is what cut every fixed-server observation at two minutes: the
          // proxy closed the socket at its `exp` and the reconnect presented
          // the same dead token.
          if (win.watchToken) watchTokenRef.current = win.watchToken;
        })
        .catch(ignoreWindowError);
    hold();
    const timer = window.setInterval(hold, OBSERVE_RENEW_MS);
    return () => {
      window.clearInterval(timer);
      void stopObservationRef.current(watchedSessionId, watchWindowId).catch(ignoreWindowError);
    };
  }, [watchedSessionId, watchWindowId, startObservation]);

  // Explain the gestures once per device: "hold for a right click" and "two
  // fingers to scroll" are otherwise invisible affordances.
  useEffect(() => {
    if (!touch || !connected || monitor) return;
    try {
      if (window.localStorage.getItem('asha-touch-hint') === '1') return;
      window.localStorage.setItem('asha-touch-hint', '1');
    } catch {
      /* storage unavailable — showing the hint again is harmless */
    }
    toast(t('connect.touch.hintTitle'), { description: t('connect.touch.hint'), duration: 8000 });
  }, [touch, connected, monitor, t]);

  // Follow the visual viewport while the soft keyboard is open. `interactive-widget`
  // in the viewport meta handles this on Chromium, but iOS ignores it: there the
  // layout viewport keeps its full height, so a fixed, full-height container puts
  // the key bar — and the bottom of the desktop — behind the keyboard.
  // It is also how we learn that the keyboard was closed without our button, and
  // how little room it leaves.
  useEffect(() => {
    const vv = typeof window === 'undefined' ? null : window.visualViewport;
    const el = containerRef.current;
    if (!vv || !el || !kbOpen) return;
    const keyboardGone = createKeyboardWatch();
    const openedWidth = vv.width * vv.scale;
    let goneTimer: ReturnType<typeof setTimeout> | null = null;
    const apply = () => {
      el.style.height = `${vv.height}px`;
      el.style.transform = `translateY(${vv.offsetTop}px)`;
      // Browsers pin a fullscreen element to the full height, whatever the two
      // lines above say; padding is what they leave alone.
      const covered = document.fullscreenElement === el ? el.offsetHeight - vv.height - vv.offsetTop : 0;
      el.style.paddingBottom = covered > 0 ? `${covered}px` : '';
      const width = vv.width * vv.scale;
      const height = vv.height * vv.scale;
      setCramped(height < CRAMPED_HEIGHT);
      // Turned with the keyboard open: the desktop cannot take its new shape until
      // the keyboard is gone, and the old one leaves a sliver of it sideways and a
      // miniature upright. Going fullscreen changes the width too, but far less.
      const turned = Math.abs(width / openedWidth - 1) > 0.25;
      if (goneTimer) clearTimeout(goneTimer);
      // Settled, not in passing: the keyboard also drops out of sight for a
      // moment while the phone is being turned.
      goneTimer =
        keyboardGone(width, height) || turned ? setTimeout(() => closeKeyboardRef.current(), 300) : null;
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    document.addEventListener('fullscreenchange', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      document.removeEventListener('fullscreenchange', apply);
      if (goneTimer) clearTimeout(goneTimer);
      el.style.height = '';
      el.style.transform = '';
      el.style.paddingBottom = '';
      setCramped(false);
    };
  }, [kbOpen]);

  // The toolbar gives way while there is no room for it, and comes back after.
  const foldedForKeyboardRef = useRef(false);
  useEffect(() => {
    if (cramped && docked) {
      foldedForKeyboardRef.current = true;
      dispatchMenu({ type: 'hide' });
    } else if (!cramped && foldedForKeyboardRef.current) {
      foldedForKeyboardRef.current = false;
      if (!document.fullscreenElement) dispatchMenu({ type: 'pin' });
    }
  }, [cramped, docked]);

  /**
   * The proxy closed a view socket and said why.
   *
   * An expired or revoked grant is not a refusal — the observer is still here
   * and still allowed — so it is answered with a fresh token rather than with
   * an error, and minting one re-runs the permission check, the org policy, the
   * notice and the audit entry. The other two codes are final for this session
   * and get their own line of copy; the generic "connection failed" told an
   * observer nothing about a desktop nobody is at.
   */
  const remintsRef = useRef(0);
  const onWatchClosed = useCallback(
    (reason: StreamCloseReason) => {
      if (!isRemintable(reason) || !watchedSessionId || remintsRef.current >= MAX_WATCH_REMINTS) {
        errorRetryableRef.current = false;
        setErrMsg(t(`connect.state.${reason}`));
        setState('error');
        return;
      }
      remintsRef.current += 1;
      void startObservation(watchedSessionId, { intervalMs: 0, thumbWidth: OBSERVE_THUMB_WIDTH }, watchWindowId)
        .then((win) => {
          if (!win.watchToken) throw new Error('no watch token');
          watchTokenRef.current = win.watchToken;
          setErrMsg('');
          setState('connecting');
          setAttempt((a) => a + 1);
        })
        .catch(() => {
          setErrMsg(t(`connect.state.${reason}`));
          setState('error');
        });
    },
    [watchedSessionId, watchWindowId, startObservation, t],
  );
  // Read inside the connection effect, which must not be rebuilt when it changes.
  const onWatchClosedRef = useRef(onWatchClosed);
  onWatchClosedRef.current = onWatchClosed;

  // Set once a dial has waited for its renewal, so the next one goes out either way.
  const renewalAskedRef = useRef(false);

  useEffect(() => {
    // Back after a break the sign-in has run out, and the proxy turns a dial on it
    // away: the desktop took a second attempt to appear. Renewed first instead.
    if (isLive && !watchTokenRef.current && !renewalAskedRef.current && signInLapsed()) {
      let settled = false;
      renewalAskedRef.current = true;
      void renewSignIn(SIGN_IN_RENEW_WAIT_MS).then(() => {
        if (settled) return;
        settled = true;
        setAttempt((a) => a + 1);
      });
      return () => {
        if (settled) return;
        settled = true;
        renewalAskedRef.current = false;
      };
    }
    renewalAskedRef.current = false;
    // An observer streams on the short-lived watch token the API minted for this
    // one session; everyone else streams on their own access token.
    const token = watchTokenRef.current ?? getAccessToken();
    const screen = screenRef.current;
    if (!token) {
      setErrMsg('Not signed in.');
      setState('error');
      return;
    }
    if (!kasmId || !screen) return;

    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    // Request the remote desktop at the current viewport size so it fills the
    // window with no letterbox bars — on a phone, at a desktop-sized multiple
    // of it (see remote-size.ts). Read here, not from the `touch` state, which
    // only settles after mount and must not rebuild this connection.
    const touchScreen = window.matchMedia('(pointer: coarse)').matches;
    const boxSize = remoteSize(screen.clientWidth, screen.clientHeight, touchScreen);
    const reqW = resOverride ? clampEven(resOverride.w, 640, 3840) : boxSize.w;
    const reqH = resOverride ? clampEven(resOverride.h, 480, 2160) : boxSize.h;
    // `layout` is one of the names guacd itself advertises or nothing at all, so
    // it needs no escaping — and the proxy validates it a second time before it
    // reaches a connect parameter. Absent, the proxy answers from the Server row.
    const url = `${scheme}://${window.location.host}/proxy/session/${encodeURIComponent(
      kasmId,
    )}?token=${encodeURIComponent(token)}&w=${reqW}&h=${reqH}&perf=${perfMode ? 1 : 0}${
      layout ? `&layout=${layout}` : ''
    }`;

    const tunnel = new Guacamole.WebSocketTunnel(url);
    const client = new Guacamole.Client(tunnel);
    clientRef.current = client;

    // The close code reaches the TUNNEL, not the client: Guacamole.Client only
    // ever reports the `error` INSTRUCTION, so a socket the proxy closes under
    // a running stream never calls client.onerror at all. The tunnel parses the
    // close reason with parseInt — which is why the proxy repeats the number in
    // the text — and hands it on as the status code.
    let watchClosed = false;
    tunnel.onerror = (status) => {
      const reason = streamCloseReason(status?.code);
      // Anything else is an ordinary close, which onstatechange below reports.
      if (!reason) return;
      watchClosed = true;
      onWatchClosedRef.current(reason);
    };
    // A lost line, a restarted proxy, a refused dial: the client hears of none of
    // them and would show its last frame as "Connected" for good. The sign-in form
    // stays up — it holds what is being typed, and submitting it dials again.
    tunnelDownRef.current = false;
    tunnel.onstatechange = (s) => {
      if (s !== TUNNEL_CLOSED) return;
      tunnelDownRef.current = true;
      if (watchClosed) return;
      setState((prev) => (prev === 'error' || prev === 'credentials' ? prev : 'disconnected'));
    };

    const display = client.getDisplay();
    const el = display.getElement();
    screen.replaceChildren(el);
    // A new Display starts at scale 1 with no zoom of its own, but the ref
    // describing "the user has zoomed in" survives the effect. Left set from the
    // previous connection it would make the fit below look like a zoom-out and
    // be skipped, stranding the reconnected desktop at 1:1.
    userZoomedRef.current = false;
    screen.scrollTo({ left: 0, top: 0 });

    // Scale the remote desktop to fit the viewport (letterboxed); rescale when the
    // remote resolution changes or the window resizes.
    const fitScale = () => {
      const w = display.getWidth();
      const h = display.getHeight();
      if (w <= 0 || h <= 0 || screen.clientWidth <= 0) return 1;
      // Above an open soft keyboard only a strip is left. Fitting the whole
      // desktop into it halves everything on it, so it keeps the full width and
      // scrolls instead.
      if (touchScreen && kbOpenRef.current) return screen.clientWidth / w;
      if (screen.clientHeight <= 0) return 1;
      return Math.min(screen.clientWidth / w, screen.clientHeight / h);
    };
    // Keep the spot being typed into in the strip above the keyboard.
    const revealLastPress = () => {
      const press = lastPressRef.current;
      if (!press) return;
      const sc = display.getScale();
      const x = press.x * sc - screen.scrollLeft;
      const y = press.y * sc - screen.scrollTop;
      const margin = Math.min(40, screen.clientHeight / 4);
      if (y < margin || y > screen.clientHeight - margin) screen.scrollTop += y - screen.clientHeight / 2;
      if (x < 0 || x > screen.clientWidth) screen.scrollLeft += x - screen.clientWidth / 2;
    };
    const rescale = () => {
      const fit = fitScale();
      // A pinch-zoom is the user's decision: a later resize may only raise the
      // floor (so the desktop never ends up smaller than the viewport), never
      // throw the zoom away.
      if (userZoomedRef.current) {
        if (display.getScale() >= fit) return;
        userZoomedRef.current = false;
      }
      display.scale(fit);
      setZoom(fit);
    };
    fitScaleRef.current = fitScale;
    setDisplayScaleRef.current = (s: number) => display.scale(s);
    let pressedOn = '';
    display.onresize = (w, h) => {
      // A new size lays the desktop out anew: what was pressed is elsewhere now.
      if (pressedOn !== `${w}x${h}`) lastPressRef.current = null;
      pressedOn = `${w}x${h}`;
      rescale();
    };
    // On window resize, ask the RDP session to adopt the new viewport size
    // (dynamic resolution via resize-method=display-update); the resulting
    // size,0 from guacd then triggers rescale. Debounced to avoid flooding.
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    let refitTimer: ReturnType<typeof setTimeout> | undefined;
    const onWindowResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (refitTimer) clearTimeout(refitTimer);
      refitTimer = setTimeout(() => {
        rescale();
        if (touchScreen && kbOpenRef.current) revealLastPress();
      }, 250);
      // Turning a phone goes through several sizes until the browser's bars are
      // gone, and every size asked for redraws the whole remote desktop.
      resizeTimer = setTimeout(() => {
        // A soft keyboard sliding in fires the same resize event as a real window
        // change. Resizing the desktop to the few hundred pixels left above the
        // keyboard would reflow every window on it — and undo it on every hide.
        // Never on someone else's desktop either: the proxy lets `size` through
        // for a watcher and joins read-write while assisting, so merely
        // narrowing the observer's browser window reflowed the user's screen.
        // Nor over a resolution the user picked: folding the toolbar away or
        // going fullscreen letterboxes a fixed size, it does not replace it.
        if (!kbOpenRef.current && !watching && !resOverride) {
          const { w, h } = remoteSize(screen.clientWidth || reqW, screen.clientHeight || reqH, touchScreen);
          try {
            client.sendSize(w, h);
          } catch {
            /* not connected yet */
          }
        }
      }, touchScreen ? 600 : 250);
    };
    window.addEventListener('resize', onWindowResize);
    // A window resize is not the only thing that changes the size of this box —
    // the observation notice mounting over it, the on-screen key bar sliding in
    // — and nothing else recomputes the fit. Watching the box itself refits the
    // desktop whatever moved it, instead of leaving the bottom rows scrolled
    // out of reach behind a hidden scrollbar.
    const boxObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onWindowResize);
    boxObserver?.observe(screen);
    rescale();

    credentialPromptRef.current = false;
    connectedDuringPromptRef.current = false;
    promptShownAtRef.current = 0;
    setRequiredArgs(null);

    client.onstatechange = (s) => {
      if (s === 3) {
        // The sign-in form stays up until it is answered; submitting it picks
        // the state up from here. Same while carried-over credentials still
        // wait for this connection to ask for them.
        if (credentialPromptRef.current || pendingSignInRef.current) {
          connectedDuringPromptRef.current = true;
          return;
        }
        setState('connected'); // CONNECTED
        // A size sent while the tunnel was still opening never arrived — the
        // proxy drops frames until guacd has answered. Fullscreen or a folded
        // toolbar during "Establishing connection" would otherwise leave the
        // desktop letterboxed at the size it was first asked for.
        const now = remoteSize(screen.clientWidth || reqW, screen.clientHeight || reqH, touchScreen);
        if (now.w !== reqW || now.h !== reqH) onWindowResize();
      } else if (s === 5) setState((prev) => (prev === 'error' ? 'error' : 'disconnected')); // DISCONNECTED
    };
    // The server has no credentials stored and wants NLA: guacd holds the logon
    // and asks the person in front of the screen. Answered by submitCredentials.
    client.onrequired = (parameters) => {
      if (monitor) return;
      // A copy: Guacamole's parser empties and reuses this array for the next
      // instruction, so the reference alone renders a form with no fields.
      const args = [...parameters];
      // This connection replaces one whose form was answered too late: it gets
      // the credentials already typed instead of a second, empty form.
      const pending = pendingSignInRef.current;
      if (pending) {
        pendingSignInRef.current = null;
        try {
          sendCredentials(client, args, pending.account, pending.password);
          setState(connectedDuringPromptRef.current ? 'connected' : 'connecting');
          return;
        } catch {
          /* tunnel gone — fall back to the form */
        }
      }
      credentialPromptRef.current = true;
      promptShownAtRef.current = Date.now();
      // The paste sink takes the focus back a tick after every blur, so the
      // form's fields lost it to the sink and typing went nowhere. focusSink
      // leaves the sink alone while the form is up; let go of it now.
      sinkRef.current?.blur();
      setRequiredArgs(args);
      setState('credentials');
    };
    client.onerror = (status) => {
      // guacd reported an error instruction: a rejected logon or an unreachable
      // host. Not auto-retried — it is shown with a manual "Try again" so a truly
      // dead host does not spin forever. Except when it was this browser that went
      // quiet: that is the line, and the desktop is still there.
      errorRetryableRef.current = status?.code === GUAC_STATUS_CLIENT_TIMEOUT;
      pendingSignInRef.current = null;
      credentialPromptRef.current = false;
      setRequiredArgs(null);
      setErrMsg(
        status?.code === GUAC_STATUS_UNAUTHORIZED
          ? viewerMessages.current('connect.credentials.rejected')
          : status?.message || 'The remote connection failed.',
      );
      setState('error');
      try {
        client.disconnect();
      } catch {
        /* already closed */
      }
    };

    // Mouse → server. Coordinates come in viewport pixels; divide by the display
    // scale so clicks land at the correct remote position.
    const mouse = new Guacamole.Mouse(el);
    const sendMouse = (s: { x: number; y: number }) => {
      const sc = display.getScale() || 1;
      try {
        client.sendMouseState({ ...s, x: s.x / sc, y: s.y / sc });
      } catch {
        /* tunnel not open yet — drop the event */
      }
    };
    // Touch → server. Guacamole.Mouse listens for real mouse events only, so
    // without this a phone can look at the desktop but never touch it.
    // Attached regardless of device: touch events simply never fire under a
    // mouse, whereas gating on the `touch` state would make it a dependency of
    // this effect — which resolves only after mount, so every touch device would
    // open a tunnel, tear it down and open a second one on first paint.
    const detachTouch = monitor
      ? null
      : attachTouchInput({
          viewport: screen,
          display: el,
          send: (s) => {
            if (s.left) lastPressRef.current = { x: s.x, y: s.y };
            try {
              client.sendMouseState(s);
            } catch {
              /* tunnel not open yet — drop the event */
            }
          },
          getScale: () => display.getScale() || 1,
          setScale: (s) => {
            userZoomedRef.current = s > fitScale() + 0.001;
            display.scale(s);
          },
          getFitScale: fitScale,
          getPageScale: () => window.visualViewport?.scale ?? 1,
          onScaleChange: setZoom,
          onLongPress: () => navigator.vibrate?.(12),
        });

    // Which key it was. The library only passes on the character, and it listens on
    // `document`, so `window` hears the event first.
    let lastKey: PhysicalKey | null = null;
    const noteKey = (e: KeyboardEvent) => {
      lastKey = { keyCode: e.keyCode, code: e.code };
    };
    window.addEventListener('keydown', noteKey, true);
    const keys = createKeyTranslator();
    keysRef.current = keys;

    // Keyboard → server (whole document so shortcuts reach the desktop).
    const keyboard = new Guacamole.Keyboard(document);
    // Guacamole throws synchronously (InvalidStateError: WebSocket still in
    // CONNECTING state) if a key event is sent before the tunnel is OPEN — e.g.
    // the user types during the "Establishing connection" phase. Swallow it so an
    // early keystroke can't crash the whole viewer (BugReport ERR-7B8AE804).
    const safeKey = (pressed: 0 | 1, keysym: number) => {
      try {
        clientRef.current?.sendKeyEvent(pressed, keysym);
      } catch {
        /* tunnel not open yet — drop the key */
      }
    };
    // Clipboard paste plumbing (see onPaste below): track Ctrl/Cmd so we can let
    // Ctrl/Cmd+V reach the browser `paste` event (which delivers the clipboard
    // text with NO permission prompt). `pendingPasteV` is a safety net so the V
    // keystroke is never lost if the paste event doesn't fire.
    const PASTE_MODS = new Set([0xffe3, 0xffe4, 0xffe7, 0xffe8]); // L/R Ctrl, L/R Meta(Cmd)
    let modActive = false;
    let pendingPasteV: ReturnType<typeof setTimeout> | null = null;
    // The Mac Command key arrives as Meta; remap it to Ctrl before anything goes
    // out (see lib/remote-keys) so ⌘+L stops locking the desktop and ⌘+C / ⌘+V
    // act as copy/paste. Gate on the local platform — a real Windows key from a
    // PC must still reach the desktop as Super.
    const isMac =
      typeof navigator !== 'undefined' &&
      /Mac|iPad|iPhone|iPod/.test(navigator.platform || navigator.userAgent || '');
    // Keys pressed on the remote and not yet released. macOS stops delivering
    // keyup for other keys while ⌘ is held, so we release whatever is still here
    // when ⌘ comes up — otherwise those keys stick down on the desktop.
    const heldKeys = new Set<number>();
    // Assigned below, once the key handlers that reference it exist.
    let textEntry: ReturnType<typeof attachTextEntry> | null = null;
    // In view-only monitor mode we deliberately attach NO input handlers, so the
    // admin can watch without sending a single keystroke or click to the user.
    if (!monitor) {
      mouse.onmousedown = sendMouse;
      mouse.onmouseup = sendMouse;
      mouse.onmousemove = sendMouse;
      keyboard.onkeydown = (keysym) => {
        // The sign-in form is being typed into: the keys — a password among
        // them — are the form's, and must not reach guacd as key events.
        if (credentialPromptRef.current) return true;
        // AltGr is local: forwarding it makes guacd apply the modifier twice and
        // the character never arrives. See lib/remote-keys.
        if (!forwardsToRemote(keysym)) return true;
        const out = keys.down(remoteKeysym(keysym, isMac), { asCharacter: asCharacterRef.current, key: lastKey });
        if (PASTE_MODS.has(out)) modActive = true;
        // Ctrl/Cmd+V: don't send V yet — let the browser `paste` event fire and
        // push the local clipboard to the desktop first; the paste handler then
        // injects V. Fallback timer re-sends V if the paste event never arrives,
        // so the keystroke is never lost (worst case = old remote clipboard).
        if (modActive && (out === 0x76 || out === 0x56)) {
          if (pendingPasteV) clearTimeout(pendingPasteV);
          pendingPasteV = setTimeout(() => {
            pendingPasteV = null;
            safeKey(1, out);
            safeKey(0, out);
          }, 60);
          // IMPORTANT: in guacamole-common-js, returning false from onkeydown
          // makes the library call e.preventDefault() (press() returns false →
          // defaultPrevented = !false = true), which CANCELS the browser's
          // default Ctrl+V action and therefore SUPPRESSES the `paste` event we
          // depend on. Return true so the default is NOT prevented and the
          // permission-free `paste` event actually fires into the focused sink.
          return true;
        }
        heldKeys.add(out);
        safeKey(1, out);
        // false for keypad digits and operators: the browser would also type them
        // into the paste sink, and the library would send them a second time.
        return keepsBrowserDefault(out);
      };
      keyboard.onkeyup = (keysym) => {
        if (credentialPromptRef.current) return true;
        if (!forwardsToRemote(keysym)) return true;
        const out = keys.up(remoteKeysym(keysym, isMac));
        if (PASTE_MODS.has(out)) modActive = false;
        heldKeys.delete(out);
        safeKey(0, out);
        modifiersRef.current?.keySent(out);
        // macOS withholds keyup for other keys while ⌘ is held, so they linger
        // pressed on the remote. When ⌘ (now Ctrl) is released, let go of every
        // key still marked held — this is what stops "L stops working" after a
        // ⌘ shortcut on a Mac.
        if (isMac && isMetaKeysym(keysym)) {
          for (const k of heldKeys) safeKey(0, k);
          heldKeys.clear();
        }
        return true;
      };
    }

    // Entering or leaving fullscreen can swallow the keyup of a key held through
    // it — Esc above all — and Guacamole repeats a held key on its own, so the
    // remote would see it pressed until the next keystroke. Let go of all of them.
    const releaseKeys = () => {
      try {
        (keyboard as unknown as { reset?: () => void }).reset?.();
      } catch {
        /* nothing held */
      }
      heldKeys.clear();
    };
    document.addEventListener('fullscreenchange', releaseKeys);

    // Soft keyboards mostly do not produce usable key events, so the same hidden
    // sink that captures pastes doubles as the text-entry bridge on touch.
    if (!monitor && sinkRef.current) {
      textEntry = attachTextEntry({
        sink: sinkRef.current,
        tap: (keysym) => {
          if (credentialPromptRef.current) return;
          safeKey(1, keys.down(keysym, { asCharacter: asCharacterRef.current }));
          safeKey(0, keys.up(keysym));
          modifiersRef.current?.keySent(keysym);
        },
      });
    }

    // ── Bidirectional clipboard bridge (local OS ↔ remote desktop) ──────────
    // Remote → local: when the desktop's clipboard changes, mirror it into the
    // OS clipboard so "copy on the desktop → paste locally" works.
    client.onclipboard = (stream, mimetype) => {
      // View-only means view only in BOTH directions. guacd's read-only flag
      // stops an observer sending, but the desktop→browser stream is unfiltered,
      // so everything the watched user copied was landing in the observer's own
      // OS clipboard — silently, and overwriting whatever was in it. The
      // local→remote half was already guarded; this is the other half.
      if (monitor) return;
      // Remote → local image: copy a picture the desktop put on its clipboard
      // into the local one, so "copy on the desktop → paste on the PC" works too.
      // Best-effort: browsers only reliably accept image/png and need focus plus
      // permission, so every failure is swallowed.
      if (mimetype.startsWith('image/')) {
        const reader = new Guacamole.BlobReader(stream, mimetype);
        reader.onend = () => {
          try {
            if (typeof ClipboardItem === 'undefined') return;
            const blob = reader.getBlob();
            void navigator.clipboard.write([new ClipboardItem({ [blob.type || mimetype]: blob })]).catch(() => {});
          } catch {
            /* clipboard image write unsupported — ignore */
          }
        };
        return;
      }
      if (!mimetype.startsWith('text/')) return;
      const reader = new Guacamole.StringReader(stream);
      let data = '';
      reader.ontext = (t) => {
        data += t;
      };
      reader.onend = () => {
        lastClipRef.current = data; // remember so the sync below doesn't echo it back
        navigator.clipboard.writeText(data).catch(() => {
          /* OS clipboard write blocked (unfocused / no permission) — ignore */
        });
      };
    };
    // Local → remote: push text into the desktop's clipboard. Guarded so the
    // remote's OWN clipboard is never echoed back (would loop) and unchanged text
    // isn't re-sent.
    const pushToRemote = (text: string) => {
      if (!text || text === lastClipRef.current) return;
      lastClipRef.current = text;
      try {
        const out = client.createClipboardStream('text/plain');
        const writer = new Guacamole.StringWriter(out);
        writer.sendText(text);
        writer.sendEnd();
      } catch {
        /* not connected yet */
      }
    };
    sendClipboardRef.current = pushToRemote;

    // Local → remote image: open an image clipboard stream, push the blob, and
    // once guacd has it, a self-contained Ctrl+V. The blob is sent in acked
    // chunks that can outlast the physically-held Ctrl of the keystroke that
    // triggered it, so the chord presses Ctrl itself rather than relying on it.
    const injectPasteChord = () => {
      try {
        safeKey(1, 0xffe3); // Ctrl
        safeKey(1, 0x76); // V
        safeKey(0, 0x76);
        safeKey(0, 0xffe3);
      } catch {
        /* tunnel gone */
      }
    };
    sendClipboardImageRef.current = (blob, mime, done) => {
      if (monitor) return;
      try {
        const out = client.createClipboardStream(mime);
        const writer = new Guacamole.BlobWriter(out);
        writer.oncomplete = () => {
          // The remote clipboard now holds the image, not the last text — clear
          // the guard so a later identical text copy is still pushed.
          lastClipRef.current = '';
          setTimeout(injectPasteChord, 80);
          done?.onDone?.();
        };
        writer.onerror = () => done?.onError?.();
        writer.sendBlob(blob);
        writer.sendEnd();
      } catch {
        done?.onError?.();
      }
    };

    // Files. A file the desktop copies into the ASHA drive's Download folder
    // arrives as a stream; guacd sends those to the owner only, and a watched
    // desktop's files are not the watcher's to save.
    client.onfilesystem = () => setHasDrive(true);
    client.onfile = (stream, mimetype, filename) => {
      if (watching) {
        stream.sendAck('Not on a watched desktop', 0x0303);
        return;
      }
      receiveFileRef.current(stream, mimetype, filename);
    };
    // The browser `paste` event carries the clipboard text synchronously WITHOUT a
    // permission prompt — the most reliable local→remote capture when the user
    // presses Ctrl+V inside the desktop.
    const onPaste = (e: ClipboardEvent) => {
      // A password pasted into the sign-in form stays in the form: it must not
      // be swallowed here and pushed onto the desktop's clipboard.
      if (credentialPromptRef.current) return;
      // An image on the clipboard (a screenshot, a copied picture) is forwarded
      // ahead of text: copying an image is what produces a file item, while a
      // plain text copy never does, so preferring it does not regress text paste.
      const items = e.clipboardData?.items ? Array.from(e.clipboardData.items) : [];
      const image = pickImageBlob(items.filter((i) => i.kind === 'file').map((i) => i.getAsFile()));
      const text = e.clipboardData?.getData('text/plain');
      // Always swallow the browser default so the pasted content is never inserted
      // into the focused sink textarea — we forward it to the remote ourselves.
      e.preventDefault();
      if (sinkRef.current) sinkRef.current.value = '';
      if (monitor) return;
      if (image) {
        // The image replaces the keystroke's text paste: cancel the pending V so
        // a bare "v" is never typed, then push the image and let it issue Ctrl+V.
        if (pendingPasteV) {
          clearTimeout(pendingPasteV);
          pendingPasteV = null;
        }
        if (imageTooLarge(image.size)) {
          toast.error(viewerMessages.current('connect.toasts.imageTooLarge', { mb: Math.round(MAX_CLIPBOARD_IMAGE_BYTES / (1024 * 1024)) }));
          return;
        }
        sendClipboardImageRef.current?.(image, image.type, {
          onError: () => toast.error(viewerMessages.current('connect.toasts.imageFailed')),
        });
        return;
      }
      if (!text) return;
      // Was this paste actually initiated by Ctrl/Cmd+V? Only then is a modifier
      // held on the remote and only then may we inject V. A paste from anywhere
      // else — the browser's own context menu, a phone's paste bubble — would
      // otherwise type a bare "v" into the desktop.
      const fromCtrlV = pendingPasteV !== null;
      if (pendingPasteV) {
        clearTimeout(pendingPasteV);
        pendingPasteV = null;
      }
      pushToRemote(text);
      // Inject V now that the clipboard is pushed (Ctrl/Cmd is already held on the
      // remote from the physical key) so the desktop pastes the up-to-date text.
      if (fromCtrlV) {
        safeKey(1, 0x76);
        safeKey(0, 0x76);
      }
    };
    document.addEventListener('paste', onPaste);
    // Proactively keep the remote clipboard in sync with the local one — on focus,
    // tab-visibility change, and a light poll while focused — so a plain Ctrl+V
    // inside the desktop pastes the up-to-date text without the per-keystroke race.
    // Best-effort: needs clipboard-read permission (granted once via the toolbar
    // Paste button or the browser prompt); the paste event + toolbar work without it.
    const syncFromLocal = () => {
      // View-only means view only. This poll ran unguarded, so an admin watching
      // someone else's desktop pushed their own clipboard into it every 1.5s.
      if (monitor) return;
      if (typeof document === 'undefined' || !document.hasFocus()) return;
      navigator.clipboard
        .readText()
        .then((t) => pushToRemote(t))
        .catch(() => {
          /* read blocked — covered by the paste event / toolbar Paste button */
        });
    };
    window.addEventListener('focus', syncFromLocal);
    document.addEventListener('visibilitychange', syncFromLocal);
    const clipPoll = window.setInterval(() => {
      // Keep the off-screen sink empty so absorbed keystrokes never accumulate,
      // then run the best-effort local→remote sync. A word still being composed
      // stays: emptying it makes the phone keyboard type the word again.
      if (textEntry) textEntry.clear();
      else if (sinkRef.current) sinkRef.current.value = '';
      syncFromLocal();
    }, 1500);

    // Keep the clipboard sink focused so Ctrl+V produces a `paste` event. Keyboard
    // stays bound to `document`, so this does not affect typing/AltGr — the sink
    // only absorbs the paste. Skipped in view-only monitor mode.
    const focusSink = () => {
      // The sign-in form owns the keyboard while it is up.
      if (monitor || credentialPromptRef.current) return;
      // On a touch device the sink is focused only while the on-screen keyboard
      // is open. Without this, "hide keyboard" blurred the sink and the blur
      // handler below refocused it a tick later, so the keyboard never closed.
      // (Ctrl+V, the reason the sink is kept focused, needs a hardware keyboard.)
      // Asked here rather than read from the `touch` state: that settles after
      // mount, too late for the first call, which raised the phone's keyboard
      // with every desktop that was opened.
      if (isTouchDevice() && !kbOpenRef.current) return;
      try {
        sinkRef.current?.focus({ preventScroll: true });
      } catch {
        /* element gone */
      }
    };
    let refocusTimer: ReturnType<typeof setTimeout> | null = null;
    const onSinkBlur = () => {
      // Refocus on the next tick so a click on the desktop re-arms paste capture.
      if (refocusTimer) clearTimeout(refocusTimer);
      refocusTimer = setTimeout(focusSink, 0);
    };
    const inputSink = sinkRef.current;
    if (!monitor) {
      inputSink?.addEventListener('blur', onSinkBlur);
      screen.addEventListener('mousedown', focusSink);
      focusSink();
    }
    focusSinkRef.current = focusSink;

    setState('connecting');
    setErrMsg('');
    try {
      client.connect();
    } catch (e) {
      // Opening the socket threw (the gateway was momentarily unreachable) —
      // transient, so let auto-reconnect take it.
      errorRetryableRef.current = true;
      setErrMsg(e instanceof Error ? e.message : 'Could not open the tunnel.');
      setState('error');
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (refitTimer) clearTimeout(refitTimer);
      boxObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      document.removeEventListener('fullscreenchange', releaseKeys);
      window.removeEventListener('focus', syncFromLocal);
      document.removeEventListener('visibilitychange', syncFromLocal);
      document.removeEventListener('paste', onPaste);
      clearInterval(clipPoll);
      inputSink?.removeEventListener('blur', onSinkBlur);
      screen.removeEventListener('mousedown', focusSink);
      focusSinkRef.current = null;
      if (refocusTimer) clearTimeout(refocusTimer);
      if (pendingPasteV) clearTimeout(pendingPasteV);
      detachTouch?.();
      textEntry?.detach();
      window.removeEventListener('keydown', noteKey, true);
      setDisplayScaleRef.current = null;
      fitScaleRef.current = null;
      display.onresize = null;
      // No-ops rather than null: Guacamole.Keyboard keeps its own `document`
      // listeners after unmount (it has no public teardown), so a keystroke fired
      // after this effect cleans up still calls keyboard.onkeyup(...) — and if
      // that were null the library would throw "onkeyup is not a function"
      // (BugReport ERR-FBABA083). A no-op absorbs the stray event harmlessly.
      const noopKey = () => true;
      keyboard.onkeydown = noopKey;
      keyboard.onkeyup = noopKey;
      try {
        // reset() exists at runtime (guacamole-common-js 1.5) but isn't in the
        // shipped type defs — release any keys still held down.
        (keyboard as unknown as { reset?: () => void }).reset?.();
      } catch {
        /* teardown must never throw */
      }
      mouse.onmousedown = mouse.onmouseup = mouse.onmousemove = null;
      client.onclipboard = null;
      client.onfile = null;
      client.onfilesystem = null;
      setHasDrive(false);
      sendClipboardRef.current = null;
      try {
        client.disconnect();
      } catch {
        /* noop */
      }
      clientRef.current = null;
    };
  }, [kasmId, attempt, perfMode, monitor, watching, resOverride, urlWatchToken, layout]);

  const togglePerf = useCallback(() => {
    setPerfMode((p) => {
      const next = !p;
      try {
        window.localStorage.setItem('asha-rdp-perf', next ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }, []);

  const pickLayout = useCallback((choice: string) => {
    setLayoutChoice(choice);
    try {
      window.localStorage.setItem('asha-desktop-keys', choice === LAYOUT_LOCAL ? '0' : '1');
    } catch {
      /* storage unavailable */
    }
  }, []);

  const reconnect = useCallback(() => {
    setErrMsg('');
    setState('connecting');
    setAttempt((a) => a + 1);
  }, []);

  // The proxy dials from a record that runs out while nobody is connected — a
  // laptop asleep for an hour — and closes every dial without one. Reading the
  // connection puts it back, and renews an access token that lapsed meanwhile.
  // Not awaited: on a line that just changed it could hang, and dialling must not.
  const wakeSession = useCallback(() => {
    if (!isLive || !sessionId || watching) return;
    void getSessionConnection(sessionId).catch(() => undefined);
  }, [sessionId, watching]);
  const retryNow = useCallback(() => {
    wakeSession();
    reconnect();
  }, [wakeSession, reconnect]);

  // Reset the auto-reconnect and re-mint counters once we're solidly connected.
  useEffect(() => {
    if (state !== 'connected') return;
    setAutoAttempts(0);
    remintsRef.current = 0;
    pendingSignInRef.current = null;
  }, [state]);

  // Auto-reconnect. Fires on a clean mid-session drop ('disconnected') AND on a
  // transient error (connect-watchdog timeout under load, an unreadable gateway
  // answer, a failed tunnel open) — the cases that used to strand the user. A
  // hard, non-retryable error (authentication failure, unreachable host) is left
  // on its manual "Try again" so a real dead end never spins forever.
  //
  // There is no attempt cap any more: while the session is still RUNNING the
  // viewer keeps trying, because "always stable" means a long outage or a gateway
  // restart must heal on its own, not leave a dead button. The backoff is capped
  // in DELAY and carries ±25% jitter so fifty viewers coming back from one proxy
  // restart do not reconnect in lockstep. It pauses while offline/hidden (the
  // listeners above re-run this the moment that changes) and resets on 'connected'.
  const sessionStatus = session?.status;
  const terminalSession = Boolean(
    sessionStatus && ['ERROR', 'DESTROYED', 'TERMINATING', 'PAUSED'].includes(sessionStatus),
  );
  const recovering =
    (state === 'disconnected' || (state === 'error' && errorRetryableRef.current)) &&
    !leavingRef.current &&
    !terminalSession;
  useEffect(() => {
    if (!recovering) return;
    // Pause while the tab cannot make progress; the online/visibility listeners
    // flip these and re-run this effect the instant it can.
    if (!online || !pageVisible) return;
    // Now rather than when the timer fires, so the answer has the delay to arrive.
    wakeSession();
    const base = Math.min(1000 * 2 ** Math.min(autoAttempts, 4), RECONNECT_MAX_DELAY_MS);
    const delay = base * (0.75 + Math.random() * 0.5);
    const timer = setTimeout(() => {
      // Re-check on fire, not just on setup: the user may have pressed Back or
      // End during the backoff, and reconnecting here would rebuild the very
      // tunnel they just closed — the "End/Back only reloads the desktop" bug.
      // Likewise bail if the network dropped while the timer was pending.
      if (leavingRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      setAutoAttempts((a) => a + 1);
      reconnect();
    }, delay);
    return () => clearTimeout(timer);
  }, [recovering, autoAttempts, online, pageVisible, reconnect, wakeSession]);

  /** The sign-in form was answered: pass the credentials on to guacd. */
  const submitCredentials = useCallback(
    (account: string, password: string) => {
      const client = clientRef.current;
      if (!client || !requiredArgs) return;
      // Windows drops a logon left half-finished for 90 seconds, and the
      // connection FreeRDP 2 then dials on its own dies right after sign-in.
      // A form that waited too long is answered on a fresh connection instead.
      if (tunnelDownRef.current || signInIsStale(promptShownAtRef.current, Date.now())) {
        pendingSignInRef.current = { account, password };
        credentialPromptRef.current = false;
        setRequiredArgs(null);
        reconnect();
        return;
      }
      try {
        sendCredentials(client, requiredArgs, account, password);
      } catch {
        errorRetryableRef.current = false;
        credentialPromptRef.current = false;
        setRequiredArgs(null);
        setErrMsg(t('connect.state.errorDescription'));
        setState('error');
        return;
      }
      credentialPromptRef.current = false;
      setRequiredArgs(null);
      setState(connectedDuringPromptRef.current ? 'connected' : 'connecting');
      focusSinkRef.current?.();
    },
    [requiredArgs, reconnect, t],
  );

  // Connect watchdog: a 'connecting' state that never reaches 'connected' (the
  // remote RDP/NLA handshake is stuck) becomes a clear error rather than an
  // endless spinner. It does not run while the sign-in form waits for a person.
  useEffect(() => {
    if (state !== 'connecting') return;
    const timer = setTimeout(() => {
      // The handshake stalled — commonly transient under a reconnect storm or a
      // gateway restart, so this one IS auto-retried (with backoff) rather than
      // left as a dead end.
      errorRetryableRef.current = true;
      setErrMsg(
        'The remote desktop did not respond in time. Check that the server is reachable and its credentials are configured, then try again.',
      );
      setState('error');
    }, CONNECT_WATCHDOG_MS);
    return () => clearTimeout(timer);
  }, [state, attempt]);

  /** Send Ctrl+Alt+Del — essential for the Windows lock/login screen. */
  const sendCtrlAltDel = useCallback(() => {
    const c = clientRef.current;
    if (!c || monitor) return;
    try {
      c.sendKeyEvent(1, KEYSYM.CTRL);
      c.sendKeyEvent(1, KEYSYM.ALT);
      c.sendKeyEvent(1, KEYSYM.DEL);
      c.sendKeyEvent(0, KEYSYM.DEL);
      c.sendKeyEvent(0, KEYSYM.ALT);
      c.sendKeyEvent(0, KEYSYM.CTRL);
    } catch {
      /* tunnel not open — ignore */
    }
  }, [monitor]);

  /** Single keysym down/up for the on-screen key bar. */
  const pressKey = useCallback(
    (pressed: 0 | 1, keysym: number) => {
      if (monitor) return;
      const out = pressed
        ? keysRef.current.down(keysym, { asCharacter: asCharacterRef.current })
        : keysRef.current.up(keysym);
      try {
        clientRef.current?.sendKeyEvent(pressed, out);
      } catch {
        /* tunnel not open — ignore */
      }
    },
    [monitor],
  );
  const keyDown = useCallback((keysym: number) => pressKey(1, keysym), [pressKey]);
  const keyUp = useCallback((keysym: number) => pressKey(0, keysym), [pressKey]);

  const modifiers = useMemo(
    () => createStickyModifiers({ press: keyDown, release: keyUp, onChange: setHeldModifiers }),
    [keyDown, keyUp],
  );
  modifiersRef.current = modifiers;
  const keyBarOpen = kbOpen && connected && !monitor;
  // Whatever is still held has to come back up when the bar goes away — hiding
  // the keyboard or ending the session would otherwise leave Ctrl or Alt pressed
  // on the remote desktop, where every later keystroke becomes a shortcut.
  useEffect(() => {
    if (!keyBarOpen) return;
    return () => modifiers.releaseAll();
  }, [keyBarOpen, modifiers]);
  const tapBarKey = useCallback(
    (keysym: number) => {
      keyDown(keysym);
      keyUp(keysym);
      modifiers.keySent(keysym);
    },
    [keyDown, keyUp, modifiers],
  );

  const closeKeyboard = useCallback(() => {
    // Set the ref before the blur: the sink's blur handler refocuses on the next
    // tick unless it can see that the keyboard is meant to be closed.
    kbOpenRef.current = false;
    setKbOpen(false);
    sinkRef.current?.blur();
    if (fullscreenForKeyboardRef.current) {
      fullscreenForKeyboardRef.current = false;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    }
  }, []);
  closeKeyboardRef.current = closeKeyboard;

  /** Open or close the phone's keyboard. The focus() call has to happen inside
   *  the tap handler — mobile browsers ignore programmatic focus otherwise. */
  const toggleKeyboard = useCallback(() => {
    if (kbOpenRef.current) {
      closeKeyboard();
      return;
    }
    kbOpenRef.current = true;
    setKbOpen(true);
    sinkRef.current?.focus({ preventScroll: true });
    // Hanging over the desktop, the toolbar would cover what little is left of it.
    if (floating) dispatchMenu({ type: 'hide' });
    // Held sideways, a phone has no height left once the browser's own bars and
    // the keyboard have taken theirs. Fullscreen gives the desktop some back.
    const el = containerRef.current;
    if (document.fullscreenElement || !document.fullscreenEnabled || !el?.requestFullscreen) return;
    if (!window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches) return;
    fullscreenForKeyboardRef.current = true;
    void el.requestFullscreen().catch(() => {
      fullscreenForKeyboardRef.current = false;
    });
  }, [closeKeyboard, floating]);

  /** Back to "whole desktop visible" after pinching in. */
  const resetZoom = useCallback(() => {
    const fit = fitScaleRef.current?.();
    if (fit === undefined) return;
    userZoomedRef.current = false;
    setDisplayScaleRef.current?.(fit);
    setZoom(fit);
    screenRef.current?.scrollTo({ left: 0, top: 0 });
  }, []);

  /** Copy the local clipboard into the remote, then issue Ctrl+V to paste it. */
  const pasteToRemote = useCallback(async () => {
    const c = clientRef.current;
    if (!c || !sendClipboardRef.current || monitor) return;
    // An image on the clipboard goes first (the async Clipboard API exposes it as
    // a ClipboardItem). It issues its own Ctrl+V once guacd has the picture.
    try {
      for (const item of await navigator.clipboard.read()) {
        const mime = pickImageMime(item.types);
        if (!mime) continue;
        const blob = await item.getType(mime);
        if (imageTooLarge(blob.size)) {
          toast.error(t('connect.toasts.imageTooLarge', { mb: Math.round(MAX_CLIPBOARD_IMAGE_BYTES / (1024 * 1024)) }));
          return;
        }
        sendClipboardImageRef.current?.(blob, mime, {
          onDone: () => toast.success(t('connect.toasts.pastedImage')),
          onError: () => toast.error(t('connect.toasts.imageFailed')),
        });
        return;
      }
    } catch {
      // read() unavailable or blocked (no image, or no permission) — fall back to text.
    }
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      toast.error(t('connect.toasts.clipboardBlockedBrowser'));
      return;
    }
    if (!text) return;
    sendClipboardRef.current(text);
    // Give guacd a beat to apply the clipboard before pasting into the focused app.
    setTimeout(() => {
      try {
        c.sendKeyEvent(1, KEYSYM.CTRL);
        c.sendKeyEvent(1, KEYSYM.V);
        c.sendKeyEvent(0, KEYSYM.V);
        c.sendKeyEvent(0, KEYSYM.CTRL);
      } catch {
        /* tunnel not open — ignore */
      }
    }, 80);
    toast.success(t('connect.toasts.pasted'));
  }, [monitor, t]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else if (typeof el.requestFullscreen === 'function') void enterFullscreen(el).catch(() => {});
  }, []);

  // Turning a phone sideways takes the desktop fullscreen, turning it back ends
  // that. Where the browser has no fullscreen, folding the toolbar away is what
  // height there is to gain.
  const streamingRef = useRef(false);
  streamingRef.current = state === 'connecting' || state === 'connected';
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    let folded = false;
    return attachPhoneTurn({
      root,
      ready: () => streamingRef.current,
      leave: () => void document.exitFullscreen().catch(() => {}),
      onRefused: () => {
        folded = true;
        dispatchMenu({ type: 'hide' });
      },
      onUpright: () => {
        if (folded) dispatchMenu({ type: 'pin' });
        folded = false;
      },
    });
  }, []);

  // Fullscreen is read from the browser, never from our own button: Esc, the
  // browser's exit control and Android's back gesture all leave it without
  // asking us, and a refused request must not hide a toolbar for nothing.
  // Entering folds the toolbar away so the whole screen is desktop; leaving
  // brings it back, whatever happened to it in between.
  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled) && typeof containerRef.current?.requestFullscreen === 'function');
    const sync = () => {
      const on = document.fullscreenElement != null && document.fullscreenElement === containerRef.current;
      dispatchMenu({ type: 'fullscreen', on });
      setResMenuOpen(false);
      if (on) setPanelOpen(false);
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  // While a press that began on the desktop is held, the pull-tab lets the
  // pointer through (see MenuHandle). Over the tab the canvas would see a
  // mouseout, on which Guacamole releases every button — dropping the drag.
  // An attribute rather than state: no re-render of this page on every click.
  useEffect(() => {
    const root = containerRef.current;
    const screen = screenRef.current;
    if (!root || !screen) return;
    const press = () => root.setAttribute('data-pressing', '');
    const release = () => root.removeAttribute('data-pressing');
    screen.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      screen.removeEventListener('pointerdown', press);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      release();
    };
  }, []);
  const showMenu = useCallback(() => dispatchMenu({ type: 'show' }), []);
  const pinMenu = useCallback(() => dispatchMenu({ type: 'pin' }), []);
  const hideMenu = useCallback(() => {
    dispatchMenu({ type: 'hide' });
    setResMenuOpen(false);
    setPanelOpen(false);
  }, []);

  // Snapshot the live desktop so the "My Sessions" switcher shows a real preview.
  const captureThumb = useCallback(() => {
    // Never persist someone else's desktop to this machine. These thumbnails go
    // to localStorage and surface as previews in the admin's own switcher, so
    // they outlive the observation and the audit trail that covers it.
    if (watching) return;
    const dataUrl = captureCanvasThumb(screenRef.current);
    if (dataUrl) useThumbnails.getState().setThumb(kasmId, { dataUrl, capturedAt: new Date().toISOString() });
  }, [kasmId, watching]);

  // Refresh the preview every so often while the desktop is live.
  useEffect(() => {
    if (state !== 'connected') return;
    const id = setInterval(() => {
      try {
        captureThumb(); // best-effort: a failed preview must never surface as an uncaught error
      } catch {
        /* preview is disposable */
      }
    }, 12_000);
    return () => clearInterval(id);
  }, [state, captureThumb]);

  // Leave the viewer and go back where the session was launched from. A back
  // arrow that always pushed '/' dumped an admin — who launched from the
  // workstation or the monitor wall — onto the plain end-user launcher instead
  // of the page they came from. So it steps back through history when there is
  // an in-app page to return to, and only falls back to a home when there isn't
  // (a direct link or a fresh tab): the workstation for anyone with admin
  // access, the launcher for a plain user. Falling back also covers the case
  // history.back() cannot leave — a reload or a redirect that replaced this
  // entry — so the arrow is never the dead button it used to be. The session
  // keeps running either way, so the user can jump back into it.
  const homeHref = canAccessAdmin(user?.permissions, user?.isSystemAdmin ?? false) ? '/workstation' : '/';
  const disconnect = useCallback(() => {
    leavingRef.current = true; // before disconnect(): suppress the auto-reconnect
    try {
      captureThumb(); // keep a fresh preview for the switcher (best-effort)
    } catch {
      /* thumbnail capture must never block leaving the viewer */
    }
    try {
      clientRef.current?.disconnect();
    } catch {
      /* already closed */
    }
    const here = window.location.pathname;
    if (window.history.length > 1) {
      router.back();
      // back() cannot leave after a direct open, a reload, or a redirect that
      // replaced this entry. If we are still on the viewer a beat later, go home
      // so the arrow is guaranteed to take the user somewhere.
      window.setTimeout(() => {
        if (window.location.pathname === here) router.replace(homeHref);
      }, 250);
    } else {
      router.push(homeHref);
    }
  }, [router, captureThumb, homeHref]);
  // End = actually terminate the session server-side, then return. AWAITS the
  // DELETE (rather than fire-and-forget before an immediate unmount, which could
  // drop the request) and surfaces a failure as a toast instead of silently
  // doing nothing — the old path swallowed errors, so a 403 (a normal user only
  // has SESSION_TERMINATE_OWN; the endpoint used to demand _ANY) looked like a
  // dead button while the desktop kept running. Navigation always happens.
  const [ending, setEnding] = useState(false);
  const endSession = useCallback(async () => {
    // Never from a viewer onto somebody else's desktop. An observer reading
    // "End" as "end the observation" was destroying the session a colleague was
    // working in; watching ends by leaving this view, never by killing it. The
    // API cannot tell the two apart — the watch token never reaches it and an
    // Operator holds SESSION_OBSERVE and SESSION_TERMINATE_ANY together — so
    // this guard is the one that counts. Every call site is covered here.
    if (watching) return;
    // The confirmation is portaled to <body>, and element fullscreen paints
    // nothing outside the viewer: asked from fullscreen, it would wait unseen.
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    // Confirm BEFORE touching the client: ending is destructive and unrecoverable
    // (Back, right next to it, leaves the desktop running), so a mis-click must
    // cost nothing.
    if (
      !(await confirm({
        title: t('confirmEnd.title'),
        description: t('confirmEnd.description', { name: workspaceName }),
        confirmLabel: t('confirmEnd.confirm'),
      }))
    )
      return;
    // Resolve the id BEFORE anything is torn down. The old code guarded the
    // DELETE with `if (session?.id)` and navigated regardless, so whenever the
    // session lists hadn't resolved this kasmId yet, End quietly did nothing —
    // the user was returned to the workstation convinced they had ended a
    // desktop that in fact kept running (and kept consuming their budget).
    const plan = planSessionExit({ live: isLive, sessionId: session?.id });
    if (plan.action === 'unresolved') {
      toast.error(t('confirmEnd.error'), { description: t('confirmEnd.errorUnresolved') });
      return;
    }

    leavingRef.current = true; // suppress the auto-reconnect for whatever follows
    if (plan.action === 'terminate') {
      // Terminate FIRST, disconnect after it succeeds: a failed DELETE then
      // leaves the user with a live, usable desktop instead of a dead canvas
      // they have to reconnect by hand.
      setEnding(true);
      try {
        await terminateSession(plan.sessionId);
      } catch (e) {
        // Still here, so re-arm the auto-reconnect: the desktop is up and the
        // user may retry or keep working.
        leavingRef.current = false;
        setEnding(false);
        toast.error(t('confirmEnd.error'), {
          description: e instanceof ApiError ? e.message : t('confirmEnd.errorDescription'),
        });
        return; // stay in the viewer so the user sees the error and can retry
      }
    }
    try {
      clientRef.current?.disconnect();
    } catch {
      /* already closed */
    }
    router.push(homeHref);
  }, [router, session?.id, confirm, t, workspaceName, homeHref, watching]);

  // Download a full-resolution screenshot of the live desktop.
  const screenshot = useCallback(() => {
    const dataUrl = captureCanvasThumb(screenRef.current, 100000); // huge maxW → no downscale
    if (!dataUrl) {
      toast.error(t('connect.toasts.nothingToCapture'));
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${workspaceName.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'desktop'}-${Date.now()}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast.success(t('connect.toasts.screenshotSaved'));
  }, [workspaceName, t]);

  // Switch the remote resolution (reconnects). `null` = fit the window.
  const setResolution = useCallback((res: { w: number; h: number } | null) => {
    setResMenuOpen(false);
    setErrMsg('');
    setState('connecting');
    setResOverride(res);
  }, []);

  return (
    // `pointer-events-auto`: `pointer-events` inherits from <body>, and Radix
    // sets `body { pointer-events: none }` for an open modal — which it never
    // restores if that modal unmounts on a navigation instead of closing (e.g.
    // the launch dialog while it routes here), freezing the whole viewer (see
    // lib/z-layers.test). Forcing it back keeps toolbar, canvas and Back alive.
    <div
      ref={containerRef}
      style={touchChromeStyle(chrome)}
      className="asha-viewer on-dark pointer-events-auto fixed inset-0 z-viewer flex flex-col bg-anthracite-950 text-foreground"
    >
      {resMenuOpen && <div className="fixed inset-0 z-40" onClick={() => setResMenuOpen(false)} aria-hidden />}
      <header
        id="viewer-menu"
        inert={!menu.open}
        className={cn(
          'flex h-14 shrink-0 items-center gap-2 border-b border-border-subtle bg-[var(--surface-1)] pl-[max(0.5rem,var(--cutout-left,0px))] pr-[max(0.5rem,var(--cutout-right,0px))] transition-[translate,opacity,visibility] duration-200 ease-out-soft [zoom:var(--viewer-zoom)] motion-reduce:transition-[opacity,visibility] sm:pl-[max(0.75rem,var(--cutout-left,0px))] sm:pr-[max(0.75rem,var(--cutout-right,0px))]',
          // Out of the flow unless docked. Floating or folded away, the toolbar
          // must not take its 56 px out of the screen box: every change of that
          // box resizes the remote desktop.
          !docked && 'absolute inset-x-0 top-0 z-50 shadow-[var(--shadow-lifted)]',
          // Floating, it hangs from the top edge rather than spanning it, so on
          // a wide screen the remote's own top corners (a maximised window's
          // close button) stay within reach.
          hanging && 'mx-auto max-w-5xl rounded-b-xl border-x',
          !menu.open && 'pointer-events-none invisible -translate-y-full opacity-0 motion-reduce:translate-none',
        )}
      >
        <Button variant="ghost" size="icon-sm" onClick={disconnect} aria-label={t('connect.toolbar.backToWorkspaces')} className="shrink-0 rtl:rotate-180 pointer-coarse:[&_svg]:size-5">
          <ArrowLeft className="size-4" />
        </Button>
        {!tight && (
          <AppIcon
            name={workspaceName}
            dockerImage={ws?.dockerImage}
            category={ws?.category}
            iconUrl={ws?.iconUrl}
            rounded="rounded-lg"
            className="size-8 shrink-0"
          />
        )}
        {/* flex-1 + min-w-0 = basis 0: the title/description yield space to the
            toolbar and truncate, instead of a long workspace description sizing
            this block off its content and squeezing the controls. */}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            {/* An upright phone has room for the buttons or for this line. */}
            {!(narrow && (zoomed || !connected)) && <span className="truncate">{workspaceName}</span>}
            <StatusPill state={state} dotOnly={tight && connected} />
          </p>
          {!narrow && (
            <p className="truncate text-[11px] text-muted-foreground">
              {workspaceDescription || `Live · ${protocolLabel}`}
            </p>
          )}
        </div>
        {/* Shown alongside "Take control", not instead of it: hiding it from the
            admins who hold SESSION_CONTROL_ANY left the most powerful viewers
            with the fewest cues about whose desktop they are on. */}
        {monitor && (
          <span className="ms-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border border-info/40 bg-info/10 px-2.5 py-1 text-[11px] font-medium text-info">
            <Eye className="size-3.5" aria-hidden /> <span className={cn('sr-only', !narrow && 'sm:not-sr-only')}>{t('connect.toolbar.viewOnly')}</span>
          </span>
        )}
        {canTakeControl && (
          <Button
            size="sm"
            variant="secondary"
            className="ms-1 shrink-0"
            disabled={takingControl || !connected}
            onClick={() => void takeControl()}
            aria-label={t('connect.toolbar.takeControl')}
          >
            {takingControl ? <Loader2 className="size-3.5 animate-spin" /> : <MousePointer2 className="size-3.5" />}
            <span className={cn('hidden', !narrow && 'sm:inline')}>{t('connect.toolbar.takeControl')}</span>
          </Button>
        )}

        <div className="ms-auto flex items-center gap-0.5">
          {/* Touch-only controls: without them a phone cannot type at all, and a
              pinched-in desktop has no way back to "everything visible". */}
          {connected && !monitor && touch && (
            <ToolBtn
              icon={KeyboardIcon}
              label={t('connect.touch.keyboard')}
              active={kbOpen}
              onClick={toggleKeyboard}
            />
          )}
          {connected && touch && zoomed && (
            <ToolBtn icon={ZoomOut} label={t('connect.touch.resetZoom')} onClick={resetZoom} />
          )}
          {connected && !monitor && (
            <>
              <ToolBtn
                icon={ClipboardPaste}
                label={t('connect.toolbar.paste')}
                onClick={() => void pasteToRemote()}
                className={cn(narrow && 'hidden')}
              />
              <ToolBtn
                icon={Command}
                label={t('connect.toolbar.ctrlAltDel')}
                onClick={sendCtrlAltDel}
                className={cn(narrow && 'hidden')}
              />
            </>
          )}
          {/* Downloading a full-resolution still of someone else's desktop would
              leave the observation and the audit trail that covers it. */}
          {connected && !watching && (
            <ToolBtn
              icon={Camera}
              label={t('connect.toolbar.screenshot')}
              onClick={screenshot}
              className={cn(narrow && 'hidden')}
            />
          )}
          {/* Resolution and quality re-parametrise the connection, which a
              JOINED viewer cannot do: it would only drop the observer's own
              stream and burn a re-mint. */}
          {!watching && (
          <div className={cn('relative', narrow && 'hidden')}>
            <ToolBtn icon={Monitor} label={t('connect.toolbar.displayResolution')} active={resMenuOpen} onClick={() => setResMenuOpen((o) => !o)} />
            {resMenuOpen && (
              <div className="absolute end-0 top-10 z-50 w-44 overflow-hidden pointer-coarse:top-12 rounded-lg border border-border-subtle bg-anthracite-900/95 py-1 shadow-[var(--shadow-lifted)] backdrop-blur">
                <p className="px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('connect.toolbar.resolution')}</p>
                {RESOLUTIONS.map((r) => {
                  const isActive = r.w === 0 ? resOverride === null : resOverride?.w === r.w;
                  return (
                    <button
                      key={r.label}
                      onClick={() => setResolution(r.w === 0 ? null : { w: r.w, h: r.h })}
                      className={cn(
                        'flex w-full items-center gap-2 px-3 py-1.5 text-start text-xs transition-colors hover:bg-secondary pointer-coarse:min-h-11 pointer-coarse:text-sm',
                        isActive ? 'text-gold-300' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Monitor className="size-3.5" /> {r.w ? r.label : ux('fit')}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          )}
          {!watching && (
            <ToolBtn
              icon={Gauge}
              label={perfMode ? t('connect.toolbar.qualityPerformance') : t('connect.toolbar.qualityFull')}
              active={perfMode}
              onClick={togglePerf}
              className={cn(narrow && 'hidden')}
            />
          )}
          {canFullscreen && (
            <ToolBtn
              icon={menu.fullscreen ? Minimize2 : narrow ? RotateCwSquare : Maximize2}
              label={
                menu.fullscreen
                  ? t('connect.toolbar.exitFullscreen')
                  : narrow
                    ? t('menu.sideways')
                    : t('connect.toolbar.fullscreen')
              }
              onClick={toggleFullscreen}
            />
          )}
          {floating && !menu.fullscreen && (
            <ToolBtn icon={Pin} label={t('menu.pin')} onMouseDown={(e) => e.preventDefault()} onClick={pinMenu} />
          )}
          <ToolBtn
            id="viewer-menu-toggle"
            icon={PanelTopClose}
            label={t('menu.hide')}
            aria-controls="viewer-menu"
            aria-expanded
            // Keeps the paste sink focused, as the pull-tab does on the way back.
            onMouseDown={(e) => e.preventDefault()}
            onClick={hideMenu}
          />
          <ToolBtn
            icon={LayoutGrid}
            label={t('connect.toolbar.controlPanel')}
            active={panelOpen}
            onClick={() => setPanelOpen((o) => !o)}
            // The tab at the edge opens the same panel; here it costs the name.
            className={cn(narrow && 'hidden')}
          />
          {(state === 'disconnected' || state === 'error') && (
            <Button variant="outline" size="sm" onClick={retryNow} aria-label={t('connect.toolbar.reconnect')} className="order-first shrink-0" >
              <RefreshCw className="size-3.5" /> <span className={cn('hidden', !narrow && 'sm:inline')}>{t('connect.toolbar.reconnect')}</span>
            </Button>
          )}
          {/* Shutting the desktop down is the owner's action. Sitting next to
              Back in an observer's toolbar it read as "end the observation" and
              destroyed the session a colleague was working in. An admin who
              means it terminates deliberately from the session list. */}
          {!watching && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void endSession()}
              disabled={ending}
              aria-label={t('connect.toolbar.endSession')} title={t('connect.toolbar.endSession')}
              className="ms-1"
            >
              {ending ? <Loader2 className="size-3.5 animate-spin" /> : <Power className="size-3.5" />}{' '}
              <span className={cn('hidden', !narrow && 'sm:inline')}>
                {ending ? t('connect.toolbar.ending') : t('connect.toolbar.end')}
              </span>
            </Button>
          )}
        </div>
      </header>

      <main
        // Sideways, the camera sits in the picture: keep the desktop clear of it.
        className="relative flex-1 overflow-hidden bg-anthracite-950 pl-[var(--cutout-left,0px)] pr-[var(--cutout-right,0px)]"
        // A floating toolbar folds away again once the user goes back to the
        // desktop. Nothing is prevented: the press still reaches the remote.
        onPointerDown={floating ? hideMenu : undefined}
        {...drop.handlers}
      >
        <DropOverlay visible={drop.dragging} />
        {/* The consent prompt belongs to the person AT the desktop. An observer
            sits in the same realtime room and was being asked to answer it. */}
        {!watching && control?.state === 'requested' && (
          <ControlRequestDialog
            controllerName={control.controllerName}
            onAllow={() => answerControl(true)}
            onDeny={() => answerControl(false)}
          />
        )}
        {/* The guacd display canvas mounts here. `isolate` (+ relative z-0) gives
            this subtree its own stacking context: guacamole-common-js ships the
            default desktop layer canvas with z-index:-1, which would otherwise
            render BEHIND the opaque <main> background (bg-black) → black screen
            with only the cursor (a higher-z layer) visible. The grid centers the
            scaled remote display within the viewport.
            `place-content: safe center` rather than centred items: once a pinch
            makes the desktop larger than the viewport, plain centring would push
            the top-left corner out of reach of any scroll. `touch-none` hands
            every gesture to the touch layer instead of the browser's own
            pan/zoom, and `overscroll-contain` keeps a swipe from triggering
            pull-to-refresh mid-session.
            Always left to right, whatever the language: a picture has no reading
            direction, and laid out from the right a desktop larger than the
            viewport is scaled down to somewhere off its left edge. */}
        <div
          ref={screenRef}
          dir="ltr"
          className={cn(
            'relative isolate z-0 grid h-full w-full overflow-auto overscroll-contain [place-content:safe_center] [scrollbar-width:none] [&_canvas]:block [&::-webkit-scrollbar]:hidden',
            // Only claim the gestures where we actually handle them. In view-only
            // mode no touch layer is attached, so `touch-none` would just take
            // the browser's own panning away and leave nothing in its place.
            !monitor && 'touch-none',
          )}
        />
        {/* Off-screen, focusable paste target: makes Ctrl+V fire a permission-free
            `paste` event so the local clipboard reaches the remote desktop. On a
            phone it is also what the soft keyboard types into — it has to stay a
            real, focusable field, so it is hidden by opacity rather than by
            `display:none`, which would keep the keyboard from ever opening. */}
        <textarea
          ref={sinkRef}
          aria-hidden
          tabIndex={-1}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          inputMode="text"
          spellCheck={false}
          className="pointer-events-none fixed bottom-0 end-0 size-px resize-none border-0 p-0 opacity-0"
        />
        {state !== 'connected' && (
          <Overlay
            state={state}
            errMsg={errMsg}
            onRetry={retryNow}
            recovering={recovering}
            attempt={autoAttempts}
            offline={!online}
            requiredArgs={requiredArgs}
            onSubmitCredentials={submitCredentials}
            onCancelCredentials={disconnect}
          />
        )}
      </main>

      {keyBarOpen && (
        <TouchKeyBar
          held={heldModifiers}
          onModifier={modifiers.toggle}
          onKey={tapBarKey}
          onCtrlAltDel={() => {
            modifiers.releaseAll();
            sendCtrlAltDel();
          }}
          onHide={closeKeyboard}
          layout={cramped ? 'compact' : narrow ? 'rows' : 'row'}
        />
      )}

      <ControlPanel
        open={panelOpen}
        onOpen={() => setPanelOpen(true)}
        onClose={() => setPanelOpen(false)}
        connected={state === 'connected'}
        perfMode={perfMode}
        layout={layoutApplies && !watching ? layoutChoice : null}
        onPickLayout={pickLayout}
        onPaste={() => void pasteToRemote()}
        onCtrlAltDel={sendCtrlAltDel}
        fullscreen={menu.fullscreen}
        tab={menu.open}
        onFullscreen={canFullscreen ? toggleFullscreen : undefined}
        onTogglePerf={togglePerf}
        onReconnect={retryNow}
        onWorkspaces={() => router.push(homeHref)}
        onEndSession={watching ? undefined : () => void endSession()}
        files={
          hasDrive && !watching ? (
            <FileTransferSection
              canUpload={canUpload}
              canDownload={canDownload}
              transfers={files.transfers}
              onUpload={files.upload}
              onClear={files.clear}
            />
          ) : undefined
        }
      />

      {!menu.open && <MenuHandle onShow={showMenu} keepFocus viewOnly={monitor ? t('connect.toolbar.viewOnly') : undefined} />}

      {/* Overlaid, not stacked above the canvas. As a flex sibling the strip
          took its ~50 px out of the screen box below, and the remote is only
          refitted on a resize event — so the watched user lost the bottom of
          their desktop, taskbar included, for the whole observation.
          Last in the root on z-50, so nothing in the viewer paints over them:
          not the open control panel, not the pull-tab. Under the toolbar while
          it shows, at the top of the screen while it is folded away. */}
      {observed && (
        <ObservationNotice
          observed={observed}
          className={cn('absolute inset-x-0 z-50 [zoom:var(--viewer-zoom)]', menu.open ? 'top-14' : 'top-[env(safe-area-inset-top,0px)]')}
        />
      )}
      {/* Control sits above observation: a session can be both watched and
          controlled, and the stronger notice belongs on top. */}
      {control?.state === 'active' && (
        <SessionControlNotice
          controllerName={control.controllerName}
          since={control.since}
          onEnd={endControl}
          className={cn('absolute inset-x-0 z-50 [zoom:var(--viewer-zoom)]', menu.open ? 'top-14' : 'top-[env(safe-area-inset-top,0px)]')}
        />
      )}
    </div>
  );
}

/**
 * Kasm-style slide-out Control Panel for the remote-desktop viewer. A right-edge
 * tab opens a panel of controls that all act on the live guacamole client, so
 * every button works: clipboard paste, Ctrl+Alt+Del, fullscreen, streaming
 * quality (performance mode), keyboard layout, reconnect, back to workspaces,
 * and end session.
 */
function ControlPanel({
  open,
  onOpen,
  onClose,
  connected,
  perfMode,
  layout,
  onPickLayout,
  onPaste,
  onCtrlAltDel,
  fullscreen,
  tab,
  onFullscreen,
  onTogglePerf,
  onReconnect,
  onWorkspaces,
  onEndSession,
  files,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  connected: boolean;
  perfMode: boolean;
  /** The viewer holds fullscreen: the tile leads back out of it. */
  fullscreen: boolean;
  /** Show the edge tab. Not while the toolbar is folded away — then the whole
   *  screen is desktop, and the pull-tab is the one way back to the controls. */
  tab: boolean;
  /** The chosen layout, or null where the connection has none to announce. */
  layout: string | null;
  onPickLayout: (choice: string) => void;
  onPaste: () => void;
  onCtrlAltDel: () => void;
  /** Absent where the browser has no element fullscreen (iPhone). */
  onFullscreen?: () => void;
  onTogglePerf: () => void;
  onReconnect: () => void;
  onWorkspaces: () => void;
  /** Shut the desktop down. Absent while watching someone else's — deliberately
   *  named apart from the control notice's `onEnd`, which only releases a
   *  control grant; that collision is how a destructive End reached observers. */
  onEndSession?: () => void;
  /** Upload/download for a desktop with an ASHA drive. */
  files?: ReactNode;
}) {
  const t = useTranslations('viewer');
  return (
    <>
      {/* Collapsed right-edge tab, reachable whenever the toolbar is */}
      {!open && tab && (
        <button
          type="button"
          onClick={onOpen}
          aria-label={t('connect.panel.open')}
          className="absolute top-1/2 z-40 flex -translate-y-1/2 flex-col items-center gap-2 rounded-s-xl border border-e-0 border-border-subtle bg-[var(--surface-1)] px-2 py-3 [zoom:var(--viewer-zoom)] ltr:right-[var(--cutout-right,0px)] rtl:left-[var(--cutout-left,0px)] text-muted-foreground shadow-[var(--shadow-lifted)] transition-colors hover:text-foreground ring-gold-focus"
        >
          <LayoutGrid className="size-4 text-gold-300" />
          <span className="rotate-180 text-[10px] font-medium uppercase tracking-wider [writing-mode:vertical-rl]">
            {t('connect.toolbar.controlPanel')}
          </span>
        </button>
      )}

      {/* Slide-out panel */}
      <aside
        aria-hidden={!open}
        inert={!open}
        className={cn(
          'absolute end-0 top-0 z-50 flex h-full max-w-[85%] flex-col border-s [zoom:var(--viewer-zoom)] border-border-subtle ltr:w-[calc(300px+var(--cutout-right,0px))] ltr:pr-[var(--cutout-right,0px)] rtl:w-[calc(300px+var(--cutout-left,0px))] rtl:pl-[var(--cutout-left,0px)] bg-[var(--surface-1)] transition-transform duration-300 ease-out',
          open ? 'translate-x-0 shadow-[var(--shadow-lifted)]' : 'translate-x-full rtl:-translate-x-full',
        )}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle px-4">
          <span className="font-display text-base font-semibold">{t('connect.toolbar.controlPanel')}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('connect.panel.close')}
            className="inline-flex items-center justify-center rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground ring-gold-focus pointer-coarse:-me-3 pointer-coarse:size-11"
          >
            <X className="size-4 pointer-coarse:size-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <div className="grid grid-cols-3 gap-2">
            <QuickTile icon={ClipboardPaste} label={t('connect.panel.paste')} onClick={onPaste} disabled={!connected} />
            <QuickTile icon={Command} label={t('connect.panel.ctrlAltDel')} onClick={onCtrlAltDel} disabled={!connected} />
            {onFullscreen && (
              <QuickTile
                icon={fullscreen ? Minimize2 : Maximize2}
                label={fullscreen ? t('connect.panel.exitFullscreen') : t('connect.panel.fullscreen')}
                onClick={onFullscreen}
              />
            )}
          </div>

          <div className="mt-3 space-y-1.5">
            <PanelRow
              icon={Gauge}
              title={t('connect.panel.qualityTitle')}
              subtitle={perfMode ? t('connect.panel.qualityPerformanceOn') : t('connect.panel.qualityFull')}
              onClick={onTogglePerf}
              toggle={perfMode}
            />
            {layout !== null && <LayoutPicker choice={layout} onPick={onPickLayout} />}
            <PanelRow icon={RefreshCw} title={t('connect.panel.reconnectTitle')} subtitle={t('connect.panel.reconnectSubtitle')} onClick={onReconnect} />
            <PanelRow icon={LayoutGrid} title={t('connect.panel.workspacesTitle')} subtitle={t('connect.panel.workspacesSubtitle')} onClick={onWorkspaces} />
            {onEndSession && (
              <PanelRow
                icon={Power}
                title={t('connect.panel.endTitle')}
                subtitle={t('connect.panel.endSubtitle')}
                onClick={onEndSession}
                destructive
              />
            )}
          </div>
          {files}
        </div>
      </aside>
    </>
  );
}

/**
 * How typing reaches the desktop. By default it types what the local keyboard
 * types. The rest is for whoever switches the input language inside the desktop,
 * or uses a program that only listens to keys: the desktop's own layout, as its
 * server record has it or corrected here for this session.
 */
function LayoutPicker({ choice, onPick }: { choice: string; onPick: (choice: string) => void }) {
  const t = useTranslations('viewer');
  // The layout names live in `common`, next to the other shared value maps: the
  // servers admin page names the same 18 layouts when setting them per host.
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const name = (layout: RemoteLayout) => tc(`keyboardLayouts.${layout}`);
  const subtitle = isRemoteLayout(choice)
    ? t('connect.layout.chosen', { layout: name(choice) })
    : choice === LAYOUT_LOCAL
      ? t('connect.layout.local')
      : t('connect.layout.inherit');

  return (
    <div>
      <PanelRow
        icon={KeyboardIcon}
        title={t('connect.layout.title')}
        subtitle={subtitle}
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <div className="mt-1.5 overflow-hidden rounded-lg border border-border-subtle bg-[var(--surface-2)]">
          {/* Said before the choice, not after it: what this describes is the far
              end, and the desktop rebuilding itself is otherwise a blink with no
              explanation. */}
          <p className="px-3 pb-1 pt-2 text-[10px] leading-snug text-muted-foreground">{t('connect.layout.hint')}</p>
          <div className="max-h-56 overflow-y-auto pb-1">
            {LAYOUT_CHOICES.map((option) => {
              const active = option === choice;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (!active) onPick(option);
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-1.5 text-start text-xs transition-colors hover:bg-secondary pointer-coarse:min-h-11 pointer-coarse:text-sm',
                    active ? 'text-gold-300' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Check className={cn('size-3.5 shrink-0', !active && 'opacity-0')} />
                  {option === LAYOUT_LOCAL
                    ? t('connect.layout.local')
                    : option === LAYOUT_INHERIT
                      ? t('connect.layout.inherit')
                      : name(option)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function QuickTile({
  icon: Icon,
  label,
  onClick,
  disabled = false,
}: {
  icon: typeof ClipboardPaste;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex flex-col items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-[var(--surface-2)] px-2 py-3 text-center transition-colors ring-gold-focus',
        disabled ? 'cursor-not-allowed opacity-40' : 'hover:border-gold-500/40 hover:text-foreground',
      )}
    >
      <Icon className="size-5 text-gold-300" />
      <span className="text-[10px] font-medium leading-tight pointer-coarse:text-xs">{label}</span>
    </button>
  );
}

function PanelRow({
  icon: Icon,
  title,
  subtitle,
  onClick,
  toggle,
  destructive = false,
}: {
  icon: typeof ClipboardPaste;
  title: string;
  subtitle: string;
  onClick: () => void;
  toggle?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg border border-border-subtle bg-[var(--surface-2)] px-3 py-2.5 text-start transition-colors ring-gold-focus',
        destructive ? 'hover:border-destructive/50' : 'hover:border-gold-500/40',
      )}
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-md',
          destructive ? 'bg-destructive/15 text-destructive' : 'bg-gold-500/10 text-gold-300',
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>
      </span>
      {toggle !== undefined && (
        <span className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', toggle ? 'bg-gold-500' : 'bg-secondary')}>
          <span
            className={cn(
              'absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform',
              toggle ? 'translate-x-[18px]' : 'translate-x-0.5',
            )}
          />
        </span>
      )}
    </button>
  );
}

function StatusPill({ state, dotOnly = false }: { state: ViewState; dotOnly?: boolean }) {
  const ux = useAudit();
  const map: Record<ViewState, { label: string; dot: string; text: string }> = {
    connecting: { label: ux('remoteConnecting'), dot: 'bg-gold-400 animate-pulse', text: 'text-gold-300' },
    credentials: { label: ux('remoteCredentials'), dot: 'bg-gold-400', text: 'text-gold-300' },
    connected: { label: ux('remoteConnected'), dot: 'bg-emerald-400', text: 'text-emerald-300' },
    disconnected: { label: ux('remoteDisconnected'), dot: 'bg-muted-foreground', text: 'text-muted-foreground' },
    error: { label: ux('remoteError'), dot: 'bg-destructive', text: 'text-destructive' },
  };
  const s = map[state];
  if (dotOnly) {
    return (
      <span role="status" title={s.label} className="inline-flex shrink-0 items-center">
        <span className={`size-2 rounded-full ${s.dot}`} />
        <span className="sr-only">{s.label}</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border-subtle px-2.5 py-1 text-xs font-medium ${s.text}`}
    >
      <span className={`size-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

function Overlay({
  state,
  errMsg,
  onRetry,
  recovering,
  attempt,
  offline,
  requiredArgs,
  onSubmitCredentials,
  onCancelCredentials,
}: {
  state: ViewState;
  errMsg: string;
  onRetry: () => void;
  /** Asha is auto-reconnecting a dropped stream — show the live "reconnecting"
   *  card (or the offline one) rather than the static "Disconnected" dead end. */
  recovering: boolean;
  attempt: number;
  offline: boolean;
  requiredArgs: string[] | null;
  onSubmitCredentials: (account: string, password: string) => void;
  onCancelCredentials: () => void;
}) {
  const t = useTranslations('viewer');
  if (state === 'credentials' && requiredArgs) {
    return (
      <div className="absolute inset-0 grid place-items-center bg-anthracite-950/80 backdrop-blur-sm">
        <CredentialPrompt
          requiredArgs={requiredArgs}
          onSubmit={onSubmitCredentials}
          onCancel={onCancelCredentials}
        />
      </div>
    );
  }
  // Auto-recovery in progress: a live, honest "coming back" card. Offline shows a
  // calmer "waiting for your network" variant, since there is nothing to retry
  // until the connection returns — it reconnects on its own the moment it does.
  if (recovering) {
    return (
      <div className="absolute inset-0 grid place-items-center bg-anthracite-950/80 backdrop-blur-sm">
        <div role="status" className="connection-state flex max-w-sm flex-col items-center gap-4 px-6 text-center [zoom:var(--viewer-zoom)]">
          <span className="flex size-14 items-center justify-center rounded-2xl border border-gold-500/30 bg-gold-500/10 text-gold-300">
            {offline ? <Wifi className="size-6" /> : <Loader2 className="size-6 animate-spin" />}
          </span>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-medium">
              {offline ? t('connect.state.offlineTitle') : t('connect.state.reconnectingTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {offline ? t('connect.state.offlineDescription') : t('connect.state.reconnectingDescription')}
            </p>
            {!offline && attempt > 0 && (
              <p className="text-xs text-muted-foreground/80">
                {t('connect.state.reconnectingAttempt', { n: attempt })}
              </p>
            )}
          </div>
          {!offline && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw className="size-3.5" />
              {t('connect.state.reconnectNow')}
            </Button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="absolute inset-0 grid place-items-center bg-anthracite-950/80 backdrop-blur-sm">
      <div role="status" className="connection-state flex max-w-sm flex-col items-center gap-4 px-6 text-center [zoom:var(--viewer-zoom)]">
        {state === 'connecting' && (
          <>
            <span className="flex size-14 items-center justify-center rounded-2xl border border-gold-500/30 bg-gold-500/10 text-gold-300">
              <Loader2 className="size-6 animate-spin" />
            </span>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-medium">{t('connect.state.connectingTitle')}</h2>
              <p className="text-sm text-muted-foreground">{t('connect.state.connectingDescription')}</p>
            </div>
          </>
        )}
        {state === 'disconnected' && (
          <>
            <span className="flex size-14 items-center justify-center rounded-2xl border border-border-subtle bg-secondary text-muted-foreground">
              <Wifi className="size-6" />
            </span>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-medium">{t('connect.state.endedTitle')}</h2>
              <p className="text-sm text-muted-foreground">{t('connect.state.endedDescription')}</p>
            </div>
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw className="size-3.5" />
              {t('connect.toolbar.reconnect')}
            </Button>
          </>
        )}
        {state === 'error' && (
          <>
            <span className="flex size-14 items-center justify-center rounded-2xl border border-[rgba(240,97,109,0.3)] bg-destructive/10 text-destructive">
              <MonitorX className="size-6" />
            </span>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-medium">{t('connect.state.errorTitle')}</h2>
              <p className="text-sm text-muted-foreground">{errMsg || t('connect.state.errorDescription')}</p>
            </div>
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw className="size-3.5" />
              {t('connect.state.tryAgain')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
