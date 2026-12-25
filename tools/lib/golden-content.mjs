// What a golden PDF SAYS, apart from how it looks: its document metadata, its XMP packet, its
// language, the names of its embedded fonts and the text of each page. regression-gate.mjs compares
// this between a golden and its fresh render, so a change no pixel shows (a renamed Producer, a new
// Title, a font swapped for a look-alike, a word in 6-point type under the pixel floor) is DRIFT too,
// and the nightly bless re-records it. The owner's call, 2026-12-24: a rename changes every aspect of
// a golden, metadata included, and the bless must carry it.
//
// VOLATILE, and so ignored: the fields that change when nothing about the deck did. Measured by
// rendering one deck twice on one machine (the PR for this module carries the numbers):
//   - Info /CreationDate and /ModDate (pinned to 1970 today, lib/core/pdf-timestamps.js, but a
//     release may stamp SOURCE_DATE_EPOCH, which is not a change to the deck);
//   - the trailer /ID, which this module never reads;
//   - in XMP: every *Date field, every ID (InstanceID, DocumentID, OriginalDocumentID, and the
//     stEvt:/stRef: instanceID and documentID in a History or DerivedFrom), and stEvt:when.
//     No golden carries XMP today (0 of 726, 2026-12-24); the rule is here so the first writer that
//     adds a packet is compared on what it says, not on when it said it.
// Everything else is compared exactly.
//
// TEXT IS COMPARED AS WORDS, NOT LINES. pdftotext orders lines by where each glyph sits, and a label
// placed by a chart or Mermaid kernel sits a sub-pixel apart on another machine: measured 2026-12-24,
// `examples/mermaid-sankey-bands` and `examples/radar-narration` rendered at their bless commit in the
// sandbox read the same words as their runner-blessed goldens, in another line order. So each page is
// compared as the sorted list of its words: a changed, added or removed word is drift; a reordering
// or a line joined differently is not (a visible move shows in the pixels anyway).

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Info dictionary keys that change with the clock, not with the deck. */
export const VOLATILE_INFO_KEYS = Object.freeze(['CreationDate', 'ModDate']);

// XMP: an element or attribute whose local name ends in Date, or is one of the xmpMM IDs.
// Also the nested stEvt:/stRef: forms in xmpMM:History and DerivedFrom (instanceID, documentID, when).
const VOLATILE_XMP = /(?:date|instanceid|documentid)$|^when$/i;

/**
 * Strip the volatile fields from an XMP packet, as elements (`<xmp:ModifyDate>…</xmp:ModifyDate>`)
 * and as attributes (`xmp:ModifyDate="…"`), and collapse whitespace between tags. Pure.
 * @param {string|null} xml
 * @returns {string|null}
 */
export function normalizeXmp(xml) {
  if (xml == null) return null;
  return String(xml)
    .replace(/<([\w.-]+:)?([\w.-]+)(\s[^>]*)?>[^<]*<\/\1?\2>/g, (m, _p, local) => (VOLATILE_XMP.test(local) ? '' : m))
    .replace(/\s([\w.-]+:)?([\w.-]+)\s*=\s*("[^"]*"|'[^']*')/g, (m, _p, local) => (VOLATILE_XMP.test(local) ? '' : m))
    .replace(/>\s+</g, '><')
    .trim();
}

/**
 * The fields of two fingerprints that differ, one short line each, worst-known first. Pure.
 * @param {ReturnType<typeof readContent>} a  the golden's
 * @param {ReturnType<typeof readContent>} b  the fresh render's
 * @returns {string[]} empty when the two say the same thing
 */
export function contentDiff(a, b) {
  const out = [];
  const short = (v) => {
    const s = v == null ? '(none)' : JSON.stringify(v);
    return s.length > 60 ? `${s.slice(0, 57)}…` : s;
  };
  for (const key of [...new Set([...Object.keys(a.info), ...Object.keys(b.info)])].sort()) {
    if (a.info[key] !== b.info[key]) out.push(`${key}: ${short(a.info[key])} → ${short(b.info[key])}`);
  }
  if (a.xmp !== b.xmp) out.push(a.xmp == null ? 'XMP added' : b.xmp == null ? 'XMP removed' : 'XMP changed');
  if (a.lang !== b.lang) out.push(`Lang: ${short(a.lang)} → ${short(b.lang)}`);
  const af = a.fonts.join('\n');
  const bf = b.fonts.join('\n');
  if (af !== bf) {
    const added = b.fonts.filter((f) => !a.fonts.includes(f));
    const removed = a.fonts.filter((f) => !b.fonts.includes(f));
    out.push(`fonts: ${[...removed.map((f) => `-${f}`), ...added.map((f) => `+${f}`)].join(' ') || 'reordered'}`);
  }
  const pages = Math.max(a.text.length, b.text.length);
  const moved = [];
  for (let i = 0; i < pages; i++) if (a.text[i] !== b.text[i]) moved.push(i + 1);
  if (moved.length) out.push(`text: page${moved.length > 1 ? 's' : ''} ${moved.slice(0, 8).join(', ')}${moved.length > 8 ? ', …' : ''}`);
  return out;
}

/**
 * A font's name without what the writer numbered it: the six-letter subset tag (`ABCDEF+`) and
 * pdf-lib's object serial (`-873`, lib/core/pdf-compose/write-pdf.mjs `addRandomSuffix`), which
 * moves when an earlier object is added. Pure.
 * @param {string} base  the BaseFont name
 */
export function fontName(base) {
  return String(base).replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '');
}

/**
 * A page's text as its words, sorted: the same words in another line order compare equal. Pure.
 * @param {string} text
 */
export function pageWords(text) {
  return String(text).split(/\s+/).filter(Boolean).sort().join(' ');
}

// A PDF string or name as plain text.
function plain(obj) {
  if (obj == null) return null;
  if (typeof obj.decodeText === 'function') return obj.decodeText();
  if (typeof obj.asString === 'function') return obj.asString();
  if (typeof obj.decodeName === 'function') return obj.decodeName();
  return String(obj);
}

/**
 * Read a PDF's fingerprint. Throws when the file cannot be parsed or its text cannot be extracted:
 * a golden whose content cannot be read is one the check cannot vouch for, never "unchanged".
 * @param {string} file
 * @param {{pageText?: (file: string) => string[]}} [opts]  the text extractor; tests pass a stub
 * @returns {Promise<{info: Record<string,string>, xmp: string|null, lang: string|null, fonts: string[], text: string[]}>}
 */
export async function readContent(file, { pageText = pdfPageText } = {}) {
  const { PDFDocument, PDFName, PDFDict, PDFRawStream, decodePDFRawStream } = require('pdf-lib');
  const doc = await PDFDocument.load(readFileSync(file), { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: true });
  const info = {};
  const infoRef = doc.context.trailerInfo.Info;
  const infoDict = infoRef ? doc.context.lookup(infoRef) : null;
  if (infoDict instanceof PDFDict) {
    for (const [k, v] of infoDict.entries()) {
      const key = k.decodeText ? k.decodeText() : k.asString().replace(/^\//, '');
      if (!VOLATILE_INFO_KEYS.includes(key)) info[key] = plain(doc.context.lookup(v));
    }
  }
  let xmp = null;
  const meta = doc.catalog.lookup(PDFName.of('Metadata'));
  if (meta instanceof PDFRawStream) xmp = normalizeXmp(Buffer.from(decodePDFRawStream(meta).decode()).toString('utf8'));
  const lang = plain(doc.catalog.lookup(PDFName.of('Lang')));
  const fonts = new Set();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj?.dict;
    if (!(dict instanceof PDFDict)) continue;
    if (plain(dict.get(PDFName.of('Type'))) !== 'Font') continue;
    const base = plain(dict.get(PDFName.of('BaseFont')));
    if (base) fonts.add(fontName(base));
  }
  return { info, xmp, lang, fonts: [...fonts].sort(), text: pageText(file).map(pageWords) };
}

/**
 * Each page's text, by poppler's `pdftotext` (the gate already needs poppler for its pixel diff).
 * @param {string} file
 * @returns {string[]}
 */
export function pdfPageText(file) {
  const r = spawnSync('pdftotext', ['-enc', 'UTF-8', file, '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`pdftotext ${file} exited ${r.status}: ${String(r.error?.message || r.stderr || '').trim().split('\n')[0]}`);
  // pdftotext ends every page with a form feed, so the last element is the empty tail.
  return String(r.stdout).split('\f').slice(0, -1);
}

/**
 * What changed between a golden and its fresh render, beyond pixels.
 * @param {string} golden
 * @param {string} fresh
 * @param {{pageText?: (file: string) => string[]}} [opts]
 * @returns {Promise<string[]>} empty when nothing did
 */
export async function goldenContentDrift(golden, fresh, opts) {
  const [a, b] = await Promise.all([readContent(golden, opts), readContent(fresh, opts)]);
  return contentDiff(a, b);
}

/**
 * A golden's status from its pixel compare and its content compare, the one rule both of
 * regression-gate.mjs's paths (deck and gallery) apply. A page drifts when it moved past the floor
 * or has no same-size counterpart (`pixels: -1`); a golden drifts when any page did OR its content
 * changed. Pure.
 * @param {{perPage: {pixels: number, total?: number}[], failFraction: number, contentDrift?: string[]}} input
 * @returns {{status: 'DRIFT'|'ok', drifted: object[]}}
 */
export function goldenStatus({ perPage, failFraction, contentDrift = [] }) {
  const drifted = perPage.filter((p) => p.pixels === -1 || (p.total ? p.pixels / p.total > failFraction : p.pixels > 0));
  return { status: drifted.length || contentDrift.length ? 'DRIFT' : 'ok', drifted };
}
