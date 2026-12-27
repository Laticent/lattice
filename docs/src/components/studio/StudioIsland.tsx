import './studio-boot';
import { type ComponentProps, StrictMode, useEffect, useMemo, useState } from 'react';
import { noteError } from '@/lib/crash-sentinel';
import { startDeviceGate } from '@/lib/device-gate';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { withUnpackedNames } from './lint-vocab-names';
import StudioShell from './StudioShell.tsx';

// Astro mounts this wrapper — not StudioShell directly — so StrictMode is an
// ANCESTOR of the shell. That matters: StrictMode only double-invokes the
// components rendered INSIDE it, so wrapping here (rather than inside
// StudioShell's own return) is what makes the shell's own top-level effects
// double-mount in dev. That double-mount surfaces any effect that adds a
// listener / timer / subscription without a matching cleanup return — the
// "doesn't unmount cleanly" leak no lint rule catches. StrictMode renders
// nothing and is a no-op in production builds, so shipping it on the island
// costs nothing at runtime.
// The device gate (device-capability-tiers §6): shows the decline screen over the Studio and Present when the tier reads
// "unsupported". Started here, at the island's module load, so it adds no tag to the Studio's HTML; the Studio's warm-up
// decides the tier.
if (typeof document !== 'undefined') startDeviceGate();

declare global {
	interface Window {
		/** Settles once the page's whole stylesheet is in, or has failed (scripts/lib/opening-css.mjs). */
		__studioSheet?: Promise<void>;
	}
}

// THE APP WAITS FOR THE PAGE'S WHOLE STYLESHEET. The page paints on the part of it the opening screen uses, and the rest
// follows without blocking (scripts/split-opening-css.mjs), so it can still be on the wire when the app's code is in. Until
// then the opening screen stays. A sheet that fails counts as in, and a page that was not split never waits. The wait is here
// and not an `await` in studio-boot.ts: that one made the bundler cut the app into 276 more files.
const awaitsSheet = () => window.__studioSheet !== undefined && document.querySelector<HTMLLinkElement>('#studio-sheet')?.media === 'print';

export default function StudioIsland(props: ComponentProps<typeof StudioShell>) {
	const [waiting, setWaiting] = useState(awaitsSheet);
	useEffect(() => {
		if (waiting) void window.__studioSheet?.then(() => setWaiting(false));
	}, [waiting]);
	// The page ships the lint vocab's value lists packed into one string (HTML budget —
	// lint-vocab-names.ts); every consumer below reads arrays. Memoized so the shell sees
	// ONE vocab object for the island's life, as it did when the prop arrived as-is.
	const lintVocab = useMemo(() => withUnpackedNames(props.lintVocab), [props.lintVocab]);
	// The boundary is the ISLAND-LEVEL backstop: a throw anywhere in the shell (render,
	// a lifecycle, an effect / its cleanup) lands here as a recoverable card instead of
	// unmounting the whole client:only island to a white screen. A tighter boundary
	// around the live preview (StudioShell) keeps the editor + toolbar alive on the
	// common case — a preview fault — so this whole-shell fallback is the last resort.
	return (
		<StrictMode>
			{/* onError hands the fault to the crash sentinel. A boundary catch never
			    reaches `window.onerror`, so the recorder would otherwise have no idea
			    the whole shell had just come down — and this is the fault most likely
			    to precede the user reloading. */}
			<ErrorBoundary label="Feybon Studio" onError={(err) => noteError(err, 'studio boundary')}>
				{waiting ? null : <StudioShell {...props} lintVocab={lintVocab} />}
			</ErrorBoundary>
		</StrictMode>
	);
}
