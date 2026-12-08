/**
 * Tracks what a view holds (object URLs, workers, canvases…) so it can all be
 * released at once — on unmount and on "Стереть сейчас".
 *
 * Releasing drops our references and revokes URLs; the browser's garbage
 * collector frees the memory. JS cannot zero memory, and we don't claim to.
 */
export interface Scope {
  /** Create an object URL that is revoked when the scope is disposed. */
  objectUrl(blob: Blob): string;
  /** Revoke one URL now (it is no longer tracked). */
  revoke(url: string): void;
  /** Run `fn` on dispose. Returns a function that unregisters it. */
  onDispose(fn: () => void): () => void;
  dispose(): void;
  readonly disposed: boolean;
}

const live = new Set<Scope>();

export function createScope(): Scope {
  const urls = new Set<string>();
  const hooks = new Set<() => void>();
  let disposed = false;

  const scope: Scope = {
    objectUrl(blob) {
      if (disposed) throw new Error('Scope is disposed');
      const url = URL.createObjectURL(blob);
      urls.add(url);
      return url;
    },
    revoke(url) {
      if (urls.delete(url)) URL.revokeObjectURL(url);
    },
    onDispose(fn) {
      if (disposed) throw new Error('Scope is disposed');
      hooks.add(fn);
      return () => hooks.delete(fn);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      live.delete(scope);
      const errors: unknown[] = [];
      for (const fn of [...hooks].reverse()) {
        try {
          fn();
        } catch (e) {
          errors.push(e);
        }
      }
      hooks.clear();
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
      if (errors.length) console.error('Errors while releasing resources', errors);
    },
    get disposed() {
      return disposed;
    },
  };
  live.add(scope);
  return scope;
}

/** Dispose every live scope. */
export function wipeAll(): void {
  for (const scope of [...live]) scope.dispose();
}

/** For tests. */
export function liveScopeCount(): number {
  return live.size;
}
