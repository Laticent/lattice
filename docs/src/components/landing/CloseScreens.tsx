import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import { whenIdle } from '@/lib/when-idle';
import { BakedSlide, liveSample, useHomeBake } from './baked-slides';
import type { CloseScreen } from './close-slides';

export type CloseScreensData = {
	screens: CloseScreen[];
	/** Where the build put the home page's baked slides (scripts/bake-home-slides.mjs). */
	bakeBase: string;
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
};

// The close's three screens: each a real slide from a finished deck, in the reader's palette (it
// follows the palette picker), with `motion: on` so the lecture's diagram builds in.
//
// Baked at build time like every slide on the home page (baked-slides.tsx), so the close loads no engine.
//
// The screen frames, their fan and their power-on are CSS on `.cl-screen` (landing.css). A screen
// powers on only once its slide has painted (`cl-ready`), never on an empty frame: on its beat in
// the sequence when the slide is already there, at once when the slide comes late.
// Each screen's power-on beat, in ms after the close's sequence starts (landing.css `cl-on`).
const BEATS = [1050, 900, 1150];

function lightDelay(i: number): string {
	const at = Number(document.getElementById('cl')?.dataset.onAt);
	const beat = BEATS[i] ?? 0;
	return `${Number.isFinite(at) && at > 0 ? Math.max(0, beat - (performance.now() - at)) : beat}ms`;
}

// The order the screens draw in when staged: the center first, then the sides.
const ORDER = [1, 0, 2];
/** The three screens, as the bake names them. */
const CLOSE_BAKE_IDS = ['close-0', 'close-1', 'close-2'];

/** `staged`: preloading ahead of the reader, so draw one screen per idle moment (the engine boots
 *  once, then each slide is its own short task) instead of all three in one long stall. */
export default function CloseScreens({ data, staged }: { data: CloseScreensData; staged: boolean }) {
	const bake = useHomeBake(data.bakeBase, CLOSE_BAKE_IDS);
	const [lit, setLit] = React.useState<(string | null)[]>([null, null, null]);
	const [shown, setShown] = React.useState(1);
	// A baked screen is light work (no engine), so all three draw at once.
	const count = staged && bake.kind === 'live' ? shown : ORDER.length;
	const onFirst = React.useMemo(
		() =>
			[0, 1, 2].map((i) => () => {
				setLit((l) => (l[i] ? l : l.map((v, j) => (j === i ? lightDelay(i) : v))));
				whenIdle(() => setShown((n) => Math.max(n, ORDER.indexOf(i) + 2)));
			}),
		[],
	);
	const options = React.useMemo(
		() => ({ themeBase: data.themeBase, runtimeUrl: data.runtimeUrl, engineUrl: data.engineUrl, dagreUrl: data.dagreUrl }),
		[data.themeBase, data.runtimeUrl, data.engineUrl, data.dagreUrl],
	);
	const blank = <span className="block aspect-video w-full bg-card" />;
	const screen = (sc: CloseScreen, i: number) => {
		if (bake.kind === 'pending') return blank;
		if (bake.kind === 'ready') return <BakedSlide state={bake} id={`close-${i}`} deck={sc.deck} title={sc.room} frame="tile" onReady={onFirst[i]} />;
		if (ORDER.indexOf(i) >= count) return blank;
		const sample = liveSample(sc.deck);
		return <DeckPreview options={options} sample={sample} drawn={sc.drawn} active frame="tile" onFirstRender={onFirst[i]} className="live-host pointer-events-none relative m-0 aspect-video w-full overflow-hidden" aria-label={sc.room} />;
	};
	return (
		<>
			{data.screens.map((sc, i) => (
				// Decorative: the room links under the stage carry the same three decks, so the screens
				// stay out of the reading order instead of repeating them.
				<div
					key={sc.file}
					className={`cl-screen cl-s${i + 1}${lit[i] ? ' cl-ready' : ''}`}
					style={lit[i] ? ({ '--cl-light-at': lit[i] } as React.CSSProperties) : undefined}
					aria-hidden="true"
				>
					<div className="cl-glass" data-bake-id={`close-${i}`}>
						{screen(sc, i)}
					</div>
				</div>
			))}
		</>
	);
}
