'use client';

import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { INSTALLERS, useDesktopApp, usePlatform } from '@/lib/desktop-app';
import { usePwa } from '@/lib/pwa/pwa-context';

/**
 * "Install app" button. On a Windows PC or a Mac it downloads the app. Elsewhere
 * it appears only when the browser offers an install prompt and the app isn't
 * already installed (so it's invisible inside the installed standalone window,
 * and on browsers without PWA install support).
 */
export function InstallButton({ className }: { className?: string }) {
  const t = useTranslations('pwa');
  const { canInstall, promptInstall } = usePwa();
  const app = useDesktopApp();
  const here = usePlatform();
  if (app) return null;
  if (here) {
    return (
      <Button asChild variant="secondary" size="sm" className={className} title={t(`${here}AppHint`)}>
        <a href={INSTALLERS[here]}>
          <Download className="size-4" /> {t(`${here}App`)}
        </a>
      </Button>
    );
  }
  if (!canInstall) return null;
  return (
    <Button variant="secondary" size="sm" className={className} onClick={() => void promptInstall()} title={t('installHint')}>
      <Download className="size-4" /> {t('install')}
    </Button>
  );
}
