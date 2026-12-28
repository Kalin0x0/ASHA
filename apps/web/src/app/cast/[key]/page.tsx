'use client';
import { Cast as LinkIcon } from 'lucide-react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Notice, useAudit } from '@/components/audit-ui';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/api/auth-context';
import { apiFetch, ApiError } from '@/lib/api/client';
import { createSession } from '@/lib/api/endpoints';
import { ObservationDisclosureGate } from '@/components/composite/observation-disclosure-gate';

type Target = { name?: string; workspaceId?: string; type?: string; available?: boolean };
export default function CastPage() {
  const { key } = useParams<{ key: string }>();
  const { user } = useAuth();
  const ux = useAudit();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const url = '/casting/' + encodeURIComponent(key) + (user ? '/target' : '/preview');
  const target = useQuery({
    queryKey: ['cast', key, user?.id],
    queryFn: () => apiFetch<Target>(url, { auth: !!user }),
    retry: false,
    gcTime: 0,
  });
  async function launch() {
    setBusy(true);
    try {
      const fresh = await target.refetch();
      if (fresh.isError || !fresh.data?.available || !fresh.data.workspaceId) return;
      // Normal session creation performs the user's workspace and launch policy checks.
      const session = await createSession(fresh.data.workspaceId);
      router.push(
        fresh.data.type === 'CONTAINER' ? '/session/' + session.id : '/connect/' + session.kasmId,
      );
    } catch (e) {
      toast.error(e instanceof ApiError && e.status === 403 ? ux('denied') : ux('saveFailed'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="status-page">
      <div className="public-panel space-y-4">
        <span className="public-glyph">
          <LinkIcon size={24} aria-hidden />
        </span>
        {user && <ObservationDisclosureGate />}
        <h1 className="break-words font-display text-2xl">
          {target.data?.name || 'ASHA · Casting'}
        </h1>
        <p>{ux('castHint')}</p>
        {target.isError ? (
          <Notice retry={() => void target.refetch()}>
            {target.error instanceof ApiError && target.error.status === 410
              ? ux('castDisabled')
              : target.error instanceof ApiError && target.error.status < 500
                ? ux('denied')
                : ux('failed')}
          </Notice>
        ) : !user ? (
          <Link
            className="block underline"
            href={'/login?next=' + encodeURIComponent('/cast/' + key)}
          >
            {ux('signIn')}
          </Link>
        ) : target.isPending ? (
          <Notice>{ux('loading')}</Notice>
        ) : !target.data.available ? (
          <Notice retry={() => void target.refetch()}>{ux('full')}</Notice>
        ) : (
          <Button disabled={busy} onClick={() => void launch()}>
            {busy ? ux('loading') : ux('launch')}
          </Button>
        )}
        <Link className="block underline" href="/">
          {ux('return')}
        </Link>
      </div>
    </main>
  );
}
