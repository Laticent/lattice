// A slide the engine splits at a heading is two slides to the linter too, each with its own class
// (followups.d/2874-p3, closed by Lente PR 3b; engineering/decisions/2026-12-21-lente-code-complete-plan.md §2).
//
// The follow-up (2026-10-24) found the linter reading a `---` chunk as one slide while the engine split it at a
// heading, so a class rule judged a part by its neighbor's class. lint-core now bakes every `split: headings`
// boundary before its rules run (`bakeHeadingChunks`, `lintChunksRemapped`) and maps each finding back to the
// author's chunk. These tests hold that to the engine's own render, on the follow-up's deck and its neighbors.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../../lib/engine');
const { lintText, buildVocab } = require('../../../lib/authoring/lint.js');
const { bakeHeadingChunks } = require('../../../lib/authoring/lint-core');
const { classDirectivesOf } = require('../../../lib/core/class-directive-scan.mjs');
const { scanMetaSource } = require('../../../lib/core/meta-scan.mjs');
const { fmChunks } = require('../../../lib/core/slide-boundaries.mjs');

const REC = '`@video{"https://www.youtube.com/watch?v=dQw4w9WgXcQ", title="Tour"}`';
const deck = (body, fm = 'palette: indaco') => `---\n${fm}\n---\n\n${body}\n`;

/** Each rendered section, in order: its first class word and how many clips it draws. */
function rendered(md) {
  return engine
    .createEngine()
    .render(md, 'indaco')
    .html.split(/<section/)
    .slice(1)
    .map((s) => ({ cls: s.match(/class="([^" ]*)/)?.[1] ?? '', clips: (s.match(/data-lattice-media/g) || []).length }));
}

/** The video rules' findings, as `rule@slide`. */
const videoFindings = (md) =>
  lintText(md, buildVocab())
    .filter((f) => String(f.rule || '').startsWith('video-'))
    .map((f) => `${f.rule}@${f.slide}`);

describe('the linter reads a heading-split slide as the engine renders it', () => {
  test("the follow-up's deck: the record right above `## Sub` is that part's eyebrow, so the video part draws no clip, and lint says so", () => {
    const md = deck(`<!-- @meta{class=video} -->\n\n## T\n\n${REC}\n\n## Sub\n\n${REC}`);
    assert.deepEqual(rendered(md), [
      { cls: 'video', clips: 0 },
      { cls: 'content', clips: 4 },
    ]);
    assert.deepEqual(videoFindings(md), ['video-no-record@1']);
  });

  test('with text between the record and `## Sub`, the video part draws its clip, and lint finds nothing', () => {
    const md = deck(`<!-- @meta{class=video} -->\n\n## T\n\n${REC}\n\nSome text.\n\n## Sub\n\n${REC}`);
    assert.deepEqual(
      rendered(md).map((s) => s.cls),
      ['video', 'content'],
    );
    assert.ok(rendered(md)[0].clips > 0, 'the video part draws its clip');
    assert.deepEqual(videoFindings(md), []);
  });

  test('the class a part reads is the class the engine gives that section, on every shape', () => {
    const shapes = {
      'spot class on the first part': `<!-- @meta{class=video} -->\n\n## T\n\nx\n\n## Sub\n\ny`,
      'spot class on the second part': `## T\n\nx\n\n<!-- @meta{class=video} -->\n\n## Sub\n\ny`,
      'a carried class reaches both parts': `<!-- @meta{class=kpi, carry} -->\n\n## T\n\nx\n\n## Sub\n\ny`,
      'three parts, the middle classed': `## A\n\nx\n\n<!-- @meta{class=video} -->\n\n## B\n\ny\n\n## C\n\nz`,
    };
    for (const [name, body] of Object.entries(shapes)) {
      const md = deck(body);
      const bake = bakeHeadingChunks(md);
      assert.ok(bake, `${name}: the deck splits`);
      const classes = classDirectivesOf(scanMetaSource(bake.baked))
        .slice(bake.fm)
        .map((d) => (d?.payload || 'content').split(/\s+/)[0]);
      assert.deepEqual(
        classes,
        rendered(md).map((s) => s.cls),
        name,
      );
    }
  });

  test('failing arm: read as one chunk, the deck has one class where the engine renders two sections', () => {
    const md = deck(`<!-- @meta{class=video} -->\n\n## T\n\nx\n\n## Sub\n\ny`);
    const whole = classDirectivesOf(scanMetaSource(md))
      .slice(fmChunks(md))
      .map((d) => (d?.payload || 'content').split(/\s+/)[0]);
    assert.deepEqual(whole, ['video'], 'one chunk, one class');
    assert.deepEqual(
      rendered(md).map((s) => s.cls),
      ['video', 'content'],
      'the engine gives the second part its own class',
    );
  });
});
