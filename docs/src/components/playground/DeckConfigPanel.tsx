import { Layers, Monitor, Moon, Printer, Sun } from 'lucide-react';
import * as React from 'react';
import { AUTO_VALUE, autoSelected, type CatalogGroup, type CatalogOption, CatalogSelect, catalogOptions, withAutoHead } from '@/components/studio/CatalogSelect';
import { EYEBROWS } from '@/components/studio/eyebrow-catalog';
import { activeFinish } from '@/components/studio/finish-catalog';
import { HEADING_RULES } from '@/components/studio/heading-rule-catalog';
import { HEADLINE_ALIGNS } from '@/components/studio/headline-align-catalog';
import { glyphs, optionGlyph, SizeChip } from '@/components/studio/option-glyphs';
import { SLIDE_CORNERS } from '@/components/studio/slide-corners-catalog';
import { sizeRatio } from '@/components/studio/slide-size';
import { defaultVenue, familyForAspect, venueOption, venueOptionsFor } from '@/components/studio/venue';
import { DRAWINGS } from '@/lib/drawing-catalog';
import { A11Y_GROUP_LABEL, paletteLabel } from '@/lib/palette-label';
import { isA11yPalette, PALETTE_DOTS } from '@/lib/theme-catalog.generated';
import { lookBaseline, PRESET_OPTIONS, readFrontMatter, writeFrontMatter } from '@/playground/deck-config.js';
import { SIZE_OPTIONS } from '@/playground/deck-sizes.js';
import { settingLabel } from '../../lib/setting-label';

// The Playground's Deck settings rows: the front-matter controls `deck-config.js` reads and
// writes, drawn with the Studio's own picker. Every select row is a `CatalogSelect` built
// through `withAutoHead`, so each list opens on one `Auto — <resolved>` head and every option
// carries the same chip or icon it wears in the Studio's Settings (option-glyphs.tsx and the
// register catalogs). The lists also inherit the shared select's tap-away layer, so an outside
// tap on iOS closes an open list here as it does in the Studio (ui/select.tsx).
//
// The read/write layer is unchanged: `readFrontMatter` gives what each register resolves to
// (the deck's own value, else its preset's) and `writeFrontMatter` drops a key at its baseline.
// So Auto hands the setter the resolved value and the writer removes the key, the rule the
// Studio's `autoField` follows.
//
// Switch and text rows keep the `.deck-config` markup (deck-config.css), which the Debug
// overlay row in DeckSetupSheet shares.

const titleCase = (s: string) => s.replace(/(^|-)(\w)/g, (_, sep: string, c: string) => (sep ? ' ' : '') + c.toUpperCase());

// What a value the deck carries reads as when the list does not name it (a typo, a newer
// value): shown as itself rather than as whichever option happens to be first.
const withUnknown = (options: CatalogOption[], v: string): CatalogOption[] =>
	v && !options.some((o) => o.value === v) ? [...options, { value: v, label: `${v} — not recognized` }] : options;

const COLOR_MODES: CatalogOption[] = [
	{ value: 'light', label: 'Light', icon: <Sun className="size-3.5" /> },
	{ value: 'dark', label: 'Dark', icon: <Moon className="size-3.5" /> },
	{ value: 'system', label: 'System — follow the OS', icon: <Monitor className="size-3.5" /> },
	{ value: 'inherited', label: 'Match site / host', icon: <Layers className="size-3.5" /> },
	{ value: 'print', label: 'Print — ink on white', icon: <Printer className="size-3.5" /> },
];
const SIZES: CatalogOption[] = SIZE_OPTIONS.map(([value, label]) => ({ value, label, icon: <SizeChip size={value} /> }));
/** The venues for this deck's shape, each at its step (venue.ts): a square, portrait or story deck is offered phone and tablet, and its default is phone. */
const venueOptions = (size: string): CatalogOption[] => {
	const [w, h] = sizeRatio(size || 'hd');
	return venueOptionsFor(familyForAspect(w / h)).map((v) => ({ value: v.value, label: `${v.label} · ${v.scale}x`, hint: v.who, icon: optionGlyph('venue', v.value) }));
};
const venueDefaultLabel = (size: string): string => {
	const [w, h] = sizeRatio(size || 'hd');
	const fam = familyForAspect(w / h);
	const v = venueOption(defaultVenue(fam), fam);
	return v ? `${v.label} · ${v.scale}x` : 'Laptop · 1x';
};
const SPLITS: CatalogOption[] = [
	{ value: 'headings', label: 'On ## headings', icon: optionGlyph('split', 'headings') },
	{ value: 'rule', label: 'On --- dividers', icon: optionGlyph('split', 'rule') },
];
const LOOK = {
	'headline-align': catalogOptions(HEADLINE_ALIGNS, glyphs('align')),
	'heading-rule': catalogOptions(HEADING_RULES),
	eyebrow: catalogOptions(EYEBROWS),
	'slide-corners': catalogOptions(SLIDE_CORNERS, glyphs('slide-corners')),
} as const;
type LookKey = keyof typeof LOOK;

export type DeckConfigField = string;

export function DeckConfigPanel({
	getSource,
	setSource,
	palettes,
	finishes,
	getDefaultTheme = () => '',
	fields = null,
	note,
}: {
	getSource: () => string;
	setSource: (next: string) => void;
	palettes: string[];
	finishes: string[];
	/** What an un-pinned deck renders with, so the Theme row's Auto head can name it. */
	getDefaultTheme?: () => string;
	/** An allow-list of managed keys to draw; `null` draws every row. */
	fields?: DeckConfigField[] | null;
	note?: string;
}) {
	// The panel re-reads the source after each write, so every row (and the Auto heads under
	// a new preset) settles on what the deck now resolves to.
	const [, bump] = React.useReducer((n: number) => n + 1, 0);
	const fm = readFrontMatter(getSource());
	const allow = fields ? new Set(fields) : null;
	const show = (key: string) => !allow || allow.has(key);
	const apply = (key: string, value: string | boolean) => {
		try {
			setSource(writeFrontMatter(getSource(), key, value));
		} catch {
			/* editor gone */
		}
		bump();
	};
	const preset: string = fm.preset || 'classic';

	/** One select row: a label + hint over a `CatalogSelect` whose head is Auto. */
	const selectRow = (key: string, label: string, hint: string, groups: CatalogGroup[], current: string, resolved: string, opts: { round?: boolean; autoLabel?: string; autoTitle?: string } = {}) => (
		<div className="db-pref-row" key={key}>
			<Text label={label} hint={hint} />
			<CatalogSelect
				ariaLabel={`Choose ${label.toLowerCase()}`}
				className="db-pref-catalog"
				swatchShape={opts.round ? 'round' : 'square'}
				value={autoSelected(current, resolved)}
				onValueChange={(v) => apply(key, v === AUTO_VALUE ? resolved : v)}
				groups={withAutoHead(groups, opts.autoLabel ? { label: opts.autoLabel } : { value: resolved }, { title: opts.autoTitle })}
			/>
		</div>
	);

	const lookRow = (key: LookKey, label: string, hint: string) =>
		show(key) && selectRow(key, label, hint, [{ options: withUnknown(LOOK[key], fm[key]) }], fm[key], lookBaseline(preset, key));

	// Theme: an un-pinned deck follows the site palette (`resolveDeckTheme`), so Auto names it
	// and choosing Auto clears `palette:`. A name the deck carries that is not a palette shows
	// as Auto with a note, which is what the renderer does with it.
	const themeRow = () => {
		const raw: string = fm.theme;
		const valid = !!raw && palettes.includes(raw);
		const site = getDefaultTheme() || palettes[0] || '';
		const option = (p: string): CatalogOption => ({ value: p, label: paletteLabel(p), swatch: { background: PALETTE_DOTS[p] ?? 'var(--accent)' } });
		const brand = palettes.filter((p) => !isA11yPalette(p)).map(option);
		const cvd = palettes.filter((p) => isA11yPalette(p)).map(option);
		const groups: CatalogGroup[] = [{ options: brand }, ...(cvd.length ? [{ label: A11Y_GROUP_LABEL, options: cvd }] : [])];
		return (
			<React.Fragment key="palette">
				{selectRow('palette', settingLabel('palette'), 'Palette for this deck. Auto follows the site; any other choice pins it and travels with the exported .md', groups, valid ? raw : '', '', {
					round: true,
					// Auto FOLLOWS a preset's recommended palette (D1), so it names it.
					autoLabel: fm.presetTheme && palettes.includes(fm.presetTheme) ? `${paletteLabel(fm.presetTheme)} (preset)` : site ? `follow the site (${paletteLabel(site)})` : 'follow the site',
					autoTitle: fm.presetTheme && palettes.includes(fm.presetTheme) ? 'The palette the preset recommends. Pick another theme to override it.' : 'Follow the website theme (no theme pinned to the deck).',
				})}
				{raw && !valid && (
					<p className="db-settings-note db-config-warn">
						“{raw}” isn’t a known theme — the deck follows the site palette{site ? ` (${paletteLabel(site)})` : ''} until you pick a valid one.
					</p>
				)}
			</React.Fragment>
		);
	};

	const group = (title: string, keys: string[]) => keys.some(show) && <h3 className="db-settings-head db-settings-subhead">{title}</h3>;
	const finishOptions = finishes.filter((f) => f !== 'none').map((f): CatalogOption => {
		const entry = activeFinish(f);
		return { value: f, label: entry.name === f ? entry.label : titleCase(f), swatch: entry.swatch, title: entry.name === f ? entry.blurb : undefined };
	});
	const presetFinish = lookBaseline(preset, 'finish') || 'none';

	return (
		<>
			<p className="db-settings-note">
				{note ?? 'These live in the deck’s front matter — managed for you, so the Markdown stays clean. They apply to the whole deck and travel with an exported .md.'}
			</p>

			{group('Look', ['palette', 'color-mode', 'preset', 'finish', 'headline-align', 'heading-rule', 'eyebrow', 'slide-corners', 'card-lift', 'drawing'])}
			{show('palette') && palettes.length > 0 && themeRow()}
			{show('color-mode') &&
				selectRow('color-mode', settingLabel('color-mode'), 'The mode the deck opens in everywhere — pin light/dark, follow the OS, or match the host', [{ options: withUnknown(COLOR_MODES, fm['color-mode']) }], fm['color-mode'], '', {
					autoLabel: fm.presetColorMode ? `${COLOR_MODES.find((o) => o.value === fm.presetColorMode)?.label ?? fm.presetColorMode} (preset)` : "Theme's own",
					autoTitle: fm.presetColorMode ? 'The color mode the preset recommends. Pick another mode to override it.' : 'The mode the theme was designed in.',
				})}
			{show('preset') &&
				selectRow(
					'preset',
					settingLabel('preset'),
					'A named look — sets the backdrop, alignment, heading rule, eyebrow, lift and corners. Any row below overrides it',
					[{ options: PRESET_OPTIONS.map((p: { name: string; label: string; finish: string }) => ({ value: p.name, label: p.label, swatch: activeFinish(p.finish).swatch })) }],
					fm.preset,
					'classic',
				)}
			{show('finish') &&
				finishes.length > 0 &&
				selectRow(
					'finish',
					settingLabel('finish'),
					'A palette-blind backdrop behind content — applies to the whole deck',
					[{ options: withUnknown([{ value: 'none', label: 'None', swatch: activeFinish('none').swatch }, ...finishOptions], fm.finish) }],
					fm.finish || 'none',
					presetFinish,
				)}
			{lookRow('headline-align', settingLabel('headline-align'), 'Where the eyebrow, heading and subtitle sit on every slide')}
			{lookRow('heading-rule', settingLabel('heading-rule'), 'The line under each slide’s heading')}
			{lookRow('eyebrow', settingLabel('eyebrow'), 'The mark before the small label above a heading')}
			{lookRow('slide-corners', settingLabel('slide-corners'), 'Square, or rounded at the theme’s radius')}
			{show('card-lift') && <SwitchRow label={settingLabel('card-lift')} hint="Lift card surfaces off the slide with a subtle shadow — reads in light & dark, safe in the PDF export" on={fm['card-lift']} onChange={(on) => apply('card-lift', on)} />}
			{show('drawing') && selectRow('drawing', settingLabel('drawing'), 'The rendering hand — clean or sketch — applies to the whole deck', [{ options: withUnknown(catalogOptions(DRAWINGS), fm.drawing) }], fm.drawing, 'clean')}

			{group('Format', ['size', 'venue', 'split'])}
			{show('size') && selectRow('size', settingLabel('size'), 'Landscape, or a portrait / square format for social & mobile', [{ options: withUnknown(SIZES, fm.size) }], fm.size, 'hd')}
			{show('venue') && selectRow('venue', settingLabel('venue'), 'Where the deck is seen — a room, or a phone or tablet for a post read in a hand', [{ options: withUnknown(venueOptions(fm.size), fm.venue) }], fm.venue, '', { autoLabel: venueDefaultLabel(fm.size) })}
			{show('split') && selectRow('split', settingLabel('split'), 'Start a new slide on each ## heading (default) or only on ---', [{ options: SPLITS }], fm.split, 'headings')}

			{group('On every slide', ['pagination', 'header', 'footer'])}
			{show('pagination') && <SwitchRow label={settingLabel('pagination')} hint="Show pagination on every slide" on={fm.pagination} onChange={(on) => apply('pagination', on)} />}
			{show('header') && <TextField label={settingLabel('header')} hint="Running header text on every slide" value={fm.header} placeholder="e.g. Lattice · Q3 Board Review" onCommit={(v) => apply('header', v)} />}
			{show('footer') && <TextField label={settingLabel('footer')} hint="Running footer text on every slide" value={fm.footer} placeholder="e.g. Confidential" onCommit={(v) => apply('footer', v)} />}

			{group('Editing', ['validate', 'glossary'])}
			{show('validate') && <SwitchRow label={settingLabel('validate')} hint="Underline layout/component grammar issues as you type, with a hover fix" on={fm.validate} onChange={(on) => apply('validate', on)} />}
			{show('glossary') && (
				<SwitchRow label={settingLabel('glossary')} hint="Append a glossary slide built from your terms: definitions — needs at least one term with a definition" on={fm.glossary} onChange={(on) => apply('glossary', on)} />
			)}

			{(show('class') || show('lang')) && <h3 className="db-settings-head db-settings-subhead">Advanced</h3>}
			{/* Not `dark` as the example: color belongs to Color mode above, and a component name is
			    refused outright, so the example names a modifier, which is what this key is for. */}
			{show('class') && (
				<TextField label={settingLabel('class')} hint="A modifier applied to every slide (e.g. no-note). Color lives in Color mode; a component name is ignored here." value={fm.class} placeholder="e.g. no-note" onCommit={(v) => apply('class', v)} />
			)}
			{show('lang') && <TextField label={settingLabel('lang')} hint="The deck’s document language tag" value={fm.lang} placeholder="e.g. en" onCommit={(v) => apply('lang', v)} />}
		</>
	);
}

/** A label + hint pair (the left side of every row). */
function Text({ label, hint }: { label: string; hint?: string }) {
	return (
		<div className="db-pref-text">
			<span className="db-pref-label">{label}</span>
			{hint && <span className="db-pref-hint">{hint}</span>}
		</div>
	);
}

function SwitchRow({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
	return (
		<label className="db-or-switch">
			<Text label={label} hint={hint} />
			<span className="db-switch">
				<input type="checkbox" className="db-switch-input" checked={!!on} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
				<span className="db-switch-knob" />
			</span>
		</label>
	);
}

/** A stacked text field: label + hint above a full-width input. Writes 250ms after the last
 *  keystroke so the live preview tracks the edit without rewriting the editor on every key.
 *
 *  Only the reader's own typing writes. The deck can change under an open sheet (it is
 *  non-modal, and the editor sits beside it), so an idle field follows the deck, and leaving a
 *  field you did not type in writes nothing: a blur that compared against the latest deck value
 *  put a stale one back over the editor. A write still pending when the sheet closes is
 *  flushed rather than dropped. */
function TextField({ label, hint, value, placeholder, onCommit }: { label: string; hint: string; value: string; placeholder?: string; onCommit: (v: string) => void }) {
	const input = React.useRef<HTMLInputElement>(null);
	const pending = React.useRef<{ timer: ReturnType<typeof setTimeout>; value: string } | null>(null);
	const commit = React.useRef(onCommit);
	commit.current = onCommit;
	const flush = React.useCallback(() => {
		const p = pending.current;
		if (!p) return;
		clearTimeout(p.timer);
		pending.current = null;
		commit.current(p.value);
	}, []);
	React.useEffect(() => flush, [flush]);
	// An idle field shows what the deck says now.
	React.useEffect(() => {
		const el = input.current;
		if (el && document.activeElement !== el && !pending.current && el.value !== value) el.value = value;
	}, [value]);
	return (
		<div className="db-config-field">
			<Text label={label} hint={hint} />
			<input
				ref={input}
				type="text"
				className="db-config-input"
				defaultValue={value}
				placeholder={placeholder}
				aria-label={label}
				onChange={(e) => {
					const v = e.currentTarget.value;
					if (pending.current) clearTimeout(pending.current.timer);
					pending.current = { value: v, timer: setTimeout(flush, 250) };
				}}
				onBlur={flush}
			/>
		</div>
	);
}
