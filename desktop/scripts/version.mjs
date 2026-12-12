#!/usr/bin/env node
// Stamp the app's version from its release tag.
//
//   node scripts/version.mjs lattice-studio-desktop-v1.2.3   # write 1.2.3
//   node scripts/version.mjs                                 # read the tag from GITHUB_REF_NAME
//   node scripts/version.mjs --check <tag>                   # exit 1 unless the app is already at it
//
// The tag is the one source of the version (owner, plan #4024: "lattice-studio-desktop-vX.Y.Z").
// `tauri.conf.json` reads its version from `desktop/package.json`, so this writes that one
// file, and every installer carries the same number.
//
// The version must suit every installer, so it is plain X.Y.Z: Windows Installer (the MSI)
// takes major and minor up to 255 and patch up to 65535, and no installer agrees on what a
// pre-release part means (semver puts 1.2.3-4 before 1.2.3, the MSI after it, and macOS
// refuses anything but digits). A tag outside that fails here, before a 20-minute build.

import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TAG_PREFIX = 'lattice-studio-desktop-v';

/** The version a release tag names, or an Error that says what is wrong with it. */
export function versionFromTag(tag) {
	if (typeof tag !== 'string' || !tag.startsWith(TAG_PREFIX)) {
		return new Error(`"${tag}" is not an app release tag: it must start with ${TAG_PREFIX}`);
	}
	const version = tag.slice(TAG_PREFIX.length);
	const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
	if (!m) {
		return new Error(`"${version}" is not X.Y.Z: the installers take no pre-release or build part`);
	}
	const [major, minor, patch] = m.slice(1).map(Number);
	if (major > 255 || minor > 255) return new Error(`"${version}": the MSI installer takes major and minor up to 255`);
	if (patch > 65535) return new Error(`"${version}": the MSI installer takes patch up to 65535`);
	return version;
}

function main(argv) {
	const check = argv.includes('--check');
	const tag = argv.find((a) => !a.startsWith('--')) ?? process.env.GITHUB_REF_NAME;
	if (!tag) {
		console.error('usage: node scripts/version.mjs [--check] <lattice-studio-desktop-vX.Y.Z> (or set GITHUB_REF_NAME)');
		return 2;
	}
	const version = versionFromTag(tag);
	if (version instanceof Error) {
		console.error(`[desktop] ${version.message}`);
		return 1;
	}
	const file = resolve(dirname(fileURLToPath(import.meta.url)), '../package.json');
	const text = readFileSync(file, 'utf8');
	const pkg = JSON.parse(text);
	if (check) {
		if (pkg.version === version) return 0;
		console.error(`[desktop] the app is at ${pkg.version}, the tag names ${version}`);
		return 1;
	}
	if (pkg.version !== version) {
		// Replace the one field so the file keeps its formatting.
		writeFileSync(file, text.replace(/("version":\s*)"[^"]*"/, `$1"${version}"`));
	}
	console.log(`[desktop] version ${version} (from ${tag})`);
	return 0;
}

// Run as a script, not imported (the unit test imports it). Node resolves the main module
// through symlinks, so compare real paths: macOS's /var -> /private/var, a Windows short path
// or a symlinked checkout would otherwise skip main() and exit 0 having stamped nothing.
const invoked = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : '';
if (invoked === import.meta.url) process.exit(main(process.argv.slice(2)));
