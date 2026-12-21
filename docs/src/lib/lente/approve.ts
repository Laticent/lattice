// APPROVAL v2 AND SELECT (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.2, §3.3, §4). Doc-level, because
// what a reader sees depends on more than the member slides' text: the settings earlier slides pass in, the deck's own
// settings and styles, the layout the lens renders at. The array read path (./project.ts) stays as it was for 1.0
// (`approvalHash` unchanged, §4.2); a `Doc` adds what it alone can see.
//
// MEMBERSHIP. A lens with no `select` keeps today's tag membership. `select: { sections: [title…] }` takes every unit of
// the sections those opener titles open (a derived pointer: a title, never an id). Either way the result is a predicate
// filter over author order, and `single` keeps the first.
//
// THE v2 PRE-IMAGE (§4.1), versioned `sha256v2:`:
//   ['v2', lensId, record, contextHash, [slideHash…], composed, styles]
//   record      every reader-affecting field (base, single, select, compose) and the layout RESOLVED against the deck's
//   context     the deck's settings without the lens registry, plus what the host adds (Lattice: every <style> block)
//   slideHash   each member's normalized text with what earlier units pass into it (`rules.inputs`)
//   composed    each composed slide's title and the source of each pane its addresses resolve to (./compose.ts): an
//               edit to a source pane drifts the lens, and an address that lands on a different pane fails closed;
//               with how many kept slides come before it and what earlier units pass into it there (`rules.inputs`)
//   styles      the digest of computed-style differences approved with them shown (none until the Studio shows them)
// So a reorder of members drifts, a plain slide inserted outside the lens does not (no author index), and a slide outside
// the lens that carries a setting or adds a style does, to a member or a composed slide.
//
// MIGRATION (§4.2): a legacy `sha256:` approval verifies with the legacy hash, and only while the record has none of the
// new fields; a record that gains one needs a v2 approval, so an op cannot add `select:` or `compose:` to an old-approved
// lens and keep it eligible.

import { composedContent, composePlan } from './compose.js';
import type { CutComposed, Doc } from './doc.js';
import { normalizeUnit } from './doc.js';
import { sha256Hex } from './hash.js';
import { approvalHash, memberOf } from './project.js';
import { FULL_LENS_ID, isAuthorSideLens, type LensDef, type LensProjection, type LensSlide } from './types.js';

export const APPROVAL_V2 = 'sha256v2:';

/** True when the lens record carries a field only a v2 approval binds. */
export function usesV2Fields(lens: LensDef): boolean {
	return lens.select != null || lens.layout != null || lens.compose != null;
}

/** The units of `lensId`, in author order: its members by select or by tag, `single` keeping the first. Hidden units
 *  included (they leave at read, as in the array path). `full` is every unit. An unknown lens has none. */
export function lensMembers<S>(doc: Doc<S>, lensId: string, def?: LensDef): number[] {
	const all = doc.units.map((_, i) => i);
	// `full`, and the built-in `author` and `chat` (§3.5), hold every unit; hidden ones leave at read, except for those two.
	if (lensId === FULL_LENS_ID || isAuthorSideLens(lensId)) return all;
	const lens = def ?? doc.registry.lenses.find((l) => l.id === lensId);
	if (!lens) return [];
	let members: number[];
	if (lens.select?.sections) {
		const want = new Set(lens.select.sections.map((t) => t.trim()));
		const ids = new Set<string>();
		for (const g of doc.outline().groups) if (g.title != null && want.has(g.title.trim())) for (const u of g.units) ids.add(u.id);
		members = all.filter((i) => ids.has(doc.units[i].id));
	} else {
		const carrier = doc.adapter.rules.tags;
		members = all.filter((i) => memberOf(doc.unitText(i), lens, carrier));
	}
	return lens.single ? members.slice(0, 1) : members;
}

/** The deck's settings without the lens registry (`lenses:`, `lens-default:`, `lens-defaults:`, which Lente owns). */
function settingsWithoutLenses(front: string): string {
	const out: string[] = [];
	let skipping = false;
	for (const line of front.split(/\r?\n/)) {
		if (line && !/^[ \t]/.test(line)) skipping = /^lens(?:es|-defaults?)[ \t]*:/.test(line);
		if (!skipping) out.push(line);
	}
	return out.join('\n');
}

/** The layout a lens renders at, resolved: its own, else the deck's (`rules.layout`). */
export function resolvedLayout<S>(doc: Doc<S>, lens: LensDef): { size: string | null; split: string | null } {
	const deck = doc.adapter.rules.layout?.(doc.adapter.source.frontMatter?.(doc.state, doc.text) ?? '') ?? {};
	return { size: lens.layout?.size ?? deck.size ?? null, split: lens.layout?.split ?? deck.split ?? null };
}

/** The v2 approval hash of `lensId` over `doc` (§4.1): what Approve writes from now on (§4.2). `def`: the lens record
 *  as the caller holds it, when it is not in the document's own registry yet (a host's starter lens, written on Approve). */
export function approvalHashV2<S>(doc: Doc<S>, lensId: string, def?: LensDef): string {
	const lens = def ?? doc.registry.lenses.find((l) => l.id === lensId);
	const rules = doc.adapter.rules;
	const front = doc.adapter.source.frontMatter?.(doc.state, doc.text) ?? '';
	const settings = settingsWithoutLenses(front);
	const context = rules.context ? rules.context(settings, doc.text) : settings;
	const record = lens
		? { base: lens.base, single: !!lens.single, select: lens.select ?? null, compose: lens.compose ?? null, layout: resolvedLayout(doc, lens) }
		: null;
	const text = (j: number) => doc.unitText(j);
	const kept = lensMembers(doc, lensId, lens);
	const members = kept.map((i) => sha256Hex(JSON.stringify([normalizeUnit(doc.unitText(i)).trim(), rules.inputs?.(i, text, doc.units.length) ?? ''])));
	// A compose that does not resolve hashes as unresolved: the lens reads `broken` before its hash is ever compared.
	const plan = lens?.compose ? composePlan(doc, lens) : null;
	const composed = plan ? (plan.ok ? composedBound(doc, plan.slides, kept, text) : ['unresolved', plan.detail]) : [];
	return `${APPROVAL_V2}${sha256Hex(JSON.stringify(['v2', lensId, record, sha256Hex(context), members, composed, null]))}`;
}

/** Each composed slide as an approval binds it: its content (`composedContent`), how many kept slides come before it (so
 *  moving the slide its `at` names, past a kept one, reorders the lens and drifts it), and what earlier units pass into it
 *  where it lands (`rules.inputs` at that position, as a member's: a carry record outside the lens restyles it too). */
function composedBound<S>(doc: Doc<S>, plan: readonly CutComposed[], kept: readonly number[], text: (j: number) => string): unknown[] {
	const content = composedContent(doc, plan);
	const count = doc.units.length;
	return plan.map((c, k) => {
		const at = c.after == null ? count : c.after + 1;
		const own = JSON.stringify(content[k]);
		return [content[k], kept.filter((i) => i < at).length, doc.adapter.rules.inputs?.(at, text, count, own) ?? ''];
	});
}

/** Reader-eligibility over a Doc: `lensEligibility` (./project.ts) with select, v2 and the migration rule. A legacy
 *  approval on a record with a v2 field reads `drifted`: approve again. */
export function docLensEligibility<S>(doc: Doc<S>, lensId: string): LensProjection {
	// `author` and `chat` are never a reader's (§3.5): fail closed, as a lens the author hid from readers does.
	if (isAuthorSideLens(lensId)) return { status: 'unavailable', reason: 'hidden' };
	const lens = doc.registry.lenses.find((l) => l.id === lensId);
	if (!lens) return { status: 'unavailable', reason: 'unknown' };
	const pairs = (idx: number[]): LensSlide[] => idx.map((index) => ({ slide: doc.unitText(index).trim(), index }));
	if (lens.id === FULL_LENS_ID) return { status: 'ok', pairs: pairs(lensMembers(doc, FULL_LENS_ID)) };
	if (lens.hidden) return { status: 'unavailable', reason: 'hidden' };
	if (!lens.approved) return { status: 'unavailable', reason: 'unapproved' };
	const members = lensMembers(doc, lensId);
	if (!members.length) return { status: 'unavailable', reason: 'empty' };
	// A composed slide whose address names no pane, or two, fails closed before the hash (§3.4): never a guess.
	if (lens.compose && !composePlan(doc, lens).ok) return { status: 'unavailable', reason: 'broken' };
	let ok: boolean;
	if (lens.approved.startsWith(APPROVAL_V2)) ok = lens.approved === approvalHashV2(doc, lensId);
	else if (usesV2Fields(lens)) ok = false;
	else {
		const slides = doc.units.map((_, i) => doc.unitText(i).trim());
		ok = lens.approved === approvalHash(slides, doc.registry, lensId, doc.adapter.rules.tags);
	}
	return ok ? { status: 'ok', pairs: pairs(members) } : { status: 'unavailable', reason: 'drifted' };
}

/** True when `lensId` is approved under the legacy rule and still reads eligible: the Lenses panel offers a re-approve. */
export function approvedUnderOldRule<S>(doc: Doc<S>, lensId: string): boolean {
	const lens = doc.registry.lenses.find((l) => l.id === lensId);
	return !!lens?.approved && !lens.approved.startsWith(APPROVAL_V2) && docLensEligibility(doc, lensId).status === 'ok';
}

/** The lenses a reader may pick over a Doc: `full`, plus every lens eligible now. */
export function docReaderLenses<S>(doc: Doc<S>): LensDef[] {
	return doc.registry.lenses.filter((l) => l.id === FULL_LENS_ID || docLensEligibility(doc, l.id).status === 'ok');
}
