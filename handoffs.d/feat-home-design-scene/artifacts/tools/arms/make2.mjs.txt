// Failing arms for the home page's browser tests (#34): one copy of a spec per arm, each rewriting ONE
// built file on its way to the browser. The copies are throwaway; run2.sh deletes them.
// `node make2.mjs check` only checks that every arm's target occurs once in the built file.
import fs from 'node:fs';
const DOCS = '/home/user/feybon-s2/docs';
const OUT = `${DOCS}/e2e`;
const DIR = '/tmp/claude-0/s/295132634508/scratchpad/s2/mut2';
const MARK = `${DIR}/applied.log`;
const DESIGN = { file: 'home-design-switch.spec.ts', anchor: "import { watchStillness } from './stillness';\n" };
const READER = { file: 'reader-alarms.spec.ts', anchor: "import { expect, test } from './studio-fixture';\n" };
const NARROW = { file: 'narrow-320.spec.ts', anchor: "import { expect, test } from '@playwright/test';\n" };
const GLYPH = { file: 'masked-icons-forced-colors.spec.ts', anchor: "import { expect, test } from '@playwright/test';\n" };
const DG = ['desktop', 'gecko'];
const rep = (a, b) => ({ kind: 'replace', a, b });
const add = (extra) => ({ kind: 'append', extra });
const CSS = '_astro/landing.*.css';
const DEMO = '_astro/HomeDemo.*.js';
const BAKED = '_astro/baked-slides.*.js';
const HOME = 'index.html';
const LESSON = 'craft/components/anatomy/index.html';
const D = ['desktop'];
const DM = ['desktop', 'mobile-touch'];
const DW = ['desktop', 'webkit-tablet'];
const M = [
	['m1-inert', DEMO, rep('inert:e.id!==l', 'inert:!1'), 'keyboard (hidden layers stay reachable)', D],
	['m2-bar-grows', CSS, add('.ds-frame[data-ready] .live-frame-bar{padding-block:20px}'), 'nothing moves (slides arrive): a size changes', D],
	['m31-frame-shifts', CSS, add('.ds-frame[data-ready]{position:relative;top:6px}'), 'nothing moves (slides arrive): a place changes, no size does', D],
	['m3-expand-first', DEMO, rep('T.find(e=>e.id===f.current)??T[0]', 'T[0]'), 'expanding opens the layout on show', D],
	['m36-slide-press-dead', CSS, add('.ds-frame .live-frame-zoom{pointer-events:none}'), 'expanding, from the slide', D],
	['m4-mode-stuck', BAKED, rep('i&&(i.textContent=`:root{color-scheme:${t}}`)', 'i&&(i.textContent=`:root{color-scheme:light}`)'), 'follows the mode picked in the header', D],
	['m11-palette-stuck', BAKED, rep('r&&r.textContent!==o&&(r.textContent=o),', ''), 'follows the palette picked in the header', D],
	['m5-contrast', CSS, add('.ds-opt span{color:#d9d9d9 !important;background:#fff !important}'), 'axe, and every palette', D],
	['m35-one-palette-weak', CSS, add('html[data-palette="laguna"] .ds-opt span{color:#8a8a8a !important}'), 'every palette (one palette alone falls short; axe, on the default palette, cannot see it)', D],
	['m6-no-line', CSS, add('.ds-off{display:none !important}'), 'JavaScript off (the line), and the failure line', DM],
	['m7-no-scripting-rule', CSS, rep('@media (scripting:none){.ds-frame .live-frame-tools{display:none}}', ''), 'JavaScript off (the switch leaves no empty row)', DM],
	['m8-no-ring', CSS, add('.ds-opt span{outline:none !important}'), 'keyboard (focus ring)', D],
	['m9-table-moves', CSS, add('.ds-frame:has(.ds-layer[data-bake-id="design-table"][data-on]) .live-frame-bar{padding-block:20px}'), 'nothing moves (layout changes)', D],
	['m10-defs-not-restored', BAKED, rep('u=(e,t)=>t?e.replace(l,()=>t):e', 'u=(e,t)=>e'), 'textures (the page forgets the block)', D],
	['m12-restored-choice-lost', DEMO, rep('return t(),e.addEventListener(`change`,i)', 'return e.addEventListener(`change`,i)'), 'coming back (the choice the browser put back)', D],
	['m13-radios-ungrouped', HOME, { ...rep(' name="ds-layout"', ''), n: 3 }, 'keyboard (arrows need one group)', D],
	['m14-change-ignored', DEMO, rep('e.addEventListener(`change`,i),', ''), 'keyboard, nothing moves, expand (the island ignores the radios)', D],
	['m15-chosen-by-color-only', CSS, rep('box-shadow:inset 0 0 0 1px var(--accent);', ''), 'marked by more than color (thicker border)', D],
	['m16-no-forced-colors-fill', CSS, rep('.ds-opt input:checked+span{forced-color-adjust:none;box-shadow:none;color:highlighttext;background:highlight;border-color:highlight}', ''), 'the choices (high contrast fill)', D],
	['m17-group-unnamed', HOME, rep(' aria-label="Slide layout"', ''), 'every test that finds the group by its name', D],
	['m18-chip-shorter-than-touch', CSS, add('@media (pointer:coarse){.ds-opt span{min-height:30px !important}}'), 'the choices (44 px for a finger), on a touch project', DM],
	['m19-webkit-ring-rule-gone', CSS, rep(',:where(.ds-frame[data-keys]) .ds-opt input:focus+span', ''), 'keyboard (ring after an arrow), on WebKit', DW],
	['m20-ring-on-any-focus', CSS, add('.ds-opt input:focus+span{outline:2px solid red}'), 'keyboard (a pointer draws no ring)', DM],
	['m21-island-never-says-keys', DEMO, rep('e.addEventListener(`keydown`,n),', ''), 'keyboard (ring after an arrow), on WebKit', DW],
	['m22-forced-ring-keeps-accent', CSS, rep('.ds-opt input:checked:focus+span{outline-color:canvastext}', ''), 'the choices (high contrast ring)', D],
	['m23-pointer-keeps-keys', DEMO, rep('e.addEventListener(`pointerdown`,r),', ''), 'keyboard (a pointer or a tap after the keys draws no ring)', ['desktop', 'mobile-touch', 'webkit-phone']],
	['m25-layers-fade', CSS, add('.ds-layer{transition:opacity .2s}'), 'the choices (no motion to reduce)', D],
	['m26-forced-keeps-inner-line', CSS, rep('forced-color-adjust:none;box-shadow:none;', 'forced-color-adjust:none;'), 'the choices (high contrast: no accent line inside the fill)', D],
	['m27-switch-shows-early', CSS, rep('.ds-frame:not([data-ready]) :is(.live-frame-tools,.live-frame-expand){visibility:hidden}', ''), 'nothing to press before the slides, or when the script fails', D],
	['m28-failure-line-always', CSS, add('.ds-stage .ds-failed{display:grid}'), 'the failure line stays away while loading and with JavaScript off', DM],
	['m29-failure-line-never', CSS, rep('.ds-stage astro-island:empty~.ds-failed{display:grid}', ''), 'without the script the frame says so', D],
	['m32-no-placeholder', HOME, rep('<span></span><template data-astro-template="fallback"><span></span></template>', ''), 'not loaded yet is not failed (the island holds a placeholder)', D],
	['m30-touch-swallowed', DEMO, add(';document.addEventListener("touchstart",e=>{e.target.closest?.(".ds-opt")&&e.preventDefault()},{passive:!1,capture:!0});'), 'by touch: a finger that chooses nothing fails the touch projects only', ['desktop', 'mobile-touch', 'webkit-phone']],
	['m33-live-all-waterfall', DEMO, rep('sample:r(e.deck),drawn:!1,active:!0', 'sample:r(T[0].deck),drawn:!1,active:!0'), 'without the baked file each layer draws its own layout', D],
	['m37-live-draws-nothing', DEMO, rep('c.kind===`pending`||!(m||e.id===l)?', 'c.kind!==`ready`||!(m||e.id===l)?'), 'without the baked file the layouts draw live', D],
	['m38-rest-never-idles', DEMO, rep('g.current??=s(()=>h(!0))', 'void 0'), 'the other two slides follow with nothing pressed', D],
	['m39-all-at-once', DEMO, rep('[m,h]=d.useState(!1),g=d.useRef(null)', '[m,h]=d.useState(!0),g=d.useRef(null)'), 'the slide on show is drawn first, alone', D],
	['r2-hidden-layouts-never-load', DEMO, rep('g.current??=s(()=>h(!0))', 'void 0'), 'reader alarms: a slide host with no frame is not passed over', D, READER],
	['m34-label-clipped', CSS, add('.ds-opt span{padding-inline:26px}'), 'at 320 px no label is cut and the frame stays inside the page', D],
	['n1-footer-track', CSS, rep('.st-footdoors{border-bottom:1px solid var(--border);grid-template-columns:minmax(0,1fr);', '.st-footdoors{border-bottom:1px solid var(--border);'), 'the home page is no wider than a 320 px window', ['desktop', 'mobile', 'gecko', 'webkit-phone', 'webkit-tablet'], NARROW],
	['g1-ico', CSS, add('.ico{forced-color-adjust:auto}'), 'high contrast: every .ico keeps the color of its words (home, libraries, lessons, a layout page; Chromium only: Firefox never had the fault)', DG, GLYPH],
	['g2-menu', '_astro/components.*.css', add('.cnav-toggle-bars{forced-color-adjust:auto}'), 'high contrast: the catalog menu glyph (a layout page on a phone; Chromium only)', DG, GLYPH],
	['g3-own-color', '_astro/CatalogLayout.*.css', rep('@media (forced-colors:active){.cat-trait .ico,.cat-deeper .ico{color:inherit}}', ''), 'high contrast: an icon that sets its own color gives it up (libraries, lessons; Chromium only)', DG, GLYPH],
	['g4-lab', LESSON, { ...rep(' [forced-color-adjust:preserve-parent-color]', ''), n: 1 }, 'high contrast: the craft lab expand glyph (Chromium only)', DG, GLYPH],
];
const built = (glob) => {
	if (glob === HOME || glob === LESSON) return `${DOCS}/dist/${glob}`;
	const [dir, pat] = glob.split('/');
	const re = new RegExp(`^${pat.replace(/\./g, '\\.').replace('*', '[^.]+')}$`);
	const hit = fs.readdirSync(`${DOCS}/dist/${dir}`).filter((f) => re.test(f));
	if (hit.length !== 1) throw new Error(`${glob}: ${hit.length} files`);
	return `${DOCS}/dist/${dir}/${hit[0]}`;
};
let bad = 0;
for (const [name, glob, t] of M) {
	if (t.kind !== 'replace') continue;
	const n = fs.readFileSync(built(glob), 'utf8').split(t.a).length - 1;
	if (n !== (t.n ?? 1)) { console.log(`TARGET ${name}: found ${n} times`); bad++; }
}
console.log(`${M.length} arms; ${bad} bad targets`);
if (bad || process.argv[2] === 'check') process.exit(bad ? 1 : 0);
const route = (glob) => (glob.endsWith('index.html') ? `http://localhost:4321/${glob.replace('index.html', '')}` : `**/${glob}`);
for (const [name, glob, t, , , spec = DESIGN] of M.filter((m) => !process.env.ONLY || process.env.ONLY.split(',').includes(m[0]))) {
	const src = fs.readFileSync(`${OUT}/${spec.file}`, 'utf8');
	if (!src.includes(spec.anchor)) throw new Error(`anchor not found in ${spec.file}`);
	const transform = t.kind === 'replace' ? `body.split(${JSON.stringify(t.a)}).join(${JSON.stringify(t.b)})` : `body + ${JSON.stringify(t.extra)}`;
	const hook = `
import fsMutant from 'node:fs';
test.beforeEach(async ({ page }) => {
	await page.route(${JSON.stringify(route(glob))}, async (route) => {
		const res = await route.fetch();
		const body = await res.text();
		const out = ${transform};
		fsMutant.appendFileSync(${JSON.stringify(MARK)}, ${JSON.stringify(name)} + ' ' + (out === body ? 'NOT-APPLIED' : 'applied') + ' ' + route.request().url() + '\\n');
		await route.fulfill({ response: res, body: out });
	});
});
`;
	fs.writeFileSync(`${OUT}/tmp-mutant-${name}.spec.ts`, src.replace(spec.anchor, spec.anchor + hook));
}
fs.writeFileSync(`${DIR}/list.tsv`, M.map((m) => `${m[0]}\t${m[4].join(',')}\t${m[3]}`).join('\n') + '\n');
console.log('wrote the arm specs');
