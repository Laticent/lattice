/**
 * Integration: the TWO REAL voice readers agree, on rendered palettes, in both modes, across every theme (#3666 S5).
 *
 * WHY THIS EXISTS BESIDE THE UNIT PARITY TEST. `test/unit/core/diagram-theme-parity.test.js` feeds both render paths
 * ONE fake reader by design: it proves the shared map and the kernel agree. It cannot see the readers themselves
 * drift, and they are two very different machines:
 *
 *   the CLI's    `parsePaletteVars` + `readPaletteToken` (lattice.js): the palette TEXT, resolved offline by
 *                lib/core/resolve-token-expr.js, light-dark() collapsed for the band;
 *   the browser's `openVoiceReader` (lib/palette/voice-reader.js): the live section's cascade, a color probe,
 *                `srgbToRgba` and `writtenSide` to hand Mermaid the CLI's spelling.
 *
 * So this runs BOTH, unmodified, on the same palettes: the CLI reader lifted out of the shipped lattice.js by its
 * function source (lattice.js renders on require, so it cannot be imported, and a paraphrase would test the
 * paraphrase), and the browser reader in Chromium on the preview's real cascade (lib/engine/css.js `composeCss`, the
 * stylesheet the Studio preview builds). Each side builds the whole Mermaid theme and the design voice, and every key
 * must match: a light slide and a `_class: dark` slide, on every theme in palettes/.
 *
 * What it does NOT prove: what Mermaid PAINTS with those values (the rendered-cell matrix's job,
 * engineering/decisions/2026-11-29-check-the-seam.md), or the sketch hand re-point (diagram-font-parity.test.js).
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveChrome, skipWithoutChrome } = require('../../helpers/chrome.js');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr');
const { buildDiagramTheme, diagramThemeTokens } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map');
const { resolveVoice, VOICE_COLOR, VOICE_FACE } = require('../../../lib/palette/voice');

const ROOT = path.join(__dirname, '..', '..', '..');
const CHROME = resolveChrome();
const TIMEOUT = 240000;

const THEMES = fs.readdirSync(path.join(ROOT, 'palettes'), { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(ROOT, 'palettes', e.name, `${e.name}.css`)))
  .map((e) => e.name)
  .sort();

/** Every token either side reads: the map's colors, and the voice's colors and faces (faces read as text). */
const FACE_TOKENS = new Set(Object.values(VOICE_FACE));
const TOKENS = [...new Set([...diagramThemeTokens(), ...Object.values(VOICE_COLOR).flatMap((p) => [p.ink, p.ground]), ...FACE_TOKENS])];

/** The CLI's reader, lifted out of the shipped lattice.js: `parsePaletteVars` and `readPaletteToken`, by source. */
function cliReaderFactory() {
  const src = fs.readFileSync(path.join(ROOT, 'lattice.js'), 'utf8');
  const lift = (name) => {
    const at = src.indexOf(`function ${name}(`);
    assert.notEqual(at, -1, `lattice.js must still define ${name}`);
    // The function runs to the first line that is exactly `}` after it.
    const end = src.indexOf('\n}\n', at);
    return src.slice(at, end + 2);
  };
  // biome-ignore lint/security/noGlobalEval: running the SHIPPED reader is the point.
  return eval(`(function (resolveTokenExpr) {\n${lift('parsePaletteVars')}\n${lift('readPaletteToken')}\nreturn { parsePaletteVars, readPaletteToken };\n})`)(resolveTokenExpr);
}

/** One theme × band through the CLI reader: a map token → value (null on a miss). */
function cliValues(reader, css, dark) {
  const vars = reader.parsePaletteVars(css, dark);
  return Object.fromEntries(TOKENS.map((t) => [t, reader.readPaletteToken(vars, t)]));
}

/** Both sides' Mermaid theme and voice colors and faces, from one reader's values. */
function themeFrom(values) {
  const read = (name) => (values[name] == null ? '' : values[name]);
  const voice = resolveVoice((name) => values[name] ?? null);
  const flat = {};
  const walk = (obj, prefix = '') => {
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object') walk(v, `${prefix}${k}.`);
      else flat[`${prefix}${k}`] = v;
    }
  };
  walk(buildDiagramTheme(read, voice));
  walk({ voiceColor: voice.color, voiceFace: voice.face });
  return flat;
}

describe('the two real voice readers agree on every theme, light and dark', { timeout: TIMEOUT }, () => {
  let browser;
  let page;
  const cli = cliReaderFactory();
  const LATTICE_CSS = fs.existsSync(path.join(ROOT, 'dist', 'lattice.css')) ? fs.readFileSync(path.join(ROOT, 'dist', 'lattice.css'), 'utf8') : '';

  before(async () => {
    if (!CHROME) return;
    const puppeteer = require('puppeteer');
    browser = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    page = await browser.newPage();
  });
  after(async () => {
    if (browser) await browser.close();
  });

  test('dist/lattice.css is built (npm run build), or nothing here measures', () => {
    assert.ok(LATTICE_CSS.length > 0, 'run `npm run build` first');
  });

  // The engine and composeCss are required lazily: they are heavy, and a missing browser skips before them.
  for (const theme of THEMES) {
    test(`${theme}: every Mermaid key and voice role reads the same on both paths, light and dark slides`, { skip: skipWithoutChrome(CHROME) }, async () => {
      const engine = require('../../../lib/engine');
      const { composeCss } = require('../../../lib/engine/css.js');
      // The theme CHAIN, parent first, as the CLI reads it (lattice.js `paletteFiles`): a child theme (`*-dark`, the
      // a11y family) imports its parent rather than `lattice`, and both readers must see the whole chain.
      const { themeChain } = await import('../../../lib/palette/chain.mjs');
      const { THEME_EDGES } = await import('../../../lib/palette/edges.generated.mjs');
      const themeCss = themeChain(theme, THEME_EDGES).map((n) => fs.readFileSync(path.join(ROOT, 'palettes', n, `${n}.css`), 'utf8')).join('\n');
      const out = engine.render('---\npalette: x\n---\n\n# Light\n\n---\n\n<!-- _class: dark -->\n\n# Dark\n', theme, { preview: true });
      const css = composeCss({ themeCss, baseLatticeCss: LATTICE_CSS, sizeName: out.sizeName });
      const doc = `<!doctype html><html><head><style>${css}</style></head><body><article class="lattice">${out.html}</article></body></html>`;
      await page.setContent(doc, { waitUntil: 'load' });
      // The browser reader, unmodified: its module source, wrapped as CommonJS in the page.
      const readerSrc = fs.readFileSync(path.join(ROOT, 'lib', 'palette', 'voice-reader.js'), 'utf8');
      await page.addScriptTag({ content: `window.__voiceReader = (function () { const module = { exports: {} }; ${readerSrc}\n return module.exports; })();` });
      const browserSides = await page.evaluate((tokens, faceTokens) => {
        const sections = [...document.querySelectorAll('section')];
        return sections.map((section) => {
          const r = window.__voiceReader.openVoiceReader(window, section);
          const values = {};
          for (const t of tokens) values[t] = faceTokens.includes(t) ? r.raw(t) : r.read(t);
          r.close();
          return { dark: section.classList.contains('dark'), values };
        });
      }, TOKENS, [...FACE_TOKENS]);
      assert.equal(browserSides.length, 2, 'the deck renders a light slide and a dark slide');

      const paletteText = `${LATTICE_CSS}\n${themeCss}`;
      const mismatches = [];
      for (const side of browserSides) {
        const fromCli = themeFrom(cliValues(cli, paletteText, side.dark));
        const fromBrowser = themeFrom(side.values);
        for (const k of Object.keys(fromCli)) {
          if (fromCli[k] !== fromBrowser[k]) mismatches.push(`${side.dark ? 'dark' : 'light'} ${k}: cli=${JSON.stringify(fromCli[k])} browser=${JSON.stringify(fromBrowser[k])}`);
        }
      }
      assert.deepEqual(mismatches, [], `${theme}: the two readers disagree`);
    });
  }
});
