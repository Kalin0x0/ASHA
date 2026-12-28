'use client';
import { useLocale } from 'next-intl';
import { MessagesSquare as LinkIcon } from 'lucide-react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Notice, useAudit } from '@/components/audit-ui';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/api/auth-context';
import { apiFetch, ApiError } from '@/lib/api/client';
import { canAccessRoute } from '@/lib/nav';
import { ObservationDisclosureGate } from '@/components/composite/observation-disclosure-gate';

type Guest = { participantId: string; sessionId: string };
type Preview = { expiresAt: string | null; requireAuth: boolean; enableChat: boolean };
type Message = { id: string; body: string; authorName: string };
export default function GuestPage() {
  const { key } = useParams<{ key: string }>();
  const { user } = useAuth();
  return <Room key={key + '-' + (user?.id ?? '')} code={key} />;
}
function Room({ code }: { code: string }) {
  const { user } = useAuth();
  const ux = useAudit();
  const locale = useLocale();
  const [guest, setGuest] = useState<Guest>();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const base = '/share/' + encodeURIComponent(code);
  const preview = useQuery({
    queryKey: ['share-preview', code],
    queryFn: () => apiFetch<Preview>(base + '/preview', { auth: false }),
    retry: false,
    gcTime: 0,
    refetchInterval: 15000,
  });
  const info = preview.data;
  const auth = !!info?.requireAuth;
  const chat = base + (auth ? '/chat' : '/messages');
  const messages = useQuery({
    queryKey: ['chat', code, guest?.participantId],
    enabled: !!guest && !!info?.enableChat && !preview.isError,
    queryFn: () => apiFetch<Message[]>(chat, { auth }),
    retry: false,
    gcTime: 0,
    refetchInterval: 4000,
  });
  useEffect(() => {
    if (!guest) return;
    return () => {
      void apiFetch(base + '/leave/' + guest.participantId, { method: 'POST', auth: false }).catch(
        () => {},
      );
    };
  }, [guest, base]);
  async function act() {
    setBusy(true);
    try {
      if (!guest)
        setGuest(
          await apiFetch<Guest>(base + (auth ? '/join-authenticated' : '/join'), {
            auth,
            method: 'POST',
            body: {},
          }),
        );
      else {
        await apiFetch(chat, { method: 'POST', body: { body: body.trim() }, auth });
        setBody('');
        void messages.refetch();
      }
    } catch (e) {
      toast.error(e instanceof ApiError && e.status < 500 ? ux('denied') : ux('saveFailed'));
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
        <h1 className="font-display text-2xl">ASHA · {ux('chat')}</h1>
        <p>{ux('watchHint')}</p>
        {preview.isError ? (
          <Notice retry={() => void preview.refetch()}>
            {preview.error instanceof ApiError && preview.error.status === 400
              ? ux('shareExpired')
              : preview.error instanceof ApiError && preview.error.status < 500
                ? ux('denied')
                : ux('failed')}
          </Notice>
        ) : !info ? (
          <Notice>{ux('loading')}</Notice>
        ) : (
          <>
            {info.expiresAt && (
              <p>
                {ux('expires')} · {new Date(info.expiresAt).toLocaleString(locale)}
              </p>
            )}
            {auth && !user ? (
              <Link
                className="block underline"
                href={'/login?next=' + encodeURIComponent('/share/' + code)}
              >
                {ux('signIn')}
              </Link>
            ) : !guest ? (
              <Button disabled={busy} onClick={() => void act()}>
                {ux('join')}
              </Button>
            ) : (
              <>
                {user &&
                  canAccessRoute('/sessions/monitor', user.permissions, user.isSystemAdmin) && (
                    <Link className="block underline" href={'/sessions/' + guest.sessionId}>
                      {ux('details')}
                    </Link>
                  )}
                {info.enableChat && (
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (body.trim() && !busy) void act();
                    }}
                  >
                    {messages.isError ? (
                      <Notice retry={() => void messages.refetch()}>{ux('failed')}</Notice>
                    ) : (
                      <div role="log" className="shared-thread max-h-72 overflow-auto break-words">
                        {messages.data?.map((m) => (
                          <p key={m.id}>
                            <strong>{m.authorName}</strong> · {m.body}
                          </p>
                        ))}
                      </div>
                    )}
                    <textarea
                      className="w-full rounded-md border border-border bg-background p-2"
                      aria-label={ux('chat')}
                      maxLength={2000}
                      value={body}
                      disabled={busy}
                      onChange={(e) => setBody(e.target.value)}
                    />
                    <Button type="submit" disabled={!body.trim() || busy}>
                      {ux('send')}
                    </Button>
                  </form>
                )}
                <Button
                  variant="secondary"
                  onClick={() => {
                    setGuest(undefined);
                    setBody('');
                  }}
                >
                  {ux('leave')}
                </Button>
              </>
            )}
          </>
        )}
        <Link className="block underline" href="/">
          {ux('return')}
        </Link>
      </div>
    </main>
  );
}
