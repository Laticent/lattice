// The fingerprint of the tours' and lessons' lists of recordings, for the address they are fetched from
// (components/studio/lessons/lesson-voice.ts). The service worker answers a saved file at once and refreshes it for
// next time, so at one fixed address the first tour after a release spoke the recordings just replaced. New recordings
// now mean a new address, which no browser has saved, and with the same recordings the saved list still answers at once.
// Build-time only: astro.config.mjs puts it in the bundle.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** @param {string} dir the folder that holds one folder per tour or lesson, each with a `voice.json` */
export function voiceListsVersion(dir) {
	const hash = createHash('sha256');
	for (const d of readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
		hash.update(`${d}\n`).update(readFileSync(join(dir, d, 'voice.json')));
	}
	return hash.digest('hex').slice(0, 8);
}
