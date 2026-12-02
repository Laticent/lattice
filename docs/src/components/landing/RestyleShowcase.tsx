import * as React from 'react';
import { nextIndex, type Palette } from '@/lib/restyle-carousel';
import { slideFrameStyle } from '@/lib/slide-frame';
import { createSingleSlideRenderer } from '@/playground/single-slide-render';
import { LiveFrame } from './LiveFrame';
import { registerExpand } from './slide-expand-bus';

// "Your brand, one line": one slide re-rendered live through every palette,
// auto-advancing. The swatch rail + the active-name readout are React (shadcn-
// styled buttons in a tablist); the live render WRAPS the shared engine bridge.
// Behavior preserved from the old inline IIFE: 2.6s auto-cycle, pause on hover,
// stop on manual select / focus, respect prefers-reduced-motion, lazy start when
// scrolled into view, and re-render on the global mode (light/dark) change.
// The 2026-11 polish pass added what the heading promises but the demo never showed:
// the LINE. A front-matter strip above the slide names the `theme:` value as it
// changes, so "change one line" is visible rather than claimed. A per-slide Light/Dark
// switch and a `color-mode:` chip were tried and cut: together they cost about 0.5KB gz
// on a home route already at its eagerJsGz ceiling (check:route-budget); the site
// header's light/dark toggle re-renders this slide instead.

const CYCLE_MS = 2600;

export type RestyleData = {
	sample: string;
	drawn: boolean;
	palettes: Palette[];
	themeBase: string;
	runtimeUrl: string;
	engineUrl: string;
	dagreUrl: string;
	katexUrl: string;
};

export default function RestyleShowcase({ data }: { data: RestyleData }) {
	const { palettes } = data;
	const [idx, setIdx] = React.useState(0);
	const stageRef = React.useRef<HTMLDivElement>(null);
	const engineRef = React.useRef(
		createSingleSlideRenderer({
			themeBase: data.themeBase,
			runtimeUrl: data.runtimeUrl,
			engineUrl: data.engineUrl,
			dagreUrl: data.dagreUrl,
			katexUrl: data.katexUrl,
		}),
	);

	const idxRef = React.useRef(idx);
	idxRef.current = idx;

	const startedRef = React.useRef(false); // lazy: don't render/cycle until in view
	const pausedRef = React.useRef(false); // hover-pause (keeps the timer, skips ticks)
	const timerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
	const reduceMotion = React.useRef(
		typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
	);

	const renderAt = React.useCallback(
		(i: number) => {
			const host = stageRef.current;
			const pal = palettes[i];
			if (!host || !pal) return;
			// RENDERS IN FLIGHT, on the stage: two clicks can overlap, and the older render may finish late and stand
			// down (single-slide-render.ts `newerOwns`), which changes nothing on screen. This count is how a reader of
			// the page, e2e/restyle-overlap.spec.ts included, knows every render has finished rather than guessing.
			host.dataset.rendersPending = String(Number(host.dataset.rendersPending ?? 0) + 1);
			void engineRef.current.renderInto(host, data.sample, data.drawn, pal.name).finally(() => {
				host.dataset.rendersPending = String(Math.max(0, Number(host.dataset.rendersPending ?? 1) - 1));
			});
		},
		[palettes, data.sample, data.drawn],
	);

	const stop = React.useCallback(() => {
		if (timerRef.current) {
			clearInterval(timerRef.current);
			timerRef.current = null;
		}
	}, []);

	const start = React.useCallback(() => {
		if (reduceMotion.current || timerRef.current || palettes.length <= 1) return;
		timerRef.current = setInterval(() => {
			if (pausedRef.current) return;
			const next = nextIndex(idxRef.current, palettes.length);
			setIdx(next);
			renderAt(next);
		}, CYCLE_MS);
	}, [palettes.length, renderAt]);

	// Manual select: stop auto-cycling, jump + render.
	const select = (i: number) => {
		stop();
		setIdx(i);
		renderAt(i);
	};

	// Lazy start: render slide 0 + begin cycling when the stage scrolls into view.
	React.useEffect(() => {
		const host = stageRef.current;
		if (!host) return;
		let canceled = false;
		const begin = () => {
			if (startedRef.current) return;
			startedRef.current = true;
			// Kick the theme CSS fetch off in PARALLEL with the engine-bundle load
			// (not behind it) — same fix as DeckPreview.tsx's paint().
			engineRef.current.prefetchTheme?.(palettes[idxRef.current]?.name);
			engineRef.current.whenReady().then(() => {
				if (canceled) return;
				renderAt(idxRef.current);
				start();
			});
		};
		let io: IntersectionObserver | null = null;
		if ('IntersectionObserver' in window) {
			io = new IntersectionObserver(
				(entries) => {
					if (entries.some((e) => e.isIntersecting)) {
						io?.disconnect();
						begin();
					}
				},
				{ rootMargin: '1000px' },
			);
			io.observe(host);
		} else {
			begin();
		}
		return () => {
			canceled = true;
			io?.disconnect();
			stop();
		};
	}, [renderAt, start, stop, palettes]);

	// Re-render the current palette on a global mode (light/dark) flip.
	React.useEffect(() => {
		const root = document.documentElement;
		let t: ReturnType<typeof setTimeout>;
		const obs = new MutationObserver(() => {
			if (!startedRef.current) return;
			clearTimeout(t);
			t = setTimeout(() => renderAt(idxRef.current), 80);
		});
		obs.observe(root, { attributes: true, attributeFilter: ['data-palette', 'data-mode'] });
		return () => {
			clearTimeout(t);
			obs.disconnect();
		};
	}, [renderAt]);

	// Release the renderer's per-host ResizeObserver + scaleTargets entry on unmount
	// (mount-once). Page-lifetime like FieldCardsLive — doesn't churn — but disposing
	// keeps the renderer from rooting its iframe past unmount. Matches DeckPreview.
	React.useEffect(() => () => engineRef.current.dispose(), []);

	const active = palettes[idx];

	// The frame expands the slide in the palette showing when it was tapped.
	React.useEffect(
		() =>
			registerExpand('restyle', () => {
				const p = palettes[idxRef.current];
				return p ? { title: `theme: ${p.name}`, sample: data.sample, drawn: data.drawn, paletteOverride: p.name } : null;
			}),
		[palettes, data.sample, data.drawn],
	);

	// Pause the auto-cycle while the pointer is over the live stage; resume on
	// leave. Bound to the figure (which carries a role), so no static element
	// gains interactivity. Keyboard users stop the cycle by focusing a swatch.
	const pause = () => {
		pausedRef.current = true;
	};
	const resume = () => {
		pausedRef.current = false;
	};

	return (
		<div className="lx-ui mx-auto max-w-[860px]">
			{/* The shared LiveFrame. Its caption bar carries the deck setting that changes, so the
			    reader sees the one line and the slide it restyles together; the setting reserves
			    the width of the longest line, "theme: a11y-achromatopsia", so nothing moves as the
			    cycle advances. The pointer over the frame pauses the cycle. */}
			<LiveFrame
				title={<span className="max-sm:sr-only">Deck settings</span>}
				meta={
					<code className="inline-block min-w-[26ch] text-right font-mono text-[12.5px] text-foreground">
						theme: <span className="font-semibold text-primary">{active?.name ?? ''}</span>
					</code>
				}
				expandId="restyle"
				onMouseEnter={pause}
				onMouseLeave={resume}
			>
				<div
					ref={stageRef}
					role="img"
					// The shared SLIDE FRAME (docs/src/lib/slide-frame.ts): no radius, border or
					// background of its own, so the slide shows the deck's own corner.
					data-slide-frame
					style={slideFrameStyle('tile')}
					className="live-host relative m-0 aspect-video w-full overflow-hidden"
					aria-label="A slide re-rendered through the selected palette"
				/>
			</LiveFrame>
			{/* The palette name sits on its OWN line under the swatches, never beside
			    them. Beside them, a long name ("A11y Achromatopsia") took width from
			    the swatch row, so the swatches re-wrapped as the cycle advanced and the
			    name ran off a phone's edge (seen on iPhone, 2026-10-28). On its own line
			    with its height reserved, nothing moves whatever the name's length. */}
			<div className="mt-[18px] flex flex-col items-start gap-3">
				<div
					className="flex flex-wrap items-center gap-0.5"
					role="tablist"
					aria-label="Choose a palette"
					onFocusCapture={stop}
					onMouseEnter={pause}
					onMouseLeave={resume}
				>
					{palettes.map((p, i) => (
						<React.Fragment key={p.name}>
							{/* The color-blind-safe palettes come last (index.astro orders them), and this
							    label opens their run. On a phone it takes a line of its own, so the run is a
							    labeled row instead of a label stranded mid-row (owner review, #3765). */}
							{p.a11y && !palettes[i - 1]?.a11y && (
								<span
									aria-hidden="true"
									className="basis-full pt-2 pb-0.5 text-[12.5px] font-medium text-muted-foreground sm:ml-3 sm:mr-1 sm:basis-auto sm:p-0"
								>
									Color-blind safe
								</span>
							)}
							<button
								type="button"
								role="tab"
								aria-label={p.label}
								aria-selected={i === idx}
								title={p.label}
								onClick={() => select(i)}
								// The button is the tap area (34px, 44px on touch); the dot inside is the
								// swatch (landing.css). `fill` / `fillDark` are built in index.astro from three
								// of the palette's own colors per mode, because ten palettes share a near-black
								// light accent. A fixture without them shows the accent.
								className="restyle-swatch-btn"
								style={
									{
										'--sw-l': p.fill ?? p.accent,
										'--sw-d': p.fillDark ?? p.fill ?? p.accent,
									} as React.CSSProperties
								}
							>
								<span aria-hidden="true" className="restyle-swatch" />
							</button>
						</React.Fragment>
					))}
				</div>
				<p
					className="m-0 min-h-[1.5em] max-w-full truncate text-[15px] leading-[1.5] font-semibold text-[var(--text-heading)]"
					aria-live="polite"
				>
					{active?.label ?? ''}
				</p>
			</div>
		</div>
	);
}
