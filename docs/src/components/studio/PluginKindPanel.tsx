// THE PLUGIN KIND PANEL — one panel for every inline kind an installed plugin declares.
//
// A plugin installed from a package can add a kind (`@gantt-bar{…}`) whose fields are data in its manifest: a Segno slot
// spec (`contributes.inline.<kind>.slot`). The host cannot run the plugin's code to draw the span, but it can read and
// write the record from the slot alone, and that is all a panel needs. So the controls are DRAWN FROM THE SPEC, never
// written per plugin: a text field for a text word, chips for a vocabulary, a toggle for a flag, slots for a deck color.
//
//   · It reports one change per pick (`{ size: 'lg' }`). The host writes it through `kernels.record.edit`
//     (lib/core/segno-edit.js `editRecord`), which replaces only the word that changed, or writes nothing.
//   · A parameter whose type the writer does not take (a list, a range, a nested record) is named, not hidden, and
//     "Edit as text" is the way to it.
//   · A parameter named after a word of another vocabulary qualifies that word (`nimbus=40` is the nimbus finish's
//     strength). Its row shows only while that word is picked, under it, so a panel never lists a strength for a
//     finish the record does not have. The rule reads the spec alone: no kind names its own rows.
//   · A kind that declares NO slot reads its own record, so the host knows no parameters. The panel then holds one text
//     field, the record between the braces, and a change writes `@kind{…}` whole (2026-10-14-plugin-inline-door.md §4.5).
//
// Design: engineering/decisions/2026-10-21-compose-point-and-click.md §4, §7.

import * as React from 'react';
import { INLINE_OBJECT_MAX } from '@/lib/compose/inline-object';
import { figureSize, fitStage, inSlideScope, isMediaFigure, kindOf, mediaStage, onObjectsRepaint, type PluginKindEdit, type PluginKindFields, RECORD_EDIT, slideScale } from '@/lib/compose/inline-objects';
import { PILL_SCOPE } from '@/lib/compose/pill-sheet';
import type { ObjectPanelProps } from './InlineObjectEditor';
import { ChoiceRow, Field, PanelFooter, STICKY_PREVIEW, TextRow } from './object-controls';

type ParamType = { type: string; values?: readonly string[]; prefix?: string; max?: number };
const typeOf = (p: unknown): ParamType => (typeof p === 'string' ? { type: p } : (p as ParamType));

/** The types `editRecord` writes. Anything else is left to "Edit as text". */
const WRITABLE = new Set(['text', 'number', 'oneOf', 'indexed', 'flag']);

/** The most chips a numbered vocabulary (`c1` … `c12`) draws before it is left to the text. */
const MAX_INDEXED = 24;

/** Why a record was not written, in the author's terms: the same three tests `editObject` applies (inline-object.ts, named-span.mjs). */
export function recordRefusal(body: string, kind: string): string {
	if (body.includes('`')) return 'That record cannot be written here: a backtick would end the code span. Use Edit as text.';
	if (`@${kind}{${body.trim()}}`.length > INLINE_OBJECT_MAX) return `That record cannot be written here: the span would be longer than ${INLINE_OBJECT_MAX} characters.`;
	return 'That record cannot be written here: its braces and quotes must close, so the record ends where the span does.';
}

/** A field's label. The address a record leads with reads as one. */
const labelOf = (name: string) => (name === 'url' ? 'Address' : name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()));

/**
 * The vocabulary word each qualifier belongs to: a `oneOf` parameter whose name is a word of another `oneOf` (`nimbus`, a
 * finish), mapped to that vocabulary's parameter (`finish`). Its row shows only while the record picks that word.
 */
export function qualifiersOf(controls: readonly { name: string; type: ParamType }[]): Map<string, string> {
	const owner = new Map<string, string>();
	for (const { name, type } of controls) if (type.type === 'oneOf') for (const v of type.values ?? []) if (!owner.has(v)) owner.set(v, name);
	const out = new Map<string, string>();
	// A qualifier is a vocabulary of its own (a strength). A text field that shares a word's name (`title`, also a `show`
	// word) is a field, never a qualifier.
	for (const { name, type } of controls) {
		if (type.type !== 'oneOf') continue;
		const parent = owner.get(name);
		if (parent && parent !== name) out.set(name, parent);
	}
	return out;
}

/**
 * The object as the slide draws it, pinned above the fields, so every pick shows here (a video's frame, finish and poster).
 * A kind the host cannot draw (an installed plugin's) has no preview: its span shows its source.
 */
/** The tallest a media preview draws, so the fields stay in view under it. */
const PREVIEW_MAX_H = 150;

function Preview({ src, kernels }: { src: string; kernels: ObjectPanelProps['kernels'] }) {
	const ref = React.useRef<HTMLDivElement>(null);
	const [drawn, setDrawn] = React.useState(true);
	// Redraws on a new source, and when the sheet or a poster arrives (`repaintObjects`).
	const [tick, setTick] = React.useState(0);
	React.useEffect(() => onObjectsRepaint(() => setTick((n) => n + 1)), []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tick` is the repaint signal; the effect reads no value from it.
	React.useLayoutEffect(() => {
		const host = ref.current;
		if (!host) return;
		host.replaceChildren();
		const owner = kernels ? kindOf(src, kernels) : null;
		const real = owner && kernels ? owner.kind.draw(document, src, kernels) : null;
		if (real && isMediaFigure(real)) {
			// A video: drawn on a slide-wide stage, scaled so the figure fills the preview, no taller than PREVIEW_MAX_H, centered.
			const box = mediaStage(real);
			host.style.display = 'block';
			host.append(inSlideScope(box));
			const room = host.clientWidth;
			const fig = figureSize(box);
			const scale = fig ? Math.min(room / fig.w, PREVIEW_MAX_H / fig.h) : slideScale(room);
			fitStage(box, room, scale, fig ? Math.max(0, (room - fig.w * scale) / 2) : 0);
		} else if (real) {
			host.style.display = '';
			host.append(inSlideScope(real));
		}
		setDrawn(Boolean(real));
	}, [src, kernels, tick]);
	return (
		<div aria-hidden="true" className={STICKY_PREVIEW} hidden={!drawn}>
			<div ref={ref} data-testid="object-preview" className={`${PILL_SCOPE} cs-object-preview flex items-center justify-center overflow-hidden`} />
		</div>
	);
}

export function PluginKindPanel({ fields, src, kernels, onEdit, onEditAsText, onDone }: ObjectPanelProps & { fields: PluginKindFields }) {
	const [refused, setRefused] = React.useState<string | null>(null);
	const labelId = React.useId();
	const { entry, written } = fields;
	const send = (edit: PluginKindEdit, what: string) => setRefused((onEdit as unknown as (e: PluginKindEdit) => boolean)(edit) ? null : what);
	const controls: { name: string; type: ParamType }[] = entry.slot
		? [...(entry.slot.positional ?? []).map((p) => ({ name: p.name, type: typeOf(p.type) })), ...Object.entries(entry.slot.params ?? {}).map(([name, p]) => ({ name, type: typeOf(p) }))]
		: [];
	const left: string[] = [];
	// Only a kind that says its spec has that shape gets the rule (a video): an installed plugin's vocabulary that happens to
	// share a word with another parameter's name is two plain fields, never a hidden row.
	const qualifiers = fields.qualified ? qualifiersOf(controls) : new Map<string, string>();
	const qualifiersOfWord = (parent: string) => [...qualifiers].filter(([, p]) => p === parent).map(([q]) => q);
	// The word a vocabulary picks: written, or implied by its one written strength (`nimbus=60` alone is the nimbus finish).
	const picked = (parent: string): string | null => {
		if (typeof written[parent] === 'string') return written[parent] as string;
		const implied = qualifiersOfWord(parent).filter((q) => written[q] !== undefined);
		return implied.length === 1 ? implied[0] : null;
	};
	// A qualifier's row sits right after the row of the vocabulary it qualifies.
	const ordered = controls.filter((c) => !qualifiers.has(c.name)).flatMap((c) => [c, ...controls.filter((q) => qualifiers.get(q.name) === c.name)]);

	const rows = ordered.map(({ name, type }) => {
		const id = `${labelId}-${name}`;
		const word = written[name];
		const parent = qualifiers.get(name);
		if (parent && picked(parent) !== name) return null;
		const label = parent ? `${labelOf(name)} strength` : labelOf(name);
		const nope = `That ${name} cannot be written here. Use Edit as text.`;
		if (!WRITABLE.has(type.type)) {
			left.push(name);
			return null;
		}
		if (type.type === 'text' || type.type === 'number') {
			return (
				<Field key={name} label={label} id={id}>
					<TextRow id={`${id}-input`} label={label} value={word === undefined || word === null ? '' : String(word)} onCommit={(v) => send({ [name]: v.trim() === '' ? null : v.trim() }, nope)} />
				</Field>
			);
		}
		if (type.type === 'flag') {
			return (
				<Field key={name} label={label} id={id} inline>
					<div className="min-w-0 flex-1">
						<ChoiceRow labeledBy={id} group={label} values={['on']} value={word === true ? 'on' : null} names={{ on: 'On' }} autoLabel="Off" onPick={(v) => send({ [name]: v === 'on' ? true : null }, nope)} />
					</div>
				</Field>
			);
		}
		if (type.type === 'indexed') {
			const prefix = type.prefix ?? 'c';
			const max = Math.min(type.max ?? 12, MAX_INDEXED);
			const values = Array.from({ length: max }, (_, i) => `${prefix}${i + 1}`);
			return (
				<Field key={name} label={label} id={id}>
					<ChoiceRow labeledBy={id} group={label} values={values} value={typeof word === 'number' ? `${prefix}${word}` : null} names={Object.fromEntries(values.map((v) => [v, v.slice(prefix.length)]))} onPick={(v) => send({ [name]: v }, nope)} />
				</Field>
			);
		}
		// A new word drops every strength written for another one (`nimbus=40` once the finish is halo), in the same write, so
		// the record never holds two finishes.
		// A strength's Default on a record whose finish only its strength named (`nimbus=60`) keeps that finish: it writes the
		// bare word, so the author gets nimbus at its default strength, not no finish at all.
		const keepImplied = (v: string | null) => (parent && v === null && written[parent] !== name ? { [parent]: name } : {});
		const dropped = (v: string | null) => Object.fromEntries(qualifiersOfWord(name).filter((q) => q !== v && written[q] !== undefined).map((q) => [q, null]));
		return (
			<Field key={name} label={label} id={id}>
				<ChoiceRow labeledBy={id} group={label} values={type.values ?? []} value={picked(name)} onPick={(v) => send({ [name]: v, ...dropped(v), ...keepImplied(v) }, nope)} />
			</Field>
		);
	});

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3 text-[13px]">
			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
				<Preview src={src} kernels={kernels} />
				{fields.problem ? (
					<p role="status" className="text-[12px] text-[var(--warn)]">
						The slide does not draw this yet: {fields.problem}.
					</p>
				) : null}
				{entry.slot ? null : (
					<Field label="Record" id={`${labelId}-record`}>
						<TextRow id={`${labelId}-record-input`} label="Record" value={fields.record ?? ''} placeholder="What goes between the braces" onCommit={(v) => send({ [RECORD_EDIT]: v }, recordRefusal(v, entry.name))} />
						<p className="text-[11px] text-muted-foreground">This plugin declares no fields, so its record is written as it reads.</p>
					</Field>
				)}
				{rows}
				{/* Where the record comes from sits AFTER the fields: the first field is what the panel opened for, so it is the
				    first thing under the pinned preview. Above them, a popover short of room (an iPad, a slot low in Compose) hid
				    the Address field below its fold (compose-video-panel.spec.ts:17, red since #4150 moved the slide body down). */}
				<p className="text-[12px] text-muted-foreground">
					<span className="font-mono">@{entry.name}</span> comes from the {entry.plugin} plugin.
					{kindOf(src, kernels)?.kind.id === 'plugin' ? ' The preview shows it as written; the slide draws it.' : null}
				</p>
				{left.length ? <p className="text-[11px] text-muted-foreground">Not editable here: {left.map(labelOf).join(', ')}. Use Edit as text.</p> : null}
				{refused ? (
					<p role="alert" className="text-[12px] text-[var(--warn)]">
						{refused}
					</p>
				) : null}
			</div>
			<PanelFooter onEditAsText={onEditAsText} onDone={onDone} />
		</div>
	);
}
