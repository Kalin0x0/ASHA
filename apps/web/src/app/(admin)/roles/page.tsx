'use client';

import { useAudit } from '@/components/audit-ui';
import {
  expandRole,
  PERMISSION_CATALOG,
  PERMISSION_KEYS,
  SUPER_ADMIN,
  SYSTEM_ROLE_MATRIX,
} from '@asha/rbac';
import { Check, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useEffect, useState } from 'react';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Card } from '@/components/ui/card';

const CATEGORIES = [...new Set(PERMISSION_CATALOG.map((p) => p.category))];

const ROLES = Object.entries(SYSTEM_ROLE_MATRIX).map(([name, def]) => ({
  name,
  keys: new Set(expandRole(def)),
  wildcard: def === SUPER_ADMIN,
}));

export default function RolesPage() {
  const ux = useAudit();
  const [first,setFirst]=useState('');
  const [second,setSecond]=useState('');
  useEffect(()=>{
    if(window.matchMedia('(max-width: 640px)').matches) setFirst(ROLES[0]?.name??'');
  },[]);
  const shown=ROLES.filter(role=>!first||role.name===first||role.name===second);
  const t = useTranslations('access');

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('roles.title')}
        description={t('roles.description')}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {ROLES.map((r) => (
          <StatCard
            key={r.name}
            label={t(`roles.roleNames.${r.name}`)}
            value={r.keys.size}
            suffix={`/ ${PERMISSION_KEYS.length}`}
            icon={ShieldCheck}
            primary={r.wildcard}
          />
        ))}
      </div>

      <Card elevation={1} className="overflow-hidden">
        <div className="flex flex-wrap gap-3 p-3">
          <label>{ux('role')} <select className="rounded border bg-card p-2" value={first} onChange={e=>{setFirst(e.target.value);setSecond('')}}>
            <option value="">{ux('all')}</option>
            {ROLES.map(r=><option key={r.name} value={r.name}>{t(`roles.roleNames.${r.name}`)}</option>)}
          </select></label>
          {first && <label>{ux('compare')} <select className="rounded border bg-card p-2" value={second} onChange={e=>setSecond(e.target.value)}>
            <option value="">—</option>
            {ROLES.filter(r=>r.name!==first).map(r=><option key={r.name} value={r.name}>{t(`roles.roleNames.${r.name}`)}</option>)}
          </select></label>}
        </div>
        <div tabIndex={0} role="region" aria-label={t('roles.title')} className="permission-grid max-h-[65dvh] overflow-auto">
          <table className={first?'w-full table-fixed text-sm':'w-full text-sm'}>
            <thead>
              <tr className="table-head">
                <th className="w-[44%] px-3 py-3 font-medium">{t('roles.table.permission')}</th>
                {shown.map((r) => (
                  <th key={r.name} className="px-4 py-3 text-center font-medium">
                    {t(`roles.roleNames.${r.name}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map((cat) => (
                <Fragment key={cat}>
                  <tr className="bg-secondary/30">
                    <td
                      colSpan={shown.length + 1}
                      className="px-5 py-2 text-xs font-semibold uppercase tracking-wider text-gold-300"
                    >
                      {t(`roles.categories.${cat}`)}
                    </td>
                  </tr>
                  {PERMISSION_CATALOG.filter((p) => p.category === cat).map((p) => (
                    <tr key={p.key} className="table-row">
                      <td className="px-5 py-2.5">
                        <p className="font-medium">{t(`roles.permissions.${p.key}`)}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">{p.key}</p>
                      </td>
                      {shown.map((r) => (
                        <td key={r.name} className="px-4 py-2.5 text-center">
                          {r.keys.has(p.key) ? (
                            <><Check className="mx-auto size-4 text-success" /><span className="sr-only">{ux('yes')}</span></>
                          ) : (
                            <span className="text-muted-foreground">{ux('no')}</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
