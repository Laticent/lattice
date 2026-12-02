import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import { LiveFrame } from './LiveFrame';
import { registerExpand } from './slide-expand-bus';

// The Studio section's proof: a caption bar over a LIVE engine render of the
// literal first slide of the literal deck the Studio boots into. It is the
// "there is a real deck already open in there" evidence that a prose section
// cannot supply.
//
// Everything it displays is DERIVED from the Studio's own module at build time
// (`DECKS[0]` — title, slides.length, slides[0]), threaded in as props by the
// Astro page. Nothing here is hand-written, so the landing cannot drift from
// the app the way a transcribed slide count would. The count comes from
// `slides.length`, deliberately NOT from the deck's hand-written `meta:
// '7 slides'` string, which can rot independently of the deck.
//
// Wraps the shared <DeckPreview> bridge (→ src/playground/single-slide-render.ts) and
// adds no frame builder of its own — so HARD RULE #22 is satisfied by the
// already-sanctioned sink, with no SANCTIONED_PREVIEW_BUILDERS entry to add.
//
// It renders slide 0 on purpose rather than the most impressive slide: at 390px
// this figure is ~302px wide and ~170px tall, where the `title` component's big
// display type and five words stay legible. A `kpi` or `stats` slide would turn
// to mush at that size.

export type StudioPreviewData = {
	sample: string;
	/** Which slide of the deck `sample` is, 1-based (index.astro picks it). */
	slideNumber: number;
	drawn: boolean;
	deckTitle: string;
	slideCount: number;
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
	katexUrl: string;
};

export default function StudioPreview({ data }: { data: StudioPreviewData }) {
	const options = {
		themeBase: data.themeBase,
		runtimeUrl: data.runtimeUrl,
		engineUrl: data.engineUrl,
		dagreUrl: data.dagreUrl,
		katexUrl: data.katexUrl,
	};

	// The frame expands the slide (LiveFrame `data-expand="studio"`).
	React.useEffect(
		() => registerExpand('studio', () => ({ title: `The welcome deck · slide ${data.slideNumber}`, sample: data.sample, drawn: data.drawn })),
		[data.slideNumber, data.sample, data.drawn],
	);
	return (
		<div className="lx-ui min-w-0">
			{/* The shared LiveFrame: its caption bar is the cue that this is a DECK in a workspace,
			    not a decorative specimen (the title truncates; the count never moves), and the slide
			    sits INSET, with its own corner and the shared slide frame. This frame was the model
			    the owner asked every live slide on the page to share (#3765). */}
			<LiveFrame title="The welcome deck" meta={`${data.slideCount} slides`} expandId="studio">
					<DeckPreview
						options={options}
						sample={data.sample}
						drawn={data.drawn}
						frame="tile"
						className="live-host relative m-0 aspect-video w-full overflow-hidden"
						aria-label={`Slide ${data.slideNumber} of the Studio's welcome deck, rendered by Lattice`}
					/>
			</LiveFrame>
			<p className="m-0 mt-3 text-[13px] text-muted-foreground">
				This is the deck the Studio opens on. Edit any slide, or start your own.
			</p>
		</div>
	);
}
