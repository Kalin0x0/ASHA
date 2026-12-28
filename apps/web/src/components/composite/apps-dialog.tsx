'use client';

import { AppWindow, Command, Download, Link2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCopy } from '@/components/audit-ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAppsDialog } from '@/lib/apps-store';
import { INSTALLERS, type Platform, useDesktopApp, usePlatform } from '@/lib/desktop-app';

const ICONS: Record<Platform, typeof AppWindow> = { windows: AppWindow, mac: Command };

/**
 * Every app with its download, whatever device this is. The install button only
 * offers the one that fits, which leaves nobody a way to fetch the other.
 */
export function AppsDialog() {
  const t = useTranslations('pwa');
  const { open, closeApps } = useAppsDialog();
  const here = usePlatform();
  const app = useDesktopApp();
  const copy = useCopy();

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeApps()}>
      <DialogContent
        className="max-w-[min(34rem,calc(100vw-2rem))] outline-none"
        onOpenAutoFocus={(e) => {
          // Links are skipped by default, which would start on a copy button.
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader className="pe-8">
          <DialogTitle>{t('apps.title')}</DialogTitle>
          <DialogDescription>{t('apps.description')}</DialogDescription>
        </DialogHeader>

        <ul className="space-y-3">
          {(Object.keys(INSTALLERS) as Platform[]).map((id) => {
            const Icon = ICONS[id];
            const url = INSTALLERS[id];
            return (
              <li key={id} className="rounded-lg border border-border-subtle bg-[var(--surface-1)] p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-gold-300 ring-1 ring-border-subtle">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1 basis-40">
                    <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {t(`${id}App`)}
                      {here === id && <Badge variant="gold">{t('apps.thisDevice')}</Badge>}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t(`apps.${id}Needs`)}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button asChild size="sm" variant={here === id && !app ? 'primary' : 'secondary'}>
                      <a href={url} aria-label={t(`${id}AppHint`)}>
                        <Download aria-hidden /> {t('apps.download')}
                      </a>
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => void copy(url, true)}
                      aria-label={t(`apps.${id}Copy`)}
                      title={t(`apps.${id}Copy`)}
                    >
                      <Link2 aria-hidden />
                    </Button>
                  </div>
                </div>
                <p className="mt-3 border-t border-border-subtle pt-3 text-xs leading-relaxed text-muted-foreground">
                  {t(`apps.${id}First`)}
                </p>
              </li>
            );
          })}
        </ul>

        {open && (
          <p className="text-xs text-muted-foreground">
            {t('apps.server')}{' '}
            <bdi dir="ltr" className="select-all break-all font-medium text-foreground">
              {window.location.origin}
            </bdi>
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
