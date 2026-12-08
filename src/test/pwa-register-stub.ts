// Stand-in for `virtual:pwa-register` in unit tests (the real module only exists in a Vite build).
import type { RegisterSWOptions } from 'vite-plugin-pwa/types';

export function registerSW(_options?: RegisterSWOptions): (reloadPage?: boolean) => Promise<void> {
  return () => Promise.resolve();
}
