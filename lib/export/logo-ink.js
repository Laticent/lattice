
/**
 * lib/export/logo-ink.js — an SVG logo in the slide's ink, still an SVG, so a PDF draws it sharp at any zoom.
 *
 * The Studio draws a logo as a mask: whatever is solid in the file takes one color, the wall's `--logo-ink`. For a logo of plain shapes that is
 * the same as giving every shape that color (`currentColor`), which is what this does. A PDF keeps those shapes as shapes, where it turns a mask
 * into pixels.
 *
 * It answers null for anything whose colors decide what is solid, or that this cannot be sure of: a gradient, a filter, a see-through color, a
 * style that is not one class, words with no font or size of their own (the page would give them the deck's). The caller then uses the mask, as for a PNG.
 */

const { parseCssColor } = require('../core/color.js');
const { scanTags } = require('../core/tag-scan.js');
const { needsItsColors, slideCss } = require('./logo-colors.js');

const PLAIN = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc', 'style', 'defs', 'clippath',
  // What Inkscape writes beside the drawing, none of it drawn.
  'metadata', 'sodipodi', 'inkscape', 'rdf', 'cc', 'dc']);
const NO_COLOR = /^(?:none|inherit|currentcolor)$/i;
/** Anything with a bracket that is not `rgb(`: an address, a variable, a filter. And what mixes colors. */
const NOT_PLAIN = /(?<!rgb)\(|@|\/\*|\\|blend/i;

/** What a style may say: how the drawing is painted and its words set. Anything else (`position`, `width`) would move the logo on the slide, which the mask cannot do. */
const PAINTS = /^(?:fill|stroke|color|opacity|clip|font|text|letter|word|paint|shape|image|stop|enable|isolation|display|visibility|overflow|marker|line-height|white-space|direction|writing|vector|baseline|dominant|-inkscape)(?:-|$)/;

const CLASS_ATTR = /\sclass\s*=\s*("[^"]*"|'[^']*')/i;
const STYLE_ATTR = /\sstyle\s*=\s*("[^"]*"|'[^']*')/i;

class NotPlain extends Error {}
const refuse = () => {
  throw new NotPlain();
};

function ink(value) {
  const v = value.trim();
  if (NO_COLOR.test(v)) return v;
  return parseCssColor(v) ? 'currentColor' : refuse(); // a see-through color, and a word that is no color, give null
}

/** @typedef {(value: string) => string} Painter  a color as it is to be written */

/** `fill: #123; stroke: red` with its colors changed. */
function inkDeclarations(css, paint) {
  if (NOT_PLAIN.test(css)) refuse();
  return css
    .split(';')
    .map((one) => {
      const colon = one.indexOf(':');
      if (colon < 0) return one;
      const name = one.slice(0, colon).trim().toLowerCase();
      if (!PAINTS.test(name)) refuse();
      if (!['fill', 'stroke', 'color'].includes(name)) return one;
      const important = /!\s*important\s*$/i.exec(one)?.[0] ?? '';
      return `${one.slice(0, colon)}:${paint(one.slice(colon + 1, one.length - important.length))}${important}`;
    })
    .join(';');
}

/** The rules of a `<style>` of single classes (`.cls-1, .cls-2 { … }`), in order. */
function sheetRules(css, paint) {
  return slideCss(css).split('}').filter((rule) => rule.trim()).map((rule) => {
    const [selector, declarations, more] = rule.split('{');
    const classes = selector.split(',').map((c) => c.trim());
    if (declarations === undefined || more !== undefined || !classes.every((c) => /^\.[\w-]+$/.test(c))) refuse();
    return { classes: classes.map((c) => c.slice(1)), css: inkDeclarations(declarations, paint).trim().replaceAll('"', "'") };
  });
}

/**
 * What the sheet says of a tag's classes, written on the tag. The player keeps no `<style>` inside a slide, and every logo from one drawing program has a
 * `.cls-1`. A tag's own style comes last, as it wins.
 */
function withRules(tag, rules) {
  const named = CLASS_ATTR.exec(tag);
  if (!named) return tag;
  const classes = named[1].slice(1, -1).trim().split(/\s+/);
  const css = rules.filter((rule) => rule.classes.some((c) => classes.includes(c))).map((rule) => rule.css);
  const own = STYLE_ATTR.exec(tag);
  if (own) css.push(own[1].slice(1, -1).replaceAll('"', "'"));
  const rest = tag.replace(CLASS_ATTR, '').replace(STYLE_ATTR, '');
  const name = /^<[\w:-]+/.exec(rest)[0];
  return css.length ? `${name} style="${css.join(';')}"${rest.slice(name.length)}` : rest;
}

function inkTag(tag, prefix, paint) {
  const out = tag.replace(/\s([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g, (whole, name, quoted) => {
    const [q, value] = [quoted[0], quoted.slice(1, -1)];
    const put = (v) => ` ${name}=${q}${v}${q}`;
    if (/^on|^mask$|^filter$/i.test(name) || (/^(?:fill|stroke|color|style|class|clip-path|id)$/.test(name) && /[&<]/.test(value))) refuse();
    if (/^(?:fill|stroke|color)$/.test(name)) return put(paint(value));
    // A clip is a shape, whatever its color. Its name is changed with the ids, which every logo on the page shares.
    if (name === 'clip-path') return value.startsWith('url(#') && value.endsWith(')') ? put(`url(#${prefix}${value.slice(5)}`) : refuse();
    if (name === 'id') return put(prefix + value);
    if (name === 'style') return put(inkDeclarations(value, paint));
    return whole;
  });
  // A quote left over is an attribute this did not read, or a `>` inside one.
  if (/["'][^"'=]*$/.test(out.replace(/"[^"]*"|'[^']*'/g, ''))) refuse();
  return out;
}

/** The root tag, with what the file's own page would give it and the slide's page does not: a color for shapes that name none, and a view of the whole drawing. */
function inkRoot(root) {
  const attr = (name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)`, 'i').exec(root)?.[1];
  // The mask shows a drawing that hides itself in the page, and never what spills out of its box.
  if (attr('overflow')) refuse();
  if (/(?:^|;)\s*(?:display|overflow)\s*:/i.test(STYLE_ATTR.exec(root)?.[1].slice(1, -1) ?? '')) refuse();
  // The mask centers the whole drawing in its box, and an SVG that says to sit elsewhere would not.
  if (attr('preserveAspectRatio') && !attr('preserveAspectRatio').startsWith('xMidYMid')) refuse();
  const [w, h] = ['width', 'height'].map((name) => /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(attr(name) ?? '')?.[1]);
  if (attr('viewBox') === undefined && !(w && h)) refuse();
  return `<svg${attr('fill') === undefined ? ' fill="currentColor"' : ''}${attr('viewBox') === undefined ? ` viewBox="0 0 ${w} ${h}"` : ''}${root.slice('<svg'.length)}`;
}

/** Where the logo's own `<svg` starts, or -1 for a file with entities to fill in, or whose first `<svg>` is a word in a comment. */
function startOf(text) {
  const from = text.search(/<svg[\s/>]/i);
  const before = text.slice(0, Math.max(0, from));
  return before.includes('[') || before.lastIndexOf('<!--') > before.lastIndexOf('-->') ? -1 : from;
}

function inkMarkup(text, from, prefix, paint) {
  const parts = [];
  const rules = [];
  let at = from;
  for (const m of scanTags(text, from)) {
    const [tag, open, , close] = m;
    const name = (open || close).toLowerCase();
    if (!PLAIN.has(name)) refuse();
    const between = text.slice(at, m.index);
    at = m.index + tag.length;
    if (name === 'style') {
      if (/\smedia\s*=/i.test(tag)) refuse();
      if (close) rules.push(...sheetRules(between, paint));
      else parts.push(between);
    } else parts.push(between, open ? { tag } : tag);
  }
  return parts.map((part) => {
    if (typeof part === 'string') return part;
    const tag = inkTag(withRules(part.tag, rules), prefix, paint);
    if (paint === ink && /^<text/i.test(tag) && !(/font-family/i.test(tag) && /font-size/i.test(tag))) refuse();
    return tag;
  }).join('');
}

/** @param {string} text @param {string} prefix @param {Painter} paint @returns {string | null} */
function painted(text, prefix, paint) {
  const from = startOf(text);
  if (from < 0) return null;
  try {
    // `</style >` ends a style too.
    const svg = inkMarkup(text.replace(/<\/style\s{1,99}>/gi, '</style>'), from, prefix, paint);
    const end = svg.indexOf('>');
    return paint === ink ? inkRoot(svg.slice(0, end)) + svg.slice(end) : svg;
  } catch (err) {
    if (err instanceof NotPlain) return null;
    throw err;
  }
}

/**
 * @param {string} text  the logo file
 * @param {string} prefix  put before its ids
 * @returns {string | null}
 */
const inkedSvg = (text, prefix) => painted(text, prefix, ink);

/**
 * A logo that needs its own colors, in them. Its style sheet is written on its shapes and its ids get the prefix, as for an inked one, so two logos cannot
 * restyle each other. One this cannot read goes in as it is, from its `<svg>` on: the wall is packed only when that comes first.
 * @param {string} text
 * @param {string} prefix
 * @returns {string | null}  null for a logo that takes the ink
 */
function ownColorSvg(text, prefix) {
  const from = startOf(text);
  if (!needsItsColors(text, Math.max(0, from))) return null;
  return painted(text, prefix, (value) => value.trim()) ?? (from < 0 ? text.replace(/^\s*<\?xml[^<>]*>/, '').trim() : text.slice(from).trim());
}

/**
 * An SVG as a file of its own, for a mask. A page forgives what a file may not have: no `xmlns`, a bare `&`, an attribute with no value. A browser draws nothing at all of a
 * file with one of those. So such a file is read the way a page reads it, and written out again.
 * @param {string} text
 * @returns {string}
 */
function fileSvg(text) {
  const { JSDOM } = require('jsdom'); // half a second to load, and only a logo that needs a mask needs it
  const { DOMParser, XMLSerializer } = new JSDOM('').window;
  const file = text.replace(/^\uFEFF/, '').trimStart();
  const root = new DOMParser().parseFromString(file, 'image/svg+xml').documentElement;
  if (root.localName === 'svg' && root.namespaceURI === 'http://www.w3.org/2000/svg') return file.slice(Math.max(0, startOf(file))); // the player looks for `<svg` near the start, and a license can be long
  const page = new DOMParser().parseFromString(file, 'text/html');
  const svg = page.querySelector('svg');
  if (!svg) return file;
  // A name with a prefix nobody declared (`serif:id`, `sodipodi:namedview`) is not allowed in a file, nor is `--` in a comment. None of it is drawn.
  const nodes = [svg];
  const walk = page.createTreeWalker(svg, 1 | 128); // elements and comments
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const node of nodes) {
    if (node.nodeType === 8 || node.localName.includes(':')) node.remove();
    else for (const { name, namespaceURI } of [...node.attributes]) if (!namespaceURI && /[^\w.-]/.test(name)) node.removeAttribute(name);
  }
  return new XMLSerializer().serializeToString(svg);
}

module.exports = { inkedSvg, ownColorSvg, fileSvg };
