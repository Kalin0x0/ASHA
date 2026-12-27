'use client';

import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { MAC_APP_URL, useDesktopApp, WINDOWS_APP_URL } from '@/lib/desktop-app';
import { usePwa } from '@/lib/pwa/pwa-context';

const never = () => () => undefined;
const APPS = {
  windows: { url: WINDOWS_APP_URL, label: 'windowsApp', hint: 'windowsAppHint' },
  mac: { url: MAC_APP_URL, label: 'macApp', hint: 'macAppHint' },
} as const;

function platform(): keyof typeof APPS | null {
  if (/Windows NT/.test(navigator.userAgent)) return 'windows';
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints === 0) return 'mac';
  return null;
}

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
  const here = useSyncExternalStore(never, platform, () => null);
  if (app) return null;
  if (here) {
    const { url, label, hint } = APPS[here];
    return (
      <Button asChild variant="secondary" size="sm" className={className} title={t(hint)}>
        <a href={url}>
          <Download className="size-4" /> {t(label)}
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
