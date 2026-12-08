import { describe, expect, it } from 'vitest';
import { buildDefines, buildInfo } from './build-info';

describe('buildInfo', () => {
  it('uses git describe for the commit', () => {
    const calls: string[][] = [];
    const info = buildInfo('0.1.0', (cmd, args) => {
      calls.push([cmd, ...args]);
      return 'v0.1.0-3-gabc1234\n';
    });
    expect(info).toEqual({ version: '0.1.0', commit: 'v0.1.0-3-gabc1234' });
    expect(calls[0]).toEqual(['git', 'describe', '--tags', '--always', '--dirty', '--abbrev=7']);
  });

  it('falls back to "unknown" outside a git checkout', () => {
    const info = buildInfo('0.1.0', () => {
      throw new Error('not a git repository');
    });
    expect(info.commit).toBe('unknown');
  });

  it('defines are JSON string literals', () => {
    expect(buildDefines({ version: '1.2.3', commit: 'abc' })).toEqual({
      __APP_VERSION__: '"1.2.3"',
      __APP_COMMIT__: '"abc"',
    });
  });
});
