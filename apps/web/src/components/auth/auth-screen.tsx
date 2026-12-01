import { AshaMark } from '@/components/brand/logo';
import { AuthShowcase } from './auth-showcase';

/**
 * The split-screen shell the password-reset and invite pages share with sign-in:
 * the showcase panel on wide screens, the form panel beside it (below it on
 * narrow screens, so the form always comes first). A thin server wrapper — the
 * forms it holds are the client components.
 */
export function AuthScreen({
  showcase,
  children,
}: {
  showcase: { id: string; eyebrow: string; headline: React.ReactNode; lead?: string; footer: string };
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-dvh w-full bg-anthracite-950 lg:grid-cols-[minmax(0,1.15fr)_minmax(440px,0.85fr)]">
      <AuthShowcase {...showcase} />
      <main className="bg-aurora relative order-1 flex min-h-dvh flex-col px-6 pb-6 pt-6 sm:px-10 lg:order-2">
        <div className="flex items-center gap-2.5 lg:hidden">
          <AshaMark className="size-9 rounded-lg" />
          <span className="font-display text-lg font-semibold tracking-[0.06em]">ASHA</span>
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[400px]">{children}</div>
        </div>
      </main>
    </div>
  );
}
