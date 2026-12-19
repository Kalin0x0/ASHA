import type { DlpPolicy } from '@asha/events';

/**
 * The file-transfer switches the connection-proxy reads off a session record:
 * which way files may move through the ASHA drive of an RDP desktop. A workspace
 * that says nothing allows both, like every other DLP switch.
 */
export interface FileTransferSwitches {
  upload: boolean;
  download: boolean;
}

export function fileTransferFromDlp(dlp: unknown): FileTransferSwitches {
  const policy = (dlp && typeof dlp === 'object' ? dlp : {}) as DlpPolicy;
  return { upload: policy.uploads !== false, download: policy.downloads !== false };
}
