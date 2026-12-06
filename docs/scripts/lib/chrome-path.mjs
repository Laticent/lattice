// The Chrome the docs scripts drive headless (check-overflow, check-preview-render, bake-home-slides).
// One lookup, in this order: CHROME_PATH; the newest Chrome Puppeteer cached (the root `npm ci` fetches
// one unless PUPPETEER_SKIP_DOWNLOAD); Playwright's Chromium; a system Chrome. Undefined when none is there.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);

const SYSTEM = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

/** The newest Chrome under Puppeteer's cache (`~/.cache/puppeteer/chrome/<platform>-<version>/…`). */
function puppeteerCached() {
	const root = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome');
	let dirs;
	try {
		dirs = fs.readdirSync(root);
	} catch {
		return undefined;
	}
	const ver = (d) => (d.split('-')[1] || '').split('.').map(Number);
	const newest = (a, b) => {
		const x = ver(a);
		const y = ver(b);
		for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
		return 0;
	};
	for (const d of dirs.sort(newest)) {
		for (const rel of ['chrome-linux64/chrome', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing']) {
			const p = path.join(root, d, rel);
			if (fs.existsSync(p)) return p;
		}
	}
	return undefined;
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
