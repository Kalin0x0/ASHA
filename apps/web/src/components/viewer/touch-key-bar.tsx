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
 *
 * Upright the keys take two rows of seven, so that all of them are on screen;
 * in a single row the arrows and Delete sat past the edge, where nobody looked.
 * Sideways there is width for one row and no height for a second.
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
  layout,
  className,
  label,
}: {
  children: React.ReactNode;
  onPress: () => void;
  active?: boolean;
  layout: 'rows' | 'row' | 'compact';
  className?: string;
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
        'inline-flex items-center justify-center whitespace-nowrap rounded-lg border text-sm font-medium transition-colors ring-gold-focus',
        layout === 'compact' ? 'h-10' : 'h-11',
        layout === 'rows' ? 'min-w-0' : 'min-w-11 flex-auto px-2',
        active
          ? 'border-gold-500/45 bg-gold-500/20 text-gold-700 dark:text-gold-200'
          : 'border-border-subtle bg-secondary text-foreground active:bg-secondary/70',
        className,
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
  layout = 'row',
}: {
  /** Keysyms of the modifiers currently held. */
  held: number[];
  onModifier: (keysym: number) => void;
  onKey: (keysym: number) => void;
  onCtrlAltDel: () => void;
  onHide: () => void;
  /** Two rows on an upright phone, one where there is width for it, and lower
   *  keys on a phone held sideways, where every pixel of height counts. */
  layout?: 'rows' | 'row' | 'compact';
}) {
  const t = useTranslations('viewer');

  return (
    <div
      // A keyboard reads left to right in every language.
      dir="ltr"
      className={cn(
        'shrink-0 gap-1.5 border-t border-border-subtle bg-[var(--surface-1)] pl-[max(0.5rem,var(--cutout-left,0px))] pr-[max(0.5rem,var(--cutout-right,0px))] [zoom:var(--viewer-zoom,1)]',
        layout === 'rows'
          ? 'grid grid-cols-7'
          : 'flex items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        layout === 'compact' ? 'py-1' : 'pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2',
      )}
    >
      <Key layout={layout} label={t('connect.touch.hideKeyboard')} onPress={onHide}>
        <ChevronDown className="size-5" />
      </Key>
      <Key layout={layout} label="Escape" onPress={() => onKey(KEYSYMS.ESCAPE)}>
        Esc
      </Key>
      <Key layout={layout} label="Tab" onPress={() => onKey(KEYSYMS.TAB)}>
        Tab
      </Key>
      {MODIFIERS.map((m) => (
        <Key
          key={m.label}
          layout={layout}
          label={m.label}
          active={held.includes(m.keysym)}
          onPress={() => onModifier(m.keysym)}
        >
          {m.label}
        </Key>
      ))}
      {ARROWS.map((a) => (
        <Key key={a.label} layout={layout} label={a.label} onPress={() => onKey(a.keysym)}>
          <a.icon className="size-5" />
        </Key>
      ))}
      <Key layout={layout} label="Delete" onPress={() => onKey(KEYSYMS.DELETE)}>
        Del
      </Key>
      <Key layout={layout} label={t('connect.toolbar.ctrlAltDel')} className="col-span-2 text-[13px]" onPress={onCtrlAltDel}>
        Ctrl+Alt+Del
      </Key>
    </div>
  );
}
