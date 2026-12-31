
/**
 * lib/export/logo-ink.js — an SVG logo in the slide's ink, still an SVG, so a PDF draws it sharp at any zoom.
 *
 * The Studio draws a logo as a mask: whatever is solid in the file takes one color, the wall's `--logo-ink`. For a logo of plain shapes that is
 * the same as giving every shape that color (`currentColor`), which is what this does. A PDF keeps those shapes as shapes, where it turns a mask
 * into pixels.
 *
 * It answers null for anything whose colors decide what is solid, or that this cannot be sure of: a picture, a gradient, a filter, a see-through color, a
 * style that is not one class. The caller then uses the mask, as for a PNG.
 */

const { scanTags } = require('../core/tag-scan.js');

const PLAIN = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc', 'style', 'defs', 'clippath',
  // What Inkscape writes beside the drawing, none of it drawn.
  'metadata', 'sodipodi', 'inkscape', 'rdf', 'cc', 'dc']);
/** A solid color: a name, #rgb, #rrggbb or rgb(r g b). Not one that can be see-through, and not a word that stands for something else. */
const SOLID = /^(?:[a-z]+|#[0-9a-f]{3}|#[0-9a-f]{6}|rgb\([\d\s,.%]{1,40}\))$/i;
/** Words that are no color of their own, or a see-through one. */
const UNSURE = new Set(['transparent', 'initial', 'unset', 'revert']);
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
  return SOLID.test(v) && !UNSURE.has(v.toLowerCase()) && (!/^rgb/i.test(v) || v.split(/[\s,]+/).length <= 3) ? 'currentColor' : refuse();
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
    // A shape with no color of its own is black, and black is a color like any other here.
    const svg = inkMarkup(text, from, prefix);
    return /\sfill\s*=/i.test(svg.slice(0, svg.indexOf('>'))) ? svg : `<svg fill="currentColor"${svg.slice('<svg'.length)}`;
  } catch (err) {
    if (err instanceof NotPlain) return null;
    throw err;
  }
}

module.exports = { inkedSvg };
