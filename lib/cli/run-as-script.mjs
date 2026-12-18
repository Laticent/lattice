/**
 * lib/cli/run-as-script.mjs
 *
 * Whether a CLI module was run as a script, not imported. Compare real paths, never `import.meta.url` with
 * `file://${process.argv[1]}`: the URL is percent-encoded (a space is `%20`) and a Windows path is `C:\…`, so that test
 * is false there, and the command printed nothing and exited 0 (the #4141 checker). `fileURLToPath` and `realpathSync`
 * resolve both sides the same way, through a symlinked install too.
 */

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** @param {string} moduleUrl the caller's `import.meta.url` @returns {boolean} */
export function runAsScript(moduleUrl) {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}
