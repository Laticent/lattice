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
//   styles      the digest of the computed-style differences the author approved with them shown (the record's `styles:`,
//               lib/core/lens-drift.mjs `driftDigest`), or null: so a lens approved with none hashes as it always did
// So a reorder of members drifts, a plain slide inserted outside the lens does not (no author index), and a slide outside
// the lens that carries a setting or adds a style does, to a member or a composed slide.
//
// FAST (§4.1, §7): a member's slide hash is remembered on its unit record (`unitMemo`) beside the inputs it was taken
// with, so a keystroke rehashes only the slide it touched, and only when someone reads the lens; the host's rules read
// through the revision's `unitReader`, which lets them remember their own per-unit work. An eligibility answer is
// remembered per revision and lens. None of it changes a byte of the pre-image: the cached hash is the hash.
//
// MIGRATION (§4.2): a legacy `sha256:` approval verifies with the legacy hash, and only while the record has none of the
// new fields; a record that gains one needs a v2 approval, so an op cannot add `select:` or `compose:` to an old-approved
// lens and keep it eligible.

import { composedContent, composePlan } from './compose.js';
import type { CutComposed, Doc } from './doc.js';
import { flat, lineageOf, memberTags, normalizeUnit, revisionMemo, unitMemo, unitReader } from './doc.js';
import { sha256Hex } from './hash.js';
import { approvalHash, memberOf } from './project.js';
import { FULL_LENS_ID, isAuthorSideLens, type LensDef, type LensProjection, type LensSlide } from './types.js';

export const APPROVAL_V2 = 'sha256v2:';

/** True when the lens record carries a field only a v2 approval binds. */
export function usesV2Fields(lens: LensDef): boolean {
	// `styles` too (§12): the legacy hash never read it, so a legacy approval with one must read drifted, or a digest pasted
	// by hand would let differences through no one was shown (the trio on the Lente plan's PR 8).
	return lens.select != null || lens.layout != null || lens.compose != null || lens.styles != null;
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
		// The Doc's tags are read once per unit record (./doc.ts `tags`), through the same carrier; the list once per
		// revision, and after a key inside units only the units the key re-read (§7).
		members = carrier ? tagMembers(doc, lens) : all.filter((i) => memberOf(doc.unitText(i), lens, carrier));
	}
	return lens.single ? members.slice(0, 1) : members;
}

/** A tag lens's members over every unit (before `single`), remembered per revision by what membership reads (the id and
 *  the base), and derived from the last revision's list when a key edited units one for one. */
function tagMembers<S>(doc: Doc<S>, lens: LensDef): number[] {
	const key = `members:${lens.id}:${lens.base}`;
	const memo = revisionMemo(doc);
	let list = memo.get(key) as number[] | undefined;
	if (!list) {
		const lin = lineageOf(doc);
		const prev = lin?.memo.get(key) as number[] | undefined;
		if (prev && lin?.edited.length) {
			const lo = lin.edited[0];
			const hi = lin.edited[lin.edited.length - 1];
			list = prev.filter((i) => i < lo);
			for (const i of lin.edited) if (memberTags(doc.tags(i), lens)) list.push(i);
			for (const i of prev) if (i > hi) list.push(i);
		} else {
			list = [];
			for (let i = 0; i < doc.units.length; i++) if (memberTags(doc.tags(i), lens)) list.push(i);
		}
		memo.set(key, list);
	}
	return list.slice();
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

/** The parts of a v2 pre-image: every field but the members in `head` (the lens id, the record, the context's hash and the
 *  composed slides, as JSON), and each member's slide hash in `members`, with `kept` the members' places. Two pre-images
 *  with the same parts are the same bytes. */
type Parts = { readonly head: string; readonly kept: number[]; readonly members: string[]; readonly record: unknown; readonly ctxHash: string; readonly composed: unknown[]; readonly styles: string | null };
const sameParts = (a: Parts, b: Parts) => a.head === b.head && a.members.length === b.members.length && a.members.every((m, k) => m === b.members[k]);

type Ctx = { readonly context: string; readonly hash: string; readonly layout: { size?: string; split?: string } };

/** The deck's context for approval v2 (its settings without the registry, and what the host adds), with its hash and the
 *  deck's own layout: once per revision, and the hash reused when the context is the revision before's. */
function contextOf<S>(doc: Doc<S>): Ctx {
	const rm = revisionMemo(doc);
	const had = rm.get('v2:context') as Ctx | undefined;
	if (had) return had;
	const rules = doc.adapter.rules;
	const front = doc.adapter.source.frontMatter?.(doc.state, doc.text) ?? '';
	const settings = settingsWithoutLenses(front);
	const context = rules.context ? rules.context(settings, doc.text, unitReader(doc)) : settings;
	const prev = lineageOf(doc)?.memo.get('v2:context') as Ctx | undefined;
	const ctx: Ctx = { context, hash: prev && prev.context === context ? prev.hash : sha256Hex(context), layout: rules.layout?.(front) ?? {} };
	rm.set('v2:context', ctx);
	return ctx;
}

/** Unit `i`'s slide hash: its normalized text with what earlier units pass into it, remembered on its record beside those
 *  inputs (the record keeps its memo only while its text holds, so the text needs no check; the inputs do). */
function slideHash<S>(doc: Doc<S>, i: number): string {
	const units = unitReader(doc);
	const inputs = doc.adapter.rules.inputs?.(i, units.text, doc.units.length, undefined, units) ?? '';
	const memo = unitMemo(doc, i);
	const hit = memo.get('v2') as { inputs: string; hash: string } | undefined;
	if (hit && hit.inputs === inputs) return hit.hash;
	const hash = sha256Hex(JSON.stringify([normalizeUnit(doc.unitText(i)).trim(), inputs]));
	// A flat copy: a host's inputs can be a view of the deck text, which the memo would keep alive.
	memo.set('v2', { inputs: flat(inputs), hash });
	return hash;
}

/** The members' slide hashes. After a key inside units, when the host says no other unit's inputs moved and the members
 *  are the same units as the revision before's (`was`), only the edited members can hash differently. */
function memberHashes<S>(doc: Doc<S>, kept: number[], was: Parts | undefined): string[] {
	const lin = lineageOf(doc);
	const same = lin && was && was.kept.length === kept.length && was.kept.every((i, k) => i === kept[k]);
	if (!lin || !was || !same || !doc.adapter.rules.inputsStable?.(unitReader(doc))) return kept.map((i) => slideHash(doc, i));
	const members = was.members.slice();
	const edited = new Set(lin.edited);
	for (let k = 0; k < kept.length; k++) if (edited.has(kept[k])) members[k] = slideHash(doc, kept[k]);
	return members;
}

/** Every reader-affecting field of `lens`, with its layout resolved against the deck's own (§4.1). */
function recordOf(lens: LensDef, deck: { size?: string; split?: string }) {
	const layout = { size: lens.layout?.size ?? deck.size ?? null, split: lens.layout?.split ?? deck.split ?? null };
	return { base: lens.base, single: !!lens.single, select: lens.select ?? null, compose: lens.compose ?? null, layout };
}

/** `lensId`'s v2 pre-image parts over `doc` (`def`: as `approvalHashV2` takes it), remembered per revision for the
 *  document's own record, and derived from the last revision's after a key inside units. */
function preimage<S>(doc: Doc<S>, lensId: string, def?: LensDef): { own: boolean; parts: Parts } {
	const own = doc.registry.lenses.find((l) => l.id === lensId);
	const lens = def ?? own;
	const isOwn = lens === own;
	const rm = revisionMemo(doc);
	const key = `v2pre:${lensId}`;
	if (isOwn && rm.has(key)) return { own: true, parts: rm.get(key) as Parts };
	const ctx = contextOf(doc);
	const record = lens ? recordOf(lens, ctx.layout) : null;
	const kept = lensMembers(doc, lensId, lens);
	const members = memberHashes(doc, kept, lineageOf(doc)?.memo.get(key) as Parts | undefined);
	// A compose that does not resolve hashes as unresolved: the lens reads `broken` before its hash is ever compared.
	const plan = lens?.compose ? composePlan(doc, lens) : null;
	const bound = plan ? (plan.ok ? composedBound(doc, plan.slides, kept, unitReader(doc).text) : ['unresolved', plan.detail]) : [];
	// Parts outlive their revision (`v2Holds` carries them), and a composed pane's source is a view of the deck text: a JSON
	// round trip makes fresh strings, the same values.
	const composed = bound.length ? (JSON.parse(JSON.stringify(bound)) as unknown[]) : bound;
	// The style differences approved with them shown (§12): the record's digest, or none. A lens with none hashes exactly
	// as before this slot was bound (it was written `null`), so no approved deck changes state; an edit to `styles:` drifts.
	const styles = lens?.styles || null;
	const parts: Parts = { head: JSON.stringify(['v2', lensId, record, ctx.hash, composed, styles]), kept, members, record, ctxHash: ctx.hash, composed, styles };
	if (isOwn) rm.set(key, parts);
	return { own: isOwn, parts };
}

/** The v2 approval hash of `lensId` over `doc` (§4.1): what Approve writes from now on (§4.2). `def`: the lens record
 *  as the caller holds it, when it is not in the document's own registry yet (a host's starter lens, written on Approve). */
export function approvalHashV2<S>(doc: Doc<S>, lensId: string, def?: LensDef): string {
	const rm = revisionMemo(doc);
	const done = `v2done:${lensId}`;
	const { own, parts } = preimage(doc, lensId, def);
	// A Doc never changes, so its own lens's hash, once taken, is the answer.
	if (own && rm.has(done)) return rm.get(done) as string;
	// The same parts as the revision before have the same hash: a key that changed no member's hash costs no hash over
	// the whole lens.
	const was = lineageOf(doc)?.memo.get(`v2:${lensId}`) as { parts: Parts; hash: string } | undefined;
	const hash = was && sameParts(was.parts, parts) ? was.hash : `${APPROVAL_V2}${sha256Hex(JSON.stringify(['v2', lensId, parts.record, parts.ctxHash, parts.members, parts.composed, parts.styles]))}`;
	if (own) {
		rm.set(`v2:${lensId}`, { parts, hash });
		rm.set(done, hash);
	}
	return hash;
}

/** Whether `lensId`'s v2 approval holds over `doc`. Once a revision matched its approval, the parts it matched are
 *  remembered and carried to the revisions after it: a later revision holds exactly when its parts are the same, so a
 *  key back to the approved text, or one that left the lens drifted, needs no hash over the whole lens. Parts that
 *  differ read as drift without a hash, which is stricter than the hash (two pre-images can share a SHA-256 only by a
 *  collision, and that one reads as drift rather than as approved). */
function v2Holds<S>(doc: Doc<S>, lens: LensDef): boolean {
	const approved = lens.approved as string;
	const rm = revisionMemo(doc);
	const key = `v2ok:${lens.id}`;
	const known = (rm.get(key) ?? lineageOf(doc)?.memo.get(key)) as { approved: string; parts: Parts } | undefined;
	const { parts } = preimage(doc, lens.id);
	// A lineage needs an edit inside units, so the approval cannot change between two linked revisions today; the check
	// stays so a wider lineage could never carry an old approval's parts to a new one.
	const holds = known && known.approved === approved ? sameParts(known.parts, parts) : approved === approvalHashV2(doc, lens.id);
	if (holds) rm.set(key, { approved, parts });
	else if (known) rm.set(key, known);
	return holds;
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
		return [content[k], kept.filter((i) => i < at).length, doc.adapter.rules.inputs?.(at, text, count, own, unitReader(doc)) ?? ''];
	});
}

/** Each revision's eligibility answers, by lens: a Doc never changes, so neither does its answer. */
const eligibility = new WeakMap<object, Map<string, LensProjection>>();

/** Reader-eligibility over a Doc: `lensEligibility` (./project.ts) with select, v2 and the migration rule. A legacy
 *  approval on a record with a v2 field reads `drifted`: approve again. Remembered per revision: read it, never change it. */
export function docLensEligibility<S>(doc: Doc<S>, lensId: string): LensProjection {
	let byLens = eligibility.get(doc);
	if (!byLens) {
		byLens = new Map();
		eligibility.set(doc, byLens);
	}
	let hit = byLens.get(lensId);
	if (!hit) {
		hit = eligibilityOf(doc, lensId);
		byLens.set(lensId, hit);
	}
	return hit;
}

function eligibilityOf<S>(doc: Doc<S>, lensId: string): LensProjection {
	// `author` and `chat` are never a reader's (§3.5): fail closed, as a lens the author hid from readers does.
	if (isAuthorSideLens(lensId)) return { status: 'unavailable', reason: 'hidden' };
	const lens = doc.registry.lenses.find((l) => l.id === lensId);
	if (!lens) return { status: 'unavailable', reason: 'unknown' };
	// Built on first read and kept: a reader that needs only the indices (./materialize.ts `lensKeep`, which reads
	// `lensMembers`) never cuts every member's text.
	const pairs = (idx: number[]): LensSlide[] => idx.map((index) => ({ slide: doc.unitText(index).trim(), index }));
	const ok = (idx: number[]): LensProjection => {
		let built: LensSlide[] | undefined;
		return {
			status: 'ok',
			get pairs() {
				built ??= pairs(idx);
				return built;
			},
		};
	};
	if (lens.id === FULL_LENS_ID) return ok(lensMembers(doc, FULL_LENS_ID));
	if (lens.hidden) return { status: 'unavailable', reason: 'hidden' };
	if (!lens.approved) return { status: 'unavailable', reason: 'unapproved' };
	const members = lensMembers(doc, lensId);
	if (!members.length) return { status: 'unavailable', reason: 'empty' };
	// A composed slide whose address names no pane, or two, fails closed before the hash (§3.4): never a guess.
	if (lens.compose && !composePlan(doc, lens).ok) return { status: 'unavailable', reason: 'broken' };
	let okay: boolean;
	if (lens.approved.startsWith(APPROVAL_V2)) okay = v2Holds(doc, lens);
	else if (usesV2Fields(lens)) okay = false;
	else {
		const slides = doc.units.map((_, i) => doc.unitText(i).trim());
		okay = lens.approved === approvalHash(slides, doc.registry, lensId, doc.adapter.rules.tags);
	}
	return okay ? ok(members) : { status: 'unavailable', reason: 'drifted' };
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
