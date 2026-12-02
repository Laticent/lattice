import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';

// The hero demo's third beat: the live slide, rendered by the engine through the shared
// <DeckPreview> bridge (never a second renderer). The Studio-window chrome around it is static
// markup in index.astro and HeroCopy.tsx. Until the engine draws, the host shows the shared
// skeleton (landing.css), and the slide's frame stays transparent until it has painted
// (single-slide-render). On that paint this island sets `data-painted` on the closest
// `[data-hero-demo]`, which plays the drawn Apply's press, so the demo's last beat lands on
// the slide appearing (engineering/decisions/2026-12-02-home-redesign.md §3, §8).

export type HeroData = {
	sample: string;
	drawn: boolean;
	componentName: string;
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
	katexUrl: string;
};

export default function HeroPreview({ data }: { data: HeroData }) {
	const ref = React.useRef<HTMLDivElement>(null);
	// katexUrl is threaded from index.astro so a hero sample's math is styled from our own
	// origin; a ```mermaid fence needs no URL (the runtime's plugin host loads the diagram
	// library from beside `runtimeUrl`). There is no CDN fallback behind any of it.
	const options = React.useMemo(
		() => ({
			themeBase: data.themeBase,
			runtimeUrl: data.runtimeUrl,
			engineUrl: data.engineUrl,
			dagreUrl: data.dagreUrl,
			katexUrl: data.katexUrl,
		}),
		[data.themeBase, data.runtimeUrl, data.engineUrl, data.dagreUrl, data.katexUrl],
	);

	const markPainted = React.useCallback(() => {
		ref.current?.closest('[data-hero-demo]')?.setAttribute('data-painted', '');
	}, []);

	return (
		<div ref={ref} className="lx-ui min-w-0">
			<DeckPreview
				options={options}
				sample={data.sample}
				drawn={data.drawn}
				active
				frame="stage"
				onPaint={markPainted}
				className="live-host relative m-0 aspect-video w-full overflow-hidden"
				aria-label={`A ${data.componentName} slide rendered by Lattice`}
			/>
		</div>
	);
}
