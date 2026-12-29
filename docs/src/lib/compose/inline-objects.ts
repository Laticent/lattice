// COMPOSE INLINE OBJECTS — the half of the pill editor that lives in the document.
//
// A pill (`{SHIPPED, c2}`), and later a spark or an avatar, is one ATOM node in the Compose document
// (`inline-object.ts`). Compose draws it as the slide draws it. A tap selects it and opens its editor;
// an arrow key steps over it; Backspace takes all of it. There is no caret inside it, so a touch
// keyboard has nothing to chase and the editor's position never goes stale: the open object is a
// position in plugin state, validated against the node that sits there.
//
// Design: engineering/decisions/2026-10-13-compose-inline-notation-editors.md (§12, the rework).
//   · THE SOURCE TEXT IS THE OBJECT. The node carries the code span's text verbatim and writes it
//     back byte for byte, so the deck source never changes because an object was drawn.
//   · ONE RULE keeps text and nodes in step (`normalizeObjects`): a code-marked run the engine's kernel
//     reads as an object is a node, and anything else is text. It runs when the kernels load, after a
//     resync, and as an author's edit moves away from a span they were typing. "Edit as text" is the
//     other direction, and the rule leaves a span alone while the selection touches it.
//   · EVERY KIND PLUGS IN THROUGH `OBJECT_KINDS`: how to read, draw and edit one source. A spark or an
//     avatar adds a kind and a panel; the node, the plugin, the host and the undo do not change.
//   · Everything a kind knows comes from the engine's own kernel
//     (lib/authoring/inline-editors.js → lib/plugins/pills/pills.inline.js), never a second parser
//     (HARD RULES #1, #7).

import { Mark, type Node as PMNode, type ResolvedPos } from 'prosemirror-model';
import { type Command, type EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { namedCall } from '../../../../lib/core/named-span.mjs';
import { sanitizeSlideHtml } from '../sanitize-slide-html.js';
import { deckSchema } from './deck-doc';
import { closeFiloGroup, isFiloHistory } from './filo-history';
import { isObjectSource } from './inline-object';
import { takePendingSelection } from './pending-selection';
import { type ObjectCss, PILL_SCOPE } from './pill-sheet';
import type { PluginKindEntry } from './plugin-kind-entries';

export type { PluginKindEntry };

import { classTokens } from './registers';

/** What the engine reads out of a pill (lib/plugins/pills/pills.inline.js `resolve`). */
export interface PillFields {
	value: string;
	shape: string;
	c: string | null;
	size: string | null;
	icon: string | null;
}

/** One change to a pill: an absent key leaves the axis alone, `null` returns it to the default. */
export interface PillEdit {
	label?: string;
	shape?: string | null;
	color?: string | null;
	size?: string | null;
	/** An icon name from the icons plugin, or null to take the icon off. */
	icon?: string | null;
}

/** What the engine reads out of a spark (lib/plugins/sparks/sparks.inline.js `read`). */
export interface SparkFields {
	/** The numbers as the author wrote them (`12 14 17`, `72/80`, `72%`). */
	dataText: string;
	data: { kind: 'series'; values: number[] } | { kind: 'ratio'; value: number; target: number; pct: boolean };
	type: string;
	size: string;
	c: string | null;
	fill: boolean;
	zero: boolean;
	markers: string[];
}

/** What the engine reads out of an avatar (lib/plugins/avatars/avatars.inline.js `read`), plus `written`: only what the author wrote. */
export interface AvatarFields {
	name: string;
	label: string;
	size: string;
	shape: string | null;
	frame: string | null;
	/** The tile color: written (`c3`) or picked from the name. */
	c: string;
	border: string | null;
	gender: string;
	/** Every trait with its value, written or picked by the name. */
	traits: Record<string, string>;
	/** The parameters the author wrote, by slot name (`color` is a number). */
	written: Record<string, string | number>;
}

/** One change to an avatar (`edit` in avatars.inline.js): a slot parameter to its new value, `null` for "what the name picks". */
export type AvatarEdit = Record<string, string | number | null>;

/** What the engine reads out of an icon (lib/plugins/icons/icons.inline.js `read`). */
export interface IconFields {
	name: string;
	c: string | null;
	size: string;
	frame: string | null;
	look: string | null;
	corners: string | null;
	label: string;
	/** The parameters the author wrote, by slot name (`color` is a number). */
	written: Record<string, string | number>;
}

/** One change to an icon (`edit` in icons.inline.js): a slot parameter to its new value, `null` for the default. */
export type IconEdit = Record<string, string | number | null>;

/** A slot schema as the kernels export it (`compileSlot`, @laticent/segno): the panel is drawn from it. */
export interface SlotSpec {
	readonly positional?: readonly { name: string; type: unknown }[];
	readonly params: Readonly<Record<string, { type: string; values?: readonly string[]; prefix?: string; max?: number; named?: boolean; word?: string; of?: unknown } | string>>;
}

/** One change to a spark (lib/plugins/sparks/sparks.inline.js `editSpark`): an absent key leaves the axis alone. */
export interface SparkEdit {
	/** The numbers as an array, or the data text (`72/80`, `72%`, `12 14 17`). */
	data?: string | number[];
	type?: string | null;
	size?: string | null;
	color?: string | null;
	end?: boolean;
	minmax?: boolean;
	fill?: boolean;
	zero?: boolean;
}

/** The kernels the editor reads, as lib/authoring/inline-editors.js exports them. */
export interface InlineKernels {
	/** The engine's CSS for these objects, which the build puts beside them (tools/build-playground.js). */
	readonly objectCss: ObjectCss;
	spark: {
		read(text: string): SparkFields | null;
		edit(text: string, edit: SparkEdit): string | null;
		element(doc: Document, text: string): HTMLElement | null;
		readonly TYPES: readonly string[];
		readonly SERIES_TYPES: readonly string[];
		readonly SIZES: readonly string[];
		readonly COLORS: readonly string[];
		readonly MARKERS: readonly string[];
		readonly MAX_POINTS: number;
	};
	avatar: {
		read(text: string): AvatarFields | null;
		edit(text: string, edit: AvatarEdit): string | null;
		/** The same DOM the slide gets, or null until the plugin's drawings are loaded. */
		element(doc: Document, text: string): HTMLElement | null;
		readonly SPEC: SlotSpec;
		readonly TRAIT_ORDER: readonly string[];
	};
	icon: {
		read(text: string): IconFields | null;
		edit(text: string, edit: IconEdit): string | null;
		/** The same DOM the slide gets, or null until the plugin's drawings are loaded. */
		element(doc: Document, text: string): HTMLElement | null;
		readonly SPEC: SlotSpec;
		/** The canonical icon for a name or alias, or null. */
		canonical(name: string): string | null;
	};
	/** The checks plugin's full form, `@check{…}`. Absent in a kernel set from before the checks plugin. */
	check?: {
		read(text: string): { marker: string; id: string; label: string; written: Record<string, unknown> } | null;
		edit(text: string, changes: PluginKindEdit): string | null;
		/** The same DOM the slide gets: the disc alone, or the pill holding it. */
		element(doc: Document, text: string): HTMLElement | null;
		readonly SPEC: SlotSpec;
	};
	/** The video plugin's record, `@video{…}` or `>{…}`. Absent in a kernel set from before the video panel. */
	video?: {
		read(text: string): { written: Record<string, unknown> } | null;
		edit(text: string, changes: PluginKindEdit): string | null;
		/** Why the slide will not draw this record, in the plugin's words, or null when it draws. */
		problem(text: string): string | null;
		/** The figure the slide draws, as the plugin's own markup, or null. `resolve` turns `poster=` into a URL this page can show. */
		figureHtml(text: string, resolve?: (poster: string) => string | null): string | null;
		readonly SPEC: SlotSpec;
	};
	pill: {
		read(text: string): PillFields | null;
		edit(text: string, edit: PillEdit): string | null;
		/** The same DOM the slide gets (`span.fey-pill[data-shape][data-c]`), or null when it cannot be drawn here. */
		element(doc: Document, text: string): HTMLElement | null;
		readonly SHAPES: readonly string[];
		readonly COLORS: readonly string[];
		readonly SIZES: readonly string[];
		/** A circle or diamond whose label is too long for it (the linter's `pill-shape-crowded`). */
		crowded(fields: PillFields): boolean;
	};
	/**
	 * An installed plugin's inline kind, read and written through the slot spec its manifest declares (lib/authoring/inline-editors.js
	 * `record`). Absent in a kernel set from before plugin kinds. `text` is the record, `{…}`, without the `@kind` lead.
	 */
	record?: {
		read(spec: SlotSpec, name: string, text: string): Record<string, unknown> | null;
		edit(spec: SlotSpec, name: string, text: string, changes: PluginKindEdit): string | null;
	};
	isLiteralFromSource(source: string): boolean;
	INLINE_CODE_LITERAL: string;
	/**
	 * Is this span a chart row's data record (`{4.2M, target=5.0M}`), which the chart reads itself and
	 * the pill pass leaves alone (lib/core/chart-rows.js `ownsRecordSpan`)? Absent in a kernel set from
	 * before the chart authoring model, which owns nothing.
	 */
	ownsChartRecord?(classTokens: readonly string[], text: string, place: ChartRecordPlace): boolean;
}

/** Where a span sits in its row, as `ownsRecordSpan` asks. */
export interface ChartRecordPlace {
	cell?: boolean;
	depth?: number;
	lastInRow: boolean;
	afterCode?: boolean;
	quoted?: boolean;
	firstList?: boolean;
	/** Is this the row's own lead (its first block), and the code spans in it, with this span's index among them. */
	lead?: boolean;
	leadSpans?: string[];
	at?: number;
	/** The code spans of each enclosing row's lead, outermost first. */
	ancestors?: string[][];
}

// ── The kinds ────────────────────────────────────────────────────────────────

/**
 * One kind of inline object. `read` is also the test of ownership: it returns null for a source the
 * kind does not own, so the registry needs no sigil table of its own.
 */
export interface ObjectKind<F = unknown, E = unknown> {
	readonly id: string;
	/** The fields the engine reads from `src`, or null when this kind does not own it. */
	read(src: string, kernels: InlineKernels): F | null;
	/** The object as the slide draws it, or null when it cannot be drawn here. */
	draw(doc: Document, src: string, kernels: InlineKernels): HTMLElement | null;
	/** The new source after `edit`, or null when nothing should be written. */
	edit(src: string, edit: E, kernels: InlineKernels): string | null;
	/** The accessible name of the object's button. */
	name(fields: F): string;
	/** Is the drawing in a plugin's data script that loads on demand (avatars, icons)? Then `draw` is null until it lands. */
	readonly needsData?: boolean;
}

export const pillKind: ObjectKind<PillFields, PillEdit> = {
	id: 'pill',
	read: (src, k) => k.pill.read(src),
	draw: (doc, src, k) => k.pill.element(doc, src),
	edit: (src, edit, k) => k.pill.edit(src, edit),
	name: (f) => `Edit pill ${f.value || 'icon'}`,
};

export const sparkKind: ObjectKind<SparkFields, SparkEdit> = {
	id: 'spark',
	read: (src, k) => k.spark.read(src),
	draw: (doc, src, k) => k.spark.element(doc, src),
	edit: (src, edit, k) => k.spark.edit(src, edit),
	name: (f) => `Edit spark, ${f.type}`,
};

export const avatarKind: ObjectKind<AvatarFields, AvatarEdit> = {
	id: 'avatar',
	read: (src, k) => k.avatar.read(src),
	draw: (doc, src, k) => k.avatar.element(doc, src),
	edit: (src, edit, k) => k.avatar.edit(src, edit),
	name: (f) => `Edit avatar ${f.name}`,
	needsData: true,
};

export const iconKind: ObjectKind<IconFields, IconEdit> = {
	id: 'icon',
	read: (src, k) => k.icon.read(src),
	draw: (doc, src, k) => k.icon.element(doc, src),
	edit: (src, edit, k) => k.icon.edit(src, edit),
	name: (f) => `Edit icon ${f.name.replace(/-/g, ' ')}`,
	needsData: true,
};

// ── Installed plugins' kinds ─────────────────────────────────────────────────

/** One change to a plugin kind's record: a parameter to its new value, `null` (or `false` for a flag) to remove the word. */
export type PluginKindEdit = Record<string, string | number | boolean | null>;

/** What the generic panel is handed: the kind, and the words the author wrote on this span. */
export interface PluginKindFields {
	readonly entry: PluginKindEntry;
	readonly written: Readonly<Record<string, unknown>>;
	/** A kind with no slot: its record between the braces, as written (`Launch, hot` for `@k{Launch, hot}`). The panel edits it as one line. */
	readonly record?: string;
	/** Why the slide will not draw the record (a video whose address no provider owns), or absent when it draws. */
	readonly problem?: string;
	/**
	 * The kind's strengths qualify its vocabulary words (`nimbus=40` is the nimbus finish's strength), so the panel shows one
	 * under the word the record picks. Set by a built-in kind that knows its spec has that shape; an installed plugin's never.
	 */
	readonly qualified?: boolean;
}

/** The edit a slot-less kind takes: the whole record between its braces. A kind with a slot has named parameters instead, so the key cannot collide. */
export const RECORD_EDIT = 'record';

/** The names the engine already owns (an in-tree kind and its alias): a zip plugin cannot take one, so a span with this name is never a plugin's. */
const IN_TREE_KINDS = new Set(['pill', 'spark', 'icon', 'avatar', 'check', 'video']);

let pluginKindProvider: () => readonly PluginKindEntry[] = () => [];

/** The Studio hands Compose the kinds its installed plugins declare. Read on every lookup, so an install or a removal shows at once. */
export function setPluginKindProvider(fn: () => readonly PluginKindEntry[]): void {
	pluginKindProvider = fn;
}

/** The installed kind a whole `@kind{…}` call names, and its record (braces kept). The door's own rule (`namedCall`), so Compose owns only spans the door would draw. */
function installedCall(src: string): { entry: PluginKindEntry; record: string } | null {
	const call = namedCall(src);
	if (!call || IN_TREE_KINDS.has(call.kind)) return null;
	const entry = pluginKindProvider().find((e) => e.name === call.kind);
	return entry ? { entry, record: call.record } : null;
}

/**
 * The generic kind: a `@kind{…}` span the host cannot draw (the plugin's code runs only in the preview's sandbox). A kind that
 * declares a slot is edited from it, parameter by parameter; a kind that declares none is edited as its record, one line of text
 * (2026-10-14-plugin-inline-door.md §4.5).
 */
export const pluginKind: ObjectKind<PluginKindFields, PluginKindEdit> = {
	id: 'plugin',
	read: (src, k) => {
		const c = installedCall(src);
		if (!c) return null;
		if (!c.entry.slot) return { entry: c.entry, written: {}, record: c.record.slice(1, -1) };
		const written = k.record?.read(c.entry.slot, `${c.entry.plugin}.inline.${c.entry.name}`, c.record);
		return written ? { entry: c.entry, written } : null;
	},
	// The plugin's code is not run here, so there is no drawing: the object shows its source, still one tappable thing.
	draw: () => null,
	edit: (src, edit, k) => {
		const c = installedCall(src);
		if (!c) return null;
		if (!c.entry.slot) {
			const body = edit[RECORD_EDIT];
			if (typeof body !== 'string' || Object.keys(edit).length !== 1) return null;
			// The new span must still be one whole call of this kind, or nothing is written (never a guess).
			const out = `@${c.entry.name}{${body.trim()}}`;
			return namedCall(out)?.kind === c.entry.name ? out : null;
		}
		const out = k.record?.edit(c.entry.slot, `${c.entry.plugin}.inline.${c.entry.name}`, c.record, edit);
		return out ? `@${c.entry.name}${out}` : null;
	},
	name: (f) => `Edit ${f.entry.title ?? f.entry.name}`,
};

/**
 * The check's full form, `@check{…}` (the embedded checks plugin). It is drawn as the slide draws it, and edited with the
 * generic panel, which builds its controls from the check's own slot: the six answers as chips, the label as text. So
 * its fields take the generic panel's shape, with the kernel's slot as the entry's.
 */
export const checkKind: ObjectKind<PluginKindFields, PluginKindEdit> = {
	id: 'check',
	read: (src, k) => {
		const c = k.check?.read(src);
		return c && k.check ? { entry: { plugin: 'checks', name: 'check', title: 'check', slot: k.check.SPEC }, written: c.written } : null;
	},
	draw: (doc, src, k) => k.check?.element(doc, src) ?? null,
	edit: (src, edit, k) => k.check?.edit(src, edit) ?? null,
	name: (f) => `Edit check ${String(f.written.answer ?? '')}${f.written.label ? `, ${String(f.written.label)}` : ''}`,
};

let posterResolver: (poster: string) => string | null = () => null;

/** The Studio hands Compose how to show a `poster=` (a Library photo, a sample, a data URL). Compose fetches nothing from the web. */
export function setPosterResolver(fn: (poster: string) => string | null): void {
	posterResolver = fn;
}

/**
 * The video plugin's record, `@video{…}` or its sigil `>{…}`. It is drawn as the slide draws it: the plugin's own figure, with
 * its frame, finish, tone, play badge and provider label, and the poster when it is a picture this page holds (a Library photo,
 * a sample); otherwise the stand-in a slide draws. The panel is the generic one, drawn from the record's slot.
 */
export const videoKind: ObjectKind<PluginKindFields, PluginKindEdit> = {
	id: 'video',
	read: (src, k) => {
		const v = k.video?.read(src);
		if (!v || !k.video) return null;
		const problem = k.video.problem(src);
		return { entry: { plugin: 'video', name: 'video', title: 'video', slot: k.video.SPEC }, written: v.written, qualified: true, ...(problem ? { problem } : {}) };
	},
	draw: (doc, src, k) => {
		const html = k.video?.figureHtml(src, (poster) => posterResolver(poster));
		if (!html) return null;
		// The plugin's own figure, through the slide sanitizer before it is parsed (HARD RULE #22), into a detached template.
		const tpl = doc.createElement('template');
		tpl.innerHTML = sanitizeSlideHtml(html);
		const fig = tpl.content.firstElementChild;
		if (!(fig instanceof HTMLElement)) return null;
		// In the editor a tap opens the panel: the poster's link goes nowhere and takes no focus, and loses what the
		// sanitizer gave it as a link (its new-tab rule and the address on hover).
		for (const a of fig.querySelectorAll('a')) {
			for (const name of ['href', 'target', 'rel', 'referrerpolicy', 'title']) a.removeAttribute(name);
			a.tabIndex = -1;
		}
		return fig;
	},
	edit: (src, edit, k) => k.video?.edit(src, edit) ?? null,
	name: (f) => `Edit video${f.written.title ? `, ${String(f.written.title)}` : ''}`,
};

/** Every SIGIL kind Compose can edit. A new one is one more entry here and one more panel in InlineObjectEditor.tsx.
 *  Three kinds are NOT here, because no sigil of this list opens them: `checkKind` (`@check{…}`), `videoKind` (`@video{…}` or `>{…}`)
 *  and `pluginKind` (any other `@name{…}`).
 *  `kindOf` asks them for a named span, so code that loops over this list alone does not see a check. */
export const OBJECT_KINDS: readonly ObjectKind[] = [pillKind as ObjectKind, sparkKind as ObjectKind, avatarKind as ObjectKind, iconKind as ObjectKind];

/** Which kind owns `src`, and the fields it reads. Null when none does (the span stays text). */
export function kindOf(src: string, kernels: InlineKernels): { kind: ObjectKind; fields: unknown } | null {
	if (!isObjectSource(src)) return null;
	// A video has two spellings, a name and a sigil, so it is asked before either branch below.
	const video = videoKind.read(src, kernels);
	if (video) return { kind: videoKind as ObjectKind, fields: video };
	// A named span belongs to a plugin's kind or to no one: the in-tree readers parse the sigil forms only.
	if (src.startsWith('@')) {
		const check = checkKind.read(src, kernels);
		if (check) return { kind: checkKind as ObjectKind, fields: check };
		const fields = pluginKind.read(src, kernels);
		return fields ? { kind: pluginKind as ObjectKind, fields } : null;
	}
	for (const kind of OBJECT_KINDS) {
		const fields = kind.read(src, kernels);
		if (fields) return { kind, fields };
	}
	return null;
}

const objectType = () => deckSchema.nodes.inline_object;

/** Can an editor be open on this node: an inline object, an image (image-objects.ts), or a math or raw-block atom (raw-objects.ts)? */
const openable = (node: PMNode | null | undefined): boolean =>
	Boolean(node && (node.type === objectType() || node.type === deckSchema.nodes.image || node.type === deckSchema.nodes.inline_math || node.type === deckSchema.nodes.raw_block));

/** What the open state remembers of an openable node: an object's or image's `src`, a math span's TeX, a raw block's text. */
const sourceOf = (node: PMNode | null | undefined): string | undefined => {
	const a = node?.attrs;
	const v = a?.src ?? a?.tex ?? a?.text;
	return typeof v === 'string' ? v : undefined;
};
const code = () => deckSchema.marks.code;

// ── Text → object ────────────────────────────────────────────────────────────

/** Is this inline node a code span in the deck source: an object, or text carrying the code mark? */
function isCodeish(node: PMNode | null | undefined): boolean {
	return Boolean(node && (node.type === objectType() || (node.isText && code().isInSet(node.marks))));
}

/**
 * Do two neighboring inline nodes WRITE as touching code spans? Both are code spans (one at least an
 * object) and no other mark opens or closes between them. Where one does (`**`{A}`**`{B}`: the closing
 * `**` sits between the backticks), they are already apart and need no space.
 */
export function touchesAsCode(a: PMNode, b: PMNode): boolean {
	if (!isCodeish(a) || !isCodeish(b)) return false;
	if (a.type !== objectType() && b.type !== objectType()) return false;
	const plain = (n: PMNode) => n.marks.filter((m) => m.type !== code());
	return Mark.sameSet(plain(a), plain(b));
}

/** Where a `<pos>` lies in `doc` as indexes of the slides it touches. */
function slidesTouching(doc: PMNode, ranges: readonly { from: number; to: number }[]): Set<number> {
	const out = new Set<number>();
	doc.forEach((slide, offset, index) => {
		const from = offset;
		const to = offset + slide.nodeSize;
		if (ranges.some((r) => r.from <= to && r.to >= from)) out.add(index);
	});
	return out;
}

/**
 * The slides a batch of transactions touched: where they changed the document, and where the selection
 * was and is. An edit-time pass looks only there, so it can never re-serialize a slide the author did
 * not touch (a slide that gets new nodes is re-serialized, not re-emitted from its cached bytes).
 */
function touchedSlides(trs: readonly Transaction[], oldState: EditorState, state: EditorState): Set<number> {
	let ranges: { from: number; to: number }[] = [{ from: oldState.selection.from, to: oldState.selection.to }];
	for (const tr of trs) {
		for (const map of tr.mapping.maps) {
			ranges = ranges.map((r) => ({ from: map.map(r.from, -1), to: map.map(r.to, 1) }));
			map.forEach((_a, _b, from, to) => {
				ranges.push({ from, to });
			});
		}
	}
	ranges.push({ from: state.selection.from, to: state.selection.to });
	return slidesTouching(state.doc, ranges);
}

export interface NormalizeOptions {
	/**
	 * Leave a span alone while the selection touches it (default). An edit-time pass wants that: the author
	 * is in the span, and typing at an edge extends the code mark. The silent passes (kernels loaded,
	 * deck resynced) do NOT: a fresh editor state has its selection at the start of the document, and a
	 * pill sitting there would stay text and then convert, unsilenced, on the first click.
	 */
	sparing?: boolean;
	/** Only these slides (by index). Default: every slide. */
	slides?: ReadonlySet<number>;
}

/**
 * Is this code-marked run a chart row's data record: the last thing in a list row's lead (or the whole of a
 * table cell) of a chart slide, with no code run right before it, outside a quote, in the slide's first list,
 * on a row that is data and not the detail of a valued row? Then the chart reads it and it stays a code span,
 * as the engine leaves it (`ownsRecordSpan`). The twin of the engine's token check, the runtime's DOM check
 * and lint's source check.
 */
function ownsRecord(doc: PMNode, from: number, index: number, node: PMNode, directives: string[], kernels: InlineKernels): boolean {
	if (!kernels.ownsChartRecord) return false;
	const codeMark = deckSchema.marks.code;
	// A span wrapped in emphasis or a link is not the row's last child in the engine's token stream.
	if (node.marks.length !== 1 || !codeMark.isInSet(node.marks)) return false;
	const $at = doc.resolve(from);
	const row = $at.parent;
	const cell = row.type.name === 'table_cell';
	const inItem = (row.type.name === 'paragraph' || row.type.name === 'heading') && $at.depth >= 2 && $at.node($at.depth - 1).type.name === 'list_item';
	if (!cell && !inItem) return false;
	const blank = (n: PMNode) => n.isText && !(n.text ?? '').trim(); // a comment is content, as the pill pass counts it
	let lastInRow = true;
	for (let i = index + 1; i < row.childCount; i++) if (!blank(row.child(i))) lastInRow = false;
	let prev = index - 1;
	while (prev >= 0 && blank(row.child(prev))) prev--;
	if (cell && prev >= 0) lastInRow = false; // the record is the whole cell
	let depth = 0;
	let quoted = false;
	const ancestors: string[][] = [];
	for (let d = 1; d <= $at.depth; d++) {
		const anc = $at.node(d);
		if (anc.type.name === 'blockquote') quoted = true;
		if (anc.type.name !== 'list_item') continue;
		depth++;
		// An enclosing item's lead spans: the code runs of its first paragraph or heading.
		if (d < $at.depth - 1) {
			const lead = anc.firstChild;
			ancestors.push(lead && (lead.type.name === 'paragraph' || lead.type.name === 'heading') ? codeSpans(lead) : []);
		}
	}
	// Only the slide's first list is the chart's (`spliceFirstList`): no list before this one in the slide.
	let firstList = true;
	if ($at.depth >= 2) {
		const slide = $at.node(1);
		const here = $at.index(1);
		// A list inside an earlier quote counts, as it does for the engine; a grid chart owns the first table only.
		const kind = cell ? /^table$/ : /_list$/;
		for (let i = 0; i < here; i++) {
			const child = slide.child(i);
			let found = kind.test(child.type.name);
			if (!found && child.type.name === 'blockquote') child.descendants((n) => { if (kind.test(n.type.name)) found = true; return !found; });
			if (found) firstList = false;
		}
	}
	// The row's lead is its item's first block; only there does a span count as the row's value or record.
	const item = inItem ? $at.node($at.depth - 1) : null;
	const isLead = Boolean(item && item.firstChild === row);
	const leadSpans = isLead ? codeSpans(row) : [];
	let at = -1;
	if (isLead) {
		let n = 0;
		row.forEach((child, _o, i) => {
			if (!isCodeish(child)) return;
			if (i === index) at = n;
			n++;
		});
	}
	return kernels.ownsChartRecord(classTokens(directives), node.text ?? '', {
		lead: cell ? undefined : isLead,
		leadSpans,
		at,
		cell,
		depth,
		lastInRow,
		quoted,
		firstList,
		ancestors,
		// An object already drawn from an earlier span (a pill) was code in the source, as it is for the engine.
		afterCode: prev >= 0 && (codeMark.isInSet(row.child(prev).marks) !== undefined || row.child(prev).type === objectType()),
	});
}

/** The source text of each code span in a block: a code-marked run, or a drawn object's `src`. */
function codeSpans(block: PMNode): string[] {
	const out: string[] = [];
	block.forEach((child) => {
		if (child.type === objectType()) out.push(String(child.attrs.src ?? ''));
		else if (child.isText && code().isInSet(child.marks)) out.push(child.text ?? '');
	});
	return out;
}

/**
 * The transaction that turns every code span the engine reads as an object into a node, and keeps
 * two code spans from touching, or null when there is nothing to do. A span is skipped when:
 *   · the selection touches it and `sparing` is on (see NormalizeOptions);
 *   · its slide is locked (edited in Markdown; the structural guard would refuse, and a locked
 *     slide must keep its node identity so `emitDeck` re-emits its `raw` bytes);
 *   · the deck or the slide turned the inline grammar off (`inline-code: literal`);
 *   · it is not one whole code-marked run (two spans that merged into one run stay text).
 * Other marks (bold, italic) stay on the node, so `**`{X}`**` round-trips.
 *
 * KEEPING SPANS APART. Two code spans cannot touch in Markdown: `` `{A}``{B}` `` is ONE span, so an
 * object beside another object (or beside code text) would be written as one span and both would stop
 * being pills on the next load. Reached by inserting a pill after one, or by deleting the text between
 * two. A single space goes between them (carrying the object's own marks), and `serializeInlineObject`
 * does the same as a last resort.
 */
export function normalizeObjects(state: EditorState, kernels: InlineKernels, deckLiteral: boolean, opts: NormalizeOptions = {}): Transaction | null {
	const sparing = opts.sparing ?? true;
	const codeMark = code();
	const type = objectType();
	const sel = state.selection;
	const found: { from: number; to: number; src: string; marks: readonly Mark[] }[] = [];
	// Objects in a place the engine draws no pills (the deck or the slide is `inline-code: literal`), which
	// a paste can bring in from another deck: they go back to the code span they are.
	const strays: { from: number; to: number; src: string; marks: readonly Mark[] }[] = [];
	state.doc.forEach((slide, offset, index) => {
		if (slide.type.name !== 'slide' || slide.attrs.locked) return;
		if (opts.slides && !opts.slides.has(index)) return;
		const literal = deckLiteral || ((slide.attrs.directives as string[]) || []).some((d) => d.includes(kernels.INLINE_CODE_LITERAL));
		slide.descendants((node, pos, _parent, at) => {
			const from = offset + 1 + pos;
			if (literal) {
				if (node.type === type) strays.push({ from, to: from + 1, src: node.attrs.src as string, marks: node.marks });
				return;
			}
			if (!node.isText || !node.text || !codeMark.isInSet(node.marks)) return;
			// The sigil first: the cheapest reject, before the kernel is asked anything.
			const c = node.text.charCodeAt(0);
			if (c !== 0x7b && c !== 0x7e && c !== 0x21 && c !== 0x5e && c !== 0x40 && c !== 0x3e) return;
			const to = from + node.nodeSize;
			if (sparing && sel.from <= to && sel.to >= from) return;
			if (!kindOf(node.text, kernels)) return;
			if (ownsRecord(state.doc, from, at, node, slide.attrs.directives as string[], kernels)) return;
			found.push({ from, to, src: node.text, marks: node.marks.filter((m) => m.type !== codeMark) });
		});
	});
	const tr = state.tr;
	// Back to front, so each replacement leaves the positions of the ones before it alone.
	const edits = [
		...found.map((f) => ({ ...f, make: () => type.create({ src: f.src }, null, f.marks) })),
		...strays.map((f) => ({ ...f, make: () => deckSchema.text(f.src, codeMark.create().addToSet([...f.marks])) })),
	].sort((a, b) => b.from - a.from);
	for (const e of edits) tr.replaceWith(e.from, e.to, e.make());
	// Then keep code spans apart, on the document as it now stands, back to front for the same reason.
	const gaps: { pos: number; marks: readonly Mark[] }[] = [];
	tr.doc.forEach((slide, offset, index) => {
		if (slide.type.name !== 'slide' || slide.attrs.locked || (opts.slides && !opts.slides.has(index))) return;
		slide.descendants((block, pos) => {
			if (!block.isTextblock) return;
			let at = offset + 1 + pos + 1;
			let prev: PMNode | null = null;
			block.forEach((child) => {
				if (prev && touchesAsCode(prev, child)) gaps.push({ pos: at, marks: child.marks.filter((m) => m.type !== codeMark) });
				at += child.nodeSize;
				prev = child;
			});
			return false;
		});
	});
	// The caret keeps its place BEFORE a space put in at it. A step mapping moves a cursor past an insertion
	// at its position, so typing code just before a pill (where the space has to go) would carry the caret
	// out of the code span and every later keystroke would land outside it.
	const before = tr.selection;
	const stepsBefore = tr.steps.length;
	for (let i = gaps.length - 1; i >= 0; i--) tr.insert(gaps[i].pos, deckSchema.text(' ', gaps[i].marks));
	if (gaps.length && before instanceof TextSelection) {
		const m = tr.mapping.slice(stepsBefore);
		tr.setSelection(TextSelection.create(tr.doc, m.map(before.anchor, -1), m.map(before.head, -1)));
	}
	return tr.docChanged ? tr : null;
}

// ── The open editor ──────────────────────────────────────────────────────────
//
// The object being edited is a POSITION in plugin state, mapped through every transaction and
// checked against the node that sits there. It closes when that node is gone or is not the one it
// was, and when the selection leaves it. Held anywhere else (React state, a ref) a position goes
// stale the moment the author types earlier on the line.

export interface OpenObject {
	pos: number;
	/** The source as the document has it now (it changes with every edit the editor makes). */
	src: string;
	/** An image's alt text as the document has it now. An alt-only edit leaves `src` alone, and the editor must still redraw. */
	alt?: string | null;
	/** A new number per open, so a tap on a different object remounts the editor on it. */
	id: number;
}

interface ObjectsState {
	open: OpenObject | null;
	nextId: number;
	/**
	 * Was the document's last change an undo or a redo? While it was, the edit-time pass stays out: a pass
	 * after an undo is a NEW edit in the history, and it would clear the redo stack on a plain click.
	 * The next change the author makes themselves clears the flag.
	 */
	afterHistory: boolean;
}

type ObjectsMeta = { open: number } | { close: true } | { edited: true } | { silent: true };

export const objectsKey = new PluginKey<ObjectsState>('inlineObjects');

/** The object the editor is open on, as the document stands now. */
export function openObject(state: EditorState): OpenObject | null {
	return objectsKey.getState(state)?.open ?? null;
}

/** Select the object at `pos` and open its editor. */
export function openObjectEditor(view: EditorView, pos: number): boolean {
	if (!openable(view.state.doc.nodeAt(pos))) return false;
	view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).setMeta(objectsKey, { open: pos } satisfies ObjectsMeta));
	return true;
}

export function closeObjectEditor(view: EditorView): void {
	if (openObject(view.state)) view.dispatch(view.state.tr.setMeta(objectsKey, { close: true } satisfies ObjectsMeta));
}

/**
 * Close the editor and put the caret just after the object. A selected node stays selected, and the
 * next keystroke would replace it, so "Done" must move the selection off it, not just hide the panel.
 */
export function leaveObject(view: EditorView): void {
	const open = openObject(view.state);
	if (!open) return;
	const at = Math.min(open.pos + 1, view.state.doc.content.size);
	view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at), 1)).setMeta(objectsKey, { close: true } satisfies ObjectsMeta));
}

/** Was this transaction one of the silent passes (kernels loaded, deck resynced)? Those change how a slide is represented, not what it says. */
export function isSilentPass(tr: Transaction): boolean {
	return Boolean((tr.getMeta(objectsKey) as { silent?: boolean } | undefined)?.silent);
}

/**
 * Turn every eligible code span into an object, outside the author's history and without emitting
 * (the caller re-points its emit baseline at the new slide nodes). Returns whether anything changed.
 */
export function normalizeDeck(view: EditorView, kernels: InlineKernels, deckLiteral: boolean): boolean {
	// Run when the kernels load or a deck is resynced, never from a key: read a caret move ProseMirror has not taken in
	// yet, or the pass writes the old caret back over it (pending-selection.ts).
	takePendingSelection(view);
	const tr = normalizeObjects(view.state, kernels, deckLiteral, { sparing: false });
	if (!tr) return false;
	view.dispatch(tr.setMeta('addToHistory', false).setMeta(objectsKey, { silent: true } satisfies ObjectsMeta));
	return true;
}

// ── The writes ───────────────────────────────────────────────────────────────

/**
 * Apply `edit` to the object at `pos`. Returns whether something was written or the object already
 * said that. False means nothing was written: the node is gone, the kernel declined (it would rather
 * leave a source alone than guess), or the structural guard refused the transaction.
 */
export function editObject(view: EditorView, pos: number, edit: unknown, kernels: InlineKernels, expect?: string): boolean {
	const node = view.state.doc.nodeAt(pos);
	if (node?.type !== objectType()) return false;
	const src = node.attrs.src as string;
	// The object the editor is open on, by its source: a pick never lands on a neighbor (#3150-p1).
	if (expect !== undefined && src !== expect) return false;
	const owner = kindOf(src, kernels);
	if (!owner) return false;
	const out = owner.kind.edit(src, edit, kernels);
	if (out === null || !isObjectSource(out) || !kindOf(out, kernels)) return false;
	if (out === src) return true;
	// A pick is its own undo step: close the open history group first, so it never joins the typing before it.
	view.dispatch(closeFiloGroup(view.state.tr));
	const tr = view.state.tr.replaceWith(pos, pos + 1, objectType().create({ src: out }, null, node.marks));
	// A replaced node is a deleted one to the selection's mapping, so say where the selection is.
	tr.setSelection(NodeSelection.create(tr.doc, pos)).setMeta(objectsKey, { edited: true } satisfies ObjectsMeta);
	view.dispatch(tr);
	// A locked slide's guard hands the unchanged state back; say so rather than report a write.
	return view.state.doc.nodeAt(pos)?.attrs.src === out;
}

/** "Edit as text": turn the object back into its code span and select what is between the braces. */
export function editObjectAsText(view: EditorView, pos: number): boolean {
	const node = view.state.doc.nodeAt(pos);
	if (node?.type !== objectType()) return false;
	const src = node.attrs.src as string;
	const tr = view.state.tr.replaceWith(pos, pos + 1, deckSchema.text(src, code().create().addToSet(node.marks)));
	const inner = pos + src.indexOf('{') + 1;
	tr.setSelection(TextSelection.create(tr.doc, inner, pos + src.length - 1)).setMeta(objectsKey, { close: true } satisfies ObjectsMeta);
	view.dispatch(tr.scrollIntoView());
	view.focus();
	return view.state.doc.nodeAt(pos)?.type !== objectType();
}

/** A noun with its indefinite article, by its first letter: "a pill", "an avatar", "an icon". */
export function aOrAn(noun: string): string {
	return `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
}

/**
 * Why the "+ Pill" door cannot insert here, in words the author can use, or null when it can. Declines in
 * a fenced block, across blocks, inside the author's own code span (the new object would split it), in a
 * locked slide, and where the engine draws no pills (`inline-code: literal`, deck or slide), where an
 * object would be drawn here as a pill the slide does not draw.
 */
export function insertBlocker(state: EditorState, kernels: InlineKernels | null, deckLiteral: boolean, noun = 'pill'): string | null {
	if (!kernels) return `The ${noun} editor is still loading.`;
	const { $from, $to, empty } = state.selection;
	if ($from.node(1)?.attrs.locked) return `This slide is edited in Source, so ${noun}s cannot be added here.`;
	if (deckLiteral || (($from.node(1)?.attrs.directives as string[]) || []).some((d) => d.includes(kernels.INLINE_CODE_LITERAL))) return `${noun[0].toUpperCase()}${noun.slice(1)}s are turned off here (inline-code: literal).`;
	if (!$from.parent.inlineContent || $from.parent.type.spec.code || !$from.sameParent($to) || !$from.parent.canReplaceWith($from.index(), $to.index(), objectType())) return `Put the cursor in plain text on one line to insert ${aOrAn(noun)}.`;
	// Inside the author's own code span the new object would split it in two.
	const before = $from.nodeBefore;
	const after = $to.nodeAfter;
	if (empty && before?.isText && after?.isText && isCodeish(before) && isCodeish(after)) return `The cursor is inside a code span. Move it outside to insert ${aOrAn(noun)}.`;
	// A selection that reaches into the author's code span would split it too, at either end.
	for (const $p of [$from, $to]) {
		if (!empty && $p.nodeBefore?.isText && $p.nodeAfter?.isText && isCodeish($p.nodeBefore) && isCodeish($p.nodeAfter)) return `The selection ends inside a code span. Move it outside to insert ${aOrAn(noun)}.`;
	}
	if (!empty && $from.nodeBefore?.isText && $from.nodeAfter?.isText && isCodeish($from.nodeAfter) && $from.nodeAfter === $to.nodeAfter) return `The selection is inside a code span. Move it outside to insert ${aOrAn(noun)}.`;
	return null;
}

/** How each kind goes in at the caret: its noun for the messages, whether it follows the caret's word, and its sample. */
export interface InsertPlan {
	noun: string;
	/** A pill is flush with its text. The rest sit beside words, so they follow the word the caret is in and are set off by a space. */
	afterWord: boolean;
	/** The source to insert; `label` is a short plain selection the author made, when there is one the kind can use. Null refuses. */
	sample(kernels: InlineKernels, label: string | null): string | null;
}

export type InsertKind = 'pill' | 'spark' | 'avatar' | 'icon' | 'check';

const INSERT_PLANS: Record<InsertKind, InsertPlan> = {
	pill: { noun: 'pill', afterWord: false, sample: (k, label) => k.pill.edit('{X}', { label: label ?? 'Status' }) },
	spark: { noun: 'spark', afterWord: true, sample: () => SPARK_SAMPLE },
	// A selected word is the person's name ("make this an avatar"); with nothing selected the sample name draws a face to start from.
	avatar: { noun: 'avatar', afterWord: false, sample: (k, label) => k.avatar.edit('!{X}', { name: label ?? AVATAR_NAME }) },
	icon: { noun: 'icon', afterWord: true, sample: (k) => (k.icon.read(ICON_SAMPLE) ? ICON_SAMPLE : null) },
	// A selected word is the check's label ("mark this as passed"); with nothing selected it is the bare answer.
	check: { noun: 'check', afterWord: false, sample: (k, label) => (k.check?.read(CHECK_SAMPLE) ? ((label && k.check.edit(CHECK_SAMPLE, { label })) || CHECK_SAMPLE) : null) },
};

/** Is this an inline kind Insert can start from a sample of its own? A plugin's `insert` entry for any other kind is not shown. */
export const isInsertKind = (kind: string): kind is InsertKind => Object.hasOwn(INSERT_PLANS, kind);

/** What "Insert → Check" writes: the first answer, which the panel then changes. */
export const CHECK_SAMPLE = '@check{pass}';

/** The inline kinds the Studio's installed plugins declare, as Insert lists them. */
export const installedPluginKinds = (): readonly PluginKindEntry[] => pluginKindProvider();

/**
 * A starting record for an installed plugin's kind, built from its slot: each positional value gets a first value of its type
 * (a text gets the kind's title, a choice its first word, a number 1). Null when a positional is of a type with no obvious
 * first value, or when the result does not read back as the kind: Insert then says it cannot start one.
 */
export function pluginStarter(entry: PluginKindEntry, kernels: InlineKernels): string | null {
	// A kind with no slot starts empty: its panel opens on the record, and the author types it.
	if (!entry.slot) return pluginKind.read(`@${entry.name}{}`, kernels) ? `@${entry.name}{}` : null;
	const values: string[] = [];
	for (const p of entry.slot.positional ?? []) {
		const t = (typeof p.type === 'string' ? { type: p.type } : p.type) as { type?: string; values?: readonly string[] } | null;
		if (t?.type === 'text') values.push((entry.title ?? entry.name).replace(/[{},\n]/g, ' ').trim() || 'Label');
		else if (t?.type === 'oneOf' && t.values?.length) values.push(t.values[0]);
		else if (t?.type === 'number') values.push('1');
		else return null;
	}
	const src = `@${entry.name}{${values.join(', ')}}`;
	return pluginKind.read(src, kernels) ? src : null;
}

/** The plan Insert uses for an installed plugin's kind. */
export function pluginInsertPlan(entry: PluginKindEntry): InsertPlan {
	return { noun: (entry.title ?? entry.name).toLowerCase(), afterWord: false, sample: (k) => pluginStarter(entry, k) };
}

/**
 * The "+ Pill", "+ Spark", "+ Avatar" and "+ Icon" doors: put a new object at the caret and open its
 * editor on it. For a pill and an avatar, a selected word becomes the label or the name (a short, plain
 * selection only), so "make this a pill" is one tap. `insertBlocker` says when it declines. At a code
 * span's edge, or beside another object, a space keeps the two code spans apart (`{A}``{B}` is one span
 * in Markdown).
 */
export function insertObject(getKernels: () => InlineKernels | null, opts: { sample?: string; getDeckLiteral?: () => boolean; kind?: InsertKind; plan?: InsertPlan } = {}): Command {
	return (state, dispatch) => {
		const kernels = getKernels();
		const plan = opts.plan ?? INSERT_PLANS[opts.kind ?? 'pill'];
		if (insertBlocker(state, kernels, opts.getDeckLiteral?.() ?? false, plan.noun) || !kernels) return false;
		const { empty } = state.selection;
		let { from, to } = state.selection;
		// What the selection reads as. A line break reads as one and any other leaf as U+FFFC (the object replacement
		// character), so a selection over either is never a label; one that holds a code span or another object is not one
		// either (the label would swallow it).
		const raw = empty ? '' : state.doc.textBetween(from, to, ' ', (n) => (n.type.name === 'hard_break' ? '\n' : '\uFFFC'));
		let holdsCode = false;
		if (!empty)
			state.doc.nodesBetween(from, to, (n) => {
				if (n.type === objectType() || (n.isText && isCodeish(n))) holdsCode = true;
			});
		const picked = raw.trim();
		const label = picked && !holdsCode && picked.length <= 40 && !/[\n\uFFFC]/.test(picked) ? picked : null;
		// A label replaces the words only: a space the selection took with it (a double-click on Windows does) stays in the text.
		// The selection is one run of text here, so its characters and its positions line up.
		const usesLabel = plan === INSERT_PLANS.pill || plan === INSERT_PLANS.avatar || plan === INSERT_PLANS.check;
		if (label && usesLabel) {
			from += raw.length - raw.trimStart().length;
			to -= raw.length - raw.trimEnd().length;
		}
		const $from = state.doc.resolve(from);
		const $to = state.doc.resolve(to);
		// An icon and a spark have no use for a selected word, so it is left where it is.
		const src = plan.sample(kernels, usesLabel ? (label ?? (opts.sample ?? null)) : null);
		if (!src || !isObjectSource(src) || !kindOf(src, kernels)) return false;
		if (dispatch) {
			const node = objectType().create({ src });
			// No kind deletes a selection it cannot use as the name or label (long, over a line break, holding code, or a kind that
			// takes none): it goes in after it, as a spark does.
			const keepSelection = !plan.afterWord && !empty && !(usesLabel && label);
			// A spark and an icon go after the word the caret is in, never through it; so does an object after a kept selection that
			// ends inside a word. A selection that ends in a space has already reached the end of its word.
			const toWordEnd = (plan.afterWord || keepSelection) && !(!empty && /\s$/.test(raw));
			const rest = toWordEnd ? restOfWord($to) : 0;
			const at0 = plan.afterWord || keepSelection ? $to.pos + rest : from;
			const end0 = plan.afterWord || keepSelection ? at0 : to;
			const $at = plan.afterWord || keepSelection ? state.doc.resolve(at0) : $from;
			const before = $at.nodeBefore;
			const after = plan.afterWord || keepSelection ? $at.nodeAfter : $to.nodeAfter;
			const needsGap = (plan.afterWord || keepSelection) && Boolean(before?.isText && before.text && !/\s$/.test(before.text) && !isCodeish(before));
			const lead = needsGap || Boolean(before && touchesAsCode(before, node));
			// After a kept selection the object is set off from the next word too.
			const trailGap = keepSelection && Boolean(after?.isText && !isCodeish(after) && /^\S/.test(after.text ?? ''));
			const trail = trailGap || Boolean(after && touchesAsCode(node, after));
			const space = () => deckSchema.text(' ');
			const tr = state.tr.replaceWith(at0, end0, [...(lead ? [space()] : []), node, ...(trail ? [space()] : [])]);
			const at = at0 + (lead ? 1 : 0);
			tr.setSelection(NodeSelection.create(tr.doc, at)).setMeta(objectsKey, { open: at } satisfies ObjectsMeta);
			dispatch(tr.scrollIntoView());
		}
		return true;
	};
}

/** How many characters of the word at `$pos` follow it, across text nodes in other marks (`**bold**er`), up to a space, a code span or an object. */
function restOfWord($pos: ResolvedPos): number {
	const parent = $pos.parent;
	const offset = $pos.parentOffset;
	let n = 0;
	let start = 0;
	for (let i = 0; i < parent.childCount; i++) {
		const child = parent.child(i);
		const end = start + child.nodeSize;
		if (end > offset) {
			if (!child.isText || isCodeish(child)) break;
			const text = (child.text ?? '').slice(Math.max(0, offset - start));
			const run = /^\S*/.exec(text)?.[0].length ?? 0;
			n += run;
			if (run < text.length) break;
		}
		start = end;
	}
	return n;
}

/** What "+ Spark" inserts: a short rising line, readable on a slide the moment it lands. */
export const SPARK_SAMPLE = '~{12 14 13 17 21}';

/** What "+ Avatar" draws when nothing is selected, and what "+ Icon" starts from. */
export const AVATAR_NAME = 'Alex Rivera';
export const ICON_SAMPLE = '^{star}';

// ── What Compose shows ───────────────────────────────────────────────────────

/** The live node views, so a change in what can be drawn (the pill sheet becoming ready) repaints them all. */
const liveViews = new Set<ObjectView>();

const repaintListeners = new Set<() => void>();

/** Run `fn` after every repaint (a panel that draws an object itself redraws with it). Returns the way to stop. */
export function onObjectsRepaint(fn: () => void): () => void {
	repaintListeners.add(fn);
	return () => repaintListeners.delete(fn);
}

const drawnListeners = new Set<() => void>();
let drawnFrame = 0;

/** Run `fn` once per frame in which a new object view was drawn (a pill appearing as the kernels load, or one typed).
 *  Separate from `onObjectsRepaint`, whose listeners redraw panels: a new view must not redraw them. */
export function onObjectsDrawn(fn: () => void): () => void {
	drawnListeners.add(fn);
	return () => drawnListeners.delete(fn);
}

function noteDrawn(): void {
	if (drawnFrame || !drawnListeners.size || typeof requestAnimationFrame === 'undefined') return;
	drawnFrame = requestAnimationFrame(() => {
		drawnFrame = 0;
		for (const fn of drawnListeners) fn();
	});
}

/** Repaint every object (the pill sheet became ready, or changed, or a plugin's drawings arrived). */
export function repaintObjects(): void {
	for (const v of liveViews) v.paint();
	for (const fn of repaintListeners) fn();
}

export interface ObjectViewDeps {
	getKernels: () => InlineKernels | null;
	/** Is the pill sheet ready, so an object can be drawn as the slide draws it? */
	isRendered: () => boolean;
	/**
	 * Fetch the drawings of a kind that keeps them in a plugin data script (`needsData`), then call `repaintObjects`.
	 * Called with the object's source when it could not be drawn for want of the data; it is the caller's to call once.
	 */
	ensureData?: (src: string) => void;
}

/**
 * An object's drawing inside the ancestry the engine's rules expect. The engine writes every pill, spark,
 * avatar and icon rule under `article.feybon > section …`, so the drawing needs that ancestry to be styled.
 * The two wrappers are `display: contents`: they add no box, and the engine's own rules for `article` and
 * `section` are not in the pill sheet, so they add no look. The caller puts the result inside a `.cs-pill-scope`.
 */
export function inSlideScope(drawn: HTMLElement): HTMLElement {
	const article = document.createElement('article');
	article.className = 'feybon';
	article.style.display = 'contents';
	const section = document.createElement('section');
	// `icon-svg`, the engine's own switch (icons.styles.css, "One switch"): an icon draws its <svg>, not its Feybon Icons
	// glyph. The Studio page does not load that font, so the glyph's private-use character fell back to a text face and every
	// icon in Compose read as a stray letter ("ā" for database) while the preview drew it right (Compose sweep, 2026-12-07).
	// An export on a machine without the font takes the same switch (lib/fonts/icon-fallback.js).
	section.className = 'icon-svg';
	section.style.display = 'contents';
	section.append(drawn);
	article.append(section);
	return article;
}

/** The width a slide is drawn at: a media figure's widths (`cqi`) and its badge and caption (`rem`) are sized against it. */
const SLIDE_W = 1280;

/**
 * A media figure (a video) on a stage as wide as a slide, scaled into a box. The figure's widths are a share of the slide
 * and its badge and words are in `rem`, so drawn at the page's own size they came out far larger than the slide draws them
 * (the owner's iPhone, 2026-12-09). On the stage every part keeps the slide's proportions. The stage is scaled with a
 * transform, never `zoom`: WebKit's `zoom` compounds on the stage's `cqi` widths and drew the figure a sixth of its size.
 * A transform does not move layout, so `fitStage` sizes the box from the stage's layout size (`offsetHeight`), which a
 * transform leaves alone on every engine.
 */
export function mediaStage(drawn: HTMLElement): HTMLElement {
	const box = document.createElement('div');
	box.className = 'cs-media-box';
	box.style.position = 'relative';
	box.style.overflow = 'hidden';
	const stage = document.createElement('div');
	stage.className = 'cs-media-stage';
	stage.style.inlineSize = `${SLIDE_W}px`;
	stage.style.containerType = 'inline-size';
	stage.style.position = 'absolute';
	stage.style.insetBlockStart = '0';
	stage.style.insetInlineStart = '0';
	stage.style.transformOrigin = '0 0';
	stage.append(drawn);
	box.append(stage);
	return box;
}

/**
 * Scale a `mediaStage` box's stage by `scale`, shifted `dx` px from the box's start, in a box `width` wide and as tall as the
 * scaled stage. The
 * stage's layout height is read, not its drawn one, so the box is right on every engine.
 */
export function fitStage(box: HTMLElement, width: number, scale: number, dx = 0): void {
	const stage = box.firstElementChild as HTMLElement | null;
	if (!stage) return;
	stage.style.transform = `translateX(${dx}px) scale(${scale})`;
	// The stage is out of flow, so the box takes both sizes from here: nothing inside it gives it one.
	box.style.inlineSize = `${width}px`;
	box.style.blockSize = `${Math.ceil(stage.offsetHeight * scale)}px`;
}

/** The figure's layout size on its stage (unscaled), or null before it is laid out. */
export function figureSize(box: HTMLElement): { w: number; h: number } | null {
	const fig = box.querySelector('.fey-media') as HTMLElement | null;
	return fig && fig.offsetWidth > 0 ? { w: fig.offsetWidth, h: fig.offsetHeight } : null;
}

/** Is `el` a media figure, which is drawn on a stage (`mediaStage`)? */
export const isMediaFigure = (el: Element): boolean => el.classList.contains('fey-media');

/** The zoom that draws a slide as wide as `width`. */
export const slideScale = (width: number): number => width / SLIDE_W;

/**
 * The node view: the object drawn as the slide draws it, inside one button. A tap selects the node
 * and opens its editor. Until the pill sheet is ready the button shows the source text, so the
 * object is still there to tap.
 */
class ObjectView implements NodeView {
	dom: HTMLElement;
	private btn: HTMLButtonElement;
	private node: PMNode;

	constructor(
		node: PMNode,
		private view: EditorView,
		private getPos: () => number | undefined,
		private deps: ObjectViewDeps,
	) {
		this.node = node;
		this.dom = document.createElement('span');
		this.dom.contentEditable = 'false';
		this.btn = document.createElement('button');
		this.btn.type = 'button';
		this.btn.className = 'cs-npill-btn';
		// A press on the button must not move the editor's caret or raise a touch keyboard: the
		// selection becomes the node, in the click below.
		this.btn.addEventListener('mousedown', (e) => e.preventDefault());
		this.btn.addEventListener('click', (e) => {
			e.preventDefault();
			const pos = this.getPos();
			if (typeof pos === 'number') openObjectEditor(this.view, pos);
		});
		this.dom.append(this.btn);
		liveViews.add(this);
		this.paint();
		noteDrawn();
	}

	/** Keeps a media figure's stage as wide as the editor's text, as the window or the pane changes width. */
	private resize: ResizeObserver | null = null;
	private stage: HTMLElement | null = null;

	/** The width text runs in: the block that holds the video (its paragraph), so a stage never pushes the column sideways. */
	private columnWidth(): number {
		const block = this.dom.parentElement;
		const w = block?.clientWidth || this.view.dom.clientWidth;
		return w > 0 ? w : SLIDE_W / 2;
	}

	private refit(): void {
		if (!this.stage?.isConnected) return;
		const w = this.columnWidth();
		fitStage(this.stage, w, slideScale(w));
	}

	paint(): void {
		const src = this.node.attrs.src as string;
		const kernels = this.deps.getKernels();
		const owner = kernels ? kindOf(src, kernels) : null;
		this.btn.replaceChildren();
		this.stage = null;
		this.btn.setAttribute('aria-label', owner ? owner.kind.name(owner.fields) : 'Edit inline object');
		this.btn.title = 'Edit this one';
		this.dom.className = 'cs-npill';
		const real = kernels && owner && this.deps.isRendered() ? owner.kind.draw(document, src, kernels) : null;
		// A drawing that is in a data script (an avatar's faces, an icon's shapes) is fetched when first wanted.
		if (!real && owner?.kind.needsData && this.deps.isRendered()) this.deps.ensureData?.(src);
		if (!real) {
			// Not drawable yet (or here): the source in the code face, still one tappable thing.
			this.dom.classList.add('cs-npill-text');
			const c = document.createElement('code');
			c.textContent = src;
			this.btn.append(c);
			return;
		}
		this.dom.classList.add(PILL_SCOPE);
		if (isMediaFigure(real)) {
			this.dom.classList.add('cs-npill-media');
			this.stage = mediaStage(real);
			this.btn.append(inSlideScope(this.stage));
			const w = this.columnWidth();
			fitStage(this.stage, w, slideScale(w));
			// The first paint runs before the node is in its paragraph: fit again once it is, and on every width change.
			requestAnimationFrame(() => this.refit());
			if (!this.resize && typeof ResizeObserver !== 'undefined') {
				this.resize = new ResizeObserver(() => this.refit());
				this.resize.observe(this.view.dom);
			}
			return;
		}
		this.btn.append(inSlideScope(real));
	}

	update(node: PMNode): boolean {
		if (node.type !== this.node.type) return false;
		if (node.attrs.src !== this.node.attrs.src) {
			this.node = node;
			this.paint();
		}
		return true;
	}

	// Events on the button are ours (the click above); the editor leaves them alone.
	stopEvent(e: Event): boolean {
		return e.target instanceof Node && this.btn.contains(e.target);
	}

	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		liveViews.delete(this);
		this.resize?.disconnect();
	}
}

/** The `nodeViews` entry for the inline object node. */
export function objectNodeView(deps: ObjectViewDeps) {
	return (node: PMNode, view: EditorView, getPos: () => number | undefined): NodeView => new ObjectView(node, view, getPos, deps);
}

export interface ObjectsPluginOptions {
	getKernels: () => InlineKernels | null;
	/** Does the deck's front matter turn the inline grammar off? Read when a span is considered. */
	getDeckLiteral: () => boolean;
	/** The open editor changed (opened, followed an edit, or closed). Called with the current value. */
	onOpenChange: (open: OpenObject | null) => void;
}

/**
 * Keeps text and objects in step as the author edits, and owns the open editor's position.
 * `onOpenChange` hears about every change to it.
 */
export function inlineObjectsPlugin(opts: ObjectsPluginOptions): Plugin<ObjectsState> {
	return new Plugin<ObjectsState>({
		key: objectsKey,
		state: {
			init: () => ({ open: null, nextId: 1, afterHistory: false }),
			apply(tr, prev, _old, next) {
				// An undo or redo sets the flag; the author's own next change clears it. The silent passes
				// change representation only, so they leave it alone.
				const afterHistory = tr.docChanged && !isSilentPass(tr) ? isFiloHistory(tr) : prev.afterHistory;
				const value = afterHistory === prev.afterHistory ? prev : { ...prev, afterHistory };
				const meta = tr.getMeta(objectsKey) as ObjectsMeta | undefined;
				if (meta && 'open' in meta) {
					const at = next.doc.nodeAt(meta.open);
					const src = openable(at) ? sourceOf(at) : undefined;
					return typeof src === 'string' ? { ...value, open: { pos: meta.open, src, ...(at?.type === deckSchema.nodes.image ? { alt: (at.attrs.alt as string | null) ?? null } : {}), id: value.nextId }, nextId: value.nextId + 1 } : value;
				}
				if (meta && 'close' in meta) return value.open ? { ...value, open: null } : value;
				let open = value.open;
				if (open) {
					const pos = tr.docChanged ? tr.mapping.map(open.pos, 1) : open.pos;
					const node = next.doc.nodeAt(pos);
					const sel = next.selection;
					// Still the object it was opened on, and still the selected node?
					const here = openable(node) && sel instanceof NodeSelection && sel.from === pos;
					if (!here) {
						open = null;
					} else if (pos !== open.pos || sourceOf(node) !== open.src || (open.alt !== undefined && (node?.attrs.alt ?? null) !== open.alt)) {
						open = { ...open, pos, src: sourceOf(node) as string, ...(open.alt !== undefined ? { alt: (node?.attrs.alt as string | null) ?? null } : {}) };
					}
				}
				return open === value.open ? value : { ...value, open };
			},
		},
		props: {
			// Enter on a selected object opens its editor: the keyboard's way in (arrow keys step over it).
			handleKeyDown(view, event) {
				const sel = view.state.selection;
				if (event.key !== 'Enter' || !(sel instanceof NodeSelection) || !openable(sel.node)) return false;
				event.preventDefault();
				return openObjectEditor(view, sel.from);
			},
		},
		appendTransaction(trs, old, state) {
			if (!trs.some((t) => t.docChanged || t.selectionSet)) return null;
			// The silent passes are not the author's edits.
			if (trs.some((t) => isSilentPass(t))) return null;
			// After an undo or redo the document holds a state the history already knows. A pass now would
			// be a NEW edit in it, and a plain click would cost the author their redo stack. Spans left as
			// text wait for the author's next change of their own.
			if (objectsKey.getState(state)?.afterHistory) return null;
			const kernels = opts.getKernels();
			if (!kernels) return null;
			// Only where the author was and what they changed: a slide that gets new nodes is re-serialized.
			return normalizeObjects(state, kernels, opts.getDeckLiteral(), { slides: touchedSlides(trs, old, state) });
		},
		view() {
			return {
				update(view, prev) {
					const now = objectsKey.getState(view.state)?.open ?? null;
					const was = objectsKey.getState(prev)?.open ?? null;
					if (now !== was) opts.onOpenChange(now);
				},
			};
		},
	});
}
