import { execFileSync } from 'node:child_process';

export interface BuildInfo {
  version: string;
  commit: string;
}

type Exec = (cmd: string, args: string[]) => string;

const defaultExec: Exec = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * Version and commit shown in the trust panel, so a user can match the running
 * build with a release and its SHA256SUMS. Deterministic for a given checkout.
 */
export function buildInfo(version: string, exec: Exec = defaultExec): BuildInfo {
  let commit = 'unknown';
  try {
    commit = exec('git', ['describe', '--tags', '--always', '--dirty', '--abbrev=7']).trim() || commit;
  } catch {
    // Not a git checkout (e.g. a source tarball): keep "unknown".
  }
  return { version, commit };
}

/** Values for Vite `define`. */
export function buildDefines(info: BuildInfo): Record<string, string> {
  return {
    __APP_VERSION__: JSON.stringify(info.version),
    __APP_COMMIT__: JSON.stringify(info.commit),
  };
}
