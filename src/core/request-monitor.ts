/**
 * Counts network requests from this page to other origins, using the
 * Resource Timing API. This is a hint for the user, not the guarantee:
 * the CSP header is what actually blocks such requests, and requests the
 * CSP blocks never show up here. Requests made by workers are not visible
 * to the page's observer either.
 */
export interface RequestMonitor {
  /** False when the browser has no PerformanceObserver: the count is unknown. */
  readonly supported: boolean;
  count(): number;
  hosts(): string[];
  subscribe(fn: () => void): () => void;
  stop(): void;
}

interface EntryLike {
  name: string;
}

export interface RequestMonitorOptions {
  origin?: string;
  /** `null`: the browser has no PerformanceObserver. */
  Observer?: typeof PerformanceObserver | null;
}

export function createRequestMonitor({
  origin = location.origin,
  Observer = typeof PerformanceObserver === 'undefined' ? null : PerformanceObserver,
}: RequestMonitorOptions = {}): RequestMonitor {
  const hosts = new Map<string, number>();
  let total = 0;
  const listeners = new Set<() => void>();

  const record = (entries: readonly EntryLike[]) => {
    let changed = false;
    for (const entry of entries) {
      const host = foreignHost(entry.name, origin);
      if (host === null) continue;
      total += 1;
      hosts.set(host, (hosts.get(host) ?? 0) + 1);
      changed = true;
    }
    if (changed) for (const fn of listeners) fn();
  };

  let observer: PerformanceObserver | null = null;
  if (Observer) {
    observer = new Observer((list) => record(list.getEntries()));
    // `buffered` also reports what loaded before the observer was created.
    observer.observe({ type: 'resource', buffered: true });
  }

  return {
    supported: observer !== null,
    count: () => total,
    hosts: () => [...hosts.keys()],
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    stop() {
      observer?.disconnect();
      listeners.clear();
    },
  };
}

/** Host of a network URL on another origin; null for same-origin, blob: and data:. */
export function foreignHost(url: string, origin: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url, origin);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return parsed.origin === origin ? null : parsed.host;
}
