'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { sessionLanding } from '@/lib/nav';
import { useAuth } from '@/lib/api/auth-context';
import { isLive } from '@/lib/api/mode';
import { Notice, useAudit } from '@/components/audit-ui';

export default function SessionsPage() {
  const {user} = useAuth();
  const router = useRouter();
  const ux = useAudit();
  useEffect(() => {
    if (user || !isLive) router.replace(sessionLanding(user?.permissions, !isLive || !!user?.isSystemAdmin));
  }, [router, user]);
  return <Notice>{ux('loading')}</Notice>;
}
