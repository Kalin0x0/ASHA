'use client';

import { useAudit } from '@/components/audit-ui';
import { ArrowUpCircle, CheckCircle2, ExternalLink, Loader2, Plus, RefreshCw, Rocket, Wrench } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { CHANGELOG, CURRENT_VERSION, type ChangeType, localize } from '@/lib/changelog';
import { PageHeader } from '@/components/composite/page-header';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { checkForUpdates, type UpdateStatus } from '@/lib/update-check';
import { cn } from '@/lib/utils';

const TYPE_META: Record<
  ChangeType,
  { variant: BadgeProps['variant']; icon: typeof Plus; dot: string; text: string }
> = {
  added: { variant: 'success', icon: Plus, dot: 'bg-success', text: 'text-success' },
  fixed: { variant: 'warning', icon: Wrench, dot: 'bg-warning', text: 'text-warning' },
  changed: { variant: 'info', icon: RefreshCw, dot: 'bg-info', text: 'text-info' },
};
const TYPE_ORDER: ChangeType[] = ['added', 'fixed', 'changed'];

function formatDate(iso: string, locale: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(d);
}

export default function UpdatesPage() {
  const ux = useAudit();
  const t = useTranslations('developer.updates');
  const locale = useLocale();
  const latest = CHANGELOG[0];
  const months = new Map<string, typeof CHANGELOG>();
  for (const release of CHANGELOG.slice(1)) {
    const month = release.date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), release]);
  }

  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<UpdateStatus | null>(null);

  const [failed, setFailed] = useState(false);
  const onCheck = async () => {
    setChecking(true);
    setStatus(null);
    setFailed(false);
    try {
      const result = await checkForUpdates();
      setStatus(result);
      if (!result.configured) return;
      if (result.updateAvailable) {
        toast.success(t('checkAvailableToast', { version: result.latest }));
      } else {
        toast.success(t('checkUpToDateToast', { version: result.current }));
      }
    } catch {
      setFailed(true);
      toast.error(t('checkFailed'));
    } finally {
      setChecking(false);
    }
  };

  const renderRelease = (release: (typeof CHANGELOG)[number]) => {
    const isLatest = release === latest;
    const grouped = TYPE_ORDER.map((type) => ({
      type,
      items: release.changes.filter((c) => c.type === type),
    })).filter((g) => g.items.length > 0);

    return (
      <details key={release.version} open={isLatest} className="release-note rounded-xl border border-border bg-card p-5">
        <summary className="cursor-pointer">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Badge variant={isLatest ? 'gold' : 'outline'} className="text-sm">
              <span dir="ltr">v{release.version}</span>
            </Badge>
            {isLatest && <Badge variant="outline">{t('currentVersion')}</Badge>}
            <span className="text-xs text-muted-foreground">{formatDate(release.date, locale)}</span>
            {release.title && (
              <span className="w-full text-sm font-medium text-foreground sm:w-auto">
                {localize(release.title, locale)}
              </span>
            )}
          </div>
        </summary>
        <div className="mt-4 space-y-4">
          {grouped.map(({ type, items }) => {
            const meta = TYPE_META[type];
            const Icon = meta.icon;
            return (
              <div key={type}>
                <div className="mb-1.5 flex items-center gap-2">
                  <Icon className={cn('size-3.5', meta.text)} />
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t(`types.${type}`)}
                  </span>
                </div>
                <ul className="space-y-1.5 ps-1">
                  {items.map((item, i) => (
                    <li key={i} className="flex gap-2.5 text-sm text-foreground/90">
                      <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', meta.dot)} />
                      <span>{localize(item.text, locale)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </details>
    );
  };
  const updateAvailable = status?.updateAvailable ?? false;

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />

      {/* Current version banner */}
      <Card elevation="gold" className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-300">
          <Rocket className="size-6" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('currentVersion')}
          </p>
          <p className="font-display text-2xl font-semibold text-foreground" dir="ltr">
            v{CURRENT_VERSION}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:ms-auto">
          {!updateAvailable && status?.configured && (
            <span className="inline-flex items-center gap-2 rounded-full border border-[rgba(95,184,143,0.3)] bg-[rgba(95,184,143,0.1)] px-3 py-1.5 text-xs font-medium text-success">
              <CheckCircle2 className="size-4" />
              {t('upToDateChecked')}
            </span>
          )}
          <Button variant="secondary" size="sm" onClick={() => void onCheck()} disabled={checking}>
            {checking ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {t('checkForUpdates')}
          </Button>
        </div>
      </Card>
      <p className="text-sm text-muted-foreground" role="status">
        {failed
          ? t('checkFailed')
          : !status
            ? checking
              ? ux('loading')
              : ux('unchecked')
            : !status.configured
              ? ux('unconfigured')
              : ''}{' '}
        {ux('manual')}
      </p>
      {/* Update-available banner */}
      {updateAvailable && status && (
        <Card elevation={1} className="gold-hairline flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-gold-500/35 bg-gold-500/10 text-gold-300">
            <ArrowUpCircle className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground">{t('updateAvailable', { version: status.latest })}</p>
            <p className="text-sm text-muted-foreground">{status.notes || t('updateAvailableHint')}</p>
          </div>
          {status.url && /^https:\/\//i.test(status.url) && (
            <Button asChild size="sm">
              <a href={status.url} target="_blank" rel="noreferrer">
                <ExternalLink className="size-3.5" /> {t('viewRelease')}
              </a>
            </Button>
          )}
        </Card>
      )}

      {/* Release timeline */}
      <div className="space-y-4">
        {latest && renderRelease(latest)}
        {Array.from(months, ([month, releases]) => (
          <details key={month} className="space-y-2 rounded-xl border border-border p-4">
            <summary className="cursor-pointer">
              {new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
                new Date(month + '-01T00:00:00'),
              )}{' '}
              · {releases.length}
            </summary>
            {releases.map(renderRelease)}
          </details>
        ))}
      </div>
    </div>
  );
}
