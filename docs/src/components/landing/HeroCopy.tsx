import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

// The hero, server-rendered (no client directive, zero JS). The page story is one sentence:
// the person tells the story, Lattice designs the deck, AI helps when asked, and the person
// decides what stays (engineering/decisions/2026-12-02-home-redesign.md §2–§3, owner's D1/D2).

export function HeroCopy() {
	return (
		<div className="lx-ui min-w-0">
			{/* The first words name who it is for, by the room (round 2, after a sales-and-marketing
			    and a copy review: "Human-led, AI-assisted" made AI the page's first word, and the owner
			    set AI as the second point). The protected "A text file in, a polished PDF out" heads
			    the "I build with code" journey (Journeys in sections.tsx). */}
			<p className="m-0 mb-[14px] text-[17px] font-semibold text-primary">For decks that go to the board, the client, the committee.</p>
			<h1 className="m-0 pb-[clamp(18px,2.2vw,28px)] font-[family-name:var(--font-display)] text-[clamp(38px,5.4vw,68px)] leading-[1.06] tracking-[-0.02em] text-[var(--text-heading)]">
				{/* One sentence per line on a wide screen, so the claim never breaks mid-sentence. */}
				<span className="block">You tell the story.</span> <span className="block">Lattice designs the deck.</span>
			</h1>
			{/* The outcome first, AI second (owner, round 2). Bounded to what ships: Review is the
			    chat's default mode, where each change waits for Apply; Auto applies at once
			    (design/skills/studio.md, step 4). So "By default", never "nothing ever changes". */}
			<p className="m-0 max-w-[46ch] text-[clamp(17px,1.5vw,20px)] text-foreground">
				Write what you mean, as you would a memo. Lattice designs every slide to a boardroom standard, and every deck
				your team sends matches. Want help? An AI assistant drafts and tightens. By default, nothing changes until you
				apply it.
			</p>
		</div>
	);
}

// The hero's two doors, a separate grid child so a phone keeps both buttons on the first
// screen, above the demo. Install and command-line talk live in the "I build with code"
// journey now (#3763: "drop the install and download talk").
export function HeroActions({ newDeckHref, galleryHref }: { newDeckHref: string; galleryHref: string }) {
	return (
		<div className="lx-ui min-w-0">
			<div className="flex flex-wrap items-center gap-3">
				<Button asChild size="lg">
					<a href={newDeckHref}>
						Start a deck, free <ArrowRight aria-hidden="true" />
					</a>
				</Button>
				<Button asChild variant="outline" size="lg">
					<a href={galleryHref} target="_blank" rel="noopener">
						See a finished deck (PDF)
					</a>
				</Button>
			</div>
			{/* Not "your decks stay in your browser": a deck leaves the browser when you use AI on
			    your own account. The license detail lives in the FAQ. */}
			<p className="m-0 mt-4 max-w-[46ch] text-[13px] text-muted-foreground">
				Free and open source. No account. Your decks are yours.
			</p>
		</div>
	);
}
