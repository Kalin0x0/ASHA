'use client';

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { KEYSYMS } from '@/lib/touch-keyboard';
import { cn } from '@/lib/utils';

/**
 * The keys a phone keyboard does not have.
 *
 * Soft keyboards give you letters and little else, so Esc, Tab, the arrows and
 * every modifier combination are unreachable on a touch device. This bar sits
 * directly above the soft keyboard and holds the modifiers as "sticky": tap
 * Ctrl, then tap C, and the desktop receives Ctrl+C with the modifier released
 * afterwards, the way phone keyboards handle Shift. The C comes from the phone's
 * own keyboard, not from here, so the held state lives with the viewer (see
 * lib/sticky-modifiers).
 */

const MODIFIERS = [
  { keysym: KEYSYMS.CTRL, label: 'Ctrl' },
  { keysym: KEYSYMS.ALT, label: 'Alt' },
  { keysym: KEYSYMS.SHIFT, label: 'Shift' },
  { keysym: KEYSYMS.SUPER, label: 'Win' },
] as const;

const ARROWS = [
  { keysym: KEYSYMS.LEFT, icon: ArrowLeft, label: 'Left' },
  { keysym: KEYSYMS.UP, icon: ArrowUp, label: 'Up' },
  { keysym: KEYSYMS.DOWN, icon: ArrowDown, label: 'Down' },
  { keysym: KEYSYMS.RIGHT, icon: ArrowRight, label: 'Right' },
] as const;

function Key({
  children,
  onPress,
  active,
  wide,
  compact,
  label,
}: {
  children: React.ReactNode;
  onPress: () => void;
  active?: boolean;
  wide?: boolean;
  compact?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      // onClick only. A touchstart handler would fire a second time via the
      // browser's compatibility click, and the usual preventDefault() cure does
      // not work here: React registers touchstart passively at the root, so the
      // cancel is discarded and every key would be sent twice — which for a
      // sticky modifier means pressed and immediately released, i.e. never held.
      // The viewport is width=device-width, so there is no tap delay to avoid.
      //
      // Cancelling mousedown is still right and still works (it is not passive):
      // it stops the bar taking focus off the sink, which would close the soft
      // keyboard the moment a modifier is tapped.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-lg border px-3 text-xs font-medium transition-colors ring-gold-focus',
        compact ? 'h-9' : 'h-11',
        wide && 'px-4',
        active
          ? 'border-gold-500/45 bg-gold-500/20 text-gold-700 dark:text-gold-200'
          : 'border-border-subtle bg-secondary text-muted-foreground active:bg-secondary/70',
      )}
    >
      {children}
    </button>
  );
}

export function TouchKeyBar({
  held,
  onModifier,
  onKey,
  onCtrlAltDel,
  onHide,
  compact = false,
}: {
  /** Keysyms of the modifiers currently held. */
  held: number[];
  onModifier: (keysym: number) => void;
  onKey: (keysym: number) => void;
  onCtrlAltDel: () => void;
  onHide: () => void;
  /** Lower keys, for a phone held sideways where every pixel of height counts. */
  compact?: boolean;
}) {
  const t = useTranslations('viewer');

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-border-subtle bg-[var(--surface-1)] px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        compact ? 'py-1' : 'pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2',
      )}
    >
      <Key compact={compact} label={t('connect.touch.hideKeyboard')} onPress={onHide}>
        <ChevronDown className="size-4" />
      </Key>
      <span aria-hidden className="h-6 w-px shrink-0 bg-border-subtle" />
      <Key compact={compact} label="Escape" onPress={() => onKey(KEYSYMS.ESCAPE)}>
        Esc
      </Key>
      <Key compact={compact} label="Tab" onPress={() => onKey(KEYSYMS.TAB)}>
        Tab
      </Key>
      {MODIFIERS.map((m) => (
        <Key
          key={m.label}
          compact={compact}
          label={m.label}
          active={held.includes(m.keysym)}
          onPress={() => onModifier(m.keysym)}
        >
          {m.label}
        </Key>
      ))}
      {ARROWS.map((a) => (
        <Key key={a.label} compact={compact} label={a.label} onPress={() => onKey(a.keysym)}>
          <a.icon className="size-4" />
        </Key>
      ))}
      <Key compact={compact} label="Delete" onPress={() => onKey(KEYSYMS.DELETE)}>
        Del
      </Key>
      <Key compact={compact} label={t('connect.toolbar.ctrlAltDel')} wide onPress={onCtrlAltDel}>
        Ctrl+Alt+Del
      </Key>
    </div>
  );
}
