/**
 * Pasting a local image into the remote desktop. The browser hands an image on
 * the clipboard either as a file item on a `paste` event (Ctrl+V) or as a
 * `ClipboardItem` from the async Clipboard API (the toolbar Paste button). Both
 * can offer more than one type; we forward exactly one, so these pick it.
 */

/** Image types we forward, best first. PNG is lossless and the format every target app pastes. */
export const CLIPBOARD_IMAGE_MIME = ['image/png', 'image/webp', 'image/jpeg', 'image/gif', 'image/bmp'] as const;

/**
 * Largest image we push onto the remote clipboard. guacd sends it to the desktop
 * in acked chunks, so a very large paste crawls; past this we refuse and say so
 * rather than letting the session appear to hang.
 */
export const MAX_CLIPBOARD_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB

export function isForwardableImage(type: string | null | undefined): boolean {
  return !!type && type.toLowerCase().startsWith('image/');
}

/**
 * The best image mimetype to forward from the ones on offer, or null when none
 * is an image. Prefers {@link CLIPBOARD_IMAGE_MIME} in order, then any other
 * `image/*` type the source provides.
 */
export function pickImageMime(types: readonly string[]): string | null {
  const lower = types.map((t) => t.toLowerCase().trim());
  for (const pref of CLIPBOARD_IMAGE_MIME) {
    if (lower.includes(pref)) return pref;
  }
  return lower.find((t) => t.startsWith('image/')) ?? null;
}

/**
 * From the file items on a `paste` event, the single blob we forward — the one
 * whose type {@link pickImageMime} prefers. Null when none of them is an image.
 * Generic over `{ type }` so it is testable without a real File.
 */
export function pickImageBlob<T extends { type: string }>(blobs: readonly (T | null | undefined)[]): T | null {
  const images = blobs.filter((b): b is T => isForwardableImage(b?.type));
  if (!images.length) return null;
  const mime = pickImageMime(images.map((b) => b.type));
  return images.find((b) => b.type.toLowerCase().trim() === mime) ?? images[0] ?? null;
}

export function imageTooLarge(bytes: number, max: number = MAX_CLIPBOARD_IMAGE_BYTES): boolean {
  return bytes > max;
}
