// What do the venue demo and the close show when their lazy script fails? main (4323) and branch (4321).
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium } = require('playwright');
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' });
for (const [name, base] of [['main', 'http://localhost:4323/'], ['branch', 'http://localhost:4321/']]) {
	for (const abort of [false, true]) {
		const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
		const aborted = [];
		if (abort) await p.route(/\/_astro\/(VenueDemo|HomeDemo|CloseScreens)[^/]*\.js$/, (r) => { aborted.push(r.request().url().split('/').pop()); return r.abort(); });
		await p.goto(base, { waitUntil: 'load' });
		const H = await p.evaluate(() => document.documentElement.scrollHeight);
		for (let y = 0; y < H; y += 450) { await p.evaluate((yy) => scrollTo(0, yy), y); await p.waitForTimeout(250); }
		await p.waitForTimeout(2500);
		const out = await p.evaluate(() => {
			const islands = [...document.querySelectorAll('main astro-island')].map((i) => {
				const url = (i.getAttribute('component-url') || '').split('/').pop().replace(/\.[^.]+\.js$/, '');
				const exp = i.getAttribute('component-export');
				const host = i.parentElement;
				const r = host.getBoundingClientRect();
				return `${url}:${exp} kids=${i.children.length} text=${JSON.stringify((i.textContent || '').trim().slice(0, 50))} parent=${host.tagName.toLowerCase()}.${(host.className || '').toString().split(' ')[0]} ${Math.round(r.width)}x${Math.round(r.height)}`;
			});
			return { page: document.documentElement.scrollHeight, islands };
		});
		console.log(`${name} ${abort ? 'ABORTED ' + [...new Set(aborted)].join(',') : 'normal'}: page ${out.page}`);
		for (const i of out.islands) console.log('   ', i);
		await p.close();
	}
}
await b.close();
