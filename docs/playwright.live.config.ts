import { defineConfig } from '@playwright/test';

// The live check: the core-journey subset, run against the DEPLOYED site rather than a local build.
// The merge queue tests code built on a runner; this tests what users load: hosting, caching, the
// base path and every file the deploy shipped. No webServer, by design.
// LIVE_URL picks the site (default https://lattice.style). Journeys: e2e-live/journeys.ts.
export const LIVE_URL = (process.env.LIVE_URL || 'https://lattice.style').replace(/\/$/, '');

export default defineConfig({
	testDir: './e2e-live',
	testMatch: /\.spec\.ts$/,
	fullyParallel: false,
	// HARD RULE #34: no retries; a failure is a signal, never a re-roll.
	retries: 0,
	workers: 1,
	timeout: 180_000,
	reporter: process.env.CI ? [['list'], ['github']] : [['list']],
	outputDir: 'test-results-live',
	use: {
		baseURL: LIVE_URL,
		storageState: {
			cookies: [],
			origins: [{ origin: LIVE_URL, localStorage: [{ name: 'lattice-deck-storage', value: 'local' }, { name: 'lattice-notices', value: 'record' }] }],
		},
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		actionTimeout: 15_000,
		navigationTimeout: 40_000,
	},
	projects: [{ name: 'live-desktop', use: {
				browserName: 'chromium',
				viewport: { width: 1440, height: 900 },
				// A sandbox whose preinstalled browser predates the pinned Playwright points here; CI leaves it unset.
				launchOptions: process.env.LIVE_CHROMIUM ? { executablePath: process.env.LIVE_CHROMIUM } : {},
			} },
		// The weekly device pass (devices-weekly.yml) runs this on a Windows runner, in its installed Edge.
		{ name: 'live-edge', use: { browserName: 'chromium', channel: 'msedge', viewport: { width: 1440, height: 900 } } },
	],
});
