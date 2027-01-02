import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

// The hero, server-rendered (no client directive, zero JS). The page tells one deck's week:
// Wednesday night to Thursday's board meeting (engineering/decisions/2026-12-04-home-story-plan.md).

export function HeroCopy() {
	return (
		<div className="lx-ui min-w-0">
			{/* Read aloud, one breath per sentence (home story, plan §16.3): the person tells it, the
			    room gets it. The board is the example in the sketch, not the audience named here. */}
			<h1 className="m-0 pb-[clamp(18px,2.2vw,28px)] font-[family-name:var(--font-display)] text-[clamp(38px,5.4vw,68px)] leading-[1.06] tracking-[-0.02em] text-[var(--text-heading)]">
				{/* One sentence per line on a wide screen, so the claim never breaks mid-sentence. */}
				<span className="block">You tell the story.</span> <span className="block">The room gets it.</span>
			</h1>
			<p className="m-0 max-w-[46ch] text-pretty text-[clamp(17px,1.5vw,20px)] text-foreground">
				Write what you mean, like a memo. Feybon designs each slide as you go.
			</p>
		</div>
	);
}

// The hero's two doors, a separate grid child so a phone keeps both buttons on the first
// screen, above the demo. Install and command-line talk live under the last button, in the
// close (#3763: "drop the install and download talk").
export function HeroActions({ studioHref, deckHref }: { studioHref: string; deckHref: string }) {
	return (
		<div className="lx-ui min-w-0">
			<div className="flex flex-wrap items-center gap-3">
				<Button asChild size="lg">
					<a href={studioHref}>
						Start a deck, free <ArrowRight aria-hidden="true" />
					</a>
				</Button>
				<Button asChild variant="outline" size="lg">
					<a href={deckHref} target="_blank" rel="noopener">
						See a finished deck
					</a>
				</Button>
			</div>
		</div>
	);
}

// The small print, its own grid child: under the buttons on a wide screen, after the sketch on a
// phone. Every clause ships: the Studio runs in the browser, exports both formats, and the
// assistant acts only on a request (Review mode waits for Apply; design/skills/studio.md, step 4).
export function HeroFine() {
	return (
		<p className="lx-ui m-0 max-w-[46ch] text-pretty text-[13px] text-muted-foreground">
			Free and open source. Nothing to install. Your decks are kept in your browser, and export to PowerPoint and PDF. No AI needed: Feybon does the design, and the assistant helps only when you ask.
		</p>
	);
}
