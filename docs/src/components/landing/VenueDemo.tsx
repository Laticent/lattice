import { CircleCheck, TriangleAlert } from 'lucide-react';
import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import { BakedSlide, liveSample, useHomeBake } from './baked-slides';
import type { VenueScene } from './engine-facts';
import { LiveFrame } from './LiveFrame';
import { VENUE_ONE, VENUE_SPLIT, VENUE_SPLIT_SLIDES, venueDeck } from './room-decks';
import { registerExpand } from './slide-expand-bus';

// The venue scene's demo (home story, "Find out tonight, not in the room."): ONE five-number slide
// on a conference screen (lib/core/resolve-venue.js). A bigger room sets bigger type, and the
// engine never shrinks it back to fit, so the slide that looked fine on a laptop is too full here:
// whatever does not fit is cut off, and Lattice says so before anyone sees it. Beside it, the
// author's fix: the same five numbers as two slides, with no warnings.
//
// Nothing here is hand-written about the engine. Every slide is the engine's own render, drawn at
// build time like every slide on the home page (baked-slides.tsx; <DeckPreview> is the fallback), and the warning is lint's verdict restated from its own numbers at build
// time (engine-facts.ts `venueScene`), pinned by engine-facts.test.ts. lint's exact words ride in
// the warning's title. The other rooms are one link away (the Studio's venue setting).

export type VenueDemoData = {
	scene: VenueScene;
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
	/** Where the build put the home page's baked slides (scripts/bake-home-slides.mjs). */
	bakeBase: string;
};

/** The slides this scene shows, as the bake names them. */
const VENUE_BAKE_IDS = ['venue-one', ...VENUE_SPLIT_SLIDES.map((_, i) => `venue-split-${i}`)];

export default function VenueDemo({ data }: { data: VenueDemoData }) {
	const v = data.scene;
	const options = React.useMemo(
		() => ({
			themeBase: data.themeBase,
			runtimeUrl: data.runtimeUrl,
			engineUrl: data.engineUrl,
			dagreUrl: data.dagreUrl,
		}),
		[data.themeBase, data.runtimeUrl, data.engineUrl, data.dagreUrl],
	);
	const meta = v.label.replace(/^A /, 'a ');
	const bake = useHomeBake(data.bakeBase, VENUE_BAKE_IDS);
	const oneDeck = venueDeck(v.venue, VENUE_ONE);
	const splitSlides = VENUE_SPLIT_SLIDES.map((b) => venueDeck(v.venue, b));
	const splitDeck = venueDeck(v.venue, VENUE_SPLIT);
	// Every frame here expands its slide: the one-slide version, and each slide of the fix.
	React.useEffect(() => {
		const off = [
			registerExpand('venue-one', () => ({ title: `Before · one slide · ${v.label}`, sample: oneDeck, drawn: false, bakeId: 'venue-one' })),
			...VENUE_SPLIT_SLIDES.map((b, i) =>
				registerExpand(`venue-split-${i}`, () => ({
					title: `After · slide ${i + 1} of ${VENUE_SPLIT_SLIDES.length} · ${v.label}`,
					sample: splitDeck,
					drawn: false,
					bakeId: `venue-split-${i}`,
					slideIndex: i,
					slideCount: VENUE_SPLIT_SLIDES.length,
					slideMarkdown: venueDeck(v.venue, b),
				})),
			),
		];
		return () => {
			for (const u of off) u();
		};
	}, [v.venue, v.label, oneDeck, splitDeck]);
	// One slide: the baked drawing, or the live render when the page shows the live path. `data-bake-id`
	// names the frame for the bake script.
	const host = 'live-host relative m-0 aspect-video w-full overflow-hidden';
	const slide = (id: string, title: string, deck: string, live: (sample: string) => React.ReactNode) => (
		<div data-bake-id={id} className="contents">
			{bake.kind === 'ready' ? (
				<BakedSlide state={bake} id={id} deck={deck} title={title} frame="tile" className={`${host} is-live`} />
			) : bake.kind === 'live' ? (
				live(liveSample(deck))
			) : (
				<div className={host} />
			)}
		</div>
	);
	return (
		<div className="lx-ui grid min-w-0 grid-cols-1 gap-x-[clamp(20px,3vw,36px)] gap-y-6 lg:grid-cols-2">
			<div className="min-w-0">
				<LiveFrame title="Before · one slide" meta={meta} expandId="venue-one">
					{/* The overflow ring and its tags ARE the scene: what the author sees tonight (plan §16.3).
					    `data-alarm-demo` declares it, and e2e/reader-alarms.spec.ts asserts it is painted here
					    and nowhere else on a reader page. */}
					<div data-alarm-demo="overflow" className="contents">
					{slide('venue-one', `The five-number slide as it renders on ${meta}`, oneDeck, (sample) => (
						<DeckPreview
							options={options}
							sample={sample}
							drawn={false}
							active
							frame="tile"
							className={host}
							aria-label={`The five-number slide as it renders on ${meta}`}
						/>
					))}
					</div>
				</LiveFrame>
				<div
					role="note"
					title={`${v.rule}: ${v.message}`}
					className="mt-2.5 flex gap-2.5 rounded-lg border border-[var(--warn)] bg-card px-3.5 py-2.5 text-card-foreground"
				>
					<TriangleAlert aria-hidden="true" className="mt-0.5 size-4 flex-none text-[var(--warn)]" />
					<div className="min-w-0 text-[14px] leading-[1.5]">
						<p className="m-0 font-semibold text-[var(--text-heading)]">Warning</p>
						<p className="m-0">{v.warning}</p>
						<p className="m-0 text-muted-foreground">Fix: {v.fix}</p>
					</div>
				</div>
			</div>
			<div className="min-w-0">
				<LiveFrame title="After · two slides" meta={meta} expandId="venue-split-0" zoom={false}>
					<div className="grid grid-cols-2 gap-2.5">
						{splitSlides.map((s, i) => (
							<div key={s} className="relative min-w-0">
								{slide(`venue-split-${i}`, `The fix, slide ${i + 1} of ${splitSlides.length}, on ${meta}`, splitDeck, (sample) => (
									<DeckPreview
										options={options}
										sample={sample}
										slideIndex={i}
										slideCount={splitSlides.length}
										slideMarkdown={s}
										drawn={false}
										active
										frame="tile"
										className={host}
										aria-label={`The fix, slide ${i + 1} of ${splitSlides.length}, on ${meta}`}
									/>
								))}
								<span className="live-frame-zoom live-frame-zoom-tile" data-expand={`venue-split-${i}`} aria-hidden="true" />
							</div>
						))}
					</div>
				</LiveFrame>
				{v.clean && (
					<p className="m-0 mt-2.5 flex items-center gap-2 text-[14px] text-foreground">
						<CircleCheck aria-hidden="true" className="size-4 flex-none text-primary" />
						<span>Lattice’s checks: no warnings.</span>
					</p>
				)}
			</div>
		</div>
	);
}
