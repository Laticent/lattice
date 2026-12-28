import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import { BakedSlide, liveSample, useHomeBake } from './baked-slides';
import { DESIGN_EXPAND_ID, DESIGN_LAYOUTS, designSlide } from './room-decks';
import { registerExpand } from './slide-expand-bus';
import { whenIdle } from './when-idle';

// The Thursday scene's "after" (home story, "Slide two. They get it in seconds."): the memo's slide
// in three layouts, and three labeled radios to switch between them. Change the design, keep the
// idea: the three slides are ONE body under three `@meta` lines (room-decks.ts `DESIGN_LAYOUTS`).
// Each is the engine's own render, drawn at build time like every slide on the home page
// (baked-slides.tsx; <DeckPreview> is the fallback).
//
// The frame around it is the page's own HTML (sections.tsx `MemoToSlide`): the caption bar with the
// three radios in it, and the 16:9 stage. So nothing on the page moves when this loads, and this
// island brings no control code: the radios are the browser's, hidden until this marks the frame
// ready, which it does when the slide on show is in. It fills the stage with the three slides,
// stacked, and shows the one the checked radio names. The slide on show is drawn first; the other two
// follow once it is in, so a switch loads nothing and moves nothing.

export type DesignDemoData = {
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
	/** Where the build put the home page's baked slides (scripts/bake-home-slides.mjs). */
	bakeBase: string;
};

/** The three slides, as the bake names them (`design-<id>`). */
const SLIDES = DESIGN_LAYOUTS.map((l) => ({ ...l, bakeId: `design-${l.id}`, deck: designSlide(l.meta) }));
const DESIGN_BAKE_IDS = SLIDES.map((s) => s.bakeId);

export default function DesignDemo({ data }: { data: DesignDemoData }) {
	const options = React.useMemo(
		() => ({
			themeBase: data.themeBase,
			runtimeUrl: data.runtimeUrl,
			engineUrl: data.engineUrl,
			dagreUrl: data.dagreUrl,
		}),
		[data.themeBase, data.runtimeUrl, data.engineUrl, data.dagreUrl],
	);
	const bake = useHomeBake(data.bakeBase, DESIGN_BAKE_IDS);
	const [on, setOn] = React.useState<string>(SLIDES[0].id);
	const shown = React.useRef(on);
	shown.current = on;
	const root = React.useRef<HTMLDivElement>(null);
	// The slide on show is drawn first. The other two follow once it is in and the browser is idle, or at
	// the first sign that a reader may switch (a press, focus or a choice in the frame). Three frames at
	// once kept the one a reader sees waiting on the two they do not: on a phone at a quarter of this
	// machine's speed it landed half a second later (engineering/decisions/2026-12-04-home-story-plan.md §16.4).
	const [rest, setRest] = React.useState(false);
	const [slideIn, setSlideIn] = React.useState(false);
	const idle = React.useRef<(() => void) | null>(null);
	const firstIn = React.useCallback(() => {
		setSlideIn(true);
		idle.current ??= whenIdle(() => setRest(true));
	}, []);
	React.useEffect(() => () => idle.current?.(), []);
	// With a slide to switch and to expand, mark the frame ready: that shows its switch, its expand button
	// and its tap layer (landing.css `.ds-frame`). While the slides load, or when none can be drawn, the
	// frame offers none of them, and a failed slide's own Retry button takes the press.
	React.useLayoutEffect(() => {
		const frame = root.current?.closest('.live-frame');
		if (!frame || !slideIn) return;
		frame.setAttribute('data-ready', '');
		return () => frame.removeAttribute('data-ready');
	}, [slideIn]);
	// The frame and its switch are the page's, not this island's. Take up the choice the radios hold (the
	// browser puts back the one a reader left, on the way back to the page), and follow each later one.
	React.useLayoutEffect(() => {
		const frame = root.current?.closest('.live-frame');
		if (!frame) return;
		const read = () => {
			const value = frame.querySelector<HTMLInputElement>('.ds-pick input:checked')?.value;
			const slide = SLIDES.find((s) => s.id === value);
			if (slide) setOn(slide.id);
		};
		// WebKit does not count a radio that an arrow key moved to as focused by the keyboard
		// (`:focus-visible`), so the ring would vanish on the first arrow. Say it for the browser: an arrow
		// key in the switch turns the ring on for the focused radio, a pointer turns it off
		// (landing.css `[data-keys]`).
		const keys = (e: Event) => {
			const arrow = (e as KeyboardEvent).key?.startsWith('Arrow');
			if (arrow && (e.target as Element).closest('.ds-pick')) frame.setAttribute('data-keys', '');
		};
		const pointer = () => {
			frame.removeAttribute('data-keys');
			setRest(true);
		};
		const choice = () => {
			read();
			setRest(true);
		};
		const focus = () => setRest(true);
		read();
		frame.addEventListener('change', choice);
		frame.addEventListener('keydown', keys);
		frame.addEventListener('pointerdown', pointer);
		frame.addEventListener('focusin', focus);
		return () => {
			frame.removeEventListener('change', choice);
			frame.removeEventListener('keydown', keys);
			frame.removeEventListener('pointerdown', pointer);
			frame.removeEventListener('focusin', focus);
			frame.removeAttribute('data-keys');
		};
	}, []);
	// Expanding opens the layout on show.
	React.useEffect(
		() =>
			registerExpand(DESIGN_EXPAND_ID, () => {
				const s = SLIDES.find((x) => x.id === shown.current) ?? SLIDES[0];
				return { title: `After · one slide · ${s.label}`, sample: s.deck, drawn: false, bakeId: s.bakeId };
			}),
		[],
	);
	// The slide draws its own one-pixel edge, and the box that clips it can end on a fraction of a pixel.
	// Where the two round apart the bottom line was cut (at 820 px, for one): a pixel of room keeps it.
	const host = 'live-host relative m-0 aspect-video w-full overflow-clip [overflow-clip-margin:1px]';
	return (
		<div ref={root} className="contents">
			{SLIDES.map((s) => {
				const title = `The memo as one slide, in the ${s.label.toLowerCase()} layout`;
				return (
					// Once drawn, a layout stays drawn, so a switch shows a finished slide at once; `inert` keeps the
					// two not on show away from assistive tech. `data-bake-id` names the frame for the bake script.
					<div key={s.id} data-bake-id={s.bakeId} className="ds-layer" data-on={s.id === on ? '' : undefined} inert={s.id !== on}>
						{bake.kind === 'pending' || !(rest || s.id === on) ? (
							<div className={host} />
						) : bake.kind === 'ready' ? (
							<BakedSlide state={bake} id={s.bakeId} deck={s.deck} title={title} frame="tile" className={`${host} is-live`} onReady={firstIn} />
						) : (
							<DeckPreview options={options} sample={liveSample(s.deck)} drawn={false} active frame="tile" className={host} aria-label={title} onFirstRender={firstIn} />
						)}
					</div>
				);
			})}
		</div>
	);
}
