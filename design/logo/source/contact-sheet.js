#!/usr/bin/env node
/**
 * Draw every vector file in the kit on the ground it is for, in a light and a dark sheet, to
 * figures/contact-sheet-{light,dark}.png. The list is read from svg/, so a new file appears by itself.
 *
 *   node design/logo/source/contact-sheet.js
 */
const path = require('path');
const { KIT, img, names, withBrowser, shoot } = require('./browser');

const CREAM = '#FAF7F2', NIGHT = '#15110D', NAVY = '#003D66', GRAY = '#808080';
const groundOf = (name, scheme) => {
  if (/tile/.test(name)) return GRAY;
  if (/-on-light$/.test(name)) return CREAM;
  if (/-on-dark$/.test(name)) return NIGHT;
  if (/-black$/.test(name)) return '#FFFFFF';
  if (/-white$/.test(name)) return '#000000';
  if (/-currentcolor$/.test(name)) return NAVY;
  return scheme === 'dark' ? NIGHT : CREAM;
};
const GROUPS = [
  ['Symbol', 'Two sizes of drawing: the full grid, and the small one for sizes under 30 px. A bare name adapts to the viewer; the rest are fixed.', n => /^feybon-mark/.test(n)],
  ['Name, and symbol plus name', 'Outlined, so they look the same with or without the font.', n => /^feybon-(wordmark|lockup)/.test(n)],
  ['Tile', 'The symbol with its own ground, for gray, color and photos. Shown on mid gray, where the plain symbol fails.', n => /^feybon-tile/.test(n)],
  ['Single color', 'For one-ink printing, engraving and icons that take the text color. The currentColor files are shown in cream on navy.', n => /^single-color/.test(n)],
];
const CSS = scheme => `
body{font:400 14px/1.45 Outfit,sans-serif;padding:44px;background:${scheme === 'dark' ? '#0E0B08' : '#F1ECE3'};color:${scheme === 'dark' ? '#EFE7DA' : '#1E1A15'}}
h1{font-size:26px;font-weight:600;margin:0 0 4px}h2{font-size:18px;font-weight:600;margin:34px 0 2px}p{margin:0 0 14px;opacity:.8}
.g{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.c{border-radius:10px;overflow:hidden;border:1px solid ${scheme === 'dark' ? '#3B332A' : '#D9D0C2'}}
.a{height:150px;display:flex;align-items:center;justify-content:center;gap:22px}
.n{font:400 11.5px/1 'JetBrains Mono',monospace;padding:10px 12px;background:${scheme === 'dark' ? '#1E1A15' : '#FFFFFF'}}`;

function sheet(scheme) {
  const cards = pick => names().filter(pick).map(n => {
    const wide = /wordmark|lockup/.test(n);
    let art = wide ? (/-min/.test(n) ? [130, 104] : [220]).map(w => img(n, `width:${w}px`)).join('') : (/-min/.test(n) ? [48, 32, 24] : [96, 48, 32]).map(s => img(n, `width:${s}px`)).join('');
    if (/currentcolor/.test(n)) art = art.replace(/base64,([^"]+)/g, (_, b) => `base64,${Buffer.from(Buffer.from(b, 'base64').toString().replace(/currentColor/g, CREAM)).toString('base64')}`);
    return `<div class="c"><div class="a" style="background:${groundOf(n, scheme)}">${art}</div><div class="n">${n.replace('single-color/', '')}</div></div>`;
  }).join('');
  return `<h1>Feybon brand kit, ${scheme} sheet</h1><p>Every vector file, on the ground it is for. Full drawings at 96, 48 and 32 px; small ones at 48, 32 and 24 px; names at 220 px wide, or 130 and 104 px with the small symbol.</p>` +
    GROUPS.map(([t, d, pick]) => `<h2>${t}</h2><p>${d}</p><div class="g">${cards(pick)}</div>`).join('');
}

withBrowser(async b => {
  await Promise.all(['light', 'dark'].map(scheme =>
    shoot(b, sheet(scheme), { width: 1240, scheme, css: CSS(scheme), file: path.join(KIT, 'figures', `contact-sheet-${scheme}.png`) })));
  console.log('wrote figures/contact-sheet-light.png and -dark.png');
}).catch(e => { console.error(e); process.exit(1); });
