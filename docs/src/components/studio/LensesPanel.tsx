import { Check, ChevronDown, EyeOff, Plus, ShieldCheck, Sparkles, X } from 'lucide-react';
import * as React from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { type DifferenceKind, differenceKinds, type StyleCheck } from '@/lib/lens-style-check';
import {
	approvalHash,
	approvalHashV2,
	type ComponentCatalog,
	composePlan,
	type Diagnostic,
	type Doc,
	FULL_LENS_ID,
	followCompose,
	isPristineInherited,
	type LensBase,
	type LensDef,
	type LensRegistry,
	ladderRungs,
	lensIndices,
	lensKind,
	lensMembers,
	openDoc,
	parseCompose,
	parseSlideTags,
	pinCompose,
	previewLens,
	suggestMembership,
	taggedLensIds,
	usesV2Fields,
	validateLadder,
	type WorkspaceLensConfig,
} from '@/lib/lente-host';
import { cn } from '@/lib/utils';
import { slideClassValue } from '../../../../lib/core/class-entries.mjs';
import { latticeCutAdapter } from '../../../../lib/core/lente-cut.mjs';
import { slideTitle as deckSlideTitle, slideClass } from '../../lib/deck-lint';
import { LensIcon, PreviewIcon } from './icons';
import type { LensFile } from './LensFilePreview';
// The reader archetypes (the "Add a reader view" menu) — the SHARED source of truth, also used by the
// workspace default reader views (workspace-lenses.ts), so the panel and the defaults can't drift.
import { ARCHETYPES } from './lens-archetypes';

// The Lenses panel — the human-in-the-loop control center for reader views (design
// engineering/decisions/2026-07-13-lente-reader-lenses.md). The through-line is: a
// deterministic, NO-AI suggester PROPOSES which slides belong in a reader view; the
// author REVIEWS every proposal, edits membership by hand, PREVIEWS the reader's
// ACTUAL deck, and only THEN can APPROVE it — at which point the view becomes readable.
// Nothing a machine proposes reaches a reader unvetted, and nothing is approved unseen
// (§9.4: Approve unlocks only after the author has previewed that view's current slides).
// Every write funnels back to the shell (undo-funneled); the library (@laticent/lente)
// owns all projection, suggestion, hashing, and serialization — this is presentation over it.

// One tag write: put slide `index` in/out of `lensId` (the shell applies it via the library's applyTag).
export type TagChange = { index: number; lensId: string; member: boolean; base: LensBase };

type LensStatus = 'empty' | 'draft' | 'approved' | 'drifted' | 'broken' | 'hidden';

// The one place that decides, from the library, what a lens's state IS — so the badge, the Approve
// button, and reader-eligibility never disagree. `hidden` is checked FIRST (it's how the reader gate
// short-circuits, project.ts lensEligibility) so an approved-but-hidden lens never reads "readable."
// Over the deck's Doc, through the adapter `--lens` uses: membership honors `select`, and an approval
// reads approved under v2 or, on a lens with no v2 field, under the old rule (`oldRule`, Lente note §4.2).
// A lens that composes (Lente note §3.4) is `broken` when an address names no pane or two: `broken` says which, and
// `follow` is the record with each address rewritten to the slide the session followed by id after a retitle, if any.
type LensFact = { status: LensStatus; members: number; oldRule: boolean; hash: string; broken?: string; follow?: string | null };
function lensStatus(doc: Doc<unknown>, slides: string[], reg: LensRegistry, lens: LensDef, hash: string): { status: LensStatus; members: number; oldRule: boolean; broken?: string } {
	const members = lensMembers(doc, lens.id, lens).length;
	if (lens.hidden) return { status: 'hidden', members, oldRule: false };
	if (members === 0) return { status: 'empty', members, oldRule: false };
	if (lens.compose) {
		const plan = composePlan(doc, lens);
		if (!plan.ok) return { status: 'broken', members, oldRule: false, broken: plan.detail };
	}
	if (!lens.approved) return { status: 'draft', members, oldRule: false };
	if (lens.approved === hash) return { status: 'approved', members, oldRule: false };
	const oldRule = !usesV2Fields(lens) && lens.approved === approvalHash(slides, reg, lens.id);
	return { status: oldRule ? 'approved' : 'drifted', members, oldRule };
}

// Badge = a SHORT word (fits the narrow Mastro column, ~200px) + a `title` tooltip carrying the full
// meaning; the expanded body repeats it in plain words. Keeping the pill to one word is what stops the
// lens name from wrapping in the collapsed row.
const STATUS_COPY: Record<LensStatus, { label: string; full: string; tone: string }> = {
	empty: { label: 'Empty', full: 'No slides yet — nothing to show a reader.', tone: 'text-muted-foreground border-border' },
	// Three states, three registers, on TWO axes — alarm and weight.
	//
	// ALARM: `drifted` is the only state that wants the author to act, so it keeps the
	// palette's warning hue to itself. `draft` is not a PROBLEM — nothing is wrong, it
	// simply isn't published yet — so it must not borrow `--warn`; doing so would
	// collapse the pair to one color and leave the label text as the only difference
	// between "not yet approved" and "approval went stale". (It used to read a hardcoded
	// amber through an undefined `--chart-4`, which is exactly that false alarm, on every
	// palette at once — #1688.)
	//
	// WEIGHT: neutral is not the same as quiet. `draft` is the PRIMARY state of a lens
	// nobody has approved yet, and it shares the row with the `Starter` provenance tag
	// and sits in a list beside `empty`/`hidden` — all of which are muted. At
	// `--text-muted` it flattened into them and the row lost its scan order. So it takes
	// `--text-heading`: the same no-alarm register, one step up in weight, which is what
	// puts the state marker above the tags again.
	draft: { label: 'Draft', full: 'Draft — hidden from readers until you approve it.', tone: 'text-[var(--text-heading)] border-[color-mix(in_srgb,var(--text-heading)_40%,transparent)]' },
	approved: { label: 'Approved', full: 'Approved — readers can open this view.', tone: 'text-[var(--pass)] border-[color-mix(in_srgb,var(--pass)_40%,transparent)]' },
	drifted: { label: 'Edited', full: 'Edited since approval — hidden from readers until you re-approve.', tone: 'text-[var(--warn)] border-[color-mix(in_srgb,var(--warn)_40%,transparent)]' },
	broken: { label: 'Broken', full: 'A slide this view makes points at a pane that is gone or named twice — hidden from readers until you point it again.', tone: 'text-[var(--warn)] border-[color-mix(in_srgb,var(--warn)_40%,transparent)]' },
	hidden: { label: 'Staged', full: 'Staged (hidden) — not offered to readers even once approved.', tone: 'text-muted-foreground border-border' },
};

const baseWord = (base: LensBase) => (base === 'all' ? 'every slide, minus exclusions' : 'only tagged slides');

// RAW membership from a slide's own tags — INDEPENDENT of the projection's `single` cap. The manual
// checkbox list uses this so every tag the author ever wrote is visible AND removable; the projected
// `lensIndices` (which slices a `single` lens to one) drives only the reader-facing count.
function isTagged(slideSrc: string, lens: LensDef): boolean {
	const tags = parseSlideTags(slideSrc);
	return lens.base === 'all' ? !tags.exclude.has(lens.id) : tags.include.has(lens.id);
}

// A slide's human-readable name for the membership list: its title by Lente's rule (lib/core/slide-title.mjs), else its
// first line of prose, else the component token. A non-engineer scans titles, not `_class` names.
function slideTitle(slideSrc: string): string {
	const title = deckSlideTitle(slideSrc);
	if (title) return title;
	const lines = String(slideSrc ?? '').split('\n');
	for (const raw of lines) {
		const line = raw.trim();
		if (!line || line.startsWith('<!--')) continue;
		// A backtick eyebrow (`Lattice · a guided tour`) or ordinary prose — strip markdown noise and use it.
		if (/^[A-Za-z0-9"'(`]/.test(line)) {
			const text = line.replace(/[*_`>#-]/g, '').trim();
			if (text) return text.slice(0, 48);
		}
	}
	return slideClass(slideSrc);
}

/** The suggester reads each slide's class through the engine's own reader, so a `@meta{layout=…}` record counts
 *  exactly as a `_class` comment does (Lente itself is zero-dependency and reads only `_class`). */
const studioClassOf = (slideSrc: string): string => slideClassValue(slideSrc);

export function LensesPanel({
	source,
	slides,
	registry,
	catalog,
	activeLens,
	workspace,
	onPreview,
	onPreviewFile,
	onCheckStyles,
	onWriteRegistry,
	onTag,
	onRemoveLens,
	adding: addingProp,
	onAddingChange,
}: {
	/** The whole deck, front matter included: approval v2 binds its settings and styles (Lente note §4.1). */
	source: string;
	slides: string[];
	registry: LensRegistry;
	catalog: ComponentCatalog;
	activeLens: string;
	/** The workspace default reader views in force (undefined when the setting is off) — lets the panel
	 *  badge an untouched INHERITED starter as "Starter" so the author knows it's a workspace suggestion,
	 *  not a view they built. The badge clears the moment they approve or edit it (no longer pristine). */
	workspace?: WorkspaceLensConfig;
	onPreview: (lensId: string) => void;
	/** A view that composes (Lente note §3.4) holds slides the editor cannot draw: Preview also hands the shell the file a
	 *  reader gets, to draw read-only (LensFilePreview). */
	onPreviewFile?: (file: LensFile) => void;
	/** The #2053 check (Lente note §12): compare the full deck with the lens's deck (`previewLens`) as a reader sees each,
	 *  in this page (./lens-style-render). Absent: no Check styles, and Approve binds no differences. */
	onCheckStyles?: (lensText: string) => Promise<StyleCheck>;
	onWriteRegistry: (label: string, reg: LensRegistry) => void;
	onTag: (label: string, changes: TagChange[]) => void;
	onRemoveLens: (lens: LensDef) => void;
	/** Optionally hoist the "add a reader view" trigger to the HOST, so it can sit in the
	 *  panel header beside the close — where every other panel's actions live (the Library's
	 *  import is the pattern). Every Studio host passes it: the docked column and the sheet
	 *  both draw the shared header (§3d of 2026-11-15-one-side-pane.md). Uncontrolled when
	 *  omitted, for a host with no header of its own: the panel draws an inline dashed button. */
	adding?: boolean;
	onAddingChange?: (v: boolean) => void;
}) {
	const wsDefs = React.useMemo(() => new Map((workspace?.lenses ?? []).map((l) => [l.id, l])), [workspace]);
	// The deck as the export reads it (lib/core/lente-cut.mjs), for membership and the v2 hash. ONE Doc, advanced by
	// typing, so a slide keeps its id across an edit: that is how a composed slide's pane is followed through a retitle.
	const docRef = React.useRef<Doc<unknown> | null>(null);
	const doc = React.useMemo(() => {
		const prev = docRef.current;
		const next = !prev ? openDoc(latticeCutAdapter, source) : prev.text === source ? prev : prev.type(source).doc;
		docRef.current = next;
		return next;
	}, [source]);
	// What each composed address named, by slide id, the last time it named one pane (Lente `pinCompose`).
	const pinsRef = React.useRef(new Map<string, ReturnType<typeof pinCompose>>());
	// Each lens's v2 hash and state, once per edit: every row, the landing note, Preview and Approve read these, so a
	// render of the panel hashes nothing (a hash reads the whole deck).
	const facts = React.useMemo(() => {
		const out = new Map<string, LensFact>();
		for (const l of registry.lenses) {
			if (l.id === FULL_LENS_ID) continue;
			const hash = approvalHashV2(doc, l.id, l);
			const fact: LensFact = { hash, ...lensStatus(doc, slides, registry, l, hash) };
			if (l.compose) {
				// Pins refresh only for addresses that still name one pane, so a retitled one keeps the slide it named.
				const pins = pinCompose(doc, l, pinsRef.current.get(l.id) ?? new Map());
				pinsRef.current.set(l.id, pins);
				if (fact.status === 'broken') fact.follow = followCompose(doc, l, pins);
			}
			out.set(l.id, fact);
		}
		return out;
	}, [doc, slides, registry]);
	const factOf = (lens: LensDef): LensFact => {
		const known = facts.get(lens.id);
		if (known) return known;
		const hash = approvalHashV2(doc, lens.id, lens);
		return { hash, ...lensStatus(doc, slides, registry, lens, hash) };
	};
	// Ids the deck has tagged — a view that's been tagged is no longer an untouched "Starter" (it's been
	// worked on, and it materializes into the deck), so its badge clears even while its def stays pristine.
	const taggedIds = React.useMemo(() => taggedLensIds(slides), [slides]);
	const lenses = registry.lenses.filter((l) => l.id !== 'full');
	const [expanded, setExpanded] = React.useState<string | null>(null);
	// Controlled when the host passes `adding` (every Studio host, whose header owns the trigger);
	// uncontrolled otherwise (a host with no header, which gets the inline button).
	const [addingUncontrolled, setAddingUncontrolled] = React.useState(false);
	const hostOwnsAdd = onAddingChange !== undefined;
	const adding = hostOwnsAdd ? !!addingProp : addingUncontrolled;
	const setAdding = React.useCallback((v: boolean) => {
		if (onAddingChange) onAddingChange(v);
		else setAddingUncontrolled(v);
	}, [onAddingChange]);
	// Which lenses the author has PREVIEWED, keyed to the content hash they saw. Approve stays locked
	// until the previewed hash matches the CURRENT membership — so an edit after previewing re-arms the
	// gate automatically (the hash moves), and nothing is ever approved unseen (§9.4).
	const [previewedHash, setPreviewedHash] = React.useState<Record<string, string>>({});
	// Each lens's last style check, keyed to the hash it ran on, like Preview: an edit moves the hash and the check no
	// longer counts, so Approve can only bind the differences the author was shown for exactly this deck.
	const [checks, setChecks] = React.useState<Record<string, StyleCheckState>>({});
	// The differences the author ACCEPTED, per lens, keyed to the hash the check ran on: a check shows them, and only a
	// separate, explicit choice lets Approve bind them (the trio on the Lente plan's PR 8: no difference is approved unseen
	// or by default). An edit moves the hash, so the choice lapses with the check.
	const [accepted, setAccepted] = React.useState<Record<string, string>>({});
	async function checkStyles(lens: LensDef) {
		if (!onCheckStyles) return;
		const hash = factOf(lens).hash;
		const file = previewLens(doc, lens.id);
		if (!file.ok) {
			setChecks((c) => ({ ...c, [lens.id]: { hash, error: 'This view cannot be cut out yet, so there is nothing to check.' } }));
			return;
		}
		setChecks((c) => ({ ...c, [lens.id]: { hash, running: true } }));
		try {
			const result = await onCheckStyles(file.text);
			setChecks((c) => ({ ...c, [lens.id]: { hash, result } }));
		} catch (e) {
			setChecks((c) => ({ ...c, [lens.id]: { hash, error: `The check could not run: ${e instanceof Error ? e.message : String(e)}` } }));
		}
	}
	/** The digest a current check found AND the author accepted, or undefined: no check ran on this deck, it found no
	 *  difference, or the author did not accept what it found. */
	const checkedDigest = (lens: LensDef): string | undefined => {
		const c = checks[lens.id];
		const hash = factOf(lens).hash;
		if (!c || c.hash !== hash || !('result' in c) || accepted[lens.id] !== hash) return undefined;
		return c.result.digest ?? undefined;
	};
	function preview(lens: LensDef) {
		setPreviewedHash((p) => ({ ...p, [lens.id]: factOf(lens).hash }));
		onPreview(lens.id);
		if (lens.compose && onPreviewFile) {
			const file = previewLens(doc, lens.id);
			if (file.ok) onPreviewFile({ lensId: lens.id, label: lens.label, text: file.text });
		}
	}

	// The suggester runs over the WHOLE registry; slice per-lens as each row asks for it. Pure + no AI.
	// It reads the component catalog — with none injected it can't classify anything (honest empty state).
	const suggestions = React.useMemo(() => suggestMembership(slides, registry, catalog, studioClassOf), [slides, registry, catalog]);
	const catalogReady = catalog.size > 0;

	// Add a reader view: append the archetype's definition to the registry (Lente re-serializes it). It
	// arrives EMPTY + unapproved — the author suggests, edits, and approves before any reader sees it.
	function addLens(a: (typeof ARCHETYPES)[number]) {
		if (registry.lenses.some((l) => l.id === a.id)) return;
		// `kind` comes from the archetype, not a control: which views nest is a property of what the
		// suggester puts in them (lens-containment.test.ts), not an author preference. A hand-written
		// `kind: rung` in front matter is still honored — it just has to be a deliberate act.
		const def: LensDef = { id: a.id, label: a.label, base: a.base, ...(a.single ? { single: true } : {}), ...(a.kind === 'rung' ? { kind: 'rung' as const } : {}) };
		onWriteRegistry(`Add reader view → ${a.label}`, { ...registry, lenses: [...registry.lenses, def] });
		setAdding(false);
		setExpanded(a.id);
	}

	// Approve = bind the content hash of the CURRENT membership (the design's §6.2 gate). Re-approve after
	// a drift is the same write with the fresh hash. Un-approve strips it (back to Draft — hidden again).
	function setApproval(lens: LensDef, approve: boolean) {
		// Approve always writes v2 (Lente note §4.2): it binds what readers see, settings and styles included, and the
		// style differences a current check showed the author (§12), whose digest the pre-image binds too.
		const next = { ...lens };
		delete next.styles;
		const digest = approve ? checkedDigest(lens) : undefined;
		if (digest) next.styles = digest;
		if (approve) next.approved = approvalHashV2(doc, lens.id, next);
		else delete next.approved;
		onWriteRegistry(approve ? `Approve reader view → ${lens.label}` : `Unapprove reader view → ${lens.label}`, { ...registry, lenses: registry.lenses.map((l) => (l.id === lens.id ? next : l)) });
	}

	// After a retitle, point each composed slide at the pane the session followed (Lente note §3.4). The lens then reads
	// as edited, so the author previews it and re-approves, as after any edit.
	function followRetitle(lens: LensDef, compose: string) {
		onWriteRegistry(`Follow the retitle → ${lens.label}`, { ...registry, lenses: registry.lenses.map((l) => (l.id === lens.id ? { ...l, compose } : l)) });
	}

	// The deck's depth LADDER + the containment findings, computed once and sliced per row (each is a
	// pass over every rung's projection — cheap, but not once per row per render). See the depth model:
	// engineering/decisions/2026-08-25-lens-view-defaults-and-depth.md §4.
	const ladder = React.useMemo(() => ladderRungs(slides, registry), [slides, registry]);
	const ladderFindings = React.useMemo(() => validateLadder(slides, registry), [slides, registry]);

	const takenIds = new Set(registry.lenses.map((l) => l.id));
	const available = ARCHETYPES.filter((a) => !takenIds.has(a.id));

	// The LANDING view — front matter's `lens-default:`. Deck-level (exactly one winner), so it is ONE
	// select above the list rather than a "make default" toggle repeated down every row.
	//
	// An author may land on a view that is not reader-eligible YET — the intent is durable and they are
	// usually about to approve it — so the select does not filter to approved views. It says so instead:
	// the landing lever fails SOFT (readers get Full), and hiding the option would leave the author
	// guessing why their choice didn't stick. See 2026-08-25-lens-view-defaults-and-depth.md §3.
	const fullLabel = registry.lenses.find((l) => l.id === FULL_LENS_ID)?.label || 'Full deck';
	const landingId = registry.default || FULL_LENS_ID;
	const landing = registry.lenses.find((l) => l.id === landingId);
	// One sentence per state, each true of THAT state — a landing view can miss for four different
	// reasons and "not approved yet" is only one of them. An author told the wrong reason goes looking
	// in the wrong place.
	//
	// There is deliberately NO branch for "the default names a view that doesn't exist": a dangling
	// `lens-default:` (left by a rename) is normalized to `full` by the library at parse
	// (lente/registry.ts — `lenses.some(...) ? wantDefault : FULL_LENS_ID`), so `registry.default`
	// handed to this panel is always a real id. A defensive branch here would be copy no one can
	// reach. Present's own stale-id guard is a different thing — it protects the SELECTED lens, which
	// is not parser-normalized.
	const landingNote = ((): string => {
		if (landingId === FULL_LENS_ID || !landing) return 'Present opens on the whole deck. Readers can still switch to any approved view.';
		const { status } = factOf(landing);
		if (status === 'approved') return `Present opens on ${landing.label}. Readers can still switch to any other approved view.`;
		if (status === 'hidden') return `${landing.label} is staged, so readers are never offered it — they land on ${fullLabel}.`;
		if (status === 'empty') return `${landing.label} has no slides yet, so readers land on ${fullLabel} until you tag some.`;
		if (status === 'drifted') return `${landing.label} changed since you approved it, so readers land on ${fullLabel} until you re-approve.`;
		if (status === 'broken') return `${landing.label} makes a slide from a pane it can’t find, so readers land on ${fullLabel} until you point it again.`;
		return `${landing.label} isn’t approved yet, so readers land on ${fullLabel} until you approve it.`;
	})();
	function setLanding(id: string) {
		if (id === landingId) return;
		const label = id === FULL_LENS_ID ? 'Full deck' : (registry.lenses.find((l) => l.id === id)?.label ?? id);
		onWriteRegistry(`Readers land on → ${label}`, { ...registry, default: id });
	}

	return (
		<div>
			{/* The "what a reader view IS" half of this lede moved to the panel header in
			    #1211, where every panel now states its purpose. Keeping both put the same
			    sentence on screen twice, 40px apart. What is left is the part the header
			    has no room for and that a user cannot infer: who decides. */}

			{/* Readers land on — the deck's `lens-default:`. Only shown once the deck HAS a reader view;
			    with none defined there is nothing to land on but the full deck, and the row would be a
			    control with one option. */}
			{lenses.length > 0 && (
				<div className="mt-2.5 rounded-lg border border-border bg-background px-2.5 py-2">
					{/* WRAPS rather than clips. This panel docks into the 280px-minimum dock column (DOCK.min),
					    where the label and a fixed-width select do not fit on one line — the same squeeze
					    that made every LensRow header two lines. `flex-wrap` + `max-w-full` lets the select
					    drop to its own line there and stay inline in the wider sheet. */}
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
						<span className="shrink-0 text-[11.5px] font-semibold text-[var(--text-heading)]">Readers land on</span>
						<Select value={landingId} onValueChange={setLanding}>
							<SelectTrigger size="sm" aria-label="The view readers land on" className="ml-auto w-[9.5rem] max-w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={FULL_LENS_ID}>{fullLabel}</SelectItem>
								{lenses.map((l) => (
									<SelectItem key={l.id} value={l.id}>{l.label}</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{landingNote}</p>
				</div>
			)}

			{lenses.length > 0 && (
				<ul className="mt-2.5 list-none space-y-2 pl-0">
					{lenses.map((lens) => {
						const fact = factOf(lens);
						return (
							<LensRow
								key={lens.id}
								lens={lens}
								fact={fact}
								slides={slides}
								registry={registry}
								suggestions={suggestions.filter((s) => s.lensId === lens.id)}
								catalogReady={catalogReady}
								ladder={ladder}
								ladderFindings={ladderFindings.filter((f) => f.lensId === lens.id)}
								isStarter={isPristineInherited(lens, wsDefs.get(lens.id)) && !taggedIds.has(lens.id)}
								isActive={activeLens === lens.id}
								previewedOk={previewedHash[lens.id] === fact.hash}
								styleCheck={checks[lens.id]?.hash === fact.hash ? checks[lens.id] : undefined}
								onCheckStyles={onCheckStyles ? () => void checkStyles(lens) : undefined}
								stylesAccepted={accepted[lens.id] === fact.hash}
								onAcceptStyles={(yes: boolean) => setAccepted((a) => ({ ...a, [lens.id]: yes ? fact.hash : '' }))}
								open={expanded === lens.id}
								onToggle={() => setExpanded((e) => (e === lens.id ? null : lens.id))}
								onPreview={() => preview(lens)}
								onTag={onTag}
								onApprove={() => setApproval(lens, true)}
								onUnapprove={() => setApproval(lens, false)}
								onFollow={fact.follow ? () => followRetitle(lens, fact.follow as string) : undefined}
								onRemove={() => onRemoveLens(lens)}
							/>
						);
					})}
				</ul>
			)}

			{/* Add a reader view — the archetypes we ship a suggester for. */}
			{available.length > 0 &&
				(adding ? (
					<div className="mt-2.5 rounded-lg border border-border bg-background p-2">
						<div className="mb-1.5 flex items-center justify-between">
							<span className="text-[13px] font-semibold leading-normal text-[var(--text-heading)]">Add a reader view</span>
							<button type="button" onClick={() => setAdding(false)} aria-label="Cancel" className="grid size-6 place-items-center rounded text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
						</div>
						<div className="space-y-1.5">
							{available.map((a) => (
								<button key={a.id} type="button" onClick={() => addLens(a)} className="block w-full rounded-md border border-border bg-card px-2.5 py-2 text-left hover:border-[var(--accent)]">
									<span className="text-[12px] font-semibold text-[var(--text-heading)]">{a.label}</span>
									<span className="ml-1.5 font-mono text-[10px] text-muted-foreground">{a.single ? 'one slide' : baseWord(a.base)} · {a.kind === 'rung' ? 'rung' : 'cut'}</span>
									<p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{a.blurb}</p>
								</button>
							))}
						</div>
					</div>
				) : hostOwnsAdd ? null : (
					<button type="button" onClick={() => setAdding(true)} className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:border-[var(--accent)] hover:text-[var(--accent)]"><Plus className="size-3.5" />Add a reader view</button>
				))}
		</div>
	);
}

function LensRow({
	lens,
	fact,
	slides,
	registry,
	suggestions,
	catalogReady,
	ladder,
	ladderFindings,
	isStarter,
	isActive,
	previewedOk,
	styleCheck,
	onCheckStyles,
	stylesAccepted,
	onAcceptStyles,
	open,
	onToggle,
	onPreview,
	onTag,
	onApprove,
	onUnapprove,
	onFollow,
	onRemove,
}: {
	lens: LensDef;
	/** The lens's state, computed once per edit by the panel. */
	fact: LensFact;
	slides: string[];
	registry: LensRegistry;
	suggestions: Array<{ index: number; lensId: string; member: boolean; reason: string }>;
	catalogReady: boolean;
	/** The deck's rungs, narrowest first, `full` last — this row's altitude is its position in it. */
	ladder: LensDef[];
	/** The containment findings for THIS view only (already sliced by the panel). */
	ladderFindings: Diagnostic[];
	isStarter: boolean;
	isActive: boolean;
	previewedOk: boolean;
	/** This lens's style check on the current deck, if one ran (the panel drops a check the deck has moved past). */
	styleCheck?: StyleCheckState;
	onCheckStyles?: () => void;
	/** Whether the author accepted this check's differences, and how they say so. */
	stylesAccepted: boolean;
	onAcceptStyles: (yes: boolean) => void;
	open: boolean;
	onToggle: () => void;
	onPreview: () => void;
	onTag: (label: string, changes: TagChange[]) => void;
	onApprove: () => void;
	onUnapprove: () => void;
	/** After a retitle: rewrite the composed slides' addresses to the panes the session followed. */
	onFollow?: () => void;
	onRemove: () => void;
}) {
	const { status, members, oldRule } = fact;
	const copy = STATUS_COPY[status];
	// RAW tagged set — every slide the author tagged, so a `single` lens's extra tags stay removable.
	const tagged = React.useMemo(() => new Set(slides.map((s, i) => (isTagged(s, lens) ? i : -1)).filter((i) => i >= 0)), [slides, lens]);
	// Projected membership (what a reader actually gets) — drives which suggestions are still "pending."
	const memberSet = React.useMemo(() => new Set(lensIndices(slides, registry, lens.id)), [slides, registry, lens.id]);
	const pending = suggestions.filter((s) => memberSet.has(s.index) !== s.member);
	const singleOverflow = !!lens.single && tagged.size > 1;

	// The DEPTH note — what kind of view this is, and (for a rung) where it sits in the ladder. It
	// describes STRUCTURE, not a reader affordance: "go deeper" in Present is a separate slice, and
	// promising it here before it exists is the same phantom-lever mistake `lens-default:` shipped with.
	// There is deliberately no branch for "a rung missing from the ladder": `ladder` is built from the
	// same `registry` this row was rendered from, so every rung is in it and `at` is never -1. A
	// defensive third string here would be copy nobody can reach (the landing note above makes the same
	// call for a dangling `lens-default:`).
	const rung = lensKind(lens) === 'rung';
	const at = rung ? ladder.findIndex((l) => l.id === lens.id) : -1;
	const below = at > 0 ? ladder[at - 1] : undefined;
	// The chain is spelled out rather than counted. "Rung 1 of 3" is true — the full deck IS the top
	// rung — but the list above shows only the two non-`full` rows, so a bare count asks the author to
	// reconcile a 3 against a 2. Naming the ladder end to end removes the arithmetic and doubles as the
	// one place the model is taught.
	const chain = ladder.map((l) => l.label).join(' → ');
	const depthNote = !rung
		? 'A cut — a standalone slice, not part of the deck’s depth ladder. There’s no altitude above it.'
		: below
			? `Rung ${at + 1} in the depth ladder (${chain}) — it shows everything in ${below.label}, plus more.`
			: `Rung ${at + 1} in the depth ladder (${chain}) — the shallowest altitude.`;

	function applySuggestions(list: typeof pending) {
		if (!list.length) return;
		onTag(`Suggest → ${lens.label}`, list.map((s) => ({ index: s.index, lensId: lens.id, member: s.member, base: lens.base })));
	}
	function toggleSlide(index: number) {
		onTag(`Edit ${lens.label} membership`, [{ index, lensId: lens.id, member: !tagged.has(index), base: lens.base }]);
	}

	return (
		<li className={cn('rounded-lg border bg-background', isActive ? 'border-[var(--accent)]' : 'border-border')}>
			{/* Header: two lines so it never clips in the narrow Mastro column — the lens NAME on top,
			    then its reader count + a short status pill. The whole header toggles the editor. */}
			<button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-2 px-2.5 py-2 text-left">
				<LensIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
				<span className="min-w-0 flex-1">
					<span className="block truncate text-[12px] font-semibold text-[var(--text-heading)]">{lens.label}</span>
					<span className="mt-1 flex flex-wrap items-center gap-1.5">
						<span className="font-mono text-[10px] text-muted-foreground">{members} slide{members === 1 ? '' : 's'}</span>
						<span title={copy.full} className={cn('rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide', copy.tone)}>{copy.label}</span>
						{ladderFindings.length > 0 && (
							<span
								title={`This rung shows ${ladderFindings.length} slide${ladderFindings.length === 1 ? '' : 's'} that the rung above it doesn’t. Open the view to see which.`}
								className="rounded-full border border-[color-mix(in_srgb,var(--warn)_40%,transparent)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[var(--warn)]"
							>
								Ladder
							</span>
						)}
						{isStarter && <span title="Suggested by your workspace — tag slides and approve to make it yours." className="rounded-full border border-dashed border-border px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-muted-foreground">Starter</span>}
					</span>
				</span>
				<ChevronDown className={cn('mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
			</button>

			{open && (
				<div className="border-t border-border px-2.5 pb-2.5 pt-2">
					{/* Actions: preview, approve/re-approve/un-approve, remove. Approve is GATED on preview. */}
					<div className="flex flex-wrap items-center gap-1.5">
						{/* Preview is disabled with 0 members: there's nothing to show, and previewing an empty view
						    would flash a blank rail then snap back to the full deck (the compose picker also hides it). */}
						<button type="button" onClick={onPreview} disabled={members === 0} title={members === 0 ? 'Tag at least one slide into this view to preview it.' : undefined} className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-45', isActive ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-border text-muted-foreground hover:text-foreground')}><PreviewIcon className="size-3" />{isActive ? 'Previewing' : 'Preview'}</button>
						{(status === 'draft' || status === 'drifted') &&
							(previewedOk ? (
								<button type="button" onClick={onApprove} className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--pass)_45%,transparent)] bg-[color-mix(in_srgb,var(--pass)_10%,transparent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pass)]"><ShieldCheck className="size-3" />{status === 'drifted' ? 'Re-approve' : 'Approve for readers'}</button>
							) : (
								<span title="Preview this view first — you approve what you've seen." className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-[11px] font-semibold text-muted-foreground"><ShieldCheck className="size-3" />Preview to approve</span>
							))}
						{status === 'approved' && (
							<button type="button" onClick={onUnapprove} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground">Unapprove</button>
						)}
						<button type="button" onClick={onRemove} className="ml-auto inline-flex items-center rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:border-[var(--fail,#b3261e)] hover:text-[var(--fail,#b3261e)]">Remove</button>
					</div>

					{status === 'empty' && <p className="mt-2 text-[11px] leading-snug text-muted-foreground">No slides yet. {catalogReady ? 'Suggest a starting set, or tag slides by hand below' : 'Tag slides by hand below'} — then preview and approve.</p>}
					{status === 'hidden' && <p className="mt-2 text-[11px] leading-snug text-muted-foreground">This view is staged (hidden) — readers aren’t offered it even once approved. It’s here for you to build and preview.</p>}
					{status === 'drifted' && <p className="mt-2 text-[11px] leading-snug text-[var(--warn)]">The deck changed since you approved this view, so readers can’t see it until you re-approve.</p>}
					<BrokenNote show={status === 'broken'} detail={fact.broken} onFollow={onFollow} />
					<OldRuleNote show={oldRule} onApprove={onApprove} />
					<StyleCheckNote show={members > 0} check={styleCheck} status={status} boundDigest={lens.styles} accepted={stylesAccepted} onAccept={onAcceptStyles} onCheck={onCheckStyles} />
					{singleOverflow && <p className="mt-2 text-[11px] leading-snug text-muted-foreground">Readers see the first tagged slide in deck order; the others below stay tagged but unshown.</p>}
					<p className="mt-2 text-[11px] leading-snug text-muted-foreground">{depthNote}</p>
					<ComposedSlides compose={lens.compose} />

					{/* The containment invariant, in the author's words. A rung must contain the rung below it —
					    that is what would make a future "go deeper" additive rather than a button that swaps in
					    a different set of slides. Named per slide, because the fix is per slide. */}
					{ladderFindings.length > 0 && (
						<div className="mt-2 rounded-md border border-[color-mix(in_srgb,var(--warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--warn)_8%,transparent)] p-2">
							<p className="text-[11px] font-semibold leading-snug text-[var(--warn)]">
								{ladderFindings.length} slide{ladderFindings.length === 1 ? '' : 's'} here {ladderFindings.length === 1 ? 'is' : 'are'} missing from the rung above.
							</p>
							<p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
								A rung has to contain every rung below it — otherwise going deeper would take a slide away. Add {ladderFindings.length === 1 ? 'it' : 'them'} to the deeper view, or drop {ladderFindings.length === 1 ? 'it' : 'them'} from this one.
							</p>
							<ul className="mt-1 list-none space-y-0.5 pl-0">
								{ladderFindings.map((f) => (
									<li key={`ladder-${f.slide}`} className="flex items-center gap-1.5">
										<span className="w-8 shrink-0 font-mono text-[10px] text-muted-foreground">{(f.slide ?? 0) + 1}</span>
										<span className="min-w-0 flex-1 truncate text-[11px] text-foreground" title={f.message}>{slideTitle(slides[f.slide ?? 0] ?? '')}</span>
									</li>
								))}
							</ul>
						</div>
					)}

					{/* Suggestions the author hasn't reflected yet — each with its rationale. Accept all, or tap one. */}
					{pending.length > 0 && (
						<div className="mt-2.5 rounded-md border border-[color-mix(in_srgb,var(--accent)_22%,transparent)] bg-[var(--accent-soft)] p-2">
							<div className="mb-1 flex items-center gap-1.5">
								<Sparkles className="size-3 text-[var(--accent)]" />
								<span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">{pending.length} suggestion{pending.length === 1 ? '' : 's'}</span>
								<button type="button" onClick={() => applySuggestions(pending)} className="ml-auto rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--on-accent,#fff)]">Accept all</button>
							</div>
							<ul className="list-none space-y-1 pl-0">
								{pending.map((s) => (
									<li key={`${s.index}:${s.member}`} className="flex items-center gap-1.5">
										<button type="button" onClick={() => applySuggestions([s])} aria-label={`Accept: ${s.reason}`} className="grid size-5 shrink-0 place-items-center rounded border border-[color-mix(in_srgb,var(--accent)_40%,transparent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--on-accent,#fff)]"><Check className="size-3" /></button>
										<span className="min-w-0 flex-1 truncate text-[11px] text-foreground" title={s.reason}>{s.member ? 'Add' : 'Drop'} “{slideTitle(slides[s.index] ?? '')}”</span>
									</li>
								))}
							</ul>
						</div>
					)}

					{/* Manual per-slide membership — the author's direct control (the core requirement). Every
					    slide, a checkbox for "in this view," reflecting the slide's OWN tag (so a single-lens's
					    extra tags stay removable). Toggling flips the tag; the library resolves the projection. */}
					<div className="mt-2.5">
						<div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Slides in this view <span className="font-sans font-normal normal-case">· {baseWord(lens.base)}</span></div>
						<ul className="max-h-[220px] list-none space-y-0.5 overflow-y-auto pl-0">
							{slides.map((s, i) => {
								const inView = tagged.has(i);
								const shownToReaders = memberSet.has(i);
								return (
									// biome-ignore lint/suspicious/noArrayIndexKey: the row IS the author slide POSITION — index is its identity (membership is keyed on it), not incidental order.
									<li key={`${lens.id}-slide-${i}`}>
										<button type="button" onClick={() => toggleSlide(i)} aria-pressed={inView} className={cn('flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-[var(--accent-soft)]', !inView && 'opacity-55')}>
											<span className={cn('grid size-4 shrink-0 place-items-center rounded-sm border', inView ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent,#fff)]' : 'border-border')}>{inView && <Check className="size-3" />}</span>
											<span className="w-8 shrink-0 font-mono text-[10px] text-muted-foreground">{i + 1}</span>
											<span className="min-w-0 flex-1 truncate text-[11px] text-foreground">{slideTitle(s)}</span>
											{inView && !shownToReaders && <EyeOff className="size-3 shrink-0 text-muted-foreground" aria-label="tagged but not shown to readers" />}
										</button>
									</li>
								);
							})}
						</ul>
					</div>
				</div>
			)}
		</li>
	);
}

/** A lens approved under the old rule reads approved, but its approval skips the deck's settings and styles (Lente note
 *  §4.2): say so, and offer the one-click way to approve it under v2. */
/** The slides a view makes from panes (Lente note §3.4), named before anyone approves them. Nothing when it makes none. */
function ComposedSlides({ compose }: { compose?: string }) {
	const composed = React.useMemo(() => {
		const r = parseCompose(compose);
		return r.ok ? r.slides : [];
	}, [compose]);
	if (!composed.length) return null;
	return (
		<div className="mt-2">
			<p className="text-[11px] font-semibold leading-snug text-[var(--text-heading)]">
				Makes {composed.length} slide{composed.length === 1 ? '' : 's'} for readers, from two panes each:
			</p>
			<ul className="mt-1 list-none space-y-1 pl-0">
				{composed.map((c) => (
					<li key={c.title} className="text-[11px] leading-snug text-muted-foreground">
						<span className="block font-semibold text-foreground">{c.title}</span>
						<span className="block">From {c.panes.join(', and ')}</span>
						<span className="block">{c.at === 'end' ? 'At the end' : `After ${c.at.after}`}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/** A view whose composed slide names no pane, or two: which address, and the follow after a retitle when there is one. */
function BrokenNote({ show, detail, onFollow }: { show: boolean; detail?: string; onFollow?: () => void }) {
	if (!show) return null;
	return (
		<p className="mt-2 text-[11px] leading-snug text-[var(--warn)]">
			A slide this view makes can’t find its pane: {detail}. Readers can’t see this view until it points at one pane again.
			{onFollow && (
				<>
					{' '}
					<button type="button" onClick={onFollow} className="font-semibold text-foreground underline underline-offset-2">Follow the retitle</button>, then preview and re-approve.
				</>
			)}
		</p>
	);
}

function OldRuleNote({ show, onApprove }: { show: boolean; onApprove: () => void }) {
	if (!show) return null;
	return (
		<p className="mt-2 text-[11px] leading-snug text-muted-foreground">
			Approved under the old rule, which does not check the deck’s settings and styles.{' '}
			<button type="button" onClick={onApprove} className="font-semibold text-foreground underline underline-offset-2">Approve again</button> to check them too.
		</p>
	);
}

/** A lens's style check: running, its result, or why it could not run, each tied to the hash it ran on. */
type StyleCheckState = { hash: string; running: true } | { hash: string; result: StyleCheck } | { hash: string; error: string };

/** One slide's kinds of change, in plain words, most serious first. */
const KIND_WORDS: Record<DifferenceKind, string> = {
	reveals: 'shows something the full deck hides',
	hides: 'hides something the full deck shows',
	restyles: 'looks different',
};

/** The check's phase, for tests and styling: idle, running, or whether its result found differences. */
function styleCheckPhase(check: StyleCheckState | undefined): string {
	if (check && 'result' in check) return check.result.drift.length ? 'differences' : 'none';
	return check && 'running' in check ? 'running' : 'idle';
}

/** The check's one-line state: running, its result, why it could not run, or what an approval already bound. */
function styleCheckHeadline(check: StyleCheckState | undefined, status: string, boundDigest?: string): string {
	if (check && 'running' in check) return 'Checking how each slide looks without the others…';
	if (check && 'error' in check) return check.error;
	if (check && 'result' in check) {
		const pages = check.result.drift.length;
		if (!pages) return 'Every kept slide looks the same as in the full deck.';
		return `${pages} slide${pages === 1 ? ' looks' : 's look'} different once the other slides are dropped.`;
	}
	if (!boundDigest) return 'Check that each slide looks the same once the other slides are dropped.';
	return status === 'drifted'
		? 'This view was approved with style differences. Check styles again before you re-approve, or they are dropped and its export is refused.'
		: 'Approved with style differences. Check again to see them.';
}

/** Each slide that looks different, in plain words, with every difference; then the slides the check could not pair. */
function StyleCheckList({ result }: { result: StyleCheck }) {
	const n = result.unpaired.length;
	return (
		<>
			<ul className="mt-1.5 space-y-1.5">
				{result.drift.map((d) => (
					<li key={d.page} className="text-[11px] leading-snug">
						<span className="font-semibold text-[var(--warn)]">Slide {d.page} {differenceKinds(d.entries).map((k) => KIND_WORDS[k]).join(', and ')}.</span>
						<span className="mt-0.5 block text-muted-foreground">{d.differences.join('; ')}</span>
					</li>
				))}
			</ul>
			{n > 0 && (
				<p className="mt-1 text-[10.5px] leading-snug text-muted-foreground">Slide{n === 1 ? '' : 's'} {result.unpaired.join(', ')} change by what the engine fills in from position (an agenda, a contents list), so {n === 1 ? 'it was' : 'they were'} not compared.</p>
			)}
		</>
	);
}

/** The explicit choice to approve the differences a check showed (the trio on the Lente plan's PR 8). */
function AcceptStyles({ result, accepted, onAccept }: { result: StyleCheck; accepted: boolean; onAccept: (yes: boolean) => void }) {
	const reveals = result.drift.some((d) => differenceKinds(d.entries).includes('reveals'));
	return (
		<label className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-[var(--text-heading)]">
			<input type="checkbox" checked={accepted} onChange={(e) => onAccept(e.target.checked)} className="mt-0.5" />
			<span>
				Approve the view with these differences{reveals ? ': readers will see what the full deck hides' : ''}. Unticked, Approve records none, and the view's export is refused while they remain.
			</span>
		</label>
	);
}

/**
 * The #2053 check for one lens (Lente note §12), in plain words: each slide that looks different once the others are
 * dropped, with every difference, and an explicit choice to approve them. Approve binds the differences only when the
 * author accepts them here; a `--lens` export with any other difference, or with none accepted, is refused.
 */
function StyleCheckNote({ show, check, status, boundDigest, accepted, onAccept, onCheck }: { show: boolean; check?: StyleCheckState; status: string; boundDigest?: string; accepted: boolean; onAccept: (yes: boolean) => void; onCheck?: () => void }) {
	if (!show || !onCheck) return null;
	const running = !!check && 'running' in check;
	const result = check && 'result' in check ? check.result : undefined;
	const differs = !!result && result.drift.length > 0;
	return (
		<div className="mt-2 rounded-md border border-border px-2 py-1.5" data-lens-style-check={styleCheckPhase(check)}>
			<div className="flex items-center gap-2">
				<p className="min-w-0 flex-1 text-[11px] leading-snug text-muted-foreground">{styleCheckHeadline(check, status, boundDigest)}</p>
				<button type="button" onClick={onCheck} disabled={running} className="inline-flex shrink-0 items-center rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground disabled:cursor-wait disabled:opacity-60">
					{result ? 'Check again' : 'Check styles'}
				</button>
			</div>
			{result && <StyleCheckList result={result} />}
			{result && differs && status !== 'approved' && <AcceptStyles result={result} accepted={accepted} onAccept={onAccept} />}
		</div>
	);
}
