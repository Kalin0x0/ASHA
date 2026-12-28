'use client';
import {usePathname} from 'next/navigation';
import {useAuth} from '@/lib/api/auth-context';
import {landingPage} from '@/lib/nav';
import {useAudit} from '@/components/audit-ui';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AuroraBackground } from '@/components/decor/aurora-background';
import { AshaMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  const {user}=useAuth();
  const path=usePathname();
  const ux=useAudit();
  const back=landingPage(user?.permissions,!!user?.isSystemAdmin);
  const t = useTranslations('shell.notFound');
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-6 overflow-hidden px-4 text-center">
      <AuroraBackground />
      <div className="public-panel relative z-10 flex flex-col items-center gap-5">
        <AshaMark className="size-12" />
        <p className="font-display text-6xl font-medium text-gradient-gold">404</p>
        <div>
          <h1 className="font-display text-2xl font-medium">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
        </div>
        <code dir="ltr" className="max-w-full break-all rounded-lg bg-muted px-3 py-1 text-sm">{path}</code><Button asChild>
          <Link href={back}>{back==='/'?ux('return'):ux('adminBack')}</Link>
        </Button>
      </div>
    </div>
  );
}
