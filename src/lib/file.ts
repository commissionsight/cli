/**
 * File loading (plan §9.3). The server derives `originalFilename` from the
 * multipart part name, so the CLI must wrap bytes in a `File` carrying the
 * basename — never a bare Blob. Also: mime sniffing + short content hash for
 * idempotency keys.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { CliError, UsageError, EXIT } from '../errors.js';

const MIME: Record<string, string> = {
  '.csv': 'text/csv',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
};

export function sniffMime(path: string): string {
  const ext = extname(path).toLowerCase();
  const mime = MIME[ext];
  if (!mime) {
    throw new UsageError(
      `unsupported file type: ${ext || '(none)'} (expected .csv or .xlsx) for ${basename(path)}`,
    );
  }
  return mime;
}

/** Read a file from disk into a `File` with its basename + sniffed mime. */
export function loadFile(path: string): File {
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new CliError(`file not found: ${path}`, EXIT.NOTFOUND);
  }
  const type = sniffMime(path);
  const buf = readFileSync(path);
  // Wrap in a Uint8Array view so the global File constructor accepts it.
  return new File([new Uint8Array(buf)], basename(path), { type });
}

/** First 8 hex chars of the SHA-256 of a file's contents (idempotency keys). */
export function sha8(path: string): string {
  if (!existsSync(path)) throw new CliError(`file not found: ${path}`, EXIT.NOTFOUND);
  const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
  return hash.slice(0, 8);
}

export function sha8OfBuffer(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex').slice(0, 8);
}
