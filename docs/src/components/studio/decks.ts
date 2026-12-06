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
			`---\nfinish: nimbus\ncover-layout: frame\nvenue: huddle\n---\n\n<!-- @meta{title} -->\n\n# You tell the story. The room gets it.\n\n\`Lattice · Welcome\`\n\nLattice is beside you for the part that used to take the night.`,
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
			`<!-- @meta{table, class=table-fill} -->\n\n\`Why Lattice\`\n\n## You start with the design done.\n\n| | Slide editor | Lattice |\n| --- | --- | --- |\n| Layout | You place every box | 80 layouts, charts included |\n| Charts | Pasted as pictures | 28 kinds, drawn from your numbers |\n| Restyle | Touch every slide | Change one theme |\n| Next quarter | Rebuild the deck | Change the numbers |\n| Sharing | Email a file around | Send a link that presents anywhere |`,
			// The closing has its own composition (a masthead rule and a next-steps list), so it
			// never mirrors the framed cover, and it ends on three things a new user can do now.
			`<!-- @meta{closing, class=index cover-masthead} -->\n\n## Where to start.\n\n\`Your turn\`\n\n- **Edit** — any slide in this deck; the design holds\n- **Read** — Q3 Board Review, a finished board pack\n- **Write** — a blank deck, for the room you have next`,
		],
	},
	{
		id: 'q3-board',
		title: 'Q3 Board Review',
		slides: [
			`<!-- @meta{title} -->\n\n# Q3 Board Review\n\n\`Board · Q3 2026\`\n\nSteady growth, disciplined spend.`,
			`<!-- @meta{agenda} -->\n\n## What this review covers.\n\n1. The quarter in four numbers\n2. What customers told us\n3. How the funnel converted\n4. Where we invest next`,
			`<!-- @meta{kpi} -->\n\n\`Financial · Q3 2026\`\n\n## The quarter in four numbers\n\n1. $4.2M\n   - Net revenue\n   - target $4.0M · +18% YoY \`On plan\` \`Board\`\n2. +18%\n   - YoY growth\n   - vs +12% last quarter \`On plan\` \`Investor\`\n3. 142\n   - New logos\n   - target 120 · +18% \`On plan\` \`Sales\`\n4. 1.4%\n   - Net churn\n   - target < 2% \`On plan\` \`Success\``,
			`<!-- @meta{quote} -->\n\n> Retention did the heavy lifting this quarter — the base expanded faster than we closed new logos.\n\n— Maya Chen, COO`,
			`<!-- @meta{stats} -->\n\n\`Funnel · Q3 2026\`\n\n## How the funnel converted, stage to stage.\n\n1. 38%\n   - Trial → activation\n2. 61%\n   - Activation → paid\n3. 124%\n   - Net revenue retention\n4. 11 mo\n   - CAC payback`,
			`<!-- @meta{closing} -->\n\n## Invest behind retention — it is the cheapest growth we have.\n\n\`Q4 plan follows\``,
		],
	},
	{
		id: 'product-strategy',
		title: 'FY26 Product Strategy',
		slides: [
			`<!-- @meta{title} -->\n\n# FY26 Product Strategy\n\n\`Product · FY26\`\n\nThree bets, one platform.`,
			`<!-- @meta{agenda} -->\n\n## The plan in four moves.\n\n1. Where the leverage is\n2. The three bets\n3. What we stop doing\n4. The one metric that matters`,
			`<!-- @meta{kpi} -->\n\n\`Leverage · FY26\`\n\n## Where the leverage is\n\n1. 3×\n   - Faster onboarding\n   - target 2× · +50% \`On plan\` \`Product\`\n2. 92%\n   - Gross margin\n   - +4pp YoY \`On plan\` \`Finance\`\n3. 11\n   - Net-new integrations\n   - target 8 · +38% \`On plan\` \`Platform\``,
			`<!-- @meta{cards-grid} -->\n\n## Three bets, one platform.\n\n- Compose\n  - Author once, present anywhere — Markdown in, boardroom out.\n- Reader\n  - Meet the audience where they are: deck, summary, or one-pager.\n- Studio\n  - One workspace; no tool-switching between edit, present, and theme.`,
			`<!-- @meta{closing} -->\n\n## One platform, three bets — shipped this year.\n\n\`Roadmap in the appendix\``,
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
