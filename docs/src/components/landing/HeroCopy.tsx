import { ArrowRight, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

// The hero, server-rendered (no client directive, zero JS). The page story is one sentence:
// the person tells the story, Lattice designs the deck, AI helps when asked, and the person
// decides what stays (engineering/decisions/2026-12-02-home-redesign.md §2–§3, owner's D1/D2).

export function HeroCopy() {
	return (
		<div className="lx-ui min-w-0">
			{/* The owner's lead (#3763, D1): the first words on the page, at body size, not a small
			    capital-letter label. It replaced the protected "A text file in, a polished PDF out",
			    which now heads the "I build with code" journey (Journeys in sections.tsx). */}
			<p className="m-0 mb-[14px] text-[17px] font-semibold text-primary">Human-led, AI-assisted</p>
			<h1 className="m-0 pb-[clamp(18px,2.2vw,28px)] font-[family-name:var(--font-display)] text-[clamp(38px,5.4vw,68px)] leading-[1.06] tracking-[-0.02em] text-[var(--text-heading)]">
				You tell the story. Lattice designs the deck.
			</h1>
			{/* Bounded to what ships: Review is the chat's default mode, where each change waits for
			    Apply; Auto applies at once and every change can be undone from History
			    (design/skills/studio.md, step 4). So the lead says changes wait for review "by default" and can be
			    undone, never that every change is reviewed. */}
			<p className="m-0 max-w-[46ch] text-[clamp(17px,1.5vw,20px)] text-foreground">
				Write what you mean, the way you'd write a document. Lattice lays out every slide to a boardroom standard, and
				an AI assistant drafts, tightens and checks when you ask. By default its changes wait for your review, and any
				of them can be undone.
			</p>
		</div>
	);
}

// The hero's two doors, a separate grid child so a phone keeps both buttons on the first
// screen, above the demo. Install and command-line talk live in the "I build with code"
// journey now (#3763: "drop the install and download talk").
export function HeroActions({ studioHref, galleryHref }: { studioHref: string; galleryHref: string }) {
	return (
		<div className="lx-ui min-w-0">
			<div className="flex flex-wrap items-center gap-3">
				<Button asChild size="lg">
					<a href={studioHref}>
						Open the Studio <ArrowRight aria-hidden="true" />
					</a>
				</Button>
				<Button asChild variant="outline" size="lg">
					<a href={galleryHref} target="_blank" rel="noopener">
						See a finished deck
					</a>
				</Button>
			</div>
			{/* Not "your decks stay in your browser": a deck leaves the browser when you use AI on
			    your own account (WHY_CARDS' wording, before this round). */}
			<p className="m-0 mt-4 max-w-[46ch] text-[13px] text-muted-foreground">
				Free and open source, no account needed, and the decks you make are yours to share on any terms.
			</p>
		</div>
	);
}

// The demo's first two beats, drawn inside the Studio-window figure in index.astro: the
// author's ask over the memo a board skims past, then the chat's change card. The third beat
// is the live slide (HeroPreview). The exchange is scripted and the caption says so (HARD RULE
// #23). The card is an inert likeness of the Studio's Review card: its buttons are drawn, not
// controls, and hidden from assistive tech, because ChangeCard.tsx needs the Studio's store
// and styles that this page does not load.
export function HeroAsk() {
	return (
		<div className="demo-beat demo-ask ml-auto max-w-[94%] rounded-xl rounded-br-sm border border-border bg-[var(--bg)] px-4 py-3">
			<p className="m-0 mb-1 text-[12px] font-semibold text-muted-foreground">You</p>
			<p className="m-0 mb-2 text-[14.5px] font-semibold text-foreground">Make this a slide for the board.</p>
			<p className="m-0 text-[13px] leading-[1.5] text-muted-foreground">
				Revenue grew from $12.0M last year to $14.6M. New customers added $3.1M and price increases $0.8M, partly offset
				by churn, which cost $1.2M, and currency, a further $0.1M. In short, growth came mainly from new customers, and
				churn is now the largest drag.
			</p>
		</div>
	);
}

export function HeroChange() {
	return (
		<div className="demo-beat demo-card flex items-center justify-between gap-3 rounded-xl border border-primary bg-card px-4 py-2.5">
			<p className="m-0 min-w-0 text-[13.5px] text-foreground">
				<span className="font-semibold text-[var(--text-heading)]">Slide 3</span> · a new waterfall slide
			</p>
			<span aria-hidden="true" className="flex flex-none items-center gap-1.5 text-[12.5px] font-semibold">
				<span className="rounded-md border border-border px-2.5 py-1 text-muted-foreground">Discard</span>
				<span className="demo-apply inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[var(--on-accent)]">
					<Check className="size-3.5" /> Apply
				</span>
			</span>
		</div>
	);
}
