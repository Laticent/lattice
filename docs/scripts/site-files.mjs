#!/usr/bin/env node
// Write `_site-files.json` into a published tree: the path of every file in it. When the service worker's store is full it
// evicts the files that are not on this list, which old deploys left behind (docs/public/sw.js, `evictLeftovers`; #4607).
// Nothing is fetched ahead of time from it.
//
// EACH PUBLISHED TREE HAS ITS OWN. The build lists docs/dist, which the PR previews serve; stage-site-origin.mjs and
// stage-studio-origin.mjs each publish fewer files than that, so each writes the list again for its copy.
//
//   node docs/scripts/site-files.mjs [dist]        (the last step of the build that writes a file)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_FILES = '_site-files.json';

/** Every file under `root`, as paths relative to it, `/`-separated. The list itself is left out: it describes the tree. */
export function walk(root, dir = '', out = []) {
	for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
		const rel = dir ? `${dir}/${e.name}` : e.name;
		if (e.isDirectory()) walk(root, rel, out);
		else if (rel !== SITE_FILES) out.push(rel);
	}
	return out;
}

/** List `root`'s files in it, and return how many there are. */
export function writeSiteFiles(root) {
	const files = walk(root).sort();
	fs.writeFileSync(path.join(root, SITE_FILES), JSON.stringify(files));
	return files.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const dist = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist'));
	console.log(`site-files: ${writeSiteFiles(dist)} files listed in ${SITE_FILES}`);
}
