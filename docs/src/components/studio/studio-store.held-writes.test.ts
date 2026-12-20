// A Workspace restore holds the open editor's writes from its start until the reload (studio-store.ts `holdShellWrites`),
// after one flush, so the restore compares against the newest edits and nothing stale is written over what it restored.
// These pin the store's half; restore-window-keystroke.spec.ts proves the Studio's.
import { afterEach, describe, expect, it } from 'vitest';
import { FLUSH_EVENT, holdShellWrites, releaseShellWrites, shellWritesHeld } from './studio-store';

afterEach(() => releaseShellWrites());

describe('held shell writes', () => {
	it('are not held until a restore holds them', () => {
		expect(shellWritesHeld()).toBe(false);
	});

	it('flush the open deck first, while writes still pass, then hold', () => {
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

	it('are let go again when the restore fails', () => {
		holdShellWrites();
		releaseShellWrites();
		expect(shellWritesHeld()).toBe(false);
	});
});
