#!/usr/bin/env node
/**
 * Build the Lattice Symbols fallback font and the glyph-coverage table the lint reads.
 * Design: engineering/typography.md § The symbols fallback.
 *
 *   npm run fonts:symbols                 fetch the pinned sources, cut the five slices, write the tables
 *   npm run fonts:symbols -- --coverage   rewrite only the coverage table, from the woff2 already in assets/fonts/
 *   npm run fonts:symbols -- --check      exit 1 when the table no longer matches the woff2 (`fonts:check` runs this)
 *
 * WHY. When no bundled face has a glyph, Chrome draws it from a font on the build machine, so the same deck
 * exports different PDFs on different hosts. Lattice Symbols sits after the deck's own face in every font stack
 * and before the system fallbacks, so arrows, math, currency, enclosed numbers and dingbats always draw from our
 * bytes. CJK is out of scope by the owner's call (2026-11-29): it stays on the system font, and the
 * `uncovered-glyph` lint warns about it.
 *
 * OUTPUTS, all committed:
 *   assets/fonts/lattice-symbols-{inter,math,symbols,enclosed,mono}.woff2   one slice per source, disjoint per family
 *   lib/fonts/glyph-coverage.generated.js                              the slices' `unicode-range`, every code point a
 *                                                                      bundled face covers, and the STAMP
 *
 * A slice holds only code points that (a) sit in one of its blocks, (b) its source has, (c) no other slice took,
 * (d) are not emoji by default (Unicode Emoji_Presentation: those belong to Noto Color Emoji), and (e) are missing
 * from at least one text face. (e) keeps each slice to the glyphs a deck can actually need from it, so a deck
 * that types an `é` never pulls one in.
 *
 * The STAMP hashes every bundled woff2 and this script. `--check` recomputes it without decoding any font, so a
 * new text face or a rebuilt slice without a rewritten table fails `fonts:check`.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'fonts');
const TABLE = path.join(ROOT, 'lib', 'fonts', 'glyph-coverage.generated.js');
// The lint's copy of the covered set, packed small: the lint core rides in the Studio's lint bundle (`lintCoreGz`).
const PACKED = path.join(ROOT, 'lib', 'fonts', 'covered-glyphs.generated.js');
const CACHE = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'lattice-symbol-font');

const FAMILY = 'Lattice Symbols';
const MONO_FAMILY = 'Lattice Symbols Mono';

/**
 * The sources, pinned by URL and hash (Google Fonts, full static TrueType at 400). All SIL OFL 1.1.
 * Inter and JetBrains Mono are faces the type design already ships (lib/fonts/text-faces.js), cut fuller here.
 */
const SOURCES = Object.freeze({
  Inter: { url: 'https://fonts.gstatic.com/s/inter/v20/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfMZg.ttf', sha256: '1b08e7fc267a5c7e1d614100f604b83e7e8a0be241f0f288faa2b3ac93a683ba' },
  'JetBrains Mono': { url: 'https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxjPQ.ttf', sha256: '44ce4a84f20d60f24539bd0cef11f79c29e38609e0f8adf18551c9794a5d9dc3' },
  'Noto Sans Math': { url: 'https://fonts.gstatic.com/s/notosansmath/v19/7Aump_cpkSecTWaHRlH2hyV5UHkG.ttf', sha256: '3cbaf44af13f592bc7f7172a50edab4c73ac2f3d19af2d697a01ebd3288e322d' },
  'Noto Sans Symbols 2': { url: 'https://fonts.gstatic.com/s/notosanssymbols2/v25/I_uyMoGduATTei9eI8daxVHDyfisHr71ypM.ttf', sha256: 'f56f4b90e7653ee69d88593c337bd9bb3cad6e4c0d1b4ef55bf0424ec8cc7c95' },
  'Noto Sans Symbols': { url: 'https://fonts.gstatic.com/s/notosanssymbols/v47/rP2up3q65FkAtHfwd-eIS2brbDN6gxP34F9jRRCe4W3gfQ8gag.ttf', sha256: '11096421f41ef548175a671cd2a29f1150fcc59845e82ab211d82fa3ec2e3482' },
});

// The blocks decks use (measured over examples/, exemplars/, design/, palettes/ and the galleries, 2026-11-29), taken
// whole so a neighbor (↗ beside →) is covered too.
const MU = [0xb5, 0xb5];
const GREEK = [0x370, 0x3ff];
const PUNCT = [0x2010, 0x205e]; // ‰ ′ ※ ⁂
const SCRIPTS = [0x2070, 0x209f]; // ⁴ ₂ ⁿ
const CURRENCY = [0x20a0, 0x20c0]; // ₹ ₩ ₿
const LETTERLIKE = [0x2100, 0x214f];
const NUMBER_FORMS = [0x2150, 0x218f]; // ⅓
const ARROWS = [0x2190, 0x21ff];
const MATH = [0x2200, 0x22ff];
const TECHNICAL = [0x2300, 0x23ff]; // ⌘ ⌥ ⌫ ⏎
const ENCLOSED = [0x2460, 0x24ff]; // ①
const BOX = [0x2500, 0x259f]; // box drawing and block elements
const GEOMETRIC = [0x25a0, 0x25ff];
const MISC_SYMBOLS = [0x2600, 0x26ff];
const DINGBATS = [0x2700, 0x27bf]; // ✓ ✗
const MATH_A_ARROWS = [0x27c0, 0x27ff];
const ARROWS_B = [0x2900, 0x297f];
const SYMBOLS_ARROWS = [0x2b00, 0x2bff];

/**
 * One slice per source, in priority order within its family: an earlier slice keeps a code point two sources share.
 *
 * WHY THESE FACES (engineering/typography.md § The symbols fallback). The fallback is part of the type design, not a
 * coverage patch. Inter comes first: it is already the design's body face for `editorial`, `condensed` and `festival`, a
 * neutral grotesque whose arrows, operators and keyboard signs were drawn for UI text, and it sits beside Outfit and
 * the display serifs without a change of voice. It carries the design's own `size-adjust` (87%, Outfit's x-height).
 * Noto Sans Math and Noto Sans Symbols 2 / Symbols, drawn as Noto Sans's companions in the same grotesque idiom,
 * fill only what Inter lacks (∈ ∀ ⊆, ◎, dingbats). Code gets its own family from JetBrains Mono, the design's code
 * face: a fallback glyph in a code block keeps the 600-unit cell, so columns and box drawing stay aligned.
 */
const SLICES = Object.freeze([
  { file: 'lattice-symbols-inter', family: FAMILY, source: 'Inter', sizeAdjust: 0.87, blocks: [MU, GREEK, PUNCT, SCRIPTS, CURRENCY, LETTERLIKE, NUMBER_FORMS, ARROWS, MATH, TECHNICAL, ENCLOSED, GEOMETRIC, MISC_SYMBOLS, DINGBATS, SYMBOLS_ARROWS] },
  { file: 'lattice-symbols-math', family: FAMILY, source: 'Noto Sans Math', blocks: [GREEK, PUNCT, LETTERLIKE, ARROWS, MATH, GEOMETRIC, MATH_A_ARROWS, ARROWS_B] },
  { file: 'lattice-symbols-symbols', family: FAMILY, source: 'Noto Sans Symbols 2', blocks: [TECHNICAL, MISC_SYMBOLS, DINGBATS, SYMBOLS_ARROWS] },
  { file: 'lattice-symbols-enclosed', family: FAMILY, source: 'Noto Sans Symbols', blocks: [LETTERLIKE, TECHNICAL, ENCLOSED, MISC_SYMBOLS, DINGBATS, SYMBOLS_ARROWS] },
  { file: 'lattice-symbols-mono', family: MONO_FAMILY, source: 'JetBrains Mono', blocks: [GREEK, PUNCT, SCRIPTS, CURRENCY, ARROWS, MATH, TECHNICAL, BOX, GEOMETRIC, DINGBATS] },
]);

const EMOJI_BY_DEFAULT = /\p{Emoji_Presentation}/u;

/** Every bundled woff2 the coverage table reads, by manifest. */
function bundledFiles() {
  const { TEXT_FACES } = require('../lib/fonts/text-faces.js');
  const { EMOJI_SLICES } = require('../lib/fonts/emoji-faces.js');
  const { ICON_FACES } = require('../lib/fonts/icon-faces.js');
  return {
    text: TEXT_FACES.map((f) => f.file),
    other: [...EMOJI_SLICES.map((s) => s.file), ...ICON_FACES.map((f) => f.file), ...SLICES.map((s) => s.file)],
  };
}

/** The hash of every bundled woff2 and this script. */
function coverageStamp() {
  const { text, other } = bundledFiles();
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify({ slices: SLICES }));
  for (const file of [...text, ...other].sort()) {
    const fp = path.join(OUT, `${file}.woff2`);
    h.update(`\n${file}\n`);
    if (fs.existsSync(fp)) h.update(fs.readFileSync(fp));
  }
  h.update(fs.readFileSync(__filename));
  return h.digest('hex').slice(0, 32);
}

/** Sorted code points → `[[lo, hi], …]`. */
function toRanges(cps) {
  const out = [];
  for (const cp of [...cps].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && cp === last[1] + 1) last[1] = cp;
    else out.push([cp, cp]);
  }
  return out;
}

const hex = (n) => n.toString(16);
const unicodeRange = (ranges) => ranges.map(([lo, hi]) => (lo === hi ? `U+${hex(lo)}` : `U+${hex(lo)}-${hex(hi)}`)).join(', ');

async function codepointsOf(buf) {
  // harfbuzzjs 1.x is an ES module with a top-level await, so `require` cannot load it. Its objects free themselves.
  const hb = await import('harfbuzzjs');
  const fontverter = require('fontverter');
  const sfnt = fontverter.detectFormat(buf) === 'sfnt' ? buf : await fontverter.convert(buf, 'sfnt');
  return new Set(new hb.Face(new hb.Blob(sfnt), 0).collectUnicodes());
}

async function readWoff2(file) {
  return codepointsOf(fs.readFileSync(path.join(OUT, `${file}.woff2`)));
}

/**
 * The code points a slice never needs: those every face in front of it already draws. For the main family, every
 * text face; for the mono family, the JetBrains Mono faces.
 */
async function textIntersection(family) {
  const { TEXT_FACES } = require('../lib/fonts/text-faces.js');
  const files = TEXT_FACES.filter((f) => family !== MONO_FAMILY || f.family === 'JetBrains Mono').map((f) => f.file);
  let inter = null;
  for (const file of files) {
    const cps = await readWoff2(file);
    inter = inter ? new Set([...inter].filter((c) => cps.has(c))) : cps;
  }
  return inter;
}

async function source(name) {
  const { url, sha256 } = SOURCES[name];
  const fp = path.join(CACHE, `${sha256}.ttf`);
  if (!fs.existsSync(fp)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`symbol-font: ${name}: HTTP ${res.status} from ${url}`);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(fp, Buffer.from(await res.arrayBuffer()));
  }
  const buf = fs.readFileSync(fp);
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  if (got !== sha256) throw new Error(`symbol-font: ${name}: sha256 ${got} is not the pinned ${sha256}`);
  return buf;
}

async function buildSlices() {
  const subsetFont = require('subset-font');
  const inters = { [FAMILY]: await textIntersection(FAMILY), [MONO_FAMILY]: await textIntersection(MONO_FAMILY) };
  const takenBy = { [FAMILY]: new Set(), [MONO_FAMILY]: new Set() };
  for (const slice of SLICES) {
    const inter = inters[slice.family];
    const taken = takenBy[slice.family];
    const buf = await source(slice.source);
    const has = await codepointsOf(buf);
    const cps = [];
    for (const [lo, hi] of slice.blocks) {
      for (let cp = lo; cp <= hi; cp++) {
        if (!has.has(cp) || taken.has(cp) || inter.has(cp) || EMOJI_BY_DEFAULT.test(String.fromCodePoint(cp))) continue;
        cps.push(cp);
        taken.add(cp);
      }
    }
    // No layout closure: a math font's size variants and script alternates triple the bytes, and a fallback glyph
    // in running text never uses them. A slice never adds a code point of a slice before it in its family, so the
    // `unicode-range`s of one family stay disjoint.
    const woff2 = await subsetFont(buf, String.fromCodePoint(...cps), { targetFormat: 'woff2', noLayoutClosure: true });
    fs.writeFileSync(path.join(OUT, `${slice.file}.woff2`), woff2);
    console.log(`symbol-font: assets/fonts/${slice.file}.woff2 · ${cps.length} glyphs · ${(woff2.length / 1024).toFixed(1)} KB`);
  }
}

async function tableText() {
  const { text, other } = bundledFiles();
  const covered = new Set();
  for (const file of [...text, ...other]) for (const cp of await readWoff2(file)) covered.add(cp);
  const slices = [];
  for (const s of SLICES) {
    // Only the code points the slice was cut for: hb-subset can keep a code point that shares a glyph with one asked for,
    // and that one may belong to an earlier slice of the family.
    const prior = new Set();
    for (const p of SLICES.slice(0, SLICES.indexOf(s))) if (p.family === s.family) for (const cp of await readWoff2(p.file)) prior.add(cp);
    const own = [...(await readWoff2(s.file))].filter((cp) => !prior.has(cp));
    slices.push({ file: s.file, family: s.family, source: s.source, ...(s.sizeAdjust ? { sizeAdjust: s.sizeAdjust } : {}), range: unicodeRange(toRanges(own)) });
  }
  const coveredRanges = toRanges(covered);
  return `// GENERATED by tools/build-symbol-font.js (npm run fonts:symbols) — do not edit.
// The Lattice Symbols slices and every code point a bundled face covers (text faces, Noto Color Emoji, Lattice Icons,
// Lattice Symbols). Pure data: the lint core (\`uncovered-glyph\`) and the Studio bundle read it.

/** The fallback family right after the deck's face in every engine font stack, and its code twin. */
const SYMBOL_FAMILY = ${JSON.stringify(FAMILY)};
const SYMBOL_MONO_FAMILY = ${JSON.stringify(MONO_FAMILY)};

/** One woff2 per source, each with its family, its \`size-adjust\` when it has one, and the \`unicode-range\` it draws. */
const SYMBOL_SLICES = Object.freeze(${JSON.stringify(slices, null, 2)});

/** Every code point some bundled face draws, as sorted, merged [lo, hi] pairs. */
const COVERED_RANGES = Object.freeze(${JSON.stringify(coveredRanges)});

/** The hash of every bundled woff2 and the builder (\`fonts:check\` recomputes it). */
const COVERAGE_STAMP = ${JSON.stringify(coverageStamp())};

module.exports = { SYMBOL_FAMILY, SYMBOL_MONO_FAMILY, SYMBOL_SLICES, COVERED_RANGES, COVERAGE_STAMP };
`;
}

/**
 * `[[lo, hi], …]` → one string: per range, the gap after the previous range's end and the range's length, both base 36,
 * `gap.len`, comma-joined. About a third of the JSON's gzipped bytes.
 */
function packRanges(ranges) {
  let prev = -1;
  return ranges
    .map(([lo, hi]) => {
      const s = `${(lo - prev - 1).toString(36)}.${(hi - lo).toString(36)}`;
      prev = hi;
      return s;
    })
    .join(',');
}

function packedText(ranges) {
  return `// GENERATED by tools/build-symbol-font.js (npm run fonts:symbols) — do not edit.
// Every code point a bundled face covers, packed for the lint core's browser bundle: per range, the gap after the
// previous range and its length, base 36 (gap.len). The full table is lib/fonts/glyph-coverage.generated.js.
module.exports = { COVERED_PACKED: ${JSON.stringify(packRanges(ranges))} };
`;
}

/** What is stale about the committed table, or [] (`--check`, and `fonts:check`). */
function staleSymbolFont() {
  const stale = [];
  for (const { file } of SLICES) if (!fs.existsSync(path.join(OUT, `${file}.woff2`))) stale.push(`assets/fonts/${file}.woff2 is missing`);
  let stamp = null;
  try {
    stamp = require(TABLE).COVERAGE_STAMP;
  } catch {
    stale.push('lib/fonts/glyph-coverage.generated.js is missing');
  }
  if (stamp !== null && stamp !== coverageStamp()) stale.push('lib/fonts/glyph-coverage.generated.js does not match the bundled woff2');
  if (stamp !== null && (!fs.existsSync(PACKED) || fs.readFileSync(PACKED, 'utf8') !== packedText(require(TABLE).COVERED_RANGES))) {
    stale.push('lib/fonts/covered-glyphs.generated.js does not match the table');
  }
  return stale;
}

async function main() {
  if (process.argv.includes('--check')) {
    const stale = staleSymbolFont();
    if (stale.length) {
      console.error(`symbol-font: stale. ${stale.join('; ')}. Run \`npm run fonts:symbols -- --coverage\`.`);
      process.exit(1);
    }
    console.log('symbol-font OK — the coverage table matches the bundled woff2');
    return;
  }
  if (!process.argv.includes('--coverage')) await buildSlices();
  fs.writeFileSync(TABLE, await tableText());
  delete require.cache[require.resolve(TABLE)];
  fs.writeFileSync(PACKED, packedText(require(TABLE).COVERED_RANGES));
  console.log(`symbol-font: wrote ${path.relative(ROOT, TABLE)}`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}

module.exports = { FAMILY, MONO_FAMILY, SLICES, SOURCES, staleSymbolFont, coverageStamp };
