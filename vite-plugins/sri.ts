import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

type Source = string | Uint8Array;

export function sriHash(source: Source): string {
  return `sha384-${createHash('sha384').update(source).digest('base64')}`;
}

const TAG_RE = /<(script|link)\b[^>]*>/gi;
const ATTR_RE = (name: string) => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i');

function attr(tag: string, name: string): string | undefined {
  const m = ATTR_RE(name).exec(tag);
  return m ? (m[2] ?? m[3]) : undefined;
}

const LOCAL = 'http://bundle.invalid/';

/**
 * Bundle file name for a URL found in the HTML file at `htmlPath` (relative to
 * the output root); undefined for anything on another origin.
 */
export function localPath(url: string, htmlPath = 'index.html'): string | undefined {
  const resolved = new URL(url, new URL(htmlPath.replace(/^\//, ''), LOCAL));
  if (resolved.origin !== new URL(LOCAL).origin) return undefined;
  return decodeURIComponent(resolved.pathname.slice(1));
}

/**
 * Add `integrity="sha384-…"` to every local <script src>, <link rel=stylesheet>
 * and <link rel=modulepreload>. Existing integrity attributes are recomputed,
 * so running it twice gives the same output.
 */
export function addIntegrity(html: string, lookup: (fileName: string) => Source | undefined, htmlPath = 'index.html'): string {
  return html.replace(TAG_RE, (tag, name: string) => {
    let url: string | undefined;
    if (name.toLowerCase() === 'script') url = attr(tag, 'src');
    else {
      const rel = attr(tag, 'rel')?.toLowerCase();
      if (rel === 'stylesheet' || rel === 'modulepreload') url = attr(tag, 'href');
    }
    if (url === undefined) return tag;
    const path = localPath(url, htmlPath);
    if (path === undefined) return tag;
    const source = lookup(path);
    if (source === undefined) throw new Error(`SRI: ${url} is not in the bundle`);
    const integrity = `integrity="${sriHash(source)}"`;
    const existing = ATTR_RE('integrity');
    if (existing.test(tag)) return tag.replace(existing, ` ${integrity}`);
    return tag.replace(/\s*(\/?)>$/, (_m, slash: string) => ` ${integrity}${slash ? ' /' : ''}>`);
  });
}

/** Build-only, runs after Vite has written the final asset names into the HTML. */
export function sriPlugin(): Plugin {
  return {
    name: 'safe-office:sri',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return html;
        return addIntegrity(html, (fileName) => {
          const out = bundle[fileName];
          if (!out) return undefined;
          return out.type === 'chunk' ? out.code : out.source;
        }, ctx.path);
      },
    },
  };
}
