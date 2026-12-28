'use client';

import {useState} from 'react';
import Link from 'next/link';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

export default function OfflinePage() {
  const t = useTranslations('pwa');
  const ux=useTranslations('common.audit');
  const [busy,setBusy]=useState(false);

  return (
    <main className="status-page"><div className="public-panel flex flex-col items-center gap-5 text-center">
      <Logo className="h-10" />
      <div className="flex size-16 items-center justify-center rounded-2xl border border-border-subtle bg-[var(--surface-2)] text-muted-foreground">
        <WifiOff className="size-7" />
      </div>
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-semibold">{t('offlineTitle')}</h1>
        <p className="max-w-md text-sm text-muted-foreground">{t('offlineBody')}</p>
      </div>
      <Button size="sm" disabled={busy} onClick={() => {setBusy(true);location.reload();}}>
        <RefreshCw className="size-4" /> {busy?ux('loading'):t('retry')}
      </Button>
        <Link className="block text-sm underline" href="/">{ux('return')}</Link>
    </div></main>
  );
}
