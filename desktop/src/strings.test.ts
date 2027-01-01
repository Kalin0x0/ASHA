import { describe, expect, it } from 'vitest';
import { stringsFor } from './strings';

describe('the words for an update', () => {
  it('are the same on both systems when the app updates itself', () => {
    for (const language of ['en', 'de', 'fa'] as const) {
      const windows = stringsFor(language);
      const mac = stringsFor(language, true);
      expect(mac.updateReadyDetail).toBe(windows.updateReadyDetail);
      expect(mac.restartNow).toBe(windows.restartNow);
      expect(mac.keepInTray).not.toBe(windows.keepInTray);
    }
  });

  it('ask for a download when it cannot', () => {
    expect(stringsFor('de', true, false).restartNow).toBe('Herunterladen');
    expect(stringsFor('en', true, false).updateReadyDetail).toContain('Applications');
  });
});
