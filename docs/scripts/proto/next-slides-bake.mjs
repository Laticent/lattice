#!/usr/bin/env node
// PROTOTYPE, NOT SHIPPED. Bakes the welcome deck's slides 2 to 6 into one shared file per mode, `<mode>.rest.json`, beside
// the first slide's copy: one style block, one set of cut fonts, five slides' markup. Prints each slide's pixel difference
// from the Studio's own save (0 expected). Usage: OUTDIR=<a copy of dist> node scripts/proto/next-slides-bake.mjs
// Findings: README.md here.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { sanitizeStyleText } from '../../../lib/core/sanitize-style-text.mjs';
import { DOCS, distDir } from '../lib/bake-harness.mjs';
import { chromePath } from '../lib/chrome-path.mjs';
import { pixelsOff, withinSlack } from '../lib/pixel-slack.mjs';
import { fillSlide, portableSlide } from '../lib/portable-slide.mjs';
import { serveDist } from '../lib/serve-dist.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const subsetFont = require('subset-font');

const DIST = distDir();
const KEY = 'feybon-studio-saved-slide'; // saved-slide-core.ts SAVED_SLIDE_KEY
const MODES = ['light', 'dark'];
const STUDIO = fs.readFileSync(path.join(DIST, 'studio/index.html'), 'utf8');
/** The built file a site URL path names. */
const built = (pathname) => fs.readFileSync(path.join(DIST, pathname));

/** The app's own save, on a first visit in `mode`. */
async function savedRecord(browser, origin, mode) {
	const page = await (await browser.createBrowserContext()).newPage();
	const trouble = []; // quoted when the wait runs out: a bare timeout hides the cause
	page.on('pageerror', (e) => trouble.push(String(e?.message ?? e).split('\n')[0]));
	page.on('requestfailed', (r) => trouble.push(`${r.url()} (${r.failure()?.errorText ?? 'no reason'})`));
	page.on('response', (r) => r.status() >= 400 && trouble.push(`HTTP ${r.status()}: ${r.url()}`));
	await page.setViewport({ width: 1440, height: 900 });
	await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: mode }]);
	await page.goto(`${origin}/studio/`);
	const saved = await page.waitForFunction((key) => localStorage.getItem(key), { timeout: 90_000 }, KEY).catch((e) => {
		throw new Error(`${mode}: the Studio saved no slide (${e.message}). On the page: ${trouble.join('; ') || 'no errors'}`);
	});
	return JSON.parse(await saved.jsonValue());
}

/** Draw `html` at its own size, wait for its fonts, and return its pixels. */
async function draw(page, html) {
	await page.setContent(html, { waitUntil: 'load' });
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => document.fonts.ready.then(() => requestAnimationFrame(r)))));
	return PNG.sync.read(Buffer.from(await page.screenshot()));
}

/**
 * Runs in the drawn copy. Takes out the hidden texture drawings with the rules only they matched, and the font faces the
 * slide did not load. Returns the document and, for each loaded face, its URL and the characters set in its family and style.
 */
function slimInPage() {
	const matches = (selector) => {
		try {
			return !!document.querySelector(selector);
		} catch {
			return true; // a selector this browser cannot parse is kept, as saved-slide.ts `ruleApplies` keeps it
		}
	};
	const faceKey = (family, style, weight, range) => [family.replace(/["']/g, ''), style || 'normal', weight || '400', range || 'U+0-10FFFF'].join('|').toLowerCase();
	const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => faceKey(f.family, f.style, f.weight, f.unicodeRange)));
	const style = [...document.querySelectorAll('style')].sort((a, b) => b.textContent.length - a.textContent.length)[0];
	const defs = document.querySelector('svg.fey-a11y-defs');
	const rules = [...style.sheet.cssRules].map((rule) => ({ rule, matched: !!rule.selectorText && matches(rule.selectorText) }));
	defs?.remove();
	// The characters each family and style sets, in both cases for `text-transform`. `''` is the element itself.
	const typeOf = (family, style) => `${family.split(',')[0].replace(/["']/g, '').trim()}|${style || 'normal'}`.toLowerCase();
	const texts = {};
	for (const el of document.querySelectorAll('.feybon, .feybon *')) {
		for (const part of ['', '::before', '::after']) {
			const cs = getComputedStyle(el, part || null);
			const text = part ? cs.content : [...el.childNodes].map((n) => (n.nodeType === 3 ? n.data : '')).join('');
			const type = typeOf(cs.fontFamily, cs.fontStyle);
			texts[type] = (texts[type] || '') + text + text.toUpperCase() + text.toLowerCase();
		}
	}
	const used = [];
	style.textContent = rules
		.filter(({ rule, matched }) => {
			if (rule instanceof CSSFontFaceRule) {
				const get = (p) => rule.style.getPropertyValue(p);
				if (!loaded.has(faceKey(get('font-family'), get('font-style'), get('font-weight'), get('unicode-range')))) return false;
				used.push({ url: /url\("([^"]+)"\)/.exec(rule.cssText)[1], text: texts[typeOf(get('font-family'), get('font-style'))] || '' });
				return true;
			}
			return !matched || matches(rule.selectorText);
		})
		.map(({ rule }) => rule.cssText)
		.join('/*~*/');
	return { css: style.textContent, html: `<!doctype html>${document.documentElement.outerHTML}`, faces: loaded.size, used };
}


import zlib from 'node:zlib';

const preloaded=[...STUDIO.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map(([,href])=>({href,bytes:built(href)}));
const hash=/\/playground\/v\/([0-9a-f]+)\/feybon-runtime\.js/.exec(STUDIO)[1];
const server=serveDist(DIST,0); if(!server.listening) await new Promise(r=>server.once('listening',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await puppeteer.launch({executablePath:chromePath(),args:['--no-sandbox','--disable-dev-shm-usage']});
try{for(const mode of ['light','dark']){
 const page=await (await browser.createBrowserContext()).newPage();
 await page.setViewport({width:1440,height:900}); await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:mode}]);
 await page.goto(`${origin}/studio/`); const recs=[];
 for(let n=0;n<6;n++){ if(n) await page.evaluate(()=>[...document.querySelectorAll('[aria-label="Next slide"]')].find(e=>!e.closest('#studio-ssr-shell')&&e.getBoundingClientRect().width>0).click());
  const r=JSON.parse(await (await page.waitForFunction((k,n)=>{const r=localStorage.getItem(k);return r&&JSON.parse(r).slideIndex===n?r:null},{timeout:60000},KEY,n)).jsonValue()); if(n)recs.push(portableSlide({...r,slideIndex:0},origin));}
 await page.close(); const merged=[]; const face={},decl={},all=[];
 for(const rec of recs){const p=await browser.newPage();await p.setViewport({width:rec.w,height:rec.h});await p.goto(`${origin}/robots.txt`);
  const whole=await draw(p,fillSlide(rec.html,origin,rec.w)); const slim=await p.evaluate(slimInPage);
  let at=0; for(const r of slim.css.split('/*~*/')){ if(r.startsWith('@font-face')){const u=/url\("([^"]+)"\)/.exec(r)[1];decl[u]=r;continue} const i=merged.indexOf(r,0); if(i>=0)at=i+1; else {merged.splice(at,0,r);at++}}
  for(const u of slim.used)face[u.url]=(face[u.url]||'')+u.text;
  // outerHTML writes a style element's text unescaped, so the sheet can be cut out of it
  if(!slim.html.includes(slim.css))throw new Error('sheet not found');
  all.push({rec,whole,html:slim.html.replace(slim.css,()=>'%CSS%')}); await p.close();}
 let fonts='';for(const [u,t] of Object.entries(face)){const bytes=built(new URL(u).pathname);const twin=preloaded.find(q=>q.bytes.equals(bytes));fonts+=decl[u].replace(u,twin?origin+twin.href:`data:font/woff2;base64,${(await subsetFont(bytes,t,{targetFormat:'woff2'})).toString('base64')}`)+'\n'}
 const css=(fonts+merged.join('\n')).replaceAll(origin,'%O%'); if(sanitizeStyleText(css)!==css)throw new Error('sanitizer');
 const file={w:recs[0].w,h:recs[0].h,css,slides:all.map(a=>({bg:a.rec.bg,html:portableSlide({...a.rec,html:fillSlide(a.html,origin,a.rec.w)},origin).html}))};
 for(const [i,a] of all.entries()){const p=await browser.newPage();await p.setViewport({width:a.rec.w,height:a.rec.h});await p.goto(`${origin}/robots.txt`);const got=await draw(p,fillSlide(file.slides[i].html.replace('%CSS%',()=>css),origin,a.rec.w));console.log(mode,'slide',i+2,'off',pixelsOff(a.whole,got));await p.close()}
 const t=JSON.stringify(file);fs.writeFileSync(`${process.env.OUTDIR}/playground/v/${hash}/studio-newcomer/${mode}.rest.json`,t);console.log(mode,'file',(t.length/1024).toFixed(0)+'KB','gz',(zlib.gzipSync(t).length/1024).toFixed(1)+'KB');
 }}finally{await browser.close();server.close()}
