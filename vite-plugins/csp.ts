import type { Plugin } from 'vite';
import { cspMeta, headersFile } from '../security/csp.ts';

const META_RE = /<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/i;

/** Insert the CSP <meta> as the very first element of <head>. */
export function injectCspMeta(html: string, policy: string = cspMeta()): string {
  const tag = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
  const withoutOld = html.replace(META_RE, '');
  const headOpen = /<head(\s[^>]*)?>/i.exec(withoutOld);
  if (!headOpen) throw new Error('index.html has no <head>');
  const at = headOpen.index + headOpen[0].length;
  return `${withoutOld.slice(0, at)}\n    ${tag}${withoutOld.slice(at)}`;
}

/**
 * Build-only: the dev server needs inline styles and an HMR websocket,
 * which this policy (correctly) forbids.
 */
export function cspPlugin(): Plugin {
  return {
    name: 'safe-office:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => injectCspMeta(html),
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile() });
    },
  };
}
