// @vitest-environment node
// The lens record's `styles:` (Lente note §12, §4.1): the digest of the style differences an approval binds. It round-trips
// through a registry write, and an empty spelling reads as none, as a missing key does.
import { describe, expect, it } from 'vitest';
import { latticeCutAdapter } from '../../../../lib/core/lente-cut.mjs';
import { approvalHashV2, docLensEligibility } from './approve.js';
import { openDoc } from './doc.js';
import { approvalHash } from './project.js';
import { parseLensRegistry, upsertLensRegistry } from './registry.js';
import type { LensDef } from './types.js';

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

describe('approval v2 binds `styles:` (§4.1, §12)', () => {
	const body = '\n# One\n\n---\n\n<!-- @meta{lens=brief} -->\n# Two\n';
	const deck = (fields: string) => `---\nlenses:\n  brief: { label: Brief, base: none${fields} }\n---\n${body}`;
	const status = (text: string) => docLensEligibility(openDoc(latticeCutAdapter, text), 'brief').status;
	const approvedWith = (styles: string) => {
		const draft = openDoc(latticeCutAdapter, deck(styles ? `, styles: "${styles}"` : ''));
		const lens = { ...(draft.registry.lenses.find((l) => l.id === 'brief') as LensDef) };
		return approvalHashV2(draft, 'brief', lens);
	};

	it('a lens approved with no differences hashes as it did before the slot was bound', () => {
		// The pinned hashes of test/unit/core/lente-speed.test.js prove it against main's code; here, a record without the
		// field and one whose field reads as none hash alike.
		expect(approvedWith('')).toBe(approvalHashV2(openDoc(latticeCutAdapter, deck(', styles: none')), 'brief'));
	});

	it('approved with a digest holds; editing, removing or adding `styles:` by hand drifts it', () => {
		const h = approvedWith(DIGEST);
		expect(h).not.toBe(approvedWith(''));
		expect(status(deck(`, approved: "${h}", styles: "${DIGEST}"`))).toBe('ok');
		expect(status(deck(`, approved: "${h}", styles: "styles1:${'c'.repeat(64)}"`))).toBe('unavailable');
		expect(status(deck(`, approved: "${h}"`))).toBe('unavailable');
		const plain = approvedWith('');
		expect(status(deck(`, approved: "${plain}"`))).toBe('ok');
		expect(status(deck(`, approved: "${plain}", styles: "${DIGEST}"`))).toBe('unavailable');
	});
});

describe('a legacy approval does not bind `styles:` (the trio on the Lente plan PR 8)', () => {
	it('a legacy-approved lens with `styles:` added by hand reads drifted, never eligible with a pasted digest', () => {
		const body = '\n# One\n\n---\n\n<!-- @meta{lens=brief} -->\n# Two\n';
		const deck = (fields: string) => `---\nlenses:\n  brief: { label: Brief, base: none${fields} }\n---\n${body}`;
		const doc = openDoc(latticeCutAdapter, deck(''));
		const slides = doc.units.map((_, i) => doc.unitText(i).trim());
		const legacy = approvalHash(slides, doc.registry, 'brief', doc.adapter.rules.tags);
		const status = (text: string) => docLensEligibility(openDoc(latticeCutAdapter, text), 'brief').status;
		// The failing arm: the legacy approval alone still holds, as it always did.
		expect(status(deck(`, approved: "${legacy}"`))).toBe('ok');
		expect(status(deck(`, approved: "${legacy}", styles: "${DIGEST}"`))).toBe('unavailable');
	});
});
