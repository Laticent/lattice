// @ts-check
/**
 * lib/export/logo-colors.js — would one ink lose something this SVG logo shows?
 *
 * A logo wall paints a logo in one ink. A logo of one color is the same picture in it. In a logo of more colors, one shape may be seen by its color alone:
 * words on a white background, light letters in a badge, the stripes of a flag. In one ink those are a blot, so such a logo keeps its own colors.
 *
 * So this works out which colors a file paints, the way a browser would (an element's own style, then the style sheet, then its attributes, then its parent).
 * Where the shapes stand does not matter, and is not asked. Where it cannot tell, the logo keeps its colors: that is what it had.
 */

const { parseCssColor } = require('../core/color.js');
const { scanTags } = require('../core/tag-scan.js');

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'text', 'tspan', 'use', 'image']);
/** What is in these paints nothing itself, or a color this cannot follow. */
const UNSEEN = new Set(['clippath', 'mask', 'pattern', 'marker', 'filter', 'metadata']);
const BLACK = '#000000';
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

/** A tag's attributes; of one said twice, the first. @param {string} tag @returns {Style} */
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/\s([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g)].reverse().map(([, name, quoted]) => [name.toLowerCase(), quoted.slice(1, -1).trim()]));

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

/** @typedef {{ fill: string, stroke: string, color: string, hidden: boolean, veiled: boolean, unseen: boolean, stored: boolean }} Paint */
/** What an element hands to its children. @param {Paint} from @param {string} name @param {Style} style @returns {Paint} */
function paintOf(from, name, style) {
  const own = (/** @type {'fill' | 'stroke' | 'color'} */ key) => (style[key] && style[key] !== 'inherit' ? solid(style[key]) : from[key]);
  const color = own('color') === 'currentcolor' ? from.color : own('color');
  return {
    fill: own('fill'),
    stroke: own('stroke'),
    color,
    hidden: from.hidden || style.display === 'none' || isZero(style.opacity),
    veiled: style.visibility && style.visibility !== 'inherit' ? style.visibility !== 'visible' : from.veiled, // a child can be shown again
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

/** @typedef {{ name: string, stored: boolean, fill: string, stroke: string }} Shape */

/** Each shape that is drawn, with its colors. @param {string} text @param {number} from */
function shapesOf(text, from) {
  const drawing = without(text.slice(from), '<!--', '-->');
  const tags = scanTags(drawing);
  const rules = rulesOf(drawing, tags);
  const read = variablesOf(drawing);
  /** @type {Shape[]} */
  const shapes = [];
  /** @type {Paint[]} */
  const stack = [{ fill: '', stroke: 'none', color: 'ink', hidden: false, veiled: false, unseen: false, stored: false }];
  /** @type {Style | undefined} */
  let root;
  for (const [tag, open, selfClose] of tags) {
    if (!open) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const name = open.toLowerCase();
    const style = read(styleOf(name, attributes(tag), rules));
    const paint = paintOf(stack[stack.length - 1], name, style);
    root ??= style;
    if (!selfClose) stack.push(paint);
    if (!SHAPES.has(name) || paint.hidden || paint.veiled || paint.unseen) continue;
    shapes.push({ name, stored: paint.stored, fill: fillOf(name, style, paint), stroke: strokeOf(style, paint) });
  }
  const gradients = tags.filter(([, open]) => open?.toLowerCase().endsWith('gradient')).map(([tag]) => `url(#${attributes(tag).id})`);
  return { root: root ?? {}, shapes, gradients, unsure: tags.some(([tag]) => /["']|=\S/.test(tag.replace(/"[^"]*"|'[^']*'/g, ' '))) };
}

/** Every color the logo paints. @param {Style} root @param {Shape[]} shapes */
function paintsOf(root, shapes) {
  const anyStored = shapes.some((shape) => shape.stored);
  const plainUse = shapes.some((shape) => shape.name === 'use' && !shape.fill);
  const painted = shapes.flatMap(({ name, stored, fill, stroke }) => {
    // Black when nothing names one. A shape kept for a reuse asks the `<use>`, and that one asks the shape.
    const named = fill || (stored ? !plainUse : name === 'use' && anyStored);
    return [fill || (named ? 'none' : BLACK), stroke];
  });
  return [solid(root['background-color'] ?? root.background ?? 'none'), ...painted].filter((paint) => paint !== 'none');
}

/**
 * Does this logo keep its own colors? Yes for one of more than one color, and for one that holds a picture. A gradient is one color when it is the only one.
 * @param {string} text  the logo file
 * @param {number} from  where its `<svg` starts
 * @returns {boolean}
 */
function needsItsColors(text, from) {
  const { root, shapes, gradients, unsure } = shapesOf(text, from);
  if (unsure || shapes.length > MANY || shapes.some((shape) => shape.name === 'image')) return true;
  const paints = [...new Set(paintsOf(root, shapes).map((paint) => parseCssColor(paint) ?? paint))];
  return paints.length > 1 || paints.some((paint) => paint.startsWith('url(') && !gradients.includes(paint));
}

module.exports = { needsItsColors, slideCss };
