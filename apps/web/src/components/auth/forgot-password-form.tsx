'use client';

import { useAudit } from '@/components/audit-ui';
import { ArrowLeft, CheckCircle2, CircleAlert } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { forgotPassword } from '@/lib/api/endpoints';

const ALERT =
  'flex gap-2.5 rounded-md border border-destructive/45 bg-destructive/10 px-3.5 py-3 text-sm';
const LINK =
  'ring-gold-focus rounded text-gold-300 transition-colors hover:text-gold-200 hover:underline';

/**
 * "Forgot password" request form. The server answers identically whether or not
 * the address is registered, so on success we show one neutral confirmation and
 * never disclose whether an account exists. The org slug (if the user came from
 * a tenant sign-in) is carried through from the link.
 */
export function ForgotPasswordForm({
  initialEmail = '',
  initialOrg,
}: {
  initialEmail?: string;
  initialOrg?: string;
}) {
  const ux = useAudit();
  const t = useTranslations('auth.email');
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      await forgotPassword({ email: email.trim(), orgSlug: initialOrg?.trim() || undefined });
      setSent(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="text-center" role="status">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-success/30 bg-success/10 text-success">
          <CheckCircle2 className="size-6" aria-hidden />
        </span>
        <h1 className="mt-6 font-display text-xl font-semibold">{t('forgotSentTitle')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('forgotSent')}</p>
        <Button variant="ghost" className="mt-4" onClick={() => setSent(false)}>
          {ux('correct')}
        </Button>
        <Button asChild size="lg" className="mt-6 h-11 w-full">
          <Link href={initialOrg ? '/login?org=' + encodeURIComponent(initialOrg) : '/login'}>
            {t('backToSignIn')}
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.01em]">{t('forgotTitle')}</h1>
      <p id="recovery-intro" className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {t('forgotIntro')}
      </p>

      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">{t('emailLabel')}</Label>
          <Input
            id="email"
            aria-describedby="recovery-intro"
            name="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            dir="ltr"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setFailed(false);
            }}
            className="h-11 text-base sm:text-sm"
            required
            autoFocus
          />
        </div>

        {failed && (
          <div role="alert" className={ALERT}>
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
            <span>{t('sendFailed')}</span>
          </div>
        )}

        <Button type="submit" loading={busy} size="lg" className="h-11 w-full">
          {t('forgotSubmit')}
        </Button>
      </form>

      <Link
        href={initialOrg ? '/login?org=' + encodeURIComponent(initialOrg) : '/login'}
        className={`${LINK} mt-6 inline-flex items-center gap-1.5 text-sm`}
      >
        <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
        {t('backToSignIn')}
      </Link>
    </div>
  );
}
