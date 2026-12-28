'use client';

import { DirectionProvider } from '@radix-ui/react-direction';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { Toaster } from 'sonner';
import { OfflineIndicator } from '@/components/composite/offline-indicator';
import { ConfirmProvider } from '@/components/ui/confirm';
import { ErrorReporter } from '@/components/composite/error-reporter';
import { DesktopAppHost } from '@/components/desktop/desktop-app-host';
import { TooltipProvider } from '@/components/ui/tooltip';
import { localeDir } from '@/i18n/locales';
import { AuthProvider } from '@/lib/api/auth-context';
import { worthRetrying } from '@/lib/api/client';
import { isLive } from '@/lib/api/mode';
import { store } from '@/lib/mock/store';
import { PwaProvider } from '@/lib/pwa/pwa-context';

export function Providers({ children }: { children: React.ReactNode }) {
  const locale = useLocale();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: worthRetrying },
        },
      }),
  );

  // Start the mock telemetry ticker (the "breathing" dashboard). Live mode is
  // driven by the API + react-query refetching, so the ticker stays off there.
  useEffect(() => {
    if (isLive) return;
    store.startTicker();
    return () => store.stopTicker();
  }, []);

  return (
    <DirectionProvider dir={localeDir(locale)}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <PwaProvider>
              <TooltipProvider delayDuration={200} skipDelayDuration={300}>
                <ConfirmProvider>{children}</ConfirmProvider>
                <ErrorReporter />
                <DesktopAppHost />
                <OfflineIndicator />
                <Toaster
                  position="bottom-right"
                  theme="dark"
                  toastOptions={{
                    classNames: {
                      toast: 'glass-strong !rounded-lg !border-border-subtle',
                      title: '!text-foreground !font-medium',
                      description: '!text-muted-foreground',
                    },
                  }}
                />
              </TooltipProvider>
            </PwaProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </DirectionProvider>
  );
}
