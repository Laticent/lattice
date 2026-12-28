import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module'; const pw = createRequire('/home/user/feybon/docs/')('playwright'); const S = '/tmp/claude-0/s/542513059597/scratchpad/';
const b = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH });
for (const round of [1, 2]) for (const cpu of [1, 4, 6]) for (const [f, how] of [['doc-20-main-10', 'main'], ['doc-20-Fcopykept-10', 'F'], ['doc-400-main-10', 'main'], ['doc-400-Fcopykept-100', 'F'], ['doc-400-Fcopykept-10', 'F']]) {
	const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); await p.goto('https://localhost:4591/robots.txt').catch(() => {}); if (!p.url().startsWith('https')) await p.route('http://t.test/', (r) => r.fulfill({ body: '<p>t', contentType: 'text/html' })).then(() => p.goto('http://t.test/'));
	await p.addScriptTag({ content: readFileSync(`${S}f-web.js`, 'utf8') }); const c = await p.context().newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: cpu });
	console.log(round, `${cpu}x`, f, JSON.stringify(await p.evaluate(([h, x]) => globalThis.cost(h, x, 25), [how, readFileSync(`${S}${f}.bin`).toString('base64')]))); await p.context().close(); }
await b.close();
