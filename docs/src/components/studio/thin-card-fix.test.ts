import { Text } from '@codemirror/state';
import { describe, expect, it, vi } from 'vitest';
import { cardPolicy } from './photo-verdict';
import { addCardInk, applyFixAt, inkFixNode, type MeasuredPhoto, photoDiagnostic } from './thin-card-fix';

const DECK = '---\ntitle: T\n---\n\n<!-- @meta{layout=image, class=full-bleed image-card-clear} -->\n\n## One\n\n![A lake](sample:photo-wide.svg)\n\n---\n\n<!-- @meta{layout=image, class=full-bleed image-card-clear} -->\n\n## Two\n\n![A lake](sample:photo-wide.svg)\n';

describe('addCardInk', () => {
	it('writes the ink on the named slide only', () => {
		const out = addCardInk(DECK, 1, 'light') as string;
		expect(out).toContain('@meta{layout=image, class=full-bleed image-card-clear image-card-light}');
		expect(out.match(/image-card-light/g)).toHaveLength(1);
		expect(out.indexOf('image-card-light')).toBeGreaterThan(out.indexOf('## One'));
	});
	it('replaces the other ink rather than stacking two', () => {
		const out = addCardInk(addCardInk(DECK, 0, 'light') as string, 0, 'dark') as string;
		expect(out).toContain('image-card-dark');
		expect(out).not.toContain('image-card-light');
	});
	it('returns null for a slide that does not exist, and when nothing would change', () => {
		expect(addCardInk(DECK, 9, 'dark')).toBeNull();
		const inked = addCardInk(DECK, 0, 'dark') as string;
		expect(addCardInk(inked, 0, 'dark')).toBeNull();
	});
});

describe('photoDiagnostic', () => {
	const verdict = { low: true, ratio: 1.2, floor: 4.5, fix: 'image-card-dark', fixRatio: 9.3, message: 'm', label: 'Set card ink dark', src: 'live' } as const;
	it('underlines the photo the slide renders, not one quoted in a comment or a fence', () => {
		const deck = '---\ntitle: T\n---\n\n<!-- @meta{layout=image, class=statement image-card-clear} -->\n\n<!-- old: ![X](x.jpg) -->\n\n```\n![Y](y.jpg)\n```\n\n## One\n\n![A lake](sample:photo-wide.svg)\n';
		const doc = Text.of(deck.split('\n'));
		const d = photoDiagnostic(doc, { slideIndex: 0, verdict }, () => null);
		expect(d && doc.sliceString(d.from, d.to)).toBe('![A lake](sample:photo-wide.svg)');
	});
	it('underlines the shortcut picture an `image` slide places, though its class sits in a comment the reader blanks', () => {
		const deck = '---\ntitle: T\n---\n\n<!-- @meta{layout=image, class=statement image-card-clear} -->\n\n## One\n\n![A lake](sample:photo-wide.svg)\n';
		const doc = Text.of(deck.split('\n'));
		const d = photoDiagnostic(doc, { slideIndex: 0, verdict }, () => null);
		expect(d && doc.sliceString(d.from, d.to)).toBe('![A lake](sample:photo-wide.svg)');
	});
	it('draws nothing when the text reads', () => {
		const doc = Text.of(DECK.split('\n'));
		expect(photoDiagnostic(doc, { slideIndex: 0, verdict: { ...verdict, low: false } }, () => null)).toBeNull();
	});
});

describe('cardPolicy: ink first exactly where lint flags the card', () => {
	const src = (cls: string) => `---\ntitle: T\n---\n\n<!-- @meta{class=${cls}} -->\n\n## One\n\n![A lake](sample:photo-wide.svg)\n`;
	const policy = (cls: string, resolved?: string) => {
		const s = src(cls);
		return cardPolicy(s.split('---\n\n')[1], s, resolved);
	};
	it('a named thin full-bleed with no ink is ink-first', () => {
		expect(policy('image full-bleed image-card-clear').inkFirst).toBe(true);
	});
	it('an unnamed composition the engine resolves to full-bleed is NOT: lint cannot see it, so a pin may come first', () => {
		expect(policy('image image-card-30', 'full-bleed').inkFirst).toBe(false);
	});
	it('a solid card is offered only where it reads: a full-bleed', () => {
		expect(policy('image statement image-card-clear', 'statement').solidReads).toBe(false);
		expect(policy('image full-bleed image-card-clear', 'full-bleed').solidReads).toBe(true);
	});
});

// One `---` slide split on its headings is two engine slides, each with its own class and photo (PR #3239).
const SPLIT = '---\ntitle: T\n---\n\n<!-- @meta{layout=image, class=full-bleed image-card-clear} -->\n## One\n\n![A lake](sample:photo-wide.svg)\n\n<!-- @meta{layout=image, class=full-bleed image-card-clear} -->\n## Two\n\n![A field](sample:photo-tall.svg)\n';

describe('a `---` slide split on its headings: the fix and the underline are the heading part\'s', () => {
	const verdict = { low: true, ratio: 1.2, floor: 4.5, fix: 'image-card-light', fixRatio: 9.3, message: 'm', label: 'Set card ink light', src: 'live' } as const;
	it('writes the ink into the second part\'s class, and leaves the first part\'s alone', () => {
		const out = applyFixAt(SPLIT, 0, 'image-card-light', 1) as string;
		const second = out.slice(out.indexOf('## One'));
		expect(second).toContain('<!-- @meta{layout=image, class=full-bleed image-card-clear image-card-light} -->\n## Two');
		expect(out.match(/image-card-light/g)).toHaveLength(1);
	});
	it('writes the first part\'s ink into the first part, though a later part also has a class', () => {
		const out = applyFixAt(SPLIT, 0, 'image-card-light', 0) as string;
		expect(out).toContain('<!-- @meta{layout=image, class=full-bleed image-card-clear image-card-light} -->\n## One');
		expect(out.match(/image-card-light/g)).toHaveLength(1);
	});
	it('keeps a class the part only inherits: the running class is written with the ink, never replaced by it', () => {
		const deck = '---\ntitle: T\n---\n\n<!-- @meta{layout=image, class=full-bleed image-card-clear, carry} -->\n## One\n\n![A lake](sample:photo-wide.svg)\n\n## Two\n\n![A field](sample:photo-tall.svg)\n';
		const out = applyFixAt(deck, 0, 'image-card-light', 1) as string;
		expect(out.slice(out.indexOf('![A lake]'))).toMatch(/<!-- @meta\{image, class=full-bleed image-card-clear image-card-light\} -->\s*## Two/);
	});
	it('underlines the photo of the part that was measured', () => {
		const doc = Text.of(SPLIT.split('\n'));
		const second = photoDiagnostic(doc, { slideIndex: 0, part: 1, verdict }, () => null);
		expect(second && doc.sliceString(second.from, second.to)).toBe('![A field](sample:photo-tall.svg)');
		const first = photoDiagnostic(doc, { slideIndex: 0, part: 0, verdict }, () => null);
		expect(first && doc.sliceString(first.from, first.to)).toBe('![A lake](sample:photo-wide.svg)');
	});
	it('reads what the part inherits at its own place, though an identical part earlier in the deck inherits nothing', () => {
		// The checker on #3239: the part was found by its text, so the earlier copy answered, and the ink replaced the layout.
		const twin = '## Two\n\n![B](sample:photo-tall.svg)';
		const deck = `---\ntitle: T\n---\n\n${twin}\n\n---\n\n<!-- @meta{layout=image, class=full-bleed image-card-clear, carry} -->\n## One\n\n![A](sample:photo-wide.svg)\n\n${twin}\n`;
		const out = applyFixAt(deck, 1, 'image-card-light', 1) as string;
		expect(out.slice(out.indexOf('## One'))).toMatch(/<!-- @meta\{image, class=full-bleed image-card-clear image-card-light\} -->\s*## Two/);
		// The first copy is untouched.
		expect(out.indexOf('image-card-light')).toBeGreaterThan(out.indexOf('## One'));
	});
});


describe('inkFixNode: the measured words land in room already reserved for them', () => {
	const verdict = { low: true, ratio: 1.8, floor: 4.5, fix: 'image-card-light', fixRatio: 9.1, message: 'The text on this photo reads at 1.8:1 (needs 4.5:1). Setting the card ink light lifts it to 9.1:1.', label: 'Set card ink light', src: 'live' } as const;
	it('opens on lint\'s words beside unseen copies of the longest measured words, then swaps only the words', () => {
		vi.useFakeTimers();
		try {
			let measured: MeasuredPhoto = null;
			const node = inkFixNode('Lint says the card is thin.', { slideOf: () => 0, partOf: () => 0, source: () => DECK, onApply: () => {}, onScreen: () => true, measured: () => measured });
			document.body.append(node);
			const text = node.firstElementChild as HTMLElement;
			const cells = () => Array.from(text.children) as HTMLElement[];
			const shown = () => cells().filter((c) => c.style.visibility !== 'hidden');
			expect(text.style.display).toBe('grid');
			expect(cells().every((c) => c.style.gridArea.startsWith('1 / 1'))).toBe(true);
			expect(shown().map((c) => c.textContent)).toEqual(['Lint says the card is thin.']);
			const sizers = cells().filter((c) => c.style.visibility === 'hidden');
			expect(sizers.every((c) => c.getAttribute('aria-hidden') === 'true' && c.classList.contains('cm-ink-sizer'))).toBe(true);
			// Room for lint's words and for each fix the verdict can name, at its widest numbers; held in an attribute the theme
			// draws, so the tooltip's text is only the words shown.
			expect(sizers.map((c) => c.dataset.words)).toContain('Lint says the card is thin.');
			expect(sizers.some((c) => c.dataset.words?.startsWith('The text on this photo reads at most 88.8:1') && c.dataset.words.includes('No fix here clears it'))).toBe(true);
			expect(text.textContent).toBe('Lint says the card is thin.');
			measured = { slideIndex: 0, verdict };
			vi.advanceTimersByTime(250);
			expect(shown().map((c) => c.textContent)).toEqual([verdict.message]);
			expect(text.textContent).toBe(verdict.message);
			expect(cells().filter((c) => c.style.visibility === 'hidden')).toEqual(sizers);
			node.remove();
		} finally {
			vi.useRealTimers();
		}
	});
	it('takes the measured words however late they land while the tooltip is open (a phone reads the photo slowly)', () => {
		vi.useFakeTimers();
		try {
			let measured: MeasuredPhoto = null;
			const node = inkFixNode('Lint says the card is thin.', { slideOf: () => 0, partOf: () => 0, source: () => DECK, onApply: () => {}, onScreen: () => true, measured: () => measured });
			document.body.append(node);
			const text = node.firstElementChild as HTMLElement;
			// Twelve seconds and no measure: on the owner's iPhone the words never changed, and the watch had given up at ten.
			vi.advanceTimersByTime(12_000);
			expect(text.textContent).toBe('Lint says the card is thin.');
			measured = { slideIndex: 0, verdict };
			vi.advanceTimersByTime(250);
			expect(text.textContent).toBe(verdict.message);
			node.remove();
		} finally {
			vi.useRealTimers();
		}
	});
	it('a tooltip opened while its slide is off screen still takes the measured words when the slide is measured', () => {
		vi.useFakeTimers();
		try {
			let measured: MeasuredPhoto = null;
			// The owner's iPhone: a tap on another slide's warning opens its tooltip before the caret's move reaches the preview.
			const node = inkFixNode('Lint says the card is thin.', { slideOf: () => 0, partOf: () => 0, source: () => DECK, onApply: () => {}, onScreen: () => false, measured: () => measured });
			document.body.append(node);
			const text = node.firstElementChild as HTMLElement;
			measured = { slideIndex: 0, verdict };
			vi.advanceTimersByTime(250);
			expect(text.textContent).toBe(verdict.message);
			node.remove();
		} finally {
			vi.useRealTimers();
		}
	});
	it('reserves nothing when the measured words are there on the first frame', () => {
		const node = inkFixNode('Lint says the card is thin.', { slideOf: () => 0, partOf: () => 0, source: () => DECK, onApply: () => {}, onScreen: () => true, measured: () => ({ slideIndex: 0, verdict }) });
		const text = node.firstElementChild as HTMLElement;
		expect(text.style.display).toBe('');
		expect(text.textContent).toBe(verdict.message);
	});
});
