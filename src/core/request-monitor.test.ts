import { describe, expect, it } from 'vitest';
import { createRequestMonitor, foreignHost } from './request-monitor';

const ORIGIN = 'https://tools.example';

/** Minimal PerformanceObserver stand-in that lets a test emit entries. */
function fakeObserver() {
  let emit: (names: string[]) => void = () => {};
  const observed: unknown[] = [];
  class Observer {
    constructor(cb: (list: { getEntries(): { name: string }[] }) => void) {
      emit = (names) => cb({ getEntries: () => names.map((name) => ({ name })) });
    }
    observe(opts: unknown) {
      observed.push(opts);
    }
    disconnect() {}
  }
  return { Observer: Observer as unknown as typeof PerformanceObserver, emit: (n: string[]) => emit(n), observed };
}

describe('foreignHost', () => {
  it.each([
    ['https://tools.example/pdfjs/cmaps/UniJIS-UCS2-H.bcmap', null],
    ['./assets/x.js', null],
    ['blob:https://tools.example/1234', null],
    ['data:image/png;base64,AAAA', null],
    ['https://evil.example/collect', 'evil.example'],
    ['http://tools.example/x', 'tools.example'],
    ['https://tools.example:8443/x', 'tools.example:8443'],
  ])('%s → %s', (url, host) => {
    expect(foreignHost(url, ORIGIN)).toBe(host);
  });
});

describe('createRequestMonitor', () => {
  it('a cross-origin entry raises the count and lists the host', () => {
    const { Observer, emit } = fakeObserver();
    const m = createRequestMonitor({ origin: ORIGIN, Observer });
    let calls = 0;
    m.subscribe(() => calls++);
    emit(['https://evil.example/a', 'https://evil.example/b', 'https://cdn.example/c']);
    expect(m.supported).toBe(true);
    expect(m.count()).toBe(3);
    expect(m.hosts()).toEqual(['evil.example', 'cdn.example']);
    expect(calls).toBe(1);
  });

  it('a same-origin cMap load is not counted', () => {
    const { Observer, emit } = fakeObserver();
    const m = createRequestMonitor({ origin: ORIGIN, Observer });
    let calls = 0;
    m.subscribe(() => calls++);
    emit([`${ORIGIN}/pdfjs/cmaps/UniJIS-UCS2-H.bcmap`, `${ORIGIN}/pdfjs/wasm/openjpeg.wasm`]);
    expect(m.count()).toBe(0);
    expect(calls).toBe(0);
  });

  it('observes buffered resource entries', () => {
    const { Observer, observed } = fakeObserver();
    createRequestMonitor({ origin: ORIGIN, Observer });
    expect(observed).toEqual([{ type: 'resource', buffered: true }]);
  });

  it('without PerformanceObserver it reports "unsupported", not a count', () => {
    const m = createRequestMonitor({ origin: ORIGIN, Observer: null });
    expect(m.supported).toBe(false);
  });
});
