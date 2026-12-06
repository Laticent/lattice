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
		// The newcomer's first deck (DECKS[0] → the first-run default). It is itself a
		// board-grade deck ABOUT Lattice: brief, one distinct component per slide, so a
		// first-time author learns the system by reading a beautiful deck, then edits it
		// or starts their own. Design: engineering/decisions/2026-06-30-studio-newcomer-onboarding.md.
		id: 'welcome',
		// A deck is named by its first heading (studio-store.titleFromSource), so this
		// declared title must BE that heading — it is only the seed/fallback for the
		// index, and a drift test (studio-store.test.ts) fails if the two ever disagree.
		title: 'Markdown for the boardroom',
		slides: [
			// The front matter is part of the pitch: a finish behind every slide and a framed cover,
			// set once for the whole deck. It opens the first slide, so deckSource starts with it.
			`---\nfinish: nimbus\ncover-layout: frame\n---\n\n<!-- @meta{title} -->\n\n# Markdown for the boardroom\n\n\`Lattice · A guided tour\`\n\nWrite plain text. Ship a deck with the taste built in.`,
			// The demo: the fenced source on the left is the chart on the right, line for line, and
			// the numbers are the live catalog's components per family (Lists is `inventory`,
			// Compare is `comparison`, Text is `statement`). welcome-deck-counts.test.js holds them
			// to the manifests, so a new component fails that test until both copies here move.
			`<!-- @meta{columns, class=ratio-40-60} -->\n\n\`The whole idea\`\n\n## This chart is seven lines of Markdown.\n\n### You write\n\n\`\`\`markdown\n<!-- @meta{bar} -->\n\n- Charts \`28\`\n- Lists \`12\`\n- Compare \`8\`\n- Legal \`6\`\n- Text \`5\`\n- Nine others \`21\`\n\`\`\`\n\n<!-- @meta{pane=bar} -->\n\n### Lattice draws\n\n- Charts \`28\`\n- Lists \`12\`\n- Compare \`8\`\n- Legal \`6\`\n- Text \`5\`\n- Nine others \`21\``,
			// The component count is checked against the live manifest catalog by
			// `test/unit/playground/welcome-deck-counts.test.js`: it once read 53 while the engine
			// shipped 61, and the landing page points visitors straight at this deck, so a stale
			// number here is a stale number on the conversion path. If that test fails, update
			// the number here; don't relax the test.
			`<!-- @meta{split-panel, class=metric} -->\n\n\`What's in the box\`\n\n## 80 <em>components</em>\n\n- 28 chart kinds\n  - Bar to waterfall, drawn from the numbers you type.\n- 14 themes\n  - Light and dark, each checked for contrast.\n- 4 export formats\n  - PDF, PowerPoint, HTML and PNG, from one file.`,
			`<!-- @meta{list-steps} -->\n\n## Four moves from a blank page to the boardroom.\n\n1. Write\n   - Plain Markdown: headings, lists, tables, math. Any editor works, this one included.\n2. Choose a layout\n   - One line names it. Change the name and the same words take a new shape.\n3. Restyle\n   - Pick a theme and every slide follows, light or dark. Your words stay put.\n4. Ship\n   - Present from here, export to PDF or PowerPoint, or send a Present link.\n\n> Nothing on these slides was placed by hand.`,
			`<!-- @meta{table, class=table-fill} -->\n\n\`Why Lattice\`\n\n## A slide editor leaves the design to you. Lattice builds it in.\n\n| | Slide editor | Lattice |\n| --- | --- | --- |\n| Layout | You place every box | You write; the engine composes |\n| Charts | Pasted as pictures | Drawn from your numbers |\n| Restyle | Touch every slide | Change one theme |\n| Consistency | Whoever edited last | The design system holds |\n| Sharing | Email a file around | Send a link that presents anywhere |`,
			`<!-- @meta{closing} -->\n\n## Now make it yours.\n\n\`Your move\`\n\nEdit any slide, or open Q3 Board Review for a real one.`,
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
