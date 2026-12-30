import { ArrowRight } from 'lucide-react';
import type * as React from 'react';
import { Button } from '@/components/ui/button';
import { AGENT_ENTRY } from '@/lib/discovery.mjs';
import { WaterfallSlide } from './HeroWalkthrough';
import { LiveFrame } from './LiveFrame';
import { DESIGN_EXPAND_ID, DESIGN_LAYOUTS } from './room-decks';

// Static marketing sections — rendered to HTML server-side (NO client:
// directive → zero JS). They use the bridged shadcn token utilities (bg-card,
// text-foreground, text-muted-foreground, border, text-primary…), so a palette
// or light/dark switch on <html> re-themes them for free. The interactive bits
// (the venue demo, the Thursday scene's slide and the expand dialog) are separate islands that DO hydrate.
//
// The page tells one deck's week (engineering/decisions/2026-12-04-home-story-plan.md, round 4):
// the hero on Wednesday night, three scenes (9:40 PM, 10:20 PM, Thursday 9:02 AM), then the close
// at 9:40 AM. Each scene is a clock line, one headline, one short paragraph and one picture.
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
	eyebrow?: string;
	title: React.ReactNode;
	children?: React.ReactNode;
}) {
	return (
		<div className="mb-10 max-w-[62ch]">
			{eyebrow ? (
				<div className="mb-3">
					<Eyebrow>{eyebrow}</Eyebrow>
				</div>
			) : null}
			<h2 className="m-0 pb-3.5 font-[family-name:var(--font-display)] text-[clamp(28px,3.4vw,42px)] leading-[1.08] tracking-[-0.02em] text-[var(--text-heading)]">
				{title}
			</h2>
			{children && <p className="m-0 text-[17px] text-foreground">{children}</p>}
		</div>
	);
}

// ── A scene ─────────────────────────────────────────────────────────────────
// The clock line, the headline, one paragraph, the picture, and (optionally) one quiet link to
// the rest. `wide` stacks the picture under the words; otherwise they sit side by side at lg.
// The h2 matches SectionHead's.
const H2 =
	'm-0 font-[family-name:var(--font-display)] text-[clamp(28px,3.4vw,42px)] leading-[1.08] tracking-[-0.02em] text-[var(--text-heading)]';

export function Scene({
	line,
	title,
	body,
	wide,
	more,
	children,
}: {
	line: string;
	title: string;
	body: string;
	wide?: boolean;
	more?: { href: string; label: string };
	children: React.ReactNode;
}) {
	return (
		<div className={wide ? 'st-scene st-wide lx-ui' : 'st-scene lx-ui'}>
			<p className="st-line">{line}</p>
			<h2 className={H2}>{title}</h2>
			<p className="st-body">{body}</p>
			<div className="st-pic">{children}</div>
			{more && (
				<a className="st-more" href={more.href}>
					{more.label} <ArrowRight aria-hidden="true" className="ico-arrow" />
				</a>
			)}
		</div>
	);
}

// ── Drift picture ───────────────────────────────────────────────────────────
// The blank-canvas problem SHOWN, not described: four slides four people made on
// blank canvases, beside the same four slides from one Feybon palette. Both scoring
// reviewers in the third round found the contrast with blank-canvas tools told in
// prose only, and the 2026-11 polish pass found the first drawing too polite: both
// rows read as the same beige cards. So the drifted row now drifts the way real
// decks do, loud enough to see in a second: the title face, size and alignment, the
// brand color (a second hue, a washed-out tint), the rule's weight and edge, the
// logo's corner, the background, and the page number all wander. The aligned row
// holds every one of them still.
// An illustration, drawn in CSS from the page's own tokens so it follows the palette
// and light/dark like everything else; no hex (HARD RULE #3's spirit on a docs
// surface), no typed glyphs (#29): the logo is a drawn diamond.
type Corner = 'tl' | 'tr' | 'bl' | 'br' | 'none';
type MiniSlide = {
	title: string;
	/** The page number, so the row reads as one deck: pages 4 to 7. */
	page: number;
	font: string;
	/** The title's size in design pixels of a slide drawn 160 wide (`--du`, landing.css). */
	size: number;
	align: 'left' | 'center' | 'right';
	weight: string;
	upper?: boolean;
	/** The brand rule: its color, which edge it sits on, and how thick it is (design pixels). */
	rule: { color: string; edge: 'top' | 'left' | 'bottom' | 'none'; size: number };
	bg: string;
	/** The color the body marks are drawn in. */
	ink: string;
	body: 'chart' | 'list';
	bodyAlign: 'start' | 'center';
	logo: Corner;
	/** The logo's side, in design pixels. */
	logoSize: number;
	pageAt: Corner;
};

// Two of the wrong colors are the palette's own second and fifth chart hues, so the
// drift is a different hue in every palette, never one fixed off-brand color.
const DRIFTED: MiniSlide[] = [
	{
		title: 'Q3 revenue',
		page: 4,
		font: 'var(--font-display)',
		size: 14,
		align: 'left',
		weight: '700',
		rule: { color: 'var(--accent)', edge: 'top', size: 3 },
		bg: 'var(--bg)',
		ink: 'var(--accent)',
		body: 'chart',
		bodyAlign: 'start',
		logo: 'tr',
		logoSize: 9,
		pageAt: 'br',
	},
	{
		title: 'Pipeline update',
		page: 5,
		font: 'var(--font-body)',
		size: 11,
		align: 'center',
		weight: '600',
		upper: true,
		rule: { color: 'var(--cat-2)', edge: 'top', size: 8 },
		bg: 'var(--bg-alt)',
		ink: 'var(--cat-2)',
		body: 'chart',
		bodyAlign: 'center',
		logo: 'bl',
		logoSize: 13,
		pageAt: 'none',
	},
	{
		title: 'Hiring Plan',
		page: 6,
		font: 'ui-serif, Georgia, serif',
		size: 17,
		align: 'left',
		weight: '400',
		rule: { color: 'var(--cat-5)', edge: 'left', size: 5 },
		bg: 'var(--accent-soft)',
		ink: 'var(--text-muted)',
		body: 'list',
		bodyAlign: 'start',
		logo: 'tl',
		logoSize: 7,
		pageAt: 'bl',
	},
	{
		title: 'risks & next steps',
		page: 7,
		font: 'ui-monospace, monospace',
		size: 12,
		align: 'right',
		weight: '500',
		rule: { color: 'color-mix(in srgb, var(--accent) 35%, var(--bg))', edge: 'bottom', size: 2 },
		bg: 'var(--bg)',
		ink: 'color-mix(in srgb, var(--accent) 45%, var(--bg))',
		body: 'list',
		bodyAlign: 'center',
		logo: 'none',
		logoSize: 0,
		pageAt: 'tr',
	},
];
const ALIGNED: MiniSlide[] = DRIFTED.map((m, i) => ({
	...m,
	title: ['Q3 revenue', 'Pipeline update', 'Hiring plan', 'Risks and next steps'][i],
	font: 'var(--font-display)',
	size: 14,
	align: 'left',
	weight: '700',
	upper: false,
	rule: { color: 'var(--accent)', edge: 'top', size: 3 },
	bg: 'var(--bg)',
	ink: 'var(--accent)',
	bodyAlign: 'start',
	logo: 'tr',
	logoSize: 9,
	pageAt: 'br',
}));

// The chart's four bar heights, as a share of the body box. The same data on both
// rows: only the drawing drifts, never the numbers.
const MINI_BARS = [38, 56, 47, 82];

function MiniBody({ m }: { m: MiniSlide }) {
	if (m.body === 'chart') {
		return (
			<span aria-hidden="true" className="drift-chart" data-align={m.bodyAlign}>
				{MINI_BARS.map((h, i) => (
					<span
						key={h}
						className="drift-col"
						// The last bar is the one the title is about, so it carries the full ink;
						// the others are a tint of it, as a real chart slide would draw them.
						style={{
							height: `${h}%`,
							background: i === MINI_BARS.length - 1 ? m.ink : `color-mix(in srgb, ${m.ink} 45%, transparent)`,
						}}
					/>
				))}
			</span>
		);
	}
	return (
		<span aria-hidden="true" className="drift-list" data-align={m.bodyAlign}>
			{[72, 58, 64].map((w) => (
				<span key={w} className="drift-item">
					<span className="drift-dot" style={{ background: m.ink }} />
					<span className="drift-line" style={{ width: `${w}%` }} />
				</span>
			))}
		</span>
	);
}

// Each row is introduced before it is shown: its label, then one line naming what to
// look at, then the pictures (owner, 2026-11-28: "introduce, then look at the row").
function MiniSlideRow({ slides, label, caption }: { slides: MiniSlide[]; label: string; caption: string }) {
	return (
		<div className="min-w-0">
			<p className="m-0 mb-1 font-mono text-[11.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
				{label}
			</p>
			<p className="m-0 mb-3 text-[14px] text-foreground">{caption}</p>
			<ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-4">
				{slides.map((m) => (
					<li key={m.page} className="drift-mini" style={{ background: m.bg }} data-rule={m.rule.edge}>
						{m.rule.edge !== 'none' && (
							<span
								aria-hidden="true"
								className="drift-rule"
								data-edge={m.rule.edge}
								style={{ background: m.rule.color, ['--drift-rule' as string]: m.rule.size }}
							/>
						)}
						{m.logo !== 'none' && (
							<span
								aria-hidden="true"
								className="drift-logo"
								data-at={m.logo}
								style={{ ['--drift-logo' as string]: m.logoSize }}
							/>
						)}
						<span
							className="drift-title"
							style={{
								fontFamily: m.font,
								['--drift-size' as string]: m.size,
								fontWeight: m.weight,
								textAlign: m.align,
								textTransform: m.upper ? 'uppercase' : undefined,
							}}
						>
							{m.title}
						</span>
						<MiniBody m={m} />
						{m.pageAt !== 'none' && (
							<span aria-hidden="true" className="drift-page" data-at={m.pageAt}>
								{m.page}
							</span>
						)}
					</li>
				))}
			</ul>
		</div>
	);
}

export function DriftDemo() {
	return (
		<figure
			className="lx-ui m-0 flex flex-col gap-7 rounded-xl border border-border bg-muted p-[clamp(16px,2.5vw,28px)]"
			aria-label="An illustration: the same four slides made on blank canvases, then in Feybon"
		>
			<MiniSlideRow
				slides={DRIFTED}
				label="Four people, four blank canvases"
				caption="Each author picks the title font, the brand color, the logo's corner and the page number, so no two slides match."
			/>
			<MiniSlideRow
				slides={ALIGNED}
				label="The same four slides, made in Feybon"
				caption="Your palette, your logo, your layouts: Feybon applies them the same way on every slide, whoever writes it."
			/>
		</figure>
	);
}


// ── Thursday, 9:02 AM: the memo beside the slide it becomes ──────────────────
// The memo a decision-maker skims past (it was the hero's "before" until #3765), beside the slide
// it became: the hero's six numbers, drawn by the engine in three layouts a reader switches between
// (DesignDemo.tsx, the island passed in as `children`). Change the design, keep the idea (#4224).
// The whole frame is in the page's HTML, the switch included, so the page holds still when the
// slides arrive. The switch is three native radios: the keyboard, a tap and a screen reader get the
// browser's own control, and no script loads for it. The switch, the expand button and the tap layer
// show once the first slide is in (landing.css `.ds-frame`), so the frame never offers a control that
// would do nothing. Until then the stage holds the hero's own drawing of the same slide, in the page's
// HTML: a reader on a slow line, with JavaScript off, on paper, or whose script never arrives still
// sees the six numbers as one slide (landing.css `.ds-still`).
function LayoutSwitch() {
	return (
		<span role="radiogroup" aria-label="Slide layout" className="ds-pick">
			{DESIGN_LAYOUTS.map((l, i) => (
				<label key={l.id} className="ds-opt">
					<input type="radio" name="ds-layout" value={l.id} defaultChecked={i === 0} />
					<span>{l.label}</span>
				</label>
			))}
		</span>
	);
}

export function MemoToSlide({ children }: { children: React.ReactNode }) {
	return (
		<div className="st-pair">
			<figure className="m-0 rounded-xl border border-border bg-card px-4 py-3 text-card-foreground">
				<figcaption className="mb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
					Before · the memo
				</figcaption>
				<p className="m-0 text-[13.5px] leading-[1.55] text-muted-foreground">
					Revenue grew from $12.0M last year to $14.6M. New customers added $3.1M and price increases $0.8M, partly
					offset by churn, which cost $1.2M, and currency, a further $0.1M. In short, growth came mainly from new
					customers, and churn is now the largest drag.
				</p>
			</figure>
			<LiveFrame className="ds-frame" title="After" titleRest=" · one slide" tools={<LayoutSwitch />} expandId={DESIGN_EXPAND_ID}>
				<div className="ds-stage">
					<div className="ds-still" role="img" aria-label="After: the same numbers as one waterfall slide">
						<WaterfallSlide />
					</div>
					{children}
				</div>
			</LiveFrame>
		</div>
	);
}

// ── The close: Thursday, 9:40 AM ──────────────────────────────────────────────
// The payoff, then the turn to every room (the board is the example, not the audience), four
// finished decks, one button. The decks are the exemplars sync-portal.mjs stages at /examples/.
export const CLOSE_DECKS: [string, string][] = [
	['sales-deck', 'a sales deck'],
	['lecture', 'a lecture'],
	['impact-annual-report', 'an impact report'],
	['policy-briefing', 'a policy briefing'],
];

// The close: "the room, after". It plays once when it scrolls into view (index.astro adds `cl-on`):
// the clock types, the two lines land, three screens power on, the room line and the button follow.
// The screens are a live island passed in as children (CloseScreensLive, close-slides.ts).
// Reduced motion, or no script, shows the finished frame; only opacity and transform move, so
// nothing shifts.
export function Close({ url, studioHref, children }: { url: (p: string) => string; studioHref: string; children?: React.ReactNode }) {
	return (
		<div id="cl" className="cl st-closebox lx-ui">
			<p className="st-line cl-clock">
				<span>Thursday, 9:40 AM</span>
			</p>
			<h2 className={H2}>
				<span className="cl-l1 block">You know what to say.</span>{' '}
				<span className="cl-l2 block">
					Now <span className="cl-mark">show them.</span>
				</span>
			</h2>
			<p className="cl-sub text-[17px] leading-[1.6] text-foreground">You look up. They’re already with you.</p>
			<div className="cl-stage">
				<span className="cl-glow" aria-hidden="true" />
				{children}
			</div>
			<p className="st-every cl-every">Every room is the boardroom.</p>
			<p className="st-rooms cl-rooms">
				Pitching clients, teaching, raising money? See a finished deck for your room:{' '}
				{CLOSE_DECKS.map(([file, label], i) => (
					<span key={file}>
						<a href={url(`examples/${file}.pdf`)} target="_blank" rel="noopener">
							{label}
						</a>
						{i < CLOSE_DECKS.length - 1 ? ', ' : '.'}
					</span>
				))}
			</p>
			<Button asChild size="lg" className="cl-cta">
				<a href={studioHref}>
					Start a deck, free <ArrowRight aria-hidden="true" className="cl-arrow" />
				</a>
			</Button>
			<div className="cl-fine text-[13px] text-muted-foreground">
				<p>Free and open source. Nothing to install.</p>
				<p className="cl-limit">
					No slide transitions: your words carry the deck. Want them? Use Keynote. <a href={url('comparison/')}>See how we compare</a>
				</p>
				<p className="cl-code">
					Building with code? <a href={url('getting-started/#for-developers-and-ci')}>Use the command line</a>, or{' '}
					<a href={url(AGENT_ENTRY.slice(1))} data-agent-entry="">
						hand your AI agent our instructions
					</a>
					.
				</p>
			</div>
		</div>
	);
}

// ── Footer doors ──────────────────────────────────────────────────────────────
// What the main scroll no longer answers in passing: three FAQ answers and the email list for
// release and feature news. The developer door is the close's last line (`Close`), and it carries the agent entry
// the discovery gate requires on this page (home-agent-entry.mjs).
export function FooterDoors({ url }: { url: (p: string) => string }) {
	return (
		<div className="wrap st-footdoors lx-ui">
			<p className="st-quiet">
				<span>Before you start:</span>
				<a href={url('faq/#where-are-my-decks-kept')}>Where your decks are kept</a>
				<a href={url('faq/#can-i-bring-in-a-powerpoint-or-a-pdf')}>Bringing in PowerPoint</a>
				<a href={url('faq/#what-does-the-ai-do-and-what-cant-it-do')}>What the assistant can touch</a>
			</p>
			<WaitlistForm url={url} />
		</div>
	);
}

// ── Email list form: releases and features, Studio Desktop first ────────────
// A plain HTML form that POSTs to Buttondown — no client JS. `target="_blank"`
// opens the answer in a new tab, so the page with the form stays put: Buttondown's
// own page, or /news/check-your-inbox/ once its settings name it (lib/newsletter.mjs). The hidden `embed=1` field is Buttondown's embeddable-form marker. The
// list lives at buttondown.com/feybon; endpoint per docs.buttondown.com.
// What it sends is described in privacy.md §The email list: a new field here changes that section too.
export function WaitlistForm({ url }: { url: (p: string) => string }) {
	return (
		<form
			action="https://buttondown.com/api/emails/embed-subscribe/feybon"
			method="post"
			target="_blank"
			rel="noopener"
			className="st-form"
		>
			<p className="m-0 mb-2 text-[13.5px] text-foreground">
				Get an email about new Feybon releases and features, starting with{' '}
				<span className="whitespace-nowrap font-semibold text-[var(--text-heading)]">Feybon Studio Desktop</span>.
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
					className="flex-none rounded-md bg-primary px-3.5 py-2 text-[13.5px] font-semibold shadow-sm transition-[translate,box-shadow] ease-out motion-safe:hover:-translate-y-0.5 hover:shadow-md"
					style={{ color: 'var(--on-accent)' }}
				>
					Email me
				</button>
			</div>
			<p className="m-0 mt-2 text-[13px] text-muted-foreground">
				Buttondown keeps our email list.{' '}
				<a href={url('privacy/#the-email-list')} className="font-semibold text-[var(--accent)]">
					Where your address goes
				</a>
			</p>
		</form>
	);
}

