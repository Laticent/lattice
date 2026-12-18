// THE EXACT TRANSITION — `applyOps(doc, ops, { base })` (engineering/decisions/2026-11-28-slide-spine-on-segno.md §5, §6;
// engineering/decisions/2026-12-11-lente-deck-state-machine.md §2.2, slice 2).
//
// Typing GUESSES ids (./doc.ts). An op KNOWS them: it names what it replaces, moves, copies, hides or deletes, so the
// next Doc carries every id by construction and a copy always gets a new one. This file holds the op and receipt
// shapes, the address resolver and the planner; ./doc.ts `applyOps` runs the plan through the host's writer and builds
// the Doc. A free function, not a method, so a host that only types never loads any of it.
//
// THE RULES (spine §5):
//   · RESOLVED ONCE, AGAINST THE BASE. A number or a fingerprint names a unit of the base text, and needs `base`; an id
//     needs none, because ids survive edits. After resolution only ids flow through the changeset; the ops still apply
//     in order, so a later op can name a unit an earlier one inserted only by the id its receipt gives, in a later call.
//   · ATOMIC. A base mismatch is STALE. One refused op refuses all; the text is unchanged.
//   · EXACT OR REFUSED. An op changes exactly what it names. Out of range is NOT_FOUND; a no-op is INVALID (a move to
//     where the unit already is, a replace with the same text, a hide of a hidden unit, a delete of the only unit);
//     nothing is clamped or trimmed.
//   · ONE UNIT PER BODY. A body must cut, through the host's own `source.open`, to exactly one unit, with no settings
//     block: it cannot smuggle in a second unit or front matter.
//   · SETTINGS ARE NOT A UNIT OP. The bytes before the first unit must be identical before and after, or the changeset
//     is INVALID; an `approved` value a changeset would add or change is GATED first (`lensRegistryUnchanged`).
//   · THE RESULT IS CHECKED, NOT TRUSTED. The written text is cut again; it must hold exactly the units the plan names,
//     each with exactly the text the plan gave it (under the one normalization), or the changeset is INVALID. So a
//     writer's mistake, or a body that only parses as one unit alone, can never land.
//   · ANCHORS. A host that keeps marks by position (comments by slide number) hands their units' ids in `anchors`; the
//     receipts say how many each op moved or orphaned, and the result gives each anchor's id, or null when its unit went.

import type { DocUnit, LensId, SlideId, UnitSpan } from './doc.js';
import { normalizeUnit } from './normalize.js';

/** How an op names a unit (spine §3). A number is 1-based among the units. */
export type Address = { slide: SlideId } | { fingerprint: string; ordinal?: number } | { number: number };

/** One structural edit (spine §5, with `slide.hide` and `slide.show`, the palette's verbs). `after: null` means first.
 *  A copy lands right after its source unless it says otherwise. */
export type Op =
	| { kind: 'slide.replace'; target: Address; body: string }
	| { kind: 'slide.insert'; after: Address | null; body: string }
	| { kind: 'slide.delete'; target: Address }
	| { kind: 'slide.move'; target: Address; after: Address | null }
	| { kind: 'slide.copy'; target: Address; after?: Address | null }
	| { kind: 'slide.hide'; target: Address }
	| { kind: 'slide.show'; target: Address };

/** OPEN sets: a client tolerates a `kind` or `code` it does not know (spine §6). */
export type OpCode = 'STALE' | 'AMBIGUOUS' | 'NOT_FOUND' | 'GATED' | 'INVALID';
export type Identity = { slide: SlideId; fingerprint: string; number: number };
export type OpReceipt = {
	op: number;
	kind: string;
	outcome: 'applied' | 'held' | 'refused';
	code?: OpCode;
	/** Why, in words a person can act on. */
	reason?: string;
	/** On an op refused only because another failed: the index of the op that did. */
	blocked_by?: number;
	target?: Identity;
	after?: Identity;
	made?: Identity;
	comments?: { moved: number; orphaned: number };
};

/** The host's text side for `apply` (§8.1 `write`). An edit session lays the units out again, one primitive at a time,
 *  each index the CURRENT position (after the primitives before it). It keeps every byte it is not told to change. */
export interface DocEdit {
	/** A new unit holding `body` at position `at` (0…n). */
	insert(at: number, body: string): void;
	/** A copy of the unit at `from`, placed at `at` (0…n, counted before the copy exists). */
	copy(from: number, at: number): void;
	remove(at: number): void;
	/** The unit at `from` moved so it ends at `to` (counted after it left `from`). */
	move(from: number, to: number): void;
	/** The unit at `at` holding `body`; its surrounding whitespace stays. */
	replace(at: number, body: string): void;
	text(): string;
}
export interface DocWriter<S> {
	edit(prev: { state: S; text: string; units: readonly UnitSpan[] }): DocEdit;
	/** Whether a unit is hidden, and the unit with its hidden state set. Absent: the host cannot hide (`slide.hide` and
	 *  `slide.show` are INVALID). */
	hidden?(unitText: string): boolean;
	setHidden?(unitText: string, hidden: boolean): string;
}

/** `applyOps`' options. `base` is required when any op names a unit by number or fingerprint. `writer` stands in for the
 *  adapter's: a host that loads its writer on demand (the Studio, whose startup JavaScript holds no writer) passes it
 *  per call. */
export interface ApplyOptions<S = unknown> {
	base?: string;
	anchors?: readonly SlideId[];
	writer?: DocWriter<S>;
}

export type Refusal = { ok: false; code: OpCode; reason: string; revision: string; receipts: OpReceipt[] };

/** What the planner reads of the base Doc. */
export interface PlanBase {
	readonly units: readonly DocUnit[];
	readonly revision: string;
	indexOf(id: SlideId): number;
	unitText(i: number): string;
	fingerprint(i: number): string;
}
/** What the planner needs of the host. */
export interface PlanHost {
	/** How many units `body` cuts to alone, and whether it carries a settings block. */
	bodyShape(body: string): { units: number; settings: boolean };
	hidden?(unitText: string): boolean;
	setHidden?(unitText: string, hidden: boolean): string;
}

/** One unit of the plan as it stands after every op: its id, the base unit it continues (-1 when new), and, when an op
 *  wrote it (`written`), the text it must hold, normalized. An unwritten unit must hold its base unit's text. */
export type PlanUnit = { id: SlideId; src: number; text: string; written?: true };
/** A primitive for the writer, in order. */
export type Step = { do: 'insert'; at: number; body: string } | { do: 'copy'; from: number; at: number } | { do: 'remove'; at: number } | { do: 'move'; from: number; to: number } | { do: 'replace'; at: number; body: string };
export type Plan = { ok: true; units: PlanUnit[]; steps: Step[]; receipts: OpReceipt[]; made: Map<number, SlideId>; anchors?: (SlideId | null)[] };

class Refused extends Error {
	constructor(
		readonly code: OpCode,
		readonly why: string,
	) {
		super(why);
	}
}

const isObj = (x: unknown): x is object => typeof x === 'object' && x !== null;
const kindOf = (x: unknown): unknown => (isObj(x) ? (x as { kind?: unknown }).kind : undefined);

/** Plan `ops` against `base`. `mint` gives each new unit its id. Throws nothing: a refusal comes back as a value. */
export function planOps(base: PlanBase, host: PlanHost, ops: readonly Op[], o: ApplyOptions, mint: () => SlideId): Plan | Refusal {
	const list = Array.isArray(ops) ? ops : [];
	const receipts: OpReceipt[] = list.map((op, i) => ({ op: i, kind: typeof kindOf(op) === 'string' ? (kindOf(op) as string) : 'unknown', outcome: 'refused' }));
	const refuse = (code: OpCode, reason: string, at: number): Refusal => {
		const out = receipts.map((r): OpReceipt => ({ op: r.op, kind: r.kind, outcome: 'refused', ...(r.op === at ? { code, reason } : { blocked_by: at }), ...(r.target ? { target: r.target } : {}) }));
		return { ok: false, code, reason, revision: base.revision, receipts: out };
	};
	if (!list.length) return { ok: false, code: 'INVALID', reason: 'The changeset holds no ops.', revision: base.revision, receipts };

	// Base: required for numbers and fingerprints; a mismatch is STALE, whatever the addresses.
	const addresses = (op: Op): (Address | null | undefined)[] => [('target' in op ? op.target : undefined) as Address | undefined, 'after' in op ? op.after : undefined];
	const positional = list.some((op: unknown) => isObj(op) && addresses(op as Op).some((a) => isObj(a) && !('slide' in a)));
	if (o.base !== undefined && o.base !== base.revision) return refuse('STALE', `The deck changed: the changeset was made against ${o.base}, the deck is at ${base.revision}.`, 0);
	if (positional && o.base === undefined) return refuse('INVALID', 'An op names a slide by number or fingerprint, which needs the base revision it was read at.', 0);

	// Resolution, once, against the base: every address becomes an id.
	const resolve = (a: Address): SlideId => {
		if (!isObj(a)) throw new Refused('INVALID', 'An address must be { slide }, { fingerprint, ordinal } or { number }.');
		if ('slide' in a) {
			if (typeof a.slide !== 'string' || base.indexOf(a.slide) < 0) throw new Refused('NOT_FOUND', `No slide has the id ${String(a.slide)} in this session.`);
			return a.slide;
		}
		if ('number' in a) {
			const n = a.number;
			if (!Number.isInteger(n) || n < 1 || n > base.units.length) throw new Refused('NOT_FOUND', `There is no slide ${String(n)}: the deck has ${base.units.length}.`);
			return base.units[n - 1].id;
		}
		if ('fingerprint' in a && typeof a.fingerprint === 'string') {
			const hits: number[] = [];
			for (let i = 0; i < base.units.length; i++) if (base.fingerprint(i) === a.fingerprint) hits.push(i);
			if (!hits.length) throw new Refused('NOT_FOUND', 'No slide has that fingerprint.');
			if (a.ordinal === undefined && hits.length > 1) throw new Refused('AMBIGUOUS', `${hits.length} slides have that fingerprint, at ${hits.map((i) => i + 1).join(', ')}: name one by ordinal.`);
			const k = a.ordinal ?? 0;
			if (!Number.isInteger(k) || k < 0 || k >= hits.length) throw new Refused('NOT_FOUND', `No slide is ordinal ${String(k)} of that fingerprint: ${hits.length} have it.`);
			return base.units[hits[k]].id;
		}
		throw new Refused('INVALID', 'An address must be { slide }, { fingerprint, ordinal } or { number }.');
	};
	const identity = (i: number): Identity => ({ slide: base.units[i].id, fingerprint: base.fingerprint(i), number: i + 1 });
	type Resolved = { op: Op; target?: SlideId; after?: SlideId | null };
	const resolved: Resolved[] = [];
	for (let k = 0; k < list.length; k++) {
		const op = list[k];
		try {
			if (typeof kindOf(op) !== 'string') throw new Refused('INVALID', 'An op must be an object with a `kind`.');
			const r: Resolved = { op };
			if ('target' in op) {
				r.target = resolve(op.target);
				receipts[k].target = identity(base.indexOf(r.target));
			}
			if ('after' in op && op.after !== undefined) r.after = op.after === null ? null : resolve(op.after);
			resolved.push(r);
		} catch (e) {
			if (e instanceof Refused) return refuse(e.code, e.why, k);
			throw e;
		}
	}

	// Apply in order, on a mirror of the units, emitting the writer's primitives.
	const cur: PlanUnit[] = base.units.map((u, i) => ({ id: u.id, src: i, text: '' }));
	const textOf = (u: PlanUnit) => (u.src >= 0 && !u.text ? normalizeUnit(base.unitText(u.src)) : u.text);
	const steps: Step[] = [];
	const made = new Map<number, SlideId>();
	const anchors: (SlideId | null)[] | undefined = o.anchors ? [...o.anchors] : undefined;
	const at = (id: SlideId, what = 'that slide'): number => {
		const i = cur.findIndex((u) => u.id === id);
		if (i < 0) throw new Refused('NOT_FOUND', `An earlier op in this changeset deleted ${what}.`);
		return i;
	};
	const body = (b: unknown): string => {
		if (typeof b !== 'string') throw new Refused('INVALID', 'A body must be a string.');
		const shape = host.bodyShape(b);
		if (shape.settings) throw new Refused('INVALID', 'A body holds a settings block (front matter). Slide ops never write settings.');
		if (shape.units !== 1) throw new Refused('INVALID', `A body must hold exactly one slide; this one holds ${shape.units}.`);
		return b;
	};
	const placeAfter = (after: SlideId | null | undefined): number => (after == null ? 0 : at(after, 'the slide it lands after') + 1);
	for (let k = 0; k < resolved.length; k++) {
		const { op, target, after } = resolved[k];
		const before = anchors?.map((id) => (id === null ? -1 : cur.findIndex((u) => u.id === id)));
		let orphaned = 0;
		try {
			switch (op.kind) {
				case 'slide.replace': {
					const i = at(target as SlideId);
					const b = body(op.body);
					const text = normalizeUnit(b);
					if (text === textOf(cur[i])) throw new Refused('INVALID', 'The body is the slide as it already is: nothing to replace.');
					cur[i] = { ...cur[i], text, written: true };
					steps.push({ do: 'replace', at: i, body: b });
					break;
				}
				case 'slide.hide':
				case 'slide.show': {
					if (!host.hidden || !host.setHidden) throw new Refused('INVALID', 'This host cannot hide slides.');
					const i = at(target as SlideId);
					const want = op.kind === 'slide.hide';
					const was = cur[i].src >= 0 && !cur[i].text ? base.unitText(cur[i].src) : cur[i].text;
					if (host.hidden(was) === want) throw new Refused('INVALID', want ? 'The slide is already hidden.' : 'The slide is already shown.');
					const b = host.setHidden(was, want);
					cur[i] = { ...cur[i], text: normalizeUnit(b), written: true };
					steps.push({ do: 'replace', at: i, body: b });
					break;
				}
				case 'slide.insert': {
					const b = body(op.body);
					const to = placeAfter(after);
					const id = mint();
					cur.splice(to, 0, { id, src: -1, text: normalizeUnit(b), written: true });
					made.set(k, id);
					steps.push({ do: 'insert', at: to, body: b });
					break;
				}
				case 'slide.copy': {
					const i = at(target as SlideId);
					const to = after === undefined ? i + 1 : placeAfter(after);
					const id = mint();
					cur.splice(to, 0, { id, src: -1, text: textOf(cur[i]), written: true });
					made.set(k, id);
					steps.push({ do: 'copy', from: i, at: to });
					break;
				}
				case 'slide.delete': {
					const i = at(target as SlideId);
					if (cur.length <= 1) throw new Refused('INVALID', 'A deck keeps at least one slide: this is its only one.');
					cur.splice(i, 1);
					if (anchors) for (let a = 0; a < anchors.length; a++) if (anchors[a] === target) { anchors[a] = null; orphaned++; }
					steps.push({ do: 'remove', at: i });
					break;
				}
				case 'slide.move': {
					const i = at(target as SlideId);
					if (after === target) throw new Refused('INVALID', 'A slide cannot move after itself.');
					const [u] = cur.splice(i, 1);
					const to = placeAfter(after);
					cur.splice(to, 0, u);
					if (to === i) throw new Refused('INVALID', 'The slide is already there: nothing to move.');
					steps.push({ do: 'move', from: i, to });
					break;
				}
				default:
					throw new Refused('INVALID', `Unknown op kind ${JSON.stringify((op as { kind: unknown }).kind)}.`);
			}
		} catch (e) {
			if (e instanceof Refused) return refuse(e.code, e.why, k);
			throw e;
		}
		receipts[k].outcome = 'applied';
		if (anchors && before) {
			let moved = 0;
			for (let a = 0; a < anchors.length; a++) {
				if (anchors[a] === null || before[a] < 0) continue;
				if (cur.findIndex((u) => u.id === anchors[a]) !== before[a]) moved++;
			}
			if (moved || orphaned) receipts[k].comments = { moved, orphaned };
		}
	}
	return { ok: true, units: cur, steps, receipts, made, ...(anchors ? { anchors } : {}) };
}

/** The approved value of each lens in a registry, by id. */
function approvals(reg: { lenses: readonly { id: LensId; approved?: string }[] }): Map<LensId, string> {
	const out = new Map<LensId, string>();
	for (const l of reg.lenses) if (l.approved) out.set(l.id, l.approved);
	return out;
}

/** The lens gate (spine §5): true when `after` adds or changes no `approved` value `before` did not hold. Both are
 *  PARSED registries, so every spelling the reader accepts is compared as the reader reads it: the gate and the
 *  approval check can never disagree on what is approved. Dropping an approval is not gated: it can only take a share
 *  link down, never mint one. */
export function lensRegistryUnchanged(before: { lenses: readonly { id: LensId; approved?: string }[] }, after: { lenses: readonly { id: LensId; approved?: string }[] }): boolean {
	const was = approvals(before);
	for (const [id, v] of approvals(after)) if (was.get(id) !== v) return false;
	return true;
}
