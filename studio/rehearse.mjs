// The same run in Playwright's WebKit, against a served site: node rehearse.mjs <repo> <url> <out>
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { runDeckExport } from './deck-export.mjs';
const [root, base, out] = process.argv.slice(2); const here = path.dirname(fileURLToPath(import.meta.url)); const { webkit, devices } = createRequire(path.join(root, 'docs/package.json'))('@playwright/test'); fs.mkdirSync(out, { recursive: true });
const b = await webkit.launch(); const c = await b.newContext({ ...devices['iPhone 15'], ignoreHTTPSErrors: true }); const p = await c.newPage();
await p.goto(`${base}/`); await p.evaluate(fs.readFileSync(path.join(root, 'docs/scripts/ios-safari/seed-settings.js'), 'utf8').replace(/^\s*return .*$/m, '')); await p.goto(`${base}/studio/`);
for (const f of [path.join(root, 'docs/scripts/ios-safari/show-editor.js'), path.join(here, 'deck-export-probe.js')]) await p.evaluate(`(()=>{${fs.readFileSync(f, 'utf8')}})()`);
const r = await runDeckExport({ call: (n, ...a) => p.evaluate(([n, a]) => globalThis[n](...a), [n, a]), sideways: async () => { const v = p.viewportSize(); await p.setViewportSize({ width: v.height, height: v.width }); return { by: 'viewport', notes: [] }; }, out, root, label: process.env.LABEL || 'webkit', shot: (n) => p.screenshot({ path: path.join(out, `${n}.png`) }) });
console.log(r.ok ? 'PASS' : `FAIL ${r.error}`); await b.close(); process.exit(r.ok ? 0 : 1);
