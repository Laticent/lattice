import { describe, expect, it } from 'vitest';
import { openDoc, parseLensRegistry } from '@/lib/lente-host';
import { latticeCutAdapter } from '../../../../lib/core/lente-cut.mjs';
import { presentationIndices } from '../../lib/deck-lint';
import { lensStart, lensViewChunks } from './use-lens-view';

// A lens that selects whole sections (Lente note §3.2) has no tagged slides. The Studio's lens picker starts the preview
// on the lens's first member (StudioShell `setLens`); read tag-only, a section lens had none, so the jump went nowhere.
describe('a section-select lens starts on its own first slide', () => {
	const front = '---\npalette: indaco\nlenses:\n  results: { label: Results only, base: none, select: { sections: ["Results"] } }\n---\n\n';
	const slides = ['# Cover', '<!-- @meta{layout=divider} -->\n\n# Context', '## Why now', '<!-- @meta{layout=divider} -->\n\n# Results', '## Up 38%'];
	const doc = openDoc(latticeCutAdapter, front + slides.join('\n\n---\n\n') + '\n');
	const reg = parseLensRegistry(front.replace(/^---\n|---\n\n$/g, ''));

	it('the Doc membership finds the section; the tag-only read finds nothing', () => {
		expect(reg.lenses.some((l) => l.id === 'results' && l.select)).toBe(true);
		expect(lensViewChunks(slides, 'results', reg, doc)).toEqual([3, 4]);
		expect(presentationIndices(slides, 'results', reg)[0]).toBeUndefined();
	});
	it('the picker starts the preview on the section, and on the top for the full deck', () => {
		expect(lensStart(slides, 'results', reg, doc)).toBe(3);
		expect(lensStart(slides, 'full', reg, doc)).toBe(0);
	});
});
