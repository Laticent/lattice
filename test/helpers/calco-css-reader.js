/**
 * Calco's in-page readers read computed CSS with the one CSS reader, which a host installs as a page global
 * (lib/core/office-export-policy.js `CSS_READER`). This puts it in a test's page the way the CLI does
 * (lib/export/slide-picture.js `installCssReader`): the generated script, evaluated now and on every new document.
 */
const { CSS_READER } = require('../../lib/core/office-export-policy.js');
const { CSS_READER_PAGE } = require('../../lib/export/css-reader-page.generated.js');
const { trackPageWork } = require('./page-settle');

/** `page` with the CSS reader installed, now and after any navigation. */
async function withCssReader(page) {
  await page.evaluateOnNewDocument(CSS_READER_PAGE);
  await page.evaluate(CSS_READER_PAGE);
  return page;
}

/** An exported .html deck open in a new page, once its fonts are in and it has nothing queued, so a read sees the layout the export ships. */
async function openDeck(browser, html) {
  const page = await withCssReader(await browser.newPage());
  const settled = await trackPageWork(page);
  await page.setViewport({ width: 1280, height: 720 });
  await page.goto(`file://${html}`, { waitUntil: 'load' });
  await settled();
  return page;
}

module.exports = { CSS_READER, openDeck, withCssReader };
