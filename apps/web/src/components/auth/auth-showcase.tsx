import { AshaLockup } from '@/components/brand/logo';

/**
 * The half of the sign-in and request-access screens that says what Asha is:
 * the landscape, an eyebrow, a headline and whatever the page lists below it
 * (features on sign-in, the three steps on request-access).
 *
 * Beside the form on wide screens, below it on narrow ones (`order-2`): the
 * form comes first, the pitch is there for whoever scrolls.
 */
export function AuthShowcase({
  id,
  eyebrow,
  headline,
  lead,
  footer,
  children,
}: {
  /** id of the headline, for the section's aria-labelledby. */
  id: string;
  eyebrow: string;
  headline: React.ReactNode;
  lead?: string;
  footer: string;
  children?: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="auth-horizon on-dark relative order-2 flex flex-col overflow-hidden px-6 py-14 sm:px-10 lg:order-1 lg:justify-between lg:px-14 lg:py-10"
    >
      <div className="relative hidden items-center lg:flex">
        <AshaLockup onDark className="h-12 drop-shadow-[0_6px_14px_rgb(var(--brand-rgb)/0.45)]" />
      </div>

      <div className="auth-scenery" aria-hidden />
      <div className="relative mx-auto w-full max-w-[640px]">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-champagne-400">{eyebrow}</p>
        <h2
          id={id}
          className="mt-3 font-display text-[clamp(1.75rem,3vw,2.6rem)] font-semibold leading-[1.1] tracking-[-0.02em] text-white text-balance"
        >
          {headline}
        </h2>
        {lead && <p className="mt-4 max-w-[56ch] text-[15px] leading-relaxed text-white/75">{lead}</p>}
        {children}
        <p className="mt-6 text-xs text-white/50">{footer}</p>
      </div>
    </section>
  );
}
