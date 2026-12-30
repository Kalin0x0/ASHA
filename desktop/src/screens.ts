import type { DesktopScreen } from './bridge';

/** The part of Electron's Display that matters here. */
interface Display {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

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
export function middlesOf(
  ids: readonly string[],
  displays: Display[],
  toPixels: (point: { x: number; y: number }) => { x: number; y: number },
): Array<{ x: number; y: number }> {
  return displays
    .filter((d) => ids.includes(String(d.id)))
    .map(({ bounds: b }) => toPixels({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }))
    .map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }));
}
