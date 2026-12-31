// @ts-check
/**
 * lib/export/logo-colors.js — would one ink lose something this SVG logo shows?
 *
 * A logo wall paints a logo in one ink. Shapes that stand beside each other stay readable, whatever their colors were. A shape that lies ON another is only
 * seen by its color: words on a white background, light letters in a badge. In one ink the two are one blot, so such a logo keeps its own colors.
 *
 * So this works out which colors a file paints, the way a browser would (an element's own style, then the style sheet, then its attributes, then its parent),
 * and how far each shape reaches (`logo-extent.js`). Where it cannot tell, the logo keeps its colors: that is what it had.
 */

const { contrastRatio, hexToRgb, parseCssColor, relativeLuminance } = require('../core/color.js');
const { scanTags } = require('../core/tag-scan.js');
const { IDENTITY, matrixOf, overlap, ownBox, placed, times } = require('./logo-extent.js');

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'text', 'tspan', 'use', 'image']);
/** What is in these paints nothing itself, or a color this cannot follow. */
const UNSEEN = new Set(['clippath', 'mask', 'pattern', 'marker', 'filter', 'metadata']);
const BLACK = '#000000';
/** Two colors that lie on each other and differ by at least this are a mark and its ground (WCAG's least contrast for a graphic). Closer ones are one shape to the eye. */
const CONTRAST = 3;
/** White, or nearly: a ground, or letters on one, whatever is with it. */
const WHITE = 0.8;
const MANY = 3000; // more shapes than a logo has: it is a drawing

/** @typedef {Record<string, string>} Style */
/** @typedef {{ name: string, id: string | undefined, classes: string[], weight: number, said: ReturnType<typeof declarations> }} Rule */

/** What some CSS says, and apart from it what it insists on (`!important`). @param {string} css @returns {{ style: Style, first: Style }} */
function declarations(css) {
  /** @type {{ style: Style, first: Style }} */
  const said = { style: {}, first: {} };
  for (const one of css.split(';')) {
    const colon = one.indexOf(':');
    if (colon <= 0) continue;
    const value = one.slice(colon + 1);
    const mark = value.indexOf('!');
    said[mark < 0 ? 'style' : 'first'][one.slice(0, colon).trim().toLowerCase()] = value.slice(0, mark < 0 ? undefined : mark).trim();
  }
  return said;
}

/** One part of a selector, by its last word: `g .a > path.b` counts as `path.b`. @param {string} selector @param {Rule['said']} said @returns {Rule} */
function ruleOf(selector, said) {
  const last = selector.trim().split(/[\s>+~]+/).pop() ?? '';
  const id = /#([\w-]+)/.exec(last)?.[1];
  const classes = [...last.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  const name = /^[\w-]+/.exec(last)?.[0].toLowerCase() ?? '';
  return { name, id, classes, weight: (id ? 100 : 0) + classes.length * 10 + (name ? 1 : 0), said };
}

/**
 * The rules of a `<style>`. One in an `@media` counts as if it applied.
 * @param {string} css
 * @returns {Rule[]}
 */
function sheetRules(css) {
  /** @type {Rule[]} */
  const rules = [];
  /** @type {string[]} */
  const open = []; // the selectors and `@media` this is inside of
  const parts = css.split(/([{}])/);
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [words, mark] = [parts[i], parts[i + 1]];
    if (mark === '{') {
      open.push(words);
      continue;
    }
    const selector = open.pop() ?? '';
    if (!/^\s*@/.test(selector)) rules.push(...selector.split(',').map((one) => ruleOf(one, declarations(words))));
  }
  return rules;
}

/** @param {string} tag @returns {Style} */
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/\s([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g)].map(([, name, quoted]) => [name.toLowerCase(), quoted.slice(1, -1).trim()]));

/** @param {string} name @param {Style} attrs @param {Rule[]} rules @returns {Style} */
function styleOf(name, attrs, rules) {
  const classes = (attrs.class ?? '').split(/\s+/);
  const named = rules.filter((rule) => (!rule.name || rule.name === name) && (!rule.id || rule.id === attrs.id) && rule.classes.every((c) => classes.includes(c)));
  const own = declarations(attrs.style ?? '');
  return Object.assign({}, attrs, ...named.map((rule) => rule.said.style), own.style, ...named.map((rule) => rule.said.first), own.first);
}

/** A see-through color as the solid one, and one that cannot be seen as `none`. @param {string} value */
function solid(value) {
  const v = value.trim().toLowerCase();
  const hex = /^#(?:([\da-f]{6})([\da-f]{2})|([\da-f]{3})([\da-f]))$/.exec(v);
  if (hex) return /^0+$/.test(hex[2] ?? hex[4]) ? 'none' : `#${hex[1] ?? hex[3]}`;
  const call = /^((?:rgb|hsl)a?|oklch)\(([^()]*)\)$/.exec(v);
  if (!call) return v === 'transparent' ? 'none' : v;
  const [parts, slash] = call[2].split('/');
  const list = parts.split(',');
  const alpha = slash ?? (list.length === 4 ? list.pop() : undefined);
  return alpha !== undefined && Number.parseFloat(alpha) === 0 ? 'none' : `${call[1]}(${list.join(',')})`;
}

const isZero = (/** @type {string | undefined} */ value) => value !== undefined && Number.parseFloat(value) === 0;

/** @typedef {{ fill: string, stroke: string, color: string, pen: string, matrix: Matrix | null, hidden: boolean, unseen: boolean, stored: boolean }} Paint */
/** @typedef {import('./logo-extent.js').Matrix} Matrix */
/** @typedef {import('./logo-extent.js').Box} Box */

/** @param {Paint} from @param {string} name @param {Style} style @param {boolean} isRoot @returns {Matrix | null} */
function placeOf(from, name, style, isRoot) {
  if (isRoot) return IDENTITY;
  if (!from.matrix || name === 'svg' || name === 'symbol') return null; // a view of its own
  const own = style.transform ? matrixOf(style.transform) : IDENTITY;
  return own && times(from.matrix, own);
}

/** What an element hands to its children. @param {Paint} from @param {string} name @param {Style} style @param {boolean} isRoot @returns {Paint} */
function paintOf(from, name, style, isRoot) {
  const own = (/** @type {'fill' | 'stroke' | 'color'} */ key) => (style[key] && style[key] !== 'inherit' ? solid(style[key]) : from[key]);
  const color = own('color') === 'currentcolor' ? from.color : own('color');
  return {
    fill: own('fill'),
    stroke: own('stroke'),
    color,
    pen: style['stroke-width'] ?? from.pen,
    matrix: placeOf(from, name, style, isRoot),
    hidden: from.hidden || style.display === 'none' || style.visibility === 'hidden' || isZero(style.opacity),
    unseen: from.unseen || UNSEEN.has(name),
    stored: from.stored || name === 'defs' || name === 'symbol',
  };
}

/** The text without what stands between two marks, marks and all: a comment. @param {string} text @param {string} open @param {string} close */
function without(text, open, close) {
  let out = '';
  let at = 0;
  for (;;) {
    const start = text.indexOf(open, at);
    const end = start < 0 ? -1 : text.indexOf(close, start + open.length);
    if (end < 0) return out + text.slice(at);
    out += text.slice(at, start);
    at = end + close.length;
  }
}

/** @param {string} css  with no comments */
function withoutDarkScreen(css) {
  let out = '';
  let depth = 0; // how many braces deep in a block for a dark screen
  const parts = css.split(/([{}])/);
  for (let i = 0; i < parts.length; i += 2) {
    const [words, mark = ''] = [parts[i], parts[i + 1]];
    if (depth) depth += mark === '{' ? 1 : -1;
    else if (mark === '{' && words.replace(/\s/g, '').toLowerCase().includes('prefers-color-scheme:dark')) depth = 1;
    else out += words + mark;
  }
  return out;
}

/** The CSS of a `<style>` with no comments, and no colors for a dark screen: a slide does not turn dark with the screen it is on. @param {string} css */
const slideCss = (css) => withoutDarkScreen(without(css, '/*', '*/').replace(/<!\[CDATA\[|\]\]>/g, ''));

/** The rules of every `<style>` in the drawing, the strongest last. @param {string} drawing @param {ReturnType<typeof scanTags>} tags */
function rulesOf(drawing, tags) {
  const css = tags.map((m, i) => (i && m[3]?.toLowerCase() === 'style' ? drawing.slice(tags[i - 1].index + tags[i - 1][0].length, m.index) : '')).join('');
  return sheetRules(slideCss(css)).sort((a, b) => a.weight - b.weight);
}

/** Puts the values of the drawing's variables in. @param {string} drawing @returns {(style: Style) => Style} */
function variablesOf(drawing) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const one of drawing.split(/[;{}"'<>]/)) {
    const colon = one.indexOf(':');
    const name = one.slice(0, Math.max(0, colon)).trim();
    if (name.startsWith('--')) values.set(name, one.slice(colon + 1).trim());
  }
  if (!values.size) return (style) => style;
  const read = (/** @type {string} */ value) => value.replace(/var\(([^()]*)\)/g, (whole, inner) => values.get(inner.split(',')[0].trim()) ?? whole);
  return (style) => Object.fromEntries(Object.entries(style).map(([key, value]) => [key, read(value)]));
}

/** The color a shape is filled with, '' for one that names none, or `none`. @param {string} name @param {Style} style @param {Paint} paint */
function fillOf(name, style, paint) {
  if (name === 'line' || isZero(style['fill-opacity'])) return 'none';
  return paint.fill === 'currentcolor' ? paint.color : paint.fill;
}

/** @param {Style} style @param {Paint} paint */
function strokeOf(style, paint) {
  if (isZero(style['stroke-opacity']) || isZero(style['stroke-width'])) return 'none';
  return paint.stroke === 'currentcolor' ? paint.color : paint.stroke;
}

/** The part of the drawing that is shown. @param {Style} root */
function viewOf(root) {
  const view = (root.viewbox ?? '').trim().split(/[\s,]+/).map(Number);
  const [x, y, width, height] = view.length === 4 ? view : [0, 0, Number.parseFloat(root.width), Number.parseFloat(root.height)];
  return { x, y, width, height };
}

/** The colors in each gradient, by its address. One that borrows another's is left out. @param {ReturnType<typeof scanTags>} tags @param {Rule[]} rules */
function gradientsOf(tags, rules) {
  /** @type {Map<string, string[]>} */
  const found = new Map();
  /** @type {string[]} */
  let stops = [];
  for (const [tag, open] of tags) {
    const name = open?.toLowerCase() ?? '';
    if (name === 'stop') stops.push(solid(styleOf(name, attributes(tag), rules)['stop-color'] ?? BLACK));
    if (!name.endsWith('gradient')) continue;
    stops = [];
    found.set(`url(#${attributes(tag).id})`, stops);
  }
  return found;
}

/** @typedef {{ name: string, stored: boolean, fill: string, stroke: string, box: Box | null }} Shape */

/** Each shape that is drawn, with its colors. @param {string} text @param {number} from */
function shapesOf(text, from) {
  const drawing = without(text.slice(from), '<!--', '-->');
  const tags = scanTags(drawing);
  const rules = rulesOf(drawing, tags);
  const read = variablesOf(drawing);
  /** @type {Shape[]} */
  const shapes = [];
  /** @type {Paint[]} */
  const stack = [{ fill: '', stroke: 'none', color: 'ink', pen: '1', matrix: IDENTITY, hidden: false, unseen: false, stored: false }];
  /** @type {Style | undefined} */
  let root;
  for (const [tag, open, selfClose] of tags) {
    if (!open) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const name = open.toLowerCase();
    const style = read(styleOf(name, attributes(tag), rules));
    const paint = paintOf(stack[stack.length - 1], name, style, !root);
    root ??= style;
    if (!selfClose) stack.push(paint);
    if (!SHAPES.has(name) || paint.hidden || paint.unseen) continue;
    const stroke = strokeOf(style, paint);
    // A sharp corner reaches past half the width of the line.
    const box = paint.stored ? null : placed(ownBox(name, style, viewOf(root)), paint.matrix, stroke === 'none' ? 0 : 2 * Number(paint.pen.replace(/px$/, '')));
    shapes.push({ name, stored: paint.stored, fill: fillOf(name, style, paint), stroke, box });
  }
  return { root: root ?? {}, shapes, gradients: gradientsOf(tags, rules) };
}

/** Every color the logo paints and where, in the order they are painted. @param {Style} root @param {Shape[]} shapes @returns {{ paint: string, box: Box | null }[]} */
function paintsOf(root, shapes) {
  const { x, y, width, height } = viewOf(root);
  const anyStored = shapes.some((shape) => shape.stored);
  const plainUse = shapes.some((shape) => shape.name === 'use' && !shape.fill);
  const painted = shapes.flatMap(({ name, stored, fill, stroke, box }) => {
    // Black when nothing names one. A shape kept for a reuse asks the `<use>`, and that one asks the shape.
    const named = fill || (stored ? !plainUse : name === 'use' && anyStored);
    return [{ paint: fill || (named ? 'none' : BLACK), box }, { paint: stroke, box }];
  });
  return [{ paint: solid(root['background-color'] ?? root.background ?? 'none'), box: /** @type {Box} */ ([x, y, x + width, y + height]) }, ...painted].filter(({ paint }) => paint !== 'none');
}

/** Are these two colors told apart, one on the other? What is no color it knows may be any. @param {string[]} some @param {string[]} others */
function toldApart(some, others) {
  const [a, b] = [some, others].map((colors) => colors.map(parseCssColor));
  return !a.length || !b.length || a.some((one) => b.some((other) => {
    if (!one || !other) return true;
    const [isWhite, otherIsWhite] = [one, other].map((hex) => relativeLuminance(hexToRgb(hex)) > WHITE);
    return isWhite !== otherIsWhite || contrastRatio(one, other) >= CONTRAST;
  }));
}

/**
 * Does this logo keep its own colors? Yes for one that holds a picture, and one where a shape lies on another in a color that is told apart from it, or in any
 * other color when the one below covers the whole drawing.
 * @param {string} text  the logo file
 * @param {number} from  where its `<svg` starts
 * @returns {boolean}
 */
function needsItsColors(text, from) {
  const { root, shapes, gradients } = shapesOf(text, from);
  if (shapes.length > MANY || shapes.some((shape) => shape.name === 'image')) return true;
  const { x, y, width, height } = viewOf(root);
  const covers = (/** @type {Box | null} */ box) => !!box && box[0] <= x + width * 0.01 && box[1] <= y + height * 0.01 && box[2] >= x + width * 0.99 && box[3] >= y + height * 0.99;
  /** @type {Map<string, boolean>} */
  const known = new Map();
  const apart = (/** @type {string} */ a, /** @type {string} */ b) => {
    const key = `${a} ${b}`;
    const seen = known.get(key) ?? toldApart(gradients.get(a) ?? [a], gradients.get(b) ?? [b]);
    known.set(key, seen);
    return seen;
  };
  const paints = paintsOf(root, shapes);
  return paints.some((top, i) => paints.slice(0, i).some((under) => top.paint !== under.paint && overlap(top.box, under.box) && (covers(under.box) || apart(top.paint, under.paint))));
}

module.exports = { needsItsColors, slideCss };
