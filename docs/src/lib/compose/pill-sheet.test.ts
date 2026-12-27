import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSheetText, collectContextClasses, collectPillRules, PILL_SCOPE, pillSheetReady, releasePillSheet, syncPillSheet, tokenNames, warmPillSheet } from './pill-sheet';

function sheetFrom(css: string): CSSStyleSheet {
	const style = document.createElement('style');
	style.textContent = css;
	document.head.append(style);
	return style.sheet as CSSStyleSheet;
}

describe('collectPillRules', () => {
	const css = `
		article.feybon > section .fey-pill[data-shape]{display:inline-block;padding:var(--pill-pad-y) var(--pill-pad-x);background:var(--pill-bg,var(--bg))}
		article.feybon > section .fey-pill[data-shape="tag"]{border-radius:var(--pill-radius)}
		article.feybon > section h2{font-size:2em;color:var(--text-heading)}
		.card{background:var(--surface)}
		@media (min-width:1px){ article.feybon > section .fey-pill{font-size:var(--pill-fs)} .other{color:red} }
		@media print{ .unrelated{color:blue} }
	`;
	const rules = collectPillRules([sheetFrom(css)]);

	it('keeps every rule that styles a pill, and nothing else', () => {
		expect(rules.some((r) => r.includes('fey-pill[data-shape]') && r.includes('inline-block'))).toBe(true);
		expect(rules.some((r) => r.includes('data-shape="tag"') || r.includes("data-shape=\"tag\""))).toBe(true);
		expect(rules.join('\n')).not.toMatch(/h2|\.card|\.unrelated|\.other/);
	});

	it('keeps a pill rule inside @media together with its wrapper', () => {
		const wrapped = rules.find((r) => r.startsWith('@media'));
		expect(wrapped).toBeTruthy();
		expect(wrapped).toContain('fey-pill');
		expect(wrapped).not.toContain('.other');
	});

	it('keeps the rules of an avatar and an icon too: Compose draws them as the slide does', () => {
		const more = collectPillRules([
			sheetFrom(`
				article.feybon > section .fey-avatar{display:inline-grid;width:var(--avatar-size)}
				article.feybon > section .fey-avatar[data-shape="square"]{border-radius:0}
				article.feybon > section .fey-icon{display:inline-block;color:var(--icon-ink)}
				article.feybon > section .fey-icon-svg{width:1em}
				article.feybon > section h3{color:red}
			`),
		]);
		expect(more).toHaveLength(4);
		expect(more.join('\n')).not.toMatch(/h3/);
	});

	it('survives a sheet it may not read', () => {
		const hostile = { get cssRules(): CSSRuleList { throw new DOMException('no', 'SecurityError'); } } as unknown as CSSStyleSheet;
		expect(collectPillRules([hostile])).toEqual([]);
	});
});

describe('tokenNames', () => {
	it('lists each custom property the rules read once, in first-use order', () => {
		const names = tokenNames(['a{padding:var(--pill-pad-y) var(--pill-pad-x);background:var( --pill-bg , var(--bg))}', 'b{color:var(--pill-pad-y)}']);
		expect(names).toEqual(['--pill-pad-y', '--pill-pad-x', '--pill-bg', '--bg']);
	});
});

describe('buildSheetText', () => {
	it('puts the tokens on the scope and the rules inside @scope, and leaves out empty tokens', () => {
		const text = buildSheetText(['.fey-pill{display:inline-block}'], { '--pill-bg': 'red', '--empty': '' });
		expect(text.startsWith(`.${PILL_SCOPE}{--pill-bg:red}`)).toBe(true);
		expect(text).not.toContain('--empty');
		expect(text).toContain(`@scope (.${PILL_SCOPE}){.fey-pill{display:inline-block}}`);
	});

	it('carries the preview frame\'s color scheme, so light-dark() resolves as it does in the slide', () => {
		expect(buildSheetText([], { '--a': 'light-dark(#fff, #000)' }, 'dark')).toBe(`.${PILL_SCOPE}{--a:light-dark(#fff, #000);color-scheme:dark}\n@scope (.${PILL_SCOPE}){}`);
		expect(buildSheetText([], {}, 'light dark')).toContain('color-scheme:light dark');
	});

	it('keeps a scheme the deck pins with `only`', () => {
		expect(buildSheetText([], {}, 'only dark')).toContain('color-scheme:only dark');
		expect(buildSheetText([], {}, 'light dark only')).toContain('color-scheme:light dark only');
	});

	it('writes no scheme it does not recognize, so a stray value can never reach the stylesheet', () => {
		expect(buildSheetText([], {}, 'dark; background:red')).not.toContain('color-scheme');
		expect(buildSheetText([], {}, '')).not.toContain('color-scheme');
	});
});

describe('syncPillSheet', () => {
	afterEach(releasePillSheet);

	it('is not ready, and does not throw, when there is no preview frame', () => {
		expect(syncPillSheet()).toBe(false);
		expect(pillSheetReady()).toBe(false);
	});

	it('reads nothing from a frame that is still parsing (Gecko would start its layout early, and warn)', () => {
		// Past the capability check, so the guard under test is what stops the read (the DOM shim has no adoptedStyleSheets).
		const hadAdopted = 'adoptedStyleSheets' in document;
		if (!hadAdopted) Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, writable: true, value: [] });
		const frame = document.createElement('iframe');
		frame.className = 'live';
		document.body.appendChild(frame);
		try {
			const doc = frame.contentDocument as Document;
			doc.body.innerHTML = '<section></section>';
			Object.defineProperty(doc, 'readyState', { configurable: true, get: () => 'loading' });
			let reads = 0;
			const win = frame.contentWindow as Window;
			const real = win.getComputedStyle.bind(win);
			win.getComputedStyle = ((el: Element) => { reads++; return real(el); }) as typeof win.getComputedStyle;
			let sheetsRead = 0;
			Object.defineProperty(doc, 'styleSheets', { configurable: true, get: () => { sheetsRead++; return []; } });
			expect(syncPillSheet()).toBe(false);
			expect(reads, 'no computed style read').toBe(0);
			expect(sheetsRead, 'no stylesheet read').toBe(0);
		} finally {
			frame.remove();
			if (!hadAdopted) delete (document as { adoptedStyleSheets?: unknown }).adoptedStyleSheets;
		}
	});
});

describe('collectContextClasses', () => {
	it('names the layouts that set a pill color from context, and not those that style the pill itself', () => {
		const sheet = sheetFrom(`
			section.kpi > .cell-stage > ol > li { --fey-pill-bg: var(--state-pass-hue); }
			section.kpi.attention > .cell-stage > ol > li:nth-child(1) { --fey-pill-edge: var(--warn-signal); }
			section.cards .fey-pill { --fey-pill-bg: red; }
			section.table td { color: var(--text-body); }
			@media (min-width: 1px) { section.ops > ol > li { --fey-pill-ink: x; } }
		`);
		expect([...collectContextClasses([sheet])].sort()).toEqual(['attention', 'kpi', 'ops']);
	});
});

// THE SCAN IS SPREAD OUT AND DONE ONCE. Read in one go while a phone built its hidden Compose, the frame's 6,450 rules were
// about 0.4 s of a freeze just after the Studio looked ready (2026-12-27-studio-phone-ready-freeze.md).
describe('the scan', () => {
	/** A stand-in sheet that counts what is read from it. */
	function countingSheet(n: number) {
		const reads = { selectors: 0, layerText: 0 };
		const style = { getPropertyValue: () => '' };
		const rule = (i: number) => ({
			get selectorText() {
				reads.selectors++;
				return i % 50 ? `section.a${i} p` : '.fey-pill';
			},
			cssText: `.fey-pill{order:${i}}`,
			style,
		});
		const layer = {
			cssRules: Array.from({ length: n }, (_, i) => rule(i)),
			get cssText() {
				reads.layerText++;
				return '@layer x{}';
			},
		};
		return { sheet: { cssRules: [layer, rule(0)] } as unknown as CSSStyleSheet, reads };
	}
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		document.body.innerHTML = '';
	});

	it('reads a sheet once, and never serializes a block it does not keep', () => {
		const { sheet, reads } = countingSheet(500);
		expect(collectPillRules([sheet])).toEqual(['.fey-pill{order:0}']);
		collectContextClasses([sheet]);
		collectPillRules([sheet]);
		// `in` does not read the getter, so this is one read per rule.
		expect(reads.selectors).toBe(501);
		expect(reads.layerText).toBe(0);
	});

	it('reads again when the sheet gained a rule', () => {
		const el = document.createElement('style');
		el.textContent = '.fey-pill{color:red}';
		document.head.append(el);
		const sheet = el.sheet as CSSStyleSheet;
		expect(collectPillRules([sheet])).toHaveLength(1);
		sheet.insertRule('.fey-icon{color:blue}');
		expect(collectPillRules([sheet])).toHaveLength(2);
	});

	it('warms in short tasks, none of them the caller\'s, then calls back once', () => {
		vi.useFakeTimers();
		const { sheet, reads } = countingSheet(2000);
		const frame = document.createElement('iframe');
		frame.className = 'live';
		document.body.append(frame);
		Object.defineProperty(frame, 'contentDocument', { value: { readyState: 'complete', styleSheets: [sheet] } });
		// A clock that only the rules move: each read costs 0.1 ms, so 2,000 rules are 200 ms of work.
		vi.spyOn(performance, 'now').mockImplementation(() => reads.selectors * 0.1);
		const done = vi.fn();
		warmPillSheet(done);
		expect(reads.selectors).toBe(0);
		let longest = 0;
		let tasks = 0;
		while (!done.mock.calls.length && tasks < 1000) {
			const before = reads.selectors;
			vi.advanceTimersToNextTimer();
			longest = Math.max(longest, reads.selectors - before);
			tasks++;
		}
		expect(reads.selectors).toBe(2001);
		expect(longest).toBeLessThan(150);
		expect(done).toHaveBeenCalledTimes(1);
		// Everything is cached now, so the next ask is answered at once.
		const again = vi.fn();
		warmPillSheet(again);
		expect(again).toHaveBeenCalledTimes(1);
	});

	it('stops when it is cancelled', () => {
		vi.useFakeTimers();
		const { sheet, reads } = countingSheet(100);
		const frame = document.createElement('iframe');
		frame.className = 'live';
		document.body.append(frame);
		Object.defineProperty(frame, 'contentDocument', { value: { readyState: 'complete', styleSheets: [sheet] } });
		const done = vi.fn();
		warmPillSheet(done)();
		vi.runAllTimers();
		expect(done).not.toHaveBeenCalled();
		expect(reads.selectors).toBe(0);
	});
});
