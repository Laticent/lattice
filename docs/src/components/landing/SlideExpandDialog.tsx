import { XIcon } from 'lucide-react';
import * as React from 'react';
import DeckPreview from '@/components/DeckPreview';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { zoomKeyAction } from '@/lib/deck-nav';
import { attachPreviewZoom, type PreviewZoomHandle } from '@/lib/preview-zoom';
import { slideFrameStyle } from '@/lib/slide-frame';
import { BakedSlide, useHomeBake } from './baked-slides';
import { type EngineOptions, useEngineOptions } from './engine-options';
import type { ExpandSlide } from './slide-expand-bus';

const NO_IDS: readonly string[] = [];
/** Pixels an arrow key moves the zoomed slide. */
const KEY_PAN = 80;
/** The arrow shows more of the slide on its own side, so the slide moves the other way. */
const PAN_KEYS: Record<string, [number, number]> = {
	ArrowLeft: [KEY_PAN, 0],
	ArrowRight: [-KEY_PAN, 0],
	ArrowUp: [0, KEY_PAN],
	ArrowDown: [0, -KEY_PAN],
};

// The expanded slide: the site's shared dialog (#15), the slide drawn large by the engine, never a
// picture: on the home page the build's own drawing of it (baked-slides.tsx, `bakeId`), elsewhere
// live through the same <DeckPreview> bridge every frame uses. Loaded by SlideExpand
// on the first click, so none of it is startup JavaScript. Escape, a tap outside and the close
// button dismiss it; focus goes back to the frame's button (SlideExpand), not to the page top.
//
// ZOOM (owner, #3765): on a portrait phone the dialog is no wider than the frame, so the slide's
// text stays about 4px tall. The Studio's own pinch zoom (lib/preview-zoom.ts, the kernel in
// present-transport.mjs) is attached to the slide: a pinch, Ctrl+scroll or a trackpad pinch zooms
// up to 4x, and a drag pans. The keys +, - and 0 zoom as they do in the Studio, and the arrows pan.
// The slide's iframe takes no pointer events here (it is a static slide), so the gesture reaches the
// zoom surface instead of the slide's own document. That is a class here, not a rule in landing.css:
// the Craft Lab opens this dialog on pages that do not load landing.css.

// The renderer's own option fields, so a docs lab can pass its options straight through.
export type SlideExpandDialogData = EngineOptions & {
	/** The home page's baked slides (scripts/bake-home-slides.mjs), for a slide that names a `bakeId`. */
	bakeBase?: string;
};

export default function SlideExpandDialog({
	data,
	slide,
	onClose,
}: {
	data: SlideExpandDialogData;
	slide: ExpandSlide;
	onClose: () => void;
}) {
	const options = useEngineOptions(data);
	const bake = useHomeBake(slide.bakeId ? data.bakeBase : undefined, slide.bakeId ? [slide.bakeId] : NO_IDS);
	// A callback ref, not useRef: the dialog's portal mounts its content one render after this
	// component, so an effect reading a ref on mount found nothing and never attached the zoom.
	const [view, setView] = React.useState<HTMLDivElement | null>(null);
	const zoomRef = React.useRef<PreviewZoomHandle | null>(null);
	const [zoomed, setZoomed] = React.useState(false);
	React.useEffect(() => {
		if (!view) return;
		const handle = attachPreviewZoom(view, {
			viewport: () => view,
			target: () => (view.firstElementChild as HTMLElement | null) ?? null,
			dragPans: true,
			onZoom: (scale) => setZoomed(scale > 1.01),
		});
		zoomRef.current = handle;
		return () => {
			zoomRef.current = null;
			handle.dispose();
		};
	}, [view]);
	const onKeyDown = (e: React.KeyboardEvent) => {
		const handle = zoomRef.current;
		if (!handle || e.defaultPrevented) return;
		// No target to judge: the helper stands down inside any dialog, and this one has no field to type in.
		const act = zoomKeyAction(e, null);
		if (act === 'reset') handle.reset();
		else if (act) handle.stepBy(act === 'in' ? 1 : -1);
		else if (PAN_KEYS[e.key] && handle.scale() > 1 && !e.metaKey && !e.ctrlKey && !e.altKey) handle.panBy(...PAN_KEYS[e.key]);
		else return;
		e.preventDefault();
	};
	// The width is capped by the window's HEIGHT too: the slide is 16:9 and the dialog's own
	// chrome (title row, hint row, padding) is under 8rem, so a phone held sideways (844x390)
	// fits the whole slide instead of pushing the title and close button off the screen. On a
	// screen under 30rem tall the hint row goes and the padding tightens, so the chrome is
	// 3.5rem and the slide gets most of the height (about 520px across on a sideways iPhone).
	// `max-h-dvh`: that sum already fits the window, and the shared dialog's cap (the window less 2rem) cut the slide.
	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogContent
				className="max-h-dvh max-w-[calc(100%-1rem)] gap-3 p-3 pt-13 sm:max-w-[min(92vw,1280px,calc((100dvh_-_8rem)_*_16_/_9))] sm:p-5 sm:pt-12 [@media(max-height:30rem)]:max-w-[min(92vw,calc((100dvh_-_3.5rem)_*_16_/_9))] [@media(max-height:30rem)]:p-2 [@media(max-height:30rem)]:pt-10"
				onKeyDown={onKeyDown}
				onCloseAutoFocus={(e) => e.preventDefault()}
				showCloseButton={false}
			>
				{/* A quiet close (owner, #3765: "simple and discrete"): a 16px glyph with no box, a ring
				    only for keyboard focus. The tap target stays 40px on a touch screen; only the glyph
				    shows. The shared corner button draws a 44px boxed control with a ring on open. */}
				<DialogClose
					aria-label="Close"
					className="absolute top-2 right-2 grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:text-[var(--text-heading)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] pointer-coarse:size-10 pointer-coarse:top-1 pointer-coarse:right-1"
				>
					<XIcon aria-hidden="true" className="size-4" />
				</DialogClose>
				<DialogTitle className={`absolute top-3.5 left-4 m-0 max-w-[calc(100%-4rem)] ${zoomed ? '[@media(max-height:30rem)]:max-w-[calc(100%-11.5rem)]' : ''} truncate font-[family-name:var(--font-body)] text-[14px] font-semibold tracking-normal text-[var(--text-heading)] sm:left-5`}>
					{slide.title}
				</DialogTitle>
				<div ref={setView} className={`slide-zoom relative overflow-hidden [&_iframe]:pointer-events-none ${zoomed ? 'cursor-grab active:cursor-grabbing' : ''}`}>
					{bake.kind === 'ready' && slide.bakeId ? (
						<BakedSlide state={bake} id={slide.bakeId} deck={slide.sample} title={`${slide.title}, rendered by Feybon`} frame="stage" className="live-host is-live relative m-0 aspect-video w-full overflow-hidden" />
					) : bake.kind === 'pending' ? (
						<div data-slide-frame style={slideFrameStyle('stage')} className="live-host relative m-0 aspect-video w-full overflow-hidden" />
					) : (
						<DeckPreview
								options={options}
								sample={slide.sample}
								drawn={slide.drawn}
								active
								frame="stage"
								paletteOverride={slide.paletteOverride}
								modeOverride={slide.modeOverride}
								extraTheme={slide.extraTheme}
								extraCss={slide.extraCss}
								{...(slide.slideIndex !== undefined
									? { slideIndex: slide.slideIndex, slideCount: slide.slideCount, slideMarkdown: slide.slideMarkdown }
									: {})}
								className="live-host relative m-0 aspect-video w-full overflow-hidden"
								aria-label={`${slide.title}, rendered by Feybon`}
							/>
					)}
				</div>
				{/* On a short screen the row has no height left under the slide, so "Fit the slide" moves up beside Close. */}
				<div className={`flex min-h-8 items-center justify-between gap-3 text-[13px] text-muted-foreground ${zoomed ? '[@media(max-height:30rem)]:absolute [@media(max-height:30rem)]:top-1.5 [@media(max-height:30rem)]:right-13' : '[@media(max-height:30rem)]:hidden'}`}>
					<span className="[@media(max-height:30rem)]:hidden">
						<span className="pointer-coarse:hidden">{zoomed ? 'Drag or use the arrow keys to move.' : 'Press + or - to zoom, or use Ctrl + scroll.'}</span>
						<span className="hidden pointer-coarse:inline">Pinch to zoom; drag to move.</span>
					</span>
					{zoomed ? (
						<button
							type="button"
							onClick={() => zoomRef.current?.reset()}
							className="min-h-8 rounded-md px-2 font-semibold text-[var(--accent)] hover:underline"
						>
							Fit the slide
						</button>
					) : null}
				</div>
			</DialogContent>
		</Dialog>
	);
}
