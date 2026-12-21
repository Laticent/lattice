import { lazy, Suspense } from 'react';

declare const __LATTICE_E2E_HOOKS__: boolean | undefined;
const E2E_HOOKS = typeof __LATTICE_E2E_HOOKS__ !== 'undefined' && __LATTICE_E2E_HOOKS__;

/**
 * The /proto/sheet/ and /proto/sheet-page/ island: the proof drawer and dialog in the end-to-end build only. Any page in
 * the shipped site that loads the kit's sheet sends Rollup's shared-chunk split another way, and that grew the Studio's
 * eager JavaScript by about 0.85 KB gz with no change to the Studio (#4421, measured with check-route-budget's measure(),
 * lazily loaded or not). The e2e build is what the webkit-phone e2e and the iOS Simulator probes serve
 * (platform-suites.yml builds `build:e2e`). With the flag off, the import is dead code and the shipped page loads no sheet.
 */
const SheetProof = E2E_HOOKS ? lazy(() => import('./SheetProof')) : null;

export default function SheetProofIsland() {
	if (!SheetProof) return <p>This proof runs in the end-to-end build only.</p>;
	return (
		<Suspense fallback={null}>
			<SheetProof />
		</Suspense>
	);
}
