// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { STUDIO_FENCES, STUDIO_INLINE_INSERTS } from '../../../../lib/plugins/studio.generated.mjs';
import { INSERT_ICONS, insertIcon } from './insert-icons';

describe('the Insert menu icons', () => {
	it('holds every shape a plugin names for its Insert entry', () => {
		const named = [...STUDIO_FENCES.flatMap((f) => (f.insert ? [f.insert.icon] : [])), ...STUDIO_INLINE_INSERTS.map((k) => k.icon)];
		expect(named.length).toBeGreaterThan(0);
		for (const name of named) expect(Object.hasOwn(INSERT_ICONS, name), `insert.icon "${name}" is not in insert-icons.ts`).toBe(true);
	});
	it('draws the generic plugin mark for a name it lacks, never nothing', () => {
		expect(insertIcon('no-such-shape')).toBeTruthy();
		expect(insertIcon('constructor')).toBe(insertIcon(undefined));
	});
});
