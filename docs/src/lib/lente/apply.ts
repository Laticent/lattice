// THE EXACT TRANSITION — `applyOps(doc, ops, { base })` (engineering/decisions/2026-11-28-slide-spine-on-segno.md §5, §6;
// engineering/decisions/2026-12-11-lente-deck-state-machine.md §2.2, slice 2).
//
// Typing GUESSES ids (./doc.ts). An op KNOWS them: it names what it replaces, moves, copies, hides or deletes, so the
// next Doc carries every id by construction and a copy always gets a new one. This file holds the op and receipt
// shapes, the address resolver, the planner and `applyOps`, which runs the plan through the host's writer and builds the
// next Doc over ./doc.ts `docCore`. A free function, not a method, in its own package entry (`@laticent/lente/apply`), so
// a host that only types never loads any of it.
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
//   · SECTIONS (the state machine note §2.3). `section.move`, `section.copy` and `section.delete` are the same op on every
//     unit of a group's run, as one changeset. A section is named by its opener's id, `{ section }`, and its run is
//     resolved against the base, like every address. It lands BETWEEN sections, never inside one, so every other
//     section keeps its run: `after: { section }` is after that section's last unit, `after: null` is the first section's
//     place (after the lead units, which open no group). The run is the units the base had in it, wherever an earlier op
//     in the changeset put them; a unit an earlier op inserted is never part of it.
//   · PANES (§2.3). `pane.replace` writes one pane's source inside its unit; `pane.swap` swaps a unit's two panes. The
//     host's writer does the text (`panes`, `swapPanes`, `replacePane`); the unit must hold exactly two panes before and
//     after, or the op is INVALID. The result is then checked like any written unit.
//   · ANCHORS. A host that keeps marks by position (comments by slide number) hands their units' ids in `anchors`; the
//     receipts say how many each op moved or orphaned, and the result gives each anchor's id, or null when its unit went.

import { type Applied, type Doc, type DocCore, type DocUnit, diffSpan, docCore, type EditSpan, type SlideId, type UnitSpan } from './doc.js';
import { normalizeUnit } from './normalize.js';
import { lensRegistryUnchanged, parseLensRegistry } from './registry.js';

// The lens gate lives with the registry it reads, so the index can export it without loading this module.
export { lensRegistryUnchanged };

/** How an op names a unit (spine §3). A number is 1-based among the units. */
export type Address = { slide: SlideId } | { fingerprint: string; ordinal?: number } | { number: number };

/** How a section op names a section: its opener's id (`DocGroup.opener`). The lead units open no group and have none. */
export type SectionAddress = { section: SlideId };

/** One structural edit (spine §5, with `slide.hide` and `slide.show`, the palette's verbs). `after: null` means first.
 *  A copy lands right after its source unless it says otherwise. */
export type Op =
	| { kind: 'slide.replace'; target: Address; body: string }
	| { kind: 'slide.insert'; after: Address | null; body: string }
	| { kind: 'slide.delete'; target: Address }
	| { kind: 'slide.move'; target: Address; after: Address | null }
	| { kind: 'slide.copy'; target: Address; after?: Address | null }
	| { kind: 'slide.hide'; target: Address }
	| { kind: 'slide.show'; target: Address }
	| { kind: 'section.move'; target: SectionAddress; after: SectionAddress | null }
	| { kind: 'section.copy'; target: SectionAddress; after?: SectionAddress | null }
	| { kind: 'section.delete'; target: SectionAddress }
	/** `pane` is 0-based among the unit's panes; `body` is the pane's whole source (its marker, then its content). */
	| { kind: 'pane.replace'; target: Address; pane: number; body: string }
	| { kind: 'pane.swap'; target: Address };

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
	/** A section op: the section's opener, as the base had it. */
	target?: Identity;
	after?: Identity;
	/** A copy: the new unit. A section copy: the new section's opener; `units` counts every unit it made. */
	made?: Identity;
	/** A section op: how many units it moved, copied or deleted. */
	units?: number;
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
	/** How many panes a unit holds (0 when it is not a panes unit). Absent: the host cannot edit panes (`pane.*` are
	 *  INVALID). */
	panes?(unitText: string): number;
	/** The unit with its two panes swapped, or null when the host cannot write that exactly. */
	swapPanes?(unitText: string): string | null;
	/** The unit with pane `k` holding `body`, or null when the host cannot write that exactly. */
	replacePane?(unitText: string, k: number, body: string): string | null;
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
export interface PlanHost extends Pick<DocWriter<unknown>, 'hidden' | 'setHidden' | 'panes' | 'swapPanes' | 'replacePane'> {
	/** How many units `body` cuts to alone, and whether it carries a settings block. */
	bodyShape(body: string): { units: number; settings: boolean };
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
function planOps(base: PlanBase, host: PlanHost, ops: readonly Op[], o: ApplyOptions, mint: () => SlideId): Plan | Refusal {
	const list = Array.isArray(ops) ? ops : [];
	const receipts: OpReceipt[] = list.map((op, i) => ({ op: i, kind: typeof kindOf(op) === 'string' ? (kindOf(op) as string) : 'unknown', outcome: 'refused' }));
	const refuse = (code: OpCode, reason: string, at: number): Refusal => {
		const out = receipts.map((r): OpReceipt => ({ op: r.op, kind: r.kind, outcome: 'refused', ...(r.op === at ? { code, reason } : { blocked_by: at }), ...(r.target ? { target: r.target } : {}) }));
		return { ok: false, code, reason, revision: base.revision, receipts: out };
	};
	if (!list.length) return { ok: false, code: 'INVALID', reason: 'The changeset holds no ops.', revision: base.revision, receipts };

	// Base: required for numbers and fingerprints; a mismatch is STALE, whatever the addresses.
	const addresses = (op: Op): (Address | SectionAddress | null | undefined)[] => [('target' in op ? op.target : undefined) as Address | SectionAddress | undefined, 'after' in op ? op.after : undefined];
	// A section op's `{ section }` is an id, so it needs no base; on any other op it is not an address at all.
	// An address by number or fingerprint, which needs `base`: any but a slide id, or a section op's opener id.
	const byPosition = (op: unknown): boolean => {
		if (!isObj(op)) return false;
		const sectional = String(kindOf(op)).startsWith('section.');
		return addresses(op as Op).some((a) => isObj(a) && !('slide' in a) && !(sectional && 'section' in a));
	};
	const positional = list.some(byPosition);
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
	// A section: its opener's id, resolved to the run of base units from it to the next opener (spine §3: once, against
	// the base).
	const section = (a: SectionAddress): SlideId[] => {
		if (!isObj(a) || !('section' in a) || typeof a.section !== 'string') throw new Refused('INVALID', 'A section is named by its opener: { section: <slide id> }.');
		const i = base.indexOf(a.section);
		if (i < 0) throw new Refused('NOT_FOUND', `No slide has the id ${a.section} in this session.`);
		if (!base.units[i].opens) throw new Refused('INVALID', `Slide ${i + 1} does not open a section.`);
		const run = [base.units[i].id];
		for (let j = i + 1; j < base.units.length && !base.units[j].opens; j++) run.push(base.units[j].id);
		return run;
	};
	const identity = (i: number): Identity => ({ slide: base.units[i].id, fingerprint: base.fingerprint(i), number: i + 1 });
	type Resolved = { op: Op; target?: SlideId; after?: SlideId | null; run?: SlideId[]; afterRun?: SlideId[] | null };
	const resolved: Resolved[] = [];
	// An op's addresses resolved against the base: a section op's to their runs (its target, the run's opener).
	const resolveOp = (op: Op, k: number): Resolved => {
		const r: Resolved = { op };
		const sectional = op.kind.startsWith('section.');
		if ('target' in op) {
			if (sectional) {
				r.run = section(op.target as SectionAddress);
				r.target = r.run[0];
			} else r.target = resolve(op.target as Address);
			receipts[k].target = identity(base.indexOf(r.target));
		}
		if ('after' in op && op.after !== undefined) {
			if (sectional) r.afterRun = op.after === null ? null : section(op.after as SectionAddress);
			else r.after = op.after === null ? null : resolve(op.after as Address);
		}
		return r;
	};
	for (let k = 0; k < list.length; k++) {
		const op = list[k];
		try {
			if (typeof kindOf(op) !== 'string') throw new Refused('INVALID', 'An op must be an object with a `kind`.');
			resolved.push(resolveOp(op, k));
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
	// A unit's text as the plan holds it, unnormalized when it is still the base's (what a host's text rules read).
	const rawOf = (u: PlanUnit) => (u.src >= 0 && !u.text ? base.unitText(u.src) : u.text);
	// The units of a section's base run still in the plan, in plan order: an earlier op may have deleted or moved some.
	const runNow = (run: readonly SlideId[]): PlanUnit[] => {
		const want = new Set(run);
		return cur.filter((u) => want.has(u.id));
	};
	const opens = new Set(base.units.filter((u) => u.opens).map((u) => u.id));
	// Where a section lands in `units` (the plan, less the units that move): after a section's last unit still there, or,
	// for `null`, at the first opener (after the lead units), else at the end.
	const landing = (units: readonly PlanUnit[], afterRun: readonly SlideId[] | null | undefined, fallback: number): number => {
		if (afterRun === undefined) return fallback;
		if (afterRun === null) {
			const i = units.findIndex((u) => opens.has(u.id));
			return i < 0 ? units.length : i;
		}
		const want = new Set(afterRun);
		let last = -1;
		for (let i = 0; i < units.length; i++) if (want.has(units[i].id)) last = i;
		if (last < 0) throw new Refused('NOT_FOUND', 'An earlier op in this changeset deleted the section it lands after.');
		return last + 1;
	};
	// The two-pane unit `i`, checked: the host can edit panes and the unit holds exactly two.
	const paneUnit = (i: number, write: unknown): string => {
		if (!host.panes || !write) throw new Refused('INVALID', 'This host cannot edit panes.');
		const was = rawOf(cur[i]);
		const n = host.panes(was);
		if (n !== 2) throw new Refused('INVALID', n ? `That slide holds ${n} pane${n === 1 ? '' : 's'}; a pane op needs exactly two.` : 'That slide has no panes.');
		return was;
	};
	const paneWritten = (i: number, b: string | null, what: string) => {
		if (b == null) throw new Refused('INVALID', `The host cannot write that ${what} exactly, so the slide is left as it was.`);
		if (host.panes?.(b) !== 2) throw new Refused('INVALID', `The ${what} would not leave the slide with its two panes.`);
		const text = normalizeUnit(b);
		if (text === textOf(cur[i])) throw new Refused('INVALID', `The ${what} leaves the slide as it already is.`);
		cur[i] = { ...cur[i], text, written: true };
		steps.push({ do: 'replace', at: i, body: b });
	};
	// Delete a section's units still in the plan; answers how many anchors it orphaned.
	const sectionDelete = (k: number, run: readonly SlideId[]): number => {
		const units = runNow(run);
		if (!units.length) throw new Refused('NOT_FOUND', 'An earlier op in this changeset deleted that section.');
		if (cur.length <= units.length) throw new Refused('INVALID', 'A deck keeps at least one slide: this section holds all of them.');
		let orphaned = 0;
		for (const u of units) {
			const i = cur.indexOf(u);
			cur.splice(i, 1);
			if (anchors) for (let a = 0; a < anchors.length; a++) if (anchors[a] === u.id) { anchors[a] = null; orphaned++; }
			steps.push({ do: 'remove', at: i });
		}
		receipts[k].units = units.length;
		return orphaned;
	};
	const sectionMove = (k: number, run: readonly SlideId[], target: SlideId, afterRun: readonly SlideId[] | null | undefined) => {
		if (afterRun === undefined) throw new Refused('INVALID', 'A section move needs `after`: a section, or null for the first section place.');
		const units = runNow(run);
		if (!units.length) throw new Refused('NOT_FOUND', 'An earlier op in this changeset deleted that section.');
		if (afterRun && afterRun[0] === target) throw new Refused('INVALID', 'A section cannot move after itself.');
		const moving = new Set(units);
		const rest = cur.filter((u) => !moving.has(u));
		const to = landing(rest, afterRun, 0);
		const want = [...rest.slice(0, to), ...units, ...rest.slice(to)];
		if (want.every((u, j) => u === cur[j])) throw new Refused('INVALID', 'The section is already there: nothing to move.');
		// One move per unit, each landing right after the one before it (the first, after the unit before the
		// landing place), so the writer lays the run out in order.
		for (let j = 0; j < units.length; j++) {
			const from = cur.indexOf(units[j]);
			cur.splice(from, 1);
			const prev = j ? units[j - 1] : to ? rest[to - 1] : null;
			const dest = prev ? cur.indexOf(prev) + 1 : 0;
			cur.splice(dest, 0, units[j]);
			if (dest !== from) steps.push({ do: 'move', from, to: dest });
		}
		receipts[k].units = units.length;
	};
	const sectionCopy = (k: number, run: readonly SlideId[], afterRun: readonly SlideId[] | null | undefined) => {
		const units = runNow(run);
		if (!units.length) throw new Refused('NOT_FOUND', 'An earlier op in this changeset deleted that section.');
		const to = landing(cur, afterRun, cur.indexOf(units[units.length - 1]) + 1);
		let prev: PlanUnit | null = to ? cur[to - 1] : null;
		for (let j = 0; j < units.length; j++) {
			const from = cur.indexOf(units[j]);
			const dest = prev ? cur.indexOf(prev) + 1 : 0;
			const id = mint();
			const copy: PlanUnit = { id, src: -1, text: textOf(units[j]), written: true };
			cur.splice(dest, 0, copy);
			if (j === 0) made.set(k, id);
			steps.push({ do: 'copy', from, at: dest });
			prev = copy;
		}
		receipts[k].units = units.length;
	};
	// A section op on its run; answers how many anchors it orphaned.
	const sectionOp = (k: number, { op, target, run, afterRun }: Resolved): number => {
		if (op.kind === 'section.delete') return sectionDelete(k, run as SlideId[]);
		if (op.kind === 'section.move') sectionMove(k, run as SlideId[], target as SlideId, afterRun);
		else if (op.kind === 'section.copy') sectionCopy(k, run as SlideId[], afterRun);
		else throw new Refused('INVALID', `Unknown op kind ${JSON.stringify(op.kind)}.`);
		return 0;
	};
	const paneSwap = (i: number) => {
		const was = paneUnit(i, host.swapPanes);
		paneWritten(i, host.swapPanes?.(was) ?? null, 'swap');
	};
	const paneReplace = (i: number, p: unknown, b: unknown) => {
		const was = paneUnit(i, host.replacePane);
		if (!Number.isInteger(p) || (p as number) < 0 || (p as number) > 1) throw new Refused('NOT_FOUND', `There is no pane ${String(p)}: a pane is 0 or 1.`);
		if (typeof b !== 'string') throw new Refused('INVALID', 'A body must be a string.');
		paneWritten(i, host.replacePane?.(was, p as number, b) ?? null, 'pane body');
	};
	for (let k = 0; k < resolved.length; k++) {
		const { op, target, after } = resolved[k];
		const before = anchors?.map((id) => (id === null ? -1 : cur.findIndex((u) => u.id === id)));
		let orphaned = 0;
		try {
			if (op.kind.startsWith('section.')) orphaned += sectionOp(k, resolved[k]);
			else switch (op.kind) {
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
				case 'pane.swap':
					paneSwap(at(target as SlideId));
					break;
				case 'pane.replace':
					paneReplace(at(target as SlideId), op.pane, op.body);
					break;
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

/**
 * THE EXACT TRANSITION (./apply.ts, spine §5): `ops` applied to `doc`, whole or not at all, with every id carried by
 * construction. `o.base` is the revision the ops were read at (required for a number or a fingerprint); `o.anchors` are
 * the units a host's positional marks sit on, and the result maps each to its id, or null when its unit was deleted. A
 * free function in its own entry (`@laticent/lente/apply`), so a host that only types never loads the planner (the
 * Studio's startup JavaScript).
 */
export function applyOps<S>(doc: Doc<S>, ops: readonly Op[], o: ApplyOptions<S> = {}): Applied<S> | Refusal {
	const self = docCore.of(doc);
	if (!self) throw new TypeError('applyOps takes a Doc that openDoc made.');
	const src = self.adapter.source;
	const w = o.writer ?? self.adapter.writer;
	const whole = (code: OpCode, reason: string, receipts: OpReceipt[]): Refusal => ({
		ok: false,
		code,
		reason,
		revision: self.revision,
		receipts: receipts.map((r) => ({ op: r.op, kind: r.kind, outcome: 'refused', code, reason, ...(r.target ? { target: r.target } : {}) })),
	});
	const plan = planOps(
		self,
		{
			bodyShape: (b) => {
				const r = src.open(b);
				const bom = b.charCodeAt(0) === 0xfeff ? 1 : 0;
				return { units: r.units.length, settings: (src.frontMatter?.(r.state, b) ?? '') !== '' || (src.bodyStart?.(r.state) ?? 0) > bom };
			},
			hidden: w?.hidden,
			setHidden: w?.setHidden,
			panes: w?.panes,
			swapPanes: w?.swapPanes,
			replacePane: w?.replacePane,
		},
		ops,
		o,
		() => docCore.mintId(self.session),
	);
	if (!plan.ok) return plan;
	if (!w) return whole('INVALID', 'This host has no writer: it cannot apply ops.', plan.receipts);
	const prev = { state: self.state, text: self.text, units: self.units };
	const ed = w.edit(prev);
	for (const s of plan.steps) {
		if (s.do === 'insert') ed.insert(s.at, s.body);
		else if (s.do === 'copy') ed.copy(s.from, s.at);
		else if (s.do === 'remove') ed.remove(s.at);
		else if (s.do === 'move') ed.move(s.from, s.to);
		else ed.replace(s.at, s.body);
	}
	const next = ed.text();
	// The new cut, through the typing path's incremental update. A move changes the text at its two ends only, but one
	// diff span would cover every slide between and re-read them all; fed as one deletion and one insertion, each update
	// re-reads its own end (a move past 500 slides went from about 7 ms to under 2). The ids typing guesses are dropped:
	// the plan gives every unit its id below.
	let cut: DocCore<S> = self;
	for (const e of localEdits(self.text, next)) cut = cut.advance(e.text, e.span, true).doc;
	const up = { state: cut.state };
	const spans: readonly UnitSpan[] = cut.units;
	// Settings first: an approval a changeset would mint is GATED, any other settings byte INVALID.
	const fmA = self.frontMatter();
	const fmB = src.frontMatter?.(up.state, next) ?? '';
	if (fmB !== fmA.text && !lensRegistryUnchanged(fmA.registry, parseLensRegistry(fmB))) return whole('GATED', 'The changeset would add or change a lens approval, which only a person approves.', plan.receipts);
	const headA = self.text.slice(0, src.bodyStart?.(self.state) ?? 0);
	if (fmB !== fmA.text || !next.startsWith(headA)) return whole('INVALID', 'The changeset would change the deck settings (front matter). Slide ops never write settings.', plan.receipts);
	// The result, checked: exactly the planned units, each with exactly its planned text.
	if (spans.length !== plan.units.length) return whole('INVALID', `The result would hold ${spans.length} slides where the ops make ${plan.units.length}: a body or a neighbor would read differently in place.`, plan.receipts);
	const units = new Array<DocUnit>(spans.length);
	for (let j = 0; j < spans.length; j++) {
		const p = plan.units[j];
		const s = spans[j];
		// An unwritten unit must hold its base unit's text: the same bytes (its fingerprint carries), or the same
		// normalized text; a written one, the text the op gave it.
		const raw = next.slice(s.from, s.end);
		const base = p.written ? '' : self.unitText(p.src);
		const carried = !p.written && raw === base;
		const same = carried || (p.written ? normalizeUnit(raw) === p.text : normalizeUnit(raw) === normalizeUnit(base));
		if (!same) return whole('INVALID', `Slide ${j + 1} would not read as the ops wrote it: a body or a neighbor would merge or split in place.`, plan.receipts);
		const old = carried ? self.units[p.src] : undefined;
		const u: DocUnit = old && old.from === s.from && old.end === s.end && old.start === s.start && old.parts === s.parts ? old : { id: p.id, from: s.from, start: s.start, end: s.end, parts: s.parts, opens: s.opens === true };
		if (old && u !== old) docCore.carry(old, u);
		units[j] = u;
	}
	const after = self.derive(next, up.state, units);
	// The change record reads only the run the ops changed: past the units that stand where they stood at each end.
	let lo = 0;
	while (lo < units.length && lo < self.units.length && !plan.units[lo].written && plan.units[lo].src === lo) lo++;
	let hiB = units.length;
	let hiA = self.units.length;
	while (hiB > lo && hiA > lo && !plan.units[hiB - 1].written && plan.units[hiB - 1].src === hiA - 1) {
		hiB--;
		hiA--;
	}
	const change = docCore.change(self, after, self.units.slice(lo, hiA), units.slice(lo, hiB), lo);
	const identity = (id: SlideId) => {
		const j = after.indexOf(id);
		return j < 0 ? undefined : { slide: id, fingerprint: after.fingerprint(j), number: j + 1 };
	};
	const receipts = plan.receipts.map((r) => {
		const out: OpReceipt = { ...r };
		const now = r.target && r.kind !== 'slide.delete' ? identity(r.target.slide) : undefined;
		if (now) out.after = now;
		const made = plan.made.get(r.op);
		if (made) out.made = identity(made);
		return out;
	});
	return { ok: true, doc: after, change, receipts, ...(plan.anchors ? { anchors: plan.anchors } : {}) };
}

/** The change from `a` to `b` as edits the typing path updates locally: one span, or, when `b` is `a` with one block
 *  moved across the changed run, the deletion at one end and the insertion at the other (each `text` the whole text
 *  after that edit). Probes a few places the run's head reappears; anything else is one span. */
function localEdits(a: string, b: string): { text: string; span: EditSpan }[] {
	const d = diffSpan(a, b);
	const A = a.slice(d.from, d.toA);
	const B = b.slice(d.from, d.toB);
	const PROBE = 64;
	if (A.length > 4 * PROBE && B.length > 4 * PROBE) {
		// Moved earlier: B is a block, then A without its tail.
		const head = A.slice(0, PROBE);
		for (let pos = B.indexOf(head, 1), n = 0; pos > 0 && n < 8; pos = B.indexOf(head, pos + 1), n++) {
			const k = B.length - pos;
			if (k < A.length && B.endsWith(A.slice(0, k)) && B.length - k === pos) {
				return [
					{ text: a.slice(0, d.from + k) + a.slice(d.toA), span: { from: d.from + k, toA: d.toA, toB: d.from + k } },
					{ text: b, span: { from: d.from, toA: d.from, toB: d.from + pos } },
				];
			}
		}
		// Moved later: B is A without its head, then a block.
		const lead = B.slice(0, PROBE);
		for (let j = A.indexOf(lead, 1), n = 0; j > 0 && n < 8; j = A.indexOf(lead, j + 1), n++) {
			const k = A.length - j;
			if (k < B.length && B.startsWith(A.slice(j))) {
				return [
					{ text: a.slice(0, d.from) + a.slice(d.from + j), span: { from: d.from, toA: d.from + j, toB: d.from } },
					{ text: b, span: { from: d.from + k, toA: d.from + k, toB: d.from + B.length } },
				];
			}
		}
	}
	return [{ text: b, span: d }];
}
