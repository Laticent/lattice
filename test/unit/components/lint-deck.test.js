/**
 * Unit: lib/authoring/lint.js — the deck authoring linter.
 *
 * Covers the three rules (unknown-class, card-style-inline-title,
 * statement-ol-bold), modifier recognition, and clean-deck behavior.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { lintText, buildVocab, isKnownModifier } = require('../../../lib/authoring/lint');
const { discoverDecks, narrationText, main } = require('../../../tools/lint-deck');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SANCTIONED_GLYPH_DECKS } = require('../../../tools/check-ownership.js');
const { SANCTIONED_SUBJECT_DECKS, isSubjectFinding } = require('../../../tools/lint-subject-decks.js');

const REPO_ROOT = path.join(__dirname, '..', '..', '..');

const FM = '---\nmarp: true\npalette: indaco\n---\n\n';

describe('deck linter', () => {
  const vocab = buildVocab();

  test('flags inline "- **Title.** body" on a card-style slide (error)', () => {
    const src = `${FM}<!-- @meta{layout=cards-grid} -->\n\n## H.\n\n- **First.** body on same line.\n`;
    const findings = lintText(src, { vocab });
    const f = findings.find((x) => x.rule === 'card-style-inline-title');
    assert.ok(f, JSON.stringify(findings));
    assert.equal(f.severity, 'error');
    assert.equal(f.classToken, 'cards-grid');
  });

  test('accepts the nested-list shape on a card-style slide', () => {
    const src = `${FM}<!-- @meta{layout=cards-grid} -->\n\n## H.\n\n- First\n  - body text.\n`;
    assert.equal(lintText(src, { vocab }).length, 0);
  });

  test('flags **bold** inside an ordered-list statement (error)', () => {
    const src = `${FM}<!-- @meta{class=principles} -->\n\n## P.\n\n1. **Bold.** breaks the grid.\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'statement-ol-bold');
    assert.ok(f);
    assert.equal(f.severity, 'error');
  });

  test('flags a bodyless inline item on a split slide (error)', () => {
    const src = `${FM}<!-- @meta{layout=split-panel, class=metric} -->\n\n\`Unit\`\n\n## 114%\n\nContext.\n\n- Title sentence. Body crammed on the same line.\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'split-bodyless-item');
    assert.ok(f, JSON.stringify(lintText(src, { vocab })));
    assert.equal(f.severity, 'error');
    assert.equal(f.classToken, 'split-panel');
  });

  test('flags a bare title-only item on a split slide (error — also unlifted)', () => {
    const src = `${FM}<!-- @meta{layout=split-panel} -->\n\n\`Eyebrow\`\n\n## Head.\n\nFraming.\n\n- A finding with no nested body\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'split-bodyless-item');
    assert.ok(f);
    assert.equal(f.severity, 'error');
  });

  test('accepts the nested shape on a split slide', () => {
    const src = `${FM}<!-- @meta{layout=split-panel, class=pullquote} -->\n\n> Quote.\n\n\`Speaker\`\n\n- First implication\n  - What it means.\n- Second implication\n  - A consequence.\n`;
    assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'split-bodyless-item').length, 0);
  });

  test('warns when an h2-anchored split slide has no `## ` headline', () => {
    const src = `${FM}<!-- @meta{layout=split-panel, class=metric} -->\n\n\`Unit\`\n\nContext only, no headline.\n\n- Title\n  - body.\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'split-missing-headline');
    assert.ok(f, JSON.stringify(lintText(src, { vocab })));
    assert.equal(f.severity, 'warning');
    assert.equal(f.classToken, 'split-panel');
  });

  test('does NOT warn split-panel pullquote for a missing `## ` (blockquote-anchored)', () => {
    const src = `${FM}<!-- @meta{layout=split-panel, class=pullquote} -->\n\n> Quote.\n\n\`Speaker\`\n\n- A\n  - b.\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'split-missing-headline');
    assert.ok(!f, 'split-panel pullquote should not require an h2');
  });

  test('warns when split-panel pullquote has no `> ` blockquote', () => {
    const src = `${FM}<!-- @meta{layout=split-panel, class=pullquote} -->\n\n\`Speaker\`\n\n- A\n  - b.\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'split-statement-missing-quote');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
  });

  test('warns when split-compare does not have exactly two options', () => {
    const three = `${FM}<!-- @meta{layout=split-compare} -->\n\n## H.\n\n- One\n  - a.\n- Two\n  - b.\n- Three\n  - c.\n`;
    const f = lintText(three, { vocab }).find((x) => x.rule === 'split-compare-option-count');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
    assert.match(f.message, /this slide has 3/);
  });

  test('accepts a well-formed split-compare two-up', () => {
    const two = `${FM}<!-- @meta{layout=split-compare} -->\n\n## H.\n\n- One\n  - a.\n- Two\n  - b.\n`;
    assert.equal(lintText(two, { vocab }).filter((x) => x.rule.startsWith('split-')).length, 0);
  });

  test('warns on a kpi/stats item with no nested label (warning)', () => {
    const src = `${FM}<!-- @meta{layout=stats} -->\n\n## Results.\n\n1. 73%\n2. 4.2×\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'number-slot-bodyless-item');
    assert.ok(f, JSON.stringify(lintText(src, { vocab })));
    assert.equal(f.severity, 'warning');
    assert.equal(f.classToken, 'stats');
  });

  test('accepts the nested number+label shape on kpi/stats', () => {
    const src = `${FM}<!-- @meta{layout=kpi} -->\n\n## Q4.\n\n1. $2.4B\n   - Total revenue\n2. 42%\n   - Gross margin\n`;
    assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'number-slot-bodyless-item').length, 0);
  });

  test('flags an unknown class token (warning)', () => {
    const src = `${FM}<!-- @meta{class=card-grid} -->\n\n## Typo.\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'unknown-class');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
    assert.equal(f.classToken, 'card-grid');
  });

  test('does not flag known components or modifiers', () => {
    const src = `${FM}<!-- @meta{layout=cards-grid, class=dark compact} -->\n\n## H.\n\n- A\n  - b\n`;
    assert.equal(lintText(src, { vocab }).length, 0);
  });

  test('does not flag decoration/position modifier fragments', () => {
    // 'tint-corner' + 'at-tl' are a multi-token universal; 'mark-orbit' a
    // decoration. None should read as an unknown class.
    const src = `${FM}<!-- @meta{layout=content, class=tint-corner at-tl mark-orbit no-footer} -->\n\n## H.\n`;
    assert.deepEqual(lintText(src, { vocab }).filter((f) => f.rule === 'unknown-class'), []);
  });

  test('front matter is not treated as a slide', () => {
    const src = `${FM}<!-- @meta{layout=content} -->\n\n## H.\n`;
    assert.equal(lintText(src, { vocab }).length, 0);
  });

  test('isKnownModifier recognizes prefix families', () => {
    assert.ok(isKnownModifier('tint-spotlight', vocab));
    assert.ok(isKnownModifier('with-period', vocab));
    assert.ok(isKnownModifier('at-right', vocab));
    assert.ok(!isKnownModifier('totally-made-up', vocab));
  });

  test('reports findings by human 1-based slide number (front matter excluded)', () => {
    const src = `${FM}<!-- @meta{layout=content} -->\n\n## ok.\n\n---\n\n<!-- @meta{layout=cards-grid} -->\n\n- **X.** y.\n`;
    const f = lintText(src, { vocab }).find((x) => x.rule === 'card-style-inline-title');
    // content = slide 1, cards-grid = slide 2 — matching the preview's "Slide N".
    assert.equal(f.slide, 2);
  });

  test('warns on an unrecognized front-matter `finish:` (backdrop) register value (warning)', () => {
    const src = '---\nmarp: true\npalette: indaco\nfinish: atriumm\n---\n\n## H.\n';
    const f = lintText(src, { vocab }).find((x) => x.rule === 'unknown-finish');
    assert.ok(f, JSON.stringify(lintText(src, { vocab })));
    assert.equal(f.severity, 'warning');
    assert.equal(f.classToken, 'atriumm');
    assert.match(f.fix, /none, atrium/);
  });

  test('a former finish (sketch/boardroom) is now an UNKNOWN finish — it moved to `drawing:`', () => {
    for (const v of ['sketch', 'boardroom', 'sketch-headings']) {
      const src = `---\nmarp: true\npalette: indaco\nfinish: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-finish').length, 1, `finish: ${v} should now be flagged`);
    }
  });

  test('accepts the known finish register values (none + backdrops)', () => {
    for (const v of ['none', 'atrium', 'gallery', 'ATRIUM']) {
      const src = `---\nmarp: true\npalette: indaco\nfinish: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-finish').length, 0, v);
    }
  });

  test('warns on an unrecognized `drawing:` value; accepts clean/sketch/sketch-headings', () => {
    const bad = lintText('---\npalette: indaco\ndrawing: sketchh\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'unknown-drawing');
    assert.ok(bad, 'unknown drawing should warn');
    assert.equal(bad.classToken, 'sketchh');
    assert.match(bad.fix, /clean, sketch, sketch-headings/);
    for (const v of ['clean', 'sketch', 'sketch-headings', 'SKETCH']) {
      const src = `---\npalette: indaco\ndrawing: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-drawing').length, 0, v);
    }
  });

  test('warns on an unrecognized `color-mode:` value; accepts light/dark/system/inherited', () => {
    const bad = lintText('---\npalette: indaco\ncolor-mode: darrk\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'unknown-color-mode');
    assert.ok(bad, 'unknown color-mode should warn');
    assert.equal(bad.severity, 'warning');
    assert.equal(bad.classToken, 'darrk');
    assert.match(bad.fix, /light, dark, system, inherited/);
    for (const v of ['light', 'dark', 'system', 'inherited', 'SYSTEM']) {
      const src = `---\npalette: indaco\ncolor-mode: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-color-mode').length, 0, v);
    }
  });

  // Pre-1.0 migration rule. Failing arm: drop the color branch from findRefusedDeckClass and both decks lint clean.
  test('a color word in the deck-wide `class:` is an error whose fix moves it to `color-mode:`', () => {
    const alone = lintText('---\npalette: indaco\nclass: dark\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'deck-class-color-mode');
    assert.ok(alone);
    assert.equal(alone.severity, 'error');
    assert.equal(alone.autofixable, true);
    assert.match(alone.fix, /color-mode: dark/);
    const half = lintText('---\npalette: indaco\nclass: dark\ncolor-mode: light\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'deck-class-color-mode');
    assert.ok(half, 'beside the key it is flagged too');
    assert.match(half.message, /`color-mode: light` sets the deck's color/);
    assert.equal(half.autofixable, true);
  });

  test('warns when the deck-wide `class:` names a COMPONENT — every slide would be that layout', () => {
    const found = lintText('---\npalette: indaco\nclass: kpi no-note\n---\n\n## H.\n', { vocab })
      .filter((x) => x.rule === 'deck-wide-component');
    assert.equal(found.length, 1, 'only the component token is flagged, not the modifier');
    assert.equal(found[0].severity, 'warning');
    assert.equal(found[0].classToken, 'kpi');
    assert.match(found[0].message, /every slide would be a kpi slide/);
    assert.match(found[0].fix, /<!-- @meta\{kpi\} -->/);
    // The per-slide and the mid-deck-global spellings are both legitimate and silent.
    for (const src of [
      '---\npalette: indaco\n---\n\n<!-- @meta{layout=kpi} -->\n\n## H.\n',
      '---\npalette: indaco\n---\n\n<!-- @meta{layout=kpi, carry} -->\n\n## H.\n',
    ]) {
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'deck-wide-component').length, 0, src);
    }
    // And a deck with neither problem says nothing at all.
    assert.equal(lintText('---\npalette: indaco\nclass: no-note\n---\n\n## H.\n', { vocab })
      .filter((x) => x.rule === 'deck-wide-component').length, 0);
  });

  // The checker on #3873: a settings block is read too; an empty or comment-only key is unset, so no fix writes a second
  // one; and `print` beside a scheme word wins, as it did on the old canvas.
  test('deck-class-color-mode reads a settings block, leaves an unset key to the author, and keeps print', () => {
    const { applyAllFixes } = require('../../../lib/authoring/lint-core.js');
    const block = '---\nmarp: true\npalette: cuoio\n---\n<script type="application/lattice-settings">\nclass: dark\nclaim: quiet\n</script>\n\n## H.\n';
    assert.match(applyAllFixes(block, vocab), /<script type="application\/lattice-settings">\ncolor-mode: dark\nclaim: quiet/);
    for (const fm of ['class: dark\ncolor-mode:', 'color-mode: # later\nclass: dark']) {
      const f = lintText(`---\npalette: indaco\n${fm}\n---\n\n## H.\n`, { vocab }).find((x) => x.rule === 'deck-class-color-mode');
      assert.ok(f, fm);
      assert.equal(f.autofixable, undefined, fm);
    }
    assert.match(applyAllFixes('---\npalette: indaco\nclass: dark print\n---\n\n## H.\n', vocab), /color-mode: print/);
    // `print` is a class word only in the list: quoted, it still wins; in a YAML comment it is not there.
    for (const cls of ['"dark print"', '"print dark"']) assert.match(applyAllFixes(`---\npalette: indaco\nclass: ${cls}\n---\n\n## H.\n`, vocab), /color-mode: print/, cls);
    assert.match(applyAllFixes('---\npalette: indaco\nclass: dark # print later\n---\n\n## H.\n', vocab), /color-mode: dark/);
  });

  test('`class: print` is the same pre-1.0 color word, and never a deck-wide component', () => {
    const found = lintText('---\npalette: indaco\ncolor-mode: dark\nclass: print\n---\n\n## H.\n', { vocab });
    assert.equal(found.find((x) => x.rule === 'deck-class-color-mode')?.classToken, 'print');
    assert.equal(found.filter((x) => x.rule === 'deck-wide-component').length, 0);
  });

  test('warns on an unrecognized `stamp-shape:` (state-marker shape) value; accepts the shapes', () => {
    const bad = lintText('---\npalette: indaco\nstamp-shape: sael\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'unknown-stamp-shape');
    assert.ok(bad, 'unknown stamp should warn');
    assert.equal(bad.severity, 'warning');
    assert.equal(bad.classToken, 'sael');
    assert.match(bad.fix, /tab, notch, bracket, seal, pill/);
    for (const v of ['tab', 'seal', 'ribbon', 'PILL']) {
      const src = `---\npalette: indaco\nstamp-shape: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-stamp-shape').length, 0, v);
    }
  });

  test('warns on an unrecognized `status-shape:` (tone-marker shape) value; accepts stripe/edge/glow', () => {
    const bad = lintText('---\npalette: indaco\nstatus-shape: stripee\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'unknown-status-shape');
    assert.ok(bad, 'unknown status-shape should warn');
    assert.equal(bad.classToken, 'stripee');
    assert.match(bad.fix, /stripe, edge, glow/);
    for (const v of ['stripe', 'edge', 'glow', 'GLOW']) {
      const src = `---\npalette: indaco\nstatus-shape: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-status-shape').length, 0, v);
    }
  });

  test('the three spectrum keys take one word per axis; an unknown or a doubled word warns', () => {
    const fm = (line) => `---\npalette: indaco\n${line}\n---\n\n## H.\n`;
    const rules = (line) => lintText(fm(line), { vocab }).filter((x) => /spectrum/.test(x.rule));
    for (const line of ['spectrum: solid left thick', 'spectrum: thick LEFT duo', 'spectrum: off', 'spectrum: rainbow top regular',
      'card-spectrum: rainbow top hairline', 'card-spectrum: off', 'trim-spectrum: mono', 'trim-spectrum: rainbow']) {
      assert.deepEqual(rules(line), [], line);
    }
    const [bad] = rules('spectrum: sideways');
    assert.equal(bad.rule, 'unknown-spectrum');
    assert.equal(bad.classToken, 'sideways');
    assert.match(bad.fix, /rainbow/);
    assert.equal(rules('card-spectrum: auto')[0].rule, 'unknown-card-spectrum', '`auto` is `match` now');
    assert.equal(rules('trim-spectrum: on')[0].rule, 'unknown-trim-spectrum', '`on` is `full` now');
    assert.match(rules('spectrum: left right')[0].message, /two edge values/);
  });

  test('the retired spectrum keys and values are errors, and the fix merges them onto the new keys', () => {
    const { applyAllFixes } = require('../../../lib/authoring/lint-core');
    const src = [
      '---', 'palette: indaco', 'spectrum: on  # brand', 'spectrum-edge: left', 'spectrum-card: auto', 'spectrum-card-edge: top',
      'spectrum-trim: restrained', '---', '', '<!-- @meta{layout=cards-grid, class=spectrum-edge-top no-spectrum-card with-spectrum-trim} -->', '', '## H.', '',
    ].join('\n');
    const found = lintText(src, { vocab }).filter((x) => /spectrum|unknown-class/.test(x.rule));
    assert.ok(found.length >= 8, found.map((f) => f.rule).join(', '));
    for (const f of found) assert.equal(f.severity, 'error', `${f.rule} ${f.classToken}`);
    assert.ok(!found.some((f) => f.rule === 'unknown-spectrum'), '`spectrum: on` is reported once, as retired');
    const fixed = applyAllFixes(src, vocab);
    assert.equal(fixed, [
      '---', 'palette: indaco', 'spectrum: rainbow left # brand', 'card-spectrum: rainbow top',
      // Fix all also writes the old comment as a `@meta` record (`legacy-directive-comment`, last, after the class fix).
      'trim-spectrum: mono', '---', '', '<!-- @meta{layout=cards-grid, class=spectrum-top no-card-spectrum trim-spectrum-rainbow} -->', '', '## H.', '',
    ].join('\n'));
    assert.deepEqual(lintText(fixed, { vocab }).filter((x) => /spectrum|unknown-class/.test(x.rule)), [], 'no spectrum finding is left');
  });

  test('the retired-spectrum fix keeps the look: an edge-off stays off, a typo stays for the author, a comment survives', () => {
    const { applyAllFixes } = require('../../../lib/authoring/lint-core');
    const deck = (...lines) => ['---', 'palette: indaco', ...lines, '---', '', '## H.', ''].join('\n');
    // `spectrum-edge: off` dropped the stripe; keeping `spectrum: solid` would turn it back on.
    assert.equal(applyAllFixes(deck('spectrum: solid', 'spectrum-edge: off'), vocab), deck('spectrum: off'));
    // The old card `auto` and trim `on` copied the slide edge; nothing copies it now, so the fix writes the style the
    // deck was showing, read before the edge-off turns it off: the cards and the trim stay solid.
    assert.equal(
      applyAllFixes(deck('spectrum: solid', 'spectrum-edge: off', 'spectrum-card: auto', 'spectrum-trim: on'), vocab),
      deck('spectrum: off', 'card-spectrum: solid', 'trim-spectrum: solid'),
    );
    // With no style on the deck, the copied style was the rainbow; `restrained` was the single-hue ramp, `mono`.
    assert.equal(applyAllFixes(deck('spectrum-card: auto', 'spectrum-trim: restrained'), vocab), deck('card-spectrum: rainbow', 'trim-spectrum: mono'));
    // A preset's style counts as what the deck was showing: Brand's slide edge is solid, so its cards and trim stay solid.
    assert.equal(
      applyAllFixes(deck('theme: brand', 'spectrum: left', 'spectrum-card: auto', 'spectrum-trim: on'), vocab),
      deck('theme: brand', 'spectrum: left', 'card-spectrum: solid', 'trim-spectrum: solid'),
    );
    // A word the old key never had is not deleted silently.
    assert.equal(applyAllFixes(deck('spectrum-edge: sideways'), vocab), deck('spectrum-edge: sideways'));
    assert.match(lintText(deck('spectrum-edge: sideways'), { vocab }).find((f) => f.rule === 'retired-spectrum-key').fix, /never a `spectrum-edge:` value/);
    // An old line's comment moves onto the new line.
    assert.equal(applyAllFixes(deck('spectrum-edge: left # move it'), vocab), deck('spectrum: left # move it'));
    // Every retired spectrum class is an error, the old switch spellings included.
    const classes = lintText(deck('class: spectrum-edge-off spectrum-trim no-spectrum-edge'), { vocab }).filter((f) => f.rule === 'unknown-class');
    assert.deepEqual(classes.map((f) => f.severity), ['error', 'error', 'error']);
  });

  test('a retired key whose word was the default migrates to nothing; a word the new key already has wins', () => {
    const { applyAllFixes } = require('../../../lib/authoring/lint-core');
    const deck = (...lines) => ['---', ...lines, '---', '', '## H.', ''].join('\n');
    assert.equal(applyAllFixes(deck('palette: indaco', 'spectrum-edge: top', 'spectrum-trim: off'), vocab), deck('palette: indaco'));
    assert.equal(applyAllFixes(deck('spectrum: duo right', 'spectrum-edge: left'), vocab), deck('spectrum: duo right'));
    assert.equal(applyAllFixes(deck('spectrum-edge: off'), vocab), deck('spectrum: off'));
    assert.equal(applyAllFixes(deck('spectrum-trim: on'), vocab), deck('trim-spectrum: rainbow'));
    assert.equal(applyAllFixes(deck('class: spectrum-edge-left'), vocab), deck('class: spectrum-left'));
  });

  test('warns on an unrecognized `heading-rule:` value; accepts auto/full/short/accent/none', () => {
    const bad = lintText('---\npalette: indaco\nheading-rule: fulll\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'unknown-heading-rule');
    assert.ok(bad, 'unknown rule should warn');
    assert.equal(bad.classToken, 'fulll');
    for (const v of ['auto', 'full', 'short', 'accent', 'none']) {
      const src = `---\npalette: indaco\nheading-rule: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-heading-rule').length, 0, v);
    }
  });

  test('warns on an unrecognized `eyebrow:` value; accepts plain/dot/bar/arrow/underline', () => {
    const bad = lintText('---\npalette: indaco\neyebrow: dott\n---\n\n## H.\n', { vocab }).find((x) => x.rule === 'unknown-eyebrow');
    assert.ok(bad, 'unknown eyebrow should warn');
    assert.equal(bad.classToken, 'dott');
    for (const v of ['plain', 'dot', 'stroke', 'arrow', 'underline']) {
      const src = `---\npalette: indaco\neyebrow: ${v}\n---\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-eyebrow').length, 0, v);
    }
  });

  test('per-slide accent tokens (spectrum-*, card-spectrum-*, trim-spectrum-*, rule-*, eyebrow-*) are known classes', () => {
    for (const t of ['spectrum-duo', 'spectrum-left', 'no-spectrum', 'with-spectrum', 'spectrum-thick', 'spectrum-hairline', 'spectrum-regular', 'spectrum-top', 'no-heading-rule', 'with-heading-rule', 'with-card-spectrum', 'card-spectrum-thick', 'card-spectrum-solid', 'no-card-spectrum', 'card-spectrum-top', 'trim-spectrum-rainbow', 'trim-spectrum-mono', 'trim-spectrum-quiet', 'heading-rule-short', 'eyebrow-dot']) {
      const src = `---\npalette: indaco\n---\n\n<!-- @meta{class=${t}} -->\n\n## H.\n`;
      assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-class').length, 0, t);
    }
  });

  test('every retired switch spelling is flagged with an autofix to its no-X / with-X name', () => {
    const { RETIRED_SWITCHES } = require('../../../lib/authoring/switches-retired.mjs');
    for (const [from, to] of Object.entries(RETIRED_SWITCHES)) {
      const hits = lintText(`---\npalette: indaco\n---\n\n<!-- @meta{class=content ${from}} -->\n\n## H.\n`, { vocab })
        .filter((x) => x.rule === 'unknown-class' && x.classToken === from);
      assert.equal(hits.length, 1, `${from} on a slide is not flagged`);
      assert.deepEqual(hits[0].replace, { from, to }, `${from} has no autofix to ${to}`);
      const deck = lintText(`---\npalette: indaco\nclass: ${from}\n---\n\n## H.\n`, { vocab })
        .filter((x) => (x.message || '').includes(from));
      assert.ok(deck.length >= 1, `${from} in the deck class: is not flagged`);
    }
  });

  test('a body `finish:` code span is not mistaken for the front-matter key', () => {
    const src = `${FM}<!-- @meta{layout=content} -->\n\n## H.\n\n\`finish: bogus\` is just prose.\n`;
    assert.equal(lintText(src, { vocab }).filter((x) => x.rule === 'unknown-finish').length, 0);
  });

  test('reports the old `backdrop:` key, even as a map, under the key-renamed rule', () => { // rename-vocabulary: keep
    // The old key's strength and mask moved onto `finish:`. Its map form (a pre-1.0 shape) holds no word to move, so it is
    // reported with no fix: one finding for the block, never one per child.
    const bad = lintText('---\npalette: indaco\nfinish: atrium\nbackdrop:\n  strength: 0.4\n  clearance: on\n---\n\n## H.\n', { vocab }); // rename-vocabulary: keep
    const renamed = bad.filter((x) => x.rule === 'key-renamed');
    assert.equal(renamed.length, 1, 'exactly one finding for the block');
    assert.equal(renamed[0].classToken, 'backdrop'); // rename-vocabulary: keep
    assert.notEqual(renamed[0].autofixable, true);
    // a `backdrop:` NESTED under finish-override: is the supported form → no finding
    const ok = lintText('---\npalette: indaco\nfinish: atrium\nfinish-override:\n  backdrop:\n    strength: 0.4\n---\n\n## H.\n', { vocab }); // rename-vocabulary: keep
    assert.equal(ok.filter((x) => x.rule === 'key-renamed' || /backdrop/.test(x.rule)).length, 0);
  });

  test('warns about `form: off`, the one retired `form:` value that changes the render', () => {
    // Retired 2026-09-20: Form is the composition model and cannot be disabled. Only `off`
    // (and its YAML spellings) suppressed chrome, so only it moves an existing deck.
    for (const v of ['off', 'false', 'no']) {
      const found = lintText(`---\npalette: indaco\nform: ${v}\n---\n\n## H.\n`, { vocab })
        .filter((x) => x.rule === 'retired-form-key');
      assert.equal(found.length, 1, `exactly one migration warning for form: ${v}`);
      assert.equal(found[0].classToken, 'form');
      assert.equal(found[0].severity, 'warning', 'coach, never block — the deck still renders');
    }
    // Every other value was already a no-op, so its line is inert and not reported (2026-10-06).
    for (const v of ['minimal', 'standard', 'on']) {
      assert.equal(lintText(`---\npalette: indaco\nform: ${v}\n---\n\n## H.\n`, { vocab })
        .filter((x) => x.rule === 'retired-form-key').length, 0, `form: ${v} is inert`);
    }
    const off = lintText('---\npalette: indaco\nform: off\n---\n\n## H.\n', { vocab })
      .find((x) => x.rule === 'retired-form-key');
    assert.match(off.message, /title band and progress bar/);
    // A deck with no `form:` key earns nothing.
    assert.equal(
      lintText('---\npalette: indaco\n---\n\n## H.\n', { vocab }).filter((x) => x.rule === 'retired-form-key').length,
      0, 'a clean deck is not nagged');
  });

  // The RENDER path repeats a retired Form shape on stderr only when the deck
  // actually moved, and it decides that from this flag rather than by matching the
  // message prose (lattice.js). An inert value marked shape-changing would
  // nag a deck that renders identically; a shape-changing one marked inert would let
  // a breaking change through in silence. Both directions are pinned.
  test('`shapeChange` marks exactly the retired Form shapes that move a deck', () => {
    const keyOf = (v) => lintText(`---\npalette: indaco\nform: ${v}\n---\n\n## H.\n`, { vocab })
      .find((x) => x.rule === 'retired-form-key');
    assert.equal(keyOf('off').shapeChange, true, '`form: off` suppressed chrome — the deck moves');

    const tokens = (src) => lintText(src, { vocab }).filter((x) => x.rule === 'retired-form-token');
    // Deck-wide: `no-form` propagated to every slide, so the whole deck moves.
    const deckWide = tokens('---\npalette: indaco\nclass: no-form\n---\n\n## H.\n');
    assert.equal(deckWide.length, 1);
    assert.equal(deckWide[0].shapeChange, true);
    assert.equal(tokens('---\npalette: indaco\nclass: form\n---\n\n## H.\n').length, 0,
      'a deck-wide `form` token was always redundant, so it is not reported');

    // Per slide.
    const perSlide = tokens('---\npalette: indaco\n---\n\n# T\n\n---\n\n<!-- @meta{layout=content, class=no-form} -->\n\n## H.\n');
    assert.equal(perSlide.length, 1);
    assert.equal(perSlide[0].shapeChange, true);
    assert.equal(
      tokens('---\npalette: indaco\n---\n\n# T\n\n---\n\n<!-- @meta{layout=content, class=form} -->\n\n## H.\n').length,
      0, 'a per-slide `form` token was always redundant, so it is not reported');
  });

  test('warns that a per-slide `no-form` token is retired; a bare `form` is inert', () => {
    // `no-form` no longer opts a slide out and `form` no longer opts one in. A slide
    // that carries no chrome does so because its FRAME is sovereign, which is a
    // property of the component, not something a token selects.
    const out = lintText('---\npalette: indaco\n---\n\n<!-- @meta{layout=content, class=no-form} -->\n\n## H.\n', { vocab })
      .filter((x) => x.rule === 'retired-form-token');
    assert.equal(out.length, 1);
    assert.equal(out[0].classToken, 'no-form');
    assert.equal(out[0].severity, 'warning');
    assert.match(out[0].fix, /a layout like/);
    // The bare `form` token never changed the render, so it is not reported (2026-10-06).
    const optIn = lintText('---\npalette: indaco\n---\n\n<!-- @meta{layout=content, class=form} -->\n\n## H.\n', { vocab })
      .filter((x) => x.rule === 'retired-form-token');
    assert.equal(optIn.length, 0);
    // A slide naming neither is untouched — and `no-progress`, the SURVIVING rail
    // control, must never be mistaken for one of them.
    assert.equal(
      lintText('---\npalette: indaco\n---\n\n<!-- @meta{layout=content, class=no-progress} -->\n\n## H.\n', { vocab })
        .filter((x) => x.rule === 'retired-form-token').length,
      0, 'no-progress is a different register and stays');
  });

  test('every migration shape is coached, and each points at the right slide', () => {
    // FOUR live shapes carried a deck out of Form on main, and the first cut of these
    // rules saw only two of them. Each arm below is one that shipped silent.

    // (a) THE SLIDE NUMBER. Every finding reported `slide: 0`, which is not cosmetic:
    // the editor anchors a diagnostic inside the chunk for that slide, so slide 0 is the
    // FRONT MATTER and every warning collapsed onto the deck's opening `---`.
    const two = lintText(
      '---\npalette: indaco\n---\n\n<!-- @meta{layout=content, class=no-form} -->\n\n## One.\n\n---\n\n<!-- @meta{layout=table, class=no-form} -->\n\n## Two.\n',
      { vocab },
    ).filter((x) => x.rule === 'retired-form-token');
    assert.deepEqual(two.map((x) => x.slide), [1, 2], 'each finding names its own slide');

    // (b) THE MULTI-LINE DIRECTIVE. Marpit accepts it across lines and the engine honors
    // it; a line-wise scan saw none of them.
    const multiline = lintText(
      '---\npalette: indaco\n---\n\n<!--\n_class: content no-form\n-->\n\n## H.\n', { vocab },
    ).filter((x) => x.rule === 'retired-form-token');
    assert.equal(multiline.length, 1, 'a directive split across lines still warns');
    assert.equal(multiline[0].classToken, 'no-form');

    // (c) THE DECK-WIDE `class:`. This opted EVERY slide out on main — the deck class
    // propagates onto each section — so it deserves the loudest message, not silence.
    const deckWide = lintText(
      '---\npalette: indaco\nclass: no-form\n---\n\n## H.\n', { vocab },
    ).filter((x) => x.rule === 'retired-form-token');
    assert.equal(deckWide.length, 1, 'a deck-wide `class: no-form` warns');
    assert.match(deckWide[0].message, /every slide now shows/);

    // (d) A TRAILING YAML COMMENT. `form: off  # legacy` read as the literal value
    // `off  # legacy`, so the one deck whose render actually changes was told the key
    // was inert. Only an unquoted `#` opens a YAML comment, so a quoted value is whole.
    const commented = lintText(
      '---\npalette: indaco\nform: off  # legacy deck\n---\n\n## H.\n', { vocab },
    ).find((x) => x.rule === 'retired-form-key');
    assert.match(commented.message, /no longer works/, 'the comment does not hide the value');
  });

  test('a token quoted inside a fence is not warned on', () => {
    // A deck DOCUMENTING this migration quotes the token to show what to delete.
    // Warning on the example is the rule failing at the deck most likely to carry it.
    const fenced = lintText(
      '---\npalette: indaco\n---\n\n## Migrating.\n\n```markdown\n<!-- @meta{layout=content, class=no-form} -->\n```\n',
      { vocab },
    ).filter((x) => x.rule === 'retired-form-token');
    assert.equal(fenced.length, 0, 'quoted material is not authored material');
  });

  test('a retired `form` token draws no spelling warning', () => {
    // `form` left UNIVERSAL_GROUPS.chrome, so the generic `unknown-class` rule started
    // firing on it — telling the author to "check the spelling" of a token that is
    // spelled perfectly and is never coming back. The token is inert, so nothing reports it.
    const all = lintText('---\npalette: indaco\n---\n\n<!-- @meta{layout=table, class=form} -->\n\n## H.\n', { vocab });
    assert.equal(all.filter((x) => x.rule === 'retired-form-token').length, 0);
    assert.equal(
      all.filter((x) => x.rule === 'unknown-class' && x.classToken === 'form').length,
      0, 'no second, misleading warning about spelling');
  });

  test('the sovereign list in the coaching is DERIVED, so it cannot drift', () => {
    // The repo has drifted this list twice while carrying its own warning not to write
    // it by hand. An omitted Frame here is an answer the author is told does not exist —
    // `topic` was missing, which is exactly the Frame someone wanting an in-section
    // anchor with no chrome would reach for.
    const catalog = require('../../../lib/forms/cell/masthead/stage-catalog.generated.js');
    const sovereign = Object.keys(catalog).filter((k) => catalog[k] === 'sovereign');
    const found = lintText('---\npalette: indaco\n---\n\n<!-- @meta{layout=content, class=no-form} -->\n\n## H.\n', { vocab })
      .find((x) => x.rule === 'retired-form-token');
    for (const id of sovereign) {
      assert.match(found.fix, new RegExp(`\\\`${id}\\\``), `the coaching names \`${id}\``);
    }
  });


  test('the stress-slide marker is the SPECIMEN opt-out — quiet at every band', () => {
    // `<!-- @meta{stress-slide} -->` means "this slide EXISTS to show the upper limit". It has
    // always suppressed capacity-crowd; since 2026-07-29 it also makes the SPLITTER leave
    // the slide whole (lib/core/auto-split.js), because paginating a specimen paginates it
    // out of showing the thing it exists to show.
    // checklist's crowd band is (8, 9]: nine items crowd without passing `hard`.
    const crowd = (marker) => `---\nmarp: true\npalette: indaco\n---\n\n<!-- @meta{layout=checklist} -->\n${marker}\n\n## H.\n\n${Array.from({ length: 9 }, (_, i) => `- [x] Item ${i}`).join('\n')}\n`;
    assert.equal(lintText(crowd('<!-- @meta{stress-slide} -->'), { vocab }).filter((x) => x.rule === 'capacity-crowd').length, 0, 'marker holds the crowd suggestion');
    assert.equal(lintText(crowd(''), { vocab }).filter((x) => x.rule === 'capacity-crowd').length, 1, 'no marker, crowd speaks as before');
    // Past hard, an ordinary slide at the landscape authoring box gets the overflow warning
    // (at a presentation @size the engine splits it, and nothing is said)…
    const over = (marker, size = '') => `---\nmarp: true\npalette: indaco\n${size}---\n\n<!-- @meta{layout=q-and-a} -->\n${marker}\n\n## H.\n\n${Array.from({ length: 8 }, (_, i) => `- Q${i}?\n  - A${i}.`).join('\n')}\n`;
    assert.equal(lintText(over(''), { vocab }).filter((x) => x.rule === 'capacity-overflow').length, 1, 'the budget speaks where nothing will be split');
    // …but a SPECIMEN is not, in either box: it overflows on purpose, so the warning is
    // noise its author has already answered.
    for (const size of ['size: portrait\n', '']) {
      const out = lintText(over('<!-- @meta{stress-slide} -->', size), { vocab });
      assert.equal(out.filter((x) => x.rule.startsWith('capacity-')).length, 0,
        'and is never warned about the overflow it exists to demonstrate');
    }
  });

  test('narrationText strips front matter, fenced + inline code, keeps prose', () => {
    const src = '---\npalette: indaco\n---\n\n# Head\n\nWe track XYZ.\n\n```\nconst API = "HTTP";\n```\n\nUse `JSON` inline.\n';
    const out = narrationText(src);
    assert.match(out, /We track XYZ\./);
    assert.doesNotMatch(out, /palette: indaco/); // front matter gone
    assert.doesNotMatch(out, /HTTP|const API/); // fenced code gone
    assert.doesNotMatch(out, /JSON/); // inline code gone
  });

  test('the discovery pass emits a non-blocking narration-acronyms suggestion (§16)', async () => {
    // A deck with an UNREGISTERED, lexicon-unknown all-caps token (XYZ) → advisory hint;
    // a registered term (ROI here) and a lexicon term (GTM) are NOT flagged.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-disc-'));
    const file = path.join(dir, 'deck.md');
    fs.writeFileSync(file, '---\npalette: indaco\nterms:\n  ROI: return on investment\n---\n\n# Plan\n\nWe track ROI, GTM, and XYZ.\n');
    const chunks = [];
    const orig = process.stdout.write.bind(process.stdout);
    process.stdout.write = (s) => { chunks.push(String(s)); return true; };
    let code;
    try {
      code = await main(['--json', file]);
    } finally {
      process.stdout.write = orig;
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(code, 0, 'advisory suggestions never fail the exit code');
    const out = JSON.parse(chunks.join(''));
    const hint = out.reviewFindings.find((s) => s.rule === 'narration-acronyms');
    assert.ok(hint, `expected a narration-acronyms suggestion, got ${JSON.stringify(out.reviewFindings)}`);
    assert.match(hint.message, /XYZ/);
    assert.doesNotMatch(hint.message, /\bROI\b|\bGTM\b/); // registered + lexicon-known are not flagged
    assert.match(hint.fix, /terms:/); // the coach teaches the one map
  });

  test('an acronym with two meanings is named with its meanings, and a plural reports its singular', async () => {
    // AP has several readings across the exemplar segments, so the dictionary never expands it; the
    // suggestion lists them so the author picks one. IRBs is reported as IRB, the key one entry covers.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-disc3-'));
    const file = path.join(dir, 'deck.md');
    fs.writeFileSync(file, '---\npalette: indaco\nterms:\n  CS: { expansion: customer success }\n---\n\n# Plan\n\nAP and CS met the IRBs.\n');
    const chunks = [];
    const orig = process.stdout.write.bind(process.stdout);
    process.stdout.write = (s) => { chunks.push(String(s)); return true; };
    try { await main(['--json', file]); } finally { process.stdout.write = orig; fs.rmSync(dir, { recursive: true, force: true }); }
    const out = JSON.parse(chunks.join(''));
    const ambiguous = out.reviewFindings.filter((s) => s.rule === 'narration-acronym-ambiguous');
    assert.deepEqual(ambiguous.map((s) => s.message.match(/`(\w+)`/)[1]), ['AP'], 'a registered CS is settled');
    assert.match(ambiguous[0].message, /accounts payable; Advanced Placement/);
    assert.match(ambiguous[0].fix, /AP: \{ expansion: accounts payable \}/);
    const generic = out.reviewFindings.find((s) => s.rule === 'narration-acronyms');
    assert.match(generic.message, /\bIRB\b/);
    assert.doesNotMatch(generic.message, /IRBs|\bAP\b/);
  });

  test('the discovery pass skips format/web initialisms that read fine letter-by-letter', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-disc2-'));
    const file = path.join(dir, 'deck.md');
    // PDF/HTML/VTT read fine as letters; ACME is a deck-specific token worth surfacing.
    fs.writeFileSync(file, '---\npalette: indaco\n---\n\n# Export\n\nWe ship PDF, HTML, and VTT for ACME.\n');
    const chunks = [];
    const orig = process.stdout.write.bind(process.stdout);
    process.stdout.write = (s) => { chunks.push(String(s)); return true; };
    try { await main(['--json', file]); } finally { process.stdout.write = orig; fs.rmSync(dir, { recursive: true, force: true }); }
    const out = JSON.parse(chunks.join(''));
    const hint = out.reviewFindings.find((s) => s.rule === 'narration-acronyms');
    assert.ok(hint, 'ACME should still surface');
    assert.match(hint.message, /ACME/);
    assert.doesNotMatch(hint.message, /PDF|HTML|VTT/); // format initialisms skipped
  });

  // LINE ENDINGS AT THE CLI'S FILE READ. A deck on disk is author input and may be CRLF. Before
  // this, `lint-deck` read it raw and gave a Windows author DIFFERENT advice for identical
  // content — measured on examples/a11y.md, where CRLF silently dropped a verbose-eyebrow finding
  // and lone CR invented a title-incomplete one. This asserts through `main()`, the real CLI
  // entry, on genuinely raw fixtures, so it fails if the normalization is removed.
  test('a deck lints identically as LF, CRLF and lone CR — the CLI normalizes at the read', async () => {
    const LF = `${FM}<!-- @meta{layout=cards-grid} -->\n\n## H.\n\n- **First.** body on same line.\n`;
    const run = async (src, tag) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `lint-eol-${tag}-`));
      const file = path.join(dir, 'deck.md');
      fs.writeFileSync(file, src);
      const chunks = [];
      const orig = process.stdout.write.bind(process.stdout);
      process.stdout.write = (s) => { chunks.push(String(s)); return true; };
      try { await main(['--json', file]); } finally { process.stdout.write = orig; fs.rmSync(dir, { recursive: true, force: true }); }
      const out = JSON.parse(chunks.join(''));
      // Compare the FINDINGS, not the whole payload — the payload carries the temp path.
      return JSON.stringify([...(out.findings ?? []), ...(out.reviewFindings ?? [])].map((f) => [f.rule, f.severity, f.message]));
    };
    const lf = await run(LF, 'lf');
    assert.equal(await run(LF.replace(/\n/g, '\r\n'), 'crlf'), lf, 'a CRLF deck must lint identically to the same deck as LF');
    assert.equal(await run(LF.replace(/\n/g, '\r'), 'cr'), lf, 'a lone-CR deck must lint identically too');
    assert.match(lf, /card-style-inline-title/, 'the fixture must actually produce a finding, or this asserts nothing');
  });

  // THE HUMAN REPORT CHANNEL, not the `--json` one. `classToken` is the component token a
  // finding is ABOUT, and three shipped rules legitimately carry none: `focus-spec`,
  // `focus-style` and `focus-steps` judge a `_focus` DIRECTIVE, which belongs to the slide
  // rather than to any one component. The CLI interpolated the field unconditionally, so a
  // malformed `_focus` printed `⚠ … · focus-spec [undefined]` at the author — a defect that
  // was reachable from a real deck, not a hypothetical about some future rule.
  //
  // Both arms run through `main()` and read its REAL stderr, because the bug lived in the
  // format string and nowhere else: a test that re-derived the line from a finding object
  // would assert on a stand-in and pass over the broken CLI.
  test('the CLI report omits the token bracket for a finding that carries no classToken', async () => {
    const run = async (src, tag) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `lint-token-${tag}-`));
      const file = path.join(dir, 'deck.md');
      fs.writeFileSync(file, src);
      const chunks = [];
      const orig = process.stderr.write.bind(process.stderr);
      process.stderr.write = (s) => { chunks.push(String(s)); return true; };
      try { await main([file]); } finally { process.stderr.write = orig; fs.rmSync(dir, { recursive: true, force: true }); }
      return chunks.join('');
    };

    // A malformed `_focus` axis — a `focus-spec` warning, and the rule sets no classToken.
    const noToken = await run(`${FM}<!-- @meta{layout=kpi} -->\n<!-- @meta{focus=rowe 4} -->\n\n## H.\n\n- Metric\n  - 42\n`, 'none');
    assert.match(noToken, /· focus-spec\n/, `expected a bare rule name, got:\n${noToken}`);
    assert.doesNotMatch(noToken, /\[undefined\]/, 'the CLI must never print a literal [undefined] at an author');
    assert.doesNotMatch(noToken, /focus-spec \[\]/, 'an empty bracket is a different claim from no bracket');

    // A finding that DOES carry one still prints it, in the same place, unchanged.
    const withToken = await run(`${FM}<!-- @meta{layout=cards-grid} -->\n\n## H.\n\n- **First.** body on same line.\n`, 'some');
    assert.match(withToken, /· card-style-inline-title \[cards-grid\]\n/, `expected the token bracket, got:\n${withToken}`);
  });

  test('every committed deck is completely lint-clean (no errors, no warnings)', () => {
    // The deck tree is clean and the gate is --strict, so warnings count too.
    // Locks in the fixes for the baseline gallery (cards-stack inline-title),
    // gallery-jargon (image-full), and legal.gallery.md (obligation-matrix
    // pills/lanes now declared) and guards against any regression.
    //
    // The ADVISORY tier (`info` / `suggestion`) is excluded, mirroring how
    // tools/lint-deck.js routes it: those findings report something true about a
    // DELIBERATE choice, not a defect. Counting them here would make `--strict` gate
    // on an author's choices rather than on what is broken.
    //
    // The three decks on SANCTIONED_GLYPH_DECKS are exempt from `typed-shape-glyph`
    // ONLY — every other rule still applies to them. Their glyphs are the SUBJECT:
    // examples/speech-symbols.md proves the read-aloud lexicon pronounces them,
    // test/fixtures/glyph-sub-fallback-labels.md measures the very substitution
    // HARD RULE #29 exists to prevent, and examples/gantt-component-redesign.md
    // quotes the retired gantt delimiter as the wrong input. The list is READ from
    // the gate rather than repeated here, so the two cannot drift (HARD RULE #1).
    //
    // The decks on tools/lint-subject-decks.js are exempt from their ONE sanctioned rule, for the
    // same reason: the warning is their subject. Read from that list, never repeated.
    const glyphExempt = new Set(SANCTIONED_GLYPH_DECKS.map((d) => d.file));
    const offenders = [];
    for (const deck of discoverDecks()) {
      const rel = path.relative(REPO_ROOT, deck).split(path.sep).join('/');
      const findings = lintText(fs.readFileSync(deck, 'utf8'), { vocab })
        .filter((f) => f.severity !== 'info' && f.severity !== 'suggestion')
        .filter((f) => !(f.rule === 'typed-shape-glyph' && glyphExempt.has(rel)))
        .filter((f) => !isSubjectFinding(rel, f.rule));
      if (findings.length) {
        offenders.push(`${deck}: ${findings.map((f) => `${f.severity}:${f.rule}[${f.classToken}]@${f.slide}`).join(', ')}`);
      }
    }
    assert.deepEqual(offenders, [], offenders.join('\n'));
  });

  test('every sanctioned subject deck still carries its sanctioned warning (no stale entry)', () => {
    for (const { file, rule } of SANCTIONED_SUBJECT_DECKS) {
      const fired = lintText(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'), { vocab }).some((f) => f.rule === rule);
      assert.ok(fired, `tools/lint-subject-decks.js sanctions ${rule} on ${file}, which no longer fires it: delete the entry`);
    }
  });
});
