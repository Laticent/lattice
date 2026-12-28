import { describe, expect, it } from 'vitest';
import { rewriteLines } from './rewrite-lines';

const put = (was: string, next: string) => rewriteLines(was, next).reduceRight((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), was);

describe('rewriteLines', () => {
	it('changes only the lines that differ, so words between two fixes stay where they are', () => {
		expect(rewriteLines('a\nb\nc\nd', 'A\nb\nc\nD')).toEqual([{ from: 0, to: 1, insert: 'A' }, { from: 6, to: 7, insert: 'D' }]);
	});
	it('never cuts an emoji in two', () => {
		expect(rewriteLines('a 😀', 'a 😁\nb')).toEqual([{ from: 2, to: 4, insert: '😁\nb' }]);
		expect(rewriteLines('😀 a', 'b\n🨀 a')).toEqual([{ from: 0, to: 2, insert: 'b\n🨀' }]);
	});
	it('gives the new text, whatever was put in or taken out', () => {
		const texts = ['', '\n', 'a', 'a\n', '\na', 'a\nb', 'a\nb\n', 'a\n\nb', 'b\na\nb', 'a\na\nb\nb', 'x\na\nb\ny', 'x\ny', 'a\nx\ny\nb'];
		for (const was of texts) for (const next of texts) expect(put(was, next), JSON.stringify([was, next])).toBe(next);
	});
});
