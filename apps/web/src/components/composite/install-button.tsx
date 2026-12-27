'use client';

import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { useDesktopApp, WINDOWS_APP_URL } from '@/lib/desktop-app';
import { usePwa } from '@/lib/pwa/pwa-context';

const never = () => () => undefined;
const onWindows = () => /Windows NT/.test(navigator.userAgent);

/**
 * "Install app" button. On a Windows PC it downloads ASHA for Windows. Elsewhere
 * it appears only when the browser offers an install prompt and the app isn't
 * already installed (so it's invisible inside the installed standalone window,
 * and on browsers without PWA install support).
 */
export function InstallButton({ className }: { className?: string }) {
  const t = useTranslations('pwa');
  const { canInstall, promptInstall } = usePwa();
  const app = useDesktopApp();
  const windows = useSyncExternalStore(never, onWindows, () => false);
  if (app) return null;
  if (windows) {
    return (
      <Button asChild variant="secondary" size="sm" className={className} title={t('windowsAppHint')}>
        <a href={WINDOWS_APP_URL}>
          <Download className="size-4" /> {t('windowsApp')}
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
