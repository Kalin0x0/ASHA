import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachPhoneTurn, enterFullscreen } from './phone-turn';

/** A phone reduced to what the module touches: a screen that turns, and a
 *  browser that grants, refuses or lacks fullscreen. */
function phone({ side = 412, coarse = true, fullscreen = 'granted' as 'granted' | 'refused' | 'missing' } = {}) {
  const orientation = Object.assign(new EventTarget(), {
    type: 'portrait-primary',
    lock: vi.fn(() => Promise.resolve()),
  });
  const doc = Object.assign(new EventTarget(), {
    fullscreenEnabled: fullscreen !== 'missing',
    fullscreenElement: null as unknown,
  });
  const show = (el: unknown) => {
    doc.fullscreenElement = el;
    doc.dispatchEvent(new Event('fullscreenchange'));
  };
  const root = {
    requestFullscreen: vi.fn(async () => {
      if (fullscreen !== 'granted') throw new TypeError('refused');
      show(root);
    }),
  };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', {
    screen: { width: side, height: 915, orientation },
    matchMedia: () => ({ matches: coarse }),
  });

  const calls = { leave: vi.fn(() => show(null)), onRefused: vi.fn(), onUpright: vi.fn() };
  let ready = true;
  const detach = attachPhoneTurn({ root: root as unknown as HTMLElement, ready: () => ready, ...calls });
  const turn = async (type: 'landscape-primary' | 'portrait-primary' | 'portrait-secondary') => {
    orientation.type = type;
    orientation.dispatchEvent(new Event('change'));
    await new Promise((done) => setTimeout(done, 0));
  };
  return { root, orientation, show, turn, detach, setReady: (on: boolean) => (ready = on), ...calls };
}

afterEach(() => vi.unstubAllGlobals());

describe('attachPhoneTurn', () => {
  it('goes fullscreen sideways and comes back upright', async () => {
    const p = phone();
    await p.turn('landscape-primary');
    expect(p.root.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(p.leave).not.toHaveBeenCalled();
    await p.turn('portrait-primary');
    expect(p.leave).toHaveBeenCalledTimes(1);
    expect(p.onUpright).toHaveBeenCalledTimes(1);
  });

  it('leaves fullscreen the user asked for alone', async () => {
    const p = phone();
    p.show(p.root);
    await p.turn('landscape-primary');
    await p.turn('portrait-primary');
    expect(p.root.requestFullscreen).not.toHaveBeenCalled();
    expect(p.leave).not.toHaveBeenCalled();
  });

  it('no longer owns a fullscreen the user has left in between', async () => {
    const p = phone();
    await p.turn('landscape-primary');
    p.show(null);
    p.show(p.root);
    await p.turn('portrait-primary');
    expect(p.leave).not.toHaveBeenCalled();
  });

  it('leaves again when the phone was turned back before the browser got there', async () => {
    const p = phone();
    p.orientation.type = 'landscape-primary';
    p.orientation.dispatchEvent(new Event('change'));
    await p.turn('portrait-primary');
    expect(p.leave).toHaveBeenCalled();
  });

  it.each(['refused', 'missing'] as const)('says so when fullscreen is %s', async (fullscreen) => {
    const p = phone({ fullscreen });
    await p.turn('landscape-primary');
    expect(p.onRefused).toHaveBeenCalledTimes(1);
    await p.turn('portrait-primary');
    expect(p.leave).not.toHaveBeenCalled();
    expect(p.onUpright).toHaveBeenCalledTimes(1);
  });

  it('stays out of the way without a desktop to show', async () => {
    const p = phone();
    p.setReady(false);
    await p.turn('landscape-primary');
    expect(p.root.requestFullscreen).not.toHaveBeenCalled();
    expect(p.onRefused).not.toHaveBeenCalled();
  });

  it.each([
    ['tablets', { side: 800 }],
    ['computers', { coarse: false }],
  ])('ignores %s', async (_, device) => {
    const p = phone(device);
    await p.turn('landscape-primary');
    expect(p.root.requestFullscreen).not.toHaveBeenCalled();
  });

  it('stops listening once detached', async () => {
    const p = phone();
    p.detach();
    await p.turn('landscape-primary');
    expect(p.root.requestFullscreen).not.toHaveBeenCalled();
  });
});

describe('enterFullscreen', () => {
  it('turns the picture sideways on a phone only', async () => {
    const small = phone();
    await enterFullscreen(small.root as unknown as HTMLElement);
    expect(small.orientation.lock).toHaveBeenCalledWith('landscape');
    const tablet = phone({ side: 800 });
    await enterFullscreen(tablet.root as unknown as HTMLElement);
    expect(tablet.orientation.lock).not.toHaveBeenCalled();
  });

  it('is content with fullscreen where the orientation cannot be locked', async () => {
    const p = phone();
    p.orientation.lock.mockRejectedValueOnce(new Error('not supported'));
    await expect(enterFullscreen(p.root as unknown as HTMLElement)).resolves.toBeUndefined();
  });
});
