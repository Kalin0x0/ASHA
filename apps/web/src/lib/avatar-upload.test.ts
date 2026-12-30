import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileToAvatarDataUrl } from './avatar-upload';

const JPEG = 'data:image/jpeg;base64,b3V0';
let loaded: string[];
let decodes: boolean;
let drawn: unknown[][];

class FakeReader {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL(file: File) {
    this.result = `data:${file.type};base64,aW4=`;
    queueMicrotask(() => this.onload?.());
  }
}

class FakeImage {
  width = 1200;
  height = 800;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(value: string) {
    loaded.push(value);
    queueMicrotask(() => (decodes ? this.onload?.() : this.onerror?.()));
  }
}

const photo = (type = 'image/png', bytes = 4) => new File([new Uint8Array(bytes)], 'me', { type });

beforeEach(() => {
  loaded = [];
  drawn = [];
  decodes = true;
  vi.stubGlobal('FileReader', FakeReader);
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ fillRect: () => {}, drawImage: (...args: unknown[]) => drawn.push(args.slice(1)) }),
      toDataURL: () => JPEG,
    }),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('fileToAvatarDataUrl', () => {
  it('loads the photo from a source the CSP allows', async () => {
    await expect(fileToAvatarDataUrl(photo())).resolves.toBe(JPEG);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatch(/^data:image\/png/);
  });

  it('crops the middle square out of a wide photo', async () => {
    await fileToAvatarDataUrl(photo());
    expect(drawn).toEqual([[200, 0, 800, 800, 0, 0, 256, 256]]);
  });

  it('names the reason when a file cannot be used', async () => {
    await expect(fileToAvatarDataUrl(photo('application/pdf'))).rejects.toThrow('not-an-image');
    await expect(fileToAvatarDataUrl(photo('image/png', 8 * 1024 * 1024 + 1))).rejects.toThrow('too-large');
    decodes = false;
    await expect(fileToAvatarDataUrl(photo())).rejects.toThrow('decode-failed');
  });
});
