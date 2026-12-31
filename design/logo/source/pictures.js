#!/usr/bin/env node
/**
 * Make the kit's PNGs from its vector files, into png/.
 *
 *   node design/logo/source/pictures.js
 *
 * The app icons and favicon.ico are copies of the site's own (tools/make-pwa-icons.js makes those),
 * so the kit and the installed app cannot differ. Run that first after a change to the symbol.
 */
const fs = require('fs');
const path = require('path');
const { KIT, svg, img, withBrowser, shoot } = require('./browser');

const PUBLIC = path.join(KIT, '..', '..', 'docs', 'public');
const PNG = path.join(KIT, 'png');
const CREAM = '#FAF7F2', NIGHT = '#15110D';
const COPIES = {
  'app/apple-touch-icon-180.png': 'icons/apple-touch-icon.png', 'app/icon-192.png': 'icons/icon-192.png', 'app/icon-512.png': 'icons/icon-512.png',
  'app/icon-512-maskable.png': 'icons/icon-512-maskable.png', 'favicon/favicon.ico': 'favicon.ico',
};

/** [file, vector, width] with a clear background. */
const jobs = [16, 32, 48].map(s => [`favicon/favicon-${s}.png`, 'feybon-mark-min-on-light', s]);
for (const on of ['light', 'dark']) for (const x of [1, 2, 3]) {
  jobs.push([`symbol/feybon-mark-on-${on}@${x}x.png`, `feybon-mark-on-${on}`, 128 * x]);
  jobs.push([`symbol/feybon-mark-min-on-${on}@${x}x.png`, `feybon-mark-min-on-${on}`, 32 * x]);
  jobs.push([`logo/feybon-lockup-on-${on}@${x}x.png`, `feybon-lockup-on-${on}`, 360 * x]);
  jobs.push([`logo/feybon-lockup-min-on-${on}@${x}x.png`, `feybon-lockup-min-on-${on}`, 120 * x]);
  jobs.push([`logo/feybon-wordmark-on-${on}@${x}x.png`, `feybon-wordmark-on-${on}`, 240 * x]);
}
for (const g of ['cream', 'night']) for (const x of [1, 2, 3]) jobs.push([`symbol/feybon-tile-${g}@${x}x.png`, `feybon-tile-${g}`, 128 * x]);

const share = on => {
  const [bg, ink] = on === 'light' ? [CREAM, '#544639'] : [NIGHT, '#D6C4A8'];
  return `<div style="width:1200px;height:630px;background:${bg};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px">
${img(`feybon-lockup-on-${on}`, 'width:640px')}<div style="font:400 34px/1.3 Outfit;color:${ink}">You tell the story. The room gets it.</div></div>`;
};

withBrowser(async b => {
  const out = f => path.join(PNG, f);
  for (const [file, name, w] of jobs) {
    const [, vw, vh] = svg(name).match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    await shoot(b, img(name, `width:${w}px`), { width: w, height: Math.ceil(w * vh / vw), scale: 1, transparent: true, file: out(file) });
  }
  // Avatars fill the square: every service cuts its own circle or rounded square from it.
  for (const g of ['cream', 'night']) for (const s of [400, 1000]) {
    const on = g === 'cream' ? 'light' : 'dark';
    await shoot(b, `<div style="width:${s}px;height:${s}px;background:${g === 'cream' ? CREAM : NIGHT}">${img(`feybon-mark-on-${on}`, `width:${s}px`)}</div>`, { width: s, height: s, scale: 1, file: out(`avatar/avatar-${g}-${s}.png`) });
  }
  for (const on of ['light', 'dark']) await shoot(b, share(on), { width: 1200, height: 630, scale: 1, file: out(`share/share-${on}-1200x630.png`) });
  for (const [to, from] of Object.entries(COPIES)) {
    fs.mkdirSync(path.dirname(out(to)), { recursive: true });
    fs.copyFileSync(path.join(PUBLIC, from), out(to));
  }
  console.log(`wrote ${jobs.length + 6 + Object.keys(COPIES).length} pictures to png/`);
}).catch(e => { console.error(e); process.exit(1); });
