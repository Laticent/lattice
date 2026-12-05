/**
 * @laticent/segno-languages/html — the HTML tokens a web-reference scan needs, read as the WHATWG tokenizer reads them:
 * every start tag with its attributes, each raw-text element's text, each comment, and where tree construction could
 * read the markup differently (`unsure`). Zero dependencies, no DOM, no Node. ./reader.ts documents each field.
 */
import * as htmlParser from './parser.generated.js';
import { makeScanHtml } from './reader.js';

export type { HtmlAttr, HtmlComment, HtmlParser, HtmlScan, HtmlTag, HtmlUnsure } from './reader.js';
export { FOREIGN_RISK, makeScanHtml, NEEDED, RAW_TEXT, rawTextEnd } from './reader.js';
export { htmlParser };

/** Read `html`: its tags, comments and unsure spans, in order. */
export const scanHtml = makeScanHtml(htmlParser);
