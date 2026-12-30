#!/usr/bin/env node
/**
 * Draw the guide's figures from the kit's own files.
 *
 *   node design/logo/source/figures.js [name ...]     no names: all of them
 */
const path = require('path');
const { KIT, img, withBrowser, shoot } = require('./browser');

const CREAM = '#FAF7F2', NIGHT = '#15110D', NAVY = '#003D66';
const PHOTO = 'radial-gradient(circle at 25% 30%,#e8b27a,transparent 45%),radial-gradient(circle at 70% 60%,#3f6b57,transparent 55%),radial-gradient(circle at 90% 10%,#87a9c9,transparent 50%),linear-gradient(160deg,#6b5a49,#2c3a33)';
const CSS = `body{padding:32px;background:#F1ECE3;color:#1E1A15;font:400 14px/1.45 Outfit,sans-serif}
h1{font-size:22px;font-weight:600;margin:0 0 4px}p{margin:0 0 18px;max-width:78ch}
table{border-spacing:8px;width:100%}th{font-weight:600;text-align:left}td{padding:14px;border-radius:8px}td img{margin:auto}
.r{width:96px;height:96px;border-radius:50%;margin:auto;display:grid;place-items:center}`;

const FIGURES = {
  backgrounds: {
    width: 1240,
    body() {
      const grounds = [['White', '#FFFFFF'], ['Cream', CREAM], ['Gray 25%', '#BFBFBF'], ['Mid gray', '#808080'], ['Gray 65%', '#595959'],
        ['Brand navy', NAVY], ['Strong color', '#B4302A'], ['Busy, like a photo', PHOTO], ['GitHub dark', '#0D1117'], ['Night', NIGHT]];
      const files = ['feybon-mark-on-light', 'feybon-mark-on-dark', 'feybon-tile-cream', 'feybon-tile-night'];
      const round = (on, bg) => `<div class="r" style="background:${bg}">${img(`feybon-mark-on-${on}`, 'width:96px')}</div>`;
      return `<h1>Backgrounds</h1><p>The plain symbol works on light and on dark. On gray, strong color and photos its dots sink into the ground, so use a tile.</p>
<table><tr><th></th>${['Symbol, on light', 'Symbol, on dark', 'Tile, cream', 'Tile, night', 'Round avatar, cream', 'Round avatar, night'].map(t => `<th>${t}</th>`).join('')}</tr>
${grounds.map(([name, bg]) => `<tr><th>${name}</th>${[...files.map(f => img(f, 'width:96px')), round('light', CREAM), round('dark', NIGHT)].map(a => `<td style="background:${bg}">${a}</td>`).join('')}</tr>`).join('')}</table>`;
    },
  },
};

const only = process.argv.slice(2);
withBrowser(async b => {
  for (const [name, f] of Object.entries(FIGURES)) {
    if (only.length && !only.includes(name)) continue;
    await shoot(b, f.body(), { width: f.width, css: CSS, file: path.join(KIT, 'figures', `${name}.png`) });
    console.log(`wrote figures/${name}.png`);
  }
}).catch(e => { console.error(e); process.exit(1); });
