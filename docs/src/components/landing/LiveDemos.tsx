import * as React from 'react';
import type { VenueDemoData } from './VenueDemo';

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
