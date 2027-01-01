/**
 * Which tile a logo needs, from the logo's own pixels. The rule and its numbers: engineering/decisions/2027-01-01-logo-tiles.md §2.
 *
 * The answer depends on the file alone, never on the palette or on light and dark, so a logo is looked at once. The sheet
 * makes the tile's color from the stamp (§3), so no color is decided here except a file's own background.
 *
 * It also says where the logo goes (§5): every tile on a wall is the same size, and the logo's drawn part stands in the middle
 * of it, at one visual weight for every logo.
 *
 * `factsFromPixels`, `placeOf`, `steadySvg`, `sizeFor` and `stampOf` are pure. Only `factsOf` needs a browser.
 */
const { relativeLuminance, rgbToHex, hexToOklab } = require('./color.js');
const { aspectFromSvgTag } = require('./image-aspect.js');

/** About 240 × 240, whatever the shape: a long name keeps strokes that can be read. */
const PIXELS = 57600;
/** Every color up to this brightness (WCAG luminance) has 3 to 1 on every light tile, every color from it on every deep one. */
const TURN = 0.21;
/** Black and white on one edge: a tile of brightness 0.18 gives both 3 to 1. */
const MID_DARK = 0.025;
const MID_LIGHT = 0.66;
/** Typical tiles, for a see-through logo: its colors are what shows over them. */
const OVER = { light: [245, 244, 242], deep: [34, 44, 54] };
const SOLID = 230;
const CLEAR = 30;
/** How far from a pixel its edge is looked for. An outline drawn soft has no clear neighbor closer than this. */
const REACH = 3;
/** Two colors this close in oklab are one color of the logo. */
const SAME = 0.11;
/** A color with less tint than this is a gray. */
const GRAY = 0.035;
const ONE_HUE = 0.971033;

/** A wall's tile is this much wider than it is high. MUST equal `aspect-ratio` in logo-wall.styles.css. */
const TILE_ASPECT = 2.5;
/** How much of a tile's height squared a logo covers: halfway between the box around it and the ink in that box. */
const WEIGHT = 0.31;
/** The most of a tile's height a logo takes, and the margin it keeps at each side, in tile heights. */
const MOST_HIGH = 0.72;
const MARGIN = 0.175;
/** A pixel of a file with its own background belongs to the logo when it is this far from that background, in oklab. */
const OFF_GROUND = 0.1;

const far = (a, b) => Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);
const labOf = (rgb) => hexToOklab(rgbToHex(rgb));

/** The size to look at a picture of this shape in, or null when it has none. */
function sizeFor(width, height) {
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.sqrt(PIXELS / (width * height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The file's background, when it draws one: all four corners opaque and alike. Read two pixels in, because Firefox and
 * Safari keep an SVG's exact shape and leave part of the last row clear.
 */
function ownGround(data, w, h) {
  if (w < 5 || h < 5) return null;
  const at = [2 * w + 2, 3 * w - 3, (h - 3) * w + 2, (h - 2) * w - 3].map((i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]]);
  if (at.some((c) => c[3] <= 250)) return null;
  const labs = at.map((c) => labOf(c.slice(0, 3)));
  return labs.every((l) => far(l, labs[0]) < 0.04) ? at[0].slice(0, 3) : null;
}

/** One pixel as it looks over `over`, or its own color when nothing shows through. */
function seen(data, i, over) {
  if (!over) return [data[i], data[i + 1], data[i + 2]];
  const t = data[i + 3] / 255;
  return over.map((o, k) => data[i + k] * t + o * (1 - t));
}

/** Near-equal pixels counted together: how many, how many of them on the edge, and the sum of their colors. */
function binsOf(data, w, h, over) {
  const clear = (x, y) => x < 0 || y < 0 || x >= w || y >= h || data[(y * w + x) * 4 + 3] < CLEAR;
  const onEdge = (x, y) => clear(x + REACH, y) || clear(x - REACH, y) || clear(x, y + REACH) || clear(x, y - REACH);
  const least = over ? CLEAR : SOLID;
  const bins = new Map();
  for (let p = 0; p < w * h; p++) {
    if (data[p * 4 + 3] < least) continue;
    const rgb = seen(data, p * 4, over);
    const key = ((rgb[0] >> 3) << 10) | ((rgb[1] >> 3) << 5) | (rgb[2] >> 3);
    const bin = bins.get(key) || { key, n: 0, e: 0, sum: [0, 0, 0] };
    bins.set(key, bin);
    bin.n++;
    for (let k = 0; k < 3; k++) bin.sum[k] += rgb[k];
    if (onEdge(p % w, Math.floor(p / w))) bin.e++;
  }
  // Largest first, then by color, so the order never depends on the browser.
  return [...bins.values()].sort((p, q) => q.n - p.n || p.key - q.key);
}

/**
 * The part of the file the logo really draws: the box around it, as shares of the file (`x`, `y`, `w`, `h`), and how much of
 * that box is ink (`fill`). Files often carry empty margins, more on one side than on the other. A file's own background
 * counts as empty. A box that would be empty is the whole file.
 */
function drawnBox(data, w, h, own) {
  const ground = own && labOf(own);
  const memo = new Map();
  const onGround = (i) => {
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    if (!memo.has(key)) memo.set(key, far(labOf([data[i], data[i + 1], data[i + 2]]), ground) < OFF_GROUND);
    return memo.get(key);
  };
  let [x0, y0, x1, y1, ink] = [w, h, 0, 0, 0];
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    const on = data[i + 3] / 255;
    if (on <= 0.1 || (ground && onGround(i))) continue;
    const x = p % w;
    const y = Math.floor(p / w);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y + 1);
    ink += on;
  }
  if (x1 <= x0) return { x: 0, y: 0, w: 1, h: 1, fill: 1 };
  return { x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h, fill: ink / ((x1 - x0) * (y1 - y0)) };
}

/** The logo's colors, each with its share of the logo (`area`) and of its edge (`edge`). `over` is what shows through a see-through logo. */
function colorsOf(data, w, h, over) {
  const groups = [];
  let area = 0;
  let edge = 0;
  for (const bin of binsOf(data, w, h, over)) {
    const rgb = bin.sum.map((v) => v / bin.n);
    const lab = labOf(rgb);
    let home = groups.find((g) => far(g.lab, lab) < SAME);
    if (!home) groups.push((home = { lab, y: relativeLuminance(rgb), area: 0, edge: 0 }));
    home.area += bin.n;
    home.edge += bin.e;
    area += bin.n;
    edge += bin.e;
  }
  return groups.map((g) => ({ ...g, area: g.area / area, edge: g.edge / (edge || 1) })).filter((g) => g.area > 0.025 || g.edge > 0.04);
}

const SERVES = { light: (y) => y <= TURN, deep: (y) => y >= TURN, mid: (y) => y <= MID_DARK || y >= MID_LIGHT };

/**
 * The ground for the colors that touch the tile: the first of light, deep and mid that serves them all, or else the one
 * that keeps the most of the logo in sight, by area: a thin light ring around a dark mark has the longer edge, and losing it
 * costs less than losing the mark. `touching` holds the colors as they look on each ground.
 */
function groundOf(touching) {
  let best = null;
  for (const ground of ['light', 'deep', 'mid']) {
    const colors = touching[ground] || touching.light;
    const all = colors.reduce((s, c) => s + c.area, 0);
    const served = colors.reduce((s, c) => s + (SERVES[ground](c.y) ? c.area : 0), 0);
    const share = all ? served / all : 1;
    if (!best || share > best.share + 1e-9) best = { ground, share };
  }
  return { ground: best.ground, whole: best.share > 1 - 1e-9 };
}

/**
 * Where the whole file goes in a tile, as shares of the tile (`left`, `top`, `width`, `height`), so that its drawn part is in
 * the middle and as heavy as every other logo's. `aspect` is the file's width over its height. The file may reach past the
 * tile where it is empty, or its own background, which is the tile's color.
 */
function placeOf(box, aspect, tileAspect = TILE_ASPECT) {
  // In tile heights. The file is `aspect` wide and 1 high before scaling.
  const wide = box.w * aspect;
  const scale = Math.min(Math.sqrt(WEIGHT / (wide * box.h * Math.sqrt(box.fill))), (tileAspect - 2 * MARGIN) / wide, MOST_HIGH / box.h);
  const width = (aspect * scale) / tileAspect;
  return { left: 0.5 - (box.x + box.w / 2) * width, top: 0.5 - (box.y + box.h / 2) * scale, width, height: scale };
}

/**
 * How far the tile leans to the logo's main color: two numbers in oklab, or zeros for a gray logo. Browsers smooth an edge
 * differently, so nothing here may flip on a few pixels: two colors of nearly the same weight cancel each other instead of
 * one of them winning. (Picking the heaviest gave Feybon's own logo a gold tile in Firefox and a lilac one elsewhere.)
 */
function leanOf(bins, ground) {
  if (ground === 'mid') return { a: 0, b: 0 };
  const colors = bins.map((bin) => ({ n: bin.n, lab: labOf(bin.sum.map((v) => v / bin.n)) }));
  const all = colors.reduce((s, c) => s + c.n, 0);
  let [hued, weight, chroma] = [0, 0, 0];
  const hues = new Float64Array(72);
  const at = (k) => (k * 2 * Math.PI) / hues.length;
  for (const { n, lab } of colors) {
    const strength = Math.hypot(lab.a, lab.b);
    if (strength <= GRAY) continue;
    const w = n * (strength - GRAY);
    hued += n;
    weight += w;
    chroma += w * strength;
    const hue = Math.atan2(lab.b, lab.a);
    for (let k = 0; k < hues.length; k++) hues[k] += w * Math.max(0, Math.cos(at(k) - hue)) ** 4;
  }
  if (!weight) return { a: 0, b: 0 };
  let [a, b, sum] = [0, 0, 0];
  hues.forEach((h, k) => {
    const pull = h ** 4;
    a += pull * Math.cos(at(k));
    b += pull * Math.sin(at(k));
    sum += pull;
  });
  // A dot of color on a black logo counts for less than a colored logo.
  const far = Math.min(ground === 'light' ? 0.022 : 0.042, (chroma / weight) * 0.3) * Math.min(1, hued / all / 0.05);
  // One hue alone comes back as `ONE_HUE` of its length, because the sum is a little wide.
  return { a: (a / sum / ONE_HUE) * far, b: (b / sum / ONE_HUE) * far };
}

/**
 * What the tile needs to know about a logo, from its pixels (RGBA, `w` × `h`). Null when nothing is drawn.
 * `whole` is false when some color on the edge has less than 3 to 1 on every ground there is.
 */
function factsFromPixels(data, w, h) {
  const own = ownGround(data, w, h);
  if (own) return { ground: 'own', own: rgbToHex(own), a: 0, b: 0, whole: true, box: drawnBox(data, w, h, own) };
  let drawn = 0;
  let solid = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] >= CLEAR) drawn++;
    if (data[i] >= SOLID) solid++;
  }
  if (!drawn) return null;
  const through = solid < drawn / 10;
  const light = colorsOf(data, w, h, through ? OVER.light : null);
  const deep = through ? colorsOf(data, w, h, OVER.deep) : light;
  const touch = (colors) => colors.filter((c) => c.edge >= 0.04);
  const { ground, whole } = groundOf({ light: touch(light), deep: touch(deep) });
  return { ground, whole, box: drawnBox(data, w, h, null), ...leanOf(binsOf(data, w, h, through ? OVER[ground === 'deep' ? 'deep' : 'light'] : null), ground) };
}

/** The SVG with `width` and `height` in pixels, from its `viewBox` when it has none. */
function sizedSvg(text) {
  const at = text.search(/<svg[\s>]/i);
  const end = text.indexOf('>', at);
  if (at < 0 || end < 0) return text;
  const tag = text.slice(at, end + 1);
  const size = aspectFromSvgTag(tag);
  const inPixels = /\swidth=["'][\d.]+(?:px)?["']/i.test(tag) && /\sheight=["'][\d.]+(?:px)?["']/i.test(tag);
  if (!size || inPixels) return text;
  const bare = tag.slice(4).replace(/\s(?:width|height)=(?:"[^"]*"|'[^']*')/gi, '');
  return `${text.slice(0, at)}<svg width="${size.w}" height="${size.h}"${bare}${text.slice(end + 1)}`;
}

/**
 * An SVG that every browser draws alike: with a size in pixels, and without its own dark mode.
 *
 * Firefox draws nothing on a canvas for an SVG sized in percent or not at all, so the size of its `viewBox` is written in.
 *
 * Chromium and Firefox draw those colors by the scheme of the `<img>`, Safari by the
 * device, and a canvas by a third rule, so the same file would be measured in one set and drawn in another. The tile
 * decides light or dark for the logo, so the file always shows its light colors.
 */
function steadySvg(text) {
  return sizedSvg(text).replace(/prefers-color-scheme\s{0,9}:\s{0,9}(light|dark)/gi, (_, mode) => (mode.toLowerCase() === 'dark' ? 'max-width: 0px' : 'min-width: 0px'));
}

/** The answer as the page carries it: the value of `data-tile`, and the custom properties for its `style`. A wall is `calm`: no tile leans. */
function stampOf(facts, { calm = false } = {}) {
  if (!facts) return null;
  const n = (v) => String(Number(v.toFixed(4)) || 0);
  if (facts.ground === 'own') return { tile: 'own', style: `--tile-own:${facts.own}` };
  // No lean: the deck's own card color, whole.
  if (calm || !(facts.a || facts.b)) return { tile: facts.ground, style: '' };
  return { tile: facts.ground, style: `--tile-k:0.5;--tile-a:${n(facts.a)};--tile-b:${n(facts.b)}` };
}

/** `placeOf` as custom properties, for the picture in a wall's tile. `--logo-ink` is how high the logo itself is, for lib/core/logo-small.js. */
function placeStyle(facts, aspect) {
  const at = placeOf(facts.box, aspect);
  const n = (v) => Number(v.toFixed(5));
  return `--logo-left:${n(at.left)};--logo-top:${n(at.top)};--logo-width:${n(at.width)};--logo-height:${n(at.height)};--logo-ink:${n(facts.box.h * at.height)}`;
}

/** A corner tile's side margin, and the least and most it is wide, in tile heights. */
const CORNER_MARGIN = 0.2;
const CORNER_WIDE = [1, 3.75];

/**
 * The corner tile fits its logo: one height for every logo, and as wide as the logo at a wall's weight needs. The file is
 * the image's content box, so it cannot reach past the tile: a file with a wide empty margin makes the logo smaller, never
 * off center. Everything is in tile heights.
 */
function cornerBox(box, aspect) {
  const wide = box.w * aspect;
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const wished = Math.min(Math.sqrt(WEIGHT / (wide * box.h * Math.sqrt(box.fill))), MOST_HIGH / box.h);
  const tile = Math.min(CORNER_WIDE[1], Math.max(CORNER_WIDE[0], wide * wished + 2 * CORNER_MARGIN));
  const scale = Math.min(wished, (tile - 2 * CORNER_MARGIN) / wide, tile / 2 / (aspect * Math.max(cx, 1 - cx)), 0.5 / Math.max(cy, 1 - cy));
  const left = tile / 2 - cx * aspect * scale;
  const top = 0.5 - cy * scale;
  return { tile, top, right: tile - left - aspect * scale, bottom: 1 - top - scale, left, scale };
}

/** `cornerBox` as the image's style, and the tile's width as a CSS length. */
function cornerStyle(facts, aspect) {
  const at = cornerBox(facts.box, aspect);
  const n = (v) => Math.max(0, Number(v.toFixed(4)));
  return { style: `--logo-pt:${n(at.top)};--logo-pr:${n(at.right)};--logo-pb:${n(at.bottom)};--logo-pl:${n(at.left)};--logo-ink:${n(facts.box.h * at.scale)}`, width: `calc(4cqi * var(--logo-scale, 1) * ${n(at.tile)})` };
}

const canvasFor = (doc, width, height) => {
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
};

/** Some browsers answer with noise when a page reads its own canvas. One pixel of a known color tells. */
function readsTrue(doc) {
  const g = canvasFor(doc, 2, 2);
  if (!g) return false;
  g.fillStyle = 'rgb(12 120 220)';
  g.fillRect(0, 0, 2, 2);
  return [...g.getImageData(0, 0, 2, 2).data].every((v, i) => Math.abs(v - [12, 120, 220, 255][i % 4]) <= 2);
}

/** The facts of a loaded `<img>`, or null when its pixels cannot be read: another site's file, a broken one, or noise. */
function factsOf(image) {
  const doc = image.ownerDocument;
  const size = sizeFor(image.naturalWidth, image.naturalHeight);
  if (!size) return null;
  try {
    if (!readsTrue(doc)) return null;
    const g = canvasFor(doc, size.width, size.height);
    g.drawImage(image, 0, 0, size.width, size.height);
    return factsFromPixels(g.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
  } catch {
    return null;
  }
}

module.exports = { TILE_ASPECT, TURN, cornerBox, cornerStyle, factsFromPixels, factsOf, groundOf, placeOf, placeStyle, sizeFor, stampOf, steadySvg };
