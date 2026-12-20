// Demo decks for the Studio prototype. Plain Markdown using shipped Lattice
// component classes — the Compose preview renders these LIVE through the engine
// (DeckPreview), so they must be valid deck source authored to each component's
// contract (lib/components/<bucket>/<name>/<name>.docs.md). Every slide is a real
// board-grade component — no bare Markdown — so navigating the deck reads like a
// finished boardroom pack, not notes.

export type StudioDeck = {
	id: string;
	title: string;
	/** Per-slide source; joined with `\n\n---\n\n` for the engine. */
	slides: string[];
};

export const DECKS: StudioDeck[] = [
	{
		// The newcomer's first deck (DECKS[0] → the first-run default). It is about Lattice,
		// told the home page's way: the presenter's story with Lattice beside them, outcome and
		// craft first, the plain-text source a supporting detail
		// (engineering/decisions/2026-12-04-home-story-plan.md §3, §4 and §7). One distinct
		// layout per slide, so a first-time author learns the system by reading it.
		// Onboarding design: engineering/decisions/2026-06-30-studio-newcomer-onboarding.md.
		id: 'welcome',
		// A deck is named by its first heading (studio-store.titleFromSource), so this
		// declared title must BE that heading — it is only the seed/fallback for the
		// index, and a drift test (studio-store.test.ts) fails if the two ever disagree.
		// The cover line is the owner's (home-story plan, decision 3): the home page's own
		// headline, picked for this cover on 2026-12-06 so the Studio and the site open alike.
		title: 'You tell the story. The room gets it.',
		slides: [
			// The front matter is part of the pitch, set once for the whole deck: a finish behind
			// every slide, framed covers, and `venue: huddle`, which steps every type role up one
			// rung of the venue ladder (engineering/typography.md § Venue) so labels and captions
			// read at showcase size. It opens the first slide, so deckSource starts with it.
			//
			// THE BACKDROP RULE the three original sample decks share (base.registers.docs.md § Restraining a
			// finish), found by rendering every finish with every mask: a WASH finish (soft blooms,
			// no lines: nimbus) runs `open` behind everything, because nothing in it competes with
			// type or a chart. A PATTERN finish (ruled lines, a grid, dots: ledger, atrium) runs
			// `clear`, so a chart's gridlines are the only lines in its plot, with `backdrop-open`
			// on the two covers and a corner spotlight only on a slide whose content is small and
			// centered (a big number): on a chart slide the spotlight window reaches the axes.
			`---\nfinish: nimbus\ncover-layout: frame\nvenue: huddle\nbackdrop: open\n---\n\n<!-- @meta{title} -->\n\n# You tell the story. The room gets it.\n\n\`Lattice · Welcome\`\n\nLattice is beside you for the part that used to take the night.`,
			`<!-- @meta{list-steps} -->\n\n## Spend the evening on the argument, not the slides.\n\n1. Write what you mean\n   - Plain text, like a memo. Every slide is drawn while you type.\n2. Pick the slide's job\n   - Compare, prove or decide. The layout follows, and your words stay put.\n3. Walk in\n   - Present from here, or send PDF, PowerPoint or a link. One deck, any room.\n\n> Nothing on these slides was placed by hand.`,
			// The demo: the fenced source on the left is the chart on the right, line for line, and
			// the numbers are the live catalog's components per family (Lists is `inventory`,
			// Compare is `comparison`, Text is `statement`). welcome-deck-counts.test.js holds them
			// to the manifests, so a new component fails that test until both copies here move.
			`<!-- @meta{columns, class=ratio-40-60} -->\n\n\`Real data: layouts per family\`\n\n## Type the numbers. The room sees the chart.\n\n### You write\n\n\`\`\`markdown\n<!-- @meta{bar} -->\n\n- Charts \`28\`\n- Lists \`12\`\n- Compare \`8\`\n- Legal \`6\`\n- Text \`5\`\n- Nine others \`21\`\n\`\`\`\n\n<!-- @meta{pane=bar} -->\n\n### The room sees\n\n- Charts \`28\`\n- Lists \`12\`\n- Compare \`8\`\n- Legal \`6\`\n- Text \`5\`\n- Nine others \`21\``,
			`<!-- @meta{split-panel} -->\n\n\`Checked for the room\`\n\n## Too full? You know first.\n\nLattice checks every slide for the room before the room sees it.\n\n- Too full for the screen\n  - Flagged as you write, before you present.\n- Hard to read\n  - Every theme passes contrast checks, light and dark.\n- The back row\n  - Name the room and the type scales to reach it.`,
			// The layout and chart-kind counts are checked against the live manifest catalog by
			// `test/unit/playground/welcome-deck-counts.test.js`: the component count once read 53
			// while the engine shipped 61, and the landing page points visitors straight at this
			// deck, so a stale number here is a stale number on the conversion path. If that test
			// fails, update the number here; don't relax the test.
			`<!-- @meta{table, class=table-fill} -->\n\n\`Why Lattice\`\n\n## You start with the design done.\n\n| Task | Slide editor | Lattice |\n| --- | --- | --- |\n| Layout | You place every box | 80 layouts, charts included |\n| Charts | Pasted as pictures | 28 kinds, drawn from your numbers |\n| Restyle | Touch every slide | Change one theme |\n| Next quarter | Rebuild the deck | Change the numbers |\n| Sharing | Email a file around | Send a link that presents anywhere |`,
			// The closing has its own composition (a masthead rule and a next-steps list), so it
			// never mirrors the framed cover, and it ends on three things a new user can do now.
			`<!-- @meta{closing, class=index cover-masthead} -->\n\n## Where to start.\n\n\`Your turn\`\n\n- **Edit** — any slide in this deck; the design holds\n- **Read** — Q3 Board Review, a finished board pack\n- **Write** — a blank deck, for the room you have next`,
		],
	},
	{
		// A board pack for a fictional company (Alder Systems), so the Studio shows Lattice on a
		// real job: a KPI read, revenue against plan, an ARR bridge, a funnel, and one ask (the FY27 strategy deck is its plan). The
		// numbers reconcile: monthly revenue tracks ARR (Sep $4.0M ≈ $48.2M / 12), the bridge sums
		// from $43.1M to $48.2M, Q3 revenue is $11.7M against an $11.1M plan, and 61% of the
		// 4,200 trials do not activate in 14 days. Its own theme (ardesia) and finish show a deck that is not
		// the Studio default.
		id: 'q3-board',
		title: 'Q3 Board Review',
		slides: [
			`---\npalette: ardesia\nfinish: ledger\nvenue: huddle\nbackdrop: clear\n---\n\n<!-- @meta{title, class=backdrop-open} -->\n\n# Q3 Board Review\n\n\`Alder Systems · Board · October 2026\`\n\nAhead of plan on revenue. Behind on churn. One ask.`,
			// `attention` puts the off-plan metric in the hero tile in warn color: a kpi row's pill
			// color comes from its position, never its words, so the miss leads.
			`<!-- @meta{kpi, class=attention} -->\n\n\`Q3 2026 · against plan\`\n\n## Revenue ahead. Churn is the number to watch.\n\n1. 2.4%\n   - Quarterly logo churn\n   - target under 2.0% \`{At risk}\`\n2. $11.7M\n   - Revenue\n   - plan $11.1M · +5% \`{On plan}\`\n3. 118%\n   - Net revenue retention\n   - target 115% \`{On plan}\``,
			`<!-- @meta{line} -->\n\n\`Monthly revenue · $M\`\n\n## Revenue has beaten plan every month since March.\n\n- Jan\n  - Plan \`$3.2M\`\n  - Actual \`$3.1M\`\n- Feb\n  - Plan \`$3.2M\`\n  - Actual \`$3.2M\`\n- Mar\n  - Plan \`$3.2M\`\n  - Actual \`$3.3M\`\n- Apr\n  - Plan \`$3.3M\`\n  - Actual \`$3.4M\`\n- May\n  - Plan \`$3.4M\`\n  - Actual \`$3.5M\`\n- Jun\n  - Plan \`$3.5M\`\n  - Actual \`$3.6M\`\n- Jul\n  - Plan \`$3.6M\`\n  - Actual \`$3.8M\`\n- Aug\n  - Plan \`$3.7M\`\n  - Actual \`$3.9M\`\n- Sep\n  - Plan \`$3.8M\`\n  - Actual \`$4.0M\``,
			`<!-- @meta{waterfall, class=zoom} -->\n\n\`ARR bridge · Q2 to Q3\`\n\n## Expansion added more ARR than new customers did.\n\n- Q2 close \`$43.1M\`\n- New customers \`+$3.2M\`\n- Expansion \`+$3.6M\`\n- Contraction \`-$0.6M\`\n- Churn \`-$1.1M\`\n- Q3 close \`$48.2M\``,
			`<!-- @meta{funnel} -->\n\n\`Q3 trial cohort\`\n\n## Activation is where trials leak.\n\n- Trials started \`4,200\`\n- Activated in 14 days \`1,640\`\n- Converted to paid \`610\``,
			`<!-- @meta{decision} -->\n\n\`The ask\`\n\n## Approve $2.4M over FY27 to fix onboarding.\n\n- The leak\n  - 61% of trials don't activate in 14 days. Customers who skipped setup leave at three times the rate.\n- The plan\n  - Guided setup and two onboarding leads, piloting in Q1.\n- The payback\n  - Five more points of activation is about 78 more customers a quarter. Repaid in about six quarters.`,
			`<!-- @meta{closing, class=backdrop-open} -->\n\n## Invest behind activation. Churn follows.\n\n\`Next review · January 2027\``,
		],
	},
	{
		// The plan that follows the Q3 board ask, for the same fictional company: one metric
		// (activation, 39% today, the Q3 funnel's 1,640 of 4,200), the bets on a quadrant, what
		// stops to fund them alongside the Q3 ask's $2.4M, and a roadmap. Its own theme
		// (laguna) and finish (atrium) again show a deck that is not the Studio default.
		id: 'product-strategy',
		title: 'FY27 Product Strategy',
		slides: [
			`---\npalette: laguna\nfinish: atrium\nvenue: huddle\nbackdrop: clear\n---\n\n<!-- @meta{title, class=backdrop-open} -->\n\n# FY27 Product Strategy\n\n\`Alder Systems · Product · Plan for FY27\`\n\nFix activation first. Then grow from the customers we have.`,
			`<!-- @meta{big-number, class=backdrop-spot-tr} -->\n\n\`The one metric\`\n\n- 50%\n  - of trials activate within 14 days by December 2027, up from 39%.\n\nGuided setup brings five points. Templates and import bring six.`,
			// Groups map to quadrants in order (top-left, top-right, bottom-left, bottom-right);
			// each point's {effort, lift} must fall in its group's quadrant around the 5/5 split.
			`<!-- @meta{quadrant} -->\n\n\`[{Effort, 0..10, 5}, {Activation lift, 0..10, 5}]\`\n\n## Two big builds and two quick wins clear the bar.\n\n- Quick wins\n  - Starter templates \`{3, 7}\`\n  - In-app checklist \`{2, 6}\`\n- Build now\n  - Guided setup \`{6, 9}\`\n  - Data import wizard \`{7, 8}\`\n- Fill-ins\n  - Welcome email series \`{1, 3}\`\n- Not this year\n  - Mobile editor \`{8, 3}\`\n  - Custom branding \`{6, 2}\``,
			`<!-- @meta{verdict-grid} -->\n\n## We stop two things to fund activation.\n\n- On-prem edition\n  - [!] Activation\n  - [-] Revenue\n  - [!] Low cost\n  - Stop: six customers, and a full team to maintain.\n- Custom report builder\n  - [!] Activation\n  - [-] Revenue\n  - [!] Low cost\n  - Stop: 4% of accounts use it.\n- Guided setup\n  - [x] Activation\n  - [x] Revenue\n  - [-] Low cost\n  - Funded: $2.4M plus two freed teams.`,
			`<!-- @meta{roadmap} -->\n\n## Guided setup reaches every new trial by June.\n\n| Workstream | Q1 \`{Jan–Mar}\` | Q2 \`{Apr–Jun}\` | Q3 \`{Jul–Sep}\` | Q4 \`{Oct–Dec}\` |\n| --- | --- | --- | --- | --- |\n| Guided setup | [ ] Pilot with checklist | [ ] Every new trial | [ ] Team setup | [ ] 50% activation |\n| Starter templates | [ ] Ten templates | [ ] Thirty, by industry | [ ] Team library | [ ] Most trials start from one |\n| Data import | [ ] Design | [ ] Spreadsheets | [ ] Live sources | [ ] Half of new accounts |`,
			`<!-- @meta{closing, class=backdrop-open} -->\n\n## Activation first. Then growth.\n\n\`Next checkpoint · April 2027\``,
		],
	},
	{
		// A guided tour of the Studio for a first-time author: seven stops with real screenshots
		// (open, write, add, style, check, present, share), then the keyboard shortcuts as the `?`
		// list has them, for Mac and for Windows and Linux. The owner's design (2026-12-09): a Studio
		// walkthrough with real images that ends on the shortcuts, in cuoio, and designed, so it
		// varies the image compositions (collage, full-bleed with a band card, split, mirror,
		// columns) and the card treatments. The screenshots live beside the example deck
		// (examples/media/getting-started/) and sync-portal stages them at /studio-samples/. The
		// slides are examples/getting-started.md with that one path changed, and decks.test.ts
		// fails if the two drift, so edit the example and copy it here.
		id: 'getting-started',
		title: 'Your first deck, in the Studio.',
		slides: [
			`---\npalette: cuoio\nfinish: gallery\ncover-layout: poster\nvenue: huddle\npagination: true\nprofile: teaching\nheader: "Getting started · Lattice Studio"\n---\n\n<!-- @meta{title} -->\n\n# Your first deck, in the Studio.\n\n\`Getting started\`\n\nA walk through the Studio, from the first open to a shared deck, and the keys that make it quick.`,
			`<!-- @meta{collage} -->\n\n\`The tour\`\n\n## Seven stops take you from a blank page to the room.\n\nOpen, write, add, style, check, present, share. Every picture in this deck is the real Studio.\n\n- ![The layout menu open on a slide](/studio-samples/getting-started/layout-menu.jpg) \`hero\`\n- ![The palette menu](/studio-samples/getting-started/palette-menu.jpg)\n- ![The Coach panel](/studio-samples/getting-started/coach-panel.jpg)\n- ![The Share sheet](/studio-samples/getting-started/share-sheet.jpg)\n- ![The keyboard shortcuts list](/studio-samples/getting-started/keys-dialog.jpg)`,
			`<!-- @meta{image, class=full-bleed image-card-bottom image-card-band} -->\n\n\`Step 1 · Open\`\n\n## A deck is waiting the moment you open the Studio.\n\nNo Lattice account and nothing to install. The editor sits on the left, the live slide on the right.\n\n![The Studio on first open: the editor beside the live preview of the Welcome deck](/studio-samples/getting-started/write.jpg)\n\n\`@callout{[{The editor, x=1-45.5, y=12-60}, {The live slide, x=47-99, y=25-77}]}\``,
			`<!-- @meta{image, class=split} -->\n\n\`Step 2 · Write\`\n\n## Each slide's layout is one click away.\n\nClick the layout name above a slide. Its looks and the layouts that fit the same words open in place, and your text stays put.\n\n![The layout menu open on a list-steps slide, with its looks and alternative layouts](/studio-samples/getting-started/layout-menu.jpg)\n\n\`@callout{[{The layout name, x=34.7-66.9, y=4.4-10.3}, {Its looks, x=3-90, y=33.3-75.5, snap}]}\``,
			`<!-- @meta{image, class=full-bleed image-card-bottom-right image-card-sm} -->\n\n\`Step 3 · Add\`\n\n## New slide opens every layout, grouped by its job.\n\nSearch by name or by what you want to say. The slide lands after the one you are on.\n\n![The New slide gallery: a search field, the job filters, and a picture of each layout](/studio-samples/getting-started/newslide.jpg)\n\n\`@callout{[{Search, x=15-85, y=13.3-19.9, snap}, {Its jobs, x=15.5-63, y=20-25, snap}]}\``,
			`<!-- @meta{image, class=mirror} -->\n\n\`Step 4 · Style\`\n\n## The palette button restyles every slide at once.\n\nFourteen palettes, four more tuned for color-blind viewers, and the moon beside it for dark mode.\n\n![The palette menu open over the deck, listing the curated, accessible and other palettes](/studio-samples/getting-started/palette-menu.jpg)\n\n\`@callout{[{"Palette, dark mode", x=71-96, y=1.5-13, snap}, {Color-blind safe, x=3-84, y=62-100, snap}]}\``,
			`<!-- @meta{columns, class=ratio-45-55 no-spine} -->\n\n\`Step 5 · Check\`\n\n## You see a too-full slide before the room does.\n\n<!-- @meta{pane=content, title=The Coach panel} -->\n\n![The Coach panel in the Craft view, with the deck's craft and style grades](/studio-samples/getting-started/coach-panel.jpg)\n\n<!-- @meta{pane=cards-stack, title=What the Coach flags} -->\n\n- The Coach\n  - Grades the deck and lists every finding with its fix.\n- A red ring\n  - Marks a slide that runs over, in the preview.\n- Fix all\n  - Applies every mechanical fix in one step.`,
			`<!-- @meta{image, class=gallery} -->\n\n\`Step 6 · Present\`\n\n## Present plays the deck from the same tab.\n\nThe arrows move. F fills the screen, and S opens the Stage, the window the room watches.\n\n![Present mode showing the Welcome deck's cover, with its controls along the bottom](/studio-samples/getting-started/present.jpg)\n\n\`@callout{[{Fullscreen and Stage, x=3.95-18.4, y=0.55-6.4}]}\``,
			`<!-- @meta{image, class=full-bleed image-card-bottom-left image-card-sm} -->\n\n\`Step 7 · Share\`\n\n## Share hands the deck off in the format they open.\n\nA present link, PDF, PowerPoint, a webpage or images. Or a live link, to edit it together.\n\n![The Share sheet: collaborate live, then present link, PDF, PowerPoint and more](/studio-samples/getting-started/share.jpg)\n\n\`@callout{[{Edit it together, x=73-99.5, y=12-20.6, snap}, {"Present link, PDF and more", x=73-99.5, y=26-91.5, snap}]}\``,
			`<!-- @meta{split-panel} -->\n\n\`Keyboard shortcuts\`\n\n## Press ? anywhere for the full list.\n\nOutside a text field, the question mark opens it. The next three slides carry the same keys.\n\n- Everywhere\n  - Search, undo and redo, from any panel.\n- Present\n  - Move, fill the screen, and open the Stage.\n- Slide strip\n  - Add, duplicate and reorder slides.`,
			`<!-- @meta{table} -->\n\n\`Keyboard shortcuts · Everywhere\`\n\n## Six keys work anywhere in the Studio.\n\n| Does | Mac | Windows and Linux |\n| --- | --- | --- |\n| Search and run a command | Cmd+K | Ctrl+K |\n| Undo, from anywhere | Cmd+Z | Ctrl+Z |\n| Redo | Shift+Cmd+Z | Ctrl+Shift+Z |\n| Quiet the screen to Write | Cmd+. | Ctrl+. |\n| Show suggestions in the editor | Option+Esc | Ctrl+Space |\n| The shortcuts list | ? | ? |`,
			`<!-- @meta{cards-grid, class=four} -->\n\n\`Keyboard shortcuts · Present\`\n\n## Present runs on nine keys.\n\n- Move \`{Right · Left · Space}\`\n  - Next or previous slide. Page Down and Page Up work too.\n- Jump \`{Home · End}\`\n  - The first or the last slide.\n- View \`{F · G}\`\n  - F fills the screen; G shows every slide at once.\n- Hand off \`{S · Esc}\`\n  - S opens the Stage for the room; Esc leaves.`,
			`<!-- @meta{table} -->\n\n\`Keyboard shortcuts · Slide strip\`\n\n## The slide strip has its own keys for order.\n\n| Does | Mac | Windows and Linux |\n| --- | --- | --- |\n| New slide after | Cmd+Return | Ctrl+Enter |\n| New slide before | Shift+Cmd+Return | Ctrl+Shift+Enter |\n| Duplicate | Cmd+D | Ctrl+D |\n| Move left or right | Shift+Cmd+Left, Right | Ctrl+Shift+Left, Right |\n| Delete | Delete | Delete |\n| Open the slide menu | Shift+F10 | Shift+F10 |\n\n— Tab to a slide in the strip first; the arrows then move between slides.`,
			`<!-- @meta{closing, class=qr} -->\n\n## Open the Studio and write your first slide.\n\n- https://lattice.style/studio/\n- Scan to open the Studio \`caption\``,
		],
	},
];

/** The full engine source for a deck (slides joined with separators). */
export function deckSource(deck: StudioDeck): string {
	return deck.slides.join('\n\n---\n\n');
}

/** A safe `.md` filename from a deck title — slugified, never empty. */
export function deckFilename(title: string): string {
	const slug = String(title ?? '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return `${slug || 'deck'}.md`;
}
