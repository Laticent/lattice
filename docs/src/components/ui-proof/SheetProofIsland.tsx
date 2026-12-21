import { lazy, Suspense } from 'react';

/**
 * The /proto/sheet/ island. Any page that loads the kit's sheet sends Rollup's shared-chunk split another way, and this
 * one adds about 0.85 KB gz to the Studio's eager JavaScript with no change to the Studio, lazily loaded or not (#4421,
 * measured with check-route-budget's measure(); declared in docs/route-budget.d/4421-ui-kit-slice-4.md). The owner chose
 * to pay it, so a real iPhone can check the sheet on the PR preview.
 */
const SheetProof = lazy(() => import('./SheetProof'));

export default function SheetProofIsland() {
	return (
		<Suspense fallback={null}>
			<SheetProof />
		</Suspense>
	);
}
