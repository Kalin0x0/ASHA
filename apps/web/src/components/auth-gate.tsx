'use client';

import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ObservationDisclosureGate } from '@/components/composite/observation-disclosure-gate';
import { WhatsNewPopup } from '@/components/composite/whats-new-popup';
import { useAuth } from '@/lib/api/auth-context';
import { isLive } from '@/lib/api/mode';

/**
 * Protects authenticated areas in live mode. In mock mode it is a transparent
 * pass-through (any credentials accepted). Unauthenticated visitors are sent to
 * /login.
 *
 * Critical detail: the auth store hydrates SYNCHRONOUSLY from localStorage on
 * the first read (see auth-store `getAuth()→hydrate()`), so a logged-in user's
 * `isAuthenticated` is already true on the very first client render. We render
 * children immediately for them — previously this gate returned `null` until a
 * post-mount effect flipped a `mounted` flag, which made a soft route-group
 * swap into the portal render NOTHING (no header, no way back) until React
 * committed the next frame: the "hang". The only states that show a neutral
 * loading shell now are genuinely-unknown (pre-mount) and definitely-logged-out
 * (redirect in flight) — never a blank `null`.
 *
 * NOTE: relies on the store hydrating synchronously. If auth ever becomes async,
 * replace the `isAuthenticated` fast-path with an explicit `authReady` flag.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  // A full-screen session viewer takes over the whole screen; a dismissible
  // "what's new" popover over a live desktop just covers it. Keep it to the
  // ordinary app. The observation disclosure is NOT scoped out — it is a
  // mandatory, audited gate that must stand in front of a desktop too.
  const inViewer = /^\/(session|connect|observe)\//.test(pathname ?? '');

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (isLive && mounted && !isAuthenticated) router.replace('/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash));
    // `router` intentionally omitted from deps: useRouter() is not referentially
    // stable, and re-running this effect on its identity churn during navigation
    // caused spurious /login redirects. `mounted` + `isAuthenticated` are the
    // only real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, isAuthenticated]);

  if (!isLive) return <>{children}</>;
  // Authenticated → render now. Store hydration is synchronous, so this is
  // correct on the first client frame and is what removes the blank/hang. The
  // observation disclosure rides alongside: it renders nothing unless the org is
  // in acknowledgement mode and this user has not accepted yet, and then it
  // overlays every authenticated area — the one place that covers portal and
  // admin both, so a session cannot be reached around it.
  if (isAuthenticated)
    return (
      <>
        {children}
        {/* The what's-new popup renders before the disclosure gate so that a
            blocking disclosure — which the user MUST answer — always sits on top
            of the dismissible update notes when the two coincide. It is held off
            the full-screen viewers so it never covers a live desktop. */}
        {!inViewer && <WhatsNewPopup />}
        <ObservationDisclosureGate />
      </>
    );
  // Unknown (still mounting) or definitely logged out (redirect in flight):
  // a neutral spinner, never a blank null page.
  return <AuthGateFallback />;
}

function AuthGateFallback() {
  const t = useTranslations('common');
  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
      <span className="size-6 animate-spin rounded-full border-2 border-border-subtle border-t-gold-500" />
      <span className="sr-only">{t('labels.loading')}</span>
    </div>
  );
}
