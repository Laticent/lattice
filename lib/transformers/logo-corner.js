/**
 * The deck logo's tile (engineering/decisions/2027-01-01-logo-tiles.md): the logo in its own colors, in the middle of a
 * ground it stands out from, unless the deck or the slide says `bare` or names a color.
 *
 * The tile is the image's own background and padding, so nothing else on the slide changes. `applyDeckLogoToHtml`
 * (lib/integrations/markdown-it/plugins.js) writes the plain `<img class="deck-logo">`; this pass looks at the logo and
 * dresses it, on a live page here and for the command line in lib/export/logo-tiles-stamp.js. A logo nobody could look at
 * is marked `none` and keeps the plain drawing.
 */
const { cornerStyle, stampOf } = require('../core/logo-tile');
const { lookAt } = require('../core/logo-look');
const { logoOnTile } = require('../core/resolve-logo');
const measureKit = require('../core/measure-kit');

/** What a look says about a corner logo: its ground, its style, and the width the slide's footer keeps clear. */
function cornerOf(found) {
  const stamp = stampOf(found.facts);
  const { style, width } = cornerStyle(found.facts, found.aspect);
  return { tile: stamp.tile, style: [stamp.style, style].filter(Boolean).join(';'), width };
}

function dress(section, img, found) {
  if (!found) {
    img.setAttribute('data-tile', 'none');
    return;
  }
  const answer = cornerOf(found);
  img.setAttribute('data-tile', answer.tile);
  img.setAttribute('style', answer.style);
  // On the section, because the footer band reads the logo's width too (stage.css).
  section.style.setProperty('--deck-logo-w', answer.width);
  if (found.src !== img.src) img.src = found.src;
}

function applyToDom(root) {
  const scope = root?.querySelectorAll ? root : root?.ownerDocument;
  if (!scope?.querySelectorAll) return;
  for (const img of scope.querySelectorAll('section > img.deck-logo:not([data-tile])')) {
    const section = img.parentElement;
    if (!logoOnTile(section.className.split(/\s+/))) continue;
    let found = null;
    const keep = (v) => {
      found = v;
      return v ? 1 : null;
    };
    const source = () => {
      const got = lookAt(img.src, img.ownerDocument);
      return typeof got?.then === 'function' ? got.then(keep) : keep(got);
    };
    // The kit marks the logo `measuring`, which hides it, and an export waits for the kit.
    measureKit.run({ list: img, attr: 'data-tile', sources: [source], finish: () => dress(section, img, found) });
  }
}

module.exports = { name: 'logo-corner', selector: 'section > img.deck-logo', applyToHtml: (html) => html, applyToDom, cornerOf };
