// Which links a PowerPoint file may carry (owner decision 2026-12-18, event fc7c8b97: PPTX links survive).
//
// Calco writes a link as a click action: on the text run that is the link's words in the editable export, and as a
// clear box over the picture in the picture-only one. Calco says where each link goes (`readLinks`: a slide, or an
// address as written); THIS file decides which ones a deck may carry, by the one predicate every surface asks
// (content-policy.js `linkHrefKind`: another slide, https, mailto, tel) and gives each its tooltip, the real address
// (`linkAddressLabel`). Anything else is dropped before the writer, which refuses it again on its own. Both hosts
// call it: the CLI (lib/export/slide-links.js, lib/export/office-export.js) and the Studio (deck-export.js).

const { linkHrefKind, linkAddressLabel } = require('./content-policy.js');

/**
 * The link Calco may write for `link` (`{ href }` or `{ slide }`), or null.
 * @param {{ href?: string, slide?: number } | undefined | null} link
 * @returns {{ href?: string, slide?: number, tip?: string } | null}
 */
function allowedLink(link) {
  if (!link) return null;
  if (link.slide !== undefined) return Number.isInteger(link.slide) && link.slide >= 0 ? { slide: link.slide } : null;
  const kind = linkHrefKind(link.href);
  if (kind !== 'https' && kind !== 'mailto' && kind !== 'tel') return null;
  const tip = linkAddressLabel(link.href);
  // A web address as the browser requests it (an international host in its ASCII form); email and phone as written,
  // with the tab, LF and CR a URL parser deletes deleted here too.
  const href = kind === 'https' ? tip : String(link.href).replace(/[\t\n\r]/g, '').trim();
  return href ? { href, ...(tip ? { tip } : {}) } : null;
}

/**
 * Keep, on every run of every captured slide, only the links a deck may carry (`allowedLink`).
 * @param {Array<{ frames?: Array<{ lines: Array<Array<{ style: { link?: object } }>> }> }>} slides
 */
function filterRunLinks(slides) {
  for (const slide of slides || []) {
    for (const frame of slide.frames || []) {
      for (const line of frame.lines || []) {
        for (const run of line) {
          if (!run.style?.link) continue;
          const link = allowedLink(run.style.link);
          if (link) run.style.link = link;
          else delete run.style.link;
        }
      }
    }
  }
  return slides;
}

/**
 * The clickable areas of one slide's links, from Calco's `readLinks` (one entry per `<a>`, each with its line boxes),
 * keeping only the links a deck may carry: one area per line box, in px of the slide box.
 * @param {Array<{ href?: string, slide?: number, boxes: Array<{ x: number, y: number, w: number, h: number }> } | null>} reads
 */
function linkAreas(reads) {
  const out = [];
  for (const read of reads || []) {
    const link = read && allowedLink(read);
    if (link) for (const box of read.boxes) out.push({ ...link, ...box });
  }
  return out;
}

module.exports = { allowedLink, filterRunLinks, linkAreas };
