import { describe, expect, it } from 'vitest';
import { paneLayoutsSig } from './deck-render.js';

// The preview patches slides in place only while its content signature holds. The engine's sheet
// carries a pane twin of each layout shown in a pane, so the signature must change when a deck
// gains a pane or a pane changes layout — or the new pane renders with the old sheet.
describe('paneLayoutsSig', () => {
	it('is empty for a deck with no pane', () => {
		expect(paneLayoutsSig(['<section class="content"><p>x</p></section>'])).toBe('');
	});
	it('names each layout shown in a pane, once, sorted', () => {
		const sec = '<section class="fey-pane-host"><fey-pane class="list form" data-pane="list"></fey-pane><fey-pane class="bar form chart-frame" data-pane="bar"></fey-pane></section>';
		expect(paneLayoutsSig([sec, sec])).toBe('bar,chart-frame,form,list');
	});
	it('changes when a pane gains a modifier, which reaches its own rules', () => {
		expect(paneLayoutsSig(['<fey-pane class="list form"></fey-pane>'])).not.toBe(paneLayoutsSig(['<fey-pane class="list takeaway form"></fey-pane>']));
	});
	it('never reads a data-class', () => {
		expect(paneLayoutsSig(['<fey-pane data-class="evil" class="list"></fey-pane>'])).toBe('list');
	});
	it('changes when a pane changes what it holds', () => {
		const a = '<fey-pane class="list form"></fey-pane><fey-pane class="bar form"></fey-pane>';
		const b = '<fey-pane class="table form"></fey-pane><fey-pane class="bar form"></fey-pane>';
		expect(paneLayoutsSig([a])).not.toBe(paneLayoutsSig([b]));
	});
});
