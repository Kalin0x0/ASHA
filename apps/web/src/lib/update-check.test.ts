import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadFeed(url = '') {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_UPDATE_FEED_URL', url);
  return import('./update-check');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('release checks', () => {
  it('distinguishes an unconfigured feed from a confirmed version', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { checkForUpdates } = await loadFeed();
    expect(await checkForUpdates()).toMatchObject({ configured: false, updateAvailable: false });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never counts a malformed response or server failure as a successful check', async () => {
    const { checkForUpdates } = await loadFeed('https://example.test/releases');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({}) })
        .mockResolvedValueOnce({ ok: false, status: 503 }),
    );
    await expect(checkForUpdates()).rejects.toThrow('Invalid release version');
    await expect(checkForUpdates()).rejects.toThrow('503');
  });

  it('keeps the update available until the installed build changes', async () => {
    const { checkForUpdates } = await loadFeed('https://example.test/releases');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ tag_name: 'v999.0.0' }) }));
    const check = await checkForUpdates();
    expect(check).toMatchObject({ configured: true, latest: '999.0.0', updateAvailable: true });
    expect(await checkForUpdates()).toEqual(check);
  });
});
