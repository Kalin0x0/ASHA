import { expect, it } from 'vitest';
import { describeScreens, middlesOf } from './screens';

// A laptop with 2560 x 1600 at 150 % with a screen at 100 % to its left.
const LAPTOP = { id: 11, bounds: { x: 0, y: 0, width: 1707, height: 1067 }, scaleFactor: 1.5 };
const LEFT = { id: 22, bounds: { x: -1920, y: -100, width: 1920, height: 1080 }, scaleFactor: 1 };

it('describes the screens with their place and their real size', () => {
  expect(describeScreens([LAPTOP, LEFT], 11)).toEqual([
    { id: '11', x: 0, y: 0, width: 1707, height: 1067, pixelWidth: 2560, pixelHeight: 1600, primary: true },
    { id: '22', x: -1920, y: -100, width: 1920, height: 1080, pixelWidth: 1920, pixelHeight: 1080, primary: false },
  ]);
});

it('points at the chosen screens in real pixels and skips the ones that are gone', () => {
  const toPixels = ({ x, y }: { x: number; y: number }) => (x >= 0 ? { x: x * 1.5, y: y * 1.5 } : { x, y });
  expect(middlesOf(['11', '22', '33'], [LAPTOP, LEFT], toPixels)).toEqual([
    { x: 1281, y: 801 },
    { x: -960, y: 440 },
  ]);
  expect(middlesOf([], [LAPTOP, LEFT], toPixels)).toEqual([]);
});
