'use client';

import { useAudit, LoadNotice, type LoadState } from '@/components/audit-ui';
import { Loader2, Palette, Save } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/composite/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { type ApiBranding, getBranding, upsertBranding } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function BrandingPage() {
  const ux = useAudit();
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const [badImages,setBadImages]=useState<string[]>([]);
  const [branding, setBranding] = useState<ApiBranding | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      setBranding(await getBranding());
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('branding.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const b = branding ?? {
    productName: 'Asha',
    logoUrl: null,
    faviconUrl: null,
    loginBackgroundUrl: null,
    primaryColor: '#160f24',
    accentColor: '#d8b66a',
    customCss: null,
  };

  const set = (patch: Partial<ApiBranding>) => setBranding({ ...b, ...patch });

  const badPicture=(url:string)=>setBadImages(prev=>prev.includes(url)?prev:[...prev,url]);
  const invalidColor=![b.primaryColor,b.accentColor].every(hex=>/^#[0-9a-f]{6}$/i.test(hex));
  const invalidImages=[b.logoUrl,b.loginBackgroundUrl,b.faviconUrl].filter(url=>url && badImages.includes(url));
  const onSave = async () => {
    setSaving(true);
    try {
      const saved = await upsertBranding({
        productName: b.productName,
        logoUrl: b.logoUrl ?? '',
        faviconUrl: b.faviconUrl ?? '',
        loginBackgroundUrl: b.loginBackgroundUrl ?? '',
        primaryColor: b.primaryColor,
        accentColor: b.accentColor,
        customCss: b.customCss ?? '',
      });
      setBranding(saved);
      toast.success(t('branding.toasts.saved'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('branding.toasts.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('branding.title')}
        description={t('branding.description')}
        actions={
          <Button size="sm" onClick={() => void onSave()} disabled={!isLive || saving || invalidColor || !b.productName.trim()}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {tCommon('actions.save')}
          </Button>
        }
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('branding.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card elevation={1} className="space-y-4 p-5 lg:col-span-2">
          <div className="flex items-center gap-2">
            <Palette className="size-5 text-gold-300" />
            <h2 className="font-display text-lg font-medium">{t('branding.identity')}</h2>
            {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          </div>
          <div>
            <Label>{t('branding.fields.productName')}</Label>
            <Input aria-label={t('branding.fields.productName')} value={b.productName} onChange={(e) => set({ productName: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>{t('branding.fields.logoUrl')}</Label>
              <Input aria-label={t('branding.fields.logoUrl')} placeholder="https://…/logo.svg" value={b.logoUrl ?? ''} onChange={(e) => set({ logoUrl: e.target.value })} />
            </div>
            <div>
              <Label>{t('branding.fields.faviconUrl')}</Label>
              <Input aria-label={t('branding.fields.faviconUrl')} placeholder="https://…/favicon.ico" value={b.faviconUrl ?? ''} onChange={(e) => set({ faviconUrl: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <Label>{t('branding.fields.loginBackgroundUrl')}</Label>
              <Input aria-label={t('branding.fields.loginBackgroundUrl')} placeholder="https://…/bg.jpg" value={b.loginBackgroundUrl ?? ''} onChange={(e) => set({ loginBackgroundUrl: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{t('branding.fields.primaryColor')}</Label>
              <div className="flex items-center gap-2">
                <input aria-label={t('branding.fields.primaryColor')} type="color" value={b.primaryColor} onChange={(e) => set({ primaryColor: e.target.value })} className="h-9 w-12 rounded border border-border-subtle bg-transparent" />
                <Input aria-label={t('branding.fields.primaryColor')} value={b.primaryColor} onChange={(e) => set({ primaryColor: e.target.value })} />
              </div>
            </div>
            <div>
              <Label>{t('branding.fields.accentColor')}</Label>
              <div className="flex items-center gap-2">
                <input aria-label={t('branding.fields.accentColor')} type="color" value={b.accentColor} onChange={(e) => set({ accentColor: e.target.value })} className="h-9 w-12 rounded border border-border-subtle bg-transparent" />
                <Input aria-label={t('branding.fields.accentColor')} value={b.accentColor} onChange={(e) => set({ accentColor: e.target.value })} />
              </div>
            </div>
          </div>
          <div>
            <Label>{t('branding.fields.customCss')}</Label>
            <textarea aria-label={t('branding.fields.customCss')}
              value={b.customCss ?? ''}
              onChange={(e) => set({ customCss: e.target.value })}
              rows={6}
              placeholder=":root { --brand: #6d35d9; }"
              className="w-full rounded-md border border-border-subtle bg-[var(--surface-1)] p-2 font-mono text-xs"
            />
          </div>
        </Card>

        <Card elevation={1} className="space-y-4 p-5">
          <h2 className="font-display text-lg font-medium">{t('branding.preview')}</h2>
          <div className="grid gap-2 sm:grid-cols-2">{['#171126','#fff'].map(bg=><div key={bg} style={{backgroundColor:bg,color:bg==='#fff'?'#171126':'#fff'}} className="relative overflow-hidden rounded-xl border border-border p-3">
            {b.loginBackgroundUrl && <img className="absolute inset-0 size-full object-cover opacity-20" src={b.loginBackgroundUrl} onError={()=>badPicture(b.loginBackgroundUrl!)} alt={ux('badImage')} referrerPolicy="no-referrer"/>}
            <div className="relative flex items-center gap-2">{b.faviconUrl && <img alt={ux('badImage')} src={b.faviconUrl} onError={()=>badPicture(b.faviconUrl!)} referrerPolicy="no-referrer" className="size-5"/>}<b>{b.productName}</b></div>
            <div className="relative my-3 rounded-lg p-2 text-center" style={{backgroundColor:b.primaryColor,color:b.accentColor}}>{b.productName}</div>
            {b.logoUrl && <img alt={ux('badImage')} src={b.logoUrl} onError={()=>badPicture(b.logoUrl!)} className="relative h-9 max-w-full object-contain" referrerPolicy="no-referrer"/>}
          </div>)}</div>
          {invalidImages.length>0&&<p role="alert" className="break-all">{ux('badImage')} · {invalidImages.join(' · ')}</p>}
          {invalidColor?<p role="alert">{ux('invalid')} · #RRGGBB</p>:contrast(b.primaryColor,b.accentColor)<4.5&&<p role="alert">{ux('contrast')}</p>}
          <div className="overflow-hidden rounded-lg border border-border-subtle">
            <div className="flex items-center gap-2 p-4" style={{ background: b.primaryColor }}>
              {b.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={b.logoUrl} alt={t('branding.logoAlt')} className="h-6" />
              ) : (
                <span className="font-display text-lg font-medium text-white">{b.productName}</span>
              )}
            </div>
            <div className="space-y-2 p-4">
              <div className="h-2 w-3/4 rounded-full bg-white/20" />
              <div className="h-2 w-1/2 rounded-full bg-white/20" />
              <button className="mt-2 rounded-md px-3 py-1.5 text-sm font-medium text-anthracite-950" style={{ background: b.accentColor }}>
                {t('branding.signIn')}
              </button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function contrast(a:string,b:string) {
  const lum=(color:string)=>{
    const rgb=(color.match(/[a-f0-9]{2}/gi)??[]).map(hex=>parseInt(hex,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    return 0.2126*rgb[0]! + 0.7152*rgb[1]! + 0.0722*rgb[2]!;
  };
  const x=lum(a),y=lum(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
