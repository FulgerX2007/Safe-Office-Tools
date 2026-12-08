import { describe, expect, it } from 'vitest';
import { buildInputs } from './inputs';

describe('buildInputs', () => {
  it('production build contains only the app', () => {
    expect(Object.keys(buildInputs('production', '/r'))).toEqual(['main']);
  });

  it('e2e build adds the test harness', () => {
    const inputs = buildInputs('e2e', '/r');
    expect(Object.keys(inputs).sort()).toEqual(['harness', 'main']);
    expect(inputs.harness).toBe('/r/e2e/harness/index.html');
  });
});
