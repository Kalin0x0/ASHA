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
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  useEffect(() => {
    if (window.matchMedia('(max-width: 640px)').matches) setFirst(ROLES[0]?.name ?? '');
  }, []);
  const shown = ROLES.filter((role) => !first || role.name === first || role.name === second);
  const t = useTranslations('access');
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const matches = PERMISSION_CATALOG.filter((p) =>
    [p.key, t(`roles.categories.${p.category}`), t(`roles.permissions.${p.key}`)].some((label) =>
      label.toLowerCase().includes(term),
    ),
  );

  return (
    <div className="space-y-6">
      <PageHeader title={t('roles.title')} description={t('roles.description')} />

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
        <div className="filter-control p-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('roles.table.permission')}
            placeholder={ux('search') + ' · ' + t('roles.table.permission')}
            className="rounded border border-border p-2 text-sm"
          />
          <span role="status">
            {ux('results', { shown: matches.length, all: PERMISSION_CATALOG.length })}
          </span>
          <label>
            {ux('role')}{' '}
            <select
              className="rounded border bg-card p-2"
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                setSecond('');
              }}
            >
              <option value="">{ux('all')}</option>
              {ROLES.map((r) => (
                <option key={r.name} value={r.name}>
                  {t(`roles.roleNames.${r.name}`)}
                </option>
              ))}
            </select>
          </label>
          {first && (
            <label>
              {ux('compare')}{' '}
              <select
                className="rounded border bg-card p-2"
                value={second}
                onChange={(e) => setSecond(e.target.value)}
              >
                <option value="">—</option>
                {ROLES.filter((r) => r.name !== first).map((r) => (
                  <option key={r.name} value={r.name}>
                    {t(`roles.roleNames.${r.name}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-label={t('roles.title')}
          className="permission-grid max-h-[65dvh] overflow-auto"
        >
          <table className={first ? 'w-full table-fixed text-sm' : 'w-full text-sm'}>
            <thead>
              <tr className="table-head">
                <th scope="col" className="w-[44%] px-3 py-3 font-medium">
                  {t('roles.table.permission')}
                </th>
                {shown.map((r) => (
                  <th scope="col" key={r.name} className="px-4 py-3 text-center font-medium">
                    {t(`roles.roleNames.${r.name}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!matches.length && (
                <tr>
                  <td className="p-5" colSpan={shown.length + 1}>
                    {ux('noMatch')}{' '}
                    <button className="underline" onClick={() => setQuery('')}>
                      {ux('reset')}
                    </button>
                  </td>
                </tr>
              )}
              {CATEGORIES.filter((cat) => matches.some((p) => p.category === cat)).map((cat) => (
                <Fragment key={cat}>
                  <tr className="bg-secondary/30">
                    <td
                      colSpan={shown.length + 1}
                      className="px-5 py-2 text-xs font-semibold uppercase tracking-wider text-gold-300"
                    >
                      {t(`roles.categories.${cat}`)}
                    </td>
                  </tr>
                  {matches
                    .filter((p) => p.category === cat)
                    .map((p) => (
                      <tr
                        key={p.key}
                        data-difference={
                          !!second && new Set(shown.map((r) => r.keys.has(p.key))).size > 1
                        }
                        className="table-row"
                      >
                        <td className="px-5 py-2.5">
                          <p className="font-medium">{t(`roles.permissions.${p.key}`)}</p>
                          <p className="font-mono text-[11px] text-muted-foreground">{p.key}</p>
                        </td>
                        {shown.map((r) => (
                          <td key={r.name} className="px-4 py-2.5 text-center">
                            {r.keys.has(p.key) ? (
                              <>
                                <Check className="mx-auto size-4 text-success" />
                                <span className="sr-only">{ux('yes')}</span>
                              </>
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
