'use client';

import {useQueryNotice} from '@/components/audit-ui';
import type { WsServerEvent } from '@asha/events';
import { AppWindow, Eye, Lock, MousePointer2, Radio, ScanEye } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/composite/empty-state';
import { Monogram } from '@/components/composite/monogram';
import { PageHeader } from '@/components/composite/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { SessionStatusPill } from '@/components/ui/status-pill';
import { useAuth } from '@/lib/api/auth-context';
import { startSessionControl } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';
import { useObservations, useSessions, useStartObservation, useStopObservation } from '@/lib/hooks';
import { canAccessRoute } from '@/lib/nav';
import { DEFAULT_OBSERVE_INTERVAL, OBSERVE_INTERVALS, OBSERVE_RENEW_MS, OBSERVE_THUMB_WIDTH, degradedReason, formatAppClass, mergeObservation, observableSessions, resolveTilePreview, watchRoute, type ObservationCapability, type ObservationSample, type ObserveInterval } from '@/lib/observation';
import { createObservationWindows, createWindowId } from '@/lib/observation-windows';
import { useRealtimeEvents } from '@/lib/realtime';
import { usageView } from '@/lib/session-usage';
import type { SessionRow, SessionStatus } from '@/lib/types';
import { cn, formatDuration } from '@/lib/utils';

const STATUS_FILTERS: Array<SessionStatus | 'ALL'> = ['ALL', 'RUNNING', 'DEGRADED'];

/** One refused window — org policy, or a session that ended a moment ago — must
 *  not take the rest of the wall down with it; the tile explains itself. */
const ignoreWindowError = (): void => {};

/**
 * The live wall: one tile per running desktop, answering "who is doing what
 * right now" without opening any of them.
 *
 * Capture stays off on entry. After the operator chooses an interval, the page
 * renews an observation window per visible tile; it closes every one of them on
 * unmount and whenever the tab goes to the background, and the people being
 * watched are told on their own screens for as long as it runs.
 */
export default function SessionMonitorPage() {
  const queryNotice=useQueryNotice(['sessions']);
  const t = useTranslations('sessions.monitor');
  const tc = useTranslations('common');
  const router = useRouter();
  const { user } = useAuth();
  const sessions = useSessions();
  const polled = useObservations();
  const startObservation = useStartObservation();
  const stopObservation = useStopObservation();

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SessionStatus | 'ALL'>('ALL');
  const [restored,setRestored]=useState(false);
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    setQuery(params.get('q')??'');
    const active=params.get('status');
    if(active==='RUNNING'||active==='DEGRADED')setStatus(active);
    setRestored(true);
  },[]);
  useEffect(()=>{
    if(!restored) return;
    const params=new URLSearchParams();
    if(query)params.set('q',query); if(status!=='ALL')params.set('status',status);
    const suffix=params.size?'?'+params:'';
    window.history.replaceState(null,'',location.pathname+suffix);
    try {sessionStorage.setItem('asha.monitor.query',suffix)} catch { /* private browsing */ }
  },[query,status,restored]);
  const [intervalMs, setIntervalMs] = useState<ObserveInterval>(0);
  const [backgrounded, setBackgrounded] = useState(false);
  const [streamed, setStreamed] = useState<Record<string, ObservationSample>>({});
  // What the API answered per session about capturing it. The tile used to work
  // this out from the protocol label, which is wrong for a container reached
  // over guacd: it carries the RDP label and the agent captures it anyway.
  const [capability, setCapability] = useState<Record<string, ObservationCapability>>({});

  // Nothing is captured while the tab is hidden: an admin who switched away is
  // not watching, and capture that outlives attention is the thing this feature
  // must never do.
  useEffect(() => {
    const sync = () => setBackgrounded(document.visibilityState === 'hidden');
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  const capturing = restored && intervalMs > 0 && !backgrounded;

  // The wall opens its windows with SESSION_OBSERVE but draws its tiles from
  // the session list, which is SESSION_VIEW_ANY. Someone holding only the first
  // gets an empty list, and "no desktop is running" would blame the fleet for a
  // permission they are missing.
  const mayList =
    !isLive || !user || canAccessRoute('/sessions/monitor', user.permissions, user.isSystemAdmin);
  // Taking control is a bigger power than watching, so it has its own permission
  // (SESSION_CONTROL_ANY) and its own button — shown only to an admin who holds
  // it, and only on desktops that can actually be joined read-write.
  const canControl = Boolean(user?.isSystemAdmin || user?.permissions?.includes('SESSION_CONTROL_ANY'));

  const live = useMemo(() => observableSessions(sessions), [sessions]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return live.filter((s) => {
      if (status !== 'ALL' && s.status !== status) return false;
      if (!q) return true;
      return (
        s.user.name.toLowerCase().includes(q) ||
        s.user.email.toLowerCase().includes(q) ||
        s.workspaceName.toLowerCase().includes(q) ||
        s.zone.toLowerCase().includes(q) ||
        s.agent.toLowerCase().includes(q)
      );
    }).sort((a,b)=>Number(b.status==='DEGRADED')-Number(a.status==='DEGRADED'));
  }, [live, query, status]);

  // Which windows are open, and which have been passed on to a viewer. Kept so
  // a change to the search box only opens what joined the wall and closes what
  // left it — tearing every window down and rebuilding it on each keystroke
  // would write an audit pair per session per character typed.
  const openWindows = useRef(createObservationWindows());
  const stopRef = useRef(stopObservation);
  stopRef.current = stopObservation;

  // Every answer carries whether this session can be captured; keeping it is
  // what lets the tile say so instead of deciding for itself.
  const recordCapability = useCallback((sessionId: string, win: { thumbnails: boolean; reason?: string }) => {
    setCapability((current) => {
      const prev = current[sessionId];
      if (prev && prev.thumbnails === win.thumbnails && prev.reason === win.reason) return current;
      return { ...current, [sessionId]: { thumbnails: win.thumbnails, ...(win.reason ? { reason: win.reason } : {}) } };
    });
  }, []);

  /**
   * Mint the watch token at the moment of the click, not when the tile opened:
   * it lives 120 s, and an admin who scrolls the wall for a while would
   * otherwise arrive at the desktop with an expired one and be refused. Doing
   * it here also puts the audit entry where the watching actually starts.
   */
  const watchLive = useCallback(
    async (sessionId: string) => {
      try {
        // Opened under the VIEWER's hold, not the wall's: this page unmounts on
        // the push, and the window the viewer renews has to be one the wall's
        // own cleanup cannot release.
        const viewerWindow = createWindowId('view');
        const win = await startObservation(
          sessionId,
          { intervalMs: intervalMs || DEFAULT_OBSERVE_INTERVAL, thumbWidth: OBSERVE_THUMB_WIDTH },
          viewerWindow,
        );
        // The API refuses a way in for a session nothing can watch — a terminal
        // with no second seat, a WebRTC desktop with no shared view, a container
        // no agent is reporting for. Say which, rather than navigating nowhere.
        const route = watchRoute(win, sessionId, viewerWindow);
        if (!route) {
          toast.error(t(`watchUnavailable.${win.watchReason ?? 'unknown'}`));
          return;
        }
        // The tile's own hold lapses on its own once this page is gone, but a
        // stop racing the viewer's first renewal would delete a record the
        // viewer is about to re-create — a blink of the watched person's notice
        // at the moment full-screen watching begins.
        openWindows.current.handOff(sessionId);
        router.push(route);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('watchFailed'));
      }
    },
    [startObservation, intervalMs, router, t],
  );

  // Take control of a desktop for support. In approve mode the API only posts
  // the request and the user is asked; the desktop opens once the `granted`
  // event lands (handled in onEvent). In notify mode it comes back active with
  // the route to open now.
  const takeControl = useCallback(
    async (sessionId: string) => {
      try {
        const res = await startSessionControl(sessionId);
        // `assist=1` marks the controller's own tab: it sends input (not a
        // view-only monitor stream) and releases the grant when it closes.
        if (res.state === 'active' && res.watchUrl) router.push(`${res.watchUrl}&assist=1`);
        else if (res.state === 'requested') toast.info(t('control.requested'));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('control.failed'));
      }
    },
    [router, t],
  );

  // Only the tiles actually on screen are observed. Joined into a string so the
  // effects below re-run when the set changes, not on every list rebuild.
  const watchKey = useMemo(() => filtered.map((s) => s.id).join(','), [filtered]);
  const watched = useMemo(
    () => (capturing && watchKey ? watchKey.split(',') : []),
    [capturing, watchKey],
  );

  useEffect(() => {
    const held = openWindows.current;
    const { open, close } = held.sync(watched);
    for (const id of close) void stopRef.current(id, held.id).catch(ignoreWindowError);
    for (const id of open) {
      void startObservation(id, { intervalMs, thumbWidth: OBSERVE_THUMB_WIDTH }, held.id)
        .then((win) => recordCapability(id, win))
        .catch(ignoreWindowError);
    }
  }, [watched, intervalMs, startObservation, recordCapability]);

  useEffect(() => {
    if (!capturing) return;
    // The agent gives up 60s after the last request it saw, so windows are
    // renewed well inside that rather than once per captured frame — at the 3s
    // cadence that would be one POST per tile per frame for no added safety.
    const timer = window.setInterval(() => {
      const held = openWindows.current;
      for (const id of held.renew()) {
        void startObservation(id, { intervalMs, thumbWidth: OBSERVE_THUMB_WIDTH }, held.id)
          .then((win) => recordCapability(id, win))
          .catch(ignoreWindowError);
      }
    }, OBSERVE_RENEW_MS);
    return () => window.clearInterval(timer);
  }, [capturing, intervalMs, startObservation, recordCapability]);

  // Leaving the page must never leave capture running. A hard close the browser
  // gives us no chance to react to is covered by the agent's dead-man switch.
  useEffect(() => {
    const held = openWindows.current;
    return () => {
      for (const id of held.release()) void stopRef.current(id, held.id).catch(ignoreWindowError);
    };
  }, []);

  // The socket is the fast path; the 8s poll behind `useObservations` keeps the
  // wall filled when it cannot connect.
  const onEvent = useCallback(
    (event: WsServerEvent) => {
      if (event.type === 'session.observation') {
        setStreamed((current) => mergeObservation(current, event.payload));
        return;
      }
      // The outcome of a control request the admin made (approve mode): the user
      // allowed it (open the desktop now) or refused it. These reach this admin's
      // own observer room and nobody else's.
      if (event.type === 'session.control') {
        if (event.payload.state === 'granted' && event.payload.watchUrl) router.push(`${event.payload.watchUrl}&assist=1`);
        else if (event.payload.state === 'denied') toast.error(t('control.denied'));
      }
    },
    [router, t],
  );
  const realtime = useRealtimeEvents(onEvent);

  const samples = useMemo(() => {
    let merged: Record<string, ObservationSample> = {};
    for (const sample of polled) merged = mergeObservation(merged, sample);
    for (const sample of Object.values(streamed)) merged = mergeObservation(merged, sample);
    return merged;
  }, [polled, streamed]);

  const notice = backgrounded
    ? t('notice.hidden')
    : intervalMs === 0
      ? t('notice.off')
      : t('notice.observing', { count: watched.length, seconds: intervalMs / 1000 });

  if(queryNotice)return queryNotice;
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Badge variant="gold" className="tnum">
            {t('sessionCount', { count: filtered.length })}
          </Badge>
        }
      />

      <div className="monitor-controls z-20 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 lg:sticky lg:top-0">
        <Input
          aria-label={t('searchPlaceholder')}
          placeholder={t('searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="lg:max-w-sm"
        />
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setStatus(f)}
              aria-pressed={status === f}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors ring-gold-focus',
                status === f
                  ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                  : 'border-border-subtle text-muted-foreground hover:text-foreground',
              )}
            >
              {f === 'ALL' ? tc('labels.all') : tc(`sessionStatus.${f}`)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 lg:ms-auto">
          <span className="text-xs text-muted-foreground">{capturing ? t('sessionCount',{count:filtered.length})+' · ' : ''}{t('interval.label')}</span>
          {OBSERVE_INTERVALS.map((ms) => (
            <button
              key={ms}
              onClick={() => setIntervalMs(ms)}
              aria-pressed={intervalMs === ms}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium tnum transition-colors ring-gold-focus',
                intervalMs === ms
                  ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                  : 'border-border-subtle text-muted-foreground hover:text-foreground',
              )}
            >
              {ms === 0 ? t('interval.off') : t('interval.seconds', { seconds: ms / 1000 })}
            </button>
          ))}
        </div>
      </div>

      {/* The one place the admin can read what this page is doing on their
          behalf. Quiet, but never absent — a wall that hides its own capture
          state invites exactly the misuse the notice to the user guards against. */}
      <div role="status" data-capturing={capturing} className="monitor-notice flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-[var(--surface-2)] px-4 py-3 text-sm">
        <span
          className={cn(
            'inline-flex items-center gap-2 font-medium',
            capturing ? 'text-gold-300' : 'text-muted-foreground',
          )}
        >
          <ScanEye className={cn('size-3.5', capturing && 'animate-pulse-ring')} />
          {notice}
        </span>
        <span className="inline-flex items-center gap-1.5 text-muted-foreground ms-auto">
          <Radio className={cn('size-3.5', realtime === 'open' ? 'text-success' : 'text-muted-foreground')} />
          {realtime === 'open' ? t('realtime.open') : t('realtime.polling')}
        </span>
      </div>

      {filtered.length === 0 ? (
        <Card elevation={1}>
          {mayList ? (
            <EmptyState
              icon={AppWindow}
              title={live.length === 0 ? t('emptyTitle') : t('emptyFilteredTitle')}
              description={live.length === 0 ? t('emptyDescription') : t('emptyFilteredDescription')}
            />
          ) : (
            <EmptyState icon={Lock} title={t('deniedTitle')} description={t('deniedDescription')} />
          )}
        </Card>
      ) : (
        <div className="grid-fill gap-4">
          {filtered.map((session) => (
            <MonitorTile
              key={session.id}
              session={session}
              sample={samples[session.id]}
              capability={capability[session.id]}
              capturing={capturing}
              onWatch={() => void watchLive(session.id)}
              onControl={canControl && isControllable(session) ? () => void takeControl(session.id) : undefined}
              onDetails={() => router.push(`/sessions/${session.id}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MonitorTile({
  session,
  sample,
  capability,
  capturing,
  onWatch,
  onControl,
  onDetails,
}: {
  session: SessionRow;
  sample: ObservationSample | undefined;
  capability: ObservationCapability | undefined;
  capturing: boolean;
  onWatch: () => void;
  onControl?: () => void;
  onDetails: () => void;
}) {
  const t = useTranslations('sessions.monitor');
  // Everything the capture produced is gated on capture being on, not only the
  // picture. With the selector on "off" the header says no screen is being
  // read, and a window title left standing under that promise makes it a lie.
  const read = capturing ? sample : undefined;
  const preview = resolveTilePreview({ sample, capturing, capability });
  const blankReason =
    preview.kind === 'blank'
      ? preview.reason === 'degraded'
        ? t(`tile.degradedReason.${degradedReason(preview.detail ?? '').key}`, {
            tool: degradedReason(preview.detail ?? '').tool ?? '',
          })
        : t(`tile.${preview.reason}`)
      : '';
  const appClass = formatAppClass(read?.appClass);
  const usage = usageView(session);
  // A fixed server's screen is only ever streamed, never read: there is no
  // title to wait for, so say that instead of "no focused window".
  const windowFallback = session.serverBacked ? t('tile.noWindowRemote') : t('tile.noWindow');

  return (
    <Card elevation="glass" className="flex flex-col overflow-hidden">
      {/* The frame box is always laid out, filled or not, so tiles never jump
          as captures arrive. */}
      <div className={cn("on-dark relative w-full shrink-0 bg-anthracite-950", capturing ? "aspect-video" : "h-24")}>
        {preview.kind === 'frame' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.src}
            alt={session.workspaceName}
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <>
            <div className="absolute inset-0 bg-grid opacity-40" />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
              <Monogram name={session.workspaceName} className="size-11 rounded-xl" />
              <p className="text-[11px] leading-snug text-muted-foreground">{blankReason}</p>
            </div>
          </>
        )}

        {preview.kind === 'frame' && (
          <span className="absolute start-2 top-2 inline-flex items-center gap-1.5 rounded-md glass px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-gold-300">
            <span className="size-1.5 rounded-full bg-success animate-pulse-ring" />
            {t('live')}
          </span>
        )}
        {read?.windowCount !== undefined && (
          <span className="absolute end-2 top-2 rounded-md glass px-2 py-1 font-mono text-[10px] text-muted-foreground">
            {t('tile.windows', { count: read.windowCount })}
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="[overflow-wrap:anywhere] text-sm font-medium">{session.user.name}</p>
            <p className="[overflow-wrap:anywhere] text-xs text-muted-foreground">{session.user.email}</p>
          </div>
          <SessionStatusPill status={session.status} />
        </div>

        {/* The "what are they doing" line — the reason this wall exists. */}
        <div className="min-w-0 rounded-md border border-border-subtle bg-[color-mix(in_srgb,var(--surface-2)_55%,transparent)] px-2.5 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {t('tile.activeWindow')}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <p
              // Window titles run long ("Angebot-2026-114.odt — LibreOffice
              // Writer"); the tile truncates, the tooltip keeps the whole thing.
              title={read?.title}
              className={cn('min-w-0 flex-1 truncate text-xs', !read?.title && 'text-muted-foreground')}
            >
              {read?.title ?? windowFallback}
            </p>
            {appClass && (
              <Badge variant="outline" className="max-w-[45%] shrink-0 truncate font-mono text-[10px]">
                {appClass}
              </Badge>
            )}
          </div>
        </div>

        <div className="space-y-1.5 text-xs text-muted-foreground">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">{session.workspaceName}</span>
            <span className="shrink-0 tnum">{formatDuration(session.uptimeSec)}</span>
          </div>
          <Meter label="CPU" value={usage.cpuText}>
            <Progress value={usage.cpuPct} tone={usage.cpuPct > 85 ? 'destructive' : 'gold'} />
          </Meter>
          <Meter label={t('tile.memory')} value={usage.memText}>
            <Progress value={usage.memPct} tone={usage.memPct > 85 ? 'destructive' : 'info'} />
          </Meter>
          {usage.note && <p className="text-[11px] leading-snug">{t(`tile.usageNote.${usage.note}`)}</p>}
        </div>

        <div className="mt-auto flex items-center gap-2 pt-1">
          <Button variant="secondary" size="sm" className="flex-1" onClick={onWatch}>
            <Eye className="size-4" /> {t('tile.watch')}
          </Button>
          {/* Control shows only for RDP/VNC desktops (a container has no input
              path) and only for an admin who holds the permission. */}
          {onControl && (
            <Button variant="secondary" size="sm" onClick={onControl}>
              <MousePointer2 className="size-4" /> {t('tile.control')}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onDetails}>
            {t('tile.details')}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/**
 * Whether this session can be controlled: only the guacd desktops (RDP/VNC),
 * which is where a read-write join exists. A container (KasmVNC) is watched
 * through a one-way frame stream, and SSH is a terminal with no shared seat — the
 * API refuses both, so the button is not offered for them.
 */
function isControllable(session: SessionRow): boolean {
  const type = (session.connectionType ?? '').toUpperCase();
  return type === 'RDP' || type === 'VNC';
}

function Meter({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 max-w-[42%] shrink-0 [overflow-wrap:anywhere]">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
      <bdi dir="ltr" className="shrink-0 tnum">
        {value}
      </bdi>
    </div>
  );
}
