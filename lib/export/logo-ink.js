
/**
 * lib/export/logo-ink.js — an SVG logo in the slide's ink, still an SVG, so a PDF draws it sharp at any zoom.
 *
 * The Studio draws a logo as a mask: whatever is solid in the file takes one color, the wall's `--logo-ink`. For a logo of plain shapes that is
 * the same as giving every shape that color (`currentColor`), which is what this does. A PDF keeps those shapes as shapes, where it turns a mask
 * into pixels.
 *
 * It answers null for anything whose colors decide what is solid, or that this cannot be sure of: a picture, a gradient, a filter, a see-through color, a
 * style that is not one class, words with no font of their own (the page would give them the deck's). The caller then uses the mask, as for a PNG.
 */

const { parseCssColor } = require('../core/color.js');
const { scanTags } = require('../core/tag-scan.js');

const PLAIN = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc', 'style', 'defs', 'clippath',
  // What Inkscape writes beside the drawing, none of it drawn.
  'metadata', 'sodipodi', 'inkscape', 'rdf', 'cc', 'dc']);
const NO_COLOR = /^(?:none|inherit|currentcolor)$/i;
/** Anything with a bracket that is not `rgb(`: an address, a variable. And what mixes colors. */
const NOT_PLAIN = /(?<!rgb)\(|@|\/\*|\\|filter|blend|mask|clip/i;

class NotPlain extends Error {}
const refuse = () => {
  throw new NotPlain();
};

function ink(value) {
  const v = value.trim();
  if (NO_COLOR.test(v)) return v;
  return parseCssColor(v) ? 'currentColor' : refuse(); // a see-through color, and a word that is no color, give null
}

/** `fill: #123; stroke: red` with its colors changed. */
function inkDeclarations(css) {
  if (NOT_PLAIN.test(css)) refuse();
  return css
    .split(';')
    .map((one) => {
      const colon = one.indexOf(':');
      if (colon < 0 || !['fill', 'stroke', 'color'].includes(one.slice(0, colon).trim().toLowerCase())) return one;
      const important = /!\s*important\s*$/i.exec(one)?.[0] ?? '';
      return `${one.slice(0, colon)}:${ink(one.slice(colon + 1, one.length - important.length))}${important}`;
    })
    .join(';');
}

/** A `<style>` of single classes (`.cls-1, .cls-2 { … }`), each renamed: every logo from one drawing program has a `.cls-1`, and they share the page. */
function inkSheet(css, prefix) {
  return css.replace(/<!\[CDATA\[|\]\]>/g, '').split('}').map((rule) => {
    if (!rule.trim()) return '';
    const [selector, declarations, more] = rule.split('{');
    const classes = selector.split(',').map((c) => c.trim());
    if (declarations === undefined || more !== undefined || !classes.every((c) => /^\.[\w-]+$/.test(c))) refuse();
    return `${classes.map((c) => `.${prefix}${c.slice(1)}`).join(',')}{${inkDeclarations(declarations)}}`;
  }).join('');
}

function inkTag(tag, prefix) {
  const out = tag.replace(/\s([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g, (whole, name, quoted) => {
    const [q, value] = [quoted[0], quoted.slice(1, -1)];
    const put = (v) => ` ${name}=${q}${v}${q}`;
    if (/^on|^mask$|^filter$/i.test(name) || (/^(?:fill|stroke|color|style|class|clip-path|id)$/.test(name) && /[&<]/.test(value))) refuse();
    if (/^(?:fill|stroke|color)$/.test(name)) return put(ink(value));
    // A clip is a shape, whatever its color. Its name is changed with the ids, which every logo on the page shares.
    if (name === 'clip-path') return value.startsWith('url(#') && value.endsWith(')') ? put(`url(#${prefix}${value.slice(5)}`) : refuse();
    if (name === 'id') return put(prefix + value);
    if (name === 'style') return put(inkDeclarations(value));
    if (name === 'class') return put(value.trim().split(/\s+/).map((c) => prefix + c).join(' '));
    return whole;
  });
  // A quote left over is an attribute this did not read, or a `>` inside one.
  if (/["'][^"'=]*$/.test(out.replace(/"[^"]*"|'[^']*'/g, ''))) refuse();
  return out;
}

/** The root tag, with what the file's own page would give it and the slide's page does not: a color for shapes that name none, and a view of the whole drawing. */
function inkRoot(root) {
  const attr = (name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)`, 'i').exec(root)?.[1];
  // A size or a ground set in a style wins over the slide's own.
  if (/width|height|background/i.test(attr('style') ?? '')) refuse();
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

function inkMarkup(text, from, prefix) {
  let out = '';
  let at = from;
  for (const m of scanTags(text, from)) {
    const [tag, open, , close] = m;
    if (!PLAIN.has((open || close).toLowerCase())) refuse();
    const between = text.slice(at, m.index);
    out += close?.toLowerCase() === 'style' ? inkSheet(between, prefix) : between;
    out += open ? inkTag(tag, prefix) : tag;
    at = m.index + tag.length;
  }
  return out;
}

/**
 * @param {string} text  the logo file
 * @param {string} prefix  put before its class names and ids
 * @returns {string | null}
 */
function inkedSvg(text, prefix) {
  const from = startOf(text);
  if (from < 0) return null;
  try {
    // `</style >` ends a style too.
    const svg = inkMarkup(text.replace(/<\/style\s{1,99}>/gi, '</style>'), from, prefix);
    if (/<text/i.test(svg) && !/font-family/i.test(svg)) refuse();
    const end = svg.indexOf('>');
    return inkRoot(svg.slice(0, end)) + svg.slice(end);
  } catch (err) {
    if (err instanceof NotPlain) return null;
    throw err;
  }
}

/** An `&`, with what makes it one a file may have. */
const AMPERSAND = /&(amp;|lt;|gt;|quot;|apos;|#\d{1,7};|#x[\da-f]{1,6};)?/gi;

/**
 * An SVG as a file of its own, for a mask. A page forgives what a file may not have: no `xmlns` (an SVG copied out of a web page), a bare `&`. So they are put right,
 * and what comes before the drawing is dropped. Null for tags that do not pair up or attributes with no quotes: a browser would draw nothing at all.
 * @param {string} text
 * @returns {string | null}
 */
function fileSvg(text) {
  const from = startOf(text);
  if (from < 0) return text;
  const open = [];
  for (const [tag, name, selfClose, close] of scanTags(text, from)) {
    if (/=/.test(tag.replace(/\s[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*')/g, ''))) return null; // an attribute with no quotes, or no space before it
    if (name && !selfClose) open.push(name);
    else if (close && open.pop() !== close) return null;
  }
  if (open.length) return null;
  const root = text.slice(from, text.indexOf('>', from));
  const needs = [['xmlns', 'http://www.w3.org/2000/svg'], ['xmlns:xlink', 'http://www.w3.org/1999/xlink']].filter(([name]) => !root.includes(`${name}=`));
  return `<svg${needs.map(([name, url]) => ` ${name}="${url}"`).join('')}${text.slice(from + '<svg'.length).replace(AMPERSAND, (whole, named) => (named ? whole : '&amp;'))}`;
}

module.exports = { inkedSvg, fileSvg };
