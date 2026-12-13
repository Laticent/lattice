// MATERIALIZE (engineering/decisions/2026-12-11-lente-deck-state-machine.md §5.2): one lens out of a document as a new
// document that holds that lens and nothing else, for a file sent outside the room. Where a reader lens HIDES (the
// projection, ./project.ts), this WITHHOLDS: the removed units are not in the output at all.
//
// The lens must be reader-eligible (approved, current, not staged, not empty); otherwise it fails CLOSED with one named
// reason (#1853). Hidden units leave first, as they leave every reader lens. The host's `cut` writes the text (Lattice:
// lib/core/lente-host.mjs), and the result is re-parsed: it must hold exactly the lens's units, each shown, or this
// refuses with `broken` rather than hand back a deck that is not the one approved.

import { docLensEligibility } from './approve.js';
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
	const keep = elig.pairs.map((p) => p.index).filter((i) => !(renders && !renders(doc.state, i)) && !doc.hidden(i));
	// A `single` lens's one member may be hidden: then a reader has nothing (`pages`, ./doc.ts, stops there too).
	return keep.length ? { ok: true, keep } : { ok: false, reason: 'empty' };
}

/**
 * The source of a deck that holds lens `lensId` and nothing else (§5.2), or the one reason it cannot. Speaker notes and
 * narration are still in it: the caller strips private channels with the host's audited strip (Lattice:
 * `stripChannelsFromSource`, lib/authoring/notes-core.js), unless the lens leaves for a presenter.
 */
export function materialize<S>(doc: Doc<S>, lensId: string): Materialized {
	const cutter = doc.adapter.cut;
	if (!cutter) return { ok: false, reason: 'broken', detail: 'this host cannot materialize a lens' };
	const k = lensKeep(doc, lensId || FULL_LENS_ID);
	if (!k.ok) return k;
	const lens = doc.registry.lenses.find((l) => l.id === lensId);
	const text = cutter.cut(doc, k.keep, lens?.layout ? { layout: lens.layout } : {});
	const back = openDoc(doc.adapter, text);
	const renders = back.adapter.source.renders;
	let shown = 0;
	for (let i = 0; i < back.units.length; i++) {
		if (renders && !renders(back.state, i)) continue;
		if (back.hidden(i)) return { ok: false, reason: 'broken', detail: `unit ${i + 1} of the cut is hidden` };
		shown++;
	}
	if (shown !== k.keep.length) return { ok: false, reason: 'broken', detail: `the cut holds ${shown} units, the lens ${k.keep.length}` };
	return { ok: true, text, members: k.keep.map((i) => doc.units[i].id) };
}
