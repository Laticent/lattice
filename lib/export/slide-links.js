// A slide's link areas for the CLI's picture-only PowerPoint export: read in the page by Calco's own `readLinks` (the
// reader the editable export uses, so both exports agree on every link), then kept or dropped by the one rule both
// hosts share (lib/core/office-links.js). One area per line box a link wraps onto, as the PDF writer draws them.

const { linkAreas } = require('../core/office-links.js');

/**
 * @param {{ evaluate: (fn: Function) => Promise<any> }} handle  the slide's `section` (a browser element handle)
 * @param {string} [format]  the export's format: only `pptx` reads any
 * @returns {Promise<Array<{ x: number, y: number, w: number, h: number, href?: string, slide?: number, tip?: string }>>}
 */
async function readLinkAreas(handle, format = 'pptx') {
  // Only a PowerPoint file carries link areas; a PNG set has nowhere to put them.
  if (format !== 'pptx') return [];
  const { readLinks } = require('@laticent/calco');
  return linkAreas(await handle.evaluate(readLinks));
}

module.exports = { readLinkAreas };
