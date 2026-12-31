// The Chrome the docs scripts drive headless (check-overflow, check-preview-render, bake-home-slides,
// bake-studio-first-slide).
// One lookup, in this order: CHROME_PATH; the newest Chrome Puppeteer cached (the root `npm ci` fetches
// one unless PUPPETEER_SKIP_DOWNLOAD); Playwright's Chromium; a system Chrome. Undefined when none is there.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { ownHomes, puppeteerCacheBrowsers } = require('../../../lib/core/chrome-exec.js');

const SYSTEM = [
	'/usr/bin/google-chrome',
	'/usr/bin/google-chrome-stable',
	'/usr/bin/chromium',
	'/usr/bin/chromium-browser',
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
	'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];

/**
 * The newest Chrome under Puppeteer's cache (`<home>/.cache/puppeteer/chrome/<platform>-<version>/…`).
 * The candidates come from the engine's own resolver (lib/core/chrome-exec.js): this platform's
 * layouts and homes only, Windows included (`chrome-win64/chrome.exe`, USERPROFILE). This list used
 * to know Linux and macOS alone, so on a Windows runner the home bake found no Chrome (#4131).
 */
export function puppeteerCached() {
	const versionOf = (p) => {
		// `…/.cache/puppeteer/chrome/<platform>-<version>/…`: the build folder follows `puppeteer/chrome`.
		const parts = p.split(path.sep);
		const i = parts.lastIndexOf('puppeteer');
		return ((parts[i + 2] || '').split('-')[1] || '').split('.').map(Number);
	};
	const newest = (a, b) => {
		const x = versionOf(a);
		const y = versionOf(b);
		for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
		return 0;
	};
	return puppeteerCacheBrowsers(ownHomes()).sort(newest)[0];
}

export function chromePath() {
	if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
	const cached = puppeteerCached();
	if (cached) return cached;
	try {
		const p = require('playwright').chromium.executablePath();
		if (p && fs.existsSync(p)) return p;
	} catch {}
	return SYSTEM.find((p) => fs.existsSync(p));
}
