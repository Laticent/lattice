import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSheetText, collectContextClasses, collectPillRules, contextClasses, PILL_SCOPE, pillSheetReady, releasePillSheet, syncPillSheet, tokenNames } from './pill-sheet';

const NAMES = ['fey-pill', 'fey-avatar', 'fey-icon'];
const ENGINE = { names: NAMES, rules: ['.fey-pill{color:var(--ink)}'], contextClasses: ['kpi'] };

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
	const rules = collectPillRules([sheetFrom(css)], NAMES);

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
		], NAMES);
		expect(more).toHaveLength(4);
		expect(more.join('\n')).not.toMatch(/h3/);
	});

	it('survives a sheet it may not read', () => {
		const hostile = { get cssRules(): CSSRuleList { throw new DOMException('no', 'SecurityError'); } } as unknown as CSSStyleSheet;
		expect(collectPillRules([hostile], NAMES)).toEqual([]);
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
		expect(syncPillSheet(ENGINE, '')).toBe(false);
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
			expect(syncPillSheet(ENGINE, '')).toBe(false);
			expect(reads, 'no computed style read').toBe(0);
			expect(sheetsRead, 'no stylesheet read').toBe(0);
		} finally {
			frame.remove();
			if (!hadAdopted) delete (document as { adoptedStyleSheets?: unknown }).adoptedStyleSheets;
		}
	});
});

// The frame's engine sheet holds about 6,450 rules, and walking them held a phone's main thread for about 0.4 s just after
// the Studio looked ready (2026-12-27-studio-phone-ready-freeze.md). Its object rules come with the kernels instead.
describe('syncPillSheet and the frame\'s sheets', () => {
	let sheetText = '';
	class Sheet {
		cssRules = [{ cssText: '@scope (.cs-pill-scope){}' }];
		replaceSync(text: string) { sheetText = text; }
	}
	function liveFrameWith(...sheets: { id: string; sheet: object }[]) {
		const frame = document.createElement('iframe');
		frame.className = 'live';
		document.body.append(frame);
		const doc = frame.contentDocument as Document;
		doc.body.innerHTML = '<section></section>';
		Object.defineProperty(doc, 'styleSheets', { configurable: true, value: sheets.map(({ id, sheet }) => Object.defineProperty(sheet, 'ownerNode', { value: { id } })) });
	}
	beforeEach(() => {
		sheetText = '';
		vi.stubGlobal('CSSStyleSheet', Sheet);
		Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, writable: true, value: [] });
	});
	afterEach(() => {
		releasePillSheet();
		vi.unstubAllGlobals();
		delete (document as { adoptedStyleSheets?: unknown }).adoptedStyleSheets;
		document.body.innerHTML = '';
	});

	it('never reads the engine sheet, and adds what the deck\'s own style says', () => {
		let reads = 0;
		const walked = () => ({ cssRules: [{ get selectorText() { reads++; return '.fey-pill'; }, cssText: '.fey-pill{order:1}', style: { cssText: '' } }] });
		const deck = { cssRules: [{ selectorText: '.fey-pill', cssText: '.fey-pill{order:7}', style: { cssText: 'order:7' } }] };
		liveFrameWith({ id: 'feybon-sheet-outgoing', sheet: walked() }, { id: 'feybon-sheet', sheet: walked() }, { id: 'feybon-theme', sheet: deck });
		expect(syncPillSheet(ENGINE, '')).toBe(true);
		expect(reads).toBe(0);
		// The deck's rule comes after the engine's, as it does in the frame.
		expect(sheetText).toMatch(/\.fey-pill\{color:var\(--ink\)\}\s*\.fey-pill\{order:7\}/);
		expect([...contextClasses()]).toEqual(['kpi']);
	});

	it('reads the engine sheet for a saved theme that styles an object itself, and only for that one', () => {
		const composed = { cssRules: [{ selectorText: '.fey-pill', cssText: '.fey-pill{order:9}', style: { cssText: '' } }] };
		liveFrameWith({ id: 'feybon-sheet', sheet: composed });
		syncPillSheet(ENGINE, ':root{--accent:red}');
		expect(sheetText).not.toContain('order:9');
		syncPillSheet(ENGINE, ':root{--accent:red} section .fey-pill{order:9}');
		expect(sheetText).toContain('.fey-pill{order:9}');
		// The composed sheet already holds the engine's own rules, so they are not added a second time.
		expect(sheetText).not.toContain(ENGINE.rules[0]);
	});

	it('waits while the engine sheet is still loading: its tokens would be empty', () => {
		liveFrameWith({ id: 'feybon-theme', sheet: { cssRules: [] } });
		expect(syncPillSheet(ENGINE, '')).toBe(false);
		document.body.innerHTML = '';
		// A browser that lists the sheet before it has loaded refuses to give its rules.
		liveFrameWith({ id: 'feybon-sheet', sheet: { get cssRules() { throw new DOMException('loading', 'InvalidAccessError'); } } });
		expect(syncPillSheet(ENGINE, '')).toBe(false);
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
