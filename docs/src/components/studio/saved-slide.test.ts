import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureSavedSlide, deckSignature, dropStaleSavedSlide, fingerprint, forgetSavedSlide, paintSavedSlide, possibleArms, ruleApplies, SAVED_SLIDE_KEY, type SavedSlide, saveSavedSlide, slideFacts, storeSavedSlide, testableSelector, trimmedCss } from './saved-slide';

// A document with one slide, the shape the preview frame holds.
// Built in a frame: a document without a window gets no parsed style sheets here.
function slideDoc(): Document {
	const frame = document.createElement('iframe');
	document.body.appendChild(frame);
	const doc = frame.contentDocument as Document;
	doc.body.innerHTML = '<article class="feybon"><section class="cards-grid"><p><code>Quarter 11</code></p><h2>Results</h2><ul><li>One</li></ul></section></article>';
	return doc;
}
function sheetFor(doc: Document, css: string): CSSStyleSheet {
	const style = doc.createElement('style');
	style.textContent = css;
	doc.head.appendChild(style);
	return style.sheet as CSSStyleSheet;
}

describe('fingerprint and deckSignature', () => {
	it('is stable for the same text and differs for a one-character change', () => {
		expect(fingerprint('## Slide')).toBe(fingerprint('## Slide'));
		expect(fingerprint('## Slide')).not.toBe(fingerprint('## Slidf'));
	});
	it('ties the deck signature to the deck text and the site mode', () => {
		expect(deckSignature('## A', 'light')).toBe(deckSignature('## A', 'light'));
		expect(deckSignature('## A', 'light')).not.toBe(deckSignature('## B', 'light'));
		expect(deckSignature('## A', 'light')).not.toBe(deckSignature('## A', 'dark'));
	});
});

describe('testableSelector', () => {
	it('removes interaction states and pseudo-elements, keeping the element', () => {
		expect(testableSelector('a:hover')).toBe('a');
		expect(testableSelector('li::marker')).toBe('li');
		expect(testableSelector('x > :focus-visible')).toBe('x > *');
		expect(testableSelector('::before')).toBe('*');
	});
	it('keeps structural selectors and relative ones whole', () => {
		expect(testableSelector('p:has(+ h2) > code')).toBe('p:has(+ h2) > code');
		expect(testableSelector('section:where([data-family="tall"], [data-family="square"]) .chart')).toBe('section:where([data-family="tall"], [data-family="square"]) .chart');
		expect(testableSelector('article.feybon > section.cards-grid > ul > li')).toBe('article.feybon > section.cards-grid > ul > li');
	});
});

describe('ruleApplies', () => {
	it('matches what is on the slide and nothing else', () => {
		const doc = slideDoc();
		expect(ruleApplies(doc, 'article.feybon > section.cards-grid > ul > li')).toBe(true);
		expect(ruleApplies(doc, 'article.feybon > section.bar .chart-body')).toBe(false);
		// A selector list inside :where must not be split at its commas: neither branch is on the slide.
		expect(ruleApplies(doc, 'section.bar:where([data-family="tall"], [data-family="strip"]) svg')).toBe(false);
	});
	it('keeps a rule that excludes a state, which the static copy never has', () => {
		expect(ruleApplies(slideDoc(), 'li:not(:hover)')).toBe(true);
		expect(ruleApplies(slideDoc(), 'section:not(:disabled) h2')).toBe(true);
	});
	it('keeps a rule whose selector it cannot parse', () => {
		expect(ruleApplies(slideDoc(), '&:unknown-thing(')).toBe(true);
	});
});

describe('possibleArms', () => {
	const plain = { paned: false, classes: new Set(['list']) };
	const KEPT = ['section:where(:not(fey-pane)) h2', '.cell-stage:has(> .fey-pane-body)', ':is(section, fey-pane) h2', 'section[title="a, fey-pane"]', '.fey-pane-body p', 'article.feybon > section.quote\\:x h2', 'article.feybon > section.quoté h2', '.\\31 fey-pane', 'section.quote h2', '&:unknown-thing(', 'article.feybon > section.quote:is('];
	it('drops the arms that need a pane, or a layout the slide does not use', () => {
		expect(possibleArms('article.feybon > section.list li, article.feybon > section fey-pane.list li', plain)).toBe('article.feybon > section.list li');
		expect(possibleArms('article.feybon > section fey-pane.list > li, fey-pane h2, section > fey-pane', plain)).toBe('');
		expect(possibleArms('article.feybon > section.quote p, article.feybon > section.list[title="(,"] p, article.feybon > section.list-tight p', plain)).toBe('article.feybon > section.list[title="(,"] p');
	});
	it('keeps every arm that could match', () => {
		for (const kept of KEPT) expect(possibleArms(kept, plain)).toBe(kept);
		const paned = 'article.feybon > section.list li, article.feybon > section fey-pane.quote li, fey-pane h2';
		expect(possibleArms(paned, { ...plain, paned: true })).toBe(paned);
	});
	it('reads the facts from the slide', () => {
		expect(slideFacts(slideDoc())).toEqual({ paned: false, classes: new Set(['cards-grid']) });
	});
	const PANED = 'section.cards-grid h2, section fey-pane.cards-grid h2 { color: red } section fey-pane h2 { color: blue }';
	it('never asks about pane arms on a slide with no pane', async () => {
		const doc = slideDoc();
		const sheet = sheetFor(doc, PANED);
		const asked: string[] = [];
		const real = doc.querySelector.bind(doc);
		doc.querySelector = ((sel: string) => {
			asked.push(sel);
			return real(sel);
		}) as typeof doc.querySelector;
		const css = await trimmedCss(doc, undefined, [sheet]);
		expect(asked).toEqual(['fey-pane', 'section.cards-grid h2']);
		expect(css).toMatch(/^section\.cards-grid h2 \{\s*color: red;?\s*\}$/);
	});
	it('keeps a page rule whole', async () => {
		// A browser gives a page rule a selectorText; jsdom does not, so the rules are built by hand.
		class CSSPageRule {
			constructor(
				readonly selectorText: string,
				readonly cssText: string,
			) {}
		}
		const rules = [new CSSPageRule('', '@page { margin: 0px; }'), new CSSPageRule(':first', '@page :first { margin: 1px; }')];
		const sheet = { cssRules: rules } as unknown as CSSStyleSheet;
		expect(await trimmedCss(slideDoc(), undefined, [sheet])).toBe('@page { margin: 0px; }\n@page :first { margin: 1px; }');
	});
	it('keeps every arm of a rule that holds a nested one, whose weight they decide', async () => {
		// jsdom does not parse nested CSS, so the rule is built by hand.
		class CSSStyleRule {
			selectorText = 'h2, section fey-pane.list h2';
			cssText = `${this.selectorText} { & { color: red; } }`;
			cssRules = [{}];
		}
		const sheet = { cssRules: [new CSSStyleRule()] } as unknown as CSSStyleSheet;
		expect(await trimmedCss(slideDoc(), undefined, [sheet])).toContain('fey-pane.list h2');
	});
	it('keeps pane arms on a slide that has one', async () => {
		const doc = slideDoc();
		doc.querySelector('section')?.insertAdjacentHTML('beforeend', '<fey-pane class="cards-grid"><h2>B</h2></fey-pane>');
		const css = await trimmedCss(doc, undefined, [sheetFor(doc, PANED)]);
		expect(css).toContain('fey-pane.cards-grid h2');
		expect(css).toContain('blue');
	});
});

describe('trimmedCss', () => {
	it('keeps the rules the slide uses, groups with a used rule inside, and every other at-rule whole', async () => {
		const doc = slideDoc();
		const sheet = sheetFor(doc, ['section.cards-grid li { color: red; }', 'section.bar .chart { color: blue; }', '@media (min-width: 1px) { h2 { margin: 0; } .missing { color: green; } }', '@media print { .missing { color: green; } }', '@font-face { font-family: X; src: url(x.woff2); }'].join('\n'));
		const css = await trimmedCss(doc, undefined, [sheet]);
		expect(css).toContain('section.cards-grid li');
		expect(css).not.toContain('section.bar');
		expect(css).toMatch(/@media \(min-width: 1px\)\s*\{h2/);
		expect(css).not.toContain('.missing');
		expect(css).not.toContain('@media print');
		expect(css).toContain('@font-face');
	});
	it('yields while it walks a large sheet', async () => {
		const doc = slideDoc();
		const sheet = sheetFor(doc, Array.from({ length: 1000 }, (_, i) => `.r${i} { color: red; }`).join('\n'));
		let pauses = 0;
		await trimmedCss(doc, async () => void pauses++, [sheet]);
		expect(pauses).toBe(2);
	});
});

describe('captureSavedSlide', () => {
	it('copies the markup without scripts or stylesheet links, at the frame size', async () => {
		const frame = document.createElement('iframe');
		document.body.appendChild(frame);
		const doc = frame.contentDocument as Document;
		doc.open();
		doc.write('<!doctype html><html><head><link rel="stylesheet" href="x.css"><script>1</script><style>h2{color:red}</style></head><body><article class="feybon"><section><h2>Results</h2></section></article></body></html>');
		doc.close();
		frame.style.width = '1280px';
		frame.style.height = '720px';
		const r = await captureSavedSlide(frame, { deckId: 'd', slideIndex: 3, sig: 's' });
		expect(r).toMatchObject({ v: 1, deckId: 'd', slideIndex: 3, sig: 's', w: 1280, h: 720 });
		expect(r?.html).toContain('<h2>Results</h2>');
		expect(r?.html).toContain('h2{color:red}');
		expect(r?.html).not.toContain('<script');
		expect(r?.html).not.toContain('x.css');
		frame.remove();
	});
	const frameWith = (html: string) => {
		const frame = document.createElement('iframe');
		document.body.appendChild(frame);
		const doc = frame.contentDocument as Document;
		doc.open();
		doc.write(html);
		doc.close();
		return frame;
	};
	it('puts the trimmed rules where the stylesheet link was, so the cascade order is the live frame\'s', async () => {
		const frame = frameWith('<!doctype html><html><head><style id="frame">a{}</style><link rel="stylesheet" href="x.css"><style id="theme">b{}</style></head><body><h2>T</h2></body></html>');
		const r = await captureSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' });
		const head = r?.html.match(/<head>([\s\S]*)<\/head>/)?.[1] ?? '';
		expect(head.indexOf('id="frame"')).toBeLessThan(head.indexOf('<style>'));
		expect(head.indexOf('<style>')).toBeLessThan(head.indexOf('id="theme"'));
		frame.remove();
	});
	it('saves a slide whose security policy merely names blob: as a source', async () => {
		const frame = frameWith(`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="img-src 'self' data: blob:"></head><body><h2>T</h2></body></html>`);
		expect(await captureSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' })).not.toBeNull();
		frame.remove();
	});
	it('does not save a slide whose background is a session-only photo', async () => {
		const frame = frameWith('<!doctype html><html><head></head><body><section style="background-image:url(blob:https://x/1)"><h2>T</h2></section></body></html>');
		expect(await captureSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' })).toBeNull();
		frame.remove();
	});
	it('does not save a slide that shows a session-only photo', async () => {
		const frame = frameWith('<!doctype html><html><head></head><body><img src="blob:https://x/1"><h2>T</h2></body></html>');
		expect(await captureSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' })).toBeNull();
		frame.remove();
	});
	// A baked finish glow (lib/runtime/glow-apply.mjs, #4437) sits on the finish layer as a blob URL that dies with the
	// page. It is a faster picture of the CSS glow, not content: the copy goes back to the CSS glow, which is also what
	// the next visit's live slide shows until its own bake, and the slide is still saved.
	const BAKED = '<div class="finish-layer" data-glow-baked="w 60" data-glow-baked-edge="" style="--fin-wash-baked: url(&quot;blob:https://x/glow&quot;); --fin-edge-baked: url(&quot;blob:https://x/edge&quot;); opacity: 1"></div>';
	it('saves a slide whose finish glow is baked, with the CSS glow in the copy', async () => {
		const frame = frameWith(`<!doctype html><html><head></head><body><section>${BAKED}<h2>T</h2></section></body></html>`);
		const r = await captureSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' });
		expect(r).not.toBeNull();
		expect(r?.html).not.toContain('blob:');
		expect(r?.html).not.toContain('data-glow-baked');
		expect(r?.html).toContain('class="finish-layer"');
		expect(r?.html).toContain('opacity: 1');
		// The live slide keeps its baked glow: only the copy changes.
		expect(frame.contentDocument?.querySelector('.finish-layer')?.getAttribute('data-glow-baked')).toBe('w 60');
		frame.remove();
	});
	it('still refuses a session-only photo on a slide whose finish glow is baked', async () => {
		const frame = frameWith(`<!doctype html><html><head></head><body><section>${BAKED}<img src="blob:https://x/1"><h2>T</h2></section></body></html>`);
		expect(await captureSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' })).toBeNull();
		frame.remove();
	});
});

describe('saveSavedSlide', () => {
	beforeEach(() => localStorage.clear());
	it('stores nothing when the slide or deck changed before the write', async () => {
		const frame = document.createElement('iframe');
		document.body.appendChild(frame);
		frame.contentDocument?.write('<h2>T</h2>');
		frame.style.opacity = '1';
		let current = true;
		const stale = saveSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' }, () => current);
		current = false;
		expect(await stale.done).toBe(false);
		expect(localStorage.getItem(SAVED_SLIDE_KEY)).toBeNull();
		expect(await saveSavedSlide(frame, { deckId: 'd', slideIndex: 0, sig: 's' }, () => true).done).toBe(true);
		expect(localStorage.getItem(SAVED_SLIDE_KEY)).not.toBeNull();
		frame.remove();
	});
});

describe('storage', () => {
	const record: SavedSlide = { v: 1, deckId: 'd1', slideIndex: 2, sig: 'abc', w: 1280, h: 720, bg: 'rgb(250, 247, 242)', html: '<!doctype html><html><body><h2>Two</h2></body></html>' };
	beforeEach(() => localStorage.clear());
	it('forgets the copy only when it came from the deck being deleted', () => {
		storeSavedSlide(record);
		forgetSavedSlide('other');
		expect(localStorage.getItem(SAVED_SLIDE_KEY)).not.toBeNull();
		forgetSavedSlide('d1');
		expect(localStorage.getItem(SAVED_SLIDE_KEY)).toBeNull();
	});
	it('forgets it unconditionally on Delete Everything', () => {
		storeSavedSlide(record);
		forgetSavedSlide();
		expect(localStorage.getItem(SAVED_SLIDE_KEY)).toBeNull();
	});
});

describe('paintSavedSlide (the head part)', () => {
	const record: SavedSlide = { v: 1, deckId: 'd1', slideIndex: 2, sig: 'abc', w: 1280, h: 720, bg: 'rgb(250, 247, 242)', html: '<!doctype html><html><body><h2>Two</h2></body></html>' };
	const shell = () => {
		document.body.innerHTML = '<div id="ssr-slidebox"></div>';
		document.documentElement.setAttribute('data-ssr-rect', '1');
		document.documentElement.style.setProperty('--sb-w', '640px');
	};
	beforeEach(() => {
		localStorage.clear();
		shell();
	});
	afterEach(() => {
		document.documentElement.removeAttribute('data-ssr-rect');
		document.documentElement.removeAttribute('data-ssr-saved-slide');
		document.body.innerHTML = '';
	});
	const painted = () => document.querySelector<HTMLIFrameElement>('#ssr-slidebox iframe.ssr-saved-slide');

	it('paints the copy for the deck and slide the Studio will open, scaled to the box and hidden until ready', () => {
		storeSavedSlide(record);
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		const f = painted();
		expect(f).not.toBeNull();
		expect(f?.dataset.sig).toBe('abc');
		expect(f?.style.opacity).toBe('0');
		expect(f?.style.transform).toBe('scale(0.5)');
		expect(f?.style.background).toBe('rgb(250, 247, 242)');
		expect(document.documentElement.hasAttribute('data-ssr-saved-slide')).toBe(true);
	});
	it('paints nothing for another slide, another deck, or without the stored box', () => {
		storeSavedSlide(record);
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 3 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		expect(painted()).toBeNull();
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd2', slideIndex: 2 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		expect(painted()).toBeNull();
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		document.documentElement.removeAttribute('data-ssr-rect');
		paintSavedSlide(SAVED_SLIDE_KEY);
		expect(painted()).toBeNull();
	});
	it("paints this tab's own deck, not the deck another tab used last", () => {
		storeSavedSlide(record);
		// Another tab moved the shared key to d1, where the saved slide is; this tab has d2 open.
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		sessionStorage.setItem('feybon-studio-tab-deck', JSON.stringify({ deckId: 'd2', slideIndex: 2 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		expect(painted(), 'no flash of the other tab’s deck').toBeNull();
		// This tab's own deck is the saved slide's, whatever the shared key says.
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd2', slideIndex: 0 }));
		sessionStorage.setItem('feybon-studio-tab-deck', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		expect(painted()?.dataset.sig).toBe('abc');
	});
	it('an address naming this deck still paints; one naming another deck, or carrying another param, paints none', () => {
		storeSavedSlide(record);
		sessionStorage.removeItem('feybon-studio-tab-deck');
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		try {
			history.replaceState(null, '', `${location.pathname}?deck=d1`);
			paintSavedSlide(SAVED_SLIDE_KEY);
			expect(painted(), '?deck= alone is this tab’s own deck, not a link').not.toBeNull();
			shell();
			history.replaceState(null, '', `${location.pathname}?deck=d2`);
			paintSavedSlide(SAVED_SLIDE_KEY);
			expect(painted(), 'the tab opens d2: no copy of d1').toBeNull();
			history.replaceState(null, '', `${location.pathname}?deck=d1&lesson=intro`);
			paintSavedSlide(SAVED_SLIDE_KEY);
			expect(painted(), 'a lesson link is a query').toBeNull();
		} finally {
			history.replaceState(null, '', location.pathname);
		}
	});
	describe('on a first visit, with no deck of its own', () => {
		const first: SavedSlide = { ...record, deckId: 'welcome', slideIndex: 0, sig: 'first', html: '<!doctype html><html style="--slide-edge-k: %K%;"><body><img src="%O%/a.png"><h1>Welcome</h1></body></html>' };
		// The painter listens on this promise before the test does, so its work is done once this resolves.
		const settle = async () => void (await window.__studioFirstSlide);
		beforeEach(() => {
			sessionStorage.clear();
			document.body.innerHTML = '<div id="studio-ssr-shell"><div id="ssr-slidebox"></div></div>';
			window.__studioFirstSlide = Promise.resolve(first);
		});
		afterEach(() => {
			window.__studioFirstSlide = undefined;
			history.replaceState(null, '', location.pathname);
		});
		it("paints the build's copy, with this page's origin and the slide's own width filled in", async () => {
			paintSavedSlide(SAVED_SLIDE_KEY);
			await settle();
			expect(painted()?.dataset.sig).toBe('first');
			expect(painted()?.style.opacity).toBe('0');
			expect(painted()?.srcdoc).toContain(`src="${location.origin}/a.png"`);
			expect(painted()?.srcdoc, '100 / the 640px box').toContain('--slide-edge-k: 0.15625;');
		});
		it('asks the engine to wait for the editor (studio-boot.ts) beside an editor, never on a phone or without a copy (#4601)', async () => {
			const root = document.documentElement;
			try {
				for (const [bp, address, late] of [['wide', '', '1'], ['mobile', '', undefined], ['wide', '?deck=gallery', undefined]] as const) {
					delete root.dataset.late;
					root.dataset.ssrBp = bp;
					history.replaceState(null, '', `${location.pathname}${address}`);
					paintSavedSlide(SAVED_SLIDE_KEY);
					await settle();
					expect(root.dataset.late, `${bp} ${address}`).toBe(late);
				}
			} finally {
				delete root.dataset.late;
				delete root.dataset.ssrBp;
			}
		});
		it('paints nothing for a link to another deck', async () => {
			history.replaceState(null, '', `${location.pathname}?deck=gallery`);
			paintSavedSlide(SAVED_SLIDE_KEY);
			await settle();
			expect(painted()).toBeNull();
		});
		it('paints nothing once the app has mounted, or once its shell is gone', async () => {
			paintSavedSlide(SAVED_SLIDE_KEY);
			(document.getElementById('studio-ssr-shell') as HTMLElement).dataset.handoff = 'chrome';
			await settle();
			expect(painted(), 'the app has mounted').toBeNull();
			delete (document.getElementById('studio-ssr-shell') as HTMLElement).dataset.handoff;
			const box = document.getElementById('ssr-slidebox') as HTMLElement;
			paintSavedSlide(SAVED_SLIDE_KEY);
			box.remove();
			await settle();
			expect(box.childElementCount, 'the shell is gone').toBe(0);
		});
		it('never paints it for a visitor with a deck of their own, whose copy may be missing', async () => {
			localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'welcome', slideIndex: 0 }));
			paintSavedSlide(SAVED_SLIDE_KEY);
			await settle();
			expect(painted()).toBeNull();
		});
	});
	it('runs from its own source text, as the page head runs it', () => {
		storeSavedSlide(record);
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		new Function(`(${paintSavedSlide.toString()})(${JSON.stringify(SAVED_SLIDE_KEY)});`)();
		expect(painted()).not.toBeNull();
	});
	it('drops a copy saved from another version of the deck, and keeps a current one', () => {
		storeSavedSlide(record);
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		dropStaleSavedSlide('abc', 2);
		dropStaleSavedSlide('abc'); // the app does not know its slide yet
		expect(document.documentElement.hasAttribute('data-ssr-saved-slide'), 'a current copy was dropped').toBe(true);
		expect(painted()?.style.opacity).toBe('0');
		dropStaleSavedSlide('changed', 2);
		expect(document.documentElement.hasAttribute('data-ssr-saved-slide'), 'the shell keeps the raised layer without a copy').toBe(false);
	});
	it('claims the title font for the page before the frame that uses it exists (Firefox counts no use in a frame)', () => {
		const framesThen: number[] = [];
		const load = vi.fn((_font: string) => {
			framesThen.push(document.querySelectorAll('iframe').length);
			return Promise.reject(new Error('offline'));
		});
		Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
		try {
			storeSavedSlide(record);
			localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
			paintSavedSlide(SAVED_SLIDE_KEY);
			expect(load).toHaveBeenCalledWith(expect.stringContaining('Playfair Display'));
			expect(framesThen).toEqual([0]);
			expect(painted(), 'and the slide is painted, font or no font').not.toBeNull();
		} finally {
			Reflect.deleteProperty(document, 'fonts');
		}
	});
	it('says when the copy is on screen, which the failure rules in studio.astro read', async () => {
		storeSavedSlide(record);
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		expect(document.documentElement.getAttribute('data-ssr-saved-slide'), 'said to be shown before it was').toBe('');
		painted()?.dispatchEvent(new Event('load'));
		await vi.waitFor(() => expect(document.documentElement.getAttribute('data-ssr-saved-slide')).toBe('shown'));
		expect(painted()?.style.opacity).toBe('1');
	});
	it('drops the copy of a slide the author has left, and its fonts arriving late do not bring it back', async () => {
		storeSavedSlide(record);
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: 'd1', slideIndex: 2 }));
		paintSavedSlide(SAVED_SLIDE_KEY);
		const copy = painted() as HTMLIFrameElement;
		dropStaleSavedSlide('abc', 3);
		expect(document.documentElement.hasAttribute('data-ssr-saved-slide')).toBe(false);
		copy.dispatchEvent(new Event('load'));
		for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
		expect(copy.style.opacity).toBe('0');
	});
});
