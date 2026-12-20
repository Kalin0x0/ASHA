import { describe, expect, it } from 'vitest';
import {
  CLIPBOARD_IMAGE_MIME,
  imageTooLarge,
  isForwardableImage,
  MAX_CLIPBOARD_IMAGE_BYTES,
  pickImageBlob,
  pickImageMime,
} from './clipboard-image';

describe('isForwardableImage', () => {
  it('accepts image types, case-insensitively, and nothing else', () => {
    expect(isForwardableImage('image/png')).toBe(true);
    expect(isForwardableImage('IMAGE/JPEG')).toBe(true);
    expect(isForwardableImage('text/plain')).toBe(false);
    expect(isForwardableImage('')).toBe(false);
    expect(isForwardableImage(null)).toBe(false);
    expect(isForwardableImage(undefined)).toBe(false);
  });
});

describe('pickImageMime', () => {
  it('prefers PNG over the other offered image types', () => {
    expect(pickImageMime(['image/jpeg', 'image/png', 'text/html'])).toBe('image/png');
  });

  it('keeps the preference order when PNG is absent', () => {
    expect(pickImageMime(['image/bmp', 'image/jpeg'])).toBe('image/jpeg');
    expect(pickImageMime(['image/gif', 'image/bmp'])).toBe('image/gif');
  });

  it('falls back to any other image type', () => {
    expect(pickImageMime(['text/plain', 'image/heic'])).toBe('image/heic');
  });

  it('is case- and whitespace-insensitive', () => {
    expect(pickImageMime([' Image/PNG '])).toBe('image/png');
  });

  it('returns null when nothing is an image', () => {
    expect(pickImageMime(['text/plain', 'text/html'])).toBeNull();
    expect(pickImageMime([])).toBeNull();
  });

  it('every known type resolves to itself', () => {
    for (const m of CLIPBOARD_IMAGE_MIME) expect(pickImageMime([m])).toBe(m);
  });
});

describe('pickImageBlob', () => {
  it('returns the preferred image and ignores null and non-image items', () => {
    const png = { type: 'image/png', size: 10 };
    const jpeg = { type: 'image/jpeg', size: 20 };
    expect(pickImageBlob([null, { type: 'text/plain', size: 5 }, jpeg, png])).toBe(png);
  });

  it('returns null when there is no image', () => {
    expect(pickImageBlob([null, undefined, { type: 'text/plain', size: 5 }])).toBeNull();
    expect(pickImageBlob([])).toBeNull();
  });

  it('returns the only image when it is not in the preference list', () => {
    const heic = { type: 'image/heic', size: 1 };
    expect(pickImageBlob([heic])).toBe(heic);
  });
});

describe('imageTooLarge', () => {
  it('is true only above the cap', () => {
    expect(imageTooLarge(MAX_CLIPBOARD_IMAGE_BYTES)).toBe(false);
    expect(imageTooLarge(MAX_CLIPBOARD_IMAGE_BYTES + 1)).toBe(true);
    expect(imageTooLarge(5, 4)).toBe(true);
    expect(imageTooLarge(4, 4)).toBe(false);
  });
});
