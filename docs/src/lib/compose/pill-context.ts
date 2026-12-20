// THE PILL'S CONTEXT PAINT — the colors a slide gives a pill from where it sits, carried into Compose.
//
// The pill sheet (pill-sheet.ts) copies every rule that names `.lat-pill`, so a pill whose color is its own
// (`{SHIPPED, c2}`) draws in Compose as on the slide. Some layouts color a pill from its CONTEXT instead: a kpi row
// sets its status pill's fill, edge and ink on the row (`section.kpi … > li { --lat-pill-bg: … }`, kpi.styles.css),
// so the color depends on the row's position, which only the engine's slide DOM has. Compose draws the pill without
// that DOM, and every kpi status pill came out as an outline on `--bg` while the slide filled it (owner, 2026-12-19).
//
// So Compose reads those three properties off the rendered slide, pill for pill, and sets them on its own pills. It
// names no layout: whatever context sets `--lat-pill-bg`, `-edge` or `-ink` on a pill's ancestors is read the same way.
//
//   · THE SOURCE IS THE LIVE PREVIEW, which renders the slide the Studio is on, and it is read only when the frame
//     itself changes: a hidden preview keeps an old render, and reading it on an edit stored that render's colors
//     under the new text (the checker, 2026-12-19, on a phone).
//   · A PAINT IS REMEMBERED UNDER THE SLIDE'S SHAPE (`shapeKey`): its settings, and each pill's label and place in
//     the slide. Typing a word keeps the shape, so the fill holds while the author types; adding a row or changing
//     a modifier changes it, and the paint waits for the preview to show the new shape.
//   · A READ COUNTS ONLY WHEN THE SLIDES AGREE: the same pill labels in order, the same heading, the same rows saying
//     the same text, and the slide's own classes and theme.
//   · ONLY WHAT CONTEXT SET is carried. A pill with its own color (`{SHIPPED, c2}`, `data-c`) is skipped, so the
//     author's color stays with the pill sheet and follows a theme change; and a value equal to the slide's own is
//     left alone. A context that sets these on the section itself is not read (the pill sheet cannot carry it).
//   · FILL, EDGE AND INK ONLY. A kpi pill's leading mark and its capitals come from the same row rules and are not
//     carried: in Compose the label says the status in words.

/** The pill properties a context may set (lib/plugins/pills/pills.styles.css reads each with a fallback). */
export const CONTEXT_PROPS = ['--lat-pill-bg', '--lat-pill-edge', '--lat-pill-ink'] as const;

/** What a slide paints on one pill: its label, and each context property it set (absent: the context left it). */
export interface PillPaint {
	label: string;
	vars: Partial<Record<(typeof CONTEXT_PROPS)[number], string>>;
}

/** The pills Compose and the slide both draw: the decoder's `span.lat-pill[data-shape]`, never a metadata `code` chip. */
export const PILL_SELECTOR = '.lat-pill[data-shape]';

/** A color value and nothing else may cross into the Studio page: no `url()`, `image-set()` or escape (HARD RULE #22). */
const SAFE_VALUE = /^(?!.*(?:url|image|src|element)\s*\()(?!.*\\)[\w\s#%.,()/+-]+$/i;

/** Where each pill sits in `root`: its element index at every level, so moving a row moves the key. */
export function pillPlaces(root: Element, pills: readonly Element[]): string[] {
	return pills.map((pill) => {
		const at: number[] = [];
		for (let n: Element | null = pill; n && n !== root; n = n.parentElement) {
			const parent: Element | null = n.parentElement;
			if (parent) at.push(Array.prototype.indexOf.call(parent.children, n));
		}
		return at.reverse().join('.');
	});
}

/** A slide's SHAPE as Compose holds it: its settings, and each pill's label and place. Text edits keep it. */
export function shapeKey(settings: string, root: Element, pills: readonly Element[]): string {
	const places = pillPlaces(root, pills);
	return JSON.stringify([settings, pills.map((p, i) => `${pillLabel(p)}@${places[i]}`)]);
}

/**
 * Which row each pill sits in, and how many rows the slide has: the outermost list item holding the pill, counted
 * among its siblings. Both the engine's slide and Compose keep a list's items as `li`, so this compares across the
 * two DOMs where element paths cannot. A frozen preview that still shows the slide before an edit added, removed
 * or moved a row disagrees here even when its labels and heading match (the checker, 2026-12-19, round 2).
 */
export function rowsOf(root: Element, pills: readonly Element[]): string {
	let count = -1;
	const rows = pills.map((pill) => {
		let row: Element | null = null;
		for (let n: Element | null = pill.parentElement; n && n !== root; n = n.parentElement) if (n.tagName === 'LI') row = n;
		if (!row?.parentElement) return -1;
		const items = Array.from(row.parentElement.children).filter((c) => c.tagName === 'LI');
		count = Math.max(count, items.length);
		return items.indexOf(row);
	});
	return `${count}|${rows.join(',')}`;
}

/**
 * What each pill's rows SAY: the text of the innermost and the outermost list item holding it, whitespace dropped (a
 * layout may split a row into blocks with no space between them, which Compose's one paragraph has). A
 * frame counts as a draw of Compose's slide only when this matches, so it ties a read to the text the frame drew, not to
 * when Compose saw it draw. A render started before an edit and committed after it, a Compose mount over a frame that
 * holds a pre-Source-edit render, or a frame still on the other slide all keep the labels, heading and rows, and all
 * disagree here (the claim-5 review, 2026-12-20: an Enter that splits `{Watch}` onto its own item keeps `rowsOf`).
 */
export function rowTexts(root: Element, pills: readonly Element[]): string {
	return JSON.stringify(
		pills.map((pill) => {
			let inner: Element | null = null;
			let outer: Element | null = null;
			for (let n: Element | null = pill.parentElement; n && n !== root; n = n.parentElement)
				if (n.tagName === 'LI') {
					inner ??= n;
					outer = n;
				}
			return [rowSays(inner), rowSays(outer)];
		}),
	);
}

/**
 * What one row says, as both DOMs can agree on it: its text with whitespace dropped, without the text of an inline
 * object (`[data-lattice-inline]`: the engine's KaTeX and Compose's math chip spell `x^2` differently), and without
 * anything shaped like a tag (Compose shows a row's inline HTML as text, the slide renders it). Without this a row
 * holding `$x^2$` or `<br>` never matched, and every pill on its slide stayed the gray chip (the checker, 2026-12-20).
 */
function rowSays(n: Element | null): string {
	if (!n) return '';
	let out = '';
	const walk = (el: Element) => {
		for (const c of Array.from(el.childNodes)) {
			if (c.nodeType === 3) out += c.textContent ?? '';
			else if (c.nodeType === 1 && !(c as Element).hasAttribute('data-lattice-inline')) walk(c as Element);
		}
	};
	walk(n);
	// A comparison key, never markup: drop each `<…>` run and all whitespace, one character at a time. A run starts only
	// where HTML would start a tag (`<` then a letter, `/` or `!`), so a literal `x < y` stays text on both sides.
	let key = '';
	let inTag = false;
	for (let i = 0; i < out.length; i++) {
		const ch = out[i];
		if (!inTag && ch === '<' && /[A-Za-z/!]/.test(out[i + 1] ?? '')) inTag = true;
		else if (inTag) inTag = ch !== '>';
		else if (!/\s/.test(ch)) key += ch;
	}
	return key;
}

/** A theme without its mode: the engine stamps the palette it resolved for the mode (`ardesia` draws as `ardesia-dark`). */
const themeFamily = (t: string) => t.trim().replace(/-(?:dark|light)$/, '');

/** The class words a settings payload names, as a set (`kpi  attention` and `attention kpi` agree). */
const classWords = (s: string) => [...new Set(s.split(/\s+/).filter(Boolean))].sort().join(' ');

/**
 * Was `section` drawn from THIS slide's settings? The engine stamps the exact class payload on the section
 * (`data-class`) and the theme (`data-theme`). The classes must match as a whole set: a subset check let a frame drawn
 * before `attention` was removed pass, and Compose stored its warn color (the checker, 2026-12-20). The theme must be the
 * palette the preview renders next (`theme`, null to skip), whatever mode the engine resolved it for: a frame a hidden
 * preview kept from before a `theme:` line changed or went away is not read. A frame without `data-class` (an older engine) falls back
 * to carrying every named class.
 */
export function drawnFromSettings(section: Element, payload: string, theme: string | null): boolean {
	const stamped = section.getAttribute('data-class');
	const classesOk = stamped === null ? payload.split(/\s+/).filter(Boolean).every((c) => section.classList.contains(c)) : classWords(stamped) === classWords(payload);
	const drawnTheme = section.getAttribute('data-theme');
	return classesOk && (theme === null || drawnTheme === null || themeFamily(drawnTheme) === themeFamily(theme));
}

/** Did this frame mutation DRAW a slide (a patch replacing a section), as opposed to a mark or a class on one? A frame
 *  that only marks its slide has not drawn the latest source (ComposeView `frameSeq`). Duck-typed: the frame is
 *  another realm, so `instanceof Element` is false for its nodes. */
export function drewSection(r: Pick<MutationRecord, 'type' | 'addedNodes'>): boolean {
	return r.type === 'childList' && Array.from(r.addedNodes).some((n) => n.nodeName === 'SECTION' || ('querySelector' in n && (n as Element).querySelector('section') !== null));
}

/** The slide's first heading, as text: the second check that the frame shows this slide. */
export function headingOf(root: Element): string {
	const h = root.querySelector('h1, h2, h3');
	return h ? pillLabel(h) : '';
}

/** A pill's label as both sides hold it: its text, whitespace folded. (A layout's `text-transform` is style, not text.) */
export function pillLabel(el: Element): string {
	return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * The paint `section` gives each of its pills. `style` reads an element's computed style (the frame's own
 * `getComputedStyle`, since the section lives in another realm).
 */
export function readSlidePaint(section: Element, style: (el: Element) => CSSStyleDeclaration): PillPaint[] {
	const own = style(section);
	return Array.from(section.querySelectorAll(PILL_SELECTOR)).map((pill) => {
		const vars: PillPaint['vars'] = {};
		if (pill.hasAttribute('data-c')) return { label: pillLabel(pill), vars };
		const cs = style(pill);
		for (const p of CONTEXT_PROPS) {
			const v = cs.getPropertyValue(p).trim();
			if (v && v !== own.getPropertyValue(p).trim() && SAFE_VALUE.test(v)) vars[p] = v;
		}
		return { label: pillLabel(pill), vars };
	});
}

/** Do two pill rows name the same pills, in the same order? */
export function sameLabels(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((l, i) => l === b[i]);
}

/** The attribute that asks for the neutral filled chip (pill-sheet.ts `PENDING_RULE`). */
export const PENDING_ATTR = 'data-cs-pending';

/**
 * Set (or clear) the context paint on Compose's pills for one slide. With no paint, or pills that disagree with it,
 * every context property comes off, so a pill never wears another slide's or an older text's color. `pending` says
 * the slide's layout colors its pills from context and the preview has not shown this shape yet: such a pill, unless
 * it has its own color, wears the neutral filled chip until its colors are read, never an empty outline.
 */
export function applyPaint(pills: readonly HTMLElement[], paint: readonly PillPaint[] | undefined, pending = false): void {
	const fits = !!paint && sameLabels(pills.map(pillLabel), paint.map((p) => p.label));
	pills.forEach((pill, i) => {
		// A pill with its own color keeps it: a paint remembered before the author gave it one (`{On plan}` → `{On plan,
		// c2}` keeps the shape key) must not cover it, since an inline custom property beats the pill sheet's rule.
		const own = pill.hasAttribute('data-c');
		for (const p of CONTEXT_PROPS) {
			const v = fits && !own ? paint[i].vars[p] : undefined;
			if (v) {
				if (pill.style.getPropertyValue(p) !== v) pill.style.setProperty(p, v);
			} else if (pill.style.getPropertyValue(p)) pill.style.removeProperty(p);
		}
		pill.toggleAttribute(PENDING_ATTR, !fits && pending && !own);
	});
}

/**
 * The remembered paints, one per slide content. Bounded: a long session of edits would otherwise keep a paint for
 * every version of every slide it ever saw. The newest win; a slide on screen is re-read whenever the preview shows it.
 */
export class PaintMemo {
	private map = new Map<string, PillPaint[]>();
	constructor(private readonly cap = 64) {}

	get(key: string): PillPaint[] | undefined {
		return this.map.get(key);
	}

	/**
	 * Store `paint` under `key`; returns whether anything changed. A paint with no context color is kept too: it says
	 * the slide was SEEN and gives these pills nothing, so they leave the pending chip for the pill sheet's own look (a
	 * kpi heading's pill is an outline on the slide). Forgetting it kept such a pill a gray chip for good (the card
	 * grader, 2026-12-19).
	 */
	set(key: string, paint: PillPaint[]): boolean {
		const was = this.map.get(key);
		if (was && JSON.stringify(was) === JSON.stringify(paint)) return false;
		this.map.delete(key);
		this.map.set(key, paint);
		while (this.map.size > this.cap) this.map.delete(this.map.keys().next().value as string);
		return true;
	}

	clear(): void {
		this.map.clear();
	}
}
