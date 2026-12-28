// The same run in Playwright's WebKit as an iPhone: node rehearse.mjs <repo> <out> <arm=url>... (UPRIGHT files are the reference compare-pages.py reads)
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { runAll } from './deck-export.mjs';
const [root, out, ...arms] = process.argv.slice(2); const here = path.dirname(fileURLToPath(import.meta.url)); const { webkit, devices } = createRequire(path.join(root, 'docs/package.json'))('@playwright/test'); fs.mkdirSync(out, { recursive: true });
const b = await webkit.launch(); const c = await b.newContext({ ...devices['iPhone 15'], ignoreHTTPSErrors: true }); const p = await c.newPage(); const up = p.viewportSize(); const seeded = new Set();
const ios = path.join(root, 'docs/scripts/ios-safari');
const go = async (base, page) => { if (!seeded.has(base)) { seeded.add(base); await p.goto(`${base}/`); await p.evaluate(fs.readFileSync(path.join(ios, 'seed-settings.js'), 'utf8').replace(/^\s*return .*$/m, '')); } await p.goto(`${base}${page}`); };
const src = [path.join(ios, 'show-editor.js'), path.join(here, 'deck-export-probe.js')].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const call = (n, ...a) => p.evaluate(`(async()=>{${src}\nreturn globalThis[${JSON.stringify(n)}](...${JSON.stringify(a)})})()`);
const { runSizes } = await import('./deck-export.mjs'); if (process.env.ONLY === 'sizes') { for (const [arm, base] of arms.map((a) => a.split(/=(.*)/s))) await runSizes({ call, go: (q) => go(base, q), reload: () => go(base, '/studio/'), root, out, label: `webkit-${arm}`, step: (n, ok, d) => console.log(ok ? 'ok  ' : 'FAIL', arm, n, d) }); await b.close(); process.exit(0); }
const r = await runAll({ arms: arms.map((a) => a.split(/=(.*)/s)), call, go, turnUp: () => p.setViewportSize(up), sideways: async () => { await p.setViewportSize({ width: up.height, height: up.width }); return { by: 'viewport', notes: [] }; }, out, root, label: process.env.LABEL || 'webkit', shot: (n) => p.screenshot({ path: path.join(out, `${n}.png`) }) });
console.log(r.ok ? 'PASS' : `FAIL ${r.error}`); await b.close(); process.exit(r.ok ? 0 : 1);
