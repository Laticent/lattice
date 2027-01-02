import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { layoutSettled } from './barriers';
import { watchThroughTest } from './browser-exit';

// Shared harness for the Studio E2E suite. Playwright gives each test its own
// browser context, so `localStorage` (the `feybon-studio-*` keys) starts empty
// per test — no manual reset needed, and a within-test reload keeps what the app
// persisted (which the persistence spec relies on).

// ── E2E-critical chrome selector contract ──────────────────────────────────
// These accessible names are an IMPLICIT CONTRACT between the Studio chrome
// (docs/src/components/studio/*) and this suite: dozens of specs open panels and
// read state by targeting controls via their accessible name. Renaming, moving,
// or retiring one of these WITHOUT updating this map is exactly the drift that
// silently broke 19 e2e specs after the #771/#773 settings-panel redesign — the
// unit tier was updated, the e2e tier (nightly, off the PR gate) was not, so
// nothing failed pre-merge (#780, fixed in #782;
// engineering/decisions/2026-07-06-e2e-chrome-selector-contract.md).
//
// The prevention: this map is the DOCUMENTED LIST a chrome change is required to
// reconcile, and the highest-traffic opens are additionally wrapped in helpers
// below (`openInspector`/`openCoach`) so a rename is a ONE-FILE fix here, not
// an N-spec sweep. Entries without a dedicated helper (e.g. `versionHistory`) are
// still targeted by name in individual specs — they live here so the contract is
// complete and greppable; when you change a control's accessible name/role/
// presence in the Studio, update its entry here AND grep docs/e2e for stragglers.
export const CHROME = {
	/** Scope-rail button that opens the Inspector at DECK scope. */
	deckScope: 'Deck scope',
	/** Opens the Inspector pointed at SLIDE scope (editor row / mobile preview bar). */
	slideSettings: 'Slide settings',
	/** The editor bar's ⋯: what the bar has moved out to fit its pane (StudioShell `EDIT_FIT`), Slide settings among them. */
	editorMore: 'More editor actions',
	/**
	 * The SAME destination as `deckScope`, reached the two other ways the Studio offers it.
	 * `deckScope` is a desktop-only control: at 820px there is no scope rail, and at 390px
	 * there is neither rail nor overflow menu. So a spec that only knows `deckScope` silently
	 * covers one width — which is how the deck-settings routes at tablet and mobile went
	 * untested until #2075 drove all three. These are LOCATIONS, so they live here for the
	 * same reason `deckTab` does: a rename moves settings out from under every spec at once.
	 */
	deckSettingsAt: {
		/** 820px: the overflow menu that replaces the scope rail. */
		tabletMenu: 'More controls',
		/** 820px: the item inside that menu (its Tools group). */
		tabletItem: 'Slide & deck',
		/** 390px: a first-class button in the bottom bar — no menu in front of it. Was "Settings" until
		 *  2026-12-12; "Settings" is the app's Settings window now (studio-settings-ia.md §2). */
		mobileButton: 'Slide & deck',
	},
	/**
	 * The Inspector's pill-tab names, per scope. They are the LOCATION of nearly every
	 * setting, so a rename moves controls out from under a spec exactly the way #780's
	 * accessible-name drift did — and the 2026-08-18 regroup renamed and merged several
	 * at once (deck `Marks`→`Chrome`; slide `Status`+`Decoration`→`Marks`; a new deck
	 * `General`). Address a tab through here, never by a bare literal.
	 * Source of truth: `deckSections` in StudioShell.tsx, `sectionDefs` in SlideContext.tsx —
	 * both panels derive their pill strip from that one list.
	 */
	deckTab: {
		look: 'Look',
		chrome: 'Chrome',
		content: 'Content',
		general: 'General',
		accent: 'Accent',
		image: 'Image',
		motion: 'Motion',
		speech: 'Speech',
		plugins: 'Plugins',
	},
	slideTab: {
		look: 'Look',
		notes: 'Asides',
		chrome: 'Chrome',
		content: 'Content',
		marks: 'Marks',
		accent: 'Accent',
		image: 'Image',
		motion: 'Motion',
		comments: 'Comments',
	},
	/**
	 * The Inspector's find-and-browse toolbar, at the top right of BOTH scopes (one
	 * layout, `ui/settings-view.tsx`). They live here for the same reason the tab names
	 * do: they are how a spec reaches a control WITHOUT a tab, so a rename would move every
	 * such route at once.
	 *
	 * `openInspectorTab` below still addresses tabs directly, and that stays correct: the
	 * pill-tabs render in the GROUPED view, which is the default and what a fresh profile
	 * gets. A spec that switches to `settings.list` owes its own teardown or a fresh
	 * context — the choice persists in localStorage.
	 */
	settings: {
		/** Opens the search field; the field then carries the same accessible name. */
		searchDeck: 'Search deck settings',
		searchSlide: 'Search slide settings',
		/**
		 * The field's ONE trailing ✕, whose job follows the field's state — so which of
		 * these two names is present tells you whether the field has text in it.
		 * `closeSearch` is drawn only when the field is EMPTY; typing swaps it for
		 * `clearSearch`, which empties the field and leaves it open. Escape closes from
		 * either state.
		 *
		 * They used to be two buttons drawn at once, 19px apart, same glyph, two sizes.
		 */
		closeSearch: 'Close search',
		clearSearch: 'Clear search',
		/** The two view states — grouped sections, or one continuous list of every section. */
		grouped: 'Grouped — one section at a time',
		list: 'List — every section in one scroll',
		/** The divider between the docked settings panel and the editor. The PANEL width is
		 *  the lever the section strip measures itself against — the dock barely moves with
		 *  the viewport (its row is 231px at a 1440 window and 236px at 2560), so a spec that
		 *  wants a narrower or wider strip drags this. */
		resizeHandle: 'Resize settings panel',
		/** The section strip's chevron, which holds the FULL list. Its accessible name is
		 *  deliberately fixed — the visible label changes to the active section's name when
		 *  that section is not one of the shortcut pills, and a name that moved with it
		 *  would move under every locator here. Use `openSection` rather than this. */
		allSections: /all sections/,
		/** The Basic / Advanced switch at the top of either panel's body. Only ADVANCED has
		 *  the section strip, so `openSection` presses it first when it has to. */
		advanced: /^Advanced (deck|slide) settings/,
	},
	/** Activity-bar toggle for the Coach (deterministic deck assessment) panel. */
	coach: 'Toggle Coach',
	/** Activity-bar toggle for the Chat (AI conversation) panel — a separate peer of the Coach. */
	chat: 'Toggle Chat',
	/** Activity-bar toggle for the Live panel — invite, people, session chat (2026-10-06-studio-live-collaboration.md). */
	live: 'Toggle Live',
	/** Activity-bar toggle for the Reader views panel — a first-class peer of Mastro.
	 *  Renamed from "Toggle Reader views" in #1211: the panel it opens is titled "Reader views",
	 *  as is the drawer row, so the launcher agreed with neither. "Lenses" survives only as
	 *  the internal name (lensesBody, lens-picker, /lib/lente). */
	lenses: 'Toggle Reader views',
	/** The Reader views panel's deck-level "Readers land on" select — front matter's `lens-default:`,
	 *  the view a reader STARTS in (2026-08-25-lens-view-defaults-and-depth.md §3). A radix
	 *  SelectTrigger, so it is addressed by role="combobox" + this aria-label. */
	landingView: 'The view readers land on',
	/** Activity-bar toggle for the Library (saved palettes / layouts / finishes) panel. */
	library: 'Open Library',
	/** The brand MARK in the top bar — an `<a href>` to the site home, and a separate control
	 *  from the launcher below it since 2026-09-05. Same accessible name as SiteHeader's
	 *  `sh-brand`, deliberately: it is the same destination on every surface of the site. */
	brandHome: 'Feybon — home',
	/** The workspace launcher in the top bar — the wordmark + chevron that opens Decks /
	 *  Foundry / Import. It used to be the brand mark too; `brandHome` is the mark now. */
	workspaceLauncher: 'Feybon — workspace launcher',
	/** The Settings window's Craft-rail button (and the ☰ row's name). Was "Workspace settings" until
	 *  2026-12-12. Use `openSettings`, which finds it at every width and stop. */
	workspaceSettings: 'Settings',
	/** The version-history sheet trigger — DECK checkpoints. Distinct from an ASSET's
	 *  earlier versions (`assetVersions`), which is deliberately not named "Version
	 *  history" so this bare, substring-matched literal stays unambiguous. */
	versionHistory: 'Version history',
	/** A Library card's link to that ASSET's earlier versions. Rendered only when the
	 *  asset HAS history, and the full accessible name carries the label and count
	 *  (`Earlier versions of Handedit (1)`), so specs match it as a prefix. The dialog
	 *  it opens is titled "Earlier versions". See docs/src/components/studio/AssetVersions.tsx. */
	assetVersions: 'Earlier versions of',
	/**
	 * The add-slide gallery's door, "New slide" (2026-10-27-slide-structure-strip.md §5): ONE visible door
	 * at a time, under one name. Desktop and tablet draw it at the end of the slide strip, and in the editor
	 * header only while the preview is collapsed; a phone draws a round door in both panes, so two controls
	 * carry the name there and only the current pane's is visible. The command palette's entry reads
	 * "New slide…", and the Compose divider keeps its own "Add slide below". Match it `exact: true`
	 * (as `openAddSlide` does): a bare name would also match the palette's entry while the palette is open.
	 */
	addSlide: 'New slide',
	/** The dialog/sheet every launcher opens — `SlidePicker`'s own title. */
	addSlideDialog: 'New slide',
	/**
	 * "Send feedback" — a row in the ☰ menu at every width since 2026-12-12 (a `menuitem` in the tablet and
	 * desktop "More controls" menu, a `role="button"` row in the phone's StudioDrawer). No header button.
	 */
	feedback: 'Send feedback',
	/**
	 * The PHONE's "···" overflow trigger — mobile (≤699) ONLY. It opens the StudioDrawer,
	 * a bottom Sheet whose rows are plain `role="button"`.
	 *
	 * THE NAME IS NOT SHARED WITH TABLET/DESKTOP, and this entry used to say it was. Read
	 * that correction before writing a locator, because believing the old text is how #1876
	 * got filed: the ⋯ at tablet is `searchOverflow` ('More controls'), so a spec — or a
	 * person — looking for 'Menu' at 820px finds NOTHING and concludes the overflow is
	 * absent. It is not. Measured on the built site, Craft stop, search closed:
	 *
	 *   | viewport | 'Menu' | 'More controls' |
	 *   |---|---|---|
	 *   | 390  | 1 | 0 |
	 *   | 820  | 0 | 1 |
	 *   | 1440 | 0 | 1 |
	 *
	 * The 2026-08-18 header pass made `overflowMenu` (aria-label "More controls") the row's
	 * permanent right edge from 700 up and left this bare `mobile &&` button as the only
	 * 'Menu' in the tree — `studio-header-fit.spec.ts` was reconciled with that world ("the
	 * overflow menu is now permanent from 700 up") and this map was not. `overflow-trigger-
	 * names.spec.ts` now pins the table above so the two cannot drift apart again.
	 */
	moreControls: 'Menu',
	/**
	 * The "···" overflow trigger at TABLET and DESKTOP (≥700) — the row's permanent right
	 * edge, present whether or not the inline search is open. Rows inside it are
	 * `role="menuitem"` (a flat Radix DropdownMenu), NOT the `role="button"` rows the
	 * phone's drawer ships, so a spec asserting on a row must pick the role for its tier.
	 *
	 * At tablet it is the ONLY route to Coach / Chat / Library / Reader views — the
	 * activity rail that carries them one-tap is gated on `desktop && craft` — so it is
	 * also the control whose disappearance would make four panels genuinely unreachable.
	 * That is #1381, and `studio-header-fit.spec.ts` guards it at nine widths.
	 *
	 * ITS DOCSTRING USED TO SAY "exists only while the field is open", which was true
	 * before the 2026-08-18 pass and is false now: the same button is the row's ⋯ with the
	 * field CLOSED, and it additionally absorbs the right-hand cluster when the field
	 * opens. The header-fit spec already relies on the corrected behavior — it uses this
	 * name as its always-present settle signal at every width from 700 up.
	 *
	 * The two names are never on screen together: 'Menu' is `mobile &&`, this one is
	 * `!mobile` (plus the search-expanded branch). That is also what keeps
	 * `back-gesture.spec.ts` honest — it asserts on a bare 'Menu' at phone widths, and the
	 * `/studio/` SSR skeleton already ships two inert ones.
	 */
	searchOverflow: 'More controls',
	/**
	 * The three posture-dial segments, in dial order. Desktop + tablet only — the
	 * phone header gates the dial on `!mobile`, so there is no posture control there.
	 *
	 * Listed here because the third stop's accessible name CHANGED on 2026-08-11
	 * ("Build — every panel" → "Craft — every panel", the Craft rename), and the
	 * spec that steps the dial had it hardcoded — the exact #780 shape this map
	 * exists to prevent, on a suite that only runs nightly. The transient variant a
	 * summoned panel produces is `<hint>, showing temporarily`.
	 *
	 * LOCATION CHANGED 2026-08-16 (names did not): the dial now sits BEFORE Present
	 * and Share in both headers, where it used to follow them, so the filled CTA is
	 * the last labeled control in the row
	 * (2026-08-16-studio-toolbar-placement.md). Recorded here because the selector
	 * contract covers a control's location as well as its name, and because the
	 * #1371 tail-x invariant now reads `rule · dial · Present · Share · feedback` —
	 * the two headers must keep that order IDENTICAL or the cluster slides on every
	 * dial step. The dial's own x-stability is still not asserted by
	 * `studio-header-fit.spec.ts` (its `TAIL` list omits it), though it does hold —
	 * measured stable at 1100/1280/1440/1920 across all three stops.
	 */
	postureStops: ['Read — just the slides', 'Write — editor + preview', 'Craft — every panel'],
	/**
	 * The Read stop's two verbs. Since 2026-09-24 both lead the slide navigator bar
	 * under the preview (they used to be one floating "Edit this slide" pill over the
	 * slide, plus a ⌘K-only article command). BOTH RENDER AT THE READ STOP ONLY — and
	 * so does the ⌘K "Read as an article" command — so a spec that wants the article
	 * steps the dial to Read first (`postureStops[0]`).
	 */
	editThisSlide: 'Edit this slide',
	readArticle: 'Read as an article',
} as const;

// ── Share-dialog export contract ───────────────────────────────────────────
// The SAME implicit contract as `CHROME` above, for the Share sheet's format
// rows: which rows download on one click, and which land on a pre-export
// OPTIONS step whose own button is what actually starts the export.
//
// This is the #780 class again, and it bit exactly as predicted (#1507): PDF
// gained an options step ("Export PDF · Choose what rides along" → `Download
// PDF`), four specs kept clicking `PDF` and awaiting a download, and every one
// of them timed out for a month against a working pipeline. Four specs
// open-coding the same two-step flow is how it went unnoticed, so EXPORT flows
// route through `shareExport` below — a step added to a format is a one-line fix
// here. Not yet universal: `share.spec.ts` still open-codes four row regexes for
// its VISIBILITY assertions (it awaits no download, so it never drifted), and the
// three Marp tests in `journeys/author-export.spec.ts` open-code their two-step
// flow because they interact INSIDE the options step, which this helper can't
// express. A row-label rename is still a 3-file sweep — grep before you rename.
//
// Every entry below was driven on the REAL Share sheet (desktop project); the run
// and its artifacts are recorded in #1552. Formats with no dedicated helper still
// live here so the contract is complete and greppable, exactly as
// `CHROME.versionHistory` does — but note those entries are verified-by-sweep, not
// pinned by any spec, so they can rot without failing anything.
export const SHARE_EXPORTS = {
	/** Options step "Export PDF" (sticky-notes + re-openable toggles). → `.pdf` */
	pdf: { row: /^PDF/, confirm: /^Download PDF/ },
	/** Options step "Export PowerPoint" (editable-text + re-openable toggles). → `.pptx` */
	pptx: { row: /^PowerPoint/, confirm: /^Download PowerPoint/ },
	/** Options step "Export LibreOffice" (editable-text toggle). → `.odp`. Driven on the real
	 *  Share sheet at 1440/820/390 for the Calco PR; pinned by no spec yet. */
	odp: { row: /^LibreOffice/, confirm: /^Download LibreOffice/ },
	/** Options step "Export images" (format/size/thumbnails/SVGs). → `.zip`
	 *  NOTE its color-mode segment has a button literally labeled "Print" —
	 *  a loose /^(Download|Print)/ confirm locator grabs that, not the export. */
	images: { row: /^Images \(\.zip\)/, confirm: /^Download images/ },
	/** Options step "Export webpage" (scheme / strip-notes / narration). → `.html` */
	webpage: { row: /^Webpage \(\.html\)/, confirm: /^Download webpage/ },
	/** One click. → `<deck>-captions.zip` — a ZIP of tracks, NOT a bare `.vtt`
	 *  despite the row's label; a spec asserting /\.vtt$/ on it would fail. */
	captions: { row: /^Captions \(\.vtt\)/, confirm: null },
	/** Options step "Export Feybon project" (include photos, on by default). → `.feybon` */
	feybon: { row: /^Feybon project/, confirm: /^Download project/ },
	/** One click. → `.md`. The `^` anchor matters: the "Print source" row's
	 *  description also contains the word "Markdown". */
	markdown: { row: /^Markdown/, confirm: null },
	/** Options step "Export Marp bundle" (overflow marker). → `.zip` */
	marp: { row: /^Marp bundle/, confirm: /^Download bundle/ },
	/** Options step "Print deck" (paper/color + sheet preview). TWO exits:
	 *  `Print` builds the PDF and opens it (a tab, or a download only if the pop-up is
	 *  blocked; print-pdf.ts records it), so `Download PDF` is the one a download-oracle
	 *  spec can await. → `.pdf` */
	print: { row: /^Print deck/, confirm: /^Download PDF/ },
	/** One click, and NEITHER a step nor a download: it opens a print popup and
	 *  the sheet stays on the format menu. Nothing here to await. */
	printSource: { row: /^Print source/, confirm: null },
} as const;

/**
 * Pick a format in the OPEN Share dialog and, when that format lands on a
 * pre-export options step, click the step's own export button too.
 *
 * Takes the dialog as already open (the call sites vary in what they set up
 * between opening it and exporting — chart-export arms a capture-frame probe
 * first), and does NOT await the download: the caller owns that oracle, since
 * `page.waitForEvent('download')` must be armed before the click that fires it.
 */
export async function shareExport(page: Page, format: keyof typeof SHARE_EXPORTS): Promise<void> {
	const { row, confirm } = SHARE_EXPORTS[format];
	const dialog = page.getByRole('dialog');
	// NO `.first()` on either click. Every regex here resolves to exactly one button today,
	// and this map exists to CATCH chrome drift — `.first()` would turn a future label
	// collision into a silent click on whichever row sorts first in the DOM instead of the
	// strict-mode failure that would tell us the contract moved.
	await dialog.getByRole('button', { name: row }).click();
	if (confirm) await dialog.getByRole('button', { name: confirm }).click();
}

/**
 * Open Share, export `format`, and return the downloaded file's path in a fresh temp folder (`deck.<ext>`), with the
 * sheet closed again. Arms the download wait before the click that fires it.
 */
export async function downloadShareExport(page: Page, format: keyof typeof SHARE_EXPORTS, ext: string): Promise<string> {
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dl = page.waitForEvent('download', { timeout: 240_000 });
	await shareExport(page, format);
	const file = join(mkdtempSync(join(tmpdir(), 'share-')), `deck.${ext}`);
	writeFileSync(file, readFileSync((await (await dl).path()) as string));
	await page.keyboard.press('Escape');
	return file;
}

// The live compose preview: the engine renders the deck INSIDE this srcdoc
// iframe; `.feybon` is the slide root. Everything visual the user judges is in
// here, so most cause-effect oracles read through this frame.
export const LIVE_PREVIEW = '[aria-label="Live deck preview"] iframe.live';
/**
 * The phone shell's own word that it shows the editor: it marks the pane it hides `inert`, here the preview's. The
 * inert element must be the preview's DIRECT parent, the phone's pane wrapper: the decline screen and a persistent
 * surface (the Add-slide picker) make every child of `<body>` inert, and a descendant match would take those for the
 * phone's editor pane on desktop and skip the engine's paint.
 */
const PHONE_SHOWS_EDITOR = '[inert] #studio-pane-preview';
/** The editor's painted document in the editor pane: Compose's ProseMirror, or the Source editor. */
const PHONE_EDITOR_DOC = '#studio-pane-editor :is(.ProseMirror, [aria-label="Deck source"])';

/** Load `deck` into a fresh Studio and open the Share sheet on one row (a `SHARE_EXPORTS` row): the options step before any
 *  download, for a spec that sets switches between the two clicks. */
export async function openShareRow(page: Page, deck: string, row: RegExp): Promise<Locator> {
	await gotoStudio(page);
	await setEditorContent(page, deck);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: row }).click();
	return dialog;
}

export function livePreview(page: Page): FrameLocator {
	return page.frameLocator(LIVE_PREVIEW);
}

/** The current painted slide root inside the live preview. */
export function currentSlide(page: Page): Locator {
	return livePreview(page).locator('.feybon').first();
}

/**
 * A control backed by an Astro island is INERT until that island hydrates — server HTML with no
 * listeners, so the click is swallowed and the next assertion fails much later blaming the wrong
 * thing. This is what a fixed post-`goto` sleep was standing in for.
 *
 * Asks the control's OWN island, never a global count: a page can keep a below-fold
 * `client:visible` island unhydrated forever (`/` did, until #3783), so `astro-island[ssr]` need
 * never reach zero. Fails CLOSED — a control with no island ancestor is not "ready" by default, or this
 * silently becomes a no-op the day the chrome moves out of an island (the #780 drift class).
 *
 * TWO conditions, because the island attribute ALONE FIRES TOO EARLY (#1815, measured).
 * `@astrojs/react`'s client wraps `hydrateRoot` in `startTransition`, which returns immediately —
 * so the island's `await this.hydrator(...)` resolves and it drops `ssr` while React has not yet
 * done its work, and a click in that window is still swallowed.
 *
 * HOW EARLY: take the ORDERING as the finding and the magnitude as an illustration. Measured on
 * the Playground's Galleries trigger, `ssr` dropped roughly **30–70ms** before React's per-node
 * marker appeared — 31–70ms on a desktop context and 39–48ms under `devices['Pixel 5']`, two
 * independent runs. `ssr` was never late, in any run of either.
 *
 * A NOTE ON THE NUMBER YOU MIGHT EXPECT TO SEE HERE. An earlier probe put this at 81–118ms by
 * measuring `ssr` → the first synthetic click that actually opened the sheet. That probe clicked
 * the control on EVERY animation frame until one worked, which perturbs the very hydration it is
 * timing — so treat its figure as an upper bound produced by the measurement, not as the gap. The
 * marker-based number above is the one to quote; both agree on the sign, which is the part the
 * gate rests on.
 *
 * The second condition is React's OWN per-node marker, `__reactFiber$…` / `__reactProps$…`. Be
 * precise about what that proves: React assigns them in `completeWork` — the RENDER phase, not
 * the commit — so in principle the marker can precede the commit. This is a behavioral gate, not
 * a proof. Be equally honest about what is NOT evidence: there is no sound measurement of when a
 * click starts to work, because the only instrument for that is the per-frame clicking probe this
 * docblock has just disavowed — and an independent run of it put the first apparently-working
 * click BEFORE the marker, which if taken at face value would make this gate conservative rather
 * than coincident. Late is the safe direction — it costs each caller ~30–70ms of wait it may not
 * strictly need, and buys correctness — so that reading is fine either way; what is
 * actually measured is narrower: the marker never precedes the `ssr` drop, and Playwright's own
 * click round-trip covers the remainder. It is a React internal, deliberately: the alternative is
 * a per-surface app signal, and there isn't one that covers every control this helper is pointed
 * at. The failure direction is safe — if a React upgrade renamed it, this poll TIMES OUT LOUDLY
 * rather than certifying an unwired control.
 * (Consequence: this helper is for REACT controls. A non-React island control never satisfies it.)
 *
 * Scope of the claim: this CLOSES A MARGIN, it does not fix an observed failure at the three
 * `back-gesture.spec.ts` call sites. Gated on the island attribute alone, a click still landed
 * 8/8 under the same stress — Playwright's own click round-trip happens to cover a gap this size.
 * The point is that it was covering it by luck, on a budget nobody chose. Nothing PINS this second
 * condition either: delete it and every spec stays green, because the margin re-hides. Its
 * evidence is the measurement above, not a test — so treat it as load-bearing when editing.
 */
export async function controlReady(control: Locator): Promise<void> {
	await control.waitFor({ state: 'visible' });
	await expect
		.poll(
			() =>
				control.evaluate((el) => {
					const i = el.closest('astro-island');
					if (!i || i.hasAttribute('ssr')) return false;
					return Object.keys(el).some((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
				}),
			{ timeout: 20_000 },
		)
		.toBe(true);
}

/**
 * Wait until an overlay has REGISTERED the history entry a following `goBack()` pops.
 * `docs/src/lib/overlay-back.ts` records ownership in `history.state` under its STATE_KEY
 * (`__feybonOverlayBack`) — the observable a fixed settle was standing in for.
 *
 * Valid ONLY for the first overlay over a bare page: measured `false → true` at 231ms on the site
 * nav, while a DOOR transition (Menu → Themes) pushes nothing and leaves the flag already `true`,
 * so calling this there returns instantly and is not a wait at all.
 */
export async function backEntryRegistered(page: Page): Promise<void> {
	await expect
		.poll(() => page.evaluate(() => (history.state as { __feybonOverlayBack?: boolean } | null)?.__feybonOverlayBack === true), { timeout: 10_000 })
		.toBe(true);
}

/** Bottom-rail slide buttons — exactly one per slide (a fuzz invariant). */
export function railButtons(page: Page): Locator {
	return page.locator('nav[aria-label="Slide navigator"] button[data-unit]');
}

/** Read a persisted studio value from localStorage. */
/**
 * Settings (the Workspace sheet): open a section by its sidebar name, as a person does
 * (engineering/decisions/2026-12-12-studio-settings-ia.md). On a phone the list and a section are two
 * levels, so a section already open goes back to the list first.
 */
export async function settingsSection(page: Page, label: string): Promise<void> {
	const sheet = page.getByRole('dialog', { name: 'Settings' });
	const back = sheet.getByRole('button', { name: 'Back to Settings' });
	if (await back.isVisible()) await back.click();
	await sheet.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: new RegExp(`^${label}`) }).click();
	await expect(sheet.getByRole('heading', { name: label, exact: true })).toBeVisible();
}

/**
 * Open the Settings window at any width and stop, as a person does: the Craft rail's Settings button
 * where the rail shows, else the ☰ menu's Settings row (the tablet and desktop "More controls" menu, or
 * the phone's drawer). Since 2026-12-12 there is no header gear (studio-settings-ia.md §4).
 */
export async function openSettings(page: Page): Promise<void> {
	// Wait for the chrome first: after a reload none of the three is drawn yet, and a count of zero then would
	// pick the wrong route.
	await expect(page.getByRole('button', { name: /^(Settings|Menu|More controls)$/ }).filter({ visible: true }).first()).toBeVisible();
	const rail = page.getByRole('button', { name: CHROME.workspaceSettings, exact: true }).filter({ visible: true });
	if (await rail.count()) return rail.first().click();
	const phone = page.getByRole('button', { name: CHROME.moreControls, exact: true }).filter({ visible: true });
	if (await phone.count()) {
		await phone.first().click();
		await page.getByRole('dialog', { name: CHROME.moreControls }).getByRole('button', { name: /^Settings/ }).click();
		return;
	}
	await page.getByRole('button', { name: CHROME.searchOverflow, exact: true }).filter({ visible: true }).first().click();
	await page.getByRole('menuitem', { name: /^Settings/ }).click();
}

/** Open the ☰ menu at any width: the phone's drawer ("Menu") or the tablet and desktop "More controls". */
export async function openStudioMenu(page: Page): Promise<void> {
	await page.getByRole('button', { name: /^(Menu|More controls)$/ }).filter({ visible: true }).first().click();
}

/** Is this the phone's layout? Asked once the header has drawn: before that there is no ☰ of either kind to tell by. */
const onPhone = async (page: Page) => {
	await expect(page.getByRole('button', { name: /^(Menu|More controls)$/ }).filter({ visible: true }).first()).toBeVisible();
	return (await page.getByRole('button', { name: CHROME.moreControls, exact: true }).filter({ visible: true }).count()) > 0;
};

/** Open "Show me", the guided-tour list, from the ☰ menu (a side submenu, or the phone drawer's door). Rows carry `data-tour`. */
export async function openShowMe(page: Page): Promise<void> {
	const phone = await onPhone(page);
	await openStudioMenu(page);
	if (phone) await page.getByRole('dialog', { name: CHROME.moreControls }).getByRole('button', { name: /^Show me/ }).click();
	else await page.getByRole('menuitem', { name: 'Show me' }).click();
}

/** Open the list of lessons, from the ☰ menu: Show me, then Lessons. Rows carry `data-lesson`. */
export async function openLessons(page: Page): Promise<void> {
	const phone = await onPhone(page);
	await openShowMe(page);
	await page.getByRole(phone ? 'button' : 'menuitem', { name: /^Lessons/ }).click();
}

/**
 * Close the Settings window, and on a phone the ☰ drawer it came from, so the Studio is in front again. Settings is a
 * child of the phone drawer since 2026-12-12: closing it brings the drawer back (StudioShell `drawerChildOpen`), so a
 * single Escape leaves the drawer over the header.
 */
export async function closeSettings(page: Page): Promise<void> {
	const settings = page.getByRole('dialog', { name: 'Settings' });
	// A CSS query, not a role one: the header is aria-hidden behind Settings, but the phone's ☰ is still drawn there.
	const phone = (await page.locator(`button[aria-label="${CHROME.moreControls}"]`).filter({ visible: true }).count()) > 0;
	await settings.press('Escape');
	await expect(settings).toHaveCount(0);
	if (phone) {
		const drawer = page.getByRole('dialog', { name: CHROME.moreControls });
		await expect(drawer).toBeVisible();
		await drawer.press('Escape');
	}
	await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Pick a Studio theme by its label in Settings › Appearance, the theme's one home (2026-12-13). Closes Settings. */
export async function pickTheme(page: Page, label: string): Promise<void> {
	await openSettings(page);
	await settingsSection(page, 'Appearance');
	await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: new RegExp(`^${label}`) }).first().click();
	await closeSettings(page);
}

/** Set light or dark from the ☰ menu's footer pair (the phone drawer's pinned footer). Closes the menu after. */
export async function setMode(page: Page, mode: 'light' | 'dark'): Promise<void> {
	const phone = await onPhone(page);
	await openStudioMenu(page);
	const name = mode === 'dark' ? 'Dark' : 'Light';
	if (phone) await page.getByRole('dialog', { name: CHROME.moreControls }).getByRole('button', { name, exact: true }).click();
	else await page.getByRole('menuitemradio', { name, exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
}

export function readStorage(page: Page, key: string): Promise<string | null> {
	return page.evaluate((k) => window.localStorage.getItem(k), key);
}

/**
 * The active deck's persisted source. The seeded deck's `feybon-studio-src-<id>`
 * key only appears after the first edit (nothing is written on load), so we scan
 * for it rather than depend on a deck index that isn't persisted until a deck op.
 * Front-matter and editor edits debounce ~400ms, so read this via `expect.poll`.
 */
export function persistedSource(page: Page): Promise<string> {
	return page.evaluate(() => {
		const key = Object.keys(window.localStorage).find((k) => k.startsWith('feybon-studio-src-'));
		return key ? (window.localStorage.getItem(key) ?? '') : '';
	});
}

/** The `feybon-studio-<prefix>-<deckId>` value for the first matching deck key. */
export function persistedByPrefix(page: Page, prefix: string): Promise<string | null> {
	return page.evaluate((p) => {
		const key = Object.keys(window.localStorage).find((k) => k.startsWith(p));
		return key ? window.localStorage.getItem(key) : null;
	}, `feybon-studio-${prefix}-`);
}

/**
 * Every deck's saved checkpoints, read from IndexedDB (`checkpoint-store.ts` moved them out
 * of localStorage). Returns `{ deckId: count }`; a database that does not exist yet reads
 * as `{}`. Writes are asynchronous, so read this via `expect.poll`.
 */
export function persistedCheckpoints(page: Page): Promise<Record<string, number>> {
	return page.evaluate(
		() =>
			new Promise<Record<string, number>>((resolve) => {
				const req = indexedDB.open('feybon-studio-versions');
				req.onerror = () => resolve({});
				req.onsuccess = () => {
					const db = req.result;
					if (!db.objectStoreNames.contains('checkpoints')) {
						db.close();
						resolve({});
						return;
					}
					const all = db.transaction('checkpoints').objectStore('checkpoints').getAll();
					all.onsuccess = () => {
						db.close();
						const counts: Record<string, number> = {};
						for (const r of all.result as { deckId: string }[]) counts[r.deckId] = (counts[r.deckId] ?? 0) + 1;
						resolve(counts);
					};
					all.onerror = () => resolve({});
				};
			}),
	);
}

// Toasts are logged, never drawn, in every spec (e2e/notices.ts): read what the app said there.
export { countNotices, expectNotice, forgetKeptNotices, keepNotices, keptNotices, noNotice, notices, noticeTexts, pressNotice, raisesNotice } from './notices';

/**
 * Run `act` (the step that adds a slide) and wait until the New slide door has said `text`, in the door itself
 * (2026-10-27-slide-structure-strip.md §5).
 *
 * The door says it for 1.8 s (StudioShell `addedNote`), and a test can look later than that: in Studio E2E nightly
 * 51780046921 the first look at the door came 2.3 s after the click had finished, and the words were gone. So the
 * words are recorded, not looked for: a MutationObserver armed BEFORE `act` keeps each note a visible door shows, as
 * React commits it, and the wait reads that record. The same shape as the toasts' log (e2e/notices.ts).
 */
export async function expectAddedNote(page: Page, text: string, act: () => Promise<unknown>, { timeout }: { timeout?: number } = {}): Promise<void> {
	type Watch = { seen: string[]; read: () => void; mo: MutationObserver };
	await page.evaluate(() => {
		const w = window as unknown as { __e2eAddedNotes?: Watch };
		w.__e2eAddedNotes?.mo.disconnect();
		// A door already saying something when the watch starts is an earlier add's note: it never counts.
		const earlier = new WeakSet(document.querySelectorAll('[data-new-slide][data-confirming]'));
		const seen: string[] = [];
		const read = () => {
			for (const door of document.querySelectorAll<HTMLElement>('[data-new-slide][data-confirming]')) {
				const words = door.textContent?.trim() ?? '';
				// A door the posture hides (display: none on it or an ancestor) has no boxes, and a reader never saw it.
				if (words && !earlier.has(door) && door.getClientRects().length > 0 && !seen.includes(words)) seen.push(words);
			}
		};
		const mo = new MutationObserver(read);
		mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-confirming'] });
		w.__e2eAddedNotes = { seen, read, mo };
	});
	try {
		await act();
		// Each poll reads the doors once more, so a door that CSS alone reveals (no mutation to wake the observer) counts too.
		const record = () =>
			page.evaluate(() => {
				const watch = (window as unknown as { __e2eAddedNotes?: Watch }).__e2eAddedNotes;
				watch?.read();
				return watch?.seen ?? [];
			});
		await expect.poll(record, { message: `the New slide door said "${text}"`, timeout }).toContainEqual(expect.stringContaining(text));
	} finally {
		await page.evaluate(() => (window as unknown as { __e2eAddedNotes?: Watch }).__e2eAddedNotes?.mo.disconnect()).catch(() => {});
	}
}

/** Run one of the slide menu's actions on the current slide (components/studio/strip-actions), through the ⋯ beside it in whichever
 *  strip is on screen: the pills or the slide map. `id` is the item's `data-strip-action`. */
export async function stripAction(page: Page, id: 'new-after' | 'new-before' | 'duplicate' | 'move-before' | 'move-after' | 'hide' | 'delete'): Promise<void> {
	await openStripMenu(page);
	await page.locator(`[data-strip-menu-content][data-state="open"] [data-strip-action="${id}"]`).click();
}

/** Open the slide menu through the ⋯ of whichever strip is on screen, unless it is open already.
 *  A tap on the slide that is already current opens the menu too, and the ⋯ would then close it. Read
 *  the ⋯'s `aria-expanded`, not the menu's visibility: a menu playing its exit animation is still
 *  visible, and a menu whose lazy chunk has not landed is not, so visibility misreads both (the
 *  checker on #3150). */
export async function openStripMenu(page: Page): Promise<void> {
	const trigger = page.locator('[data-strip]').filter({ visible: true }).getByRole('button', { name: 'Slide actions' }).first();
	await expect(trigger).toBeVisible();
	if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	await expect(page.locator('[data-strip-menu-content][data-state="open"]')).toBeVisible();
}

/** What a strip action said, on the strip with its Undo (2026-10-27-slide-structure-strip.md §7), not in a toast. */
export function stripNote(page: Page): Locator {
	return page.locator('[data-strip-note]').filter({ visible: true }).first();
}


/**
 * Navigate to the Studio and wait until the engine has painted. The rendered
 * `.feybon` is the universal ready signal across viewports (the preview pane is
 * the default at every width, and the engine only paints after the island
 * hydrates and loads on demand — so this also proves the shell is interactive).
 * On mobile/tablet the editor lives behind the Edit pane, so we do NOT gate on it
 * here.
 */
/**
 * `query`: a search string for the Studio URL (`?tier=lite`), for a spec that pins the device tier.
 */
// `path` is where the Studio page is served: `/studio/` on every local, preview and e2e build, `/` on its own origin,
// https://feybon.studio (the live check, e2e-live/).
export async function gotoStudio(page: Page, { query = '', path = '/studio/' }: { query?: string; path?: string } = {}): Promise<void> {
	// Seed the Craft posture BEFORE the island hydrates, so the full surface (the
	// left activity bar + docked Mastro/Inspector) is present — most specs drive
	// it. The shipped default is the calm Write stop, which has no activity bar, so
	// without this the 'Toggle Coach' / 'Toggle Chat' / 'Deck scope' launchers wouldn't exist.
	// (2026-07-17-studio-persona-dial.md; the newcomer Read/Write surfaces get their
	// own dedicated specs.) The runtime read is loadSettings().posture.
	// The `compose-default` project stores no mode, so the Studio opens in Compose as it ships (see `toSourceIfCompose`).
	const storeSource = base.info().project.name !== COMPOSE_DEFAULT_PROJECT;
	await page.addInitScript(({ source }) => {
		try {
			const k = 'feybon-studio-settings';
			const cur = JSON.parse(localStorage.getItem(k) || '{}');
			// SOURCE, not the shipped Compose default (2026-11-10-compose-first.md): the editor helpers below type into the
			// Markdown editor, and the suite was written against it. A spec that is about Compose clicks into it as
			// before; `compose-first.spec.ts` pins the real default. An explicit `editMode` already stored wins.
			localStorage.setItem(k, JSON.stringify({ ...(source ? { editMode: 'source' } : {}), ...cur, posture: 'craft' }));
			// The settings panels open on the BASIC tier for a real first visit (a short list,
			// no section strip). Specs address controls by section, so they get ADVANCED —
			// the full panel they were written against. Basic's own contract is pinned in
			// StudioShell.test.tsx / SlideContext.test.tsx.
			// engineering/decisions/2026-09-26-deck-presets-and-settings-tiers.md.
			localStorage.setItem('feybon-studio-settings-tier', JSON.stringify('advanced'));
			// DECK TEXT IN LOCALSTORAGE, not the shipped storage vault (vault slice 3): the suite's helpers and many specs
			// read and seed `feybon-studio-src-<id>` keys, so the fixture keeps decks there with the documented way back,
			// `feybon-deck-storage: local`. A spec about the vault (deck-vault.spec.ts) sets the key to `vault` first,
			// and this leaves any value already there alone.
			if (localStorage.getItem('feybon-deck-storage') === null) localStorage.setItem('feybon-deck-storage', 'local');
		} catch {
			/* storage unavailable — the app falls back to its default */
		}
	}, { source: storeSource });
	// On a desktop (fine-pointer) project, pressing Play starts the on-device voice's ~80 MB
	// download in the background (the desktop default — voice-model.js › summonDefaultVoice).
	// Refuse to construct its worker, so a spec never pulls kokoro-js and the model weights over
	// the network: the background load never falls back to the main thread, so it fails fast,
	// and the voice model stops trying for the session.
	//
	// NOT a `route()`. Any request interception on the context or on this page stalls every
	// request the Stage popup makes: the console opens it with `window.open('')` and writes
	// the deck into it, and its parser-blocking runtime script never comes back, so the Stage
	// never boots (measured on Playwright 1.56 with Chromium; no stall with no route).
	await page.addInitScript(() => {
		const NativeWorker = window.Worker;
		if (!NativeWorker) return;
		window.Worker = class extends NativeWorker {
			constructor(url: string | URL, options?: WorkerOptions) {
				if (/kokoro-worker/.test(String(url))) throw new Error('e2e: the on-device voice is off in tests');
				super(url, options);
			}
		};
	});
	// Record the selection each `selectionchange` delivered, so `caretSettled` can tell whether one is
	// still on its way. Passive: it only reads the selection. It keeps the NODES, not a description of
	// them: "Line one" and "Line two" are both 8 characters, so a name-and-length key read a caret moved
	// between them as already delivered (the checker on #3150, compose-soft-break).
	await page.addInitScript(() => {
		type Caret = [Node | null, number, Node | null, number] | null;
		const w = window as unknown as { __feybonDeliveredCaret?: Caret };
		const snap = (): Caret => {
			const s = document.getSelection();
			return s ? [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] : null;
		};
		w.__feybonDeliveredCaret = snap();
		document.addEventListener('selectionchange', () => {
			w.__feybonDeliveredCaret = snap();
		});
	});
	// A code editor's state (the deck editor by default), for `setCodeEditorContent`'s failure report (expectEditorIs).
	// Defined here, called only by the helper: once to snapshot before typing, and again only when the text does not match.
	await page.addInitScript(() => {
		// The view each label's previous snapshot read: the "after" snapshot says whether the typing's view survived.
		const lastView = new Map<string, unknown>();
		// biome-ignore lint/suspicious/noExplicitAny: CodeMirror's private observer and input state, read for the report only.
		const cmSnap = (view: any, label: string) => {
			const read = <T>(f: () => T): T | string => {
				try {
					return f();
				} catch (err) {
					return `(${String(err)})`;
				}
			};
			const sameView = lastView.has(label) ? lastView.get(label) === view : null;
			lastView.set(label, view);
			const inWidget = (n: Node | null) => {
				const el = n instanceof Element ? n : n?.parentElement;
				const frozen = el?.closest('[contenteditable="false"]');
				return !!frozen && view.contentDOM.contains(frozen);
			};
			const sel = document.getSelection();
			return {
				domText: read(() => view.contentDOM.textContent.length),
				observing: read(() => view.observer.active),
				queued: read(() => view.observer.queue.length),
				flushPending: read(() => view.observer.delayedFlush >= 0),
				iosKey: read(() => view.inputState.pendingIOSKey?.key ?? null),
				composing: read(() => view.composing),
				readOnly: read(() => view.state.readOnly),
				editable: read(() => view.contentDOM.contentEditable),
				selectionInWidget: read(() => (sel ? inWidget(sel.anchorNode) || inWidget(sel.focusNode) : null)),
				sameView,
			};
		};
		(window as unknown as { __feybonEditorSnap: (label?: string) => unknown }).__feybonEditorSnap = (label = 'Deck source') => {
			// Never throws: the snapshot rides a call every `setEditorContent` makes, so an error here would fail passing runs.
			try {
			const el = document.querySelector(`[aria-label="${label}"]`);
			// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as deckEditorFingerprint does).
			const handle = el as any;
			const view = handle?.cmTile?.root?.view ?? handle?.cmView?.rootView?.view ?? null;
			const active = document.activeElement as HTMLElement | null;
			const editor = {
				at: Math.round(performance.now()),
				active: active ? `${active.tagName.toLowerCase()}${active.getAttribute('aria-label') ? `[${active.getAttribute('aria-label')}]` : ''}` : null,
				focusInEditor: !!(el && active && el.contains(active)),
				editorLength: view ? view.state.doc.length : el instanceof HTMLTextAreaElement ? el.value.length : null,
				selection: view ? `${view.state.selection.main.from}-${view.state.selection.main.to}` : null,
				hasFocus: view ? view.hasFocus : null,
				// WHICH GATE DROPPED THE TYPING (the f09d4d4 red: 22 input events reached the editor's DOM and CodeMirror's
				// state never moved). CodeMirror's own bookkeeping, read off private fields, every read guarded:
				// - `domText`: the characters CodeMirror has drawn, which is only the lines in view, never the whole document.
				//   Read it against the "before" snapshot: it holds the typed text when CodeMirror never read the mutation
				//   (`observing` false, or a selection in a widget, whose mutations `readMutation` skips), and it is back to
				//   the old lines when a redraw erased it. The f09d4d4 red was that: observer on, no gate set, the same view, the
				//   old lines. Its cause was a hover's layout read measuring without a flush over a typed paragraph whose read
				//   iOS had deferred a frame, fixed in docs/patches (`feybonDOMWaiting`).
				// - `observing`, `queued`, `flushPending`: its MutationObserver connected, records waiting, a read deferred
				//   to the next frame (`flushSoon`, which iOS uses for an inserted block).
				// - `iosKey`, `composing`, `readOnly`, `editable`: the other gates that hold or discard a DOM change.
				// - `selectionInWidget`: the DOM selection's ends inside a `contenteditable=false` node of the content.
				// - `sameView`: the "after" view is the one the "before" snapshot read (false: the view was rebuilt in between).
				cm: view ? cmSnap(view, label) : null,
			};
			// The shell's probe describes the DECK's source, so only the deck editor's report carries it: next to a Foundry
			// editor's length, the deck's length would read as a desync that never happened.
			if (label !== 'Deck source') return editor;
			const shell = (window as unknown as { __feybonFiloProbe?: () => { source?: string; filo?: string | null; echoes?: number; echoNewest?: string | null } }).__feybonFiloProbe?.();
			return {
				...editor,
				shellLength: typeof shell?.source === 'string' ? shell.source.length : null,
				// The editor's own emissions to the shell, which the shell empties when it catches up or writes. More than 0
				// after the typing means an edit reached the shell; 0 alone proves nothing, so the report also carries the
				// `inputs` latch above.
				echoes: shell?.echoes ?? null,
				echoNewestLength: typeof shell?.echoNewest === 'string' ? shell.echoNewest.length : null,
				filoLength: typeof shell?.filo === 'string' ? shell.filo.length : null,
			};
			} catch (err) {
				return { error: String(err) };
			}
		};
	});
	// A Library photo's bytes, wherever they are stored: in its Workbench row (a Blob, or an ArrayBuffer where the
	// engine refuses a Blob), or, since vault slice 2, in the storage vault the row names (`vault`), read through the
	// vault's own index from OPFS or from `feybon-vault-blobs`. Specs that check the STORED bytes (EXIF stripped,
	// the orientation baked in) call `window.__feybonRowBlob(row)` inside `page.evaluate`, so none of them has to
	// know the layout (2026-11-27-vault-slice-2-as-built.md). It opens `feybon-vault` only for a row that names a
	// vault file, so it never creates that database before the vault does.
	await page.addInitScript(() => {
		const open = (name: string) =>
			new Promise<IDBDatabase>((res, rej) => {
				const r = indexedDB.open(name);
				r.onsuccess = () => res(r.result);
				r.onerror = () => rej(r.error);
			});
		const get = <T>(db: IDBDatabase, store: string, key: IDBValidKey) =>
			new Promise<T>((res, rej) => {
				const q = db.transaction(store).objectStore(store).get(key);
				q.onsuccess = () => res(q.result as T);
				q.onerror = () => rej(q.error);
			});
		(window as unknown as { __feybonRowBlob: (row: { blob?: Blob; data?: ArrayBuffer; vault?: string; mime?: string }) => Promise<Blob> }).__feybonRowBlob = async (row) => {
			if (row.blob) return row.blob;
			if (row.data) return new Blob([row.data], { type: row.mime });
			if (!row.vault) throw new Error('e2e: the row holds no bytes and names no vault file');
			const index = await open('feybon-vault');
			const rec = await get<{ sha256: string; deleted?: boolean } | undefined>(index, 'entries', row.vault);
			const backing = await get<string | undefined>(index, 'meta', 'blobBacking');
			index.close();
			if (!rec || rec.deleted) throw new Error(`e2e: the vault has no file at ${row.vault}`);
			let bytes: Blob;
			if (backing === 'indexeddb') {
				const blobs = await open('feybon-vault-blobs');
				const r = await get<{ blob?: Blob; data?: ArrayBuffer }>(blobs, 'blobs', rec.sha256);
				blobs.close();
				bytes = r.blob ?? new Blob([r.data as ArrayBuffer]);
			} else {
				const top = await navigator.storage.getDirectory();
				const shard = await (await (await top.getDirectoryHandle('feybon-vault')).getDirectoryHandle('blobs')).getDirectoryHandle(rec.sha256.slice(0, 2));
				bytes = await (await shard.getFileHandle(rec.sha256)).getFile();
			}
			return new Blob([bytes], { type: row.mime });
		};
	});
	await page.goto(`${path}${query}`, { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
}

/**
 * Wait until the page has DELIVERED the `selectionchange` for the caret's current place.
 *
 * ProseMirror (Compose) learns where a click or a native caret key put the caret ONLY from
 * `selectionchange`, which Chromium fires as a queued task. Chromium runs input ahead of queued
 * tasks, so a key pressed straight after a click or a native arrow can reach ProseMirror's keymap
 * while its state still holds the OLD caret: measured in the cloud sandbox, a click landed in a fence
 * at 460 ms, its `selectionchange` at 469 ms, and a Tab sent in between ran against the heading the
 * caret had left, so Tab moved focus out of the editor. A human cannot type inside that gap; a test can.
 *
 * The signal: the selection the last delivered event saw is the selection now, the same nodes at the
 * same offsets. A caret move that has not been delivered yet makes them differ until it is. Needs
 * `gotoStudio`'s recorder. A press that moves nothing reads as settled at once, which is right.
 */
export async function caretSettled(page: Page): Promise<void> {
	await expect
		.poll(() =>
			page.evaluate(() => {
				const s = document.getSelection();
				if (!s) return true;
				const d = (window as unknown as { __feybonDeliveredCaret?: [Node | null, number, Node | null, number] | null }).__feybonDeliveredCaret;
				return !!d && d[0] === s.anchorNode && d[1] === s.anchorOffset && d[2] === s.focusNode && d[3] === s.focusOffset;
			}),
		)
		.toBe(true);
}

/**
 * Wait until ProseMirror has stopped second-guessing the selection after the editor GAINED focus.
 *
 * Two prosemirror-view checks rewrite a caret key that lands too soon after focus, and both write ProseMirror's OWN
 * selection back over the DOM's:
 * - The `focus` handler starts a 20 ms timer that restores the selection ProseMirror last read. The first ArrowRight
 *   after a click was lost in 6 of 24 bare runs (#3150).
 * - For 200 ms after focus, `DOMObserver.flush` treats a collapsed selection at the START of the document as the
 *   browser resetting it, and restores the old one. Since 1.44.0 a recent click no longer exempts it (upstream fixed
 *   a Safari click bug that way), so Home in the first line, read inside that window, is undone: the caret stayed
 *   mid-title in every desktop run of `one-side-pane.spec.ts` (#3787's bump).
 * No person presses a key within 200 ms of the click that focused the editor; a test does.
 *
 * ProseMirror exposes no signal for either: `lastFocus` is internal to `view.input`, and the check reads it against
 * `Date.now()`. So the wait is the check's own condition, a DEADLINE on ProseMirror's clock, not a guess at a
 * duration. The focus happened before this call, so once `Date.now()` is more than 200 ms past the start of the wait,
 * it is more than 200 ms past the focus too. A 201 ms timer started after the focus also runs after the 20 ms one.
 * Call it after the click that focuses the editor, before native caret keys.
 */
export async function editorFocusSettled(page: Page): Promise<void> {
	await page.evaluate(() => {
		const since = Date.now();
		return new Promise<void>((done) => {
			const wait = () => (Date.now() - since > 200 ? done() : setTimeout(wait, 201 - (Date.now() - since))); // flaky-ok: prosemirror-view 1.44.0 DOMObserver.flush checks `lastFocus > Date.now() - 200`; this is that condition on that clock, so re-check it on a bump
			setTimeout(wait, 201); // flaky-ok: prosemirror-view 1.44.0's 200 ms focus-reset check and its 20 ms focus timer have both passed when this fires (see above)
		});
	});
}

/** Press a key and wait until the caret move it caused (if any) has reached the page's listeners. */
export async function pressSettled(page: Page, key: string): Promise<void> {
	await page.keyboard.press(key);
	await caretSettled(page);
}

/**
 * The budget the Studio's cold first paint gets, instead of inheriting the two 15s
 * defaults in `playwright.config.ts` — `use.actionTimeout` for the bare
 * `locator.waitFor`, `expect.timeout` for the emptiness assertion. (Both are 15s
 * here, which is why one number covered both; they are still two knobs, and a
 * future retune of one would have moved half of this wait.)
 *
 * A first paint is not an assertion about behavior — it is setup, getting the app
 * to the state a spec starts from, and it costs an island hydrate, a lazy engine
 * chunk load and a full render inside a srcdoc iframe. Under CPU oversubscription
 * that legitimately exceeds 15s, and 51 of 64 spec files reach the Studio through
 * `gotoStudio` (14 of them from a `beforeEach`), so inheriting those defaults made
 * this one wait the suite-wide flake surface: the timeout was reported against
 * whichever spec drew the slow worker, so it looked like a different bug every
 * time (#1572).
 *
 * 45s comes from the measured distribution (see the Playwright decision note) —
 * about 2x the worst paint observed under deliberate 4x CPU oversubscription. That
 * it matches the budget `studio-instant-shell.spec.ts` already spends on the same
 * iframe is a cross-check, not the reason: those specs wait for the iframe ELEMENT,
 * a strictly earlier and cheaper milestone than `.feybon` rendering inside it.
 *
 * It is the budget for the WHOLE wait, not per stage — `waitForStudioPaint` runs
 * both halves against one deadline. That matters because a `beforeEach` and its
 * test share ONE 60s slot: two independent 45s waits could not both fit, and the
 * runner would kill the test before the diagnosis below ever ran. Bounded at 45s,
 * a single `gotoStudio` at the top of a test always fails HERE, named. A spec that
 * paints TWICE (a reload) needs more than the 60s default — see `persistence.spec.ts`.
 */
export const FIRST_PAINT_TIMEOUT = 45_000;

/**
 * Did this error come from one of the two waits below running out of time?
 *
 * The two shapes were read off real failures, not guessed, by forcing each one (a
 * 1ms budget, and an inverted assertion). They need SEPARATE branches:
 * `locator.waitFor` rejects with `name: 'TimeoutError'` and a message reading
 * `Timeout 300ms exceeded` — no colon, so the regex below does not see it — while
 * `expect(locator).not.toBeEmpty` rejects with a plain `Error` (name `'Error'`)
 * whose message carries `Timeout:  <n>ms`. Playwright emits that line only when
 * the matcher actually timed out, which is what makes it a sound marker: an
 * `expect` that fails for another reason, or a page closed mid-wait, carries
 * neither shape and escapes unlabeled.
 */
function isWaitTimeout(e: unknown): e is Error {
	return e instanceof Error && (e.name === 'TimeoutError' || /Timeout:\s*\d+ms/.test(e.message));
}

/** Reload `page` as a new tab whose last used deck is `deckId`: no deck of its own in sessionStorage (open-deck-per-tab),
 *  and no address naming one (`?deck=`, 2026-12-20-studio-deck-in-the-url.md). A seed that wrote storage ends with it.
 *  It waits for `load` first (#4657): `gotoStudio` returns at the first slide, which can paint before `load`, and the
 *  `pageshow` after `load` points the address back at the open deck, so a seed before it reloads into that deck. */
export async function reloadAsNewTab(page: Page, deckId: string): Promise<void> {
	await page.waitForLoadState('load');
	await page.evaluate((id) => {
		localStorage.setItem('feybon-studio-active', JSON.stringify({ deckId: id, slideIndex: 0 }));
		sessionStorage.removeItem('feybon-studio-tab-deck');
		history.replaceState(history.state, '', location.pathname + location.hash);
	}, deckId);
	await page.reload();
	await waitForStudioPaint(page);
}

/**
 * Wait until the Studio has painted the pane it shows. Usually that is the live
 * preview, and the signal is a non-empty `.feybon` in it: the engine only paints
 * after the island hydrates and loads on demand, so it also proves the shell is
 * interactive.
 *
 * A PHONE CAN SHOW THE EDITOR INSTEAD (owner's "B", 2026-12-07-studio-first-pane.md):
 * an empty deck opens in Compose, and a reload returns to the pane the author left, so
 * a deck edited in Compose reloads into Compose. That phone mounts NO live preview, and
 * waiting for one stalls the whole budget (deck-vault and studio-pane-sync on
 * webkit-phone, red from #3933). So the pane is read from the Studio's own state, not
 * from the width: the phone shell marks the pane it is not showing `inert`, and when
 * that is the preview, the paint is the editor's own document (Compose's ProseMirror
 * or the Source editor) showing in the editor pane.
 *
 * Exported because a reload is the same wait: a spec that re-enters the Studio
 * without `gotoStudio` must not re-derive it and inherit the 15s defaults again.
 *
 * ONE deadline spans both halves, so the whole call is bounded by
 * `FIRST_PAINT_TIMEOUT` rather than 2x it — see that constant's note for why the
 * arithmetic against the 60s test slot is the point.
 *
 * `timeout` narrows that budget for a caller that already spent part of one. A
 * ready-check built from several waits must bound the WHOLE sequence, not hand each
 * step a fresh 45s — that additive shape is the defect this helper exists to end,
 * and `persistence.spec.ts` had it one level up until an inversion pass caught it.
 */
export async function waitForStudioPaint(page: Page, { timeout = FIRST_PAINT_TIMEOUT } = {}): Promise<void> {
	const slide = currentSlide(page);
	const budget = Math.max(1, timeout);
	const started = Date.now();
	const deadline = started + budget;
	let stalled = 'the live preview never rendered a slide root';
	let target = `\`${LIVE_PREVIEW}\` » \`.feybon\``;
	try {
		// Whichever the Studio settles on first: a slide root in the live preview, or the phone shell hiding the preview
		// pane (`inert`) because it shows the editor. Each wait swallows its own late rejection so the loser cannot surface
		// as an unhandled one after the race is decided; when both time out, the race rejects with the timeout.
		const previewWait = slide.waitFor({ state: 'visible', timeout: budget }).then(() => 'preview' as const);
		const editorWait = page.locator(PHONE_SHOWS_EDITOR).waitFor({ state: 'attached', timeout: budget }).then(() => 'edit' as const);
		previewWait.catch(() => {});
		editorWait.catch(() => {});
		const shown = await Promise.race([previewWait, editorWait]);
		if (shown === 'edit') {
			stalled = 'the phone shows the editor pane, and its document never appeared';
			target = `\`${PHONE_EDITOR_DOC}\``;
			await expect(page.locator(PHONE_EDITOR_DOC).first()).toBeVisible({ timeout: Math.max(1, deadline - Date.now()) });
		} else {
			stalled = 'the slide root rendered but never filled with content';
			// `Math.max(1, …)`: a 0 timeout means "no timeout" to Playwright, so a
			// deadline already spent must ask for the smallest budget, not an endless one.
			await expect(slide).not.toBeEmpty({ timeout: Math.max(1, deadline - Date.now()) });
		}
		// Record what the paint cost, on the real suite at real concurrency, as a
		// `first-paint` annotation in the Playwright report. This is an OBSERVATION,
		// not a budget: nothing asserts on it. A ceiling was written against this
		// number and withdrawn — `engineering/decisions/2026-08-03-performance-guard.md`
		// § Slice 4 has the three reproduced results that killed it, and the four
		// constraints a future guard has to satisfy (#1586). Its value meanwhile is
		// that every nightly run accumulates real-runner boot data, which is exactly
		// what nobody had when trying to pick that number.
		//
		// MEASURED FROM THE PAGE'S NAVIGATION START, not from this function's entry.
		// `performance.now()` inside the document is relative to that document's own
		// navigation, so the span covers connect + HTML + parse + every blocking and
		// deferred script, then hydrate, chunk load and render. Wall time around these
		// two waits would begin AFTER `page.goto(…, 'domcontentloaded')` had already
		// resolved — which excludes the entire pre-DCL slice, so a 2s render-blocking
		// script on the boot path took real boot from 1.1s to 3.2s and moved the
		// number by nothing. A checker demonstrated exactly that, and an independent
		// red-team run reproduced the fixed span against an 18s document stall.
		// A reload re-origins `performance.now()`, so the post-reload path measures
		// the reload rather than the original visit — and a call that does NOT follow
		// a navigation would report time-since-navigation, not time-to-paint. Today
		// every caller follows one.
		//
		// NEVER ALLOWED TO FAIL OR STALL A TEST. `test.info()` throws outside a running
		// test and `evaluate` can lose the page to a teardown race — hence the catch.
		// The RACE matters as much: `page.evaluate` takes no timeout of its own and
		// resolves only when the page's main thread runs the expression, so under the
		// worker starvation this whole module exists to survive (#1572) a wedged main
		// thread would hang here — in 51 spec files — and no catch would see it. An
		// instrument that can hang the suite it measures is worse than no instrument.
		try {
			const sinceNavigation = await Promise.race([
				page.evaluate(() => Math.round(performance.now())),
				new Promise<null>((resolve) => setTimeout(() => resolve(null), 2_000)),
			]);
			if (sinceNavigation !== null) base.info().annotations.push({ type: 'first-paint', description: `${sinceNavigation}ms` });
		} catch {
			/* not inside a test, or the page went away — nothing to annotate */
		}
	} catch (cause) {
		// ONLY a timeout gets re-labeled. Anything else — a closed page, a bug in
		// this file — is a different failure, and dressing it as "never painted"
		// would point the triager at the wrong thing. (Not hypothetical: while
		// instrumenting this very function a stray `ReferenceError` came back
		// wearing the paint-timeout message.) If the predicate ever stops matching,
		// the original error is what escapes — you lose the nicety, not the truth.
		if (!isWaitTimeout(cause)) throw cause;
		// A root that appeared and then WENT AWAY reads, from stage 2's point of view,
		// exactly like a root that never filled — same timeout, same locator. It is a
		// different defect (a frame re-set, a re-mounted preview) and pointing the
		// triager at the engine's render would be pointing at the wrong thing, so ask
		// the page which one happened. A red-team pass demonstrated the mislabeling.
		// The probe is best-effort: if the page is gone, keep the message we have.
		if (stalled.startsWith('the slide root rendered')) {
			try {
				if ((await slide.count()) === 0) stalled = 'the slide root rendered and then vanished (the preview frame was re-set under the wait)';
			} catch {
				/* page/frame unreachable — the original wording stands */
			}
		}
		// A bare locator timeout names the locator and nothing else, which sends a
		// triager reading the reporting spec — the one place the cause is NOT. Say
		// what stalled, and that it is the fixture's setup rather than the subject.
		// Elapsed AND budget, not budget alone: a caller that narrowed the budget to
		// near-zero (having spent it upstream) would otherwise report "within 0.001s".
		// The underlying error is NOT re-printed here: Playwright renders `cause` as
		// its own `[cause]:` block, so quoting the message would print it twice.
		throw new Error(
			`The Studio never painted its first slide — ${stalled} — after ` +
				`${((Date.now() - started) / 1000).toFixed(1)}s of a ${(budget / 1000).toFixed(1)}s budget ` +
				`(${target}).\n` +
				'This is the shared fixture wait, not an assertion in the spec that reported it: ' +
				'the usual cause is a starved worker (re-run with --workers=2) or an engine chunk ' +
				'that never loaded, not a defect in that spec’s subject. See #1572.',
			{ cause },
		);
	}
}

/** The current slide total (rail buttons), read live so specs don't hard-code the seed deck's size. */
export function slideCount(page: Page): Promise<number> {
	return railButtons(page).count();
}

/** A fresh Studio holding `deck`, once its rail shows all `slides` of it: the start of a spec that picks a slide. */
export async function writeDeck(page: Page, deck: string, slides: number): Promise<void> {
	await gotoStudio(page);
	await setEditorContent(page, deck);
	await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(slides);
}

/**
 * Open the Deck inspector via the always-visible scope rail (`CHROME.deckScope`).
 * Centralized so a rename of that control is a one-line fix in `CHROME` above,
 * not an N-spec sweep — the failure mode of #780. `.first()` keeps it robust once
 * the panel is open (the in-panel scope segment adds a second "Deck scope"); from
 * a closed state there is exactly one, so this matches the pre-existing behavior.
 */
export async function openInspector(page: Page): Promise<void> {
	await page.getByRole('button', { name: CHROME.deckScope }).first().click();
}

/**
 * Open the deck settings at ANY shipped width: the scope rail at desktop, the overflow menu at
 * tablet, the bottom-bar button at mobile (see `CHROME.deckSettingsAt`). `openInspector` alone
 * only finds the desktop route, so a spec built on it covers one width.
 */
export async function openDeckSettingsAt(page: Page, width: number): Promise<void> {
	if (width >= 1200) return openInspector(page);
	if (width > 500) {
		await page.getByRole('button', { name: CHROME.deckSettingsAt.tabletMenu }).first().click();
		await page.locator('[role=menuitem],[role=menuitemradio],button,[role=button]').filter({ hasText: CHROME.deckSettingsAt.tabletItem }).first().click();
	} else {
		await page.getByRole('button', { name: CHROME.deckSettingsAt.mobileButton, exact: true }).first().click();
	}
}

/**
 * Open the Deck inspector AND select one of its tabs. The panel always opens on Look,
 * so a spec that wants a control in another tab owes the click — two specs were silently
 * red for want of exactly that (see the note above `openChromeTab` in inspector.spec.ts).
 */
export async function openInspectorTab(page: Page, tab: keyof typeof CHROME.deckTab): Promise<void> {
	await openInspector(page);
	await openSection(page, CHROME.deckTab[tab]);
}

/**
 * Click a settings section by NAME, via its shortcut pill or the chevron's menu.
 *
 * The strip shows as many leading sections as the panel can hold — plus the active one,
 * always — and keeps the whole list behind the chevron, so a spec that only knew
 * `role="tab"` could reach as few as none of six. Centralized for
 * the same reason `CHROME` is: the shortcut count is a design decision that will move, and
 * when it does this is the one place that has to know.
 */
export async function openSection(page: Page, name: string): Promise<void> {
	const advanced = page.getByRole('button', { name: CHROME.settings.advanced, pressed: false });
	if (await advanced.count()) await advanced.first().click();
	// Not the Library's section pills: its Plugins pill shares a name with the deck settings' Plugins section.
	const pill = page.locator('[role="tablist"]:not([aria-label="Library sections"])').getByRole('tab', { name, exact: true });
	if (await pill.count()) {
		await pill.first().click();
		return;
	}
	await page.getByRole('button', { name: CHROME.settings.allSections }).click();
	await page.getByRole('menuitem', { name, exact: true }).click();
}

/** Focus the CodeMirror editor (the `.cm-content` carries aria-label "Deck source"). */
async function focusEditor(page: Page): Promise<void> {
	await toSourceIfCompose(page);
	await page.getByLabel('Deck source').click();
}

/**
 * The `compose-default` project boots in Compose, the shipped default (playwright.config.ts), and the helpers here type
 * Markdown: they open Source first when Compose is the mode on screen. Every other project stores Source, so this does
 * nothing there.
 */
export async function toSourceIfCompose(page: Page): Promise<void> {
	if (base.info().project.name !== COMPOSE_DEFAULT_PROJECT) return;
	if (await page.getByLabel('Deck source').isVisible()) return;
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
}

/** The project that runs a core set of Studio specs in the shipped default mode, Compose (playwright.config.ts). */
export const COMPOSE_DEFAULT_PROJECT = 'compose-default';

/** Move the caret to the end of the editor document and type an appended block. */
export async function appendToEditor(page: Page, text: string): Promise<void> {
	await focusEditor(page);
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(text);
}

/** Type text at the current caret in the editor. */
export async function typeInEditor(page: Page, text: string): Promise<void> {
	await focusEditor(page);
	await page.keyboard.type(text);
}

/**
 * Select the whole editor document.
 *
 * NOT a bare `ControlOrMeta+a`, because the two ends of that keystroke disagree about
 * which platform this is. Playwright resolves `ControlOrMeta` against the OS the TEST
 * process runs on — Linux here, so `Control` — while CodeMirror resolves its own `Mod-`
 * bindings against what the PAGE reports. On the `webkit-phone` project the iPhone user
 * agent puts CodeMirror in Mac mode, where `Mod` is Meta and a bare `Ctrl-a` is instead
 * the emacs "move to line start" binding. Measured on WebKit at iPhone 15 Pro:
 * `Control+a` collapsed the selection (caret 140 → 137) and `Meta+a` selected the
 * document; on Chromium at 390px `ControlOrMeta+a` selects it on the first press.
 *
 * That silently made `setEditorContent` an APPEND — the select-all missed, `Delete` removed
 * one character, and the new deck landed on top of whatever the Studio had loaded. The two
 * render-target arms in `editor-lint.spec.ts` are what surfaced it, and they are currently
 * the only spec that is both `@webkit-phone` and an editor-helper caller.
 *
 * `webkit-tablet` is NOT affected, and the reason is worth writing down because the obvious
 * guess is wrong: that project reports a MAC user agent ("Macintosh; Intel Mac OS X"), so
 * "it has a desktop UA" is not the explanation. CodeMirror keys its Mac mode off
 * `navigator.platform` (here "Linux x86_64" on both WebKit projects) plus the UA's `Mobile/`
 * token — which only the iPhone descriptor carries. Measured: `ControlOrMeta+a` selects the
 * document on `webkit-tablet` on the first press.
 *
 * So: press, then CHECK THE OBSERVABLE and take the other modifier if the first did
 * nothing. The observable is CODEMIRROR'S OWN STATE SELECTION, which must span the whole
 * document, rather than a re-derivation of CodeMirror's platform sniff, which would just be the
 * same guess in a new place. It used to be `window.getSelection()`, and that was wrong: on
 * `webkit-phone`, Ctrl+A is not CodeMirror's select-all: in its Mac mode it is the Emacs-style
 * "line start", which moves the caret, or does nothing when the caret is at a line's start
 * already. A NATIVE select-all may then run (this helper's first measurement, below; the
 * sandbox's WebKit ran none on 2026-12-23), and when it does, the DOM selection fills at once
 * and CodeMirror's state stays the click's caret until it syncs from the DOM asynchronously.
 * Under load the Delete reached CodeMirror's keymap first and removed one character: 10 of 80 runs at 4 workers left the welcome deck minus one
 * character (1,695 of 1,696), with no transaction between the two keys. Meta+A, which is
 * CodeMirror's select-all there, went 0 of 80. Reading the state selection is engine-agnostic.
 */
export async function selectAllInEditor(page: Page, label = 'Deck source'): Promise<void> {
	// Read the probe off the editor NAMED `label` (the deck's `Deck source`, or a code field such as `Theme CSS`), never a
	// bare `.cm-content`. An unscoped query answers with whichever CodeMirror sits first in the DOM — the Studio mounts
	// several (`CodeField`'s "Theme CSS", "Layout skeleton", "Manifest JSON") — and `?? ''` would turn "no editor on
	// this page" into a length of 0, i.e. into "the document is empty", i.e. into SUCCESS. That is the one answer this
	// guard must never invent: its whole job is to fail loudly instead of silently appending.
	//
	// The deck editor is a `.cm-content` in the normal view and a plain `<textarea>` in the fallback both `Editor.tsx` and
	// `ComposeView.tsx` render, so probe by the ACCESSIBLE NAME and handle either element. The caller has already focused
	// the editor (`focusEditor` for the deck, a click for a code field). A textarea reports its selection through
	// `selectionStart`/`selectionEnd`; `window.getSelection()` does not see it on every engine.
	const probe = () =>
		page.evaluate((label) => {
			const el = document.querySelector(`[aria-label="${label}"]`);
			if (!el) return null;
			if (el instanceof HTMLTextAreaElement) {
				return { from: el.selectionStart, to: el.selectionEnd, len: el.value.length };
			}
			// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as demo-mobile.spec.ts does).
			const handle = el as any;
			const view = handle.cmTile?.root?.view ?? handle.cmView?.rootView?.view ?? null;
			if (!view) return null;
			const { from, to } = view.state.selection.main;
			return { from, to, len: view.state.doc.length };
		}, label);
	for (const combo of ['ControlOrMeta+a', 'Meta+a']) {
		await page.keyboard.press(combo);
		const seen = await probe();
		if (!seen) throw new Error(`selectAllInEditor: no element labelled \`${label}\` (or no editor view behind it) — the editor is not on this page`);
		// The whole document, from 0 to its length. An ALREADY-EMPTY document is 0..0 and passes
		// too, which is right: it is gated on having actually FOUND the editor.
		if (seen.from === 0 && seen.to === seen.len) return;
	}
	throw new Error(`selectAllInEditor: neither ControlOrMeta+a nor Meta+a selected the whole \`${label}\` document`);
}

/**
 * Open the current slide's Slide settings, at any width, through ONE door that does not move: the command palette's
 * "Slide settings" command (StudioShell `slide-settings`). It runs the same action as the editor bar's button, its ⋯ menu
 * item and the phone's bottom-bar Settings (`setInspectorScope('slide')`, then open), so it lands in the SLIDE scope on
 * every layout.
 *
 * The bar's doors were the old route, and they move: the bar re-fits whenever the issue count, the selection or the fonts
 * change (StudioShell `useRowFit`), and that moves Slide settings between the bar and the ⋯ menu between a read and a
 * press. The old helper read the door, pressed, and retried when it had moved (F9). Those doors keep their own tests
 * (inspector.spec, one-side-pane.spec); this helper only needs to get there.
 */
export async function openSlideSettings(page: Page): Promise<void> {
	await layoutSettled(page);
	// The slide's own section strip (SlideContext `Slide settings sections`) is drawn only in the SLIDE scope, whichever
	// door opened the panel: it is the proof the right scope is open.
	const slideScope = page.getByRole('tablist', { name: 'Slide settings sections' }).filter({ visible: true }).first();
	if (await slideScope.isVisible()) return;
	if (await page.getByRole('menu').filter({ visible: true }).count()) await page.keyboard.press('Escape');
	await page.keyboard.press('ControlOrMeta+k');
	const search = page.getByPlaceholder('Search or run a command…');
	await expect(search).toBeVisible();
	await search.fill('Slide settings');
	await page.getByRole('option', { name: /^Slide settings/ }).click();
	await expect(slideScope).toBeVisible();
}

/** Open the current slide's Slide settings at its Look section, at any width (see `openSlideSettings`). */
export async function openSlideLook(page: Page): Promise<void> {
	await openSlideSettings(page);
	await openSection(page, CHROME.slideTab.look);
}

/**
 * Replace the entire editor document with `text`. Uses `insertText` (a single
 * input event) rather than per-key typing: the editor's markdown niceties
 * (list auto-continuation) would rewrite a multi-line deck typed key-by-key —
 * `---` separators land inside auto-continued bullets and slides merge.
 */
export async function setEditorContent(page: Page, text: string): Promise<void> {
	await focusEditor(page);
	await setCodeEditorContent(page, 'Deck source', text);
}

/**
 * Replace the whole document of any CodeMirror editor, found by its accessible name, with `text`, the way the deck
 * editor's `setEditorContent` does, and prove it. The editor must have focus already (click it first).
 *
 * NOT `locator.fill()`. On a contenteditable, Playwright's `fill` puts a select-all in the DOM ONLY, then inserts in a
 * second protocol call; CodeMirror's own selection follows the DOM asynchronously. Under load the insert can reach
 * CodeMirror at its caret instead of over the selection, and the field keeps its old text beside the new: foundry.spec
 * saved a theme that was the hand edit followed by the whole generated stylesheet (1 of 4 on a loaded 4-core box). Here
 * the select-all is CodeMirror's command, checked on its STATE selection (`selectAllInEditor`), and the document is
 * fingerprinted before the helper returns, so a wrong document fails here and not three steps later.
 */
export async function setCodeEditorContent(page: Page, label: string, text: string): Promise<void> {
	await selectAllInEditor(page, label);
	// THE iOS KEY PATH. CodeMirror reads the user agent, and on an iPhone or iPad (`browser.ios`) it does not run Delete,
	// Backspace or Enter at keydown: it lets the browser edit the DOM natively, then reconciles, and 250 ms later sends the
	// key itself if it saw no change (@codemirror/view `InputState.keydown`, `PendingKeys`, `flushIOSKey`). Playwright's
	// `webkit-phone` project is Linux WebKit with an iPhone user agent, so a Delete right after a select-all is reconciled
	// as a collapsed selection and the deferred Delete then removes ONE character (measured: 164 -> 163, 5 runs in 5; with a
	// pause after the select-all it cleared the deck, which is why the failure looked like a late write). Replacing the
	// selection by inserting text is a plain selection replacement on that path (5 in 5 exact). So on the iOS path the deck
	// goes in over the selection, and an empty deck is a space taken back by one Backspace from a collapsed caret, the case
	// that path handles. Every other engine keeps the Delete below (switch-controls.spec.ts:118, HARD RULE #33).
	// The same call also keeps a snapshot of the editor in the page (no round trip, a few property reads) for the
	// failure message below; it is read back only if the deck does not match.
	const iosKeyPath = await page.evaluate((label) => {
		const w = window as unknown as { __feybonSetContentBefore?: unknown; __feybonEditorSnap?: (label: string) => unknown; __feybonEditorInputs?: string[] };
		w.__feybonSetContentBefore = w.__feybonEditorSnap?.(label);
		// A latch the shell cannot clear (it empties its echo list on its own writes): each input event that reaches the
		// editor's DOM from here on, and CodeMirror's length a frame later, once it has read that input. A typed input means
		// the typing reached the editor; none means it never did. A length that did not move means CodeMirror dropped it.
		const inputs: string[] = [];
		w.__feybonEditorInputs = inputs;
		const host = document.querySelector(`[aria-label="${label}"]`);
		const onInput = (e: Event) => {
			// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as deckEditorFingerprint does).
			const h = host as any;
			const view = h?.cmTile?.root?.view ?? h?.cmView?.rootView?.view ?? null;
			if (inputs.length >= 20) return;
			const at = Math.round(performance.now());
			const kind = `${(e as InputEvent).inputType} data=${(e as InputEvent).data?.length ?? '-'}`;
			requestAnimationFrame(() => inputs.push(`${at} ${kind} lenAfter=${view ? view.state.doc.length : host instanceof HTMLTextAreaElement ? host.value.length : '-'}`));
		};
		host?.addEventListener('input', onInput, true);
		setTimeout(() => host?.removeEventListener('input', onInput, true), 60_000); // flaky-ok: detaches the diagnostic listener; nothing waits on it
		return /iP(?:hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 2);
	}, label);
	if (iosKeyPath) {
		await page.keyboard.insertText(text || ' ');
		if (!text) {
			await expect.poll(() => editorLength(page, label), { message: `setCodeEditorContent (${label}): the space did not replace the selection` }).toBe(1);
			await page.keyboard.press('Backspace');
			await expect.poll(() => editorLength(page, label), { message: `setCodeEditorContent (${label}): the Backspace left the space behind` }).toBe(0);
		}
		await expectEditorIs(page, label, text);
		return;
	}
	await page.keyboard.press('Delete');
	// The select-all and the Delete are two events, and a source write that lands between them (a
	// boot-time hydration, a mapped selection) collapses the selection, so the Delete removes one
	// character and the deck below goes in at the caret, inside the old one (seen on webkit-phone at
	// 4 workers: the welcome deck's first 13 lines, then the test deck, then the rest of the welcome
	// deck). Wait for the signal that matters, an empty document, before inserting.
	await expect
		.poll(() => editorLength(page, label), { message: `setCodeEditorContent (${label}): the Delete after select-all left text behind (a late write collapsed the selection)` })
		.toBe(0);
	// Nothing to insert for an empty deck: Firefox's driver rejects an empty `insertText` (NS_ERROR_FAILURE).
	if (text) await page.keyboard.insertText(text);
	// And prove the result: a deck that is not exactly `text` fails here, at the helper, instead of
	// as a confusing assertion three steps later in the spec (HARD RULE #33). The poll compares a
	// fingerprint the page computes, not the text itself: a deck with inline phone photos is 14 MB,
	// and copying it out of the browser on every poll took up to 10 s a read, so one slow read under
	// CI load outlasted the poll (export-photo-size.spec.ts, studio-smoke on #3161). The Studio's own
	// freeze on a deck that heavy was fixed at its cause in #3153, so every deck uses the 15 s default.
	await expectEditorIs(page, label, text);
}

/**
 * The document check at the end of `setCodeEditorContent` (and so `setEditorContent`), and what it says when it fails.
 *
 * `compose-image.spec.ts:171` failed once on webkit-phone at 6 workers here: the editor held 1665 characters, EXACTLY the
 * welcome deck, after an 88-character deck was typed over it. So the typing either never landed or something put the old
 * deck back. 60 runs under load did not repeat it, and probes ruled out focus leaving the editor. A mismatch now reports the editor before the typing (snapshotted in the page call the helper already
 * makes) and after: where focus is, CodeMirror's length and selection, whether it has focus, and, for the deck editor
 * only, the shell's own source length (`__feybonFiloProbe`). That names which of the two happened. Every editor this
 * helper fills gets the same report; another editor's leaves out the deck shell's fields, which do not describe it.
 * Passing runs pay nothing extra. A report with CodeMirror's own state (the `cm` fields) named that cause of the
 * welcome-deck red: CodeMirror's hover ran a layout read that measured without reading a typed paragraph iOS had
 * deferred, and the measure's redraw erased it. The fix is in docs/patches (`feybonDOMWaiting`), not here.
 */
async function expectEditorIs(page: Page, label: string, text: string): Promise<void> {
	try {
		await expect
			.poll(() => editorFingerprint(page, label), { message: `setCodeEditorContent (${label}): the editor does not hold exactly the text it was given` })
			.toEqual(fingerprint(text));
	} catch (e) {
		const report = await page
			.evaluate((label) => {
				const w = window as unknown as { __feybonSetContentBefore?: unknown; __feybonEditorSnap?: (label: string) => unknown; __feybonEditorInputs?: string[] };
				return JSON.stringify({ before: w.__feybonSetContentBefore ?? null, inputs: w.__feybonEditorInputs ?? null, after: w.__feybonEditorSnap?.(label) ?? null });
			}, label)
			.catch((err: unknown) => `(the report could not be read: ${String(err)})`);
		if (e instanceof Error) e.message += `\n\nsetCodeEditorContent (${label}) report (wanted length ${fingerprint(text).length}): ${report}`;
		throw e;
	}
}

/** How the deck check folds line breaks, on BOTH sides, so it asks "is this the deck?" and not "did each
 *  engine type every line-break byte the same way?". They do not. `page.keyboard.insertText`, measured on
 *  read-article-beacons.spec.ts's payloads:
 *
 *    typed   Chromium  WebKit  Firefox
 *    \r\n    \n\n      \n\n    \n
 *    \r      \n        \n      \n
 *    \f      kept      kept    dropped
 *
 *  CodeMirror then stores every break as `\n`, and Editor.tsx strips a leading BOM. The fold deletes the
 *  characters an engine may drop (`EDITOR_DROP`) and turns every run of `\r`/`\n` into one `\n`
 *  (`EDITOR_BREAKS`), which matches every row above. What it does NOT check: a run's length, so a lost or
 *  extra blank line passes. Two lines merged into one, a mixed deck and a truncated one all still fail. */
export const EDITOR_DROP = /[\f\v\u0085\u2028\u2029]/g;
export const EDITOR_BREAKS = /[\r\n]+/g;

/** A deck's length and its 32-bit FNV-1a hash over UTF-16 code units, after a leading BOM is stripped and
 *  line breaks are folded (`EDITOR_DROP`, `EDITOR_BREAKS`). `deckEditorFingerprint` runs the same fold and
 *  loop inside the page; keep the two identical, or every `setEditorContent` fails. */
export function fingerprint(raw: string): { length: number; hash: number } {
	const text = (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw).replace(EDITOR_DROP, '').replace(EDITOR_BREAKS, '\n');
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	return { length: text.length, hash: h >>> 0 };
}

/** The editor document's raw length, line breaks included: the empty check before an insert must not pass
 *  with blank lines left behind, because a deck typed below them loses its front matter. */
export function deckEditorLength(page: Page): Promise<number | null> {
	return editorLength(page, 'Deck source');
}

/** `deckEditorLength` for any CodeMirror editor, by its accessible name. */
export function editorLength(page: Page, label: string): Promise<number | null> {
	return page.evaluate((label) => {
		const el = document.querySelector(`[aria-label="${label}"]`);
		if (!el) return null;
		if (el instanceof HTMLTextAreaElement) return el.value.length;
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as demo-mobile.spec.ts does).
		const handle = el as any;
		const view = handle.cmTile?.root?.view ?? handle.cmView?.rootView?.view ?? null;
		return view ? view.state.doc.length : null;
	}, label);
}

/** The editor document's `fingerprint`, computed in the page so only two numbers cross the protocol. */
export function deckEditorFingerprint(page: Page): Promise<{ length: number; hash: number } | null> {
	return editorFingerprint(page, 'Deck source');
}

/** The whole document of a CodeMirror editor, by its accessible name (null when it is not on the page). For small
 *  documents: the deck helpers fingerprint in the page instead, because a deck can be megabytes. */
export function editorText(page: Page, label: string): Promise<string | null> {
	return page.evaluate((label) => {
		const el = document.querySelector(`[aria-label="${label}"]`);
		if (!el) return null;
		if (el instanceof HTMLTextAreaElement) return el.value;
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as demo-mobile.spec.ts does).
		const handle = el as any;
		const view = handle.cmTile?.root?.view ?? handle.cmView?.rootView?.view ?? null;
		return view ? (view.state.doc.toString() as string) : null;
	}, label);
}

/**
 * Append `text` at the end of a CodeMirror editor's document, by its accessible name, and prove the result. The caret
 * moves with CodeMirror's own end-of-document command, so nothing depends on a DOM selection reaching its state (see
 * `setCodeEditorContent`). Far cheaper than a whole-document replace on a field whose every change re-renders a heavy
 * view (the Foundry re-parses and re-audits the theme twice for a replace: once empty, once full). The editor must have
 * focus already. `text` must not start with a line break: Chromium's `insertText` drops a LEADING break on the way into
 * CodeMirror (measured; a trailing one arrives intact). Trailing breaks are refused too, to keep the rule simple: put the
 * text on its own line by appending to a document that already ends in one.
 *
 * The caret moves like `selectAllInEditor`'s select-all: press, then read CodeMirror's STATE selection and take the
 * other modifier if it is not at the end. `ControlOrMeta+End` is not CodeMirror's command where the page reports an
 * iPhone (Mac mode, `Mod` is Meta), and a caret moved only in the DOM is the race this helper exists to avoid.
 */
export async function appendToCodeEditor(page: Page, label: string, text: string): Promise<string> {
	if (/^[\r\n]|[\r\n]$/.test(text)) throw new Error('appendToCodeEditor: `text` must not start or end with a line break (see the note above)');
	const before = await editorText(page, label);
	if (before === null) throw new Error(`appendToCodeEditor: no element labelled \`${label}\` (or no editor view behind it) — the editor is not on this page`);
	const atEnd = () =>
		page.evaluate((label) => {
			const el = document.querySelector(`[aria-label="${label}"]`);
			if (el instanceof HTMLTextAreaElement) return el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
			// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as demo-mobile.spec.ts does).
			const handle = el as any;
			const view = handle?.cmTile?.root?.view ?? handle?.cmView?.rootView?.view ?? null;
			if (!view) return false;
			const { from, to } = view.state.selection.main;
			return from === view.state.doc.length && to === view.state.doc.length;
		}, label);
	let moved = false;
	for (const combo of ['ControlOrMeta+End', 'Meta+End']) {
		await page.keyboard.press(combo);
		if (await atEnd()) {
			moved = true;
			break;
		}
	}
	if (!moved) throw new Error(`appendToCodeEditor: neither ControlOrMeta+End nor Meta+End put CodeMirror's caret at the end of \`${label}\``);
	await page.keyboard.insertText(text);
	const whole = before + text;
	await expect
		.poll(() => editorFingerprint(page, label), { message: `appendToCodeEditor (${label}): the editor does not hold its old text with the new text at its end` })
		.toEqual(fingerprint(whole));
	return whole;
}

/** `deckEditorFingerprint` for any CodeMirror editor, by its accessible name. */
export function editorFingerprint(page: Page, label: string): Promise<{ length: number; hash: number } | null> {
	return page.evaluate(([drop, breaks, label]) => {
		const el = document.querySelector(`[aria-label="${label}"]`);
		if (!el) return null;
		let text: string | null = null;
		if (el instanceof HTMLTextAreaElement) text = el.value;
		else {
			// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as demo-mobile.spec.ts does).
			const handle = el as any;
			const view = handle.cmTile?.root?.view ?? handle.cmView?.rootView?.view ?? null;
			text = view ? view.state.doc.toString() : null;
		}
		if (text === null) return null;
		text = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(new RegExp(drop, 'g'), '').replace(new RegExp(breaks, 'g'), '\n');
		let h = 0x811c9dc5;
		for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
		return { length: text.length, hash: h >>> 0 };
	}, [EDITOR_DROP.source, EDITOR_BREAKS.source, label]);
}

/**
 * The deck editor's WHOLE document. CodeMirror virtualizes long documents (the rendered text is
 * only the visible lines), so read its state through the view the content node carries; the plain
 * `<textarea>` fallback reports `value`. Null when the deck editor is not on the page.
 */
export function deckEditorText(page: Page): Promise<string | null> {
	return page.evaluate(() => {
		const el = document.querySelector('[aria-label="Deck source"]');
		if (!el) return null;
		if (el instanceof HTMLTextAreaElement) return el.value;
		// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as demo-mobile.spec.ts does).
		const handle = el as any;
		const view = handle.cmTile?.root?.view ?? handle.cmView?.rootView?.view ?? null;
		return view ? view.state.doc.toString() : null;
	});
}

/**
 * Replace the editor document with `text` the way an author does with a big deck: copy it, select all, paste. For a deck of
 * megabytes, `setEditorContent`'s `insertText` is the wrong door: it types the text as one composition into the editor's
 * DOM, and the browser lays all of it out before CodeMirror reads it back. Measured on a deck of three phone photos (16 MB):
 * 287 s of that on WebKit and 8 s on Firefox, against 8.6 s for the whole paste-and-settle on WebKit. A paste reaches
 * CodeMirror as clipboard data and never enters the DOM. Chromium needs the clipboard permission; Firefox and WebKit let
 * a page in a secure context write it.
 */
export async function pasteIntoEditor(page: Page, text: string, opts: { timeout?: number } = {}): Promise<void> {
	if (page.context().browser()?.browserType().name() === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.evaluate((t) => navigator.clipboard.writeText(t), text);
	await focusEditor(page);
	await selectAllInEditor(page);
	await page.keyboard.press('ControlOrMeta+v');
	// Prove the paste, as setEditorContent proves its insert: a paste that lost the selection or dropped its data fails
	// here, naming the helper, instead of as a missing slide later. The fingerprint is computed in the page (two numbers
	// cross the protocol, not the deck).
	await expect
		.poll(() => deckEditorFingerprint(page), { message: 'pasteIntoEditor: the editor does not hold exactly the deck it was given', timeout: opts.timeout })
		.toEqual(fingerprint(text));
}

/** Below 700px the Studio shows one pane at a time (docs/src/lib/use-breakpoint.ts): the
 *  `Markdown source` cell swaps the editor in and `Preview` swaps the slide back. On a wider
 *  box both are on screen and `typeDeck` types straight in. Gated on the real viewport width, as
 *  editor-lint.spec.ts explains. */
const SINGLE_PANE_MAX_WIDTH = 699;
export const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? Number.POSITIVE_INFINITY) <= SINGLE_PANE_MAX_WIDTH;

/** Open the Version history panel, from the header or, on a phone, from its menu. */
export async function openHistory(page: Page): Promise<Locator> {
	const direct = page.getByRole('button', { name: CHROME.versionHistory, exact: true }).filter({ visible: true });
	if (await direct.count()) await direct.first().click();
	else {
		await page.getByRole('button', { name: CHROME.moreControls, exact: true }).filter({ visible: true }).first().click();
		await page.getByRole('dialog', { name: CHROME.moreControls }).getByRole('button', { name: /^Version history/ }).click();
	}
	const save = page.getByRole('button', { name: 'Save a version' });
	await expect(save).toBeVisible();
	return save;
}

/** Close every open sheet and dialog (on a phone, History opens over the Menu sheet), each Escape waiting for its
 *  sheet to go. */
export async function closeSheets(page: Page): Promise<void> {
	const open = page.getByRole('dialog').filter({ visible: true });
	for (let i = 0; i < 4 && (await open.count()); i++) {
		const n = await open.count();
		await page.keyboard.press('Escape');
		// WebKit's phone Menu sheet can keep Escape from reaching it: then a tap on the dimmed page above it closes it.
		const gone = await expect(open).toHaveCount(n - 1, { timeout: 3000 }).then(() => true, () => false);
		if (!gone) await ((await page.evaluate(() => 'ontouchstart' in window)) ? page.touchscreen.tap(8, 8) : page.mouse.click(8, 8));
		await expect(open).toHaveCount(n - 1);
	}
	await expect(open).toHaveCount(0);
}

/** Open the Live panel, from the panel bar or, on a phone, from its menu. */
export async function openLive(page: Page): Promise<void> {
	if (isPhone(page)) {
		await page.getByRole('button', { name: CHROME.moreControls, exact: true }).filter({ visible: true }).first().click();
		await page.getByRole('dialog', { name: CHROME.moreControls }).getByRole('button', { name: /^Live/ }).click();
	} else await page.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
}

/** Replace the deck source at any width: through the phone's one-pane layout when the box is that narrow. */
export async function typeDeck(page: Page, deck: string): Promise<void> {
	if (isPhone(page)) {
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(page.getByLabel('Deck source')).toBeVisible();
	}
	await setEditorContent(page, deck);
	if (isPhone(page)) await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
}

/** Open the Coach panel (collapsed by default) and wait for it. Coach and Chat are
 *  separate panels now (own toolbar icon, own drawer) — no tabs. */
export async function openCoach(page: Page): Promise<void> {
	await page.getByRole('button', { name: CHROME.coach }).click();
	await expect(page.getByText('Deck read')).toBeVisible();
}

/** Open the Chat panel at ANY studio width. Its launcher moves with the tier: a rail button on
 *  desktop and in the phone's bottom bar, a row in the ⋯ menu between them. */
export async function openChatAtWidth(page: Page, width: number): Promise<void> {
	if (width >= 700 && width < 1100) {
		await page.getByRole('button', { name: CHROME.searchOverflow, exact: true }).first().click();
		await page.getByRole('menuitem', { name: /^Chat/ }).click();
	} else {
		await page.getByRole('button', { name: CHROME.chat, exact: true }).first().click();
	}
	await expect(page.getByRole('textbox', { name: 'Message Mastro' })).toBeVisible();
}

/** Open the Chat panel — a separate launcher peer of the Coach. */
export async function openChat(page: Page): Promise<void> {
	await page.getByRole('button', { name: CHROME.chat }).click();
	await expect(page.getByRole('textbox', { name: 'Message Mastro' })).toBeVisible();
}

/** The gallery is up and interactive. Its placeholder differs per breakpoint
 *  (`Search slides…` vs `Search 61 slides — …`), so the locator covers both. */
function addSlideReady(page: Page): Promise<void> {
	return page.getByPlaceholder(/Search slides|Search \d+ slides/).waitFor();
}

/**
 * Open the add-slide gallery (`SlidePicker`) through the visible "New slide" door, and wait for it
 * to be usable. On a phone the round door is in both panes, so no pane switch is needed; `compact`
 * is accepted so call sites read the same at every width, and changes nothing.
 */
/** The Studio's Undo: in the editor's edit bar on desktop and tablet, in the header on a phone (one of the two is ever on
 *  screen). Not the pill's: Undo / Redo left each slide's pill for the deck's own controls (2026-11-15-compose-layout-button.md). */
export function studioUndo(page: Page): Locator {
	return page.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).first();
}

/** The Studio's Redo, beside `studioUndo`. */
export function studioRedo(page: Page): Locator {
	return page.getByRole('button', { name: 'Redo', exact: true }).filter({ visible: true }).first();
}

export async function openAddSlide(page: Page, _compact = false, side: 'before' | 'after' = 'after'): Promise<void> {
	await page.getByRole('button', { name: CHROME.addSlide, exact: true }).filter({ visible: true }).first().click();
	await chooseSide(page, side);
	await addSlideReady(page);
}

/**
 * Pick a family in the add-slide gallery, wherever its pill is: in the one-row strip, or folded into
 * the "More ▾" menu when the row runs out of room (a phone folds most of them, 2026-11-23). A spec
 * that clicked only the visible pill skipped the folded ones without saying so.
 */
export async function chooseGalleryFamily(page: Page, family: string): Promise<void> {
	const tabs = page.getByRole('tablist', { name: 'Slide categories' }).filter({ visible: true });
	const pill = tabs.getByRole('tab', { name: family, exact: true });
	if (await pill.count()) {
		await pill.click();
		return;
	}
	await page.getByRole('button', { name: /^More slide categories$|^Slide categories: .*, more$/ }).filter({ visible: true }).click();
	await page.getByRole('menuitemradio', { name: family, exact: true }).click();
}

/** New slide splits in place into Before | After (2026-10-27-slide-structure-strip.md §5); the gallery opens on the choice. */
async function chooseSide(page: Page, side: 'before' | 'after'): Promise<void> {
	await page.getByRole('button', { name: `New slide ${side}`, exact: true }).filter({ visible: true }).first().click();
}

/** Open the gallery from the PREVIEW pane's door specifically: the strip's, or a phone's round door there. */
export async function openAddSlideFromStrip(page: Page, side: 'before' | 'after' = 'after'): Promise<void> {
	await page.locator('#studio-pane-preview').getByRole('button', { name: CHROME.addSlide, exact: true }).filter({ visible: true }).first().click();
	await chooseSide(page, side);
	await addSlideReady(page);
}

/** Open the Lenses (reader-views) panel — a first-class launcher peer of Mastro. */
export async function openLenses(page: Page): Promise<void> {
	await page.getByRole('button', { name: CHROME.lenses }).click();
	await expect(page.getByRole('button', { name: /Add a reader view/ })).toBeVisible();
}

/** Turn workspace reader views OFF before the app loads, so a spec starts from the deck's own views alone (the
 *  inherited-starters behavior has its own spec, lenses-inherited.spec.ts). Call before `gotoStudio`. */
export async function withoutWorkspaceLenses(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.localStorage.setItem('feybon-studio-settings', JSON.stringify({ lensDefaults: false }));
	});
}

/**
 * The active deck's version-history checkpoint labels (newest first), read from IndexedDB
 * (`checkpoint-store.ts`). Poll this: checkpoint writes are asynchronous. Like
 * `persistedSource`, it assumes one deck holds checkpoints, which is sound while a test edits
 * only the active deck; a deck-switching test would need the deck id.
 */
export function checkpointLabels(page: Page): Promise<string[]> {
	return page.evaluate(
		() =>
			new Promise<string[]>((resolve) => {
				const req = indexedDB.open('feybon-studio-versions');
				req.onerror = () => resolve([]);
				req.onsuccess = () => {
					const db = req.result;
					if (!db.objectStoreNames.contains('checkpoints')) {
						db.close();
						resolve([]);
						return;
					}
					const all = db.transaction('checkpoints').objectStore('checkpoints').getAll();
					all.onsuccess = () => {
						db.close();
						const recs = (all.result as { ts: number; label?: string }[]).sort((a, b) => b.ts - a.ts);
						resolve(recs.map((r) => r.label ?? ''));
					};
					all.onerror = () => resolve([]);
				};
			}),
	);
}

/** Click Present and return its dialog once it is open. */
export async function enterPresent(page: Page): Promise<Locator> {
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Present' });
	await expect(dialog).toBeVisible();
	return dialog;
}

/**
 * Open Present on `source` with the Guide switched on, and return the Present dialog once the
 * Guide's cursor is on the stage. The shared start of every spec that drives the Guide in Present.
 */
export async function openPresentWithGuide(page: Page, source: string): Promise<Locator> {
	await gotoStudio(page);
	await setEditorContent(page, source);
	const dialog = await enterPresent(page);
	await dialog.getByRole('button', { name: /^Highlight (on|off)/ }).click();
	await expect(page.locator('.vetrina-cursor')).toHaveCount(1);
	return dialog;
}

/** `browserExitWatch`: when the browser dies mid-test, the test's report names its exit code and signal (browser-exit.ts). */
export const test = base.extend<{ browserExitWatch: undefined }>({
	browserExitWatch: [async ({ browser }, use, testInfo) => watchThroughTest(browser, testInfo, () => use(undefined)), { auto: true }],
});
export { expect };

// ACCEPT THE MENU THE WAY CODEMIRROR WILL TAKE IT. `acceptCompletion` returns false, and leaves the key to
// the next binding, in two windows: within `interactionDelay` (75 ms, CodeMirror's default, which the Studio
// keeps) of the menu first opening, and while a source is still pending (the menu then carries
// `cm-tooltip-autocomplete-disabled` but keeps its options and its `aria-selected`). The Enter then reaches
// the Markdown keymap, which continues the list: `- te` became `- te` plus a new `- ` line, the failure four
// unrelated PRs hit (followups.d/2649-p3), and progress-rail-controls.spec.ts hit it again. It happened
// whenever the assertions before the Enter all passed on their first poll, which is a matter of when the
// menu happened to appear. So the helper records
// when the menu opened, from the page, and polls until it is older than the delay and enabled.
export const CM_INTERACTION_DELAY_MS = 75;

export async function watchMenuOpen(page: Page) {
	await page.evaluate(() => {
		const w = window as unknown as { __cmMenuAt?: number };
		w.__cmMenuAt = document.querySelector('.cm-tooltip-autocomplete') ? Date.now() : undefined;
		new MutationObserver(() => {
			const open = !!document.querySelector('.cm-tooltip-autocomplete');
			if (open && w.__cmMenuAt === undefined) w.__cmMenuAt = Date.now();
			if (!open) w.__cmMenuAt = undefined;
		}).observe(document.body, { childList: true, subtree: true });
	});
}

export async function acceptCompletion(page: Page) {
	await expect(page.locator('.cm-tooltip-autocomplete')).not.toHaveClass(/cm-tooltip-autocomplete-disabled/);
	await expect
		.poll(() => page.evaluate(() => Date.now() - ((window as unknown as { __cmMenuAt?: number }).__cmMenuAt ?? Date.now())))
		.toBeGreaterThan(CM_INTERACTION_DELAY_MS + 25);
	await page.keyboard.press('Enter');
}

/** The header deck-switcher button (shows "<title><n pages…>"; a phone's drops the count from its name): New deck,
 *  Rename and the deck list live in its menu. Find it here, never by its name: the count's wording changes. */
export function deckSwitcher(page: Page) {
	return page.locator('header [data-demo="deck-switcher"]').filter({ visible: true }).first();
}

// Where each focus happens: inside one of the tap's own events (from its capture on window to its bubble on window,
// the span a handler's synchronous focus falls in) or after. Playwright sends a tap as separate pointer, mouse and
// click events with work in between, so "where is the focus when click bubbles" catches a later focus too.
export async function recordFocus(page: Page): Promise<void> {
	await page.evaluate(() => {
		const w = window as unknown as { __during?: string | null; __focus?: string[] };
		w.__during = null;
		w.__focus = [];
		for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchend', 'click']) {
			window.addEventListener(type, () => { w.__during = type; }, true);
			window.addEventListener(type, () => { w.__during = null; });
		}
		document.addEventListener('focusin', (e) => {
			const t = e.target as HTMLElement;
			w.__focus?.push(`${t.closest('#studio-pane-editor .ProseMirror') ? 'compose' : t.tagName.toLowerCase()}@${w.__during ?? 'later'}`);
		}, true);
	});
}
export const clearFocusLog = (page: Page) => page.evaluate(() => { (window as unknown as { __focus: string[] }).__focus.length = 0; });
/** Compose's line took the focus inside the New deck tap, and nothing took it away afterwards. */
export async function expectComposeFocusedInTap(page: Page): Promise<void> {
	const focus = await page.evaluate(() => (window as unknown as { __focus: string[] }).__focus);
	expect(focus.find((f) => f.startsWith('compose@')), `where Compose's line first took the focus (every focus: ${focus.join(', ')})`).toMatch(/^compose@(pointerup|mouseup|touchend|click)$/);
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#studio-pane-editor .ProseMirror')), { message: 'something took the focus from Compose after the tap' }).toBe(true);
}

/** Tap New deck in the deck menu, on a phone: the tap itself puts the focus in Compose's line. */
export async function tapNewDeck(page: Page): Promise<void> {
	await recordFocus(page);
	await deckSwitcher(page).click();
	await clearFocusLog(page);
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toBeVisible({ timeout: 45_000 });
	await expectComposeFocusedInTap(page);
}

/**
 * A press on `field` that straddles the end of a closing popover: the button goes down while `panel` is still fading and
 * comes up after it has left the page. `close` closes the panel. The fade is held for seconds, so the order never depends
 * on the machine. Then types `text`, and nothing else touches the page.
 */
export async function pressAcrossPopoverClose(page: Page, panel: Locator, close: () => Promise<void>, field: Locator, text: string): Promise<void> {
	await page.addStyleTag({ content: '[data-slot="popover-content"][data-state="closed"] { animation-duration: 3s !important; }' });
	await close();
	await expect(panel).toHaveAttribute('data-state', 'closed');
	// A point of the field the panel does not cover.
	const at = await field.evaluate((el) => {
		const r = el.getBoundingClientRect();
		for (let y = r.bottom - 8; y > r.top; y -= 12) for (let x = r.left + 12; x < r.right; x += 24) if (el.contains(document.elementFromPoint(x, y))) return { x, y };
		return null;
	});
	if (!at) throw new Error('the closing panel covers the whole field');
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await expect(field).toBeFocused();
	await expect(panel).toHaveCount(0, { timeout: 15_000 });
	// Radix hands focus back a tick after the panel has gone.
	await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
	await page.mouse.up();
	await page.keyboard.type(text);
}

/** A popover lies under the panel it opened: its plane is read on the wrapper Radix places it with. */
export async function expectUnder(popover: Locator, panel: Locator): Promise<void> {
	const plane = (el: Element) => Number(getComputedStyle(el).zIndex);
	await expect(panel).toBeVisible();
	const top = await panel.evaluate(plane);
	expect(top).toBeGreaterThan(0);
	await expect.poll(() => popover.locator('xpath=..').evaluate(plane)).toBeLessThan(top);
}
