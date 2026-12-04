import * as React from 'react';
import { decide, readSignals } from '@/lib/prefetch-engine';
import type { CloseScreensData } from './CloseScreens';
import type { VenueDemoData } from './VenueDemo';
import { whenIdle } from './when-idle';

// The thin, EAGER half of the below-the-fold venue demo. The home page sits under an eager-JS
// ceiling (check-route-budget.mjs), and the demo's body (three DeckPreviews and the verdicts) costs
// more than it should load up front. So this module is all the page loads first: it waits until
// the demo is within about a screen (1000px) of the viewport, then imports the body with a dynamic
// import(), which the budget rightly does not count as eager.
//
// The island mounts `client:only` (index.astro): server-rendered, the body's markup would cost
// the page HTML for content a visitor only sees after scrolling. Until the body paints, a sized
// placeholder holds its space, so the page below does not jump when it arrives.

const VenueDemo = React.lazy(() => import('./VenueDemo'));
const CloseScreens = React.lazy(() => import('./CloseScreens'));

/** True once `ref` comes within `margin` of the viewport (and stays true). */
function useNear(ref: React.RefObject<HTMLElement | null>, margin = '1000px'): boolean {
	const [near, setNear] = React.useState(false);
	React.useEffect(() => {
		const el = ref.current;
		if (!el || near) return;
		if (typeof IntersectionObserver === 'undefined') {
			setNear(true);
			return;
		}
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					setNear(true);
					io.disconnect();
				}
			},
			{ rootMargin: margin },
		);
		io.observe(el);
		return () => io.disconnect();
	}, [ref, near, margin]);
	return near;
}

/** The space the demo takes before it paints: one 16:9 slide. */
export function DemoPlaceholder({ label }: { label: string }) {
	return (
		<div className="lx-ui min-w-0" aria-busy="true">
			<span className="sr-only">{label}</span>
			<div className="aspect-video w-full max-w-[720px] rounded-xl border border-border bg-card" />
		</div>
	);
}

function Deferred({ label, children }: { label: string; children: React.ReactNode }) {
	const ref = React.useRef<HTMLDivElement>(null);
	const near = useNear(ref);
	const placeholder = <DemoPlaceholder label={label} />;
	return (
		<div ref={ref} className="min-w-0">
			{near ? <React.Suspense fallback={placeholder}>{children}</React.Suspense> : placeholder}
		</div>
	);
}

export function VenueDemoLive({ data }: { data: VenueDemoData }) {
	return (
		<Deferred label="Loading the venue demo">
			<VenueDemo data={data} />
		</Deferred>
	);
}

/**
 * True once the page has loaded and the browser is idle: the close preloads its live slides then,
 * long before a reader scrolls down. Never under a Save-Data, reduced-data or 2G signal
 * (prefetch-engine.ts `decide`, the funnel's own rule); the near-view backstop still applies there.
 */
function useIdleAfterLoad(): boolean {
	const [idle, setIdle] = React.useState(false);
	React.useEffect(() => {
		if (decide(readSignals(), true) === 'off') return;
		let cancel = () => {};
		const go = () => {
			cancel = whenIdle(() => setIdle(true));
		};
		if (document.readyState === 'complete') go();
		else window.addEventListener('load', go, { once: true });
		return () => {
			window.removeEventListener('load', go);
			cancel();
		};
	}, []);
	return idle;
}

/** The close's three live screens (sections.tsx `Close`). Until the body loads, three blank screens
 *  hold the fan, so the stage never jumps and the power-on has something to light. */
export function CloseScreensLive({ data }: { data: CloseScreensData }) {
	// The wrapper is `display: contents` (the screens must be the stage's own grid items), and a box-less
	// element never intersects; so the observer watches a sentinel that fills the stage instead.
	const ref = React.useRef<HTMLSpanElement>(null);
	// Preloaded live, never a poster: a phone needs seconds to boot the engine and draw three live
	// slides, so they render once the page has loaded and the browser is idle, long before a reader
	// scrolls down; one slide per idle moment (CloseScreens `staged`), so no single task stalls the
	// hero sketch for long. Three viewports ahead is the backstop, and it draws the rest at once.
	// The engine bundle itself is already in the HTTP cache (EngineWarm, allowEager).
	const idle = useIdleAfterLoad();
	const close = useNear(ref, '300% 0px');
	const near = close || idle;
	const blank = (
		<>
			{[1, 2, 3].map((i) => (
				<span key={i} className={`cl-screen cl-s${i}`} aria-hidden="true">
					<span className="cl-glass block aspect-video w-full bg-card" />
				</span>
			))}
		</>
	);
	return (
		<div className="contents">
			<span ref={ref} className="pointer-events-none absolute inset-0" aria-hidden="true" />
			{near ? (
				<React.Suspense fallback={blank}>
					<CloseScreens data={data} staged={!close} />
				</React.Suspense>
			) : (
				blank
			)}
		</div>
	);
}
