#!/usr/bin/env node
/**
 * Draw the guide's figures from the kit's own files.
 *
 *   node design/logo/source/figures.js [name ...]     no names: all of them
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { KIT, img, withBrowser, shoot } = require('./browser');

const tokens = JSON.parse(fs.readFileSync(path.join(KIT, 'tokens', 'tokens.json'), 'utf8'));
const smallest = JSON.parse(fs.readFileSync(path.join(__dirname, 'minsize.json'), 'utf8')).smallest;
/** Geometry straight from draw.py and generate.py, so a figure cannot disagree with the drawing. */
const geometry = JSON.parse(execFileSync('python3', ['-c', `import sys, json; sys.path[:0] = [${JSON.stringify(KIT)}, ${JSON.stringify(__dirname)}]
from draw import C, FULL, MIN, WORDMARK, reach
from generate import lockup_layout
b = WORDMARK['bounds']
print(json.dumps(dict(dot=2 * FULL['dot'], minDot=2 * MIN['dot'], reach=reach(), minReach=reach(True), nameW=b[2] - b[0], nameH=b[3] - b[1], lockup=lockup_layout(), lockupMin=lockup_layout(True))))`], { encoding: 'utf8' }));

const CREAM = '#FAF7F2', NIGHT = '#15110D', NAVY = '#003D66';
const PHOTO = 'radial-gradient(circle at 25% 30%,#e8b27a,transparent 45%),radial-gradient(circle at 70% 60%,#3f6b57,transparent 55%),radial-gradient(circle at 90% 10%,#87a9c9,transparent 50%),linear-gradient(160deg,#6b5a49,#2c3a33)';
const GROUNDS = [['White', '#FFFFFF'], ['Cream', CREAM], ['Gray 25%', '#BFBFBF'], ['Mid gray', '#808080'], ['Gray 65%', '#595959'],
  ['Brand navy', NAVY], ['Strong color', '#B4302A'], ['Busy, like a photo', PHOTO], ['GitHub dark', '#0D1117'], ['Night', NIGHT]];
/** What each flat ground does to the kit, by color.py's contrast: { hex: { navy, sky, dot, cream, night } }, `dot` the weakest one. */
const contrasts = JSON.parse(execFileSync('python3', ['-c', `import sys, json; sys.path[:0] = [${JSON.stringify(__dirname)}]
from color import HEX, contrast
from draw import dots
row = lambda g: dict({k: contrast(HEX[k], g) for k in ('navy', 'sky', 'cream', 'night')}, dot=min(contrast(d[4], g) for d in dots()))
print(json.dumps({g: row(g) for g in sys.argv[1:]}))`, ...GROUNDS.map(g => g[1]).filter(g => g[0] === '#')], { encoding: 'utf8' }));
// The least a line, a dot and a tile's edge may have. The guide's Backgrounds section states the same three.
const LINE = 3, DOT = 2, EDGE = 1.5;
/** [works, why] for the plain symbol with `bond` lines, or for a tile of color `ground`. */
const symbolVerdict = (bg, bond) => {
  const c = contrasts[bg];
  if (!c) return [false, 'ground varies'];
  if (c[bond] < LINE) return [false, 'lines fade'];
  return c.dot < DOT ? [false, 'dots fade'] : [true, 'works'];
};
const tileVerdict = (bg, ground) => (contrasts[bg]?.[ground] < EDGE ? [true, 'works, edge disappears'] : [true, 'works']);

const CSS = `body{padding:32px;background:#F1ECE3;color:#1E1A15;font:400 14px/1.45 Outfit,sans-serif}
h1{font-size:22px;font-weight:600;margin:0 0 4px}p{margin:0 0 18px;max-width:78ch}
table{border-spacing:8px;width:100%}th{font-weight:600;text-align:left}td{padding:14px 6px;border-radius:8px}td img{margin:auto}
code{font:400 11.5px/1.5 'JetBrains Mono',monospace}
.r{width:96px;height:96px;border-radius:50%;margin:auto;display:grid;place-items:center}
td{position:relative}.v{width:max-content;margin:10px auto 0;padding:1px 9px;border-radius:9px;background:#FFF;color:#1E1A15;font-size:12px}
.no .v{background:#8A1C16;color:#FFF;font-weight:600}
.no{box-shadow:inset 0 0 0 4px #8A1C16,0 0 0 1px #FFF}`;

const FIGURES = {
  backgrounds: {
    width: 1240,
    body() {
      const files = ['feybon-mark-on-light', 'feybon-mark-on-dark', 'feybon-tile-cream', 'feybon-tile-night'];
      const round = (on, bg) => `<div class="r" style="background:${bg}">${img(`feybon-mark-on-${on}`, 'width:96px')}</div>`;
      return `<h1>Backgrounds</h1><p>The plain symbol works on light and on dark. On gray, strong color and photos its dots sink into the ground, so use a tile. A red frame means no: don't use that file there.</p>
<table style="table-layout:fixed"><tr><th style="width:140px"></th>${['Symbol, on light', 'Symbol, on dark', 'Tile, cream', 'Tile, night', 'Round avatar, cream', 'Round avatar, night'].map(t => `<th>${t}</th>`).join('')}</tr>
${GROUNDS.map(([name, bg]) => {
        const cells = [...files.map(f => img(f, 'width:96px')), round('light', CREAM), round('dark', NIGHT)];
        const verdicts = [symbolVerdict(bg, 'navy'), symbolVerdict(bg, 'sky'), tileVerdict(bg, 'cream'), tileVerdict(bg, 'night'), tileVerdict(bg, 'cream'), tileVerdict(bg, 'night')];
        return `<tr><th>${name}</th>${cells.map((a, i) => {
          const [ok, why] = verdicts[i];
          return `<td class="${ok ? 'ok' : 'no'}" style="background:${bg}">${a}<div class="v">${ok ? '' : 'No: '}${why}</div></td>`;
        }).join('')}</tr>`;
      }).join('')}</table>`;
    },
  },
  palette: {
    width: 1240,
    body() {
      const card = ([k, c]) => `<div style="border-radius:10px;overflow:hidden;background:#fff;border:1px solid #D9D0C2"><div style="height:84px;background:${c.hex}"></div>
<div style="padding:12px 14px"><b>${k}</b><div style="min-height:41px">${c.role}</div><code>${c.hex}<br>${c.oklch}<br>CMYK ${c.cmyk.join(' ')}<br>${c.contrast.cream.toFixed(2)}:1 on cream<br>${c.contrast.night.toFixed(2)}:1 on night</code></div></div>`;
      const group = names => `<div style="display:grid;grid-template-columns:repeat(${names.length},1fr);gap:12px;margin:0 0 14px">${names.map(n => card([n, tokens[n]])).join('')}</div>`;
      return `<h1>Colors</h1><p>Structure is ink, color is signal: navy, sky and the name's ink draw the structure; the six dots and the gold core carry the color.</p>
${group(['navy', 'sky', 'ink', 'cream', 'night', 'gold-deep'])}${group(['blue', 'violet', 'plum', 'red', 'amber', 'olive', 'gold'])}`;
    },
  },
  'clear-space': {
    width: 1240,
    body() {
      const g = geometry;
      const box = (label, name, w, h, inset, d) => {
        const [pl, pt, pw, ph] = inset; // the paint, in px
        return `<div><div style="position:relative;width:${w}px;height:${h}px;margin:36px auto 20px">
<div style="position:absolute;left:${pl - d}px;top:${pt - d}px;width:${pw + 2 * d}px;height:${ph + 2 * d}px;background:repeating-linear-gradient(45deg,#C8A04055 0 5px,transparent 5px 10px);outline:1px dashed #7A5A10"></div>
<div style="position:absolute;left:${pl}px;top:${pt}px;width:${pw}px;height:${ph}px;background:${CREAM}"></div>
<div style="position:absolute;inset:0">${img(name, `width:${w}px`)}</div>
<div style="position:absolute;left:${pl - d}px;top:${pt - d}px;width:${d}px;height:${d}px;border-radius:50%;background:#B4302A"></div></div><b>${label}</b></div>`;
      };
      const k = 200 / 128, m = 160 / 128, n = 300 / g.nameW;
      const sq = (r, s) => [(64 - r) * s, (64 - r) * s, 2 * r * s, 2 * r * s];
      const both = (label, name, w, at) => box(label, name, w, at.h * w / at.w, [at.dot, at.dot, at.w - 2 * at.dot, at.h - 2 * at.dot].map(v => v * w / at.w), at.dot * w / at.w);
      return `<h1>Clear space</h1><p>Keep one outer dot clear on every side, measured from the drawing itself. The red circle is that dot; nothing enters the striped band.</p>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 20px;text-align:center">
${box('Symbol', 'feybon-mark-on-light', 200, 200, sq(g.reach, k), g.dot * k)}${box('Small symbol', 'feybon-mark-min-on-light', 160, 160, sq(g.minReach, m), g.minDot * m)}
${both('Symbol plus name', 'feybon-lockup-on-light', 440, g.lockup)}${both('Small symbol plus name', 'feybon-lockup-min-on-light', 300, g.lockupMin)}
${box('Name', 'feybon-wordmark-on-light', 300, g.nameH * n, [0, 0, 300, g.nameH * n], g.lockup.dot * n)}</div>`;
    },
  },
  'minimum-size': {
    width: 1240,
    async body(b) {
      const row = async (label, name, w, below) => {
        const cell = async (size, good) => {
          const png = await shoot(b, `<div style="padding:4px;background:${CREAM}">${img(name, `width:${size}px`)}</div>`, { width: size + 8, height: Math.ceil(size * (/lockup/.test(name) ? (at => at.h / at.w)(/min/.test(name) ? geometry.lockupMin : geometry.lockup) : /wordmark/.test(name) ? geometry.nameH / geometry.nameW : 1)) + 8, scale: 1 });
          return `<td style="background:#fff;vertical-align:bottom"><img style="image-rendering:pixelated;width:${(size + 8) * (w > 60 ? 3 : 6)}px;max-width:none" src="data:image/png;base64,${png.toString('base64')}"><div style="padding-top:8px"><b>${size} px</b>, ${good ? 'the smallest that holds' : 'too small'}</div></td>`;
        };
        return `<tr><th>${label}</th>${await cell(w, true)}${await cell(below, false)}</tr>`;
      };
      const rows = [
        await row('Symbol', 'feybon-mark-on-light', smallest.mark, 18), await row('Small symbol', 'feybon-mark-min-on-light', smallest['mark-min'], 10),
        await row('Small tile', 'feybon-tile-min-night', smallest['tile-min'], 12), await row('Name', 'feybon-wordmark-on-light', smallest.wordmark, 40), await row('Symbol plus name', 'feybon-lockup-on-light', smallest.lockup, 80), await row('Small symbol plus name', 'feybon-lockup-min-on-light', smallest['lockup-min'], 44),
      ];
      return `<h1>Smallest sizes</h1><p>Real pixels from a 1x screen, enlarged. The right column is well under the limit, to show what goes wrong: a line drops under 3:1, or letters break or touch.</p><table>${rows.join('')}</table>`;
    },
  },
  misuse: {
    width: 1240,
    body() {
      const M = (s = '') => img('feybon-mark-on-light', `width:130px;${s}`);
      const L = (s = '') => img('feybon-lockup-on-light', `width:230px;${s}`);
      const cards = [
        ['Turn the symbol', CREAM, M('transform:rotate(45deg)')], ['Stretch it', CREAM, L('transform:scaleY(1.8)')], ['Change its colors', CREAM, M('filter:hue-rotate(120deg)')],
        ['Add a shadow or a glow', CREAM, M('filter:drop-shadow(0 8px 6px #0008)')], ['Use the light file on a dark ground', NIGHT, L()], ['Put the plain symbol on gray', '#808080', M()],
        ['Put it on a photo without a tile', PHOTO, M()], ['Fade it', CREAM, L('opacity:.3')],
      ];
      return `<h1>Don't</h1><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:14px">${cards.map(([t, bg, a]) => `<div><div style="height:170px;border-radius:10px;background:${bg};display:grid;place-items:center;overflow:hidden">${a}</div><div style="padding-top:8px;font-weight:600">${t}</div></div>`).join('')}</div>`;
    },
  },
};

const only = process.argv.slice(2);
withBrowser(async b => {
  for (const [name, f] of Object.entries(FIGURES)) {
    if (only.length && !only.includes(name)) continue;
    await shoot(b, await f.body(b), { width: f.width, css: CSS, file: path.join(KIT, 'figures', `${name}.png`) });
    console.log(`wrote figures/${name}.png`);
  }
}).catch(e => { console.error(e); process.exit(1); });
