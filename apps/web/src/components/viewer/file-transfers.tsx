'use client';

import Guacamole, { type Client as GuacClient, type InputStream } from 'guacamole-common-js';
import { ArrowDown, ArrowUp, Check, CircleAlert, FolderUp, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useReducer, useRef, useState, type DragEvent, type RefObject } from 'react';
import { toast } from 'sonner';
import { sendFile, TransferError, transferErrorKey, transfersReducer, type Transfer } from '@/lib/file-transfer';
import { cn, formatBytes } from '@/lib/utils';

/** Progress repaints at most this often per transfer. */
const PROGRESS_MS = 150;

let nextId = 0;
const transferId = () => `t${(nextId += 1)}`;

/**
 * File transfer between this browser and the desktop's ASHA drive. Uploads go
 * one file after another; a file the desktop copies into the drive's Download
 * folder arrives here on its own and is saved.
 */
export function useFileTransfers(clientRef: RefObject<GuacClient | null>) {
  const t = useTranslations('viewer.connect.files');
  const [transfers, dispatch] = useReducer(transfersReducer, []);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const progress = () => {
    let last = 0;
    return (id: string, done: number) => {
      const now = performance.now();
      if (now - last < PROGRESS_MS) return;
      last = now;
      dispatch({ type: 'progress', id, done });
    };
  };

  const upload = useCallback((files: readonly File[]) => {
    for (const file of files) {
      const id = transferId();
      dispatch({
        type: 'add',
        transfer: { id, direction: 'upload', name: file.name, size: file.size, done: 0, state: 'queued' },
      });
      const report = progress();
      queue.current = queue.current.then(async () => {
        const client = clientRef.current;
        if (!client) {
          dispatch({ type: 'fail', id, error: 'failed' });
          return;
        }
        dispatch({ type: 'start', id });
        try {
          await sendFile(client, file, { onProgress: (sent) => report(id, sent) });
          dispatch({ type: 'complete', id });
        } catch (e) {
          dispatch({ type: 'fail', id, error: transferErrorKey(e instanceof TransferError ? e.code : null) });
        }
      });
    }
  }, [clientRef]);

  const receive = useCallback(
    (stream: InputStream, mimetype: string, filename: string) => {
      const id = transferId();
      dispatch({
        type: 'add',
        transfer: { id, direction: 'download', name: filename, size: null, done: 0, state: 'active' },
      });
      const reader = new Guacamole.BlobReader(stream, mimetype);
      const report = progress();
      reader.onprogress = () => report(id, reader.getLength());
      reader.onend = () => {
        dispatch({ type: 'complete', id });
        dispatch({ type: 'progress', id, done: reader.getLength() });
        saveBlob(reader.getBlob(), filename);
        toast.success(t('saved', { name: filename }));
      };
      // The stream starts on this answer to guacd's `file`.
      stream.sendAck('OK', 0);
    },
    [t],
  );

  const clear = useCallback(() => dispatch({ type: 'clear' }), []);
  return { transfers, upload, receive, clear };
}

/** Hand a received file to the browser's own download. */
function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Long enough for the browser to have started reading it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Drag files from the computer onto the desktop. */
export function useFileDrop(enabled: boolean, onFiles: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    if (!enabled) {
      depth.current = 0;
      setDragging(false);
    }
  }, [enabled]);

  const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const handlers = enabled
    ? {
        onDragEnter: (e: DragEvent) => {
          if (!carriesFiles(e)) return;
          e.preventDefault();
          depth.current += 1;
          setDragging(true);
        },
        onDragOver: (e: DragEvent) => {
          if (!carriesFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        },
        onDragLeave: (e: DragEvent) => {
          if (!carriesFiles(e)) return;
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setDragging(false);
        },
        onDrop: (e: DragEvent) => {
          if (!carriesFiles(e)) return;
          e.preventDefault();
          depth.current = 0;
          setDragging(false);
          const files = Array.from(e.dataTransfer.files);
          if (files.length) onFiles(files);
        },
      }
    : {};
  return { dragging, handlers };
}

export function DropOverlay({ visible }: { visible: boolean }) {
  const t = useTranslations('viewer.connect.files');
  return (
    <div
      aria-hidden={!visible}
      className={cn(
        'pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-gold-500/70 bg-anthracite-950/70 backdrop-blur-sm transition-opacity duration-200 motion-reduce:transition-none',
        visible ? 'opacity-100' : 'opacity-0',
      )}
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex size-12 items-center justify-center rounded-xl bg-gold-500/15 text-gold-300">
          <FolderUp className="size-6" />
        </span>
        <span className="font-display text-base font-semibold">{t('dropTitle')}</span>
        <span className="max-w-xs text-xs text-muted-foreground">{t('dropHint')}</span>
      </div>
    </div>
  );
}

/** The control panel's file section: upload button, where files go, and the list. */
export function FileTransferSection({
  canUpload,
  canDownload,
  transfers,
  onUpload,
  onClear,
}: {
  canUpload: boolean;
  canDownload: boolean;
  transfers: Transfer[];
  onUpload: (files: File[]) => void;
  onClear: () => void;
}) {
  const t = useTranslations('viewer.connect.files');
  const input = useRef<HTMLInputElement>(null);
  const finished = transfers.some((x) => x.state === 'completed' || x.state === 'failed');

  return (
    <section aria-labelledby="viewer-files-title" className="mt-3 rounded-lg border border-border-subtle bg-[var(--surface-2)] p-3">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-gold-500/10 text-gold-300">
          <FolderUp className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span id="viewer-files-title" className="block text-sm font-medium">
            {t('title')}
          </span>
          <span className="block text-[11px] text-muted-foreground">{t('drive')}</span>
        </span>
      </div>

      <ul className="mt-2 space-y-1 text-[11px] leading-snug text-muted-foreground">
        <li>{canUpload ? t('uploadHint') : t('uploadOff')}</li>
        <li>{canDownload ? t('downloadHint') : t('downloadOff')}</li>
      </ul>

      {canUpload && (
        <>
          <input
            ref={input}
            type="file"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length) onUpload(files);
            }}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-md border border-gold-500/40 bg-gold-500/10 px-3 py-2 text-sm font-medium text-gold-200 transition-colors hover:bg-gold-500/20 ring-gold-focus"
          >
            <Upload className="size-4" />
            {t('upload')}
          </button>
        </>
      )}

      {transfers.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{t('recent')}</span>
            {finished && (
              <button
                type="button"
                onClick={onClear}
                className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground ring-gold-focus"
              >
                {t('clear')}
              </button>
            )}
          </div>
          <ul aria-live="polite" className="space-y-1.5">
            {transfers.map((x) => (
              <TransferRow key={x.id} transfer={x} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function TransferRow({ transfer: x }: { transfer: Transfer }) {
  const t = useTranslations('viewer.connect.files');
  const Icon = x.direction === 'upload' ? ArrowUp : ArrowDown;
  const percent = x.size ? Math.min(100, Math.round((x.done / x.size) * 100)) : null;
  const status =
    x.state === 'failed'
      ? t(`errors.${x.error ?? 'failed'}`)
      : x.state === 'queued'
        ? t('queued')
        : x.state === 'completed'
          ? x.direction === 'upload'
            ? t('uploaded')
            : t('downloaded')
          : x.size
            ? `${formatBytes(x.done)} / ${formatBytes(x.size)}`
            : formatBytes(x.done);

  return (
    <li className="rounded-md border border-border-subtle bg-[var(--surface-1)] px-2.5 py-2">
      <div className="flex items-center gap-2">
        <Icon
          aria-label={x.direction === 'upload' ? t('directionUp') : t('directionDown')}
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 flex-1 truncate text-xs font-medium" title={x.name}>
          {x.name}
        </span>
        {x.state === 'completed' && <Check aria-hidden className="size-3.5 shrink-0 text-success" />}
        {x.state === 'failed' && <CircleAlert aria-hidden className="size-3.5 shrink-0 text-destructive" />}
      </div>
      {x.state === 'active' && (
        <div
          role="progressbar"
          aria-label={x.name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          className="mt-1.5 h-1 overflow-hidden rounded-full bg-secondary"
        >
          <div
            className={cn(
              'h-full rounded-full bg-gold-500 transition-[width] duration-150 motion-reduce:transition-none',
              percent === null && 'w-1/3 animate-pulse',
            )}
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      )}
      <p
        className={cn(
          'mt-1 truncate text-[10px] tabular-nums',
          x.state === 'failed' ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {status}
      </p>
    </li>
  );
}
