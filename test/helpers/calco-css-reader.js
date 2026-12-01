/**
 * Calco's in-page readers read computed CSS with the one CSS reader, which a host installs as a page global
 * (lib/core/office-export-policy.js `CSS_READER`). This puts it in a test's page the way the CLI does
 * (lib/export/slide-picture.js `installCssReader`): the generated script, evaluated now and on every new document.
 */
const { CSS_READER } = require('../../lib/core/office-export-policy.js');
const { CSS_READER_PAGE } = require('../../lib/export/css-reader-page.generated.js');

/** `page` with the CSS reader installed, now and after any navigation. */
async function withCssReader(page) {
  await page.evaluateOnNewDocument(CSS_READER_PAGE);
  await page.evaluate(CSS_READER_PAGE);
  return page;
}

module.exports = { CSS_READER, withCssReader };
