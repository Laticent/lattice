import { defineConfig } from '@playwright/test';
import { LIVE_STUDIO_URL } from './e2e-live/origins';

// The live check: the core-journey subset, run against the DEPLOYED Studio rather than a local build, plus the site's
// promise that it serves no Studio (e2e-live/site-has-no-studio.spec.ts). The merge queue tests code built on a runner;
// this tests what users load: hosting, caching and every file the deploys shipped. No webServer, by design.
// The Studio journeys run on https://feybon.studio, where the Studio is `/`; the site checks name their own URLs.
// Origins: e2e-live/origins.ts. Journeys: e2e-live/journeys.ts.
const SEED = [{ name: 'feybon-deck-storage', value: 'local' }, { name: 'feybon-notices', value: 'record' }];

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
		baseURL: LIVE_STUDIO_URL,
		storageState: {
			cookies: [],
			origins: [{ origin: LIVE_STUDIO_URL, localStorage: SEED }],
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
