'use client';

import { useId, type ReactNode } from 'react';
import { List, SquarePen } from 'lucide-react';
import { useAudit } from '@/components/audit-ui';

/** Keep both panels mounted. Navigating to the list must not discard unsaved fields. */
export function ManagementPanels({
  children,
  labels,
  stacked = false,
}: {
  children: [ReactNode, ReactNode];
  labels: [string, string];
  stacked?: boolean;
}) {
  const id = useId();
  const ux = useAudit();
  return (
    <div className="panel-pair" data-stacked={stacked}>
      <nav className="panel-shortcuts" aria-label={ux('sectionJump')}>
        {labels.map((label, index) => {
          const Icon = index === 0 ? List : SquarePen;
          return (
            <button
              type="button"
              key={index}
              aria-controls={id + index}
              onClick={() => {
                const panel = document.getElementById(id + index);
                panel?.focus({ preventScroll: true });
                panel?.scrollIntoView({ block: 'start' });
              }}
            >
              <Icon size={15} aria-hidden />
              {label}
            </button>
          );
        })}
      </nav>
      <div className="panel-columns">
        {children.map((child, index) => (
          <section
            className="scroll-mt-4 min-w-0 rounded-2xl"
            aria-label={labels[index]}
            id={id + index}
            key={index}
            tabIndex={-1}
          >
            {child}
          </section>
        ))}
      </div>
    </div>
  );
}
