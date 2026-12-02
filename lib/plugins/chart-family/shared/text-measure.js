/**
 * text-measure.js — how wide a chart label paints, from the face it paints in.
 *
 * WHY. A chart lays its pieces out around its text (an axis band as tall as its names, a key as wide as its
 * labels), so a width estimate that is wrong by a third moves every piece by a third. The flat estimate the
 * family used (0.6 em a character, 0.52 on the phone ladder) missed the real width by -49% to +55% over the
 * 2,638 label runs of the 28 chart galleries; a per-glyph table read off the shipped woff2s misses by 0% at the
 * median and +2% at p95 (engineering/decisions/2026-11-10-chart-form.md § 8, the bake-off; § 10, the owner's pick).
 *
 * THE TABLE (./text-advance.generated.js) holds each glyph's advance in hundredths of an em (rounded up), measured in
 * Chromium with lining tabular figures, the numerals every chart label prints with. Kerning is ignored (it
 * moves a word by under 2%), and so is any ligature. A character the table does not hold bills at a wide
 * default: a CJK ideograph at its full em, anything else at the face's widest glyph, so an unknown script wraps
 * early rather than overrunning its box.
 *
 * THE BYTES. The table is a measurement of specific woff2 files, so tools/text-advance.pins.json names them (sha256 per
 * copy; apart from the table, so the bundle carries only the advances) and `checkTextAdvancePin`
 * (tools/check-ownership.js, via build:check) fails the build when a face's bytes move. The remedy is a command: `npm run fonts:measure:advances` re-measures in Chromium and rewrites the table and its pins.
 *
 * Pure: no DOM, no environment; the same widths in the CLI, the docs site and the unit tests.
 */

const { CHARS, CODE0, CODE_SKIP, FACES: CODED } = require('./text-advance.generated');
const { bodyFace } = require('./chart-form-state');

const INDEX = new Map([...CHARS].map((ch, i) => [ch, i]));
// Each row decoded once to advances in ems: a char code, less CODE_SKIP past the control range, less CODE0, in hundredths.
const FACES = Object.fromEntries(Object.entries(CODED).map(([k, s]) => [k, [...s].map((ch) => {
  const c = ch.charCodeAt(0);
  return ((c >= 127 + CODE_SKIP ? c - CODE_SKIP : c) - CODE0) / 100;
})]));
const WIDEST = Object.fromEntries(Object.entries(FACES).map(([k, row]) => [k, Math.max(...row)]));

// The weights the table holds per face; a weight between two bills at the heavier (the wider) one, so a 500 label reads
// the 600 row. Chart labels are set at 500 to 700, and only these rows ship (tools/measure-text-advances.js).
const WEIGHTS = { clean: [600, 700], hand: [700], inter: [600, 700] };
// A caller names the hand or not; 'clean' means "the body face", which is the slide's: Outfit, Inter under the
// editorial, condensed and festival type sets, or the hand under the sketch finish (chart-form-state.js `bodyFace`).
function faceRow(face, weight) {
  const f = face === 'hand' ? 'hand' : bodyFace();
  const ws = WEIGHTS[f] || WEIGHTS.clean;
  const w = ws.find((x) => x >= weight) ?? ws[ws.length - 1];
  return `${WEIGHTS[f] ? f : 'clean'}-${w}`;
}

const isCjk = (cp) => (cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x3400 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) ||
  (cp >= 0xff00 && cp <= 0xffef);

/** The table's width of `text` in ems, before tracking. */
function tableEm(text, row) {
  const adv = FACES[row];
  const widest = WIDEST[row];
  let em = 0;
  for (const ch of text) {
    const i = INDEX.get(ch);
    if (i !== undefined) { em += adv[i]; continue; }
    em += isCjk(ch.codePointAt(0)) ? 1 : widest;
  }
  return em;
}

/**
 * The painted width of `text` at `fontSize`, in the same units as `fontSize`.
 * @param {string} text
 * @param {number} fontSize
 * @param {object} [o]
 * @param {number} [o.weight=600]   the CSS weight; the table holds 600 and 700 (500 bills at 600)
 * @param {'clean'|'hand'} [o.face='clean']   the body face (Outfit, or Inter under an Inter type set) or the sketch hand (Shantell Sans)
 * @param {number} [o.tracking=0]   letter-spacing in em, added per character
 * @param {boolean} [o.upper=false] painted with `text-transform: uppercase`
 */
function textWidth(text, fontSize, { weight = 600, face = 'clean', tracking = 0, upper = false } = {}) {
  let s = String(text == null ? '' : text);
  if (upper) s = s.toUpperCase();
  if (!s) return 0;
  const n = [...s].length;
  const row = faceRow(face, weight);
  return (tableEm(s, row) + n * tracking) * fontSize;
}

/**
 * Break `text` into lines no wider than `width`, at spaces only. A word is never broken: a word wider than
 * `width` sits alone on its line and the result says so (`fits: false`), so the caller can give the piece more
 * room or take its next form instead of cutting a name mid-word.
 * @returns {{ lines: string[], widest: number, fits: boolean }}
 */
function wrapWords(text, width, fontSize, opts) {
  // Break at ASCII white space only: `\s` also matches U+00A0, the no-break space an author types to keep
  // `Q1\u00a02027` on one line, and the browser never breaks there.
  const words = String(text == null ? '' : text).trim().split(/[ \t\n\r\f]+/).filter(Boolean);
  const lines = [];
  let cur = '';
  let fits = true;
  let widest = 0;
  const space = textWidth(' ', fontSize, opts);
  let curW = 0;
  for (const w of words) {
    const ww = textWidth(w, fontSize, opts);
    if (ww > width) fits = false;
    if (cur && curW + space + ww <= width) { cur += ` ${w}`; curW += space + ww; continue; }
    if (cur) { lines.push(cur); widest = Math.max(widest, curW); }
    cur = w; curW = ww;
  }
  if (cur) { lines.push(cur); widest = Math.max(widest, curW); }
  return { lines, widest, fits };
}

/** The widest single word of `text`: the narrowest box that can hold it without a mid-word break. */
function widestWord(text, fontSize, opts) {
  return String(text == null ? '' : text).trim().split(/[ \t\n\r\f]+/).reduce((m, w) => Math.max(m, textWidth(w, fontSize, opts)), 0);
}

module.exports = { textWidth, wrapWords, widestWord };
