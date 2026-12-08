import type { Scope } from './resources';

/**
 * Revoking right after click() can cancel the download in Safari/Firefox,
 * so URLs live this long (or until the scope is disposed, whichever is first).
 */
export const REVOKE_AFTER_MS = 30_000;

export function downloadBlob(name: string, blob: Blob, scope: Scope): void {
  const url = scope.objectUrl(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  const timer = setTimeout(() => scope.revoke(url), REVOKE_AFTER_MS);
  const off = scope.onDispose(() => clearTimeout(timer));
  setTimeout(off, REVOKE_AFTER_MS);
}

export interface NamedBlob {
  name: string;
  blob: Blob;
}

/**
 * Browsers throttle bursts of downloads, so files go out one at a time.
 * Stops early if the scope is disposed or `signal` aborts.
 */
export async function downloadSequential(files: readonly NamedBlob[], scope: Scope, delayMs = 300, signal?: AbortSignal): Promise<number> {
  let sent = 0;
  for (const [i, file] of files.entries()) {
    if (scope.disposed || signal?.aborted) break;
    if (i > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (scope.disposed || signal?.aborted) break;
    downloadBlob(file.name, file.blob, scope);
    sent++;
  }
  return sent;
}
