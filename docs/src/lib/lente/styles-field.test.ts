// @vitest-environment node
// The lens record's `styles:` (Lente note §12, §4.1): the digest of the style differences an approval binds. It round-trips
// through a registry write, and an empty spelling reads as none, as a missing key does.
import { describe, expect, it } from 'vitest';
import { parseLensRegistry, upsertLensRegistry } from './registry.js';

const DIGEST = `styles1:${'b'.repeat(64)}`;
const lensOf = (fm: string) => parseLensRegistry(fm).lenses.find((l) => l.id === 'brief');

describe('the lens record: styles', () => {
	it('reads a digest, and a write keeps it, a second write changing nothing', () => {
		const front = `lenses:\n  brief: { label: Brief, base: none, approved: "x", styles: "${DIGEST}" }\n`;
		expect(lensOf(front)?.styles).toBe(DIGEST);
		const reg = parseLensRegistry(front);
		const out = upsertLensRegistry(front, reg);
		expect(lensOf(out)?.styles).toBe(DIGEST);
		expect(upsertLensRegistry(out, parseLensRegistry(out))).toBe(out);
	});

	it('`styles: ""`, `styles: null`, `styles: none` and no key all read as none, and write nothing', () => {
		for (const v of ['""', 'null', 'none', "''"]) {
			const front = `lenses:\n  brief: { label: Brief, base: none, styles: ${v} }\n`;
			expect(lensOf(front)?.styles, v).toBeUndefined();
			expect(upsertLensRegistry(front, parseLensRegistry(front)), v).not.toContain('styles');
		}
		expect(lensOf('lenses:\n  brief: { label: Brief, base: none }\n')?.styles).toBeUndefined();
	});
});
