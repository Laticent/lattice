// THE RUNNING HALF OF THE STUDIO'S DOOR FOR CODE PACKAGES (door.ts is the state and the entry).
//
// Loaded by `renderWithCodePackages` only when the Library holds a code package, so the shared
// kernel, the slide sanitizer, the runner and the shipped claim list stay out of the Studio's and
// the Playground's first load (docs/route-budget.json).

// Segno's own slot compiler (`@laticent/segno/read`), the one every host and plugin compiles a slot with.
import { compileSlot } from '@laticent/segno/read';
import DOMPurify from 'dompurify';
import { captureHook, claimKey, engineClaimsOf, SLIDE_MS, slideInput, spliced, substituteHook, withFailureNote } from '../../../../lib/core/code-door-core.mjs';
import { deckPluginList } from '../../../../lib/core/deck-plugins.mjs';
import { doorFinish, doorFinishFence, doorFinishInline } from '../../../../lib/core/door-attr.mjs';
import { createSlideSanitizer } from '../../../../lib/core/sanitize-slide-html.mjs';
import { activePluginNames, aspectOfOutput, captureFences, fenceCaptureNotes, fenceInput, fenceKey, fenceMarkup, fenceNamespace, fenceOutputNote, fencePlaceholder, inlineInput, inlineMarkup, inlinePlaceholder, placeholderHint, planFencePlugins, scopePluginCss, substituteFences, withFenceNote } from '../../../../lib/packages/code-door-fence.mjs';
import FENCE_DOOR from '../../../../lib/packages/fence-door.generated.json';
import SHIPPED from '../../../../lib/packages/packages.generated.json';
import { checkReturnData, fillReturnSlots, returnAttr, SLOT_FILL_MAX, slotFills, splitReturn } from '../../../../lib/packages/plugin-returns.mjs';
import type { CodePackagesStatus, Renderer, StampEntries, StudioCodePackage, StudioPlugin } from './door';
import { openPackageFrame, type PackageFrame } from './runner';
import { getWaits } from './shared';

// The palette token names every theme defines, handed to a package in its slide's facts. The theme
// core is already a chunk of its own (import-gate.ts); this module is itself loaded only when a
// render meets a code package, so it costs the first load nothing.
// A load that fails (a stale chunk after a deploy) is forgotten, and its error reads "not loaded",
// which the door treats as a failure of the moment and runs again next render; kept, it failed every
// package in the tab until a reload (the checker).
let tokensLoad: Promise<string[]> | null = null;
const contractTokens = () =>
	(tokensLoad ??= import('@/playground/theme-core.generated.js').then(
		(m) => m.requiredTokenList() as string[],
		() => {
			tokensLoad = null;
			throw new Error('the palette token list was not loaded');
		},
	));

type DoorFinish = (doc: Document, sanitize: (html: string, filter: unknown) => string, html: string, handed: string, pkg: string) => { html: string; classes: string[] } | { error: string };
type DoorFinishFence = (doc: Document, sanitize: (html: string, filter: unknown) => string, html: string, pkg: string) => { html: string } | { error: string };
type Claim = { i: number; pkg: string; index: number; html: string; idPrefix: string; baseUrl: string };
type Hook = (html: string, ctx: { slideIndex: (i: number) => number; idPrefix: string }) => string;

const ENGINE_CLAIMS: readonly string[] = engineClaimsOf(SHIPPED);
// The fence names and inline kinds a shipped plugin owns: generated from the manifests, and pinned to the CLI
// door's live reads by test/unit/cli/fence-door-data.test.js. (No slide is off-limits: no pass reads a plugin's
// output as an address, spec/LPM.md §10.)
const SHIPPED_FENCES: readonly string[] = FENCE_DOOR.shippedFences;
const SHIPPED_KINDS: readonly string[] = FENCE_DOOR.shippedKinds;
const HIGHLIGHT_LANGUAGES = new Set<string>(FENCE_DOOR.highlightLanguages);
const RENDER_BUDGET_MS = 30_000;
/**
 * The most package output ONE render sanitizes, across every slide. The sanitizer runs on the
 * Studio's main thread, and twelve slides of 3.9 million characters each froze it for ten seconds
 * (the red team); the per-slide cap alone did not bound a render.
 */
const RENDER_OUTPUT_MAX = 4_000_000;
const MEMO_MAX = 400;

const memo = new Map<string, string>();
/** Why a remembered inline span did not draw, by its memo key: told again whenever the memo is reused. */
const spanFailures = new Map<string, string>();
/** The RAW length of each remembered fence result, so a remembered result counts against the cap as a fresh one did. */
const rawLength = new Map<string, number>();
/** What a remembered fence result RETURNED besides its drawing (`{ html, data }`), by its memo key: checked again on every render that reuses it. */
const returnedData = new Map<string, Record<string, unknown>>();
/** The memo keys whose entry is a DRAWING, not a failure note: only those take a host slot's value. */
const okKeys = new Set<string>();
/** Code that failed to load, by digest, with why: not retried on every render. */
const unloadable = new Map<string, string>();

/**
 * The package's sandbox FOR ONE RENDER: opened on the render's first claim of it and closed when the
 * render ends. A worker kept for the session let a package carry one deck's content into another
 * deck's slides through its own module state (the red team); a render's worker sees one deck. A
 * spent frame (a timeout) is replaced within the render.
 */
async function frameFor(p: { code: string; sha256: string }, frames: Map<string, Promise<PackageFrame>>, fence = false): Promise<PackageFrame> {
	const broken = unloadable.get(p.sha256);
	if (broken) throw new Error(broken);
	const open = frames.get(p.sha256);
	if (open) {
		const fr = await open.catch((e: Error) => {
			// A load that ran past its time is not tried again in the same render: each try costs the
			// load's whole limit (the checker). The next render tries once more.
			if (/did not finish loading/.test(e.message)) throw e;
			return null;
		});
		if (fr && !fr.closed) return fr;
	}
	const next = openPackageFrame(p.code, { fence });
	frames.set(p.sha256, next);
	next.catch((e: Error) => {
		// Code that throws or does not parse at load will not load on the next keystroke either:
		// remembered by digest. A load that only ran long is tried again.
		// So will code the runner refuses before any frame opens (its syntax, its shape).
		if (/failed to load|^code sandbox: /.test(e.message)) unloadable.set(p.sha256, e.message);
	});
	return next;
}

/**
 * The fields an inline span's record holds, read by its kind's declared slot (2026-10-14-plugin-inline-door.md §4.3),
 * as plain data the worker can be handed; null when the kind declares no slot, the slot does not compile, or the
 * record does not read. Compiled once per plugin version and kind. The renderer still gets the span's text, so a
 * kind with no slot reads its own record.
 */
type InlineSlot = { read: (text: string) => { ok: boolean; value?: unknown } };
const slots = new Map<string, InlineSlot | null>();
function inlineFields(p: StudioPlugin, kind: string, text: string): Record<string, unknown> | null {
	const key = `${p.sha256}\u0000${kind}`;
	if (!slots.has(key)) {
		const spec = p.kinds?.find((k) => k.name === kind)?.slot;
		let compiled: InlineSlot | null = null;
		try {
			compiled = spec && typeof spec === 'object' ? (compileSlot(spec as Parameters<typeof compileSlot>[0], `${p.name}.inline.${kind}`) as unknown as InlineSlot) : null;
		} catch {
			compiled = null;
		}
		if (slots.size > 400) slots.clear();
		slots.set(key, compiled);
	}
	const slot = slots.get(key);
	if (!slot) return null;
	const read = slot.read(text.slice(kind.length + 1));
	return read.ok && read.value && typeof read.value === 'object' ? (JSON.parse(JSON.stringify(read.value)) as Record<string, unknown>) : null;
}

let sanitizeWith: ((html: string, filter: unknown) => string) | null = null;
function doorSanitizer() {
	if (!sanitizeWith) {
		let current: unknown = () => false;
		const sanitize = createSlideSanitizer(DOMPurify, window, { filterAttr: (t: string, n: string, v: string) => (current as (a: string, b: string, c: string) => boolean | string)(t, n, v) });
		sanitizeWith = (html, filter) => {
			current = filter;
			try {
				return sanitize(html);
			} finally {
				current = () => false;
			}
		};
	}
	return sanitizeWith;
}

/** The most characters the memo holds in all: 400 entries of a few megabytes each would be a tab's worth of memory. */
const MEMO_CHARS_MAX = 24_000_000;
let memoChars = 0;
function remember(key: string, section: string) {
	const drop = (k: string) => {
		memoChars -= memo.get(k)?.length ?? 0;
		memo.delete(k);
		rawLength.delete(k);
		spanFailures.delete(k);
		returnedData.delete(k);
		okKeys.delete(k);
	};
	if (memo.has(key)) drop(key);
	while (memo.size && (memo.size >= MEMO_MAX || memoChars + section.length > MEMO_CHARS_MAX)) drop(memo.keys().next().value as string);
	memoChars += section.length;
	memo.set(key, section);
}

/** A plugin's scoped sheet as the stamp carries it (door.ts `codePackagesStamp`), kept per name and stylesheet: a re-import
 *  can change the stylesheet and keep the code, and the digest does not cover the stylesheet. */
const sheets = new Map<string, string>();
function sheetOf(p: StudioPlugin): string {
	const key = `${p.name}\u0000${p.css}`;
	let sheet = sheets.get(key);
	if (sheet === undefined) {
		if (sheets.size > 64) sheets.clear();
		sheet = scopePluginCss(p.name, p.css as string);
		sheets.set(key, sheet);
	}
	return sheet;
}

/** The door past its no-package fast path: two renders around the code-packages slot and the plugin-fence slot. */
/** The door's state this running half reads, handed in by door.ts so this module never imports it back. */
export type DoorState = Pick<typeof import('./door'), 'codePackages' | 'isApproved' | 'isPluginApproved' | 'rememberAspect' | 'rememberedAspect' | 'report' | 'studioPlugins'>;

export async function runWithCodePackages<R extends { html: string }>(door: DoorState, PG: Renderer, source: string, theme: string, engineOpts: Record<string, unknown> | undefined, reporting: boolean, stamp: StampEntries | null = null, handed: string | null = null): Promise<R> {
	const { codePackages, isApproved, isPluginApproved, rememberAspect, rememberedAspect, report, studioPlugins } = door;
	// What this render DRAWS as approved: approved now AND in the stamp its CSS carries, when the caller gave that CSS
	// (door.ts `approvalsInStamp`), so the markup and the plugin's sheet come from one moment. The stamp only ever
	// narrows: code runs on a live approval, so a stale stamp cannot run a plugin whose approval was withdrawn.
	// What it REPORTS as unapproved stays live: the notice asks for a yes not given yet, and a render that started
	// before the yes must not bring the question back.
	// A name the stamp does not list at all (`stampEntries`) is drawn as with no stamp: by the live approval, and for a
	// styled plugin only where the CSS carries its sheet (below).
	const byStamp = (k: string) => !stamp || !stamp.listed.has(k) || stamp.approved.has(k);
	const pluginKey = (p: StudioPlugin) => `plugin/${p.name}@${p.sha256.slice(0, 16)}`;
	const drawsApproved = (p: StudioCodePackage) => isApproved(p) && byStamp(`${p.name}@${p.sha256.slice(0, 16)}`);
	const drawsPluginApproved = (p: StudioPlugin) => isPluginApproved(p) && byStamp(pluginKey(p));
	const packages = codePackages();
	// A snapshot: the Library can change the set while this render awaits a sandbox.
	const pkgs = new Map(packages);
	const names = [...pkgs.keys()];
	// Keys carry the code's DIGEST, not the code (400 keys of a 235 KB package held 94 MB; the checker).
	const digestOf = new Map([...pkgs.values()].map((p) => [p.name, p.sha256]));
	const baseUrl = typeof engineOpts?.baseUrl === 'string' ? engineOpts.baseUrl : '';
	// THE PLUGINS' FENCES. Which plugins run, and a note for each that does not, are the CLI door's rules
	// (planFencePlugins): a fence name two plugins claim, a shipped plugin's, a name whose prefix overlaps another's.
	const installed = new Map(studioPlugins());
	const plan = planFencePlugins(
		[...installed.values()].map((p) => ({ name: p.name, fence: p.fence, kinds: (p.kinds ?? []).map((k) => k.name) })),
		{ shipped: SHIPPED_FENCES, isLanguage: (n: string) => HIGHLIGHT_LANGUAGES.has(n), shippedKinds: SHIPPED_KINDS },
	);
	const offered = new Map(plan.run.map((p: { name: string }) => [p.name, installed.get(p.name) as StudioPlugin]));
	// What runs by what it draws: a fence or a kind two plugins share is in neither map (planFencePlugins).
	const fences = plan.fences as Map<string, string>;
	const kinds = plan.kinds as Map<string, string>;
	const pluginDigestOf = new Map([...offered.values()].map((p) => [p.name, p.sha256]));
	// `plugins:` in the deck's front matter is what ACTIVATES a plugin (decision 11); the rest are offered.
	const drawsAny = fences.size > 0 || kinds.size > 0;
	const declared = drawsAny ? activePluginNames(source, installed.keys()) : new Set<string>();
	const cap = captureHook(names, { baseUrl, engineClaims: ENGINE_CLAIMS }) as { hook: Hook; claims: Claim[] };
	// An escape (`\@kind{…}`) is finished only for the kinds of plugins the deck lists, as the CLI (which runs only
	// those) does: an unlisted plugin's escape is code the engine left, on every surface alike (the checker, the red team).
	const escapeKinds = [...kinds].filter(([, pkg]) => declared.has(pkg)).map(([k]) => k);
	const capFences = captureFences(fences, { names, engineClaims: ENGINE_CLAIMS, kinds, escapeKinds });
	// Every installed plugin's name goes to the engine, refused or not, so a deck that lists one is not told no plugin has that name.
	const externalPlugins = [...installed.keys()];
	const first = PG.render(source, theme, { ...engineOpts, codePackages: cap.hook, ...(externalPlugins.length ? { externalPlugins } : {}), ...(drawsAny ? { codeFences: capFences } : {}) }) as R;
	// Notes about plugins the deck lists (a refused plugin says why, even when no plugin runs); not about every installed one.
	const listedNames = installed.size ? new Set(deckPluginList(source)) : new Set<string>();
	const planNotes = plan.notes.filter((n: string) => [...listedNames].some((name) => new RegExp(`(^|[^a-z0-9-])${name.replace(/[^a-z0-9-]/g, '')}([^a-z0-9-]|$)`).test(n)));
	const notes = [...planNotes, ...(drawsAny ? fenceCaptureNotes(capFences, fences) : [])];
	if (!cap.claims.length && !capFences.claims.length && !capFences.escapes) {
		if (reporting) report({ unapproved: [], failed: [], ...(notes.length ? { notes } : {}) });
		return first;
	}
	const started = Date.now();
	const frames = new Map<string, Promise<PackageFrame>>();
	let total = 0;
	// The plugins' fences spend a pool of their own, in claim order, like the CLI door's: slide packages cannot starve them.
	let fenceTotal = 0;
	const sections = new Map<string, string>();
	/** What each block drawn THIS render returned, by its key: what the returns check reads. */
	const drawnData = new Map<string, Record<string, unknown>>();
	/** The fence blocks whose DRAWING is on the page this render (not a note, a placeholder or a cap's replacement): the only ones a host slot fills. */
	const onPage = new Set<string>();
	const unapproved = new Map<string, StudioCodePackage | StudioPlugin>();
	const failed: CodePackagesStatus['failed'] = [];
	const unlisted = new Set<string>();
	for (const c of cap.claims) {
		const p = pkgs.get(c.pkg);
		if (!p) continue;
		const key = claimKey(c, p.sha256);
		if (sections.has(key)) continue;
		// Approval first, then the memo: a result drawn before an approval was withdrawn is not shown.
		if (!drawsApproved(p)) {
			if (!isApproved(p)) unapproved.set(p.name, p);
			sections.set(key, withFailureNote(c.html, c.pkg, 'its code has not been approved in this browser'));
			continue;
		}
		const known = memo.get(key);
		if (known) {
			// Remembered output counts against the render's cap as fresh output does (the checker: a
			// deck of remembered 3M-character slides went into the render uncounted).
			total += known.length;
			sections.set(key, total > RENDER_OUTPUT_MAX ? withFailureNote(c.html, c.pkg, `the render's code packages returned more than ${RENDER_OUTPUT_MAX.toLocaleString('en-US')} characters in all`) : known);
			continue;
		}
		let why: string | null = null;
		// A refusal of the manifest's facts version (slideInput marks it), which re-importing fixes.
		let manifestRefusal = false;
		let out = '';
		if (Date.now() - started > RENDER_BUDGET_MS) why = `the render's ${RENDER_BUDGET_MS / 1000} s budget for code packages ran out`;
		else {
			try {
				// The facts in the version the package's manifest declares; an undeclared one (a package saved
				// before the declaration existed) throws here and the slide keeps its note.
				const input = slideInput(c, await contractTokens(), p.facts as number);
				const raw = await (await frameFor(p, frames)).run(input, SLIDE_MS);
				total += raw.length;
				if (total > RENDER_OUTPUT_MAX) throw new Error(`the render's code packages returned more than ${RENDER_OUTPUT_MAX.toLocaleString('en-US')} characters in all`);
				const done = (doorFinish as DoorFinish)(document, doorSanitizer(), raw, c.html, c.pkg);
				if ('error' in done) why = done.error;
				else out = spliced(c.html, done.html, done.classes, c.pkg);
			} catch (e) {
				why = e instanceof Error ? e.message : String(e);
				manifestRefusal = (e as { factsVersion?: boolean })?.factsVersion === true;
			}
		}
		if (why) {
			failed.push({ name: c.pkg, slide: c.index + 1, why });
			const noted = withFailureNote(c.html, c.pkg, why);
			sections.set(key, noted);
			// A throw or a bad return fails the same way for the same input, so it is remembered; a
			// failure of TIME (a deadline, the budget, a stopped sandbox, a load that ran long) may be
			// the machine's, not the package's, and runs again next time (the inversion lens).
			// A facts-version refusal is the MANIFEST's, and the memo keys on the code alone: re-importing with
			// the declaration fixed must draw, so it is not remembered either (marked by slideInput, never
			// matched from a message a package could also throw).
			if (!manifestRefusal && !/budget|was stopped|did not finish|not loaded|in all/.test(why)) remember(key, noted);
		} else {
			remember(key, out);
			sections.set(key, out);
		}
	}
	// The plugins' fences, in claim order: the output cap, like the CLI door's, is spent down in that order.
	for (const c of capFences.claims) {
		const p = offered.get(c.pkg);
		if (!p) continue;
		const key = fenceKey(c, p.sha256);
		if (sections.has(key)) continue;
		const kindOf = (c as { inline?: string }).inline;
		if (!declared.has(p.name) && kindOf) {
			// An inline span of an unlisted plugin: the inline chip, sized by the kind's declared placeholder.
			sections.set(key, inlinePlaceholder(p.name, kindOf, p.kinds?.find((k) => k.name === kindOf)?.placeholder));
			unlisted.add(p.name);
			continue;
		}
		if (!declared.has(p.name)) {
			// Not in the deck's `plugins:`: nothing runs, and a drawn placeholder stands where the block is.
			// The plugin's declared placement; for a figure, the proportions it last DREW at win over the declared ones.
			const hint = placeholderHint(p.placeholder);
			// (`fencePlaceholder` keeps an aspect only for a figure, so a remembered one cannot size a stage or a chip.)
			sections.set(key, fencePlaceholder(p.name, { ...hint, aspect: rememberedAspect(p.sha256) ?? hint.aspect }));
			unlisted.add(p.name);
			continue;
		}
		// A span that cannot draw keeps its code: a note is a block, and a block in a sentence breaks it. The strip says why.
		const notDrawn = (why: string) => (kindOf ? c.block : withFenceNote(c.block, c.pkg, why));
		if (!drawsPluginApproved(p)) {
			if (!isPluginApproved(p)) unapproved.set(`plugin/${p.name}`, p);
			// The same drawn card as an unlisted plugin's, with its own words: the strip above the preview is where the yes is given.
			const hint = placeholderHint(p.placeholder);
			// A span keeps its code: a card in a sentence would take the author's words out of a shared file, and the strip says why.
			sections.set(key, kindOf ? c.block : fencePlaceholder(p.name, { ...hint, aspect: rememberedAspect(p.sha256) ?? hint.aspect }, 'unapproved'));
			continue;
		}
		const known = memo.get(key);
		const knownData = returnedData.get(key);
		const knownWhy = kindOf ? spanFailures.get(key) : undefined;
		if (known && knownWhy) {
			failed.push({ name: c.pkg, slide: c.slide + 1, why: knownWhy });
			sections.set(key, known);
			continue;
		}
		if (known) {
			fenceTotal += rawLength.get(key) ?? known.length;
			if (fenceTotal > RENDER_OUTPUT_MAX) sections.set(key, notDrawn(fenceOutputNote(RENDER_OUTPUT_MAX)));
			else {
				sections.set(key, known);
				if (knownData) drawnData.set(key, knownData);
				if (okKeys.has(key)) onPage.add(key);
			}
			continue;
		}
		let why: string | null = null;
		let out = '';
		let rawLen = 0;
		let data: Record<string, unknown> | null = null;
		if (Date.now() - started > RENDER_BUDGET_MS) why = `the render's ${RENDER_BUDGET_MS / 1000} s budget for code packages ran out`;
		else {
			try {
				const fields = kindOf ? inlineFields(p, kindOf, c.body) : null;
				// A kind that declares a slot is handed only a record the slot reads (the CLI door's rule, code-door.js).
				if (kindOf && !fields && p.kinds?.find((k) => k.name === kindOf)?.slot) throw new Error(`\`${c.body.slice(0, 60)}\` does not read as the kind's declared slot`);
				const input = kindOf ? inlineInput(c as Parameters<typeof inlineInput>[0], fields) : fenceInput(c);
				const answer = await (await frameFor(p, frames, true)).runFence(input, SLIDE_MS);
				// A renderer's `{ html, data }` crosses as one string (code-shape.mjs RETURN_ENVELOPE): the html goes on to
				// the sanitizer like any output, and the data waits for the returns check below.
				const parts = splitReturn(answer);
				if ('error' in parts) throw new Error(parts.error);
				const raw = parts.html;
				data = parts.data ?? null;
				// Returned data counts against the cap with the drawing, as in the CLI door (code-door.js).
				rawLen = raw.length + (data ? JSON.stringify(data).length : 0);
				fenceTotal += rawLen;
				if (fenceTotal > RENDER_OUTPUT_MAX) throw new Error(fenceOutputNote(RENDER_OUTPUT_MAX));
				const done = ((kindOf ? doorFinishInline : doorFinishFence) as DoorFinishFence)(document, doorSanitizer(), raw, fenceNamespace(p.name));
				if ('error' in done) why = done.error;
				else {
					out = kindOf ? inlineMarkup(c.pkg, kindOf, done.html) : fenceMarkup(c.pkg, done.html);
					if (!kindOf) rememberAspect(p.sha256, aspectOfOutput(done.html));
					// Serialization expands text (a non-breaking space is six characters): the cap counts what is spliced in too.
					if (out.length > raw.length) {
						fenceTotal += out.length - raw.length;
						rawLen = out.length;
						if (fenceTotal > RENDER_OUTPUT_MAX) throw new Error(fenceOutputNote(RENDER_OUTPUT_MAX));
					}
				}
			} catch (e) {
				why = e instanceof Error ? e.message : String(e);
			}
		}
		if (why) {
			failed.push({ name: c.pkg, slide: c.slide + 1, why: kindOf ? `@${kindOf}{…}: ${why}` : why });
			const noted = notDrawn(why);
			sections.set(key, noted);
			if (!/budget|was stopped|did not finish|not loaded|in all/.test(why)) {
				remember(key, noted);
				// A span's failure leaves no note on the slide (it keeps its code), so the reason is kept beside it and told
				// again on every render that reuses it: remembered alone, the strip lost it after one keystroke (the checker).
				if (kindOf) spanFailures.set(key, failed[failed.length - 1].why);
			}
		} else {
			remember(key, out);
			okKeys.add(key);
			rawLength.set(key, rawLen);
			if (data) {
				returnedData.set(key, data);
				drawnData.set(key, data);
			}
			sections.set(key, out);
			onPage.add(key);
		}
	}
	// THE RETURNS CHECK, the CLI door's (code-door.js; plugin-returns.mjs; owner decisions 11 and 12). Every value a
	// plugin handed back is held to the fields it declared, on every render, a remembered result included. One value
	// that breaks the declaration disables the plugin for the whole render, and the strip says why.
	const disabled = new Map<string, { why: string; slide: number }>();
	const valuesOf = new Map<string, Array<[string, string]>>();
	for (const c of capFences.claims) {
		const p = offered.get(c.pkg);
		const key = p ? fenceKey(c, p.sha256) : '';
		// Only a result that is ON the page is checked: one the cap replaced with a note returns nothing. Read from this
		// render's own record, not the memo, which a later block's result can evict mid-render (the checker).
		const data = p ? drawnData.get(key) : undefined;
		if (!p || !data || disabled.has(p.name)) continue;
		const r = checkReturnData(data, p.returns ?? []);
		if ('violation' in r) disabled.set(p.name, { why: r.violation, slide: c.slide + 1 });
		else valuesOf.set(key, r.values);
	}
	for (const [name, { why, slide }] of disabled) failed.push({ name: `plugin/${name}`, slide, why: `the plugin is disabled for this render, because ${why}; nothing it drew or returned is on the page` });
	// Where each value lands: `data-returned-<plugin>--<name>` on the slide's own <section>. Two blocks of one plugin on one slide
	// that return different values for one name: the first, in deck order, is kept, and the strip says so once.
	const attrs = new Map<string, Array<[string, string]>>();
	const onSlide = new Map<number, Map<string, string>>();
	const clashes = new Set<string>();
	const slotBudget = { left: SLOT_FILL_MAX };
	for (const c of capFences.claims) {
		const p = offered.get(c.pkg);
		if (!p) continue;
		const key = fenceKey(c, p.sha256);
		const kindOf = (c as { inline?: string }).inline;
		const off = disabled.get(p.name);
		if (off) {
			sections.set(key, kindOf ? c.block : withFenceNote(c.block, c.pkg, `the plugin was disabled for this render, because ${off.why}`));
			continue;
		}
		const values = valuesOf.get(key);
		// HOST SLOTS: `${field}` in the drawing's visible text takes the checked value (plugin-returns.mjs), after the check above.
		const declared = p.returns ?? [];
		if (onPage.has(key) && declared.length) {
			const filled = fillReturnSlots(sections.get(key) as string, slotFills(values, declared), { inline: !!kindOf, budget: slotBudget });
			if (filled === null) {
				const why = `the values it returned grew its drawing past the ${SLOT_FILL_MAX.toLocaleString('en-US')}-character limit when the host filled its slots`;
				failed.push({ name: c.pkg, slide: c.slide + 1, why });
				sections.set(key, kindOf ? c.block : withFenceNote(c.block, c.pkg, why));
				// A note now, not the plugin's drawing: the stamp-less override below leaves it standing (#3292).
				onPage.delete(key);
				continue;
			}
			sections.set(key, filled);
		}
		if (!values?.length) continue;
		const here = onSlide.get(c.slide) ?? new Map<string, string>();
		onSlide.set(c.slide, here);
		const mine: Array<[string, string]> = [];
		for (const [field, value] of values) {
			const attr = returnAttr(p.name, field);
			if (!here.has(attr)) {
				here.set(attr, value);
				mine.push([attr, value]);
			} else if (here.get(attr) !== value && !clashes.has(`${p.name}\u0000${field}`)) {
				clashes.add(`${p.name}\u0000${field}`);
				failed.push({ name: c.pkg, slide: c.slide + 1, why: `it returned two different values for ${field} on this slide; the first block's is kept` });
			}
		}
		if (mine.length) attrs.set(key, mine);
	}
	// CSS that does not speak for a styled plugin (no stamp of this page, or a stamp that does not list it) and does not
	// carry its sheet: on a reload a render can begin before the Studio's stamp holds the plugins, and its drawing painted
	// the badge's words with no fill (#3292). That render shows the block as the engine drew it instead. The plugin still
	// ran and its result is remembered, so the next render, with the stamp, draws at once. CSS that carries the sheet
	// under a stamp with no nonce draws it. Judged by the CSS the render paints with, so a render begun with older CSS
	// cannot race the shell.
	// Each drawn block carries the key its afterimage is kept under (wait-capture.ts records it; wait.ts draws it).
	// A preview only (it carries `codeStatus` or `codeApproval`): an export never carries a wait or its key.
	const waits = reporting || handed !== null ? getWaits() : null;
	for (const c of waits ? capFences.claims : []) {
		const p = offered.get(c.pkg);
		if (!waits || !p || (c as { inline?: string }).inline) continue;
		const key = fenceKey(c, p.sha256);
		const html = sections.get(key);
		if (!onPage.has(key) || !html) continue;
		sections.set(key, html.replace('<div data-lattice-plugin="', `<div data-lattice-wait-key="${waits.waitKey(p.sha256.slice(0, 16), c.body)}" data-lattice-plugin="`));
	}
	if (handed !== null) {
		const hidden = new Set<string>();
		for (const c of capFences.claims) {
			const p = offered.get(c.pkg);
			if (!p?.css || disabled.has(p.name) || stamp?.listed.has(pluginKey(p)) || handed.includes(sheetOf(p))) continue;
			const key = fenceKey(c, p.sha256);
			// Only the plugin's own drawing (`onPage`): a placeholder (unapproved, unlisted), an inline chip or a note
			// stands as the door drew it, as it does in the export.
			if (!onPage.has(key)) continue;
			// The block's wait (wait.ts: its afterimage, else a skeleton), else the engine's own block for an inline chip.
			const reg = { name: p.name, placement: p.placeholder?.placement ?? 'figure', aspect: rememberedAspect(p.sha256) ?? p.placeholder?.aspect, sha: p.sha256.slice(0, 16) };
			sections.set(key, (c as { inline?: string }).inline ? c.block : (waits?.waitMarkup(reg, c.body) ?? c.block));
			attrs.delete(key);
			hidden.add(c.pkg);
		}
		// A clash note speaks of a block this render no longer shows: the next render, which draws them, reports it.
		if (hidden.size) {
			const kept = failed.filter((f) => !(hidden.has(f.name) && f.why.endsWith("the first block's is kept")));
			failed.length = 0;
			failed.push(...kept);
		}
	}
	for (const f of frames.values()) f.then((fr) => fr.close()).catch(() => {});
	if (reporting) report({ unapproved: [...unapproved.values()], failed, ...(unlisted.size ? { offered: [...unlisted].map((n) => offered.get(n) as StudioPlugin) } : {}), ...(notes.length ? { notes } : {}) });
	return PG.render(source, theme, {
		...engineOpts,
		codePackages: substituteHook(names, sections, digestOf, { baseUrl, engineClaims: ENGINE_CLAIMS }),
		...(externalPlugins.length ? { externalPlugins } : {}),
		...(drawsAny ? { codeFences: substituteFences(fences, sections, pluginDigestOf, { names, engineClaims: ENGINE_CLAIMS, kinds, escapeKinds, attrs }) } : {}),
	}) as R;
}
