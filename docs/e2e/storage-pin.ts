/**
 * What every e2e context starts with in localStorage: the config's `use.storageState` (playwright.config.ts carries the
 * reasons for each key). A spec that needs a different start passes its own `storageState` built here, so it keeps
 * the pins it did not mean to drop. `storagePin({ tier: false, deck: false })` is a first visit with toasts still logged.
 *
 *   tier     `lattice-device-tier-override: lite`. `false` leaves the tier to the machine (the device-tier specs).
 *   deck     `lattice-deck-storage: local`. `false` leaves the shipped storage vault on.
 *   notices  `lattice-notices: record`: toasts are logged, never drawn (lib/notify.ts "Record mode", e2e/notices.ts).
 *            'render' draws them, for a spec about the toast itself.
 */
export const PORT = 4321;
export const BASE_URL = `http://localhost:${PORT}`;

export function storagePin({ tier = 'lite', deck = true, notices = 'record' }: { tier?: 'lite' | false; deck?: boolean; notices?: 'record' | 'render' } = {}) {
	const localStorage: { name: string; value: string }[] = [];
	if (deck) localStorage.push({ name: 'lattice-deck-storage', value: 'local' });
	if (tier) localStorage.push({ name: 'lattice-device-tier-override', value: tier });
	if (notices === 'record') localStorage.push({ name: 'lattice-notices', value: 'record' });
	return { cookies: [], origins: [{ origin: BASE_URL, localStorage }] };
}

/** For a spec about the toast itself: `test.use({ storageState: RENDER_NOTICES })`. Every other pin stays. */
export const RENDER_NOTICES = storagePin({ notices: 'render' });
