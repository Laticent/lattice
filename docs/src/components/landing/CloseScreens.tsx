import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import type { CloseScreen } from './close-slides';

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
// Each screen is a pointer shortcut to its deck's PDF; the sentence under the stage carries the
// same three links for the keyboard and screen readers, so the screens stay out of both.
export default function CloseScreens({ data }: { data: CloseScreensData }) {
	const options = React.useMemo(
		() => ({ themeBase: data.themeBase, runtimeUrl: data.runtimeUrl, engineUrl: data.engineUrl, dagreUrl: data.dagreUrl, katexUrl: data.katexUrl }),
		[data.themeBase, data.runtimeUrl, data.engineUrl, data.dagreUrl, data.katexUrl],
	);
	return (
		<>
			{data.screens.map((sc, i) => (
				// Decorative: the room links under the stage carry the same three decks, so the screens
				// stay out of the reading order instead of repeating them.
				<div key={sc.file} className={`cl-screen cl-s${i + 1}`} aria-hidden="true">
					<DeckPreview options={options} sample={sc.deck} drawn={sc.drawn} active frame="tile" className="live-host pointer-events-none relative m-0 aspect-video w-full overflow-hidden" aria-label={sc.room} />
				</div>
			))}
		</>
	);
}
