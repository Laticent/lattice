import { afterEach, describe, expect, it } from 'vitest';
import { applyPaint, drawnFromSettings, drewSection, headingOf, PaintMemo, type PillPaint, readSlidePaint, rowsOf, rowTexts, sameLabels, shapeKey } from './pill-context';

// A slide shaped like the engine's kpi: the row's POSITION picks the status pill's colors. The engine sets them on the
// row and the pill inherits them; the test DOM does not inherit custom properties, so these rules reach the pill
// itself. Inheritance on a real slide is the e2e's to prove (compose-fidelity.spec.ts, the kpi status pill).
const CSS = `
	section { --lat-pill-ink: ink-default; }
	section.kpi > ol > li .lat-pill { --lat-pill-bg: pass-fill; --lat-pill-edge: pass-edge; --lat-pill-ink: pass-ink; }
	section.kpi.attention > ol > li:nth-child(1) .lat-pill { --lat-pill-bg: warn-fill; --lat-pill-edge: warn-edge; --lat-pill-ink: warn-ink; }
	section.kpi > ol > li .lat-pill ~ .lat-pill { --lat-pill-bg: neutral; --lat-pill-edge: neutral-edge; --lat-pill-ink: ink-default; }
`;

function slide(html: string, cls = 'kpi attention'): HTMLElement {
	const style = document.createElement('style');
	style.textContent = CSS;
	document.head.append(style);
	const s = document.createElement('section');
	s.className = cls;
	s.innerHTML = html;
	document.body.append(s);
	return s;
}

const pill = (label: string) => `<span class="lat-pill" data-shape="tag">${label}</span>`;
const read = (s: Element) => readSlidePaint(s, (el) => getComputedStyle(el));

afterEach(() => {
	document.head.innerHTML = '';
	document.body.innerHTML = '';
});

describe('readSlidePaint', () => {
	it('reads the color each row gives its pill, by position', () => {
		const s = slide(`<ol><li>2.4% ${pill('At risk')}</li><li>$11.7M ${pill('On plan')}</li></ol>`);
		expect(read(s)).toEqual([
			{ label: 'At risk', vars: { '--lat-pill-bg': 'warn-fill', '--lat-pill-edge': 'warn-edge', '--lat-pill-ink': 'warn-ink' } },
			{ label: 'On plan', vars: { '--lat-pill-bg': 'pass-fill', '--lat-pill-edge': 'pass-edge', '--lat-pill-ink': 'pass-ink' } },
		]);
	});

	it('carries only what the context changed: a value equal to the slide’s own stays with the pill sheet', () => {
		const s = slide(`<ol><li>1 ${pill('A')} ${pill('B')}</li></ol>`);
		const [, second] = read(s);
		expect(second.vars).toEqual({ '--lat-pill-bg': 'neutral', '--lat-pill-edge': 'neutral-edge' });
	});

	it('reads nothing from a layout that does not color its pills', () => {
		const s = slide(`<p>Shipped ${pill('SHIPPED')}</p>`, 'content');
		expect(read(s)).toEqual([{ label: 'SHIPPED', vars: {} }]);
	});

	it('leaves a pill with its own color to the pill sheet: an author’s c2 is not context', () => {
		const style = document.createElement('style');
		style.textContent = `.lat-pill[data-c='c2'] { --lat-pill-bg: cat2pale; --lat-pill-edge: cat2edge; }`;
		document.head.append(style);
		const s = slide(`<p>Shipped <span class="lat-pill" data-shape="tag" data-c="c2">SHIPPED</span></p>`, 'content');
		expect(read(s)).toEqual([{ label: 'SHIPPED', vars: {} }]);
	});

	it('refuses a value that is not a color: nothing that loads a resource crosses into the Studio page', () => {
		const style = document.createElement('style');
		style.textContent = `.lat-pill { --lat-pill-bg: url(https://example.test/x.png); --lat-pill-edge: light-dark(#8A5600, #9D6A3C); }`;
		document.head.append(style);
		const s = slide(`<p>${pill('A')}</p>`, 'content');
		expect(read(s)[0].vars).toEqual({ '--lat-pill-edge': 'light-dark(#8A5600, #9D6A3C)' });
	});

	it('skips a metadata code chip: only the decoder’s pills count', () => {
		const s = slide(`<ol><li>1 <code class="lat-pill">meta</code> ${pill('On plan')}</li></ol>`);
		expect(read(s).map((p) => p.label)).toEqual(['On plan']);
	});
});

describe('applyPaint', () => {
	const paint: PillPaint[] = [
		{ label: 'At risk', vars: { '--lat-pill-bg': 'warn-fill' } },
		{ label: 'On plan', vars: { '--lat-pill-bg': 'pass-fill' } },
	];
	const pills = (...labels: string[]) =>
		labels.map((l) => {
			const el = document.createElement('span');
			el.textContent = l;
			return el;
		});

	it('sets each pill’s context color when the labels agree', () => {
		const els = pills('At risk', 'On plan');
		applyPaint(els, paint);
		expect(els.map((e) => e.style.getPropertyValue('--lat-pill-bg'))).toEqual(['warn-fill', 'pass-fill']);
	});

	it('never covers a pill the author has given its own color, even with a paint remembered under the same shape', () => {
		const els = pills('At risk', 'On plan');
		applyPaint(els, paint);
		els[1].setAttribute('data-c', 'c2');
		applyPaint(els, paint);
		expect(els.map((e) => e.style.getPropertyValue('--lat-pill-bg'))).toEqual(['warn-fill', '']);
	});

	it('takes every color off when the pills disagree, so a stale read never paints', () => {
		const els = pills('At risk', 'On plan');
		applyPaint(els, paint);
		els[1].textContent = 'Ahead';
		applyPaint(els, paint);
		expect(els.map((e) => e.style.getPropertyValue('--lat-pill-bg'))).toEqual(['', '']);
	});

	it('takes every color off when the slide has no paint', () => {
		const els = pills('At risk', 'On plan');
		applyPaint(els, paint);
		applyPaint(els, undefined);
		expect(els.every((e) => e.getAttribute('style') === null || e.getAttribute('style') === '')).toBe(true);
	});
});

describe('PaintMemo', () => {
	const warm: PillPaint[] = [{ label: 'A', vars: { '--lat-pill-bg': 'x' } }];

	it('remembers a paint and reports a change once', () => {
		const m = new PaintMemo();
		expect(m.set('k', warm)).toBe(true);
		expect(m.set('k', structuredClone(warm))).toBe(false);
		expect(m.get('k')).toEqual(warm);
	});

	it('remembers a slide seen with nothing to carry, so its pills leave the pending chip', () => {
		const m = new PaintMemo();
		const seen: PillPaint[] = [{ label: 'Draft', vars: {} }];
		expect(m.set('k', seen)).toBe(true);
		expect(m.get('k')).toEqual(seen);
		const pill = document.createElement('span');
		pill.textContent = 'Draft';
		applyPaint([pill], m.get('k'), true);
		expect(pill.hasAttribute('data-cs-pending')).toBe(false);
	});

	it('keeps the newest paints within its bound', () => {
		const m = new PaintMemo(2);
		m.set('a', warm);
		m.set('b', warm);
		m.set('c', warm);
		expect([m.get('a'), m.get('b'), m.get('c')].map(Boolean)).toEqual([false, true, true]);
	});
});

describe('shapeKey', () => {
	const shape = (html: string, settings = 'kpi') => {
		const root = document.createElement('div');
		root.innerHTML = html;
		return shapeKey(settings, root, Array.from(root.querySelectorAll('.lat-pill[data-shape]')));
	};
	const rows = (head: string, lead = '') => `<h2>${head}</h2><ol>${lead}<li><p>2.4% ${pill('At risk')}</p></li><li><p>$11.7M ${pill('On plan')}</p></li></ol>`;

	it('holds while the author types: words change, the shape does not', () => {
		expect(shape(rows('Revenue ahead.'))).toBe(shape(rows('Revenue ahead. Churn is the number')));
	});

	it('moves when a row is added above, when the settings change, or when a label changes', () => {
		const base = shape(rows('R'));
		expect(shape(rows('R', '<li><p>new row</p></li>'))).not.toBe(base);
		expect(shape(rows('R'), 'kpi attention')).not.toBe(base);
		expect(shape(rows('R').replace('On plan', 'Ahead'))).not.toBe(base);
	});
});

describe('rowsOf', () => {
	const rowsIn = (html: string) => {
		const root = document.createElement('section');
		root.innerHTML = html;
		return rowsOf(root, Array.from(root.querySelectorAll('.lat-pill[data-shape]')));
	};
	const kpi = (lead = '') => `<ol>${lead}<li>2.4%<ul><li>target ${pill('At risk')}</li></ul></li><li>$11.7M<ul><li>plan ${pill('On plan')}</li></ul></li></ol>`;

	it('names each pill’s row and the row count, through nested lists', () => {
		expect(rowsIn(kpi())).toBe('2|0,1');
	});

	it('tells a slide from the same slide with a row added above, labels and all', () => {
		expect(rowsIn(kpi('<li></li>'))).not.toBe(rowsIn(kpi()));
	});

	it('agrees across an engine wrapper around the list', () => {
		expect(rowsIn(`<div class="cell-stage">${kpi()}</div>`)).toBe(rowsIn(kpi()));
	});
});

describe('headingOf', () => {
	it('reads the first heading as text, and nothing when there is none', () => {
		const root = document.createElement('div');
		root.innerHTML = '<h2>Revenue <em>ahead</em>.</h2><h3>later</h3>';
		expect(headingOf(root)).toBe('Revenue ahead.');
		expect(headingOf(document.createElement('div'))).toBe('');
	});
});

describe('sameLabels', () => {
	it('compares order as well as names', () => {
		expect(sameLabels(['a', 'b'], ['a', 'b'])).toBe(true);
		expect(sameLabels(['a', 'b'], ['b', 'a'])).toBe(false);
		expect(sameLabels(['a'], ['a', 'b'])).toBe(false);
	});
});

describe('applyPaint — the pending chip', () => {
	const make = (label: string, c?: string) => {
		const el = document.createElement('span');
		el.textContent = label;
		if (c) el.setAttribute('data-c', c);
		return el;
	};

	it('marks a pill pending while its context colors are unknown, and not one with its own color', () => {
		const els = [make('At risk'), make('SHIPPED', 'c2')];
		applyPaint(els, undefined, true);
		expect(els.map((e) => e.hasAttribute('data-cs-pending'))).toEqual([true, false]);
	});

	it('drops the mark once the colors are read, and never marks a slide whose layout does not color from context', () => {
		const els = [make('At risk')];
		applyPaint(els, undefined, true);
		applyPaint(els, [{ label: 'At risk', vars: { '--lat-pill-bg': 'warn' } }], true);
		expect(els[0].hasAttribute('data-cs-pending')).toBe(false);
		const plain = [make('SHIPPED')];
		applyPaint(plain, undefined, false);
		expect(plain[0].hasAttribute('data-cs-pending')).toBe(false);
	});
});

describe('drewSection', () => {
	const added = (...nodes: Node[]) => ({ type: 'childList' as const, addedNodes: nodes as unknown as NodeList });

	it('counts a section put in, alone or inside a wrapper, as a draw', () => {
		expect(drewSection(added(document.createElement('section')))).toBe(true);
		const wrap = document.createElement('div');
		wrap.append(document.createElement('section'));
		expect(drewSection(added(wrap))).toBe(true);
	});

	it('does not count a mark, a text node or an attribute change as a draw', () => {
		expect(drewSection(added(document.createElement('span'), document.createTextNode('x')))).toBe(false);
		expect(drewSection({ type: 'attributes', addedNodes: [] as unknown as NodeList })).toBe(false);
	});
});

describe('rowTexts', () => {
	const textsIn = (html: string) => {
		const root = document.createElement('section');
		root.innerHTML = html;
		return rowTexts(root, Array.from(root.querySelectorAll('.lat-pill[data-shape]')));
	};
	// The e2e's SPLIT deck: an Enter before `{Watch}` moves it onto its own item. Labels, heading and `rowsOf` all hold.
	const before = `<ol><li>2.4%<ul><li>Quarterly logo churn ${pill('At risk')} ${pill('Watch')}</li></ul></li><li>$11.7M<ul><li>plan ${pill('On plan')}</li></ul></li></ol>`;
	const split = `<ol><li>2.4%<ul><li>Quarterly logo churn ${pill('At risk')}</li><li>${pill('Watch')}</li></ul></li><li>$11.7M<ul><li>plan ${pill('On plan')}</li></ul></li></ol>`;

	it('tells a frozen frame from the slide after an Enter split a row, where the row check cannot', () => {
		const root = (html: string) => {
			const r = document.createElement('section');
			r.innerHTML = html;
			return rowsOf(r, Array.from(r.querySelectorAll('.lat-pill[data-shape]')));
		};
		expect(root(before)).toBe(root(split));
		expect(textsIn(before)).not.toBe(textsIn(split));
	});

	it('tells a row the author typed into from the frame drawn before the typing', () => {
		expect(textsIn(before)).not.toBe(textsIn(before.replace('Quarterly', 'Monthly')));
	});

	it('agrees across the engine’s math and Compose’s math chip, and across inline HTML Compose shows as text', () => {
		const engine = `<ol><li>2.4%<ul><li>Quarterly <span data-lattice-inline="math"><span class="katex">x2x^2x2</span></span> churn <span>logo</span><br>next ${pill('At risk')}</li></ul></li></ol>`;
		const compose = `<ol><li>2.4%<ul><li>Quarterly <span data-lattice-inline="math">x2x^2</span> churn &lt;span&gt;logo&lt;/span&gt;&lt;br&gt;next ${pill('At risk')}</li></ul></li></ol>`;
		expect(textsIn(engine)).toBe(textsIn(compose));
		expect(textsIn(engine)).not.toBe(textsIn(compose.replace('churn', 'churned')));
	});

	it('keeps a literal less-than as text, before inline HTML too', () => {
		const engine = `<ol><li>2.4%<ul><li>churn x &lt; y <span>logo</span> next ${pill('At risk')}</li></ul></li></ol>`;
		const compose = `<ol><li>2.4%<ul><li>churn x &lt; y &lt;span&gt;logo&lt;/span&gt; next ${pill('At risk')}</li></ul></li></ol>`;
		expect(textsIn(engine)).toBe(textsIn(compose));
		expect(textsIn(engine)).toContain('churnx<ylogonext');
	});

	it('agrees across an engine that splits a row into blocks without spaces', () => {
		const engine = `<div class="wrap"><ol><li><div class="v">2.4%</div><ul><li><span>Quarterly logo churn</span>${pill('At risk')}${pill('Watch')}</li></ul></li><li><div class="v">$11.7M</div><ul><li>plan ${pill('On plan')}</li></ul></li></ol></div>`;
		expect(textsIn(engine)).toBe(textsIn(before));
	});
});

describe('drawnFromSettings', () => {
	const drawn = (cls: string, theme: string, stamped: string | null = cls) => {
		const s = slide('', cls);
		if (stamped !== null) s.setAttribute('data-class', stamped);
		s.setAttribute('data-theme', theme);
		return s;
	};

	it('needs the very class set the settings name: a frame drawn before a modifier was removed is not read', () => {
		expect(drawnFromSettings(drawn('kpi attention', 'ardesia'), 'kpi attention', 'ardesia')).toBe(true);
		expect(drawnFromSettings(drawn('kpi attention', 'ardesia'), 'attention  kpi', 'ardesia')).toBe(true);
		expect(drawnFromSettings(drawn('kpi attention', 'ardesia'), 'kpi', 'ardesia')).toBe(false);
		expect(drawnFromSettings(drawn('kpi', 'ardesia'), 'kpi attention', 'ardesia')).toBe(false);
	});

	it('needs the deck’s theme when the deck names one', () => {
		expect(drawnFromSettings(drawn('kpi', 'ardesia'), 'kpi', 'burgundy')).toBe(false);
		expect(drawnFromSettings(drawn('kpi', 'ardesia'), 'kpi', null)).toBe(true);
		// The engine stamps the palette it resolved for the mode.
		expect(drawnFromSettings(drawn('kpi', 'ardesia-dark'), 'kpi', 'ardesia')).toBe(true);
		expect(drawnFromSettings(drawn('kpi', 'burgundy-dark'), 'kpi', 'ardesia')).toBe(false);
	});

	it('falls back to carrying every named class when the frame stamps none', () => {
		expect(drawnFromSettings(drawn('kpi attention form', 'ardesia', null), 'kpi attention', 'ardesia')).toBe(true);
		expect(drawnFromSettings(drawn('kpi form', 'ardesia', null), 'kpi attention', 'ardesia')).toBe(false);
	});
});
