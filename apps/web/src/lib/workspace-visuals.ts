import {
  AppWindow,
  Briefcase,
  Code2,
  Globe,
  type LucideIcon,
  MessagesSquare, Monitor, MonitorSmartphone,
  Palette,
  ShieldHalf,
} from 'lucide-react';

/**
 * Per-category visual identity for the workspace launcher. Gives the catalog a
 * Kasm-style colour-coded grid — every Browser is steel-blue, every Dev tool is
 * green, etc. — so users navigate by colour and icon at a glance.
 *
 * The accent is a single hex; the card derives its tints from it via `color-mix`
 * so the palette stays cohesive and the hero never becomes a heavy flat fill
 * ("gold is ink, not paint" — colour lives only in the app tile).
 */
export interface CategoryVisual {
  Icon: LucideIcon;
  /** Accent hex used to derive the hero gradient + glow. */
  accent: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  Browsers: { Icon: Globe, accent: '#45b6ff' },
  Communication: { Icon: MessagesSquare, accent: '#f68fb2' },
  Programming: { Icon: Code2, accent: '#38d6bb' },
  'Remote Desktop': { Icon: MonitorSmartphone, accent: '#f5ad5f' },
  Development: { Icon: Code2, accent: '#39d5ae' },
  Security: { Icon: ShieldHalf, accent: '#ff9176' },
  Creative: { Icon: Palette, accent: '#e28ffc' },
  Productivity: { Icon: Briefcase, accent: '#3dd6c6' },
  Desktops: { Icon: Monitor, accent: '#977fff' },
};

const FALLBACK: CategoryVisual = { Icon: AppWindow, accent: '#9068ed' };

export function categoryVisual(category: string): CategoryVisual {
  return CATEGORY_VISUALS[category] ?? FALLBACK;
}
