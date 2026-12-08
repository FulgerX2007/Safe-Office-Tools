#!/usr/bin/env node
// Writes <dir>/SHA256SUMS in `sha256sum` format (verify with `sha256sum -c SHA256SUMS`).
// Paths are sorted and relative, so the file is identical for identical builds.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const OUT = 'SHA256SUMS';
const dir = process.argv[2] ?? 'dist';

function walk(d) {
  return readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
}

const files = walk(dir)
  .map((f) => relative(dir, f).split(sep).join('/'))
  .filter((f) => f !== OUT)
  .sort();

const lines = files.map((f) => `${createHash('sha256').update(readFileSync(join(dir, f))).digest('hex')}  ${f}`);
writeFileSync(join(dir, OUT), `${lines.join('\n')}\n`);
console.log(`${OUT}: ${files.length} files in ${dir}`);
