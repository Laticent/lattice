// @vitest-environment node
// The inline move the plugin ships (storage-move.mjs): the deck version key it passes is the one the engine reads, so
// the move never writes `ffm:` before the engine reads it (the checker's finding 1), and the script cannot close its
// own element.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { fixVersionKey } from '../lib/storage-move.js';
import { storageMoveScript, VERSION_KEY } from './storage-move.mjs';

const settings = createRequire(import.meta.url)('../../../lib/core/deck-settings.js') as { isDeckSettingKey: (k: string) => boolean };

describe('the inline storage move', () => {
	it("passes the engine's own version key: ffm once the engine reads it, else none", () => {
		expect(VERSION_KEY).toBe(settings.isDeckSettingKey('ffm') ? 'ffm' : null);
		expect(storageMoveScript()).toContain(`versionKey:${JSON.stringify(VERSION_KEY)}`);
	});

	it('leaves a deck version line alone while the engine reads lfm:', () => {
		if (VERSION_KEY) return; // after the engine's rename, rename-move.test.ts covers the fix
		expect(fixVersionKey('---\nlfm: 2.0\n---\n# A\n', VERSION_KEY)).toBe('---\nlfm: 2.0\n---\n# A\n');
	});

	it('cannot close its own script element', () => {
		expect(storageMoveScript()).not.toMatch(/<\/|<!--|<script/i);
	});
});
