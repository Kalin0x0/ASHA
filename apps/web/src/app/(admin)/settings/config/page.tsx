'use client';

import { useAudit } from '@/components/audit-ui';
import { Download, FileJson, Loader2, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/composite/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { exportConfig, importConfig } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function ConfigPage() {
  const ux = useAudit();
  const t = useTranslations('settings');
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [payload, setDraft] = useState('');
  const [diff,setDiff]=useState<string[]>();
  const setPayload=(v:string)=>{setDraft(v);setDiff(undefined)};

  const onExport = async () => {
    setExporting(true);
    try {
      const config = await exportConfig();
      const json = JSON.stringify(config, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `asha-config-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);

      toast.success(t('config.toasts.exported'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('config.toasts.exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const onImport = async () => {
    let parsed: { version?:number; branding?: unknown; settings?: unknown };
    try {
      parsed = JSON.parse(payload);
    } catch {
      toast.error(t('config.toasts.invalidJson'));
      return;
    }
    if(!parsed || typeof parsed!=='object' || Array.isArray(parsed) || (parsed.version!=null&&parsed.version!==1) ||
       (Array.isArray(parsed.settings) && (parsed.settings.length>100 || new Set(parsed.settings.map(v=>v?.key)).size!==parsed.settings.length)) ||
       (parsed.branding!=null && Object.entries(parsed.branding).some(([k,v])=>!['productName','logoUrl','faviconUrl','loginBackgroundUrl','primaryColor','accentColor','customCss'].includes(k) || typeof v!=='string' || (k.endsWith('Color') && !/^#[0-9a-f]{6}$/i.test(v)))) ||
       (parsed.settings!=null && (!Array.isArray(parsed.settings) || parsed.settings.some(s=>!s || typeof s.key!=='string' || !s.key.trim() || !Object.hasOwn(s,'value')))) ||
       (parsed.branding!=null && (typeof parsed.branding!=='object' || Array.isArray(parsed.branding))) ||
       (!Object.keys(parsed.branding??{}).length && !(Array.isArray(parsed.settings)&&parsed.settings.length))) {
      toast.error(t('config.toasts.invalidJson'));return;
    }
    setImporting(true);
    try {
      const current=await exportConfig();
      const changes:string[]=[];
      const compare=(key:string,prev:unknown,next:unknown)=>{
        if(JSON.stringify(prev)!==JSON.stringify(next)){
          const mask=/pass|token|key|secret|credential/i.test(key) || typeof next==='object' || typeof prev==='object';
          changes.push(key+' · '+(mask?'•••':(JSON.stringify(prev)??'—')+' → '+JSON.stringify(next)));
        }
      };
      for(const [key,value] of Object.entries(parsed.branding??{})) compare('branding.'+key,current.branding?.[key as keyof typeof current.branding],value);
      if(Array.isArray(parsed.settings)) for(const row of parsed.settings) compare(row.key,current.settings.find(r=>r.key===row.key)?.value,row.value);
      if(!changes.length){setDiff([]);return;}
      if(JSON.stringify(diff)!==JSON.stringify(changes)){setDiff(changes);return;}
      await importConfig({
        branding: (parsed.branding ?? undefined) as Record<string, never> | undefined,
        settings: parsed.settings as { key: string; value: unknown }[] | undefined,
      });
      setPayload('');
      toast.success(t('config.toasts.imported'), { description: t('config.toasts.importedDescription') });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('config.toasts.importFailed'));
    } finally {
      setImporting(false);
    }
  };

  const onFile = (file: File) => {
    setPayload('');
    if(!file.size){toast.error(ux('fileHint')); return}
    const reader = new FileReader();
    reader.onerror=()=>toast.error(ux('failed'));
    reader.onload = () => setPayload(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('config.title')}
        description={t('config.description')}
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('config.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card elevation={1} className="space-y-3 p-5">
          <div className="flex items-center gap-2">
            <Download className="size-5 text-gold-300" />
            <h2 className="font-display text-lg font-medium">{t('config.export')}</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            {t('config.exportHint')}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void onExport()} disabled={!isLive || exporting}>
            {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {t('config.exportConfig')}
          </Button>
        </Card>

        <Card elevation={1} className="space-y-3 p-5">
          <div className="flex items-center gap-2">
            <Upload className="size-5 text-gold-300" />
            <h2 className="font-display text-lg font-medium">{t('config.import')}</h2>
          </div>
          <p className="text-sm text-muted-foreground">{t('config.importHint')}</p>
          {diff && <div className="code-preview text-sm" role="status"><b>{diff.length?ux('fragments'):ux('noChanges')} · {diff.length}</b><pre dir="ltr" className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{diff.join('\n')}</pre>
          <Button size="sm" variant="ghost" onClick={()=>setDiff(undefined)}>{ux('cancel')}</Button></div>}
          <input
            type="file"
            aria-label={t('config.import')} disabled={importing} accept="application/json,.json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
            }}
            className="block w-full text-xs text-muted-foreground file:me-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs"
          />
          <Button size="sm" onClick={() => void onImport()} disabled={!isLive || importing || !payload.trim()}>
            {importing ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {diff?.length ? ux('apply') : ux('preview')}
          </Button>
        </Card>
      </div>

      <Card elevation={1} className="space-y-2 p-5">
        <div className="flex items-center gap-2">
          <FileJson className="size-5 text-gold-300" />
          <h2 className="font-display text-lg font-medium">{t('config.payload')}</h2>
        </div>
        <textarea dir="ltr" spellCheck={false}
          aria-label={t('config.payload')} disabled={importing} value={payload}
          onChange={(e) => setPayload(e.target.value)}
          rows={16}
          placeholder='{ "branding": { … }, "settings": [ { "key": "…", "value": … } ] }'
          className="w-full rounded-md border border-border-subtle bg-[var(--surface-1)] p-3 font-mono text-xs"
        />
      </Card>
    </div>
  );
}
