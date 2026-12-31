import type { DesktopScreen } from './bridge';
import type { ScreenPoint } from './window-settings';

/** The part of Electron's Display that matters here. */
interface Display {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

type ToPixels = (point: ScreenPoint) => ScreenPoint;

/** Scaled sizes are rounded: 2560 pixels at 150 % come as 1707. No screen has an odd number of them. */
const pixels = (size: number, scaleFactor: number) => 2 * Math.round((size * scaleFactor) / 2);

export function describeScreens(displays: Display[], primaryId: number): DesktopScreen[] {
  return displays.map(({ id, bounds, scaleFactor }) => ({
    id: String(id),
    ...bounds,
    pixelWidth: pixels(bounds.width, scaleFactor),
    pixelHeight: pixels(bounds.height, scaleFactor),
    primary: id === primaryId,
  }));
}

/**
 * The middle of every chosen screen in real pixels, which is how the desktop window
 * recognises them. A screen that is no longer connected is left out.
 */
export function middlesOf(ids: readonly string[], displays: Display[], toPixels: ToPixels): ScreenPoint[] {
  return displays.filter((d) => ids.includes(String(d.id))).map((d) => middleOf(d, toPixels));
}

/** The other way round: the screens the desktop window names, or none if those are all there are. */
export function screensAt(points: ScreenPoint[], displays: Display[], toPixels: ToPixels): string[] {
  const middles = displays.map((d) => ({ id: String(d.id), ...middleOf(d, toPixels) }));
  const ids = new Set<string>();
  for (const p of points) {
    const away = (m: ScreenPoint) => Math.hypot(m.x - p.x, m.y - p.y);
    const [nearest] = [...middles].sort((a, b) => away(a) - away(b));
    if (nearest) ids.add(nearest.id);
  }
  return ids.size < displays.length ? [...ids] : [];
}

/** What the desktop window reports, "screens 1720,720;-960,657", or null for any other line. */
export function readScreenPoints(line: string): ScreenPoint[] | null {
  if (!/^screens -?\d{1,6},-?\d{1,6}(;-?\d{1,6},-?\d{1,6})*$/.test(line)) return null;
  return line
    .slice('screens '.length)
    .split(';')
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return { x: x!, y: y! };
    });
}

function middleOf({ bounds: b }: Display, toPixels: ToPixels): ScreenPoint {
  const { x, y } = toPixels({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
  return { x: Math.round(x), y: Math.round(y) };
}
