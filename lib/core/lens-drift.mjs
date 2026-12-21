/**
 * lib/core/lens-drift.mjs — THE #2053 COMPARISON, one source for the CLI's `--lens` export (lib/export/lens-guard.js, a
 * Puppeteer page) and the Studio's Lenses panel (a hidden frame) (engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §12; HARD RULE #1). Pure: no browser, no fs. The browser part is `readSections`, which each host runs in its own page.
 *
 * A lens drops slides. Deck CSS that selects a slide by position (`section:nth-of-type(3)`) then lands on a different
 * slide: a hidden sentence shows, a confidential mark vanishes. Only what a browser COMPUTES changes, so each host renders
 * both decks and this module compares, element by element, what a reader sees of each kept slide.
 *
 * WHAT IS COMPARED, per element of a kept slide: `display`, `visibility`, `opacity`, the box's size, and what `::before`
 * and `::after` draw with every digit folded (the engine numbers pages with them: 7 becoming 3 is the export working).
 * The size of a box the engine sizes from the page's position (the page number, the progress track) is not compared.
 * Color, clip, transform and font size are not compared either (a ceiling the note states).
 *
 * THE DIGEST (§12, §4.1 `styles`). An author may approve a lens with its differences shown; the approval binds their
 * digest and `--lens` exports when the differences it finds have the same digest. Each difference is one entry
 * `[page, ordinal, element, field, before, after]`: the element's ordinal within its slide keeps two `<p>` apart, the
 * discrete fields keep their values (the same in any browser), and a box size keeps only its class, zero area or not:
 * pixels depend on fonts, but a box collapsing to nothing hides content (#2053's sentence came back at 770×36).
 */

import { sha256Hex } from '@laticent/lente';
import contentPolicy from './content-policy.js';

/** The digest's version prefix, so a later format cannot be mistaken for this one. */
export const STYLES_DIGEST = 'styles1:';

/** Attributes the engine sets by position, removed before two sections' markup is compared. */
const POSITIONAL_ATTRS =
	/\s(?:id|data-lat-section|data-lattice-slide|data-lattice-pagination(?:-total)?|aria-describedby|aria-labelledby|data-page|data-pagination|data-progress)="[^"]*"/g;
/** The page number the engine writes into the footer (`<span class="lat-pagination">3</span>`). */
const PAGE_NUMBER = /<span class="lat-pagination">[^<]*<\/span>/g;
/** A description or label element's id, which the engine numbers by slide (`lat-desc-3`). */
const POSITIONAL_IDS = /\b(lat-(?:desc|label|title)-)\d+\b/g;

/** Chrome the engine draws from a slide's position (a section's progress dots, a divider's "2 of 5" marker). Neither
 *  holds a nested `<div>`, so each runs from its opening tag to the next `</div>`. */
const POSITIONAL_CHROME_OPENERS = ['<div class="tile-progress', '<div class="divider-marker'];
/** Elements the slide sanitizer removes before the Studio's frame (`sanitizeSlideHtml`: the policy table's FORBID_TAGS,
 *  and what DOMPurify's default profile drops), with everything inside them. The CLI's page keeps them, so both hosts skip
 *  them in the walk: an element's ordinal must be the same on both, or a digest the Studio binds could never match the
 *  CLI's (the trio on the Lente plan's PR 8). */
const SANITIZED = [...contentPolicy.FORBID_TAGS, 'noscript', 'template'];
/** The chrome and the sanitized elements, skipped by the in-page walk. */
export const CHROME_SELECTOR = ['.tile-progress', '.divider-marker', ...SANITIZED].map((s) => `${s}, ${s} *`).join(', ');

/** `html` with every positional chrome element removed: a scan, so no regex backtracks on a long section (#32). */
function withoutPositionalChrome(html) {
	let out = html;
	for (const open of POSITIONAL_CHROME_OPENERS) {
		for (let at = out.indexOf(open); at !== -1; at = out.indexOf(open, at)) {
			const next = out[at + open.length];
			if (next !== '"' && next !== ' ') {
				at += open.length;
				continue;
			}
			const end = out.indexOf('</div>', at);
			if (end === -1) break;
			out = out.slice(0, at) + out.slice(end + 6);
		}
	}
	return out;
}

/** One section's markup with what the engine numbers by position removed. */
export function sectionKey(html) {
	return withoutPositionalChrome(String(html))
		.replace(POSITIONAL_ATTRS, '')
		.replace(POSITIONAL_IDS, '$1#')
		.replace(PAGE_NUMBER, '<span class="lat-pagination">#</span>')
		.replace(/--progress:[^;"]*;?/g, '');
}

/**
 * Pair each cut section with its section in the full render: the next full section, in order, with the same key.
 * @param {string[]} full @param {string[]} cut
 * @returns {Array<number | null>} for each cut section, its full index, or null when it has none
 */
export function pairSections(full, cut) {
	const fk = full.map(sectionKey);
	const out = [];
	let at = 0;
	for (const c of cut) {
		const key = sectionKey(c);
		let j = at;
		while (j < fk.length && fk[j] !== key) j++;
		if (j < fk.length) {
			out.push(j);
			at = j + 1;
		} else out.push(null);
	}
	return out;
}

/**
 * IN THE PAGE: what a reader sees of each listed top-level section of `#deck`, one string per element. Self-contained (a
 * Puppeteer page serializes it), so it reads `document` unless given another.
 * @param {number[]} indices @param {string} chrome @param {Document} [doc]
 * @returns {Array<string[] | null>}
 */
export function readSections(indices, chrome, doc) {
	const d = doc || document;
	const view = d.defaultView || window;
	const secs = [...d.querySelectorAll('#deck > section')];
	const SKIP_SIZE = '.lat-pagination, .lat-progress, [class*="progress"]';
	return indices.map((i) => {
		const s = secs[i];
		if (!s) return null;
		// A `foreignObject` (an SVG element, whose selector case engines treat differently) is skipped by its name too, with
		// everything inside it: the slide sanitizer removes it before the Studio's frame.
		const inForeign = (el) => {
			for (let n = el; n && n !== s; n = n.parentElement) if (String(n.localName).toLowerCase() === 'foreignobject') return true;
			return false;
		};
		return [s, ...[...s.querySelectorAll('*')].filter((el) => !el.matches(chrome) && !inForeign(el))].map((el) => {
			const cs = view.getComputedStyle(el);
			const r = el.getBoundingClientRect();
			const draws = (p) => view.getComputedStyle(el, p).content.replace(/\d+/g, '#');
			const size = el.matches(SKIP_SIZE) ? '-' : `${Math.round(r.width)}x${Math.round(r.height)}`;
			const name = el === s ? 'section' : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/)[0]}` : '');
			return `${name}|display:${cs.display}|visibility:${cs.visibility}|opacity:${Number(cs.opacity).toFixed(2)}|size:${size}|before:${draws('::before')}|after:${draws('::after')}`;
		});
	});
}

/** The fields of one element string: its name, then `field → value`. */
function fieldsOf(line) {
	const [name, ...rest] = String(line).split('|');
	const fields = new Map();
	for (const f of rest) {
		const at = f.indexOf(':');
		fields.set(f.slice(0, at), f.slice(at + 1));
	}
	return { name, fields };
}

/** A size's class: zero area, or not. `-` (not compared) stays `-`. */
function sizeClass(v) {
	if (v === '-' || v === undefined) return v ?? '';
	const [w, h] = v.split('x').map(Number);
	return w > 0 && h > 0 ? 'nonzero' : '0';
}

/** The entries one element's two readings differ by: `[ordinal, element, field, before, after]`, sizes by class. */
function elementEntries(ordinal, a, b) {
	if (!a || !b) return [[ordinal, (a && fieldsOf(a).name) || (b && fieldsOf(b).name) || '?', 'element', a ? 'present' : 'absent', b ? 'present' : 'absent']];
	const fa = fieldsOf(a);
	const fb = fieldsOf(b);
	const out = [];
	for (const field of new Set([...fa.fields.keys(), ...fb.fields.keys()])) {
		const x = fa.fields.get(field);
		const y = fb.fields.get(field);
		if (x === y) continue;
		// A size keeps its class only, so the digest binds that a box changed size and whether it gained or lost all area, not
		// its pixels. Every size change stays an entry: size is what shows a change the check does not read directly (a font
		// size), so dropping one would let it through. Where two hosts' pixels differ, the CLI refuses (fail closed).
		out.push(field === 'size' ? [ordinal, fa.name, field, sizeClass(x), sizeClass(y)] : [ordinal, fa.name, field, x ?? '', y ?? '']);
	}
	return out;
}

/** One element's two readings in words, for the author, with the real values: `p: display: none → block, size: 0x0 →
 *  770x36` (the CLI's refusal and the Studio's list print these; the digest binds `elementEntries`). */
function fieldDiff(a, b) {
	if (!a || !b) return 'the slide holds different elements';
	const fa = a.split('|');
	const fb = b.split('|');
	const out = [];
	for (let k = 1; k < Math.max(fa.length, fb.length); k++) {
		if (fa[k] === fb[k]) continue;
		const name = (fa[k] || fb[k]).split(':')[0];
		out.push(`${name}: ${(fa[k] || '').slice(name.length + 1)} → ${(fb[k] || '').slice(name.length + 1)}`);
	}
	return `${fa[0]}: ${out.join(', ')}`;
}

/**
 * Compare the two readings of the kept slides.
 * @param {Array<number | null>} pairs `pairSections(full, cut)`
 * @param {Array<string[] | null>} fullReads `readSections` of the paired full indices, in cut order
 * @param {Array<string[] | null>} cutReads `readSections` of the paired cut indices, in cut order
 * @returns {{ drift: Array<{ page: number, entries: Array<[number, string, string, string, string]>, differences: string[] }>, unpaired: number[], compared: number }}
 *   `page` is the 1-based page of the lens's deck; `unpaired` lists pages with no match in the full render
 */
export function compareReads(pairs, fullReads, cutReads) {
	const cutIdx = pairs.map((p, i) => (p === null ? -1 : i)).filter((i) => i >= 0);
	const drift = [];
	cutIdx.forEach((ci, k) => {
		const fa = fullReads[k] || [];
		const fb = cutReads[k] || [];
		const entries = [];
		const differences = [];
		for (let e = 0; e < Math.max(fa.length, fb.length); e++) {
			if (fa[e] === fb[e]) continue;
			entries.push(...elementEntries(e, fa[e], fb[e]));
			differences.push(fieldDiff(fa[e], fb[e]));
		}
		if (entries.length) drift.push({ page: ci + 1, entries, differences });
	});
	return { drift, unpaired: pairs.map((p, i) => (p === null ? i + 1 : 0)).filter(Boolean), compared: cutIdx.length };
}

/** The indices each side reads: the paired full indices and the cut indices that have one, in cut order. */
export function pairedIndices(pairs) {
	return { full: pairs.filter((p) => p !== null), cut: pairs.map((p, i) => (p === null ? -1 : i)).filter((i) => i >= 0) };
}

/**
 * The digest an approval binds for `drift`: order-independent, null when there is no difference.
 * @param {Array<{ page: number, entries: Array<[number, string, string, string, string]> }>} drift
 * @returns {string | null}
 */
export function driftDigest(drift) {
	const rows = [];
	for (const d of drift) for (const e of d.entries) rows.push(JSON.stringify([d.page, ...e]));
	if (!rows.length) return null;
	rows.sort();
	return `${STYLES_DIGEST}${sha256Hex(`[${rows.join(',')}]`)}`;
}
