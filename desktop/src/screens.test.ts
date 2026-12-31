import { expect, it } from 'vitest';
import { describeScreens, middlesOf, readScreenPoints, screensAt } from './screens';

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

it('finds the screens the desktop window names, and none when it fills all of them', () => {
  const toPixels = ({ x, y }: { x: number; y: number }) => (x >= 0 ? { x: x * 1.5, y: y * 1.5 } : { x, y });
  expect(screensAt([{ x: 1280, y: 800 }], [LAPTOP, LEFT], toPixels)).toEqual(['11']);
  expect(screensAt([{ x: -960, y: 440 }], [LAPTOP, LEFT], toPixels)).toEqual(['22']);
  expect(screensAt([{ x: 1280, y: 800 }, { x: -960, y: 440 }], [LAPTOP, LEFT], toPixels)).toEqual([]);
});

it('reads the points of a report and nothing else', () => {
  expect(readScreenPoints('screens 1720,720;-960,657')).toEqual([{ x: 1720, y: 720 }, { x: -960, y: 657 }]);
  for (const line of ['screens', 'screens ', 'screens 1,2;', 'screens a,b', 'connected', 'screens 1,2 3']) {
    expect(readScreenPoints(line)).toBeNull();
  }
});
