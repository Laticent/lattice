const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Every tool that runs the CLI decides whether its export is trimmed. `feybon.js` trims a plain `.html` export's CSS in a
// second browser pass (`prunePlainHtml`, #3817) unless `FEYBON_CSS_TRIM=off`. A tool that writes a plain `.html` only to
// measure it pays that pass for nothing, and a tool that measures at another size can lose rules it needs: the venue
// ratchet missed the opt-out, its job reached the 20-minute cap and ejected #3881 (#3906). So a tool that spawns the CLI
// either names `FEYBON_CSS_TRIM` (on or off, with its reason beside it) or is listed here with why the trim cannot reach it.
const ROOT = path.resolve(__dirname, '../../..');

const NOT_TRIMMED = {
  // Its exports are PDF, PNG or PPTX: the trim runs on a plain `.html` export only.
  'tools/agent-pack-eval.mjs': 'pdf',
  'tools/build-bucket-galleries.js': 'pdf',
  'tools/build-builtin-pages.mjs': 'pdf',
  'tools/build-exemplar-pdfs.js': 'pdf',
  'tools/build-galleries.js': 'pdf',
  'tools/build-showcase-galleries.js': 'pdf',
  'tools/build-staged-pdfs.js': 'pdf',
  'tools/chart-finish-divergence.js': 'png',
  'tools/check-chart-fit.js': 'pdf (--keep-html is an intermediate)',
  'tools/check-family-tiers.js': 'pdf (--keep-html is an intermediate)',
  'tools/check-geometry-parity.js': 'pdf (--keep-html is an intermediate)',
  'tools/check-overflow-corpus.js': 'pdf',
  'tools/check-render-nature.js': 'pdf',
  'tools/check-svg-scaling.js': 'pdf (--keep-html is an intermediate)',
  'tools/diagram-oracle.mjs': 'pdf (--keep-html is an intermediate)',
  'tools/emulator-engine-parity.mjs': 'pdf (--keep-html is an intermediate)',
  'tools/gift-cards.mjs': 'pdf',
  'tools/lib/golden-render.mjs': 'pdf',
  'tools/make-og-card.js': 'png',
  'tools/measure-narration-coverage.mjs': 'pdf',
  'tools/office-quicklook.mjs': 'pptx',
  'tools/pdf-profile.mjs': 'pdf',
  'tools/pdf-writer-parity.mjs': 'pdf',
  'tools/pixel-check.js': 'pdf',
  'tools/preset-gate.js': 'png and pdf',
  'tools/preview-component.js': 'png',
  'tools/preview.js': 'pdf',
  'tools/spike-video-export.mjs': 'pdf (--keep-html is an intermediate)',
  'tools/sweep-guide-gestures.mjs': 'pdf (--keep-html is an intermediate)',
  'tools/verify-narrated-player.mjs': 'pdf (--keep-html is an intermediate)',
  // A player export is never trimmed.
  'tools/check-player-contrast.js': 'player',
  'tools/verify-player-input.mjs': 'player',
  // Checks the export as shipped, so the trim stays on.
  'tools/verify-code-sandbox.mjs': 'checks the shipped .html; its other renders are a refusal and a pdf',
  'tools/css-gate.mjs': 'the looks-the-same gate checks the shipped export, print included (the trim checks screen only)',
  // Names feybon.js as a file, a doc string or a build input; spawns something else.
  'tools/affected-tests.js': 'no CLI render',
  'tools/build-capabilities.js': 'no CLI render',
  'tools/build-cli.js': 'no CLI render',
  'tools/build-playground.js': 'no CLI render',
  'tools/build-runtime.js': 'no CLI render',
  'tools/build.js': 'no CLI render',
  'tools/check-ownership.js': 'no CLI render',
  'tools/evidence-plan.js': 'no CLI render',
  'tools/export-marp.js': 'no CLI render',
  'tools/golden-bisect.mjs': 'no CLI render',
  'tools/lib/render-inputs.js': 'no CLI render',
  'tools/quality-areas.js': 'no CLI render (lists feybon.js as a scan root; spawns jscpd and depcruise)',
  'tools/look.mjs': 'pdf (renders a deck to PDF, then captures its pages)',
  'tools/marp-inventory.mjs': 'no CLI render',
  'tools/quality-assessment.js': 'no CLI render',
  'tools/regression-gate.mjs': 'no CLI render (renders through tools/lib/golden-render.mjs)',
  'tools/release.js': 'no CLI render (names feybon.js as a file the Studio is built from)',
  'tools/screenshot-slides.js': 'no CLI render',
  'tools/structure.js': 'no CLI render',
  'tools/trial-publish.js': 'pdf (through the installed bin)',
};

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)]));
// Any file that names the CLI and can start a process, however it calls it (`spawn`, `execFileSync`, a `promisify(execFile)`
// alias named `run`): a narrower match missed css-census/browser-pass and style-needs-audit.
const spawnsCli = (src) => /feybon\.js/.test(src) && /child_process/.test(src);
const tools = walk(path.join(ROOT, 'tools'))
  .filter((f) => /\.m?js$/.test(f) && !/\.test\./.test(f))
  .map((f) => ({ rel: path.relative(ROOT, f).split(path.sep).join('/'), src: fs.readFileSync(f, 'utf8') }))
  .filter((t) => spawnsCli(t.src));

describe('every tool that runs the CLI decides whether its .html export is trimmed', () => {
  it('names FEYBON_CSS_TRIM, or is listed with why the trim cannot reach it', () => {
    const undecided = tools.filter((t) => !/FEYBON_CSS_TRIM/.test(t.src) && !(t.rel in NOT_TRIMMED)).map((t) => t.rel);
    assert.deepEqual(undecided, [], 'set env FEYBON_CSS_TRIM (off to measure the full sheet) beside the spawn, or list the tool here with its reason');
  });

  it('lists no tool that is gone, no longer runs the CLI, or now names FEYBON_CSS_TRIM itself', () => {
    const live = new Map(tools.map((t) => [t.rel, t.src]));
    const stale = Object.keys(NOT_TRIMMED).filter((rel) => !live.has(rel) || /FEYBON_CSS_TRIM/.test(live.get(rel)));
    assert.deepEqual(stale, []);
  });
});
