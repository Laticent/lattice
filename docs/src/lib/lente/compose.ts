// COMPOSE (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4, slice 9): a lens may hold slides the deck
// does not, each made of two panes taken from slides it does. The lens record names them by DERIVED ADDRESS, never an id
// (ids live in memory only) and never a position (panes re-orient with the size):
//
//   address = [section title ›] slide title [› pane title]
//
// `compose: [{ title: "Where we landed", panes: ["Results › Q3 revenue › Revenue by line", "Churn by cohort › Retention"],
//   at: end }]`, or `at: { after: "Results › Q3 revenue" }`.
//
// THE RULES. An address is never guessed: it must name exactly one slide or pane, or the lens is unavailable with reason
// `broken` (two matches, or none: a renamed or deleted source). The section title is needed only when the slide title
// alone is not unique. Hidden slides can be composed from. A composed slide is written into the lens's own deck, never
// the source, and the approval binds the content each address resolved to (./approve.ts), so a source edit drifts the
// lens and an address that lands somewhere new fails closed. A rung cannot compose (./project.ts `lensKind`).
//
// A RETITLE. Within a session Lente follows a pane by its slide's id: `pinCompose` records what each address resolved to,
// and `followCompose` writes the new addresses at the next Approve. After a hand edit outside the session, the lens stays
// `broken` until the author points it again.

import type { CutComposed, Doc, SlideId } from './doc.js';
import { inlineList, inlineMap, splitTopLevel, stripQuotes } from './registry.js';
import type { LensDef } from './types.js';

/** The separator between the levels of an address. */
export const ADDRESS_SEP = ' › ';

/** One composed slide as the lens record writes it. */
export interface ComposedSlide {
	readonly title: string;
	/** Two pane addresses. */
	readonly panes: readonly string[];
	/** `end`, or after the slide one address names. */
	readonly at: 'end' | { readonly after: string };
}

/** What a lens's `compose` resolves to: the cut's plan, or why it cannot. */
export type ComposePlan = { readonly ok: true; readonly slides: readonly CutComposed[] } | { readonly ok: false; readonly detail: string };

/** What a pane address points at: a unit and one of its pieces. */
interface PaneAt {
	readonly unit: number;
	readonly piece: number;
}

const norm = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();

/** Split an address into its levels, each trimmed. `›` alone separates; spaces around it are optional. */
export function addressParts(address: string): string[] {
	return String(address ?? '')
		.split('›')
		.map(norm);
}

/**
 * The composed slides of a lens record's `compose` value, or why it cannot be read. Each needs a one-line title and two
 * pane addresses; `at` is `end` (the default) or `{ after: <slide address> }`.
 */
export function parseCompose(raw: string | undefined): { ok: true; slides: ComposedSlide[] } | { ok: false; detail: string } {
	if (raw == null || !raw.trim()) return { ok: true, slides: [] };
	const t = raw.trim();
	if (!t.startsWith('[') || !t.endsWith(']')) return { ok: false, detail: 'compose is not a list' };
	const slides: ComposedSlide[] = [];
	for (const item of splitTopLevel(t.slice(1, -1))) {
		if (!item.trim()) continue;
		const one = parseOne(inlineMap(item), slides.length + 1);
		if (typeof one === 'string') return { ok: false, detail: one };
		slides.push(one);
	}
	return { ok: true, slides };
}

/** One entry of `compose`, or why it cannot be read. `n` is its 1-based place, for a message about an untitled one. */
function parseOne(m: Record<string, string>, n: number): ComposedSlide | string {
	const raw = stripQuotes(m.title ?? '');
	const title = norm(raw);
	if (!title) return `composed slide ${n} has no title`;
	if (/[\r\n]/.test(raw)) return `the title of "${title}" is more than one line`;
	const panes = inlineList(m.panes ?? '') ?? [];
	if (panes.length !== 2) return `"${title}" names ${panes.length} panes; a composed slide holds two`;
	if (m.at == null || stripQuotes(m.at) === 'end') return { title, panes, at: 'end' };
	const after = stripQuotes(inlineMap(m.at).after ?? '').trim();
	return after ? { title, panes, at: { after } } : `"${title}" has an \`at\` that is neither end nor { after: … }`;
}

/** The canonical `compose` value for `slides`: what `followCompose` writes back. */
export function emitCompose(slides: readonly ComposedSlide[]): string {
	const q = (s: string) => JSON.stringify(s);
	return `[${slides.map((c) => `{ title: ${q(c.title)}, panes: [${c.panes.map(q).join(', ')}], at: ${c.at === 'end' ? 'end' : `{ after: ${q(c.at.after)} }`} }`).join(', ')}]`;
}

/** Every unit's section title, slide title and piece titles, in author order, hidden units included. */
function titled<S>(doc: Doc<S>): { section: string; title: string; pieces: string[] }[] {
	const out: { section: string; title: string; pieces: string[] }[] = [];
	for (const g of doc.outline().groups) for (const u of g.units) out.push({ section: norm(g.title), title: norm(u.title), pieces: u.pieces.map(norm) });
	return out;
}

/** Every unit a slide address names: `[slide]` or `[section, slide]`. */
function slidesAt(rows: ReturnType<typeof titled>, parts: string[]): number[] {
	// A slide address has one part or two; a longer one names no slide, never its first part (an address is never guessed).
	if (parts.length > 2) return [];
	const [section, slide] = parts.length === 2 ? parts : [null, parts[0]];
	if (!slide) return [];
	const out: number[] = [];
	rows.forEach((r, i) => {
		if (r.title === slide && (section == null || r.section === section)) out.push(i);
	});
	return out;
}

/** Every pane a pane address names: `[slide, pane]` or `[section, slide, pane]`. */
function panesAt(rows: ReturnType<typeof titled>, parts: string[]): PaneAt[] {
	if (parts.length < 2 || parts.length > 3) return [];
	const pane = parts[parts.length - 1];
	const out: PaneAt[] = [];
	for (const unit of slidesAt(rows, parts.slice(0, -1))) {
		rows[unit].pieces.forEach((t, piece) => {
			if (pane && t === pane) out.push({ unit, piece });
		});
	}
	return out;
}

const matches = (n: number, address: string, what: string): string => (n ? `"${address}" names ${n} ${what}s; add the section title or retitle one` : `"${address}" names no ${what}`);

/**
 * What `lens.compose` resolves to over `doc`: each composed slide's two panes (unit and piece) and the unit it follows,
 * or why it cannot. Every address must name exactly one pane, or one slide for `at`.
 */
export function composePlan<S>(doc: Doc<S>, lens: LensDef): ComposePlan {
	const parsed = parseCompose(lens.compose);
	if (!parsed.ok) return parsed;
	if (!parsed.slides.length) return { ok: true, slides: [] };
	if (!doc.adapter.rules.piece) return { ok: false, detail: 'this host cannot compose a slide' };
	const rows = titled(doc);
	const slides: CutComposed[] = [];
	for (const c of parsed.slides) {
		const pieces: PaneAt[] = [];
		for (const address of c.panes) {
			const hit = panesAt(rows, addressParts(address));
			if (hit.length !== 1) return { ok: false, detail: matches(hit.length, address, 'pane') };
			pieces.push(hit[0]);
		}
		let after: number | null = null;
		if (c.at !== 'end') {
			const hit = slidesAt(rows, addressParts(c.at.after));
			if (hit.length !== 1) return { ok: false, detail: matches(hit.length, c.at.after, 'slide') };
			after = hit[0];
		}
		slides.push({ title: c.title, pieces, after });
	}
	return { ok: true, slides };
}

/** The text each composed slide is made of, as an approval binds it: its title and each pane's source. Where it goes is
 *  bound by the record's own `at`, which the approval hashes as written. */
export function composedContent<S>(doc: Doc<S>, plan: readonly CutComposed[]): unknown[] {
	const piece = doc.adapter.rules.piece;
	return plan.map((c) => [c.title, c.pieces.map((p) => piece?.(doc.unitText(p.unit), p.piece) ?? null)]);
}

/**
 * The shortest address that names unit `unit` (and its piece `piece`) alone: the slide title, then the section title
 * before it. Null when the slide or pane is untitled, or when even the section title leaves two matches.
 */
export function addressOf<S>(doc: Doc<S>, unit: number, piece?: number): string | null {
	const rows = titled(doc);
	const r = rows[unit];
	if (!r?.title) return null;
	const leaf = piece == null ? [] : [r.pieces[piece]];
	if (piece != null && !leaf[0]) return null;
	for (const parts of [[r.title, ...leaf], ...(r.section ? [[r.section, r.title, ...leaf]] : [])]) {
		const hits = piece == null ? slidesAt(rows, parts).map((u) => ({ unit: u, piece: -1 })) : panesAt(rows, parts);
		if (hits.length === 1 && hits[0].unit === unit) return parts.join(ADDRESS_SEP);
	}
	return null;
}

/** What each address of a lens resolved to in this session, by unit id: the pins `followCompose` reads. */
export type ComposePins = ReadonlyMap<string, { readonly id: SlideId; readonly piece: number | null }>;

/** Record what each of `lens`'s addresses names now, by unit id. An address that names nothing alone is left out. */
export function pinCompose<S>(doc: Doc<S>, lens: LensDef, into: Map<string, { id: SlideId; piece: number | null }> = new Map()): Map<string, { id: SlideId; piece: number | null }> {
	const parsed = parseCompose(lens.compose);
	if (!parsed.ok) return into;
	const rows = titled(doc);
	for (const c of parsed.slides) {
		for (const address of c.panes) {
			const hit = panesAt(rows, addressParts(address));
			if (hit.length === 1) into.set(address, { id: doc.units[hit[0].unit].id, piece: hit[0].piece });
		}
		if (c.at !== 'end') {
			const hit = slidesAt(rows, addressParts(c.at.after));
			if (hit.length === 1) into.set(c.at.after, { id: doc.units[hit[0]].id, piece: null });
		}
	}
	return into;
}

/**
 * The `compose` value with every address that no longer names its pane rewritten to the one that does now, followed by
 * the unit id `pins` recorded (the Approve after a retitle, §3.4). Null when nothing needs rewriting or nothing can be:
 * an address whose unit is gone, or whose new address is not unique, stays as it is and the lens stays `broken`.
 */
export function followCompose<S>(doc: Doc<S>, lens: LensDef, pins: ComposePins): string | null {
	const parsed = parseCompose(lens.compose);
	if (!parsed.ok || !parsed.slides.length) return null;
	const rows = titled(doc);
	let changed = false;
	const follow = (address: string, pane: boolean): string => {
		const parts = addressParts(address);
		if ((pane ? panesAt(rows, parts) : slidesAt(rows, parts)).length === 1) return address;
		const pin = pins.get(address);
		const unit = pin ? doc.indexOf(pin.id) : -1;
		const next = unit < 0 ? null : addressOf(doc, unit, pane ? (pin?.piece ?? undefined) : undefined);
		if (!next || next === address) return address;
		changed = true;
		return next;
	};
	const slides = parsed.slides.map((c) => ({ ...c, panes: c.panes.map((a) => follow(a, true)), at: c.at === 'end' ? ('end' as const) : { after: follow(c.at.after, false) } }));
	return changed ? emitCompose(slides) : null;
}
