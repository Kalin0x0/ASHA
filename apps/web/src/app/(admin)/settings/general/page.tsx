'use client';

import { Eye, Loader2, MousePointer2, Plus, Save, Settings2, ShieldCheck, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/composite/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { getGeneralSettings, upsertGeneralSettings } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

interface Row {
  key: string;
  value: string;
}

const NOTICE_MODE_KEY = 'observation.noticeMode';
type NoticeMode = 'live' | 'ack';
const CONSENT_MODE_KEY = 'assist.consentMode';
type ConsentMode = 'approve' | 'notify';
const REQUIRE_MFA_KEY = 'security.requireMfa';
/**
 * Keys with a control of their own stay out of the raw list below. Otherwise
 * that list's Save writes back whatever it loaded, and quietly undoes a switch
 * flipped a moment earlier.
 */
const DEDICATED_KEYS = new Set([NOTICE_MODE_KEY, CONSENT_MODE_KEY, REQUIRE_MFA_KEY]);
const SELECT = 'h-9 w-full max-w-xs rounded-md border border-border-subtle bg-[var(--surface-1)] px-2 text-sm';

// Curated defaults so a fresh org shows meaningful keys to edit.
const SUGGESTED: Row[] = [
  { key: 'session.idleTimeoutMin', value: '30' },
  { key: 'session.maxDurationMin', value: '480' },
  { key: 'session.defaultProtocol', value: 'KASMVNC' },
];

export default function GeneralSettingsPage() {
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const [rows, setRows] = useState<Row[]>(SUGGESTED);
  const [noticeMode, setNoticeMode] = useState<NoticeMode>('live');
  const [noticeSaving, setNoticeSaving] = useState(false);
  const [consentMode, setConsentMode] = useState<ConsentMode>('approve');
  const [consentSaving, setConsentSaving] = useState(false);
  const [requireMfa, setRequireMfa] = useState(false);
  const [mfaSaving, setMfaSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      const settings = await getGeneralSettings();
      const raw = settings.filter((s) => !DEDICATED_KEYS.has(s.key));
      if (raw.length > 0) {
        setRows(raw.map((s) => ({ key: s.key, value: stringifyValue(s.valueJson) })));
      }
      // The observation notice mode is edited through its own control, not the
      // raw key list — absent means the shipping default, `live`.
      const mode = settings.find((s) => s.key === NOTICE_MODE_KEY)?.valueJson;
      setNoticeMode(mode === 'ack' ? 'ack' : 'live');
      const consent = settings.find((s) => s.key === CONSENT_MODE_KEY)?.valueJson;
      setConsentMode(consent === 'notify' ? 'notify' : 'approve');
      const mfa = settings.find((s) => s.key === REQUIRE_MFA_KEY)?.valueJson;
      setRequireMfa(mfa === true || mfa === 'true');
    } catch {
      toast.error(t('general.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const onSaveNoticeMode = async (mode: NoticeMode) => {
    setNoticeMode(mode);
    setNoticeSaving(true);
    try {
      await upsertGeneralSettings([{ key: NOTICE_MODE_KEY, value: mode }]);
      toast.success(t('general.toasts.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('general.toasts.saveFailed'));
      await refresh();
    } finally {
      setNoticeSaving(false);
    }
  };

  const onSaveConsentMode = async (mode: ConsentMode) => {
    setConsentMode(mode);
    setConsentSaving(true);
    try {
      await upsertGeneralSettings([{ key: CONSENT_MODE_KEY, value: mode }]);
      toast.success(t('general.toasts.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('general.toasts.saveFailed'));
      await refresh();
    } finally {
      setConsentSaving(false);
    }
  };

  const onSaveRequireMfa = async (on: boolean) => {
    setRequireMfa(on);
    setMfaSaving(true);
    try {
      await upsertGeneralSettings([{ key: REQUIRE_MFA_KEY, value: on }]);
      toast.success(t('general.toasts.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('general.toasts.saveFailed'));
      await refresh();
    } finally {
      setMfaSaving(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((cur) => cur.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const addRow = () => setRows((cur) => [...cur, { key: '', value: '' }]);
  const removeRow = (i: number) => setRows((cur) => cur.filter((_, idx) => idx !== i));

  const onSave = async () => {
    setSaving(true);
    try {
      const settings = rows
        .filter((r) => r.key.trim() && !DEDICATED_KEYS.has(r.key.trim()))
        .map((r) => ({ key: r.key.trim(), value: parseValue(r.value) }));
      await upsertGeneralSettings(settings);
      toast.success(t('general.toasts.saved'));
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('general.toasts.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('general.title')}
        description={t('general.description')}
        actions={
          <Button size="sm" onClick={() => void onSave()} disabled={!isLive || saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {tCommon('actions.save')}
          </Button>
        }
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('general.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <Card elevation={1} className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-gold-300" />
          <h2 id="require-mfa-title" className="font-display text-lg font-medium">
            {t('twoFactorPolicy.title')}
          </h2>
          {(loading || mfaSaving) && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="flex items-start justify-between gap-6">
          <p id="require-mfa-description" className="text-sm text-muted-foreground">
            {t('twoFactorPolicy.description')}
          </p>
          <Switch
            checked={requireMfa}
            onCheckedChange={(on) => void onSaveRequireMfa(on)}
            disabled={!isLive || mfaSaving}
            aria-labelledby="require-mfa-title"
            aria-describedby="require-mfa-description"
            className="mt-0.5"
          />
        </div>
        <p className="rounded-md border border-border-subtle bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {requireMfa ? t('twoFactorPolicy.helpOn') : t('twoFactorPolicy.helpOff')}
        </p>
      </Card>

      <Card elevation={1} className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Eye className="size-5 text-gold-300" />
          <h2 className="font-display text-lg font-medium">{t('observation.title')}</h2>
          {(loading || noticeSaving) && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <p className="text-sm text-muted-foreground">{t('observation.description')}</p>
        <div>
          <Label className="text-xs">{t('observation.modeLabel')}</Label>
          <select
            className={SELECT}
            value={noticeMode}
            disabled={!isLive || noticeSaving}
            onChange={(e) => void onSaveNoticeMode(e.target.value as NoticeMode)}
          >
            <option value="live">{t('observation.modeLive')}</option>
            <option value="ack">{t('observation.modeAck')}</option>
          </select>
        </div>
        <p className="rounded-md border border-border-subtle bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {noticeMode === 'ack' ? t('observation.helpAck') : t('observation.helpLive')}
        </p>
      </Card>

      <Card elevation={1} className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <MousePointer2 className="size-5 text-gold-300" />
          <h2 className="font-display text-lg font-medium">{t('assist.title')}</h2>
          {(loading || consentSaving) && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <p className="text-sm text-muted-foreground">{t('assist.description')}</p>
        <div>
          <Label className="text-xs">{t('assist.modeLabel')}</Label>
          <select
            className={SELECT}
            value={consentMode}
            disabled={!isLive || consentSaving}
            onChange={(e) => void onSaveConsentMode(e.target.value as ConsentMode)}
          >
            <option value="approve">{t('assist.modeApprove')}</option>
            <option value="notify">{t('assist.modeNotify')}</option>
          </select>
        </div>
        <p className="rounded-md border border-border-subtle bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {consentMode === 'notify' ? t('assist.helpNotify') : t('assist.helpApprove')}
        </p>
      </Card>

      <Card elevation={1} className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Settings2 className="size-5 text-gold-300" />
          <h2 className="font-display text-lg font-medium">{t('general.sectionTitle')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                {i === 0 && <Label className="text-xs">{t('general.fields.key')}</Label>}
                <Input placeholder={t('general.placeholders.key')} value={r.key} onChange={(e) => setRow(i, { key: e.target.value })} />
              </div>
              <div className="flex-1">
                {i === 0 && <Label className="text-xs">{t('general.fields.value')}</Label>}
                <Input placeholder={t('general.placeholders.value')} value={r.value} onChange={(e) => setRow(i, { value: e.target.value })} />
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => removeRow(i)}
                aria-label={tCommon('actions.remove')}
                title={tCommon('actions.remove')}
              >
                <Trash2 className="size-4 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
        <Button variant="secondary" size="sm" onClick={addRow}>
          <Plus className="size-3.5" /> {t('general.addSetting')}
        </Button>
      </Card>
    </div>
  );
}

function stringifyValue(v: unknown): string {
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}

function parseValue(v: string): unknown {
  const t = v.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t !== '' && !Number.isNaN(Number(t))) return Number(t);
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
}
