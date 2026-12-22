// A Workspace restore holds the open editor's deck writes from the moment it starts writing decks until the reload
// (studio-store.ts `holdShellWrites`), after one flush, so the restore compares against the newest edits and nothing stale
// is written over what it restored. These pin the store's half; restore-window-keystroke.spec.ts proves the Studio's.
import { describe, expect, it } from 'vitest';
import { FLUSH_EVENT, holdShellWrites, shellWritesHeld } from './studio-store';

describe('held shell writes', () => {
	it('are not held until a restore holds them', () => {
		expect(shellWritesHeld()).toBe(false);
	});

	it('flush the open deck first, while writes still pass, then hold for the rest of the page', () => {
		const heldAtFlush: boolean[] = [];
		const onFlush = () => heldAtFlush.push(shellWritesHeld());
		window.addEventListener(FLUSH_EVENT, onFlush);
		try {
			holdShellWrites();
		} finally {
			window.removeEventListener(FLUSH_EVENT, onFlush);
		}
		expect(heldAtFlush).toEqual([false]);
		expect(shellWritesHeld()).toBe(true);
	});
});
