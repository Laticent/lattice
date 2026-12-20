/**
 * Integration: a diagram's text prints at the slide's OWN type size, on every deck shape, venue and `scale-*` (#3829).
 *
 * The owner's ruling (2026-12-05, "a scalable and sustainable solution that is correct when we release"): the design
 * voice's px must be what the slide's `--fs-*` tokens compute to, not a second model of them. Both now read one table,
 * lib/typography/venue-type.js (the CSS rules are generated from it). This holds the two against the REAL cascade:
 *
 *   1. the engine renders each deck (one per shape × deck venue), and Chromium computes each section's `--fs-meta`,
 *      `--fs-body-compact` and `--fs-body` on the preview's real stylesheet (`composeCss`);
 *   2. the browser half: `typeVoiceOf` on that live section must give the same px (per reference px);
 *   3. the CLI half: the bake host's `slideAt` at that slide's fence must name the same family, venue and `scale-*`,
 *      and `bakeVoice` there must print the same px.
 *
 * It fails when a rule in base.modifiers.css changes without the table (the build's --check catches the region; this
 * catches a hand rule outside it), when the voice's arithmetic drifts from lib/typography/emit.js, or when the bake host
 * reads a slide's venue, shape or rung differently from the engine.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveChrome, skipWithoutChrome } = require('../../helpers/chrome.js');
const { VOICE_TYPE_TABLE, typeVoiceOf, bakeVoice } = require('../../../lib/plugins/host-voice.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const CHROME = resolveChrome();
const TIMEOUT = 240000;

/** One size per shape family, and the two wide sizes whose width is not the reference (so `slidePx` is exercised). */
const SIZES = ['hd', 'standard', '4k', 'square', 'portrait', 'story', 'mobile'];
/** The deck-level venue each deck is rendered at ('' for none, the shape's default), and its front-matter `class:`: a
 *  deck-wide `scale-*` (and a deck-wide `venue-*`) merges with each slide's own `@meta` class (the checker's finding). */
const DECK_VENUES = ['', 'laptop', 'huddle', 'conference', 'hall', 'phone', 'tablet'];
const DECK_CLASSES = ['', 'scale-xl', 'venue-hall scale-l', 'code'];
/** Each deck's slides: a plain one, `scale-*` rungs, a slide's own room, a slide's own tablet, a code slide. */
const SLIDES = [
  '',
  '<!-- @meta{class=scale-l} -->',
  '<!-- @meta{class=scale-2xl} -->',
  '<!-- @meta{class=venue-conference} -->',
  '<!-- @meta{class="venue-tablet scale-xl"} -->',
  '<!-- @meta{layout=code} -->',
];
/** The voice's text roles and the token each must equal. */
const ROLES = [['label', '--fs-meta'], ['title', '--fs-body-compact'], ['key', '--fs-body'], ['value', '--fs-body']];

const FENCE = '```mermaid\ngraph LR\nA-->B\n```';
function deckFor(size, venue, deckClass = '') {
  const front = ['marp: true', `size: ${size}`, ...(venue ? [`venue: ${venue}`] : []), ...(deckClass ? [`class: ${deckClass}`] : [])].join('\n');
  return `---\n${front}\n---\n\n${SLIDES.map((meta, i) => `${meta}\n# Slide ${i + 1}\n\n${FENCE}\n`).join('\n---\n\n')}`;
}

/** The bake host's view of each slide: what `slideAt` names at its fence, and the px `bakeVoice` prints there. */
function bakeSides(source) {
  const { bakeDeck } = require('../../../lib/plugins/host-bake.js');
  const sides = [];
  const baker = {
    name: 'mermaid',
    load: () => ({
      bake: (s, ctx) => {
        for (const f of ctx.fences()) {
          const at = ctx.slideAt(f.start);
          const voice = bakeVoice(() => '#000000', { family: at.family, venue: at.venue, scale: at.scale, warn: () => {} });
          sides.push({ family: at.family, venue: at.venue, scale: at.scale, px: Object.fromEntries(ROLES.map(([r]) => [r, voice.type[r].px])) });
        }
        return s;
      },
    }),
  };
  bakeDeck(source, { print: false, paletteUsesTexture: false }, { bakers: [baker] });
  return sides;
}

describe('the voice\'s type equals the slide\'s own --fs-* tokens on every shape, venue and scale-*', { timeout: TIMEOUT }, () => {
  let browser;
  let page;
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

  for (const size of SIZES) {
    test(`size: ${size}, every deck venue: browser, CLI and the cascade agree`, { skip: skipWithoutChrome(CHROME) }, async () => {
      const engine = require('../../../lib/engine');
      const { composeCss } = require('../../../lib/engine/css.js');
      const themeCss = fs.readFileSync(path.join(ROOT, 'palettes', 'indaco', 'indaco.css'), 'utf8');
      const mismatches = [];
      let measured = 0;
      for (const [venue, deckClass] of DECK_VENUES.flatMap((v) => DECK_CLASSES.map((c) => [v, c]))) {
        const source = deckFor(size, venue, deckClass);
        const out = engine.render(source, 'indaco', { preview: true });
        const css = composeCss({ themeCss, baseLatticeCss: LATTICE_CSS, sizeName: out.sizeName });
        await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body><article class="lattice">${out.html}</article></body></html>`, { waitUntil: 'load' });
        // typeVoiceOf from its own source, as the export page runs it (lib/plugins/hydrate-script.js).
        const live = await page.evaluate((fnSrc, table, roles) => {
          // biome-ignore lint/security/noGlobalEval: the export page runs this function from its source text.
          const typeVoiceOf = eval(`(${fnSrc})`);
          return [...document.querySelectorAll('section')].map((section) => {
            const tokens = {};
            for (const [, token] of roles) {
              const probe = document.createElement('span');
              probe.style.cssText = `position:absolute;visibility:hidden;font-size:var(${token})`;
              section.appendChild(probe);
              tokens[token] = parseFloat(getComputedStyle(probe).fontSize);
              probe.remove();
            }
            const at = typeVoiceOf(section, table);
            return { cls: section.className, family: at.family, venue: at.venue, scale: at.scale, slidePx: at.slidePx, px: Object.fromEntries(Object.entries(at.type).map(([r, t]) => [r, t.px])), tokens };
          });
        }, typeVoiceOf.toString(), VOICE_TYPE_TABLE, ROLES);
        const cli = bakeSides(source);
        assert.equal(live.length, SLIDES.length, `${size} ${venue || '(default)'} ${deckClass}: one section per slide`);
        assert.equal(cli.length, SLIDES.length, `${size} ${venue || '(default)'} ${deckClass}: one fence per slide`);
        live.forEach((s, i) => {
          const where = `${size} venue:${venue || '-'} class:${deckClass || '-'} slide ${i + 1} [${s.cls}]`;
          for (const [role, token] of ROLES) {
            measured++;
            // The cascade's px at this page's width, against the voice's px at the reference width × the slide's scale.
            const want = s.tokens[token];
            const got = s.px[role] * s.slidePx;
            if (Math.abs(got - want) > 0.06 * s.slidePx + 0.01) mismatches.push(`${where} ${role}: voice ${got.toFixed(2)}px, slide ${token} ${want}px`);
            if (cli[i].px[role] !== s.px[role]) mismatches.push(`${where} ${role}: CLI ${cli[i].px[role]}px, browser ${s.px[role]}px`);
          }
          for (const k of ['family', 'venue', 'scale']) if (cli[i][k] !== s[k]) mismatches.push(`${where} ${k}: CLI ${cli[i][k]}, browser ${s[k]}`);
        });
      }
      assert.ok(measured >= DECK_VENUES.length * DECK_CLASSES.length * SLIDES.length * ROLES.length, 'every slide and role measured');
      assert.deepEqual(mismatches, [], `size ${size}: the voice and the slide disagree`);
    });
  }
});
