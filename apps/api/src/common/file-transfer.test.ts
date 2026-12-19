import { describe, expect, it } from 'vitest';
import { fileTransferFromDlp } from './file-transfer';

describe('fileTransferFromDlp', () => {
  it('allows both ways unless the workspace switches one off', () => {
    expect(fileTransferFromDlp(undefined)).toEqual({ upload: true, download: true });
    expect(fileTransferFromDlp({})).toEqual({ upload: true, download: true });
    expect(fileTransferFromDlp({ uploads: false })).toEqual({ upload: false, download: true });
    expect(fileTransferFromDlp({ downloads: false, uploads: true })).toEqual({ upload: true, download: false });
  });

  it('reads a malformed policy as the default', () => {
    expect(fileTransferFromDlp('nope')).toEqual({ upload: true, download: true });
    expect(fileTransferFromDlp(null)).toEqual({ upload: true, download: true });
  });
});
