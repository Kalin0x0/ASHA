import { getTranslations } from 'next-intl/server';
import { AuthScreen } from '@/components/auth/auth-screen';
import { ForgotPasswordForm } from '@/components/auth/forgot-password-form';

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; org?: string }>;
}) {
  const sp = await searchParams;
  const t = await getTranslations('auth.email');
  return (
    <AuthScreen
      showcase={{
        id: 'forgot-showcase',
        eyebrow: t('showcase.eyebrow'),
        headline: t('showcase.headline'),
        lead: t('showcase.lead'),
        footer: t('showcase.footer'),
      }}
    >
      <ForgotPasswordForm initialEmail={sp.email ?? ''} initialOrg={sp.org} />
    </AuthScreen>
  );
}
