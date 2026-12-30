import { cn } from '@/lib/utils';

export interface PreviewFailure {
	/** A slide is still on screen and correct; only what comes after it fails. The card is then a bar above it. */
	overSlide: boolean;
	/** The preview stopped answering, rather than failed. */
	stalled: boolean;
	/** What failed, in words an author can act on. */
	why: string;
	/** The engine failed again after Retry (DeckPreview `reloadNeeded`). */
	reloadNeeded: boolean;
	/** This page is already the reload the card asked for. */
	reloaded: boolean;
	/** A part of the app the slide needs was lost, and only a reload is sure to bring it. */
	partLost: boolean;
	/** A reload keeps this host's work. */
	canReload: boolean;
}

/** The engine failed after Retry: what is left to try, said on the bar and on the full card. */
function lastWays({ canReload, reloaded, overSlide }: PreviewFailure): string {
	if (canReload && reloaded)
		return overSlide
			? 'The slide engine still did not load after a reload. Close this tab and open the page again.'
			: 'This preview couldn’t render — the slide engine still did not load after a reload; close this tab and open the page again.';
	if (canReload)
		return overSlide
			? 'The slide engine still did not load. Reload, or open the page in a new tab.'
			: 'This preview couldn’t render — the slide engine still did not load; reload, or open the page in a new tab.';
	return overSlide
		? 'The slide engine still did not load. Save your work, then reload or open a new tab.'
		: 'This preview couldn’t render — the slide engine still did not load; save your work, then reload the page or open it in a new tab.';
}

function failureText(failure: PreviewFailure): string {
	if (failure.reloadNeeded) return lastWays(failure);
	// Short, so the bar stays one row.
	if (failure.overSlide) return failure.stalled ? 'The preview stopped loading, so edits will not show here.' : 'The slide engine did not load, so edits will not show here.';
	// The usual words for a lost part ask for a reload, which would cost this host its work.
	if (failure.partLost && !failure.canReload) return 'This preview couldn’t render — part of the app did not load; save your work, then Retry or reload the page.';
	return failure.why ? `This preview couldn’t render — ${failure.why.replace(/\.$/, '')}.` : 'This preview couldn’t render.';
}

/**
 * What a preview shows when its slide cannot be drawn (#1164): why, and the one button that can help. It lies over the parked
 * frame, so a preview that never draws reads as a failure one can recover from, not a dead blank.
 */
export function PreviewFailedCard({ failure, onRetry, onReload }: { failure: PreviewFailure; onRetry: () => void; onReload: () => void }) {
	const { canReload, reloadNeeded, reloaded, partLost, overSlide } = failure;
	const reload = canReload && (reloadNeeded || partLost);
	return (
		// The live-region role sits on the TEXT only, not the container, so a screen reader announces "couldn't render"
		// without sweeping the focusable button into the live-region update (which reads confusingly).
		<div className={cn('nacre-failed', overSlide && 'nacre-failed--bar')}>
			<span className="nacre-failed__text" role="status">
				{failureText(failure)}
			</span>
			{/* After a reload that did not help, no button: in Safari a reload or a page-opened tab fails the same way. */}
			{!(reloadNeeded && canReload && reloaded) && (
				<button type="button" className="nacre-failed__retry" onClick={reload ? onReload : onRetry}>
					{reload ? 'Reload' : 'Retry'}
				</button>
			)}
		</div>
	);
}
