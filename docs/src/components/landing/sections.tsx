import { ArrowRight } from 'lucide-react';
import type * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AGENT_ENTRY } from '@/lib/discovery.mjs';
import { librariesNav } from '@/lib/nav.mjs';
import { slideFrameStyle } from '@/lib/slide-frame';
import { LiveFrame } from './LiveFrame';

// Static marketing sections — rendered to HTML server-side (NO client:
// directive → zero JS). They use the bridged shadcn token utilities (bg-card,
// text-foreground, text-muted-foreground, border, text-primary…), so a palette
// or light/dark switch on <html> re-themes them for free. The interactive bits
// (the hero's live slide, the restyle carousel, the journey slides) are separate
// React islands that DO hydrate.
//
// Copy contract: marketing surfaces say "layout"; reference docs say
// "component". Code-styled names (`big-number`) appear only where the copy
// shows what you TYPE; plain English ("a verdict grid") where prose names the
// idea. See engineering/decisions/2026-07-02-website-copy-positioning.md §7.2.

/** Mono eyebrow line above each section heading. */
export function Eyebrow({ children }: { children: React.ReactNode }) {
	return (
		<p className="m-0 font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-primary">{children}</p>
	);
}

/** Section header block (eyebrow + h2 + optional lead). */
export function SectionHead({
	eyebrow,
	title,
	children,
}: {
	eyebrow: string;
	title: React.ReactNode;
	children?: React.ReactNode;
}) {
	return (
		<div className="mb-10 max-w-[62ch]">
			<div className="mb-3">
				<Eyebrow>{eyebrow}</Eyebrow>
			</div>
			<h2 className="m-0 pb-3.5 font-[family-name:var(--font-display)] text-[clamp(28px,3.4vw,42px)] leading-[1.08] tracking-[-0.02em] text-[var(--text-heading)]">
				{title}
			</h2>
			{children && <p className="m-0 text-[17px] text-foreground">{children}</p>}
		</div>
	);
}

// ── "Say more with less" ────────────────────────────────────────────────────
// The communication thesis, in words, directly under the hero that SHOWS it: the
// memo-to-waterfall before/after moved up into the hero in the third scoring
// round, so this band states the idea and its three beats and does not repeat the
// demonstration. See engineering/decisions/2026-10-28-home-positioning-audit.md §5, §15.
// Under it, the SlideJobs island shows the vocabulary grouped by the job a slide does
// (compare, explain, quantify, sequence, teach, decide), one live slide at a time.
const SAY_MORE_BEATS: { lead: string; body: string }[] = [
	{
		lead: 'One idea per slide.',
		body: 'Each idea gets a layout built for it, and Lattice warns you when a slide runs long.',
	},
	{
		lead: 'Show it instead of saying it.',
		body: 'Choose a funnel, a timeline, a map, or a verdict grid, and your plain list is drawn as one. No drawing tool.',
	},
	{
		lead: 'Spend the hour on the argument.',
		body: 'The design is finished before you start, so the time goes into what you are saying.',
	},
];

export function SayMoreSection() {
	return (
		<div className="lx-ui grid grid-cols-1 items-start gap-x-[clamp(24px,3vw,44px)] gap-y-8 lg:grid-cols-[1fr_1.05fr]">
			<div className="min-w-0">
				<div className="mb-3">
					<Eyebrow>Say more with less</Eyebrow>
				</div>
				<h2 className="m-0 pb-3.5 font-[family-name:var(--font-display)] text-[clamp(28px,3.4vw,42px)] leading-[1.08] tracking-[-0.02em] text-[var(--text-heading)]">
					People decide in seconds. Give them a slide, not a paragraph.
				</h2>
				<p className="m-0 text-[17px] leading-[1.6] text-foreground">
					A deck has one job: to move what you know into the heads of the people who decide. A paragraph makes them hunt
					for the point; a slide built for one idea puts it in front of them.
				</p>
			</div>
			<dl className="m-0 flex min-w-0 flex-col gap-4 lg:pt-10">
				{SAY_MORE_BEATS.map((b) => (
					<div key={b.lead}>
						<dt className="text-[17px] font-semibold text-[var(--text-heading)]">{b.lead}</dt>
						<dd className="m-0 text-[15.5px] leading-[1.55] text-foreground">{b.body}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}

// ── "Who's in the room?" — pick your journey ───────────────────────────────
// The audience by the ROOM a deck is for, not the author's job title (positioning audit §6),
// as a chooser right under the hero (#3763: "let visitors pick their journey"; redesign note
// §4). Six rooms plus "I build with code", which sits apart because a developer is not the
// audience in the room.
//
// Zero JS: seven radios and seven panels, server-rendered; landing.css shows the panel whose
// radio is checked (`:has()`), and every panel shows, in order, where `:has()` is missing.
// A room panel names its room, who presents there and the outcome, holds the room's live slide
// (a `data-live-card` host that FieldCardsLive fills once the panel is shown), what to ask the
// Studio's chat there, and two doors. Every ask maps to a chat tool that ships
// (design/skills/studio.md §What the chat can do). The links go to the Studio, where the chat
// lives, not the Playground, which has none.
//
// Repeated parts use the plain classes in landing.css, not Tailwind strings, because seven
// panels repeat every utility and the home page's raw HTML has a hard ceiling
// (docs/route-budget.json).

type Room = {
	live: string;
	choice: string;
	/** The layout's plain name, for the frame's caption bar. */
	layoutName: string;
	room: string;
	who: string;
	outcome: string;
	body: React.ReactNode;
	ask: string;
	deck: { label: string; path: string };
};


const ROOMS: Room[] = [
	{
		live: 'boardroom',
		choice: 'Board and investors',
		layoutName: 'Verdict grid',
		room: 'The boardroom',
		who: 'Executives, finance, founders',
		outcome: 'The board reads the decision, not the decoration.',
		body: 'A verdict grid that scores the options, like this one; a decision slide that names the call; a waterfall that explains the change. Every page of the board pack matches.',
		ask: 'Turn this paragraph into the decision slide.',
		deck: { label: 'a full board update', path: 'corporate/board-update' },
	},
	{
		live: 'pitch',
		choice: 'Clients',
		layoutName: 'Funnel',
		room: 'The pitch',
		who: 'Sales and marketing teams',
		outcome: 'Every rep sends a deck that looks like the brand.',
		body: 'A funnel that shows where the pipeline leaks, like this one, plus layouts for pricing tiers, customer logos, and quotes. Any deck exports to PowerPoint with text you can edit.',
		ask: 'Tighten every slide to one idea.',
		deck: { label: 'a full sales deck', path: 'corporate/sales-deck' },
	},
	{
		live: 'briefing',
		choice: 'Public sector',
		layoutName: 'Policy recommendation',
		room: 'The briefing',
		who: 'Government and the public sector',
		outcome: 'Members see the recommendation and its evidence in one view.',
		body: 'A policy recommendation with its evidence cited, a regulatory update, a risk matrix. It runs offline on your own machine, and every layout meets WCAG AA contrast.',
		ask: 'Check every slide before the committee sees it.',
		deck: { label: 'a full policy briefing', path: 'government-public/policy-briefing' },
	},
	{
		live: 'lecture',
		choice: 'Students',
		layoutName: 'Math',
		room: 'The lecture hall',
		who: 'Faculty, researchers, students',
		outcome: 'Students follow the argument one step at a time.',
		body: 'Real math notation, plots, diagrams, and a glossary. Free and open source, so each lecture is yours to keep, share, and reuse next term.',
		ask: 'Split this proof into steps, one per slide.',
		deck: { label: 'a full lecture', path: 'academic/lecture' },
	},
	{
		live: 'mission',
		choice: 'Donors',
		layoutName: 'Stats',
		room: 'The mission',
		who: 'Nonprofits and foundations',
		outcome: 'Donors see what their gift did.',
		body: 'Impact numbers like these, plus layouts for a map of the places you serve and the people who do the work. It’s free, so the donor report looks professional without a design budget.',
		ask: 'Make these numbers a chart.',
		deck: { label: 'a full annual impact report', path: 'nonprofit/impact-annual-report' },
	},
	{
		live: 'review',
		choice: 'Specialists',
		layoutName: 'Gantt chart',
		room: 'The review',
		who: 'Engineers, lawyers, analysts, project leads',
		outcome: 'The team sees the plan, the risk, and the code on one page.',
		body: '', // filled in Journeys with the live layout count
		ask: 'Find every “Q3” and make it “Q4”.',
		deck: { label: 'a full project status review', path: 'general-team/project-status' },
	},
];

/** The expanded slide's title per room key, for FieldCardsLive (index.astro passes it in). */
export const ROOM_EXPAND_TITLES: Record<string, string> = Object.fromEntries(
	ROOMS.map((r) => [r.live, `${r.room} · ${r.layoutName}`]),
);

const CODE = 'code';

function JourneyLinks({ links }: { links: { href: string; label: string; external?: boolean }[] }) {
	return (
		<div className="room-links">
			{links.map((l) => (
				<a
					key={l.href}
					className="room-link"
					href={l.href}
					{...(l.external ? { target: '_blank', rel: 'noopener' } : {})}
				>
					{l.label} <ArrowRight aria-hidden="true" className="ico-arrow" />
				</a>
			))}
		</div>
	);
}

export function Journeys({
	url,
	layoutCount,
	outputExceptionVersion,
	codeHtml,
}: { url: (p: string) => string; layoutCount: number; outputExceptionVersion: string; codeHtml: string }) {
	const rooms = ROOMS.map((r) =>
		r.live === 'review'
			? {
					...r,
					body: `Project timelines, flowcharts, code changes, stacked legal clauses, and radar charts, each drawn the way its field expects. ${layoutCount} layouts in all.`,
				}
			: r,
	);
	return (
		<div className="journeys lx-ui">
			<fieldset className="journey-picker">
				<legend className="sr-only">Who’s in the room? Your choice changes the example below.</legend>
				{[...rooms.map((r) => ({ key: r.live, label: r.choice })), { key: CODE, label: 'I build with code' }].map(
					(c, i) => (
						<span key={c.key} className="journey-option" data-code={c.key === CODE ? '' : undefined}>
							<input
								type="radio"
								name="journey"
								id={`journey-${c.key}`}
								value={c.key}
								defaultChecked={i === 0}
								className="journey-input sr-only"
							/>
							<label htmlFor={`journey-${c.key}`} className="journey-choice">
								{c.label}
							</label>
						</span>
					),
				)}
			</fieldset>
			{rooms.map((r) => (
				<div key={r.live} className="journey-panel" data-journey={r.live}>
					<div className="journey-head">
						<h3 className="room-title">{r.room}</h3>
						<p className="room-who">{r.who}</p>
						<p className="journey-outcome">{r.outcome}</p>
					</div>
					{/* Live-preview host — filled by FieldCardsLive (data-live-card), which also
					    registers it for expanding. A slide frame (docs/src/lib/slide-frame.ts): it
					    never shapes the slide. */}
					<LiveFrame className="journey-slide" title={r.layoutName} meta="live" expandId={`room-${r.live}`}>
						<div
							className="live-host relative aspect-video overflow-hidden"
							data-slide-frame
							style={slideFrameStyle('tile')}
							data-live-card={r.live}
							role="img"
							aria-label={`A sample slide for ${r.room.toLowerCase()}`}
						/>
					</LiveFrame>
					<div className="journey-rest">
						<p className="journey-body">{r.body}</p>
						<div className="journey-ask">
							<p className="journey-ask-label">In the Studio, ask:</p>
							<p className="journey-ask-text">“{r.ask}”</p>
						</div>
						<JourneyLinks
							links={[
								{ href: `${url('studio/')}?new=1`, label: 'Start a deck in the Studio' },
								{ href: url(`examples/${r.deck.path.split('/').pop()}.pdf`), label: `See ${r.deck.label} (PDF)`, external: true },
							]}
						/>
					</div>
				</div>
			))}
			{/* The developer journey. It holds what the home page's main scroll no longer says
			    (#3763: no Markdown, no install talk): the protected line "A text file in, a polished
			    PDF out" (audit §9; it headed the hero until the owner's D1), the Markdown text
			    behind the hero's slide, the open formats and libraries, the licenses, and the agent
			    entry that the discovery gate requires on this page (home-agent-entry.mjs). */}
			<div className="journey-panel" data-journey={CODE}>
				<div className="journey-head">
					<h3 className="room-title">I build with code</h3>
					<p className="room-who">A text file in, a polished PDF out</p>
					<p className="journey-outcome">The same engine from the command line, your editor, or your own app.</p>
				</div>
				<div className="journey-slide journey-code">
					<p className="journey-ask-label">The text behind the slide at the top of this page</p>
					<pre>
						{/* Pre-highlighted server-side in index.astro; spans carry .ln-* classes. */}
						<code
							// biome-ignore lint/security/noDangerouslySetInnerHtml: source is escaped + highlighted server-side in index.astro.
							dangerouslySetInnerHTML={{ __html: codeHtml }}
						/>
					</pre>
				</div>
				<div className="journey-rest">
					<p className="journey-body">
						Write Markdown and render a PDF, PowerPoint, PNG or web page with one command, on your laptop or in CI. The
						deck format, the checks’ findings and narration timing are{' '}
						<a href={url('spec/lfm/')}>published specs</a> (CC-BY-4.0). The engine is{' '}
						<a href={url('libraries/')}>{librariesNav(url).length} framework-free libraries</a> under AGPL-3.0-only, and
						the <a href="https://github.com/Laticent/lattice/blob/main/LICENSE-EXCEPTIONS">Lattice Output Exception {outputExceptionVersion}</a>{' '}
						lets you share the decks you render on terms of your choice. Coming from Marp or Slidev? You keep Markdown
						and gain {layoutCount} named layouts and checks that know them.
					</p>
					<div className="journey-ask">
						<p className="journey-ask-label">Ask your own AI agent:</p>
						<p className="journey-ask-text">“Write a deck from this README.”</p>
					</div>
					<div className="room-links">
						<a className="room-link" href={url(AGENT_ENTRY.slice(1))} data-agent-entry="">
							Instructions for your agent <ArrowRight aria-hidden="true" className="ico-arrow" />
						</a>
						<a className="room-link" href={url('getting-started/')}>
							Get started with the command line <ArrowRight aria-hidden="true" className="ico-arrow" />
						</a>
						<a className="room-link" href={url('comparison/#vs-marp')}>
							The honest comparison <ArrowRight aria-hidden="true" className="ico-arrow" />
						</a>
					</div>
				</div>
			</div>
		</div>
	);
}

// ── Quality, in three layers ────────────────────────────────────────────────
// What keeps a deck on standard, told as three layers that each do a different job
// (owner's next-round brief, item 4), so no layer is credited with another's work:
//   PREVENTS — the type scale and the theme: no slide can pick its own size or color.
//   DETECTS  — the linter: an author can still break a rule, and it names which.
//   ASSESSES — the Studio's Deck read: Craft (Structure, Writing craft, Contract) and
//              Style (Brevity, Framing, Data, Pacing) against the deck's profile.
// Every name and count is the engine's, read at build time (engine-facts.ts) and pinned
// by engine-facts.test.ts: never an invented category like "Visual consistency: Passed".
// "Contract" is glossed in place because it is the Studio's own label, and the reader
// here owns how a company presents, not how a linter works. The VenueDemo island under
// these cards is the DETECTS layer at work on a real slide.
export function QualityLayers({
	typeSizes,
	craft,
	style,
	profiles,
}: { typeSizes: number; craft: string[]; style: string[]; profiles: string[] }) {
	// "A", "A and B", "A, B, and C": two items take no comma.
	const list = (xs: string[]) =>
		xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`;
	const layers: { step: string; title: string; body: React.ReactNode }[] = [
		{
			step: 'Prevents',
			title: 'The look cannot drift.',
			body: `Type comes in ${typeSizes} fixed sizes, and every color comes from your theme.`,
		},
		{
			step: 'Detects',
			title: 'Lattice flags a problem slide before anyone sees it.',
			body: 'It names the problem and the fix: a slide too full for the room, or a layout given the wrong content.',
		},
		{
			step: 'Assesses',
			title: 'The Studio scores how the deck reads.',
			body: `Craft covers ${list(craft)}. Contract asks whether each slide follows its layout’s rules. Style covers ${list(style)}, judged against the kind of deck it is (${list(profiles)}).`,
		},
	];
	return (
		// biome-ignore lint/a11y/noRedundantRoles: list-style:none makes WebKit drop the implicit list role — the explicit role restores the list for VoiceOver.
		<ol role="list" className="m-0 grid list-none grid-cols-1 gap-[18px] p-0 md:grid-cols-3">
			{layers.map((l) => (
				<li key={l.step} className="min-w-0">
					<Card className="h-full gap-0 py-0">
						<CardContent className="px-6 py-[22px]">
							<p className="m-0 mb-2 font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-primary">
								{l.step}
							</p>
							<h3 className="m-0 pb-2 font-[family-name:var(--font-body)] text-[18px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--text-heading)]">
								{l.title}
							</h3>
							<p className="m-0 text-[15px] leading-[1.55] text-foreground">{l.body}</p>
						</CardContent>
					</Card>
				</li>
			))}
		</ol>
	);
}

// ── The Studio section ──────────────────────────────────────────────────────
// Where the visitor sees how working in the Studio feels, right after they picked their room
// (redesign note §5). Three rows, never four: a phone pays for every row (owner pick, PR 2964
// D2). The Ask row is the page's one plain account of the AI: it drafts and fixes on the
// author's own account or an on-device model, Review mode (the default) holds each change for
// Apply, any change can be undone, and Lattice itself never picks a layout. That last line
// does the job the "Bring your own model" eyebrow did before it left with its section, bounded
// as the owner set it (2026-11-28, "copy 1": the same text and palette give the same design).
//
// These exports are ALL server-rendered, zero JS. `index.astro` owns the panel and the grid,
// and places `StudioCopy`, the `StudioPreview` island and `StudioActions` into it as siblings:
// a `client:` island passed as `children` to a server-rendered React component throws during
// SSR. See engineering/decisions/2026-07-30-landing-studio-promotion.md §3.2.
const STUDIO_ROWS: { label: string; body: React.ReactNode }[] = [
	{
		label: 'Write and check',
		// The checks are the ones the command line runs (coach-core.ts runs lintCore + reviewCore);
		// the editor underlines each finding where the fix goes.
		body: 'Write like a document, beside a live preview of the finished slide. Each issue is named and underlined where to fix it. Share a link and edit together, up to four people at once.',
	},
	{
		label: 'Ask',
		// Each verb is a chat tool that ships (design/skills/studio.md §What the chat can do):
		// edit_slides, replace_text, check_deck. Review is the default mode; Auto applies at once
		// and History undoes it, so the row says "undo", never "nothing changes without you".
		body: 'The chat drafts, tightens, finds and replaces, and checks, on your own AI account or a model on your device. In Review mode, the default, each change waits for your Apply, and any change can be undone. The AI suggests; Lattice designs: the same text and palette give the same design. Switch the AI off and nothing else changes.',
	},
	{
		label: 'Present and share',
		body: 'Your notes and the next slide on your screen, the deck on theirs, and a rehearsal plan. Export a PDF, a PowerPoint, or a single web page that works offline.',
	},
];

// The section's prose: eyebrow, headline, lead, and the three capability rows.
//
// Astro owns the panel and the grid around it (so the live preview can sit
// beside this as a SIBLING island — a `client:` island nested inside a
// server-rendered React component's children is not a shape Astro supports),
// exactly as the hero already splits HeroCopy / HeroPreview.
//
// The CTAs are deliberately NOT here — they are their own grid child
// (`StudioActions`) so that when the grid stacks below `lg`, the button lands
// directly under the preview rather than above it. The impulse to open the
// Studio peaks the moment the visitor has seen the slide; a scroll between the
// proof and the button spends that impulse.
export function StudioCopy() {
	return (
		<div className="lx-ui min-w-0">
			<div className="mb-3">
						{/* The same six words as nav.mjs's Studio `desc`, so a visitor who
						    opened the mobile menu and a visitor who scrolled learn one phrase. */}
						<Eyebrow>Write, review, present — in the browser</Eyebrow>
					</div>
					{/* Reader-facing, like every other H2 on this page ("Your field already
					    has a notation", "Change one line. Restyle the whole deck."). An
					    earlier draft read "The Studio puts the engine in a window." — the
					    only H2 whose subject AND object were both Lattice internals, and
					    "puts X in a window" is developer idiom for wrapping a library in a
					    GUI. The engine-subordination that answers "yet another web slide
					    app" is carried by the lead below, where it belongs. */}
					<h2 className="m-0 pb-3.5 font-[family-name:var(--font-display)] text-[clamp(28px,3.4vw,42px)] leading-[1.08] tracking-[-0.02em] text-[var(--text-heading)]">
						The same deck, without installing anything.
					</h2>
					{/* No "renderer" — the page already owns one word for this and it is
					    "engine"; a second name one line under the H2 reads as a second
					    thing. No second "command line" either (the Review row carries it).
					    And not "a deck library": the Studio's Library holds themes,
					    components and finishes — decks live in the workspace, so the old
					    wording named a real surface that holds something else. */}
					<p className="m-0 mb-6 max-w-[46ch] text-[17px] leading-[1.6] text-foreground">
						Write, check and present your deck in a browser tab, with the same engine that makes the PDF. Your decks are
						saved in this browser, and you can export a copy any time: no account, nothing to install.
					</p>

					{/* Three beats, in the plain voice of the hero lead.
					    Three rather than four: mobile pays for every row. */}
					<dl className="m-0 flex flex-col gap-3">
						{STUDIO_ROWS.map((r) => (
							<div key={r.label} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2.5">
								<dt className="flex-none text-[15px] font-semibold text-[var(--text-heading)] sm:w-[8.5rem]">
									{r.label}
								</dt>
								<dd className="m-0 text-[15px] leading-[1.5] text-foreground">{r.body}</dd>
							</div>
						))}
					</dl>

		</div>
	);
}

// The section's CTAs — its own grid child so the stacked (< lg) order puts the
// button immediately under the live preview. See StudioCopy's note.
export function StudioActions({ studioHref, newDeckHref }: { studioHref: string; newDeckHref: string }) {
	return (
		<div className="lx-ui flex flex-wrap items-center gap-x-5 gap-y-3">
			<Button asChild size="lg" className="max-sm:w-full">
				<a href={studioHref}>
					Open the Studio <ArrowRight aria-hidden="true" />
				</a>
			</Button>
			{/* py-2 inline-block keeps this tap target ≥44px on a phone. */}
			<a
				className="inline-block py-2 text-[14px] font-semibold text-primary hover:underline focus-visible:underline"
				href={newDeckHref}
			>
				{/* "a new deck", not "a blank deck": `?new=1` seeds a title slide
				    (studio-store `newDeckSource`), so "blank" promised something the
				    click does not deliver. */}
				Or start a new deck <ArrowRight aria-hidden="true" className="inline size-3.5" />
			</a>
		</div>
	);
}

// The section's trust footer, under the panel's rows and actions.
//
// It deliberately carries NO eyebrow and does not name the nav's `Preview`
// badge. An earlier draft opened with "Why the nav says Preview" and "The Studio
// is still growing" — which is the move the 2026-07-02 review already killed for
// the Marp disclaimer on getting-started: it answers a question no newcomer
// asked and plants a doubt they did not have, at headline weight. It also had no
// gate tying it to `nav.mjs`'s badge, so the day the badge is dropped the
// homepage would have quietly started lying. The payload below does all of the
// trust work with none of the doubt, and stays true whatever the nav says.
export function StudioTrust() {
	return (
		<div className="lx-ui mt-6 max-w-[62ch]">
			{/* "One click saves a copy" — the whole-workspace backup genuinely is one
			    click; an export is two (open Share, pick a format), so the earlier
			    "everything you write exports … in one click" overstated it. */}
			<p className="m-0 text-[15px] leading-[1.55] text-foreground">
				Every slide on this page was rendered by what ships today. Your work is yours: export any deck, or save a
				copy of everything you have written, in one click.
			</p>
		</div>
	);
}

// ── Waitlist form (Laticent desktop app) ─────────────────────────────────
// A plain HTML form that POSTs to Buttondown — no client JS. `target="_blank"`
// opens Buttondown's confirmation page in a new tab, so the landing page stays
// put. The hidden `embed=1` field is Buttondown's embeddable-form marker. The
// list lives at buttondown.com/latticestyle; endpoint per docs.buttondown.com.
export function WaitlistForm() {
	return (
		<form
			action="https://buttondown.com/api/emails/embed-subscribe/latticestyle"
			method="post"
			target="_blank"
			rel="noopener"
			className="mt-4 border-t border-border pt-4"
		>
			<p className="m-0 mb-2 text-[13.5px] text-foreground">
				Or get <span className="font-semibold text-[var(--text-heading)]">Laticent</span>, the desktop app, when it lands.
			</p>
			<div className="flex gap-2">
				<label htmlFor="bd-email" className="sr-only">
					Email address
				</label>
				<input
					id="bd-email"
					type="email"
					name="email"
					required
					autoComplete="email"
					placeholder="you@example.com"
					className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-[14px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
				/>
				<input type="hidden" name="embed" value="1" />
				<button
					type="submit"
					className="flex-none rounded-md bg-primary px-3.5 py-2 text-[13.5px] font-semibold shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
					style={{ color: 'var(--on-accent)' }}
				>
					Notify me
				</button>
			</div>
		</form>
	);
}

// ── Next-step cards ─────────────────────────────────────────────────────────
// Three doors (redesign note §6): the Studio, a finished deck, and the FAQ, where the
// questions the home page no longer answers in passing now live (storage, exports, the AI,
// licenses). The developer door is the "I build with code" journey near the top; the layouts
// show in "Say more with less". The Laticent waitlist rides on the Studio card. The base-aware
// `url` helper is passed in so the module stays free of `import.meta.env`.
type NextStep = { href: string; title: string; body: React.ReactNode; cta: string; form?: boolean; external?: boolean };

export function nextStepsFor(url: (p: string) => string): NextStep[] {
	return [
		{
			href: url('studio/'),
			title: 'Make your first deck',
			body: 'The Studio runs in your browser, with nothing to install and no account.',
			cta: 'Open the Studio',
			form: true,
		},
		{
			href: url('gallery.pdf'),
			title: 'See a finished deck',
			body: 'Every layout in one Lattice deck, as a PDF.',
			cta: 'Open the gallery',
			external: true,
		},
		{
			href: url('faq/'),
			title: 'Questions?',
			body: 'Where your decks are kept, what you can export, what the AI can and can’t do, and the licenses.',
			cta: 'Read the FAQ',
		},
	];
}

export function NextSteps({ links }: { links: NextStep[] }) {
	return (
		<div className="grid grid-cols-1 gap-[18px] md:grid-cols-3">
			{links.map((l) =>
				l.form ? (
					<div
						key={l.href + l.title}
						className="flex flex-col rounded-xl border border-border bg-card p-[26px] text-card-foreground shadow-sm"
					>
						<h3 className="m-0 pb-2 font-[family-name:var(--font-body)] text-[19px] font-semibold tracking-[-0.01em] text-[var(--text-heading)]">
							{l.title}
						</h3>
						<p className="m-0 mb-3.5 text-[15px] text-foreground">{l.body}</p>
						<a
							href={l.href}
							className="group inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline"
						>
							{l.cta} <ArrowRight aria-hidden="true" className="size-3.5 transition-transform group-hover:translate-x-0.5" />
						</a>
						<WaitlistForm />
					</div>
				) : (
					<a
						key={l.href + l.title}
						href={l.href}
						{...(l.external ? { target: '_blank', rel: 'noopener' } : {})}
						className="group block rounded-xl border border-border bg-card p-[26px] text-card-foreground shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-lg"
					>
						<h3 className="m-0 pb-2 font-[family-name:var(--font-body)] text-[19px] font-semibold tracking-[-0.01em] text-[var(--text-heading)]">
							{l.title}
						</h3>
						<p className="m-0 mb-3.5 text-[15px] text-foreground">{l.body}</p>
						<span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary">
							{l.cta} <ArrowRight aria-hidden="true" className="size-3.5 transition-transform group-hover:translate-x-0.5" />
						</span>
					</a>
				),
			)}
		</div>
	);
}
