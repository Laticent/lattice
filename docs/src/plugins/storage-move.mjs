// The one-time move of saved data to the Feybon names (#4223, question 7), as an Astro integration: it puts
// lib/storage-move.js in the <head> of EVERY page the build emits, through `injectScript('head-inline', …)`,
// the same way plugins/old-browser-check.mjs ships its check. Inline, because the move must finish before any
// module reads storage; on every page, because the owner can come back through any of them.
// S8 deletes this file with lib/storage-move.js once the owner confirms the move.

import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';
import { fixVersionKey, MOVED_KEY, moveSavedData, NEW_NAME, OLD_NAME, PENDING_KEY, TRIED_KEY } from '../lib/storage-move.js';

/** The deck version key the engine reads now (lib/core/deck-settings.js): `ffm` once the engine reads it, else null, and
 *  the move then leaves decks' version lines alone (storage-move.js `fixVersionKey`). */
const { isDeckSettingKey } = createRequire(import.meta.url)('../../../lib/core/deck-settings.js');
export const VERSION_KEY = isDeckSettingKey('ffm') ? 'ffm' : null;

/** `<` is escaped so no string in the data can close the script element. */
const literal = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

/** The inline script: the move, called once with its names. */
export function storageMoveScript() {
	const args = { oldName: OLD_NAME, newName: NEW_NAME, movedKey: MOVED_KEY, pendingKey: PENDING_KEY, triedKey: TRIED_KEY, versionKey: VERSION_KEY };
	// The deck fix goes in as source, beside the names (`moveSavedData` `o.fixDeck`).
	const code = `(${moveSavedData.toString()})(window, Object.assign(${literal(args)}, { fixDeck: ${fixVersionKey.toString()} }));`;
	return transformSync(code, { loader: 'js', minify: true, target: 'es2020', legalComments: 'none' }).code.trim();
}

export function storageMove() {
	return {
		name: 'feybon-storage-move',
		hooks: {
			'astro:config:setup': ({ injectScript }) => {
				injectScript('head-inline', storageMoveScript());
			},
		},
	};
}
