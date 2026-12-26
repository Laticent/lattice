#!/usr/bin/env node
// Name the release's files and write the updater's latest.json (plan #4024, slice D4).
//
//   node scripts/release-assets.mjs stage <out-dir> <version> <file>...
//   node scripts/release-assets.mjs manifest <dir> --version X.Y.Z --base-url <url> --out <file> [--notes <text>] [--require-all]
//
// `stage` copies the installers Tauri wrote into one folder under names a GitHub Release keeps as
// they are. GitHub turns a space in an asset name into a dot, so "Feybon Studio_1.2.3_x64-setup.exe"
// would be served as "Feybon.Studio_…" and a latest.json that named the file Tauri wrote would point
// at nothing. The macOS updater bundle, which Tauri names "Feybon Studio.app.tar.gz" with no version,
// gets the version and "universal" in its name.
//
// `manifest` writes Tauri's static update manifest from the staged files and their .sig files. The
// updater (tauri-plugin-updater 2.14) looks up `{os}-{arch}-{installer}` first, then `{os}-{arch}`.
// A universal macOS app asks with the arch of the slice that runs (`aarch64` on Apple silicon,
// `x86_64` on Intel), never "universal", so the one universal bundle is listed under both. An MSI
// install asks for `windows-x86_64-msi` and gets the MSI; an NSIS install gets the NSIS installer.
// A .deb or .rpm install falls back to `linux-x86_64` (the AppImage): the app reads only the version
// from it and offers the release page (desktop/src-tauri/src/lib.rs, `installs_itself`).

import { copyFileSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The name a file Tauri wrote is released under. */
export function stagedName(file, version) {
	const name = basename(file);
	const mac = /^(.+)\.app\.tar\.gz(\.sig)?$/.exec(name);
	if (mac) return `${mac[1].replace(/ /g, '-')}_${version}_universal.app.tar.gz${mac[2] ?? ''}`;
	return name.replace(/ /g, '-');
}

// Each updater bundle, by the end of its staged name, and the manifest keys it serves.
const PLATFORMS = [
	{ suffix: '_universal.app.tar.gz', os: 'macOS', keys: ['darwin-aarch64', 'darwin-x86_64', 'darwin-aarch64-app', 'darwin-x86_64-app'] },
	{ suffix: '_x64-setup.exe', os: 'Windows', keys: ['windows-x86_64', 'windows-x86_64-nsis'] },
	{ suffix: '_x64_en-US.msi', os: 'Windows', keys: ['windows-x86_64-msi'] },
	{ suffix: '_amd64.AppImage', os: 'Linux', keys: ['linux-x86_64', 'linux-x86_64-appimage'] },
];

/**
 * The latest.json object, and what is missing from it.
 * `files` maps each staged file name to its .sig text, or to null when it has none.
 */
export function buildManifest({ version, notes = '', pubDate, baseUrl, files }) {
	const platforms = {};
	const problems = [];
	const base = baseUrl.replace(/\/+$/, '');
	for (const p of PLATFORMS) {
		const name = Object.keys(files).find((f) => f.endsWith(p.suffix));
		if (!name) {
			problems.push(`no ${p.os} updater bundle (*${p.suffix})`);
			continue;
		}
		const signature = files[name]?.trim();
		if (!signature) {
			problems.push(`${name} has no .sig: was TAURI_SIGNING_PRIVATE_KEY set for its build?`);
			continue;
		}
		const entry = { signature, url: `${base}/${encodeURIComponent(name)}` };
		for (const key of p.keys) platforms[key] = entry;
	}
	return { manifest: { version, notes, pub_date: pubDate, platforms }, problems };
}

function readFiles(dir) {
	const names = readdirSync(dir).filter((f) => !f.endsWith('.sig'));
	const files = {};
	for (const f of names) {
		try {
			files[f] = readFileSync(join(dir, `${f}.sig`), 'utf8');
		} catch {
			files[f] = null;
		}
	}
	return files;
}

function flag(argv, name) {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv) {
	const [command, ...rest] = argv;
	if (command === 'stage') {
		const [out, version, ...files] = rest;
		if (!out || !version || !files.length) {
			console.error('usage: release-assets.mjs stage <out-dir> <version> <file>...');
			return 2;
		}
		mkdirSync(out, { recursive: true });
		for (const f of files) {
			const name = stagedName(f, version);
			copyFileSync(f, join(out, name));
			console.log(`[desktop] ${basename(f)} -> ${name}`);
		}
		return 0;
	}
	if (command === 'manifest') {
		const [dir] = rest;
		const version = flag(rest, '--version');
		const baseUrl = flag(rest, '--base-url');
		const out = flag(rest, '--out');
		if (!dir || !version || !baseUrl || !out) {
			console.error('usage: release-assets.mjs manifest <dir> --version X.Y.Z --base-url <url> --out <file> [--notes <text>] [--require-all]');
			return 2;
		}
		const { manifest, problems } = buildManifest({
			version,
			notes: flag(rest, '--notes') ?? '',
			pubDate: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
			baseUrl,
			files: readFiles(dir),
		});
		for (const p of problems) console.error(`[desktop] ${p}`);
		if (problems.length && rest.includes('--require-all')) {
			console.error('[desktop] latest.json is incomplete, so it was not written: every installed copy would miss this update.');
			return 1;
		}
		writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
		console.log(`[desktop] ${out}: ${version}, ${Object.keys(manifest.platforms).length} platform keys`);
		return 0;
	}
	console.error('usage: release-assets.mjs <stage|manifest> ...');
	return 2;
}

// Run as a script, not imported (the unit test imports it); real paths, as version.mjs explains.
const invoked = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : '';
if (invoked === import.meta.url) process.exit(main(process.argv.slice(2)));
