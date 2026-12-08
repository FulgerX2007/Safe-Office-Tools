#!/usr/bin/env node
// Writes the nginx config used by the Docker image (headers from security/csp.ts).
// Usage: node scripts/nginx-conf.mjs <out-file>   (Node >= 22.18: imports .ts directly)
import { writeFileSync } from 'node:fs';
import { nginxConf } from '../security/csp.ts';

const out = process.argv[2];
if (!out) {
  console.error('usage: node scripts/nginx-conf.mjs <out-file>');
  process.exit(1);
}
writeFileSync(out, nginxConf());
console.log(`nginx config: ${out}`);
