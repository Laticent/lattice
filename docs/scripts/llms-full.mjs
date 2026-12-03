// Post-build step: /llms-full.txt, the authoring contract in one file (#3522 E2-S02/S03).
// Joins the built files `LLMS_FULL_PARTS` names (src/lib/discovery.mjs), so it must run after
// md-twins.mjs writes the pages' Markdown copies and before check-discovery.mjs reads the result.
// A missing part fails the build rather than shipping a partial contract.
// Standalone: `node scripts/llms-full.mjs` (needs a built dist/).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import enginePkg from '../../packages/lattice/package.json' with { type: 'json' };
import { LLMS_FULL_PARTS, llmsFullTxt, PRODUCTION_ORIGIN } from '../src/lib/discovery.mjs';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
// The origin Astro built llms.txt with (SITE_URL, a preview host, or production), so the two
// files always name the same host.
const llms = path.join(DIST, 'llms.txt');
const site = (fs.existsSync(llms) && fs.readFileSync(llms, 'utf8').match(/\]\((https?:\/\/[^/)]+)\//)?.[1]) || PRODUCTION_ORIGIN;

const missing = LLMS_FULL_PARTS.filter((p) => !fs.existsSync(path.join(DIST, p)));
if (missing.length) {
	console.error(`llms-full: not built, so llms-full.txt would be partial: ${missing.join(', ')}`);
	process.exit(1);
}
const empty = LLMS_FULL_PARTS.filter((p) => !fs.readFileSync(path.join(DIST, p), 'utf8').trim());
if (empty.length) {
	console.error(`llms-full: built empty, so llms-full.txt would be partial: ${empty.join(', ')}`);
	process.exit(1);
}
const parts = LLMS_FULL_PARTS.map((p) => ({ path: p, text: fs.readFileSync(path.join(DIST, p), 'utf8') }));
const text = llmsFullTxt({ site, version: enginePkg.version, parts });
fs.writeFileSync(path.join(DIST, 'llms-full.txt'), text);
console.log(`llms-full: ${parts.length} parts, ${Buffer.byteLength(text)} bytes → dist/llms-full.txt`);
