import { resolve } from 'node:path';

/**
 * Rollup inputs per build mode. The e2e harness is only ever part of the
 * `e2e` build; the production build contains the app alone.
 */
export function buildInputs(mode: string, root: string): Record<string, string> {
  const inputs: Record<string, string> = { main: resolve(root, 'index.html') };
  if (mode === 'e2e') inputs.harness = resolve(root, 'e2e/harness/index.html');
  return inputs;
}
