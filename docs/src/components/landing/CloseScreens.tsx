import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import type { CloseScreen } from './close-slides';
import { whenIdle } from './when-idle';

export type CloseScreensData = {
	screens: CloseScreen[];
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
	katexUrl: string;
};

// The close's three screens, live: each a real slide from a finished deck, drawn by the engine in
// the reader's palette (it follows the palette picker), with `motion: on` so a diagram builds in.
// The screen frames, their fan and their power-on are CSS on `.cl-screen` (landing.css).
// A screen powers on only once its slide has painted (`cl-ready`), never on an empty frame: on its
// beat in the sequence when the slide is already there, at once when the slide comes late.
// Each screen's power-on beat, in ms after the close's sequence starts (landing.css `cl-on`).
const BEATS = [1050, 900, 1150];

function lightDelay(i: number): string {
	const at = Number(document.getElementById('cl')?.dataset.onAt);
	const beat = BEATS[i] ?? 0;
	return `${Number.isFinite(at) && at > 0 ? Math.max(0, beat - (performance.now() - at)) : beat}ms`;
}

// The order the screens draw in when staged: the center first, then the sides.
const ORDER = [1, 0, 2];

/** `staged`: preloading ahead of the reader, so draw one screen per idle moment (the engine boots
 *  once, then each slide is its own short task) instead of all three in one long stall. */
export default function CloseScreens({ data, staged }: { data: CloseScreensData; staged: boolean }) {
	const [lit, setLit] = React.useState<(string | null)[]>([null, null, null]);
	const [shown, setShown] = React.useState(1);
	const count = staged ? shown : ORDER.length;
	const onFirst = React.useMemo(
		() =>
			[0, 1, 2].map((i) => () => {
				setLit((l) => (l[i] ? l : l.map((v, j) => (j === i ? lightDelay(i) : v))));
				whenIdle(() => setShown((n) => Math.max(n, ORDER.indexOf(i) + 2)));
			}),
		[],
	);
	const options = React.useMemo(
		() => ({ themeBase: data.themeBase, runtimeUrl: data.runtimeUrl, engineUrl: data.engineUrl, dagreUrl: data.dagreUrl, katexUrl: data.katexUrl }),
		[data.themeBase, data.runtimeUrl, data.engineUrl, data.dagreUrl, data.katexUrl],
	);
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
					<div className="cl-glass">
						{ORDER.indexOf(i) >= count ? <span className="block aspect-video w-full bg-card" /> : <DeckPreview options={options} sample={sc.deck} drawn={sc.drawn} active frame="tile" onFirstRender={onFirst[i]} className="live-host pointer-events-none relative m-0 aspect-video w-full overflow-hidden" aria-label={sc.room} />}
					</div>
				</div>
			))}
		</>
	);
}
