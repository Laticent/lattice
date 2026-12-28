// The "This slide" settings body — context-sensitive per-slide editing beyond the
// speaker note. Grows the old Notes sheet into a small, curated, provenance-aware editor
// for a single slide's craft: its note, look (dark / type scale / finish), density,
// status (state stamp / tone), decoration (tint / mark), and chrome. Hosted in the
// Inspector's slide scope (a docked column on desktop/tablet, one Sheet on mobile).
//
// Every control is driven by the GENERATED vocabulary (lintVocab.universalGroups /
// exclusiveAxes / finishNames + the catalog's per-component effectiveVariants), so it
// can't drift from the engine; writes go through the span-surgical serializer
// (slide-directives) and the tri-state provenance resolver (slide-provenance), so a
// hand-edit and a settings edit never fight and an inherited axis never lies. It
// only OFFERS controls the active layout accepts, and goes read-only on a class shape
// it can't round-trip. See engineering/decisions/2026-07-03-slide-context-editor.md.

import { BookOpen, Check, Cloud, Info, Presentation, Sparkles, Volume2 } from 'lucide-react';
import * as React from 'react';
import { HelpTip } from '@/components/ui/help-tip';
import { SETTING_CONTROL_COL, SETTING_LABEL_COL, SETTING_ROW, SETTING_SCOPE } from '@/components/ui/panel';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { filteringProps, SettingsBasicFoot, SettingsBlock, SettingsFind, SettingsNoMatch, SettingsScope, SettingsSection, SettingsSectionTabs, type SettingsTier, SettingsTierSwitch, type SettingsView, useSettingsHit, useSettingsQuery } from '@/components/ui/settings-view';
import { Switch as UISwitch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tip } from '@/components/ui/tooltip';
import { Announce } from '@/lib/announce';
import { cn } from '@/lib/utils';
import { classFields } from '../../../../lib/core/meta-comment.mjs';
import { paginateOn } from '../../../../lib/core/meta-keys.mjs';
import { switchOn } from '../../../../lib/core/switches.mjs';
import chromeGenerated from '../../../../lib/packages/chrome.generated.js';
import { splitSlides } from '../../lib/deck-lint';
import { getFrontMatter, stripFrontMatter } from '../../lib/front-matter';
import { activeMotionSpeed, activeMotionStyle, MOTION_SPEED_ENTRIES, MOTION_STYLE_ENTRIES } from '../../lib/motion-catalog';
import { canEditClass, getClassTokens, readClassDirective, setClassTokens, setGroupToken, toggleToken } from '../../lib/slide-directives';
import { autoSelected, type CatalogGroup, type CatalogOption, CatalogSelect, catalogOptions, withAutoHead } from './CatalogSelect';
import { CARD_TAG_ROWS, cardTagOptionLabel } from './card-tag-rows';
import { CHART_FINISHES, DEFAULT_CHART_FINISH } from './chart-finish-catalog';
import { activeEyebrow, EYEBROWS } from './eyebrow-catalog';
import { finishSelectGroups, finishSwatchFor, type SavedFinishMenuEntry } from './FinishPicker';
import { activeHeadingRule, HEADING_RULES } from './heading-rule-catalog';
import { activeHeadlineAlign, HEADLINE_ALIGNS } from './headline-align-catalog';
import { SrDescriptionIcon } from './icons';
import { CardBackingControl } from './image-card-backing';
import { IMAGE_CARD_DEFAULT_LABEL, IMAGE_CARD_ROWS, imageCardOptionLabel } from './image-card-rows';
import { followBus, useAppliedKey, useFollowRow, useViewKey } from './live/follow-bus';
import { FOLLOW_GHOST, FollowChip } from './live/follow-ui';
import { connectOpenRouter, generateDescription, useMastroStatus } from './mastro';
import { DEFAULT_STAMP_SHAPE, DEFAULT_STATUS_SHAPE, glyphs, imageGlyph, optionGlyph, tagGlyph } from './option-glyphs';
import type { SlideBaseline } from './panel-shells';
import { SlideComments } from './SlideComments';

const { NO_PAGINATION } = chromeGenerated as { NO_PAGINATION: readonly string[] };

import { slideNote } from '../../../../lib/core/slide-notes.mjs';
import { activeCardSpectrum, CARD_SPECTRA } from './card-spectrum-catalog';
import { activeCardSpectrumEdge, CARD_SPECTRUM_EDGES } from './card-spectrum-edge-catalog';
import { type NoteName, setSlideNote } from './slide-notes';
import { CARD_TAG_AXES, CARD_TAG_LAYOUTS, type Canvas, type CardTagAxis, canvasProvenance, cardTagProvenance, deckDefaults, eyebrowProvenance, FINISH_MASKS, finishAxisProvenance, finishProvenance, headlineProvenance, type ImageCardAxis, imageCardProvenance, imageCardWords, marksProvenance, motionPlayProvenance, motionSpeedProvenance, motionStyleProvenance, ruleProvenance, setCanvas, setCardTag, setEyebrow, setFinish, setFinishAxis, setHeadline, setImageCard, setMarks, setMotionPlay, setMotionSpeed, setMotionStyle, setRule, setSpectrumAxis, setStampShape, setStatusShape, spectrumAxisProvenance, stampShapeProvenance, statusShapeProvenance } from './slide-provenance';
import { activeSpectrum, SPECTRA } from './spectrum-catalog';
import { activeSpectrumEdge, SPECTRUM_EDGES } from './spectrum-edge-catalog';
import { activeSpectrumWeight, SPECTRUM_WEIGHTS } from './spectrum-weight-catalog';
import { deckOutputLang } from './studio-language';
import { CONTENT_SWITCHES, type ContentSwitch, type SwitchState, switchState, withSwitchState } from './switch-controls';
import { activeTrimSpectrum, TRIM_SPECTRA } from './trim-spectrum-catalog';

type CatalogEntry = { name: string; bucket?: string; effectiveVariants?: string[]; familyModifiers?: string[] };
type LintVocab = {
	universalGroups?: Record<string, string[]>;
	exclusiveAxes?: Record<string, string[]>;
	semiUniversalVariants?: string[];
	finishNames?: string[];
	/** Stamp SHAPE vocabulary — the curated boardroom subset + the wider range. */
	stampShapes?: { boardroom: string[]; range: string[] };
	/** Tone SHAPE vocabulary — the `tone-<style>` tokens (stripe / edge / glow). */
	statusShapes?: string[];
} | null;

export type SlideContextBodyProps = {
	/** True while this is the panel the person is looking at, so Live can say which section is open. */
	reportSection?: boolean;
	/** Kept only as an extra baseline-recapture trigger; the baseline also recaptures on
	 *  `slideNumber`, so a persistently-mounted body (open held true) still resets per slide. */
	open: boolean;
	/** The active slide's source chunk. */
	chunk: string;
	/** The full deck source — for deck-wide provenance (inherited class/finish/mode). */
	source: string;
	/** 1-based slide number, for the header badge. */
	slideNumber: number;
	lintVocab: LintVocab;
	/** The insert catalog (built-ins + local) — to look up the active layout's validity. */
	catalog: CatalogEntry[];
	/** The active deck's id — keys the per-deck comments store. Comments tab hidden without it. */
	deckId?: string;
	/** The user's saved (Foundry) finishes — folded into the finish picker with
	 *  their swatch previews, same as the deck Inspector. */
	savedFinish?: SavedFinishMenuEntry[];
	/** Commit a pure transform against the FRESHEST slide chunk (avoids stale drafts). */
	onMutate: (fn: (chunk: string) => string, from?: { on: string; at: number }) => void;
	/** In a live session: keep `source` findable, so an edit started on it still lands on its slide (live-controller.ts). */
	pin?: (source: string) => void;
	/** Grouped (sections behind a strip) or list (every section in one scroll). Owned by
	 *  the shell and shared with the deck scope — one panel's view choice is the other's
	 *  too. The SETTER is not passed: the toggle that writes it lives in the scope banner,
	 *  which the shell owns, so this body only ever reads the value. */
	view: SettingsView;
	/** Basic (a short list, no tabs) or Advanced (every section). Shared with the deck scope
	 *  like `view`; unlike `view`, its switch sits at the top of THIS body, so the setter is
	 *  passed. ui/settings-view.tsx `SettingsTier`. */
	tier: SettingsTier;
	onTierChange: (tier: SettingsTier) => void;
	/** The live search text. The SHELL owns it, because the one search field now lives in
	 *  the scope banner above this body and serves whichever scope is open — so the state
	 *  has to sit where the banner is. Still per-scope and still not persisted: a query
	 *  carried across a scope switch hides most of the panel for a reason the author has
	 *  already forgotten. */
	query: string;
	/** The baseline the loading shell recorded when this panel opened (`panel-shells.tsx`). Taken over once, then cleared. */
	baselineRef?: React.MutableRefObject<SlideBaseline | null>;
	/** Tells the pane's header whether this visit changed the slide, and how to undo it: the header draws
	 *  the reset (§3d of 2026-11-15-one-side-pane.md). Called with null when the body goes away. */
	onResetChange?: (r: { dirty: boolean; reset: () => void } | null) => void;
};

// ── Small local controls, styled to match the Inspector vocabulary ─────────────

// Merged ONCE — `cn` is twMerge(clsx(...)), and this renders on every keystroke while the
// panel is open. Same cost the deck Inspector's FIELD_LABEL avoids.
const ROW_LABEL = cn(SETTING_LABEL_COL, 'text-[12.5px] text-foreground');

// `desc` is a CLAUSE — what the control does, in a line. The longer explanation (what
// the values mean, how the deck default interacts) goes in `help`, behind the ⓘ, so a
// tab of eight controls isn't a wall of prose the eye skips. Same split as the deck
// Inspector's Field (StudioShell.tsx).
function Row({ label, hint, desc, help, find, children }: { label: string; hint?: string; desc?: string; help?: React.ReactNode; find?: string; children: React.ReactNode }) {
	// Searchable on the words a person types — its label, its clause, plus any synonym
	// `find` carries. `help` is a paragraph per row, so folding it in would match nearly
	// every row on nearly every word.
	//
	// `hint` is deliberately NOT searched, and that is a correction: 14 rows in this file
	// compute `hint={prov.state === 'inherited' ? 'from deck' : undefined}`, so searching
	// it made the index a function of the VALUE being searched — "deck" returned every axis
	// currently inheriting and none you had overridden, and a row vanished from the results
	// the moment you changed it. A search whose answers move when you edit is not learnable.
	const hit = useSettingsHit(label, desc, find);
	// Live: see Field in StudioShell.
	const row = useFollowRow(label, 'slide');
	if (!hit) return null;
	return (
		<div {...hit} {...row.props} data-follow-ghost={row.ghost ?? undefined} className={cn('my-1.5', row.ghost && FOLLOW_GHOST)}>
			{row.ghost && <FollowChip name={row.ghost} />}
			{/* The SAME 45/45 geometry the deck Inspector uses (SETTING_ROW in ui/panel) —
			    every control in the column starts at one x, whatever its label's length, and
			    a filling control truncates rather than growing. It still wraps: if a control's
			    min-content can't fit its half, it drops to its own full-width line instead of
			    overflowing a narrow panel. */}
			<div className={SETTING_ROW}>
				<span className={ROW_LABEL}>
					{label}{hint && <span className="ml-1.5 text-[11px] text-muted-foreground">{hint}</span>}
					{help && <HelpTip label={`More about ${label}`}>{help}</HelpTip>}
				</span>
				<span className={SETTING_CONTROL_COL}>{children}</span>
			</div>
			{desc && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{desc}</p>}
		</div>
	);
}

// A section head INSIDE a tab — the Marks tab holds two kinds of overlay (one that
// carries meaning, one that doesn't) and the distinction is the whole reason a reader
// should treat them differently. One rank above GroupHead.
function SectionHead({ label, desc }: { label: string; desc: string }) {
	return (
		<div className="mb-2">
			<div className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">{label}</div>
			<p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{desc}</p>
		</div>
	);
}

// A labeled group heading with an explanatory line — for the chip-based controls
// (stamp / tone / tint / mark) that don't use Row. No magic, no mystery: every
// new concept says what it does in plain words.
function GroupHead({ label, desc }: { label: string; desc: string }) {
	return (
		<div className="mb-1.5">
			<div className="text-[12px] text-foreground">{label}</div>
			<p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{desc}</p>
		</div>
	);
}

// The one-line framing that opens each tab — says what the whole group is FOR
// before the individual controls explain themselves.
//
// It frames the SECTION, so under search it shows only when the section itself matched:
// three matching rows under seven paragraphs of unrelated framing is not a result list.
function TabIntro({ children }: { children: React.ReactNode }) {
	const query = useSettingsQuery();
	const sectionHit = useSettingsHit();
	if (query && !sectionHit) return null;
	return <p className="mb-3 border-b border-border/60 pb-2.5 text-[11.5px] leading-snug text-muted-foreground">{children}</p>;
}

// Thin adapter over the shared ui/switch primitive, preserving this file's
// {on,onClick,label} call sites. The widget itself is now the shadcn Switch.
function Switch({ on, onClick, label, disabled }: { on?: boolean; onClick?: () => void; label: string; disabled?: boolean }) {
	return <UISwitch checked={!!on} onCheckedChange={() => onClick?.()} aria-label={label} disabled={disabled} />;
}

// A segmented control (pick EXACTLY one) on the shared ui/radio-group primitive —
// a real ARIA radiogroup that never deselects. A null option value → the
// `__seg_default__` sentinel (Radix items need a non-empty value).
const SEG_DEFAULT = '__seg_default__';
function Seg({ options, value, onChange, ariaLabel }: { options: { label: string; value: string | null; disabled?: boolean }[]; value: string | null; onChange: (v: string | null) => void; ariaLabel: string }) {
	return (
		<RadioGroup
			aria-label={ariaLabel}
			value={value ?? SEG_DEFAULT}
			onValueChange={(v) => onChange(v === SEG_DEFAULT ? null : v)}
			className="w-full overflow-hidden rounded-md border border-border"
		>
			{options.map((o, i) => (
				<RadioGroupItem
					key={o.value ?? SEG_DEFAULT}
					value={o.value ?? SEG_DEFAULT}
					disabled={o.disabled}
					// `flex-1` + a `min-w-0` so the segments share the column evenly and the row
					// lines up with every dropdown, rather than the control sizing to its labels.
					className={cn('min-w-0 flex-1 px-2 py-1 text-center text-[12px] text-foreground hover:bg-[var(--accent-soft)] data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40', i > 0 && 'border-l border-border')}
				>
					{o.label}
				</RadioGroupItem>
			))}
		</RadioGroup>
	);
}

// A chip row (pick ZERO or one; tap the active chip to clear) on the shared
// ui/toggle-group primitive — Radix single-toggle deselects natively, which maps
// to onChange(null).
function ChipRow({ options, value, onChange, ariaLabel }: { options: { label: string; value: string; tone?: string }[]; value: string | null; onChange: (v: string | null) => void; ariaLabel: string }) {
	return (
		<ToggleGroup
			type="single"
			aria-label={ariaLabel}
			value={value ?? ''}
			onValueChange={(v) => onChange(v || null)}
			className="flex-wrap gap-1.5"
		>
			{options.map((o) => (
				<ToggleGroupItem
					key={o.value}
					value={o.value}
					className="gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-[color-mix(in_srgb,var(--accent)_40%,var(--border))] data-[state=on]:border-[var(--accent)] data-[state=on]:bg-[var(--accent-soft)] data-[state=on]:text-[var(--accent)]"
				>
					{o.tone && <span className="size-2 rounded-full" style={{ background: o.tone }} />}
					{o.label}
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	);
}

// A thin adapter over the shared CatalogSelect (HARD RULE #15 — the SAME selector
// the deck Inspector uses), fed by `inheritGroups` so every slide list has the one shape.
function Picker({ value, onChange, groups, ariaLabel }: { value: string; onChange: (v: string) => void; groups: CatalogGroup[]; ariaLabel: string }) {
	return <CatalogSelect value={value} onValueChange={onChange} groups={groups} ariaLabel={ariaLabel} />;
}

const INHERIT = '__inherit__';
/** Every slide picker's list: one `Auto — <what this slide inherits>` head (the deck's
 *  value, or the engine default when the deck sets none), then the slide's own choices.
 *  The inherited value leaves the list, as on the deck (`withAutoHead`). */
const inheritGroups = (groups: CatalogGroup[], inherits: { value?: string | null; label?: string }) =>
	withAutoHead(groups, inherits, { value: INHERIT });
/** A picker's value: the slide's own token, unless it restates what the head inherits. */
const inheritValue = (own: string | null | undefined, inherits?: string | null) => autoSelected(own, inherits, INHERIT);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const FINISH_SPOT_LABEL: Record<string, string> = { tl: 'top left', t: 'top', tr: 'top right', l: 'left', c: 'center', r: 'right', bl: 'bottom left', b: 'bottom', br: 'bottom right' };
const TONE_SWATCH: Record<string, string> = { 'tone-pass': 'var(--pass,#2e6f00)', 'tone-warn': 'var(--warn,#9a6a00)', 'tone-fail': 'var(--fail,#b3261e)', 'tone-skip': 'var(--text-muted)' };

/** Whether `chunk` was already another slide of `was`, and now stands where a slide that was deleted or moved stood. */
const tookPlace = (was: string, chunk: string) => splitSlides(stripFrontMatter(was)).includes(chunk.trim());

/** LIVE: the deck, and the slide in it, that an edit in this panel was started on. A co-editor can add a slide above while a
 *  field is open. The panel can then show another slide, or the same one under a new number, and the edit still belongs to the
 *  one it was started on. Gone after each write, and when the author goes to another slide. */
function useStartedOn({ onMutate: write, pin, source, slideNumber, chunk }: SlideContextBodyProps) {
	const editOn = React.useRef<{ on: string; at: number; slide: string } | undefined>(undefined);
	// Counts the slides shown. The same slide under a new number is not another one, so what is typed in a field stays.
	const shown = React.useRef({ slideNumber, chunk, source, visit: 0, slide: 0 });
	if (shown.current.slideNumber !== slideNumber && !(pin && shown.current.chunk === chunk)) {
		shown.current.visit++;
		shown.current.slide++;
		editOn.current = undefined;
	}
	// A co-editor deleted the slide, and the next one stands in its place. What is typed in a field stays, still about that slide.
	else if (pin && shown.current.chunk !== chunk && tookPlace(shown.current.source, chunk)) shown.current.slide++;
	Object.assign(shown.current, { slideNumber, chunk, source });
	return {
		visit: shown.current.visit,
		slide: shown.current.slide,
		onMutate(fn: (chunk: string) => string) {
			write(fn, editOn.current);
			editOn.current = undefined;
		},
		/** Entering a control, or pressing one, starts an edit of the slide shown NOW. */
		startEdit(typing = false) {
			// Words typed and not saved yet belong to the slide they were started on, also when the field is clicked again.
			if (!pin || (typing && editOn.current)) return;
			pin(source);
			editOn.current = { on: source, at: slideNumber - 1, slide: chunk };
		},
		/** Forget the slide the edit was started on, unless `is` holds for it. */
		dropEditUnless(is: (slide: string) => boolean) {
			if (editOn.current && !is(editOn.current.slide)) editOn.current = undefined;
		},
	};
}

/** The body — controls only, no Sheet chrome — hostable in a persistent column
 *  (desktop/tablet) OR inside a Sheet (mobile). */
export function SlideContextBody(props: SlideContextBodyProps) {
	const { open, deckId, chunk, source, slideNumber, lintVocab, catalog, savedFinish = [], view, tier, onTierChange, query, baselineRef, onResetChange, reportSection = false } = props;
	const { onMutate, visit, slide, startEdit, dropEditUnless } = useStartedOn(props);
	const vocab = lintVocab || {};
	const groups = vocab.universalGroups || {};
	const axes = vocab.exclusiveAxes || {};

	// The four notes (engineering/decisions/2026-11-20-four-notes.md), each a local draft so typing doesn't rewrite
	// the source per keystroke, committed on blur against the freshest chunk. Each writes its own `<!-- @name{…} -->`
	// (slide-notes.ts) and never touches the slide's other comments.
	//   @note     speaker notes: Present, the PDF/PPTX notes field
	//   @say      the voice and the captions; it replaces the narration generated from the slide
	//   @alt      alt text, for someone who cannot see the slide
	//   @handout  the handout PDF and the player's read view
	const curNote = React.useMemo(() => slideNote(chunk, 'note'), [chunk]);
	const [noteDraft, setNoteDraft] = React.useState(curNote);
	// biome-ignore lint/correctness/useExhaustiveDependencies: reseed when the slide changes.
	React.useEffect(() => setNoteDraft(curNote), [curNote, visit]);
	const commit = (name: NoteName, draft: string, cur: string) => {
		if (draft === cur) return;
		// The field was filled again from the slide shown since: the words typed after that are about that slide.
		dropEditUnless((slide) => slideNote(slide, name) === cur);
		onMutate((c) => setSlideNote(c, name, draft));
	};
	const commitNote = () => commit('note', noteDraft, curNote);

	const curSay = React.useMemo(() => slideNote(chunk, 'say'), [chunk]);
	const [sayDraft, setSayDraft] = React.useState(curSay);
	// biome-ignore lint/correctness/useExhaustiveDependencies: reseed when the slide changes.
	React.useEffect(() => setSayDraft(curSay), [curSay, visit]);
	const commitSay = () => commit('say', sayDraft, curSay);

	const curHandout = React.useMemo(() => slideNote(chunk, 'handout'), [chunk]);
	const [handoutDraft, setHandoutDraft] = React.useState(curHandout);
	// biome-ignore lint/correctness/useExhaustiveDependencies: reseed when the slide changes.
	React.useEffect(() => setHandoutDraft(curHandout), [curHandout, visit]);
	const commitHandout = () => commit('handout', handoutDraft, curHandout);

	const curDescription = React.useMemo(() => slideNote(chunk, 'alt'), [chunk]);
	const [descDraft, setDescDraft] = React.useState(curDescription);
	// An AI-drafted description is UNCONFIRMED until the author acts on it: a wrong
	// alt is worse than none, so a bare "Generate" then blur must NOT write it to the
	// slide (that would export unread AI text). `descAiDraft` gates the commit —
	// cleared by a manual edit (the author now owns it) or by explicit Confirm.
	const [descAiDraft, setDescAiDraft] = React.useState(false);
	const [descBusy, setDescBusy] = React.useState(false);
	const [descMsg, setDescMsg] = React.useState('');
	// biome-ignore lint/correctness/useExhaustiveDependencies: reseed when the slide changes.
	React.useEffect(() => { setDescDraft(curDescription); setDescAiDraft(false); setDescMsg(''); }, [curDescription, visit]);
	const commitDescription = () => { if (!descAiDraft) commit('alt', descDraft, curDescription); };
	const confirmDescription = () => { setDescAiDraft(false); commit('alt', descDraft, curDescription); };
	const generateDesc = async () => {
		setDescBusy(true); setDescMsg('');
		try {
			const r = await generateDescription(chunk, deckOutputLang(source));
			if (r.status === 'ok') { setDescDraft(r.text); setDescAiDraft(true); }
			else if (r.status === 'offline') setDescMsg('Connect a cloud model in Mastro to generate — the on-device tier isn’t trusted for accessibility text.');
			else if (r.status === 'blocked') setDescMsg(r.note);
			else setDescMsg('Add some slide content first — there’s nothing to describe yet.');
		} finally { setDescBusy(false); }
	};
	// A description must be accurate, so generation requires the CLOUD tier (the tiny
	// on-device model isn't trusted for accessibility text). When no cloud model is
	// connected, offer a one-tap Connect right here — the same affordance Foundry
	// gives — instead of a dead-end "go to Mastro" message. `connectOpenRouter`
	// begins the OAuth redirect and the app resumes it on return (resumePendingAuth).
	const cloudReady = useMastroStatus().openRouterReady;
	const connectCloud = async () => {
		setDescMsg('');
		try {
			await connectOpenRouter();
		} catch {
			setDescMsg('Couldn’t start the connect flow — open Settings to connect a cloud model.');
		}
	};

	// "Reset" baseline — the slide chunk as it was when settings opened on THIS
	// slide, so one click reverts every edit made this session (note + all class
	// controls) to the original. Snapshot on open / slide change only, NOT on edit, so
	// the baseline stays fixed while the author experiments. A restore replaces the
	// slide wholesale (bytes-identical to the original), preserving every token.
	// On a cold open this component mounts only once its code has arrived; the loading shell
	// recorded the slide at the moment the panel opened, so start from that (then clear it, so a
	// later open cannot reuse it). Read here, cleared in the effect below: an initializer must stay pure.
	const [shellBaseline] = React.useState(() => {
		const b = baselineRef?.current;
		return b && b.slide === slideNumber && b.deckId === deckId ? b.chunk : null;
	});
	// Keyed by DECK, slide and open, and moved during render (React's "adjust state when a value changes"
	// pattern), not in an effect: an effect left one render comparing the new slide with the OLD baseline,
	// so the header's reset flashed enabled on every slide change, and it never re-fired on a deck switch
	// that kept the slide number, so a reset on deck B wrote back deck A's slide (both found by the checker
	// on #3222). The shell's baseline seeds only the first key, and is consumed once.
	const baseKey = `${deckId ?? ''}|${slide}|${open ? 1 : 0}`;
	const [base, setBase] = React.useState(() => ({ key: baseKey, chunk: shellBaseline ?? chunk }));
	if (base.key !== baseKey) setBase({ key: baseKey, chunk });
	const original = base.key === baseKey ? base.chunk : chunk;
	React.useEffect(() => {
		if (baselineRef) baselineRef.current = null;
	}, [baselineRef]);
	const dirty = chunk !== original;
	// The pane's header draws the reset (PanelResetButton, §3d of 2026-11-15-one-side-pane.md); this
	// body owns the baseline, so it tells the header whether there is anything to reset and how.
	const resetRef = React.useRef<() => void>(() => {});
	React.useEffect(() => {
		onResetChange?.({ dirty, reset: () => resetRef.current() });
	}, [dirty, onResetChange]);
	React.useEffect(() => () => onResetChange?.(null), [onResetChange]);
	const resetSlide = () => { if (dirty) { setNoteDraft(slideNote(original, 'note')); setSayDraft(slideNote(original, 'say')); setDescDraft(slideNote(original, 'alt')); setHandoutDraft(slideNote(original, 'handout')); onMutate(() => original); } };

	resetRef.current = resetSlide;
	const tokens = React.useMemo(() => getClassTokens(chunk), [chunk]);
	const editable = React.useMemo(() => canEditClass(chunk), [chunk]);
	const has = (t: string) => tokens.includes(t);
	const component = tokens[0] ?? '';
	const entry = catalog.find((c) => c.name === component);
	const ev = React.useMemo(() => new Set(entry?.effectiveVariants ?? []), [entry]);
	// A semi-universal control shows when the layout accepts it — or when the slide is
	// bare markdown (no catalog entry), where universals are all that apply.
	const accepts = (t: string) => !entry || ev.has(t);

	// The pure mutators, each committing against the freshest chunk.
	const groupSet = (members: string[], token: string | null) => onMutate((c) => setGroupToken(c, members, token));
	const toggle = (t: string) => onMutate((c) => toggleToken(c, t));
	// A SWITCH row (lib/core/switches.mjs): `hidden` is what the slide actually shows — the deck's
	// `class:` tokens with the slide's own, through the one precedence (`with-X` > `no-X` > `silent`).
	// Flipping it writes the least the slide needs: `no-X` when the deck shows the band, `with-X` when
	// the deck (or the slide's `silent`) hides it, and neither when the slide's wish IS the deck's.
	// With no switch token, the page number follows what the ENGINE does: the deck's `pagination:` and
	// the layout's own default (title, divider and closing show none), by lib/core/pagination.js, the
	// rule the engine uses. The other rows read the switch itself: `with-progress` cannot make a rail
	// in a deck with no divider, nor `with-logo` a logo the deck never set, so those rows say what the
	// slide ASKS for and their help says when the band exists at all.
	// The page-number fallback is lib/core/pagination.js `slidePaginates`, restated over the same
	// generated table: that file has requires of its own, which the dev server's CJS shim refuses.
	const shownWith = (name: string, list: string[]) =>
		switchOn(name, list, name !== 'pagination' || (!list.some((t) => NO_PAGINATION.includes(t)) && paginateOn(getFrontMatter(source, 'pagination'))));
	const switchHidden = (name: string) => !shownWith(name, [...deck.classTokens, ...tokens]);
	const setSwitchHidden = (name: string, hide: boolean) => onMutate((c) => {
		const own = getClassTokens(c).filter((t) => t !== `no-${name}` && t !== `with-${name}`);
		const baselineHidden = !shownWith(name, [...deck.classTokens, ...own]);
		return setClassTokens(c, hide === baselineHidden ? own : [...own, hide ? `no-${name}` : `with-${name}`]);
	});

	// Provenance (needs the whole deck for the deck-wide default). Memoized —
	// each re-parses the deck's front matter, and this body re-runs on every
	// keystroke while the panel is open.
	const canvas = React.useMemo(() => canvasProvenance(chunk, source), [chunk, source]);
	const finish = React.useMemo(() => finishProvenance(chunk, source), [chunk, source]);
	const deck = React.useMemo(() => deckDefaults(source), [source]);

	// The CONTENT switches (switch-controls.ts): one Auto / On / Off row each. Auto writes neither
	// token, so the slide follows the deck — its `class:`, or for callouts its `callout:` line — and
	// the hint names the deck's word when it set one. On or Off writes that token even when the deck
	// says the same, so the slide keeps its choice if the deck changes. A row shows where the layout takes
	// the switch (`effectiveVariants`); callouts show on a chart, or on a slide that writes one; the
	// row label on a slide with a table. When the DECK says `with-X`, a slide's `no-X` loses (the one
	// precedence, `with-X` > `no-X`), so the slide's Off is disabled and the row says why.
	const deckContentState = (s: ContentSwitch): SwitchState => {
		const word = s.register ? getFrontMatter(source, s.register)?.trim() : '';
		return switchState(s.name, [...deck.classTokens, ...(word === 'off' ? [`no-${s.name}`] : word === 'on' ? [`with-${s.name}`] : [])]);
	};
	const setContentSwitch = (s: ContentSwitch, v: SwitchState) => onMutate((c) => setClassTokens(c, withSwitchState(s.name, getClassTokens(c), v)));
	const contentWord = (s: ContentSwitch, v: 'on' | 'off') => (v === 'on' ? (s.on ?? 'On') : (s.off ?? 'Off'));
	const contentRows = CONTENT_SWITCHES.filter((s) =>
		switchState(s.name, tokens) !== null || (s.name === 'callout' ? entry?.bucket === 'chart' || /@(callout|legend)\{/.test(chunk) : s.name === 'row-label' ? /^\s*\|.*\|/m.test(chunk) : accepts(`no-${s.name}`)));

	// Finish: the SAME shared selector the deck Inspector uses (CatalogSelect), fed
	// the shared finish groups — Auto (only when the deck sets one) + None heads,
	// then the catalog presets and your saved finishes, each with its swatch preview.
	const finishInherits = finish.deckValue ?? 'none';
	const finishValue = inheritValue(finish.state === 'on' ? finish.value : has('no-finish') ? 'none' : null, finishInherits);
	const finishGroups = inheritGroups(
		finishSelectGroups({ heads: [{ value: 'none', label: 'None', swatch: finishSwatchFor('none') }], saved: savedFinish, savedValue: (n) => n }),
		{ value: finishInherits },
	);
	const onFinish = (v: string) => onMutate((c) => setFinish(c, v === INHERIT ? null : v));
	// Finish strength and mask — restraint over whatever finish this slide wears (the per-slide override of the deck
	// `finish:` line's strength and mask; lib/core/resolve-finish.js). Two axes, each Auto = follow the deck.
	const finishStrength = React.useMemo(() => finishAxisProvenance(chunk, source, 'strength'), [chunk, source]);
	const finishMask = React.useMemo(() => finishAxisProvenance(chunk, source, 'mask'), [chunk, source]);
	const maskLabel = (m?: string): string => (!m ? "Finish's own" : m === 'clear' ? 'Clear behind content' : m === 'open' ? 'No mask' : m === 'clear-footer' ? 'Clear the footer' : m === 'clear-hero' ? 'Clear footer and hero' : `Window · ${FINISH_SPOT_LABEL[m.slice(5)] ?? m}`);
	const finishMaskGroups = inheritGroups([{ options: FINISH_MASKS.map((m) => ({ value: m, label: maskLabel(m) })) }], finishMask.deckValue ? { value: finishMask.deckValue } : { label: maskLabel() });
	const onFinishStrength = (v: string | null) => onMutate((c) => setFinishAxis(c, 'strength', v));
	const onFinishMask = (v: string) => onMutate((c) => setFinishAxis(c, 'mask', v === '__inherit__' ? null : v));
	// Card tags — the deck `card-tag:` register's per-slide override (lib/core/resolve-card-tag.js), on
	// the layouts that draw a tag. Four axes, each Auto = follow the deck, then the component.
	const showsCardTag = (CARD_TAG_LAYOUTS as readonly string[]).includes(component);
	const cardTag = React.useMemo(
		() => Object.fromEntries(CARD_TAG_ROWS.map((r) => [r.axis, cardTagProvenance(chunk, source, r.axis)])) as Record<CardTagAxis, ReturnType<typeof cardTagProvenance>>,
		[chunk, source],
	);
	const onCardTag = (axis: CardTagAxis, v: string) => onMutate((c) => setCardTag(c, axis, v === '__inherit__' ? null : v));
	// Image card — the deck `image-card:` register's per-slide override (lib/core/resolve-image-card.js),
	// on image slides only. Five axes, each Auto = follow the deck, then the layout's default.
	// `includes`, not `component`: the engine stamps the deck's words on any slide naming `image`.
	const showsImageCard = tokens.includes('image');
	const imageCard = React.useMemo(
		() => Object.fromEntries(IMAGE_CARD_ROWS.map((r) => [r.axis, imageCardProvenance(chunk, source, r.axis)])) as Record<ImageCardAxis, ReturnType<typeof imageCardProvenance>>,
		[chunk, source],
	);
	// A thin full-bleed card needs an ink or the theme's own ink is read against the photo. The photo
	// is read AHEAD, when an image slide opens or its card moves (the effect below), so that each
	// step of the Card backing slider decides the ink synchronously and writes it WITH the backing in
	// one edit: one Undo step, and an ink only for the opacity the card has at that step
	// (lib/core/card-ink.mjs, card-ink-pick.ts). `autoInkRef` is the ink this session wrote for the
	// slide, so it can be taken back out when the card is no longer thin; an ink the author sets is
	// never touched.
	const slideRef = React.useRef(slideNumber);
	slideRef.current = slideNumber;
	const chunkRef = React.useRef(chunk);
	chunkRef.current = chunk;
	const sourceRef = React.useRef(source);
	sourceRef.current = source;
	const pickRef = React.useRef<typeof import('./card-ink-pick') | null>(null);
	// Whether the read-ahead has landed for this slide: shown on the control, so a test (and a person
	// watching) can tell the next thin step will be one edit.
	const [behindReady, setBehindReady] = React.useState(false);
	const behindRef = React.useRef<{ slide: number; rgb: number[] } | null>(null);
	const autoInkRef = React.useRef<{ slide: number; ink: 'light' | 'dark' } | null>(null);
	// What the card's box and photo depend on: where it sits, how big, and which photo.
	// The composition is part of it: switching a slide between full-bleed and statement changes what the
	// card needs, and the read belongs to the composition it was taken under.
	const cardKey = `${tokens.filter((t) => /^(at-|card-(sm|md|lg)$|band$|compact$|mirror$|full-bleed$|statement$|clean$|split$|gallery$)/.test(t)).join(' ')}|${/!\[bg[^\]]*\]\([^)]*\)/.exec(chunk)?.[0] ?? ''}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the slide or its card geometry changes, not on every keystroke.
	React.useEffect(() => {
		behindRef.current = null;
		setBehindReady(false);
		if (!showsImageCard) return;
		let live = true;
		const at = slideNumber;
		void import('./card-ink-pick').then(async (pick) => {
			pickRef.current = pick;
			// The preview lags a slide switch; try again once if it still shows the other slide.
			for (const wait of [0, 700]) {
				if (wait) await new Promise((r) => setTimeout(r, wait));
				if (!live) return;
				const rgb = await pick.readBehindCard(chunkRef.current, at, sourceRef.current);
				if (!live) return;
				if (rgb) {
					behindRef.current = { slide: at, rgb };
					setBehindReady(true);
					return;
				}
			}
		});
		return () => {
			live = false;
		};
	}, [slideNumber, showsImageCard, cardKey]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: forget the session's pick when the slide changes.
	React.useEffect(() => {
		autoInkRef.current = null;
	}, [slideNumber]);
	const onImageCard = (axis: ImageCardAxis, v: string) => {
		if (axis === 'ink') autoInkRef.current = null; // the author chose: it is theirs now
		onMutate((c) => setImageCard(c, axis, v === '__inherit__' ? null : v));
	};
	const onBacking = (word: string | null) => {
		const at = slideNumber;
		const pick = pickRef.current;
		const behind = behindRef.current?.slide === at ? behindRef.current.rgb : null;
		if (pick && behind) {
			// The usual path: one edit carries the backing and the ink. `auto` is read ONCE, here, and the
			// updater never reads the ref: `settingsWrite` runs it on the current source and again on a
			// fresher one when an editor flush landed between, and a run that read a ref the first run had
			// already changed would orphan the session's ink. Every run is now the same pure function of its
			// chunk; each records its outcome on the ref, so the last run, the one that landed, is what stays.
			const auto = autoInkRef.current?.slide === at ? autoInkRef.current.ink : null;
			onMutate((c) => {
				const edit = pick.applyBacking(c, source, word, behind, auto);
				if (edit.picked) autoInkRef.current = { slide: at, ink: edit.picked };
				else if (edit.removed) autoInkRef.current = null;
				return edit.chunk;
			});
			return;
		}
		// The photo has not been read yet (the first moments on a slide): write the backing now and the
		// ink when the read lands, if the card is thin and still names no ink by then. That is two edits,
		// so two Undo steps, and only happens before the read-ahead has landed.
		onMutate((c) => setImageCard(c, 'backing', word));
		void (async () => {
			const mod = pick ?? (await import('./card-ink-pick'));
			const rgb = behind ?? (await mod.readBehindCard(chunk, at, source));
			if (!rgb || slideRef.current !== at) return;
			if (behindRef.current?.slide !== at) behindRef.current = { slide: at, rgb };
			onMutate((c) => {
				const late = mod.applyLateRead(c, source, rgb);
				if (late.picked) autoInkRef.current = { slide: at, ink: late.picked };
				return late.chunk;
			});
		})();
	};

	// Spectrum style (the deck `spectrum:` style word's per-slide override). Rainbow is the
	// default (clear the token); None / Solid accent write a `spectrum-*` token. When the
	// deck sets off/solid the head reads "Auto — <deck>"; otherwise it's the rainbow.
	const spectrum = React.useMemo(() => spectrumAxisProvenance(chunk, source, 'spectrum', 'style'), [chunk, source]);
	const spectrumInherits = activeSpectrum((spectrum.inheritable && spectrum.deckValue) || 'rainbow').name;
	const spectrumValue = inheritValue(spectrum.state === 'on' ? spectrum.value : null, spectrumInherits);
	// The rainbow is a per-slide choice too (`with-spectrum`, the restore token), so a slide in a
	// `spectrum: solid` deck can go back to it.
	const spectrumGroups = inheritGroups([{ options: catalogOptions(SPECTRA) }], { value: spectrumInherits });
	const onSpectrum = (v: string) => onMutate((c) => setSpectrumAxis(c, 'spectrum', 'style', v === '__inherit__' ? null : v));

	// The accent sub-family (bar placement / heading rule / eyebrow) — each an "override"
	// axis: a per-slide token wins over the deck; the DEFAULT value is the inherit/absence,
	// so it maps to the "__inherit__" head. Built from the same catalogs the deck picker uses.
	const overrideAxis = (
		prov: ReturnType<typeof ruleProvenance>,
		entries: { name: string; label: string; autoLabel?: string; swatch: NonNullable<CatalogOption['swatch']> }[],
		defaultName: string,
		active: (v: string | null | undefined) => { name: string },
		// The deck picker's library icon for this axis (option-glyphs.tsx), so both scopes draw the same one.
		glyph?: (name: string) => React.ReactNode,
	): { value: string; groups: CatalogGroup[] } => {
		const inherits = active(prov.inheritable ? prov.deckValue : defaultName).name;
		// Every value is a per-slide token, the default included: its restore token
		// (`spectrum-top`, `heading-rule-auto`, …) is how one slide returns to the default inside a
		// deck that set another value. Only the value Auto already gives leaves the list.
		const options = catalogOptions(entries, glyph);
		return { value: inheritValue(prov.state === 'on' ? prov.value : null, inherits), groups: inheritGroups([{ options }], { value: inherits }) };
	};
	const edgeProv = React.useMemo(() => spectrumAxisProvenance(chunk, source, 'spectrum', 'edge'), [chunk, source]);
	const edge = overrideAxis(edgeProv, SPECTRUM_EDGES, 'top', activeSpectrumEdge, glyphs('edge'));
	const onEdge = (v: string) => onMutate((c) => setSpectrumAxis(c, 'spectrum', 'edge', v === '__inherit__' ? null : v));
	const weightProv = React.useMemo(() => spectrumAxisProvenance(chunk, source, 'spectrum', 'weight'), [chunk, source]);
	const weight = overrideAxis(weightProv, SPECTRUM_WEIGHTS, 'regular', activeSpectrumWeight);
	const onWeight = (v: string) => onMutate((c) => setSpectrumAxis(c, 'spectrum', 'weight', v === '__inherit__' ? null : v));
	const ruleProv = React.useMemo(() => ruleProvenance(chunk, source), [chunk, source]);
	const ruleOpt = overrideAxis(ruleProv, HEADING_RULES, 'auto', activeHeadingRule);
	const onRule = (v: string) => onMutate((c) => setRule(c, v === '__inherit__' ? null : v));
	const eyebrowProv = React.useMemo(() => eyebrowProvenance(chunk, source), [chunk, source]);
	const eyebrowOpt = overrideAxis(eyebrowProv, EYEBROWS, 'plain', activeEyebrow);
	const onEyebrow = (v: string) => onMutate((c) => setEyebrow(c, v === '__inherit__' ? null : v));
	const headlineProv = React.useMemo(() => headlineProvenance(chunk, source), [chunk, source]);
	// Chart finish — its own axis rather than overrideAxis, because its default (`pigment`) is ALSO a
	// real per-slide choice: inside a `tone` deck, `chart-finish-pigment` is how one slide asks for the
	// default. So the head follows the deck and every OTHER finish stays in the list. Shown on chart
	// slides only.
	// Any token, not only the first: `_class: chart-finish-tone bar` is a chart slide too.
	const isChart = tokens.some((t) => catalog.find((c) => c.name === t)?.bucket === 'chart');
	const marksProv = React.useMemo(() => marksProvenance(chunk, source), [chunk, source]);
	const marksOpt = React.useMemo(() => {
		const deck = marksProv.inheritable ? marksProv.deckValue : DEFAULT_CHART_FINISH;
		// A slide token that restates the deck (`chart-finish-pigment` in a deck with no finish, or
		// the deck's own value) is what the head already says, so it selects the head.
		return { value: inheritValue(marksProv.state === 'on' ? marksProv.value : null, deck), groups: inheritGroups([{ options: catalogOptions(CHART_FINISHES) }], { value: deck }) };
	}, [marksProv]);
	const onMarks = (v: string) => onMutate((c) => setMarks(c, v === '__inherit__' ? null : v));
	const headlineOpt = overrideAxis(headlineProv, HEADLINE_ALIGNS, 'auto', activeHeadlineAlign, glyphs('align'));
	const onHeadline = (v: string) => onMutate((c) => setHeadline(c, v === '__inherit__' ? null : v));
	// Card spectrum STYLE — an off/rainbow/solid/duo/mono axis of its own, never copied from the slide
	// edge. Auto follows the deck; every catalog value is an explicit per-slide choice (off included). A Picker (not a Seg) keeps it consistent with the other accent pickers and
	// previews each fill.
	const cardProv = React.useMemo(() => spectrumAxisProvenance(chunk, source, 'card-spectrum', 'style'), [chunk, source]);
	const cardInherits = activeCardSpectrum(cardProv.inheritable ? cardProv.deckValue : 'off').name;
	const cardValue = inheritValue(cardProv.state === 'on' ? cardProv.value : has('no-card-spectrum') ? 'off' : null, cardInherits);
	const cardGroups = inheritGroups([{ options: catalogOptions(CARD_SPECTRA) }], { value: cardInherits });
	const onCard = (v: string) => onMutate((c) => setSpectrumAxis(c, 'card-spectrum', 'style', v === '__inherit__' ? null : v));
	// Card spectrum EDGE and WEIGHT — clean override axes (left / regular default). Only meaningful when
	// the stripe is on (own non-off OR inherited), so their Rows are shown only then.
	const cardEdgeProv = React.useMemo(() => spectrumAxisProvenance(chunk, source, 'card-spectrum', 'edge'), [chunk, source]);
	const cardEdge = overrideAxis(cardEdgeProv, CARD_SPECTRUM_EDGES, 'left', activeCardSpectrumEdge, glyphs('edge'));
	const onCardEdge = (v: string) => onMutate((c) => setSpectrumAxis(c, 'card-spectrum', 'edge', v === '__inherit__' ? null : v));
	const cardWeightProv = React.useMemo(() => spectrumAxisProvenance(chunk, source, 'card-spectrum', 'weight'), [chunk, source]);
	const cardWeight = overrideAxis(cardWeightProv, SPECTRUM_WEIGHTS, 'regular', activeSpectrumWeight);
	const onCardWeight = (v: string) => onMutate((c) => setSpectrumAxis(c, 'card-spectrum', 'weight', v === '__inherit__' ? null : v));
	const cardRailOn = cardProv.state === 'on' || cardProv.state === 'inherited';
	// Trim spectrum — a style axis of its own (Quiet / Rainbow / Solid / Duo / Mono), never the slide edge's.
	// Auto follows the deck; every catalog value is an explicit per-slide choice.
	const trimProv = React.useMemo(() => spectrumAxisProvenance(chunk, source, 'trim-spectrum', 'style'), [chunk, source]);
	const trimInherits = activeTrimSpectrum(trimProv.inheritable ? trimProv.deckValue : 'quiet').name;
	const trimValue = inheritValue(trimProv.state === 'on' ? trimProv.value : has('trim-spectrum-quiet') ? 'quiet' : null, trimInherits);
	const trimGroups = inheritGroups([{ options: catalogOptions(TRIM_SPECTRA) }], { value: trimInherits });
	const onTrim = (v: string) => onMutate((c) => setSpectrumAxis(c, 'trim-spectrum', 'style', v === '__inherit__' ? null : v));

	// Motion — three axes for a chart on THIS slide, each overriding the matching deck default.
	// PLAY (Auto / On / Off), STYLE (Auto / Build / Together / Rise), SPEED (Auto / Slow / …).
	const motionPlayProv = React.useMemo(() => motionPlayProvenance(chunk, source), [chunk, source]);
	const motionStyleProv = React.useMemo(() => motionStyleProvenance(chunk, source), [chunk, source]);
	const motionSpeedProv = React.useMemo(() => motionSpeedProvenance(chunk, source), [chunk, source]);
	const motionPlayValue = motionPlayProv.state === 'on' ? 'on' : motionPlayProv.state === 'off' ? 'off' : null;
	const onMotionPlay = (v: string | null) => onMutate((c) => setMotionPlay(c, v as 'on' | 'off' | null));
	const motionStyleInherits = activeMotionStyle(motionStyleProv.inheritable ? motionStyleProv.deckValue : 'build').name;
	const motionStyleValue = inheritValue(motionStyleProv.state === 'on' ? motionStyleProv.value : null, motionStyleInherits);
	const motionStyleGroups = inheritGroups([{ options: catalogOptions(MOTION_STYLE_ENTRIES) }], { value: motionStyleInherits });
	const onMotionStyle = (v: string) => onMutate((c) => setMotionStyle(c, v === '__inherit__' ? null : v));
	const motionSpeedInherits = activeMotionSpeed(motionSpeedProv.inheritable ? motionSpeedProv.deckValue : 'auto').name;
	const motionSpeedValue = inheritValue(motionSpeedProv.state === 'on' ? motionSpeedProv.value : null, motionSpeedInherits);
	const motionSpeedGroups = inheritGroups([{ options: catalogOptions(MOTION_SPEED_ENTRIES, glyphs('speed')) }], { value: motionSpeedInherits });
	const onMotionSpeed = (v: string) => onMutate((c) => setMotionSpeed(c, v === '__inherit__' ? null : v));

	// Decoration — the featured tint / mark phrases from the generated group. Each is a
	// single-select; applying one clears the other members of its kind (tints also clear
	// any `at-*` placement + `no-treatment`).
	const decor = groups.decoration ?? [];
	const tints = decor.filter((p) => p.includes('tint-'));
	const marks = decor.filter((p) => p.includes('mark-'));
	const phraseActive = (list: string[]) => list.find((p) => p.split(/\s+/).every((t) => has(t))) ?? null;
	// Apply one phrase from a kind (tint/mark), clearing the others OF THAT KIND. The
	// phrases carry their own `at-*` placement, so `remove` already sheds a departing
	// tint's placement — we do NOT blanket-strip every `at-*`, which would clobber a
	// hand-authored placement on an unrelated (e.g. mark) token.
	const applyPhrase = (list: string[], phrase: string | null) => onMutate((c) => {
		const remove = new Set(list.flatMap((p) => p.split(/\s+/)));
		let kept = getClassTokens(c).filter((t) => !remove.has(t) && t !== 'no-treatment');
		if (phrase) kept = kept.concat(phrase.split(/\s+/));
		return setClassTokens(c, kept);
	});
	// The deck's own tint / mark tokens (its `class:`), which only `no-treatment` clears on one slide.
	const deckTreated = deck.classTokens.some((t) => /^(tint|mark)-/.test(t)) || has('no-treatment');
	const decorLabel = (phrase: string) => cap(phrase.split(/\s+/)[0].replace(/^(tint|mark)-/, ''));

	// The emitted line, with inherited deck tokens ghosted after the authored ones.
	const inheritedGhost = [
		...deck.classTokens.filter((t) => !tokens.includes(t)),
		...(finish.state === 'inherited' ? [`finish-${deck.finish}`] : []),
	];
	const scaleAxis = axes.scale ?? [];
	const toneAxis = axes.tone ?? groups.tone ?? [];
	const stateGroup = groups.state ?? [];

	// Marker SHAPE pickers — the deck `stamp-shape:` / `status-shape:` registers' per-slide override.
	// Orthogonal to WHICH marker shows (the chips above): these pick the shape it renders
	// in. Provenance-aware, so an inherited deck default reads as "Auto — <name>" and a
	// per-slide pick overrides it. The boardroom subset leads; the wider range follows.
	const stampShapes = vocab.stampShapes ?? { boardroom: [], range: [] };
	const hasStampShapes = stampShapes.boardroom.length > 0 || stampShapes.range.length > 0;
	const stampShape = React.useMemo(() => stampShapeProvenance(chunk, source), [chunk, source]);
	const stampInherits = (stampShape.inheritable && stampShape.deckValue) || DEFAULT_STAMP_SHAPE;
	const stampShapeValue = inheritValue(stampShape.state === 'on' ? stampShape.value : null, stampInherits);
	const stampShapeGroups = inheritGroups(
		[
			{ label: 'Boardroom', options: stampShapes.boardroom.map((n) => ({ label: cap(n), value: n, icon: optionGlyph('stamp-shape', n) })) },
			...(stampShapes.range.length ? [{ label: 'More', options: stampShapes.range.map((n) => ({ label: cap(n), value: n, icon: optionGlyph('stamp-shape', n) })) }] : []),
		],
		{ value: stampInherits },
	);
	const onStampShape = (v: string) => onMutate((c) => setStampShape(c, v === INHERIT ? null : v));

	const statusShapeTokens = vocab.statusShapes ?? [];
	const statusShape = React.useMemo(() => statusShapeProvenance(chunk, source, statusShapeTokens), [chunk, source, statusShapeTokens]);
	const statusShapeInherits = (statusShape.inheritable && statusShape.deckValue) || DEFAULT_STATUS_SHAPE;
	const statusShapeValue = inheritValue(statusShape.state === 'on' ? statusShape.value : null, statusShapeInherits);
	const statusShapeGroups = inheritGroups(
		[{ options: statusShapeTokens.map((t) => { const n = t.replace('tone-', ''); return { label: cap(n), value: n, icon: optionGlyph('status-shape', n) }; }) }],
		{ value: statusShapeInherits },
	);
	const onStatusShape = (v: string) => onMutate((c) => setStatusShape(c, v === INHERIT ? null : v, statusShapeTokens));

	const cur = (members: readonly string[]): string | null => tokens.find((t) => members.includes(t)) ?? null;

	// Dynamic pill-tabs — de-crowd the panel WITHOUT hiding controls behind empty tabs:
	// each tab renders ONLY when it has content to show. Look is the general default;
	// Status / Decoration appear only when the deck's vocabulary carries those markers;
	// Chrome + Notes are always applicable. When the slide's `_class` isn't round-trippable
	// (not editable), only Notes shows. The active tab is derived so it self-heals when the
	// slide changes and the current tab no longer applies (falls back to the first).
	const hasStatus = stateGroup.length > 0 || toneAxis.length > 0;
	const hasDecoration = tints.length > 0 || marks.length > 0;
	// Status + Decoration were two tabs for one idea: both stamp something ONTO the slide
	// on top of its content. They merge into MARKS, with a section head each saying which
	// is which — a state badge carries meaning, a tint does not. That also frees the deck
	// panel to rename its own header/footer tab to Chrome, so the two scopes finally use
	// one vocabulary instead of each other’s word (StudioShell.tsx `deckSections`).
	//
	// ORDER IS REACH, left to right, the same claim the deck strip makes: Look, then the
	// note you type on nearly every slide, then the furniture, the overlays, the accent
	// refinement, the animation, and the review layer last.
	const hasMarks = hasStatus || hasDecoration;

	// The sections, as DATA and in REACH ORDER — ONE list, so the pill-tabs, the list view
	// and a search can no longer disagree about what exists or what order it comes in. The
	// tab strip and the bodies were two hand-kept orders until this pass (the strip read
	// Look · Notes · Chrome · Marks · Accent · Motion · Comments, the bodies were written in
	// another), which only went unnoticed because exactly one of them rendered at a time.
	//
	// `keywords` are what a person would type to find the SECTION rather than one of its
	// rows — matching one shows the section entire.
	// The four controls the BASIC tier shows, as elements so the Basic list and their home
	// sections render the SAME control (HARD RULE #15). Canvas, type scale and Clean slide only
	// exist on an editable slide; the note exists on every slide.
	const canvasRow = (
		<Row label="Canvas" hint={canvas.state === 'auto' && canvas.deckValue ? `${canvas.deckValue} · deck` : undefined} desc="Light or dark, for this slide alone." help={<><strong>Auto</strong> follows the deck (or the site). <strong>Light</strong> or <strong>Dark</strong> pins THIS slide regardless — so a bright slide can sit inside a dark deck, or the reverse.</>}>
			<Seg
				ariaLabel="Slide canvas"
				value={canvas.state === 'auto' ? null : canvas.state}
				onChange={(v) => onMutate((c) => setCanvas(c, (v ?? 'auto') as Canvas))}
				options={[{ label: 'Auto', value: null }, { label: 'Light', value: 'light' }, { label: 'Dark', value: 'dark' }]}
			/>
		</Row>
	);
	const scaleRow = (
		<Row label="Type scale" desc="Sizes all the text on this slide together." help={<><strong>M</strong> is the deck default. Step up to fill a sparse slide or to land a big statement — it scales every text role at once, so the hierarchy holds.</>}>
			<Seg
				ariaLabel="Type scale"
				value={cur(scaleAxis)}
				onChange={(v) => groupSet(scaleAxis, v)}
				options={[{ label: 'M', value: null }, { label: 'L', value: 'scale-l' }, { label: 'XL', value: 'scale-xl' }, { label: '2XL', value: 'scale-2xl' }]}
			/>
		</Row>
	);
	const cleanRow = (
		<Row label="Clean slide" hint="hide chrome" desc="Hide header, footer, page number and rail." help={<>All four at once — for a full-bleed slide that should carry no furniture. Any one comes back with its own switch below.</>}><Switch label="Silent — hide header, footer, pagination" on={has('silent')} onClick={() => toggle('silent')} /></Row>
	);
	// Each note is a labeled textarea named for where its words show up. A `SettingsBlock`, not a `Row`, so a search
	// still finds it by name and the Notes section still collapses when a query matches none of them.
	const noteHead = (icon: React.ReactNode, title: string, where: string) => (
		// The title never breaks; the destination wraps under it when a control shares the row (the alt text's Generate).
		<span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[12.5px] font-semibold text-foreground">
			{icon}
			<span className="whitespace-nowrap">{title}</span>
			<span className="font-normal text-muted-foreground">{where}</span>
		</span>
	);
	const noteHint = (text: React.ReactNode) => <p className="mt-1 mb-2 text-[11px] leading-snug text-muted-foreground">{text}</p>;
	const noteArea = 'w-full resize-none rounded-lg border bg-background p-3 text-[13px] leading-relaxed text-foreground outline-none focus:border-[var(--accent)]';
	const noteBlock = (
		<SettingsBlock terms="speaker notes note presenter present off-slide">
			{noteHead(<Presentation className="size-3.5 text-[var(--accent)]" />, 'Speaker notes', 'for you, while you present')}
			{/* Yours alone: the note is not a narration source. It used to be (it outranked the slide's own content),
			    which is how a private remark reached a recipient's caption track; see narration-resolve.ts. */}
			{noteHint(<>Shown beside the slide in Present and exported to the PDF and PPTX notes field. Never read aloud, never in the captions. Written as <code className="font-mono">@note{'{…}'}</code>.</>)}
			<textarea
				value={noteDraft}
				onChange={(e) => setNoteDraft(e.target.value)}
				onBlur={commitNote}
				aria-label="Speaker notes for this slide"
				placeholder="What you'll say on this slide."
				className={cn(noteArea, 'min-h-[120px] border-border')}
			/>
		</SettingsBlock>
	);
	const sectionDefs: { value: string; label: string; keywords: string; body: () => React.ReactNode }[] = [
		// LOOK — identity + surface for this one slide (the accent/spectrum family
		// lives in Brand, mirroring the deck Inspector).
		...(editable ? [{
			value: 'look',
			label: 'Look',
			keywords: 'appearance styling visual surface',
			body: () => (
						<div className="py-1">
							<TabIntro>How this one slide looks — its canvas, text size, and finish. The deck decides anything you don't set here.</TabIntro>
							{canvasRow}
							{scaleRow}
							<Row label="Finish" hint={finish.state === 'inherited' ? 'from deck' : undefined} desc="The finish behind this slide." help={<>A soft gradient or grain painted behind the content. It comes from the deck unless you override it here.</>}>
								<CatalogSelect ariaLabel="Slide finish" value={finishValue} onValueChange={onFinish} groups={finishGroups} className="w-full" />
							</Row>
							{isChart && (
								<Row label="Marks" hint={marksProv.state === 'inherited' ? 'from deck' : undefined} desc="How this chart spends its color." find="chart finish pigment etch tone color" help={<><strong>Pigment</strong> puts the color in the body (the default), <strong>Etch</strong> in the line, <strong>Tone</strong> in stepped shades of one hue. Choosing one here overrides the deck's finish for this slide. Written as <code>_class: chart-finish-*</code>.</>}>
									<Picker ariaLabel="Marks" value={marksOpt.value} onChange={onMarks} groups={marksOpt.groups} />
								</Row>
							)}
							{finish.state !== 'off' && (
								<>
									<Row label="Finish strength" hint={finishStrength.state === 'inherited' ? `${finishStrength.deckValue === 'full' ? '100' : finishStrength.deckValue}% · deck` : undefined} desc="Dims the finish on this slide." find="finish strength dim fade restraint opacity" help={<>Pulls the finish back without changing it. <strong>Auto</strong> follows the deck's <code>finish:</code> line, then the finish's own setting. Written as <code>_class: finish-40</code>.</>}>
										<Seg
											ariaLabel="Finish strength"
											value={finishStrength.state === 'on' ? (finishStrength.value ?? null) : null}
											onChange={onFinishStrength}
											options={[{ label: 'Auto', value: null }, { label: '20', value: '20' }, { label: '40', value: '40' }, { label: '60', value: '60' }, { label: '80', value: '80' }, { label: '100', value: 'full' }]}
										/>
									</Row>
									<Row label="Finish mask" hint={finishMask.state === 'inherited' ? 'from deck' : undefined} desc="Where the finish shows on this slide." find="finish mask clear spotlight window" help={<><strong>Clear behind content</strong> keeps the words on clean canvas; a <strong>Window</strong> shows the finish in one spot only; <strong>No mask</strong> discards a finish's own clearance.</>}>
										<Picker ariaLabel="Finish mask" value={inheritValue(finishMask.state === 'on' ? finishMask.value : null, finishMask.deckValue)} onChange={onFinishMask} groups={finishMaskGroups} />
									</Row>
								</>
							)}
							{showsCardTag &&
								CARD_TAG_ROWS.map((row) => {
									const p = cardTag[row.axis];
									return (
										<Row key={row.axis} label={row.label} hint={p.state === 'inherited' ? 'from deck' : undefined} desc={row.desc} find={row.find} help={row.help}>
											<CatalogSelect
												ariaLabel={row.label}
												value={inheritValue(p.state === 'on' ? p.value : null, p.deckValue)}
												onValueChange={(v) => onCardTag(row.axis, v)}
												className="w-full"
												groups={inheritGroups(
													[{ options: CARD_TAG_AXES[row.axis].map((w) => ({ value: w, label: cardTagOptionLabel(w), icon: tagGlyph(row.axis, w) })) }],
													p.deckValue ? { value: p.deckValue } : { label: "Layout's own" },
												)}
											/>
										</Row>
									);
								})}
							{/* `loose` retired 2026-07-03; `compact` is now a lone toggle. */}
							{accepts('compact') && (
								<Row label="Compact" hint="tighter spacing" desc="Tighter spacing between elements.">
									<Switch label="Compact spacing" on={has('compact')} onClick={() => toggle('compact')} />
								</Row>
							)}
							{accepts('accent') && <Row label="Accent" desc="Emphasize this layout's key element." help={<>Picks out whatever this layout treats as its focal element and paints it in the palette accent.</>}><Switch label="Accent treatment" on={has('accent')} onClick={() => toggle('accent')} /></Row>}
						</div>
			),
		}] : []),
		// IMAGE — the text card on a photo slide; only on `image` slides, and next to Look because
		// on one of those it is the setting an author reaches for first.
		...(editable && showsImageCard ? [{
			value: 'image',
			label: 'Image',
			keywords: 'image photo picture full-bleed statement card text placement opacity ink size compact',
			body: () => (
						<div className="py-1">
							<TabIntro>The text card over the photo. It moves on <code>full-bleed</code> and <code>statement</code>, the two layouts that float the words over the picture. Auto follows the deck's Image settings.</TabIntro>
							{IMAGE_CARD_ROWS.map((row) => {
								const p = imageCard[row.axis];
								if (row.axis === 'backing') {
									return (
										<Row key={row.axis} label={row.label} hint={p.state === 'inherited' ? 'from deck' : undefined} desc={row.desc} find={row.find} help={row.help}>
											<CardBackingControl
												ariaLabel={`Slide ${row.label.toLowerCase()}`}
												word={p.state === 'on' ? p.value : undefined}
												inheritedWord={p.deckValue}
												autoLabel={p.deckValue ? `Auto: ${imageCardOptionLabel(p.deckValue)}` : `Auto: ${IMAGE_CARD_DEFAULT_LABEL.backing}`}
												onChange={onBacking}
												inkReady={behindReady}
											/>
										</Row>
									);
								}
								return (
									<Row key={row.axis} label={row.label} hint={p.state === 'inherited' ? 'from deck' : undefined} desc={row.desc} find={row.find} help={row.help}>
										<CatalogSelect
											ariaLabel={`Slide ${row.label.toLowerCase()}`}
											value={inheritValue(p.state === 'on' ? p.value : null, p.deckValue ?? (row.axis === 'ink' ? null : imageCardWords(row.axis)[0]))}
											onValueChange={(v) => onImageCard(row.axis, v)}
											className="w-full"
											// Ink has no default word (each layout picks its own); every other axis
											// inherits its first word, the kernel's default, when the deck sets none.
											groups={inheritGroups(
												[{ options: imageCardWords(row.axis).map((w) => ({ value: w, label: imageCardOptionLabel(w), icon: imageGlyph(row.axis, w) })) }],
												p.deckValue ? { value: p.deckValue } : row.axis === 'ink' ? { label: IMAGE_CARD_DEFAULT_LABEL.ink } : { value: imageCardWords(row.axis)[0] },
											)}
										/>
									</Row>
								);
							})}
						</div>
			),
		}] : []),
		// NOTES
		{
			value: 'notes',
			label: 'Asides',
			keywords: 'notes annotation commentary',
			body: () => (
						<div className="py-2">
							<TabIntro>Four asides: words that travel with the slide, each named for where they show up. None of them appears on the slide itself.</TabIntro>
							{noteBlock}

							{/* SAY — the voice and the captions. It REPLACES the generated narration rather than merging
							    with it: say line → chart → projection, for read-aloud, read-along and the export `.vtt`.
							    `caption` stays in the search terms: an author who knew the old key should still find it. */}
							<SettingsBlock terms="say voice captions read aloud narration spoken vtt read-along caption" separated>
								{noteHead(<Volume2 className="size-3.5 text-[var(--accent)]" />, 'Say', 'voice and captions')}
								{noteHint(<>The exact words this slide speaks: read-aloud, read-along and the export <code className="font-mono">.vtt</code>. It replaces the narration generated from the slide; leave it empty to use that. Written as <code className="font-mono">@say{'{…}'}</code>.</>)}
								<textarea
									value={sayDraft}
									onChange={(e) => setSayDraft(e.target.value)}
									onBlur={commitSay}
									aria-label="Say (voice and captions) for this slide"
									placeholder="e.g. “Revenue grew forty percent across three quarters.”"
									className={cn(noteArea, 'min-h-[84px] border-border')}
								/>
							</SettingsBlock>

							{/* ALT TEXT — what is ON the slide, for someone who cannot see it: the PPTX image alt text and
							    the HTML aria description. `description` stays in the search terms: an author who knew the
							    old `describe:` key should still find the field that replaced it. */}
							<SettingsBlock terms="alt text accessibility description screen reader wcag" separated>
								<div className="flex items-center justify-between gap-2">
									{noteHead(<SrDescriptionIcon className="size-3.5 text-[var(--accent)]" />, 'Alt text', 'for someone who cannot see the slide')}
									{cloudReady ? (
										<Tip label="Draft a text alternative from this slide (you review & confirm before it's used)"><button
											type="button"
											onClick={generateDesc}
											disabled={descBusy}
											className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-50"
										>
											<Sparkles className="size-3" />{descBusy ? 'Generating…' : 'Generate'}
										</button></Tip>
									) : (
										// No cloud model yet — descriptions need the trusted cloud tier, so offer a
										// one-tap Connect here (Foundry's affordance) instead of a dead-end message.
										<Tip label="Connect a cloud model (OpenRouter) to draft descriptions with AI"><button
											type="button"
											onClick={connectCloud}
											aria-label="Connect a cloud model for AI descriptions"
											className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--on-accent,#fff)] hover:opacity-90"
										>
											<Cloud className="size-3" />Connect AI
										</button></Tip>
									)}
								</div>
								{noteHint(<>An objective equivalent of what is on the slide (WCAG 1.1.1). Read by screen readers and exported as the PPTX alt text. Never spoken or shown on the slide. Written as <code className="font-mono">@alt{'{…}'}</code>.</>)}
								<textarea
									value={descDraft}
									onChange={(e) => { setDescDraft(e.target.value); setDescAiDraft(false); }}
									onBlur={commitDescription}
									aria-label="Alt text for this slide"
									placeholder="What's on this slide, objectively — e.g. “A bar chart: revenue rising 40% across three quarters.”"
									className={cn(noteArea, 'min-h-[84px]', descAiDraft ? 'border-[var(--accent)]' : 'border-border')}
								/>
								{descAiDraft && (
									<div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[11.5px] text-[var(--text-heading)]">
										<span className="flex items-start gap-1.5"><Sparkles className="mt-0.5 size-3.5 shrink-0 text-[var(--accent)]" />AI draft — read it against the slide, then confirm. Unconfirmed text isn't exported.</span>
										<button type="button" onClick={confirmDescription} className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-90"><Check className="size-3" />Use it</button>
									</div>
								)}
								{descMsg && <p aria-hidden="true" className="mt-2 text-[11px] leading-snug text-[var(--warn,#9a6a00)]">{descMsg}</p>}
								<Announce message={descMsg} />
							</SettingsBlock>

							{/* HANDOUT — for someone reading the deck alone, later: the handout PDF and the player's read
							    view. `reader` stays in the search terms for an author who knew the old key. */}
							<SettingsBlock terms="handout read view reader leave-behind" separated>
								{noteHead(<BookOpen className="size-3.5 text-[var(--accent)]" />, 'Handout', 'for someone reading alone, later')}
								{noteHint(<>Printed under the slide in the handout PDF and shown in the read view. Use it for what the slide leaves to you in the room. Written as <code className="font-mono">@handout{'{…}'}</code>.</>)}
								<textarea
									value={handoutDraft}
									onChange={(e) => setHandoutDraft(e.target.value)}
									onBlur={commitHandout}
									aria-label="Handout for this slide"
									placeholder="e.g. “Measured over 30 days; the cohort is in the appendix.”"
									className={cn(noteArea, 'min-h-[84px] border-border')}
								/>
							</SettingsBlock>

							{!editable && (
								<SettingsBlock terms="hand authored class read only yaml" className="mt-3 flex items-start gap-2 rounded-lg border border-border bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-muted-foreground">
									<Info className="mt-0.5 size-3.5 shrink-0 text-[var(--accent)]" />
									This slide's <code className="font-mono">_class</code> is hand-authored in a form the editor won't rewrite ({{ 'array-form': 'a YAML array', record: 'a slide record', duplicate: 'set in more than one place', nested: 'a comment inside a quote or a list', deck: 'a deck-wide setting', compound: 'one comment holding a second setting, which the class swallows' }[readClassDirective(chunk).reason ?? 'duplicate']}), so the look/status controls are hidden. Edit it directly in the markdown.
								</SettingsBlock>
							)}
						</div>
			),
		},
		// CHROME
		...(editable ? [{
			value: 'chrome',
			label: 'Chrome',
			keywords: 'furniture repeats',
			body: () => (
						<div className="py-1">
							<TabIntro>The slide's furniture — the running header, footer, page number, and the section-progress rail. Hide whatever this slide doesn't need.</TabIntro>
							{cleanRow}
							{(
								// Shown on a CLEAN slide too: each row reads hidden there, and flipping one brings that band
								// back with `with-X` (lib/core/switches.mjs) — the slide stays clean otherwise.
								// A SCOPE, so the indent rule goes with its three rows when they filter out.
								// Its label names the GROUP, not its members: it read "Hide header footer
								// page number", and because a matched group makes every child a hit, typing
								// one row's name returned all three. A label is what you would type to mean
								// the whole group — never a concatenation of what is inside it.
								<SettingsScope label="Slide furniture" keywords="chrome parts" className="mt-1 space-y-0.5 border-l-2 border-border pl-2.5">
									<Row label="Hide header" desc="The running title along the top."><Switch label="Hide header" on={switchHidden('header')} onClick={() => setSwitchHidden('header', !switchHidden('header'))} /></Row>
									<Row label="Hide footer" desc="The running line along the bottom."><Switch label="Hide footer" on={switchHidden('footer')} onClick={() => setSwitchHidden('footer', !switchHidden('footer'))} /></Row>
									<Row label="Hide page number" desc="This slide's page number."><Switch label="Hide pagination" on={switchHidden('pagination')} onClick={() => setSwitchHidden('pagination', !switchHidden('pagination'))} /></Row>
								</SettingsScope>
							)}
							{/* The section-progress rail, and the deck logo: switches like the three above (`no-X` / `with-X`), kept
							    outside the group because they are not text bands. `silent` hides the rail too, as it always has. */}
							<Row label="Hide rail" hint="section dots" desc="Hide the section-progress dots." help={<>The rail that tracks where you are in the deck. <strong>Clean slide</strong> hides it too; turn this off to bring it back on a clean slide.</>}><Switch label="Hide section rail" on={switchHidden('progress')} onClick={() => setSwitchHidden('progress', !switchHidden('progress'))} /></Row>
							<Row label="Hide logo" desc="The deck logo on this slide."><Switch label="Hide logo" on={switchHidden('logo')} onClick={() => setSwitchHidden('logo', !switchHidden('logo'))} /></Row>
						</div>
			),
		}] : []),
		// CONTENT — the switches drawn inside the content (switch-controls.ts), each Auto / On / Off.
		...(editable && contentRows.length ? [{
			value: 'content',
			label: 'Content',
			keywords: 'switches parts inside',
			body: () => (
						<div className="py-1">
							<TabIntro>Parts drawn inside this slide's content. Auto follows the deck's Content settings; On or Off decides for this slide alone.</TabIntro>
							{contentRows.map((s) => {
								const fromDeck = deckContentState(s);
								const offLocked = fromDeck === 'on';
								return (
									<Row key={s.name} label={s.label} hint={switchState(s.name, tokens) === null && fromDeck ? `${contentWord(s, fromDeck)} · deck` : undefined} desc={offLocked ? `${s.desc} The deck's ${contentWord(s, 'on')} wins over ${contentWord(s, 'off')} on a slide; set the deck to Auto to choose here.` : s.desc} help={s.help} find={`no-${s.name} with-${s.name}`}>
										<Seg
											ariaLabel={s.label}
											value={switchState(s.name, tokens)}
											onChange={(v) => setContentSwitch(s, v as SwitchState)}
											options={[{ label: 'Auto', value: null }, { label: contentWord(s, 'on'), value: 'on' }, { label: contentWord(s, 'off'), value: 'off', disabled: offLocked }]}
										/>
									</Row>
								);
							})}
						</div>
			),
		}] : []),
		// MARKS — everything stamped ON TOP of the slide's content: the state
		// badge and review tone (which carry meaning) and the tint and mark
		// treatments (which do not). Two tabs until 2026-08-18; one idea.
		...(editable && hasMarks ? [{
			value: 'marks',
			label: 'Marks',
			keywords: 'overlay overlays on top of the content',
			body: () => (
						<div className="py-1">
							<TabIntro>Badges and accents that sit on top of this slide's content — a state stamp, a review tone, and atmospheric margins. Tap an active chip again to clear it.</TabIntro>
							{hasStatus && (
								<SettingsScope label="Says something" keywords="meaning claim">
									<SectionHead label="Says something" desc="These carry meaning — a reader takes them as a claim about where the slide stands." />
									{stateGroup.length > 0 && (
										<SettingsScope label="Stamp" keywords="state badge draft confidential corner" className="my-1.5">
											<GroupHead label="Stamp" desc="A small state badge in a corner — like Draft or Confidential." />
											<ChipRow ariaLabel="State stamp" value={cur(stateGroup)} onChange={(v) => groupSet(stateGroup, v)} options={stateGroup.map((s) => ({ label: cap(s), value: s }))} />
											{hasStampShapes && (
												<Row label="Shape" hint={stampShape.state === 'inherited' ? 'from deck' : undefined} desc="The badge's shape." help={<>The deck sets a default shape for every badge in Deck settings ▸ Accent; this pins a different one for this slide alone.</>}>
													<Picker ariaLabel="Stamp style" value={stampShapeValue} onChange={onStampShape} groups={stampShapeGroups} />
												</Row>
											)}
										</SettingsScope>
									)}
									{toneAxis.length > 0 && (
										<SettingsScope label="Tone" keywords="review status pass warn fail" className="my-2">
											<GroupHead label="Tone" desc="Colors the slide by review status — pass, warn, or fail." />
											<ChipRow ariaLabel="Tone" value={cur(toneAxis)} onChange={(v) => groupSet(toneAxis, v)} options={toneAxis.map((t) => ({ label: cap(t.replace('tone-', '')), value: t, tone: TONE_SWATCH[t] }))} />
											{statusShapeTokens.length > 0 && (
												<Row label="Shape" hint={statusShape.state === 'inherited' ? 'from deck' : undefined} desc="A stripe, a full edge, or a glow." help={<>How the tone shows on the slide. The deck sets the default in Deck settings ▸ Accent.</>}>
													<Picker ariaLabel="Tone style" value={statusShapeValue} onChange={onStatusShape} groups={statusShapeGroups} />
												</Row>
											)}
										</SettingsScope>
									)}
								</SettingsScope>
							)}
							{hasDecoration && (
								// The rule divides the two halves — and under a search the first half can be
								// filtered away entirely, leaving a line floating over nothing. A divider is
								// only a divider while there is something above it, so it goes with the query.
								<SettingsScope label="Says nothing" keywords="decoration atmosphere" className={hasStatus && !query ? 'mt-4 border-t border-border/60 pt-3' : undefined}>
									<SectionHead label="Says nothing" desc="Purely visual — atmosphere in the margins, carrying no meaning a reader has to decode." />
									{deckTreated && (
										// The `treatment` switch: a deck that stamps a tint or mark in `class:` paints every slide,
										// and clearing this slide's chips cannot remove the deck's. `no-treatment` can.
										<Row label="Hide the deck's tints" desc="Clear the tints and marks the deck puts on every slide." help={<>Writes <code className="font-mono">no-treatment</code> on this slide. Picking a tint or mark below turns it back off.</>}>
											<Switch label="Hide the deck's tints" on={has('no-treatment')} onClick={() => toggle('no-treatment')} />
										</Row>
									)}
									{tints.length > 0 && (
										<SettingsScope label="Tint" keywords="wash color corner edge decoration" className="my-1.5">
											<GroupHead label="Tint" desc="A soft color wash in a corner or along an edge." />
											<ChipRow ariaLabel="Tint treatment" value={phraseActive(tints)} onChange={(v) => applyPhrase(tints, v)} options={tints.map((p) => ({ label: decorLabel(p), value: p }))} />
										</SettingsScope>
									)}
									{marks.length > 0 && (
										<SettingsScope label="Mark" keywords="motif watermark margin line art decoration" className="my-2">
											<GroupHead label="Mark" desc="A faint line-art motif in the margins, like a watermark." />
											<ChipRow ariaLabel="Mark treatment" value={phraseActive(marks)} onChange={(v) => applyPhrase(marks, v)} options={marks.map((p) => ({ label: decorLabel(p), value: p }))} />
										</SettingsScope>
									)}
								</SettingsScope>
							)}
						</div>
			),
		}] : []),
		// BRAND — where the accent/spectrum shows on this slide (mirrors the deck
		// Inspector's Accent tab: spectrum, card spectrum, trim spectrum, heading marks).
		...(editable ? [{
			value: 'brand',
			label: 'Accent',
			keywords: 'white label client color',
			body: () => (
						<div className="py-1">
							<TabIntro>Where the accent shows on this slide — the spectrum on the slide edge, on the cards, on the trim, and the heading marks. The deck decides anything you don't set.</TabIntro>
							<Row label="Spectrum" hint={spectrum.state === 'inherited' ? 'from deck' : undefined} desc="The stripe on the slide's edge." help={<>A divider slide shows it as a left rail instead. <strong>None</strong> removes it; <strong>Solid</strong> / <strong>Duo</strong> / <strong>Mono</strong> repaint it in the palette accent.</>}>
								<Picker ariaLabel="Spectrum style" value={spectrumValue} onChange={onSpectrum} groups={spectrumGroups} />
							</Row>
							<Row label="Spectrum edge" hint={edgeProv.state === 'inherited' ? 'from deck' : undefined} desc="Which edge the stripe sits on." help={<>Top, left, right or bottom — for this slide only.</>}>
								<Picker ariaLabel="Spectrum edge" value={edge.value} onChange={onEdge} groups={edge.groups} />
							</Row>
							<Row label="Spectrum weight" hint={weightProv.state === 'inherited' ? 'from deck' : undefined} desc="How thick the stripe is." help={<>Regular, a one-pixel hairline, or a heavy band. The slide's content stays where it is.</>}>
								<Picker ariaLabel="Spectrum weight" value={weight.value} onChange={onWeight} groups={weight.groups} />
							</Row>
							<Row label="Card spectrum" hint={cardProv.state === 'inherited' ? 'from deck' : undefined} desc="A stripe on this slide's cards." help={<>Its own style, never copied from the slide edge. The head option follows the deck, or pick a style for this slide.</>}>
								<Picker ariaLabel="Card spectrum" value={cardValue} onChange={onCard} groups={cardGroups} />
							</Row>
							{cardRailOn && (
								<>
									<Row label="Card spectrum edge" hint={cardEdgeProv.state === 'inherited' ? 'from deck' : undefined} desc="Which edge of each card." help={<>Left, top, right or bottom.</>}>
										<Picker ariaLabel="Card spectrum edge" value={cardEdge.value} onChange={onCardEdge} groups={cardEdge.groups} />
									</Row>
									<Row label="Card spectrum weight" hint={cardWeightProv.state === 'inherited' ? 'from deck' : undefined} desc="How thick each card's stripe is." help={<>Regular, a hairline, or a heavy band.</>}>
										<Picker ariaLabel="Card spectrum weight" value={cardWeight.value} onChange={onCardWeight} groups={cardWeight.groups} />
									</Row>
								</>
							)}
							<Row label="Trim spectrum" hint={trimProv.state === 'inherited' ? 'from deck' : undefined} desc="Accent on this slide's in-content details." help={<>Whether the spectrum flows onto table rails, the timeline spine, code strips and <code className="font-mono">hr</code>. <strong>Quiet</strong> keeps them a neutral hairline.</>}>
								<Picker ariaLabel="Trim spectrum" value={trimValue} onChange={onTrim} groups={trimGroups} />
							</Row>
							<Row label="Heading rule" hint={ruleProv.state === 'inherited' ? 'from deck' : undefined} desc="The underline under this heading." help={<>A full hairline, a short rule, an accent segment, or none.</>}>
								<Picker ariaLabel="Heading rule" value={ruleOpt.value} onChange={onRule} groups={ruleOpt.groups} />
							</Row>
							<Row label="Eyebrow" hint={eyebrowProv.state === 'inherited' ? 'from deck' : undefined} desc="The mark on this slide's kicker." help={<>The kicker is the small mono-caps line above the heading. This is the mark that leads it — a dot, bar, arrow, underline, or plain.</>}>
								<Picker ariaLabel="Eyebrow" value={eyebrowOpt.value} onChange={onEyebrow} groups={eyebrowOpt.groups} />
							</Row>
							<Row label="Headline alignment" hint={headlineProv.state === 'inherited' ? 'from deck' : undefined} desc="Auto, or pin left / center / right." help={<>Aligns this slide's whole framing cluster together — eyebrow, heading, rule, subtitle, note, key insight, caption. <strong>Auto</strong> keeps the layout's own default.</>}>
								<Picker ariaLabel="Headline alignment" value={headlineOpt.value} onChange={onHeadline} groups={headlineOpt.groups} />
							</Row>
						</div>
			),
		}] : []),
		// MOTION — chart animation for this one slide, overriding the deck defaults
		// per-axis (Play / Style / Speed). Preview-only; the export is unchanged.
		...(editable ? [{
			value: 'motion',
			label: 'Motion',
			keywords: 'animation movement transition',
			body: () => (
						<div className="py-1">
							<TabIntro>How a chart on this slide animates in place. Each axis inherits the deck's Motion unless you override it here. Preview-only — it changes nothing in the exported PDF or PPTX.</TabIntro>
							<Row label="Play" hint={motionPlayProv.state === 'inherited' ? 'from deck' : undefined} desc="Animate this slide's chart." help={<><strong>Auto</strong> follows the deck. <strong>On</strong> forces motion here; <strong>Off</strong> pins this one slide static.</>}>
								<Seg
									ariaLabel="Chart motion"
									value={motionPlayValue}
									onChange={onMotionPlay}
									options={[{ label: 'Auto', value: null }, { label: 'On', value: 'on' }, { label: 'Off', value: 'off' }]}
								/>
							</Row>
							<Row label="Style" hint={motionStyleProv.state === 'inherited' ? 'from deck' : undefined} desc="How it moves in." help={<><strong>Build</strong> reveals in reading order, <strong>Together</strong> fades everything in at once, <strong>Rise</strong> lifts marks into place.</>}>
								<Picker ariaLabel="Motion style" value={motionStyleValue} onChange={onMotionStyle} groups={motionStyleGroups} />
							</Row>
							<Row label="Speed" hint={motionSpeedProv.state === 'inherited' ? 'from deck' : undefined} desc="How fast the build runs." help={<><strong>Auto</strong> paces to the chart's size, so a big chart doesn't crawl and a small one doesn't flash past.</>}>
								<Picker ariaLabel="Motion speed" value={motionSpeedValue} onChange={onMotionSpeed} groups={motionSpeedGroups} />
							</Row>
						</div>
			),
		}] : []),
		// COMMENTS — review layer (app state, not the deck markdown).
		...(deckId ? [{
			value: 'comments',
			label: 'Comments',
			keywords: 'feedback',
			body: () => (
						<div className="py-2">
							<TabIntro>Review notes on this slide — for you or a reviewer. They live with the deck in the app, never on the slide or in a shared PDF unless you opt in at export.</TabIntro>
							<SettingsBlock terms="review comments reviewer thread"><SlideComments deckId={deckId} slide={slideNumber} /></SettingsBlock>
						</div>
			),
		}] : []),
	];
	const tabDefs = sectionDefs.map(({ value, label }) => ({ value, label }));
	const [tab, setTab] = React.useState('look');
	const tabValues = tabDefs.map((t) => t.value);
	const activeTab = tabValues.includes(tab) ? tab : (tabValues[0] ?? 'notes');
	// Live: say which section is open while this panel is the one showing, and open the one a person we follow is
	// in (the session decides when; this only decides how).
	useViewKey('section', reportSection && tier === 'advanced' && view === 'group' ? activeTab : null);
	useAppliedKey('section', (v) => {
		if (v === null) return;
		const scope = followBus.freshApplied('inspector') ?? followBus.getLocal('inspector');
		if (scope === 'slide' && tabValues.includes(v)) setTab(v);
	});

	const start = () => startEdit(noteDraft !== curNote || sayDraft !== curSay || handoutDraft !== curHandout || descDraft !== curDescription);

	return (
		<>
			{/* `SETTING_SCOPE`: the rows stack against THIS body's width, so a narrow docked
			    Inspector degrades gracefully wherever the window happens to be. */}
			{/* `data-settings-filtering` is set ONLY while a query is live — the two CSS rules
			    in styles/tailwind.css key on it to collapse a section with no matching row and
			    to reveal the no-matches note. */}
			<div className={cn('flex-1 overflow-y-auto px-4 overscroll-contain [touch-action:pan-y] min-w-0', SETTING_SCOPE)} {...filteringProps(query)} onFocusCapture={start} onClickCapture={start}>
				<SettingsFind query={query}>

					{/* The find toolbar lives in the scope banner above this body now — one field
					    serving whichever scope is open, on the header row (HARD RULE #15).
					    Dynamic sections — only those with content for this slide render, and only
					    in the grouped view: a search spans every section, and the list has no
					    single active one. */}
					<SettingsTierSwitch tier={tier} onTierChange={onTierChange} scope="Slide" />
					{/* BASIC — what most slides need: light or dark, text size, the speaker note,
					    and hiding the furniture. A search ignores the tier and spans everything. */}
					{!query && tier === 'basic' && (
						<div className="pt-1">
							{editable && canvasRow}
							{editable && scaleRow}
							{editable && cleanRow}
							<div className="mt-3">{noteBlock}</div>
							<SettingsBasicFoot onShowAll={() => onTierChange('advanced')} />
						</div>
					)}
					{!query && tier === 'advanced' && view === 'group' && (
						<SettingsSectionTabs className="py-3" ariaLabel="Slide settings sections" value={activeTab} onValueChange={setTab} tabs={tabDefs} />
					)}
					{sectionDefs.map((s) =>
						query || (tier === 'advanced' && (view === 'list' || s.value === activeTab)) ? (
							<SettingsSection key={s.value} label={s.label} keywords={s.keywords} heading={!!query || view === 'list'}>
								{s.body()}
							</SettingsSection>
						) : null,
					)}
					<SettingsNoMatch query={query} />
				</SettingsFind>
				</div>

				{/* The emitted record, `<!-- @meta{kpi, class=dark} -->` (the layout as its bare word, FFM §2.3), the one form the Studio writes (record note §15) — teach the grammar. Inherited deck tokens ghosted. */}
				<div className="border-t border-border bg-[color-mix(in_srgb,var(--accent-soft)_50%,var(--bg))] px-4 py-2.5">
					<div className="font-mono text-[11px] leading-relaxed text-[var(--text-heading)]">
						{tokens.length || inheritedGhost.length ? (
							<>
								<span className="text-muted-foreground">{'<!-- @meta{'}</span>
								{classFields(tokens.join(' ')).join(', ')}
								{inheritedGhost.length > 0 && <span className="opacity-45"> {inheritedGhost.join(' ')}</span>}
								<span className="text-muted-foreground">{'} -->'}</span>
							</>
						) : <span className="text-muted-foreground">no class — bare markdown slide</span>}
					</div>
					{inheritedGhost.length > 0 && <div className="mt-1 text-[10px] text-muted-foreground">Faded tokens come from the deck.</div>}
				</div>
		</>
	);
}
