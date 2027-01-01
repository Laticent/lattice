// Run a desktop script's main() when Node runs the file itself, not when a test imports it.
//
// Node resolves the main module through symlinks, so compare real paths: macOS's /var ->
// /private/var, a Windows short path or a symlinked checkout would otherwise skip main() and exit
// 0 having done nothing.

import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Call `main(argv)` and exit with its code, if the module at `moduleUrl` is the one Node ran. */
export function runIfMain(moduleUrl, main) {
	const invoked = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : '';
	if (invoked === moduleUrl) process.exit(main(process.argv.slice(2)));
}
