'use client';

import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useAuth } from '@/lib/api/auth-context';
import { useAudit } from '@/components/audit-ui';
import { Eye, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAccount, useAcknowledgeObservation } from '@/lib/hooks';

/**
 * The one-time live-observation disclosure, shown once per user under the org's
 * acknowledgement mode. Accepting it is what lets the per-session banner be
 * dropped for that user afterwards — so it is a genuine notice, not a formality:
 * it names what can happen, it blocks the app until answered, and the server
 * records the acceptance in the audit trail. A user who never sees or accepts it
 * keeps the live banner, which is why this gate must actually stand in the way
 * rather than being dismissible.
 *
 * `required` comes from the API (`/account`), true only in `ack` mode and only
 * until the current version is accepted. In `live` mode it is never required and
 * this renders nothing.
 */
export function ObservationDisclosureGate() {
  const ux = useAudit();
  const t = useTranslations('common');
  const account = useAccount();
  const { logout } = useAuth();
  const [failed, setFailed] = useState(false);
  const acknowledge = useAcknowledgeObservation();
  const [busy, setBusy] = useState(false);

  const disclosure = account?.observationDisclosure;
  if (!disclosure?.required) return null;

  const onAccept = async () => {
    setBusy(true); setFailed(false);
    try {
      await acknowledge(disclosure.version);
    } catch { setFailed(true); } finally {
      // On success the account refetch flips `required` to false and this
      // unmounts; on failure the button frees so the user can try again.
      setBusy(false);
    }
  };

  return (
    <Dialog open>
      <DialogContent hideClose onEscapeKeyDown={e=>e.preventDefault()} onInteractOutside={e=>e.preventDefault()} className="max-w-md bg-card">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gold-500/10 text-gold-300">
            <Eye className="size-5" />
          </span>
          <DialogTitle>{t('observationDisclosure.title')}</DialogTitle>
        </div>
        <DialogDescription asChild><div className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>{t('observationDisclosure.body')}</p>
          <p>{t('observationDisclosure.detail')}</p>
        </div></DialogDescription>
        {failed && <p role="alert">{ux('saveFailed')}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" autoFocus onClick={() => void onAccept()} disabled={busy}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t('observationDisclosure.accept')}
          </Button>
          <Button size="sm" variant="ghost" onClick={()=>void logout()} disabled={busy}>{ux('logout')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
