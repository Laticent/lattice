// @vitest-environment node
// The per-slide review of an outside edit (§6.4, §7): rows, and choices applied to the deck as it is now.
import { describe, expect, it } from 'vitest';
import { applyChoices, parseReview, reviewRows, slidesOf } from './outside-review';

const deck = (...s: string[]) => `---\npalette: lattice\n---\n\n${s.join('\n\n---\n\n')}\n`;

describe('outside-edit review rows', () => {
	it('reads written slides, front matter apart', () => {
		expect(slidesOf(deck('# A', '# B\n\n- x'))).toEqual(['# A', '# B\n\n- x']);
	});

	it('makes one changed row for an edited slide, and none for slides left alone', () => {
		const rows = reviewRows(deck('# A', '# B', '# C'), deck('# A', '# B (Drive)', '# C'));
		expect(rows).toEqual([{ kind: 'changed', lattice: '# B', drive: '# B (Drive)', at: 1, n: 2 }]);
	});

	it('names a slide Drive added and one it removed', () => {
		const rows = reviewRows(deck('# A', '# B', '# C'), deck('# A', '# C', '# D'));
		expect(rows.map((r) => [r.kind, r.lattice, r.drive])).toEqual([
			['removed', '# B', null],
			['added', null, '# D'],
		]);
	});
});

describe('applying the choices', () => {
	const before = deck('# A', '# B', '# C');
	const after = deck('# A', '# B (Drive)', '# C', '# D');

	it("Lattice's side on every row (the default) puts the deck back as Lattice had it", () => {
		const rows = reviewRows(before, after);
		const out = applyChoices(after, after, rows, rows.map(() => 'lattice'));
		expect(slidesOf(out.text)).toEqual(slidesOf(before));
		expect(out.skipped).toBe(0);
		expect(out.text.startsWith('---\npalette: lattice\n---')).toBe(true);
	});

	it("Drive's side changes nothing; a mix applies row by row", () => {
		const rows = reviewRows(before, after);
		expect(applyChoices(after, after, rows, rows.map(() => 'drive')).text).toBe(after);
		const mix = applyChoices(after, after, rows, rows.map((r) => (r.kind === 'changed' ? 'lattice' : 'drive')));
		expect(slidesOf(mix.text)).toEqual(['# A', '# B', '# C', '# D']);
	});

	it('applies to the deck as it is now: typing since the review is kept', () => {
		const rows = reviewRows(before, after);
		const now = deck('# A', '# B (Drive)', '# C typed since', '# D');
		const out = applyChoices(now, after, rows, rows.map(() => 'lattice'));
		expect(slidesOf(out.text)).toEqual(['# A', '# B', '# C typed since']);
	});

	it('skips a slide that changed again since, and says how many', () => {
		const rows = reviewRows(before, after);
		const now = deck('# A', '# B edited again', '# C', '# D');
		const out = applyChoices(now, after, rows, rows.map(() => 'lattice'));
		expect(out.skipped).toBe(1);
		expect(slidesOf(out.text)).toEqual(['# A', '# B edited again', '# C']);
	});

	it('puts a removed slide back after the slide that came before it', () => {
		const rows = reviewRows(deck('# A', '# B', '# C'), deck('# A', '# C'));
		const out = applyChoices(deck('# A', '# C'), deck('# A', '# C'), rows, ['lattice']);
		expect(slidesOf(out.text)).toEqual(['# A', '# B', '# C']);
	});
});

describe('applying by position, not by text (the checker on #4162)', () => {
	it('changes the slide at the row, never an earlier copy with the same text', () => {
		const before = deck('# A', '# X', '# B', '# Y');
		const after = deck('# A', '# X', '# B', '# X');
		const rows = reviewRows(before, after);
		expect(rows).toEqual([{ kind: 'changed', lattice: '# Y', drive: '# X', at: 3, n: 4 }]);
		const out = applyChoices(after, after, rows, ['lattice']);
		expect(slidesOf(out.text)).toEqual(['# A', '# X', '# B', '# Y']);
		expect(out.skipped).toBe(0);
	});

	it("puts a deleted slide back after a changed slide kept as Drive's", () => {
		const before = deck('# A', '# B', '# C');
		const after = deck('# A', '# B2');
		const rows = reviewRows(before, after);
		const choices = rows.map((r) => (r.kind === 'removed' ? 'lattice' : 'drive'));
		const out = applyChoices(after, after, rows, choices);
		expect(slidesOf(out.text)).toEqual(['# A', '# B2', '# C']);
		expect(out.skipped).toBe(0);
	});

	it('restores only the second of two deleted slides, in its place', () => {
		const before = deck('# A', '# B', '# C', '# D');
		const after = deck('# A', '# D');
		const rows = reviewRows(before, after);
		const out = applyChoices(after, after, rows, rows.map((r) => (r.lattice === '# C' ? 'lattice' : 'drive')));
		expect(slidesOf(out.text)).toEqual(['# A', '# C', '# D']);
	});

	it('restores two deleted slides in a row in their order', () => {
		const before = deck('# A', '# B', '# C', '# D');
		const after = deck('# A', '# D');
		const rows = reviewRows(before, after);
		const out = applyChoices(after, after, rows, rows.map(() => 'lattice'));
		expect(slidesOf(out.text)).toEqual(['# A', '# B', '# C', '# D']);
	});

	it('repeated slides: keeps Lattice on every row and gets the deck back exactly', () => {
		const before = deck('# T', '---x', '# T', '# Q', '# T');
		const after = deck('# T', '# T', '# Q2', '# T', '# T');
		const rows = reviewRows(before, after);
		expect(slidesOf(applyChoices(after, after, rows, rows.map(() => 'lattice')).text)).toEqual(slidesOf(before));
	});

	it('does not put back a deleted slide the person already typed back by hand', () => {
		const rows = reviewRows(deck('# A', '# B', '# C'), deck('# A', '# C'));
		const out = applyChoices(deck('# A', '# B', '# C'), deck('# A', '# C'), rows, ['lattice']);
		expect(slidesOf(out.text)).toEqual(['# A', '# B', '# C']);
	});

	it('gives no rows for a record past the slide cap, so a crafted record cannot stall the Studio', () => {
		const many = deck(...Array.from({ length: 1600 }, (_, i) => `# ${i}`));
		expect(reviewRows(many, deck('# a'))).toEqual([]);
	});
});

describe('a review record from Drive is untrusted', () => {
	const good = { v: 1, deck: 'q3', key: 'drive:f:r', before: 'a', after: 'b', by: 'dev-1', at: 1 };
	it('reads a well-formed record for its own deck', () => {
		expect(parseReview(JSON.stringify(good), 'q3')).toMatchObject({ by: 'dev-1' });
	});
	it('refuses another deck, another version, a missing field, or not JSON', () => {
		expect(parseReview(JSON.stringify(good), 'q4')).toBeNull();
		expect(parseReview(JSON.stringify({ ...good, v: 2 }), 'q3')).toBeNull();
		expect(parseReview(JSON.stringify({ ...good, by: undefined }), 'q3')).toBeNull();
		expect(parseReview('nope', 'q3')).toBeNull();
	});
});

describe('the safety version is pinned (§6.4: it never falls out of the 25-version cap)', () => {
	it('keeps every pinned version beside the newest 25', async () => {
		const { capped, SNAP_CAP } = await import('./checkpoint-store');
		const list = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, ts: 100 - i, label: '', source: `${i}`, ...(i === 30 ? { pinned: true as const } : {}) }));
		const kept = capped(list);
		expect(kept.length).toBe(SNAP_CAP + 1);
		expect(kept.some((c) => c.id === 'c30')).toBe(true);
		expect(kept.filter((c) => !c.pinned).map((c) => c.id)).toEqual(list.slice(0, SNAP_CAP).map((c) => c.id));
	});
});
