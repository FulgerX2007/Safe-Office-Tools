import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative } from 'node:path';
import type { Plugin } from 'vite';

/** pdf.js resource folders loaded at runtime (fetched by the worker from our own origin). */
export const PDFJS_RESOURCE_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'] as const;

/** Not shipped: PDF JavaScript execution (we never enable scripting). */
const EXCLUDE = /^quickjs|LICENSE_QUICKJS|LICENSE_PDFJS_QUICKJS/;

export const OUTPUT_PREFIX = 'pdfjs';

export function pdfjsRoot(): string {
  const require = createRequire(import.meta.url);
  return dirname(require.resolve('pdfjs-dist/package.json'));
}

export interface AssetFile {
  /** Path inside the build output, e.g. `pdfjs/cmaps/Adobe-Japan1-UCS2.bcmap`. */
  out: string;
  src: string;
}

export function listPdfjsAssets(root: string = pdfjsRoot()): AssetFile[] {
  const files: AssetFile[] = [];
  for (const dir of PDFJS_RESOURCE_DIRS) {
    const abs = join(root, dir);
    for (const name of readdirSync(abs).sort()) {
      if (EXCLUDE.test(name)) continue;
      const src = join(abs, name);
      if (!statSync(src).isFile()) continue;
      files.push({ out: `${OUTPUT_PREFIX}/${dir}/${name}`, src });
    }
  }
  return files;
}

const MIME: Record<string, string> = {
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.js': 'text/javascript',
  '.icc': 'application/vnd.iccprofile',
};

/** Ships pdf.js cMaps, standard fonts, WASM decoders and ICC profiles with the app (no CDN). */
export function pdfjsAssetsPlugin(): Plugin {
  const root = pdfjsRoot();
  return {
    name: 'safe-office:pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? '';
        const m = new RegExp(`/${OUTPUT_PREFIX}/(${PDFJS_RESOURCE_DIRS.join('|')})/([^/]+)$`).exec(url);
        if (!m || EXCLUDE.test(m[2]!)) return next();
        const src = join(root, m[1]!, m[2]!);
        if (relative(root, src).startsWith('..')) return next();
        try {
          statSync(src);
        } catch {
          return next();
        }
        res.setHeader('Content-Type', MIME[extname(src)] ?? 'application/octet-stream');
        createReadStream(src).pipe(res);
      });
    },
    generateBundle() {
      for (const file of listPdfjsAssets(root)) {
        this.emitFile({ type: 'asset', fileName: file.out, source: readFileSync(file.src) });
      }
    },
  };
}
