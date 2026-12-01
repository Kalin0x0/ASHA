import { getTranslations } from 'next-intl/server';
import { AuthScreen } from '@/components/auth/auth-screen';
import { SetPasswordForm } from '@/components/auth/set-password-form';

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const sp = await searchParams;
  const t = await getTranslations('auth.email');
  return (
    <AuthScreen
      showcase={{
        id: 'invite-showcase',
        eyebrow: t('showcase.eyebrow'),
        headline: t('showcase.headline'),
        lead: t('showcase.lead'),
        footer: t('showcase.footer'),
      }}
    >
      <SetPasswordForm mode="invite" token={sp.token ?? ''} />
    </AuthScreen>
  );
}
