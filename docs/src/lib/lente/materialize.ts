// MATERIALIZE (engineering/decisions/2026-12-11-lente-deck-state-machine.md §5.2): one lens out of a document as a new
// document that holds that lens and nothing else, for a file sent outside the room. Where a reader lens HIDES (the
// projection, ./project.ts), this WITHHOLDS: the removed units are not in the output at all.
//
// A lens that composes (§3.4) gets its composed slides written in by the host's cut too, and the re-parse counts them.
//
// The lens must be reader-eligible (approved, current, not staged, not empty); otherwise it fails CLOSED with one named
// reason (#1853). Hidden units leave first, as they leave every reader lens. The host's `cut` writes the text (Lattice:
// lib/core/lente-host.mjs), and the result is re-parsed: it must hold exactly the lens's units, each shown, or this
// refuses with `broken` rather than hand back a deck that is not the one approved.

import { docLensEligibility, lensMembers } from './approve.js';
import { composePlan } from './compose.js';
import type { Doc, SlideId } from './doc.js';
import { openDoc } from './doc.js';
import { FULL_LENS_ID } from './types.js';

/** Why a lens cannot leave as its own deck. `broken`: the cut did not re-parse into exactly the lens's units. */
export type MaterializeReason = 'unknown' | 'hidden' | 'unapproved' | 'empty' | 'drifted' | 'broken';

export type Materialized =
	| { readonly ok: true; readonly text: string; readonly members: readonly SlideId[] }
	| { readonly ok: false; readonly reason: MaterializeReason; readonly detail?: string };

/** The units a reader of `lensId` gets, as indices in author order: the lens's members, less hidden units and units the
 *  source says render nothing. A refusal names its reason. `full` is every shown unit. */
export function lensKeep<S>(doc: Doc<S>, lensId: string): { ok: true; keep: number[] } | { ok: false; reason: MaterializeReason } {
	// Eligibility over the Doc (./approve.ts): select, approval v2, and a legacy approval accepted under the migration rule.
	const elig = docLensEligibility(doc, lensId);
	if (elig.status !== 'ok') return { ok: false, reason: elig.reason };
	const renders = doc.adapter.source.renders;
	// The eligible lens's members are its pairs' indices; read from the members list, so no member's text is cut here.
	const keep = lensMembers(doc, lensId || FULL_LENS_ID).filter((i) => !(renders && !renders(doc.state, i)) && !doc.hidden(i));
	// A `single` lens's one member may be hidden: then a reader has nothing (`pages`, ./doc.ts, stops there too).
	return keep.length ? { ok: true, keep } : { ok: false, reason: 'empty' };
}

/**
 * The source of a deck that holds lens `lensId` and nothing else (§5.2), or the one reason it cannot. Speaker notes and
 * narration are still in it: the caller strips private channels with the host's audited strip (Lattice:
 * `stripChannelsFromSource`, lib/authoring/notes-core.js), unless the lens leaves for a presenter.
 */
export function materialize<S>(doc: Doc<S>, lensId: string): Materialized {
	const k = lensKeep(doc, lensId || FULL_LENS_ID);
	if (!k.ok) return doc.adapter.cut ? k : { ok: false, reason: 'broken', detail: 'this host cannot materialize a lens' };
	return cutLens(doc, lensId, k.keep);
}

/**
 * THE FILE BEFORE IT IS APPROVED (note §4.3): the same cut `materialize` writes, of the lens's members as they stand,
 * with no eligibility check, because approval is what this preview leads to. A lens that is unknown, has no members or
 * composes from an address that names no pane, or two, has no file to show: the reason says which.
 */
export function previewLens<S>(doc: Doc<S>, lensId: string): Materialized {
	const lens = doc.registry.lenses.find((l) => l.id === lensId);
	if (!lens) return { ok: false, reason: 'unknown' };
	const renders = doc.adapter.source.renders;
	const keep = lensMembers(doc, lensId, lens).filter((i) => !(renders && !renders(doc.state, i)) && !doc.hidden(i));
	if (!keep.length) return { ok: false, reason: 'empty' };
	if (lens.compose && !composePlan(doc, lens).ok) return { ok: false, reason: 'broken' };
	return cutLens(doc, lensId, keep);
}

/** The host's cut of units `keep` with the lens's layout and composed slides, re-parsed and checked (both entry points). */
function cutLens<S>(doc: Doc<S>, lensId: string, keep: number[]): Materialized {
	const cutter = doc.adapter.cut;
	if (!cutter) return { ok: false, reason: 'broken', detail: 'this host cannot materialize a lens' };
	const k = { keep };
	const lens = doc.registry.lenses.find((l) => l.id === lensId);
	// Eligibility already refused a compose that does not resolve (`broken`); the plan here is the one it checked.
	const plan = lens?.compose ? composePlan(doc, lens) : null;
	const compose = plan?.ok ? plan.slides : [];
	const text = cutter.cut(doc, k.keep, { ...(lens?.layout ? { layout: lens.layout } : {}), ...(compose.length ? { compose } : {}) });
	const back = openDoc(doc.adapter, text);
	const renders = back.adapter.source.renders;
	let shown = 0;
	for (let i = 0; i < back.units.length; i++) {
		if (renders && !renders(back.state, i)) continue;
		if (back.hidden(i)) return { ok: false, reason: 'broken', detail: `unit ${i + 1} of the cut is hidden` };
		shown++;
	}
	const want = k.keep.length + compose.length;
	if (shown !== want) return { ok: false, reason: 'broken', detail: `the cut holds ${shown} units, the lens ${want}` };
	return { ok: true, text, members: k.keep.map((i) => doc.units[i].id) };
}

/** One lens of a hand-over: its id, its label, and its deck as `materialize` writes it. */
export interface HandedLens {
	readonly id: string;
	readonly label: string;
	readonly text: string;
	readonly members: readonly SlideId[];
}

/**
 * THE HAND-OVER (2026-12-11 note §5.1): the deck with its lenses, for a receiver that switches lenses itself (the HTML
 * player, #1854). Every lens named (default, `ids` absent: every lens in the registry, `full` first; an empty list hands
 * over nothing) that is reader-eligible comes
 * back materialized, so each is its own document and positions in a lens are that lens's own; an ineligible lens is left
 * out, with its reason, never replaced by the full deck. It HIDES, it does not withhold: a reader of one lens holds every
 * other lens handed over with it, `full` included when it is.
 */
export function handOver<S>(doc: Doc<S>, ids?: readonly string[]): { lenses: HandedLens[]; left: { id: string; reason: MaterializeReason }[] } {
	// No ids: every lens. An EMPTY list is none, never "every lens": a caller that filtered its list down to nothing must
	// not get the full deck back (the checker on #4137).
	const want = ids ? [...new Set(ids)] : doc.registry.lenses.map((l) => l.id);
	const lenses: HandedLens[] = [];
	const left: { id: string; reason: MaterializeReason }[] = [];
	for (const id of want) {
		const r = materialize(doc, id);
		if (!r.ok) {
			left.push({ id, reason: r.reason });
			continue;
		}
		const def = doc.registry.lenses.find((l) => l.id === id);
		lenses.push({ id, label: def?.label ?? id, text: r.text, members: r.members });
	}
	return { lenses, left };
}
