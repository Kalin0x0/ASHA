'use client';

import { AppWindow, Download, ExternalLink, Globe, Loader2, Monitor, MonitorUp, Play } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AppIcon } from '@/components/composite/app-icon';
import { ScreenPicker } from '@/components/composite/screen-picker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { RdpFileOptions } from '@/lib/api/endpoints';
import {
  DEFAULT_NATIVE_OPTIONS,
  type DesktopScreen,
  listScreens,
  type NativeOptions,
  rememberChoice,
  rememberedChoice,
  screensConnected,
  screensToFill,
  useDesktopApp,
} from '@/lib/desktop-app';
import { useDownloadRdp, useNativeClient } from '@/lib/hooks';
import type { Workspace } from '@/lib/types';
import { cn } from '@/lib/utils';

/** `native`: Windows' own Remote Desktop client, offered by the Windows app only. */
type Mode = 'web' | 'web-tab' | 'rdp' | 'native';

const FIELD =
  'h-10 w-full rounded-md border border-border-subtle bg-[var(--surface-1)] px-3 text-sm outline-none ring-gold-focus';

export function LaunchDialog({
  workspace,
  open,
  onOpenChange,
  onWebNative,
  onWebNewTab,
  onNative,
  launching = false,
}: {
  workspace: Workspace | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onWebNative: (workspace: Workspace) => void;
  /** Launch the web viewer in a separate browser tab. `win` is pre-opened
   *  synchronously on click so the pop-up isn't blocked; the caller navigates it
   *  to the session URL once the launch resolves (or closes it on failure). */
  onWebNewTab: (workspace: Workspace, win: Window | null) => void;
  /** `screens`: the ones to fill with `multimon`, none for all of them. */
  onNative: (workspace: Workspace, options: NativeOptions, screens: string[]) => void;
  launching?: boolean;
}) {
  const t = useTranslations('portal.openIn');
  const tc = useTranslations('common');
  const downloadRdp = useDownloadRdp();
  const rdpCapable = workspace?.protocol === 'RDP';
  const app = useDesktopApp();
  const throughAsha = useNativeClient(rdpCapable) && rdpCapable;
  const nativeCapable = throughAsha && Boolean(app?.features.includes('native-rdp'));

  const [mode, setMode] = useState<Mode>('web');
  const [opts, setOpts] = useState<Required<RdpFileOptions>>({
    multimon: true,
    clipboard: true,
    drives: true,
    printers: true,
  });
  const [nativeOpts, setNativeOpts] = useState<NativeOptions>(DEFAULT_NATIVE_OPTIONS);
  const [screens, setScreens] = useState<DesktopScreen[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [downloading, setDownloading] = useState(false);

  // Reset to the default choice whenever a new workspace dialog opens. The
  // Windows app comes back to what was chosen for this desktop last time.
  const workspaceId = workspace?.id;
  useEffect(() => {
    if (!open || !workspaceId) return;
    const last = nativeCapable ? rememberedChoice(workspaceId) : null;
    setMode(last?.mode ?? 'web');
    setOpts({ multimon: true, clipboard: true, drives: true, printers: true });
    setNativeOpts(last?.options ?? DEFAULT_NATIVE_OPTIONS);
    if (!nativeCapable) return;
    let stale = false;
    void listScreens(app).then((all) => {
      if (stale) return;
      const some = screensToFill(all, last?.screens ?? []);
      setScreens(all);
      setPicked(some.length ? some : all.map((s) => s.id));
    });
    return () => {
      stale = true;
    };
  }, [open, workspaceId, nativeCapable, app]);

  if (!workspace) return null;

  const onDownload = async () => {
    setDownloading(true);
    try {
      if (!(await downloadRdp(workspace, opts, throughAsha))) {
        toast.error(t('downloadError'));
        return;
      }
      toast.success(t('downloaded'), { description: t('downloadedHint') });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('downloadError'));
    } finally {
      setDownloading(false);
    }
  };

  const canPick = screens.length > 1;
  const chosen = screens.filter((s) => picked.includes(s.id));
  const screensMissing = mode === 'native' && nativeOpts.multimon && canPick && !screensConnected(chosen);

  const onLaunch = () => {
    const fill = screensToFill(screens, picked);
    if (mode === 'native') return onNative(workspace, nativeOpts, fill);
    if (nativeCapable) rememberChoice(workspace.id, { mode: 'web', options: nativeOpts, screens: fill });
    onWebNative(workspace);
  };

  const toggles: Array<{ key: keyof RdpFileOptions; label: string; hint: string }> = [
    { key: 'multimon', label: t('multimon'), hint: t('multimonHint') },
    { key: 'clipboard', label: t('clipboard'), hint: t('clipboardHint') },
    { key: 'drives', label: t('drives'), hint: t('drivesHint') },
    { key: 'printers', label: t('printers'), hint: t('printersHint') },
  ];
  const nativeToggles: Array<{ key: keyof NativeOptions; label: string; hint: string }> = [
    ...toggles,
    { key: 'microphone', label: t('microphone'), hint: t('microphoneHint') },
    { key: 'smartcards', label: t('smartcards'), hint: t('smartcardsHint') },
  ];

  // Tabs mean nothing in the app: every desktop has a window of its own there.
  const modes: Array<{ value: Mode; label: string; hint: string; icon: typeof Globe }> = [
    app
      ? { value: 'web', label: t('appWindow'), hint: t('appWindowHint'), icon: AppWindow }
      : { value: 'web', label: t('webNative'), hint: t('webNativeHint'), icon: Globe },
    ...(app ? [] : [{ value: 'web-tab' as const, label: t('webNewTab'), hint: t('webNewTabHint'), icon: ExternalLink }]),
    ...(nativeCapable
      ? [{ value: 'native' as const, label: t('native'), hint: t('nativeHint'), icon: MonitorUp }]
      : rdpCapable
        ? [{ value: 'rdp' as const, label: t('rdpClient'), hint: t('rdpClientHint'), icon: Monitor }]
        : []),
  ];
  const current = modes.find((m) => m.value === mode) ?? modes[0]!;
  const ModeIcon = current.icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <AppIcon
              name={workspace.friendlyName}
              dockerImage={workspace.dockerImage}
              category={workspace.category}
              iconUrl={workspace.iconUrl}
              rounded="rounded-xl"
              className="size-12 shrink-0"
            />
            <div className="min-w-0">
              <DialogTitle className="truncate">{t('title', { name: workspace.friendlyName })}</DialogTitle>
              <DialogDescription className="truncate">
                {workspace.serverName ? `${workspace.serverName} · ${workspace.protocol}` : workspace.category}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          {/* Open Session In */}
          <div>
            <label htmlFor="open-in" className="mb-1.5 block text-xs font-medium tracking-wide text-muted-foreground">
              {t('label')}
            </label>
            <select
              id="open-in"
              className={FIELD}
              value={mode}
              onChange={(e) => setMode(e.target.value as Mode)}
            >
              {modes.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 flex items-start gap-1.5 text-[12px] text-muted-foreground">
              <ModeIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>{current.hint}</span>
            </p>
          </div>

          {/* RDP client options */}
          {mode === 'rdp' && (
            <div className="space-y-2 rounded-lg border border-border-subtle bg-muted p-3 dark:bg-anthracite-950/30">
              <p className="text-xs font-medium text-foreground">{t('options')}</p>
              {toggles.map(({ key, label, hint }) => (
                <OptionToggle
                  key={key}
                  label={label}
                  hint={hint}
                  checked={opts[key]}
                  onChange={(on) => setOpts((o) => ({ ...o, [key]: on }))}
                />
              ))}
              <p className="pt-1 text-[11px] text-muted-foreground">{t(throughAsha ? 'rdpGatewayHint' : 'rdpReachabilityHint')}</p>
            </div>
          )}

          {mode === 'native' && (
            <div className="space-y-2 rounded-lg border border-border-subtle bg-muted p-3 dark:bg-anthracite-950/30">
              <p className="text-xs font-medium text-foreground">{t('options')}</p>
              {nativeToggles.map(({ key, label, hint }) => (
                <Fragment key={key}>
                  <OptionToggle
                    label={label}
                    hint={key === 'multimon' && canPick ? t('screensHint') : hint}
                    checked={nativeOpts[key]}
                    onChange={(on) => setNativeOpts((o) => ({ ...o, [key]: on }))}
                  />
                  {key === 'multimon' && canPick && nativeOpts.multimon && (
                    <ScreenPicker screens={screens} picked={picked} onChange={setPicked} />
                  )}
                </Fragment>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {tc('actions.cancel')}
          </Button>
          {mode === 'rdp' ? (
            <Button type="button" size="sm" disabled={downloading} onClick={() => void onDownload()}>
              {downloading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              {t('download')}
            </Button>
          ) : mode === 'web-tab' ? (
            <Button
              type="button"
              size="sm"
              disabled={launching}
              // Open the blank tab synchronously inside the click so the browser
              // treats it as user-initiated (not a blocked pop-up); the caller
              // points it at the session once the launch resolves.
              onClick={() => onWebNewTab(workspace, window.open('', '_blank'))}
            >
              {launching ? <Loader2 className="size-3.5 animate-spin" /> : <ExternalLink className="size-3.5" />}
              {t('launch')}
            </Button>
          ) : (
            <Button type="button" size="sm" disabled={launching || screensMissing} onClick={onLaunch}>
              {launching ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
              {t('launch')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function OptionToggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-gold-500"
      />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-[11px] text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
