import * as React from 'react';
import { docLensEligibility, type LensProjection, openDoc } from '@/lib/lente-host';
import { latticeCutAdapter } from '../../../../../lib/core/lente-cut.mjs';
import { SLIDE_SEP } from '../deck-ops';

/**
 * Present's reader gate: the deck as the export reads it (lib/core/lente-cut.mjs), the one every reader gate asks.
 * Membership honors a lens's `select`, and an approval is checked under v2 or the old rule (Lente note §4).
 * `authoredFrontMatter` is the front matter as written, when the shown one carries a preview: a venue or finish
 * preview is not an edit, and must not read as drift. Every lens's eligibility is computed once per edit, so a render
 * hashes nothing (an approval hash reads the whole deck).
 */
export function useLensEligibility(authoredFrontMatter: string | undefined, shownFrontMatter: string, slides: string[]) {
	const gateFrontMatter = authoredFrontMatter ?? shownFrontMatter;
	const lensDoc = React.useMemo(() => openDoc(latticeCutAdapter, gateFrontMatter + slides.join(SLIDE_SEP)), [gateFrontMatter, slides]);
	const eligibility = React.useMemo(() => new Map(lensDoc.registry.lenses.map((l) => [l.id, docLensEligibility(lensDoc, l.id)])), [lensDoc]);
	const eligibilityOf = React.useCallback((id: string): LensProjection => eligibility.get(id) ?? { status: 'unavailable', reason: 'unknown' }, [eligibility]);
	return { lensDoc, eligibilityOf };
}
