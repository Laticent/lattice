// Does `forced-color-adjust: preserve-parent-color` on .ico paint the icon in its parent's forced color?
import { createRequire } from 'node:module';
const require = createRequire('/home/user/feybon/docs/');
const { chromium, firefox, webkit } = require('playwright');
const CSS = '@media (forced-colors: active){.ico{forced-color-adjust:preserve-parent-color}}';
for (const [name, type, opts] of [['chromium', chromium, { executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium' }], ['firefox', firefox, {}], ['webkit', webkit, {}]]) {
	const b = await type.launch(opts);
	for (const scheme of ['light', 'dark']) {
		const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, forcedColors: 'active', reducedMotion: 'reduce' });
		const p = await ctx.newPage();
		await p.goto('http://localhost:4323/', { waitUntil: 'domcontentloaded' });
		await p.waitForTimeout(800);
		const read = () => p.evaluate(() => {
			const sup = CSS.supports('forced-color-adjust', 'preserve-parent-color');
			const rows = [...document.querySelectorAll('.ico')].map((el) => {
				const cs = getComputedStyle(el); const ps = getComputedStyle(el.parentElement);
				return { cls: el.className.replace('ico ', ''), parent: el.parentElement.tagName.toLowerCase() + '.' + String(el.parentElement.className).split(' ')[0], bg: cs.backgroundColor, color: cs.color, parentColor: ps.color, fca: cs.forcedColorAdjust };
			});
			const same = rows.filter((r) => r.bg === r.parentColor).length;
			return { sup, n: rows.length, same, sample: rows.slice(0, 3), odd: rows.filter((r) => r.bg !== r.parentColor).slice(0, 4) };
		});
		const before = await read();
		await p.evaluate((css) => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }, CSS);
		const after = await read();
		console.log(name, scheme, 'supports', before.sup, '| before: same', before.same, 'of', before.n, '| after: same', after.same, 'of', after.n);
		if (scheme === 'light') { console.log('  before sample', JSON.stringify(before.sample[0])); console.log('  after sample ', JSON.stringify(after.sample[0])); if (after.odd.length) console.log('  after odd', JSON.stringify(after.odd)); }
		await ctx.close();
	}
	await b.close();
}
