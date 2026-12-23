import { describe, expect, it } from 'vitest';
import { fmEntries, keysDiffer, revertKeys, touchedKeys } from './deck-reset';

const deck = (fm: string, body = '# One\n\n---\n\n# Two\n') => `---\n${fm}\n---\n\n${body}`;

describe('deck reset: only the keys the pane changed go back', () => {
	it('groups a key with its indented lines, and keeps comments as their own entries', () => {
		const e = fmEntries('palette: cuoio\nterms:\n  a: b\n  c: d\n# a note\npagination: true');
		expect(e.map((x) => x.key)).toEqual(['palette', 'terms', null, 'pagination']);
		expect(e[1].lines).toEqual(['terms:', '  a: b', '  c: d']);
	});

	it('names the keys a write added, removed or changed', () => {
		expect(touchedKeys(deck('palette: cuoio\npagination: true'), deck('palette: indaco\nfooter: Q3'))).toEqual(['palette', 'pagination', 'footer']);
		expect(touchedKeys(deck('palette: cuoio'), deck('palette: cuoio'))).toEqual([]);
	});

	it("reverts the pane's keys and keeps everyone else's edits, the body and the order", () => {
		const base = deck('palette: cuoio\npagination: true\nviews:\n  exec: [1]');
		// The pane turned page numbers off; meanwhile the editor added a view and a collaborator changed the footer.
		const now = deck('palette: cuoio\npagination: false\nviews:\n  exec: [1]\n  board: [2]\nfooter: Q4', '# One edited\n');
		const out = revertKeys(now, base, ['pagination']);
		expect(out).toBe(deck('palette: cuoio\npagination: true\nviews:\n  exec: [1]\n  board: [2]\nfooter: Q4', '# One edited\n'));
		expect(keysDiffer(out, base, ['pagination'])).toBe(false);
	});

	it('removes a key the visit added, and brings back one the visit removed', () => {
		expect(revertKeys(deck('palette: cuoio\nheader: Draft'), deck('palette: cuoio'), ['header'])).toBe(deck('palette: cuoio'));
		const back = revertKeys(deck('palette: cuoio'), deck('palette: cuoio\nheader: Draft'), ['header']);
		expect(back).toBe(deck('palette: cuoio\nheader: Draft'));
	});

	it('drops a block the visit created when the reset empties it, and leaves the body flush', () => {
		const body = '# One\n';
		expect(revertKeys(`---\npagination: true\n---\n\n${body}`, body, ['pagination'])).toBe(body);
	});

	it('restores a block-valued key whole', () => {
		const base = deck('terms:\n  KPI: key performance indicator');
		const now = deck('terms:\n  KPI: changed\n  ARR: annual');
		expect(revertKeys(now, base, touchedKeys(base, now))).toBe(base);
	});

	it("keeps the source's own line endings", () => {
		const crlf = (fm: string) => `---\r\n${fm.split('\n').join('\r\n')}\r\n---\r\n\r\n# One\r\n`;
		expect(revertKeys(crlf('palette: indaco\nsize: 16:9'), crlf('palette: cuoio\nsize: 16:9'), ['palette'])).toBe(crlf('palette: cuoio\nsize: 16:9'));
	});

	it('reads a list written flush under its key as part of that key', () => {
		expect(touchedKeys(deck('tags:\n- a\n- b'), deck('tags:\n- c'))).toEqual(['tags']);
		expect(revertKeys(deck('tags:\n- c\npalette: x'), deck('tags:\n- a\n- b\npalette: x'), ['tags'])).toBe(deck('tags:\n- a\n- b\npalette: x'));
	});

	it('sees a quoted key', () => {
		expect(touchedKeys(deck('"palette": cuoio'), deck('"palette": indaco'))).toEqual(['palette']);
	});

	it('puts a key the visit removed back in its place', () => {
		const base = deck('# deck\nsize: 16:9\nheader: Draft\npalette: cuoio');
		expect(revertKeys(deck('# deck\nsize: 16:9\npalette: cuoio'), base, ['header'])).toBe(base);
	});

	it('brings back a block the visit removed whole, in its own shape', () => {
		const base = '---\npalette: cuoio\n---\n# One\n';
		expect(revertKeys('# One\n', base, ['palette'])).toBe(base);
	});

	it('is a no-op with no keys', () => {
		const s = deck('palette: cuoio');
		expect(revertKeys(s, deck('palette: indaco'), [])).toBe(s);
	});
});
