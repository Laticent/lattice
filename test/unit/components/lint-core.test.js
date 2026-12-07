/**
 * Unit: lib/authoring/lint-core.js — the pure, browser-safe lint engine.
 *
 * lint-core is the SINGLE SOURCE shared by the Node CLI (via lib/authoring/
 * lint.js), lib/components/index.js's validate(), and the Drawing Board's
 * in-browser Coach panel. lint-deck.test.js covers it indirectly through
 * the Node binding; this exercises the pure API directly (lintTextWith with a
 * hand-built vocab, the detector helpers, isKnownModifier) so the contract the
 * browser depends on is locked independently of the manifests.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../../lib/authoring/lint-core');
const { scanWork, charReads } = require('../../helpers/work-count');
const { assertLinearRegexes } = require('../../helpers/regex-trace');

const { splitTopLevel } = require('../../../lib/authoring/slide-split');
const { EXCLUDE_MIRRORS_SHELL } = require('../../helpers/generated-mirrors.js');
const FM = '---\nmarp: true\ntheme: indaco\n---\n\n';
// A fixed, manifest-independent vocab — every component name used below so the
// unknown-class rule (rule 1) doesn't add noise to the targeted assertions.
const vocab = {
  names: new Set(['cards-grid', 'principles', 'split-panel', 'split-compare', 'kpi', 'gantt']),
  modifiers: new Set(['dark', 'compact', 'pullquote', 'metric']),
};
const ruleFor = (src, rule) => core.lintTextWith(src, vocab).find((f) => f.rule === rule);

describe('lint-core: detector helpers', () => {
  test('findInlineTitleBodyLine catches "- **Title.** body", null when clean', () => {
    assert.equal(core.findInlineTitleBodyLine('- **First.** body here'), '- **First.** body here');
    assert.equal(core.findInlineTitleBodyLine('- First\n  - body here'), null);
  });
  test('findBoldOrderedStatement catches bold in an ordered item', () => {
    assert.equal(core.findBoldOrderedStatement('1. a **bold** span'), '1. a **bold** span');
    assert.equal(core.findBoldOrderedStatement('1. a plain statement'), null);
  });
  test('findSplitBodylessItem catches a top-level item with no nested body', () => {
    assert.equal(core.findSplitBodylessItem('- Title. body'), '- Title. body');
    assert.equal(core.findSplitBodylessItem('- Title\n  - body'), null);
  });
  test('findOrderedInlineTitleBodyLine catches "1. **Title.** body", null when clean', () => {
    assert.equal(core.findOrderedInlineTitleBodyLine('1. **Claim.** body here'), '1. **Claim.** body here');
    assert.equal(core.findOrderedInlineTitleBodyLine('1. Claim\n   - body here'), null);
    assert.equal(core.findOrderedInlineTitleBodyLine('1. 94%'), null); // bare number, no trailing body
  });
});

describe('lint-core: isKnownModifier', () => {
  test('set membership is known; prefix families and gibberish are not', () => {
    assert.equal(core.isKnownModifier('dark', vocab), true);
    // The prefix families closed in W5 (2026-11-19 audit): a word is known through the vocabulary,
    // so a bare vocab without `tint-corner` or `mark-orbit` no longer waves them through on a prefix.
    assert.equal(core.isKnownModifier('tint-corner', vocab), false);
    assert.equal(core.isKnownModifier('mark-orbit', vocab), false);
    assert.equal(core.isKnownModifier('finish-atrium', vocab), true); // saved finish names stay open
    assert.equal(core.isKnownModifier('wobble', vocab), false);
  });
});

describe('lint-core: message accuracy (2026-10-06 checker findings)', () => {
  const { lintText } = require('../../../lib/authoring/lint');
  const one = (src, rule) => lintText(src).find((f) => f.rule === rule);

  test('label-set-unbound names the components that have a key as one sentence', () => {
    const f = one('---\ntheme: indaco\n---\n\n<!-- @meta{layout=content} -->\n\n## U\n\n`[{[x], Met}]`\n', 'label-set-unbound');
    assert.ok(f);
    assert.match(f.fix, /^Delete it\. (No component has a key\.|Only \S+ has a key\.|Only .+ and \S+ have a key\.)$/);
    assert.doesNotMatch(f.fix, /those are|that is|no component does/);
  });

  test('spark-literal keeps the instruction after the diagnosis', () => {
    const src = (span) => `---\ntheme: indaco\n---\n\n## H\n\nA \`${span}\` here.\n`;
    assert.match(one(src('~{1,200}'), 'spark-literal').fix, /No units, commas or currency signs/);
    assert.match(one(src('~{5}'), 'spark-literal').fix, /Write a series of two or more/);
  });

  test('an unknown class or pane modifier is not claimed to do nothing — deck CSS may style it', () => {
    const cls = one('---\ntheme: indaco\n---\n\n<!-- @meta{layout=content, class=heroic} -->\n\n## H\n', 'unknown-class');
    assert.ok(cls);
    assert.doesNotMatch(cls.message, /does nothing/);
    const pane = lintText('<!-- @meta{layout=columns} -->\n\n## T\n\n<!-- @meta{pane=list zzz} -->\n### A\n\n- a\n\n<!-- @meta{pane=content} -->\n### B\n\ny\n')
      .find((f) => f.rule === 'pane-layout' && /modifier/.test(f.message));
    assert.ok(pane);
    assert.doesNotMatch(pane.message, /does nothing/);
  });

  test('unterminated-comment scopes the leak to exports that carry the deck source', () => {
    const f = one('---\ntheme: indaco\n---\n\n## H\n\n<!-- open\n', 'unterminated-comment');
    assert.match(f.message, /export that includes the deck's source/);
  });
});

describe('lint-core: unknown-split names the real fallback', () => {
  // followups.d/2327-p3: the message used to say an unknown value fell back to `rule`;
  // resolve-split.js resolves it to DEFAULT_SPLIT (`headings`). Pinned to the kernel.
  test('a mistyped `split:` is told the deck uses the default, from resolve-split.js', () => {
    const { SPLIT_NAMES, DEFAULT_SPLIT, resolveSplitMode } = require('../../../lib/core/resolve-split');
    const src = '---\nmarp: true\nsplit: rules\n---\n\n## H\n';
    const f = core.lintTextWith(src, { ...vocab, splitNames: [...SPLIT_NAMES] }).find((x) => x.rule === 'unknown-split');
    assert.ok(f);
    assert.match(f.message, new RegExp(`uses \`${DEFAULT_SPLIT}\``));
    assert.equal(resolveSplitMode(src), DEFAULT_SPLIT, 'the deck really does resolve to it');
  });
});

describe('lint-core: unknown-debug-facet', () => {
  const facetTokens = (src) =>
    core.lintTextWith(src, vocab).filter((f) => f.rule === 'unknown-debug-facet').map((f) => f.classToken);

  test('the canonical vocabulary — off / on-hover / on-always / verbose — is clean', () => {
    for (const v of ['off', 'on-hover', 'on-always', 'on-hover verbose', 'on-always verbose']) {
      assert.deepEqual(facetTokens(`---\ndebug: ${v}\n---\n\n# A\n`), [], `\`debug: ${v}\` should be clean`);
    }
  });

  test('bare `on`, dropped aliases, and typos warn (one finding per bad token)', () => {
    assert.deepEqual(facetTokens('---\ndebug: on\n---\n\n# A\n'), ['on']);
    assert.deepEqual(facetTokens('---\ndebug: sixe\n---\n\n# A\n'), ['sixe']);
    assert.deepEqual(facetTokens('---\ndebug: identity size\n---\n\n# A\n'), ['identity', 'size']);
    // No aliases: the old synonyms now warn (steering authors to the one true name).
    assert.deepEqual(facetTokens('---\ndebug: hover\n---\n\n# A\n'), ['hover']);
    assert.deepEqual(facetTokens('---\ndebug: on-hover full\n---\n\n# A\n'), ['full']);
  });

  test('a per-slide `<!-- @meta{debug="…"} -->` typo warns too', () => {
    assert.deepEqual(facetTokens('# A\n\n<!-- @meta{debug=bogus} -->\n'), ['bogus']);
  });
});

describe('lint-core: the capacity budget speaks, and autosplit is retired', () => {
  const capVocab = {
    names: new Set(['checklist']),
    modifiers: new Set(),
    capacity: { checklist: { axis: 'item', sweet: 6, soft: 8, hard: 9 } },
  };
  const overflowDeck = (fmExtra = '') =>
    `---\nmarp: true\ntheme: indaco\n${fmExtra}---\n\n<!-- @meta{layout=checklist} -->\n\n## H\n\n` +
    `${Array.from({ length: 14 }, (_, i) => `- [ ] item ${i + 1}`).join('\n')}\n`;

  // WHICH terminal an over-`hard` slide gets is a question about the BOX, because the SPLIT
  // move is gated on the box (lattice.js `AUTOSPLIT_APPLIES`): square · tall · strip
  // paginate, `wide` does not — 16:9 is the box a deck is AUTHORED in, and the engine does not
  // re-cut a slide its author composed. So the linter forks the same way, and each half must
  // describe the terminal that actually happens.
  test('at a LANDSCAPE @size there is no split move — a 14-item checklist warns about overflow', () => {
    for (const fmExtra of ['', 'size: 16:9\n', 'size: 4K\n']) {
      const out = core.lintTextWith(overflowDeck(fmExtra), capVocab);
      const f = out.find((x) => x.rule === 'capacity-overflow');
      assert.ok(f, `expected capacity-overflow for ${JSON.stringify(fmExtra) || 'the default @size'}`);
      assert.equal(f.severity, 'warning', 'the author has to act — this is not advisory');
      assert.match(f.message, /Landscape slides don't split/, 'and it says why nothing will be split for them');
      assert.match(f.message, /may be cut off/, 'and names the consequence without predicting fit from a count');
      assert.doesNotMatch(f.message, /expect it to overflow|will overflow/,
        'a COUNT may not predict FIT — that is the error this whole change removed from the splitter');
    }
  });

  // `hd` and `4K` are the SAME box — cqi is width-relative, so a 3840×2160 render is a
  // 1920×1080 render at 2×, identical layout and identical fit. Both are `wide`, so both take
  // the overflow branch above; the loop asserts it rather than leaving it to be assumed.

  // At a PORTRAIT @size the engine divides the slide into a run. That is the engine working
  // as designed, so `capacity-autosplit` (which described it) was deleted on 2026-10-06.
  test('at a PORTRAIT @size an over-full slide splits, and nothing is reported', () => {
    const out = core.lintTextWith(overflowDeck('size: portrait\n'), capVocab);
    assert.equal(out.find((x) => /^capacity-/.test(x.rule)), undefined);
  });

  // A retired directive is FLAGGED, not ignored. Silence would read as "this still
  // works", and a deck carrying `autosplit: off` would look opted-out while the engine
  // paginated it anyway — which is why `off` is the error where the engine splits, and `on`
  // (or `off` at a landscape size, where nothing splits) is only a suggestion.
  test('autosplit: off is an ERROR where the engine splits; a suggestion at a landscape size', () => {
    // The MESSAGE is family-aware, because "this deck paginates anyway" is only true where the
    // split move runs. It shipped once asserting it unconditionally, which was false at the
    // DEFAULT @size — the lie-to-the-author defect inside the rule that exists to prevent it.
    const f = core.lintTextWith(overflowDeck('size: portrait\nautosplit: off\n'), capVocab)
      .find((x) => x.rule === 'autosplit-retired');
    assert.ok(f, 'expected autosplit-retired');
    assert.equal(f.severity, 'error');
    assert.match(f.message, /still split into more pages/);

    const wide = core.lintTextWith(overflowDeck('autosplit: off\n'), capVocab)
      .find((x) => x.rule === 'autosplit-retired');
    assert.equal(wide.severity, 'suggestion', 'nothing splits at a landscape size, so the line is only stale');
    assert.doesNotMatch(wide.message, /still split|split automatically/,
      'at a landscape @size nothing splits, so the message must not claim it does');
    assert.match(wide.message, /no longer does anything/);
    assert.match(f.fix, /stress-slide/, 'points at the per-slide replacement');
  });

  test('autosplit: on is a SUGGESTION — it asks for what already happens', () => {
    const f = core.lintTextWith(overflowDeck('autosplit: on\n'), capVocab)
      .find((x) => x.rule === 'autosplit-retired');
    assert.ok(f);
    assert.equal(f.severity, 'suggestion');
  });

  test('a deck that never mentions the directive is not flagged', () => {
    assert.equal(
      core.lintTextWith(overflowDeck('size: portrait\n'), capVocab).find((x) => x.rule === 'autosplit-retired'),
      undefined,
    );
  });
});

// The note keys retired on 2026-11-20 (engineering/decisions/2026-11-20-four-notes.md): `say:`, `caption:`,
// `describe:`, `reader:`, the Studio's `note:` and the front-matter `say:` / `captions:` maps. An ERROR: the engine
// reads none of them, so the line reaches nothing. `note:` alone is a WARNING, because it is how an author opens a
// comment to themselves.
describe('lint-core: note-key-retired', () => {
  const vocab = { names: new Set(), modifiers: new Set(), capacity: {} };
  const retired = (src) => core.lintTextWith(src, vocab).filter((x) => x.rule === 'note-key-retired');

  test('each retired comment key is an error that names its note, on the right slide', () => {
    const cases = [['say', '@say'], ['caption', '@say'], ['describe', '@alt'], ['reader', '@handout']];
    for (const [key, note] of cases) {
      const f = retired(`---\ntheme: indaco\n---\n\n# One\n\n---\n\n# Two\n\n<!-- ${key}: The old line. -->\n`);
      assert.equal(f.length, 1, key);
      assert.equal(f[0].severity, 'error', key);
      assert.equal(f[0].slide, 2, key);
      assert.equal(f[0].classToken, key, key);
      assert.ok(f[0].fix.includes(`<!-- ${note}{…} -->`), `${key}: ${f[0].fix}`);
      assert.match(f[0].fix, /lattice migrate notes/);
    }
  });

  test('the Studio’s `note:` is only a WARNING: it is also how an author opens a comment to themselves', () => {
    const f = retired('# One\n\n<!-- note: check the figure -->\n');
    assert.equal(f.length, 1);
    assert.equal(f[0].severity, 'warning');
    assert.match(f[0].fix, /<!-- @note\{…\} -->/);
  });

  test('a front-matter say: or captions: map is an error that names @say', () => {
    for (const key of ['say', 'captions']) {
      const f = retired(`---\ntheme: indaco\n${key}:\n  1: The old map.\n---\n\n# One\n`);
      assert.equal(f.length, 1, key);
      assert.equal(f[0].severity, 'error', key);
      assert.equal(f[0].classToken, key, key);
      assert.match(f[0].fix, /@say\{…\}/, key);
    }
  });

  test('the engine’s comment shapes are found, and the finding names the key line', () => {
    for (const c of ['<!--- say: a --->', '<!-- describe: a --!>', '<!--\nreader: a -->']) {
      const f = retired(`# One\n\n${c}\n`);
      assert.equal(f.length, 1, c);
      assert.match(f[0].line, /(say|describe|reader): a/, c);
    }
  });

  test('the case follows the engine as it was: describe:/caption: in any case, say:/reader:/note: lowercase only', () => {
    assert.equal(retired('# One\n\n<!-- Describe: a chart -->\n<!-- CAPTION: a line -->\n').length, 2);
    assert.deepEqual(retired('# One\n\n<!-- Say: thank the ops team -->\n<!-- Reader: hi -->\n<!-- Note: me -->\n'), []);
  });

  test('the four notes, a nested map key, and the old syntax quoted in code are all clean', () => {
    const src = [
      '---', 'theme: indaco', 'speaker:', '  say: nested, a different key', '---', '',
      '# One', '', '<!-- @say{The new line.} -->', '<!-- @note{Mine.} -->', '<!-- @alt{A chart.} -->', '<!-- @handout{Later.} -->', '',
      'Write `<!-- say: … -->` no more.', '',
      '```markdown', '<!-- describe: a fenced sample -->', '```', '',
    ].join('\n');
    assert.deepEqual(retired(src), []);
  });

  test('a retired record field is reported by the record rule, naming its note', () => {
    const f = core.lintTextWith('# One\n\n<!-- @meta{layout=cards, describe="A chart."} -->\n', vocab).filter((x) => x.classToken === 'meta-note-field');
    assert.equal(f.length, 1);
    assert.equal(f[0].severity, 'error');
    assert.match(f[0].message, /<!-- @alt\{…\} -->/);
  });
});

// A comment that almost is a note reaches nothing, and this says so.
describe('lint-core: note-malformed', () => {
  const vocab = { names: new Set(), modifiers: new Set(), capacity: {} };
  const hits = (src) => core.lintTextWith(src, vocab).filter((x) => x.rule === 'note-malformed');

  test('a capitalized name, unclosed braces and trailing text are ERRORS', () => {
    const f = hits('# One\n\n<!-- @Say{thank the ops team} -->\n\n<!-- @note{lost its brace -->\n\n<!-- @alt{A chart.} and more -->\n');
    assert.deepEqual(f.map((x) => [x.severity, x.classToken]), [['error', 'Say'], ['error', 'note'], ['error', 'alt']]);
    assert.match(f[0].fix, /@say\{…\}/);
    assert.match(f[1].message, /never close/);
    assert.match(f[2].message, /Text follows/);
  });

  test('an unknown name is only a WARNING: it may be the author’s own tag', () => {
    const f = hits('# One\n\n<!-- @speaker{Ana} -->\n');
    assert.equal(f.length, 1);
    assert.equal(f[0].severity, 'warning');
    assert.match(f[0].fix, /@note, @say, @alt, @handout/);
  });

  test('the four notes (escaped braces and arrows included), @meta records, plain comments and quoted code are clean', () => {
    assert.deepEqual(
      hits('# One\n\n<!-- @say{spoken} -->\n\n<!-- @note{a \\{ brace and --\\> arrow} -->\n\n<!-- @meta{layout=cards} -->\n\n<!-- Say this warmly. -->\n\n`<!-- @Say{quoted} -->`\n'),
      [],
    );
  });
});

describe('lint-core: lintTextWith rules', () => {
  test('returns an array and skips front matter (slide 0)', () => {
    const out = core.lintTextWith(`${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- A\n  - b\n`, vocab);
    assert.ok(Array.isArray(out));
    assert.equal(out.length, 0);
  });

  test('rule 1 — unknown class token is flagged (warning)', () => {
    const f = ruleFor(`${FM}<!-- @meta{class=cards-gridd} -->\n\n## H\n\n- A\n  - b\n`, 'unknown-class');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
    assert.equal(f.classToken, 'cards-gridd');
  });

  test('rule 1 — known name + known modifier produce no unknown-class', () => {
    assert.equal(ruleFor(`${FM}<!-- @meta{layout=cards-grid, class=dark compact} -->\n\n## H\n\n- A\n  - b\n`, 'unknown-class'), undefined);
  });

  test('rule 2 — card-style inline title+body is an error', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- **First.** inline body\n`, 'card-style-inline-title');
    assert.ok(f);
    assert.equal(f.severity, 'error');
    assert.equal(f.classToken, 'cards-grid');
  });

  test('rule 2 — card-style ORDERED inline title+body is also an error', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n1. **Claim.** inline body\n`, 'card-style-inline-title');
    assert.ok(f, 'ordered `1. **Title.** body` on a card-style layout must be flagged');
    assert.equal(f.severity, 'error');
  });

  test('rule 2 — a ledger layout is held to the nested shape too, whichever marker (W2)', () => {
    // `ledger-inline-title` demanded `1.`; the list contract makes the marker irrelevant on these
    // layouts, so the inline bold title is the card-style finding, with the marker-keeping autofix.
    for (const marker of ['-', '1.']) {
      const f = ruleFor(`${FM}<!-- @meta{layout=kpi} -->\n\n## H\n\n${marker} **Platform licensing.** $1.2M — 3-year commitment.\n`, 'card-style-inline-title');
      assert.ok(f, `\`${marker} **Title.** body\` on a ledger layout must be flagged`);
      assert.equal(f.severity, 'error');
      assert.equal(f.classToken, 'kpi');
    }
  });

  test('rule 2 — a nested ledger slide is clean with either marker, and the retired rule never fires', () => {
    for (const md of ['1. 94%\n   - label\n', '- 94%\n  - label\n']) {
      const all = core.lintTextWith(`${FM}<!-- @meta{layout=kpi} -->\n\n## H\n\n${md}`, vocab);
      assert.equal(all.some((x) => x.rule === 'card-style-inline-title' || x.rule === 'ledger-inline-title'), false, md);
    }
  });

  // The list-steps manifest skeleton taught `1. Title — body` until 2026-11-17, and every copy of
  // it rendered the whole sentence as the bold step title (2026-11-17-agent-pack.md).
  test('rule 2c — a list-steps step with its title and body on one line is a warning, and fixes', () => {
    const src = `${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n1. Freeze new integrations — two weeks before cutover.\n2. Rehearse — a full dry run.\n`;
    const f = ruleFor(src, 'list-steps-inline-body');
    assert.ok(f, '`1. Title — body` on list-steps must be flagged');
    assert.equal(f.severity, 'warning');
    assert.equal(f.autofixable, true);
    const fixed = core.applyFix(src, f);
    assert.match(fixed, /^1\. Freeze new integrations\n {3}- Two weeks before cutover\.$/m);
  });

  test('rule 2c — a `-` step reads the same (W2: either marker is a step card) and fixes to its own marker', () => {
    const src = `${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n- Freeze new integrations — two weeks before cutover.\n- Rehearse — a full dry run.\n`;
    const f = ruleFor(src, 'list-steps-inline-body');
    assert.ok(f, '`- Title — body` on list-steps must be flagged');
    assert.match(core.applyFix(src, f), /^- Freeze new integrations\n {2}- Two weeks before cutover\.$/m);
    assert.equal(ruleFor(`${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n- Freeze — the window\n  - Two weeks out.\n`, 'list-steps-inline-body'), undefined);
  });

  test('rule 2c — a tab-indented body nests (CommonMark), a CRLF source stays CRLF, and `+` / `1)` steps are read', () => {
    assert.equal(ruleFor(`${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n- Freeze — w\n\t- tab nested\n`, 'list-steps-inline-body'), undefined);
    const crlf = `${FM}<!-- @meta{layout=list-steps} -->\r\n\r\n## H\r\n\r\n1. Freeze — the window\r\n`;
    const fixed = core.applyFix(crlf, ruleFor(crlf, 'list-steps-inline-body'));
    assert.match(fixed, /1\. Freeze\r\n {3}- The window\r\n/);
    assert.ok(fixed.endsWith('1. Freeze\r\n   - The window\r\n'), 'both written lines end CRLF, as the source does');
    for (const m of ['+', '1)']) assert.ok(ruleFor(`${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n${m} Plan — scope it\n`, 'list-steps-inline-body'), m);
  });

  test('rule 2c — a step that already has a body, the timeline variant and other layouts are left alone', () => {
    assert.equal(ruleFor(`${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n1. Freeze — the window\n   - Two weeks out.\n`, 'list-steps-inline-body'), undefined);
    assert.equal(ruleFor(`${FM}<!-- @meta{layout=list-steps, class=timeline} -->\n\n## H\n\n1. Hold — wait a beat\n`, 'list-steps-inline-body'), undefined);
    assert.equal(ruleFor(`${FM}<!-- @meta{layout=list} -->\n\n## H\n\n1. Hold — wait a beat\n`, 'list-steps-inline-body'), undefined);
  });

  // examples/meta.md shipped steps written as one sentence each (PR 3351): no dash to split on, so the rule missed them,
  // and every card rendered as one bold block with no body.
  test('rule 2c — a whole sentence on the `1.` line with no body is flagged too, with no autofix', () => {
    const steps = (body) => `${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n${body}`;
    const f = ruleFor(steps('1. The door finds each own-line record before anything reads the deck.\n2. It checks every field.\n'), 'list-steps-inline-body');
    assert.ok(f, 'a sentence standing in for title and body must be flagged');
    assert.equal(f.autofixable, false, 'there is no split point, so no fix is offered');
    assert.equal(ruleFor(steps('1. Find\n   - The door finds each own-line record before anything reads the deck.\n'), 'list-steps-inline-body'), undefined, 'a title with a nested body is right');
    assert.equal(ruleFor(steps('1. Find the record.\n2. Check it.\n'), 'list-steps-inline-body'), undefined, 'a short label ending in a period is a title');
  });

  // The inversion on PR 3351: an LFM 1.x deck loses every speaker note to the four notes, silently.
  test('plain-comment-notes: a deck with no named note and two plain comments is told, and its fix migrates it', () => {
    const src = `${FM}# A\n\n<!-- Open cold. -->\n\n---\n\n# B\n\n<!-- Land it. -->\n`;
    const f = ruleFor(src, 'plain-comment-notes');
    assert.ok(f, 'a 1.x deck must be told its plain comments are not notes');
    assert.equal(f.severity, 'info');
    const fixed = core.applyFix(src, f);
    assert.match(fixed, /<!-- @note\{Open cold\.\} -->/);
    assert.match(fixed, /<!-- @note\{Land it\.\} -->/);
    assert.equal(ruleFor(fixed, 'plain-comment-notes'), undefined, 'the fixed deck is clean');
    assert.equal(ruleFor(`${FM}# A\n\n<!-- @note{x} -->\n<!-- mine -->\n<!-- mine too -->\n`, 'plain-comment-notes'), undefined, 'a deck with a named note is a 2.0 deck');
    assert.equal(ruleFor(`${FM}# A\n\n<!-- one -->\n`, 'plain-comment-notes'), undefined, 'one plain comment is not the 1.x shape');
  });

  // The migration loads on demand (lint-core `loadFixDriver`), so a browser quick fix awaits it through
  // `applyFixWhenReady`; a one-line fix needs no load and gives the same edit as `applyFix`.
  test('applyFixWhenReady: a whole-deck fix waits for the migration; a line fix is the same edit as applyFix', async () => {
    const src = `${FM}# A\n\n<!-- Open cold. -->\n\n---\n\n# B\n\n<!-- Land it. -->\n`;
    const f = ruleFor(src, 'plain-comment-notes');
    assert.equal(await core.applyFixWhenReady(src, f), core.applyFix(src, f));
    assert.match(await core.applyFixWhenReady(src, f), /<!-- @note\{Land it\.\} -->/);
    const steps = `${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n1. Freeze — the window closes\n`;
    const line = ruleFor(steps, 'list-steps-inline-body');
    assert.ok(line?.autofixable && !line.rewrite, 'a one-line autofixable finding to compare');
    assert.equal(await core.applyFixWhenReady(steps, line), core.applyFix(steps, line));
  });

  // The maker-checker review of #3305 (2026-11-19) drove each of these through the rule.
  test('rule 2c — speaker notes, code spans, mixed case and a shallow indent', () => {
    const steps = (body) => `${FM}<!-- @meta{layout=list-steps} -->\n\n## H\n\n${body}`;
    assert.equal(ruleFor(steps('1. Open\n   - Wide.\n\n<!--\n1. Open — then pause.\n-->\n'), 'list-steps-inline-body'), undefined, 'a note is not a step');
    const span = ruleFor(steps('1. Run `a — b` — then wait.\n'), 'list-steps-inline-body');
    assert.match(core.applyFix(steps('1. Run `a — b` — then wait.\n'), span), /^1\. Run `a — b`\n {3}- Then wait\.$/m, 'splits after the code span');
    const ios = steps('1. Ship — iOS first.\n');
    assert.match(core.applyFix(ios, ruleFor(ios, 'list-steps-inline-body')), /^ {3}- iOS first\.$/m, 'mixed case kept');
    assert.ok(ruleFor(steps('1. Freeze — window\n  - two weeks.\n'), 'list-steps-inline-body'), 'two spaces under `1. ` is not nested');
  });

  test('rule 3 — bold in an ordered statement (principles) is an error', () => {
    const f = ruleFor(`${FM}<!-- @meta{class=principles} -->\n\n1. a **bold** span\n`, 'statement-ol-bold');
    assert.ok(f);
    assert.equal(f.severity, 'error');
  });

  test('rule 4 — split right-panel item with no nested body is an error', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=split-panel} -->\n\n## Head\n\n- Title. body\n`, 'split-bodyless-item');
    assert.ok(f);
    assert.equal(f.severity, 'error');
  });

  test('rule 5 — h2-anchored split slide with no "## " headline is a warning', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=split-panel} -->\n\n- Title\n  - body\n`, 'split-missing-headline');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
  });

  test('rule 6 — split-statement with no blockquote is a warning', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=split-panel, class=pullquote} -->\n\n## Head\n\n- Title\n  - body\n`, 'split-statement-missing-quote');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
  });

  test('rule 7 — split-compare without exactly two options is a warning', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=split-compare} -->\n\n## Head\n\n- A\n  - x\n- B\n  - y\n- C\n  - z\n`, 'split-compare-option-count');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
  });

  test('kpi-fourth-metric-pills: a four-metric briefing kpi warns on a rail row with two pills, and only there', () => {
    const kpi = (cls, rows) => `${FM}<!-- @meta{${cls}} -->\n\n## Head\n\n${rows.map((r, i) => `${i + 1}. ${i + 1}0%\n   - Metric ${i + 1}\n   - target ${r}`).join('\n')}\n`;
    const one = '`{On plan}`';
    const two = '`{On plan}` `{Board}`';
    const f = ruleFor(kpi('kpi', [one, two, one, one]), 'kpi-fourth-metric-pills');
    assert.ok(f, 'two pills on rail row 2 of four metrics is flagged');
    assert.equal(f.severity, 'warning');
    assert.match(f.message, /Row 2 has 2 pills on one line/);
    assert.ok(ruleFor(kpi('kpi, class=attention', [one, one, one, two]), 'kpi-fourth-metric-pills'), 'attention shares the rail');
    // The hero has the width for two; three metrics leave room; other modifiers lay out a grid or a list.
    assert.equal(ruleFor(kpi('kpi', [two, one, one, one]), 'kpi-fourth-metric-pills'), undefined);
    assert.equal(ruleFor(kpi('kpi', [one, two, two]), 'kpi-fourth-metric-pills'), undefined);
    assert.equal(ruleFor(kpi('kpi, class=ops', [one, two, two, two]), 'kpi-fourth-metric-pills'), undefined);
    assert.equal(ruleFor(kpi('kpi', [one, one, one, one]), 'kpi-fourth-metric-pills'), undefined);
    // One pill a line is fine however many lines a row has; a portrait deck has no rail beside the hero.
    assert.equal(ruleFor(kpi('kpi', [one, '`{On plan}`\n   - `{Board}`', one, one]), 'kpi-fourth-metric-pills'), undefined);
    const story = kpi('kpi', [one, two, one, one]).replace(/^---\n/, '---\nsize: story\n');
    assert.equal(ruleFor(story, 'kpi-fourth-metric-pills'), undefined);
  });

  test('kpi-pill-status-row: a pill whose words contradict its row color is a warning', () => {
    const kpi = (cls, rows) => `${FM}<!-- @meta{${cls}} -->\n\n## Head\n\n${rows.map((r, i) => `${i + 1}. ${i + 1}0%\n   - Metric ${i + 1}\n   - target \`{${r}}\``).join('\n')}\n`;
    // Briefing colors every row green: "At risk" on row 1 contradicts it.
    const f = ruleFor(kpi('kpi', ['At risk', 'On plan']), 'kpi-pill-status-row');
    assert.ok(f, 'At risk on a green row is flagged');
    assert.equal(f.severity, 'warning');
    assert.match(f.message, /row 1/);
    assert.match(f.fix, /attention/);
    // attention colors row 1 amber: the same words now agree, and On plan there contradicts.
    assert.equal(ruleFor(kpi('kpi, class=attention', ['At risk', 'On plan']), 'kpi-pill-status-row'), undefined);
    assert.ok(ruleFor(kpi('kpi, class=attention', ['On plan', 'On plan']), 'kpi-pill-status-row'));
    // ops alternates amber and green; lead colors row 1 only, so its later rows are never flagged.
    assert.equal(ruleFor(kpi('kpi, class=ops', ['At risk', 'On plan', 'Breaching', 'On plan']), 'kpi-pill-status-row'), undefined);
    assert.match(ruleFor(kpi('kpi, class=ops', ['x', 'y', 'On plan']), 'kpi-pill-status-row').message, /row 3/);
    assert.equal(ruleFor(kpi('kpi, class=lead', ['On plan', 'At risk', 'Breaching']), 'kpi-pill-status-row'), undefined);
    // Words that name no status, a second pill on a row and a pill in a code fence are left alone.
    assert.equal(ruleFor(kpi('kpi', ['Board', 'Q3']), 'kpi-pill-status-row'), undefined);
    const second = `${FM}<!-- @meta{kpi} -->\n\n## Head\n\n1. 10%\n   - Metric \`{On plan}\` \`{At risk}\`\n`;
    assert.equal(ruleFor(second, 'kpi-pill-status-row'), undefined);
    const fenced = `${FM}<!-- @meta{kpi} -->\n\n## Head\n\n1. 10%\n   - Metric \`{On plan}\`\n\n\`\`\`md\n1. 9%\n   - \`{At risk}\`\n\`\`\`\n`;
    assert.equal(ruleFor(fenced, 'kpi-pill-status-row'), undefined);
  });

  test('rule 8 — kpi number item with no nested label is a warning', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=kpi} -->\n\n1. 73%\n`, 'number-slot-bodyless-item');
    assert.ok(f);
    assert.equal(f.severity, 'warning');
  });

  test('a clean card-style deck yields no findings', () => {
    assert.equal(core.lintTextWith(`${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- First\n  - body\n- Second\n  - body\n`, vocab).length, 0);
  });
});

describe('lint-core: auto-fix', () => {
  test('autofixNestedTitle converts the bold inline shape; null otherwise', () => {
    assert.equal(core.autofixNestedTitle('- **Title.** body here'), '- Title\n  - body here');
    assert.equal(core.autofixNestedTitle('* **A** b'), '* A\n  * b');
    assert.equal(core.autofixNestedTitle('- bare title'), null); // nothing to split
    assert.equal(core.autofixNestedTitle('- Title. body'), null); // non-bold = ambiguous, not auto-fixed
  });

  test('card-style inline-title findings are flagged autofixable', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- **First.** inline body\n`, 'card-style-inline-title');
    assert.equal(f.autofixable, true);
  });

  test('applyFix rewrites the offending line in place, and the result re-lints clean', () => {
    const src = `${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- **First.** inline body\n`;
    const f = ruleFor(src, 'card-style-inline-title');
    const fixed = core.applyFix(src, f);
    assert.ok(fixed.includes('- First\n  - inline body'));
    assert.equal(core.lintTextWith(fixed, vocab).some((x) => x.rule === 'card-style-inline-title'), false);
  });

  test('applyFix targets the finding\'s own slide, not an identical line elsewhere', () => {
    const bad = '<!-- @meta{layout=cards-grid} -->\n\n- **Dup.** body\n';
    const src = `${FM}${bad}---\n${bad}`;
    const findings = core.lintTextWith(src, vocab).filter((x) => x.rule === 'card-style-inline-title');
    assert.equal(findings.length, 2);
    const fixed = core.applyFix(src, findings[1]); // fix the SECOND slide only
    assert.equal(core.lintTextWith(fixed, vocab).filter((x) => x.rule === 'card-style-inline-title').length, 1);
  });

  test('applyFix returns null for a non-autofixable finding', () => {
    const f = ruleFor(`${FM}<!-- @meta{layout=split-panel, class=pullquote} -->\n\n## Head\n\n- Title\n  - body\n`, 'split-statement-missing-quote');
    assert.equal(core.applyFix('x', f), null);
  });

  test('a ledger inline-title autofixes to the nested shape and keeps the marker; re-lints clean', () => {
    const src = `${FM}<!-- @meta{layout=kpi} -->\n\n## H\n\n- **Build.** in-house\n`;
    const f = ruleFor(src, 'card-style-inline-title');
    assert.equal(f.autofixable, true);
    const fixed = core.applyFix(src, f);
    assert.ok(fixed.includes('- Build\n  - in-house'));
    assert.equal(core.lintTextWith(fixed, vocab).some((x) => x.rule === 'card-style-inline-title'), false);
  });

  test('autofixGanttDelimiter swaps a retired delimiter only in the TRAILING span pills; null otherwise', () => {
    assert.equal(core.autofixGanttDelimiter('- Design `Q1→Q2`'), '- Design `Q1..Q2`');
    assert.equal(core.autofixGanttDelimiter('  - Build `Q1 -> Q3` `after=Design`'), '  - Build `Q1..Q3` `after=Design`');
    assert.equal(core.autofixGanttDelimiter('- No delim `Q1..Q2`'), null);
    assert.equal(core.autofixGanttDelimiter('prose with a → arrow, no code'), null); // outside a code span → untouched
    // Inline code in the LABEL (not a trailing pill) is prose — it must be left alone.
    assert.equal(core.autofixGanttDelimiter('- See `a->b` ref `Q1→Q2`'), '- See `a->b` ref `Q1..Q2`');
  });

  test('gantt retired-delimiter is autofixable; applyFix swaps it and re-lints clean', () => {
    const src = `${FM}<!-- @meta{layout=gantt} -->\n\n## Plan\n\n- Phase 1\n  - Design \`Q1→Q2\`\n`;
    const f = ruleFor(src, 'gantt-retired-delimiter');
    assert.equal(f.autofixable, true);
    const fixed = core.applyFix(src, f);
    assert.ok(fixed.includes('  - Design `Q1..Q2`')); // indentation preserved
    assert.equal(core.lintTextWith(fixed, vocab).some((x) => x.rule === 'gantt-retired-delimiter'), false);
  });

  test('a journey actor in the retired `@` shortcut warns, autofixes to a who record, and re-lints clean', () => {
    const src = `${FM}<!-- @meta{layout=journey} -->\n\n## Path\n\n- Evaluate\n  - Demo \`{who=prospect, mood=4}\` \`@sales\`\n`;
    const f = ruleFor(src, 'journey-actor-shortcut');
    assert.equal(f.severity, 'warning');
    assert.equal(f.autofixable, true);
    const fixed = core.applyFix(src, f);
    assert.ok(fixed.includes('  - Demo `{who=prospect, mood=4}` `{who=sales}`'));
    assert.equal(core.lintTextWith(fixed, vocab).some((x) => x.rule === 'journey-actor-shortcut'), false);
    // An `@` span off a journey slide, or in a fence on one, is someone's npm scope, not an actor.
    const elsewhere = `${FM}## Install\n\n- Run \`@laticent\`\n\n---\n\n<!-- @meta{layout=journey} -->\n\n## Path\n\n\`\`\`\n- Demo \`@sales\`\n\`\`\`\n`;
    assert.equal(core.lintTextWith(elsewhere, vocab).some((x) => x.rule === 'journey-actor-shortcut'), false);
    // The fixed `{who=sales}` is the journey's own record, not a broken pill; off a journey it still is one.
    assert.equal(core.lintTextWith(fixed, vocab).some((x) => x.rule === 'pill-literal'), false);
    assert.equal(core.lintTextWith(`${FM}## Plain\n\n- A \`{who=sales}\`\n`, vocab).some((x) => x.rule === 'pill-literal'), true);
  });

  test('a named span keeps its own spelling in lint advice: a spark resize, a pill-literal fix', () => {
    const src = `${FM}## S\n\n- A \`@spark{1 2 3 4, lg}\`\n`;
    const [fit] = core.sparkFitFindings(src, [{ src: '@spark{1 2 3 4, lg}', why: 'wide', to: 'sm', over: 10, stillOver: false }]);
    assert.deepEqual(fit.replace, { from: '`@spark{1 2 3 4, lg}`', to: '`@spark{1 2 3 4, sm}`' });
    const pill = core.lintTextWith(`${FM}## P\n\n- A \`@pill{A|B, tag}\`\n`, vocab).find((x) => x.rule === 'pill-literal');
    assert.ok(pill, 'a broken named pill warns');
    assert.match(pill.fix, /\\@pill\{A\|B, tag\}/);
    assert.doesNotMatch(pill.fix, /`\\\{A\|B/);
    // mixed-spelling reads a named icon as its alias and fixes it in place, offsets past the longer prefix.
    const mixed = `${FM}## M\n\n- \`@icon{database}\` \`^{database}\` \`@icon{db}\`\n`;
    const m = core.lintTextWith(mixed, vocab).find((x) => x.rule === 'mixed-spelling');
    assert.ok(m, 'a named icon competes with its alias spellings');
    assert.ok(core.applyFix(mixed, m).includes('`^{database}` `@icon{database}`'));
    const crowded = core.lintTextWith(`${FM}## C\n\n- \`@pill{ABC, circle}\`\n`, vocab).find((x) => x.rule === 'pill-shape-crowded');
    assert.match(crowded.fix, /`@pill\{ABC, tag\}`/);
  });

  test('an unknown `@kind{…}` warns with the nearest kind; a mention, a scope, an escape and a listed zip kind do not', () => {
    const src = `${FM}## K\n\n- A \`@icn{database}\` and \`@ada\` and \`@laticent/segno\` and \`\\@icn{x}\`\n`;
    const hits = core.lintTextWith(src, vocab).filter((x) => x.rule === 'unknown-inline-kind');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].didYouMean, '@icon');
    assert.ok(core.applyFix(src, hits[0]).includes('`@icon{database}`'));
    // A zip plugin's kind is known only when the deck lists the plugin.
    const zip = { ...vocab, externalInlineKinds: { 'gantt-plugin': ['gantt-bar'] } };
    const deck = (list) => `---\nmarp: true\n${list}---\n\n## G\n\n- A \`@gantt-bar{Design, 2}\`\n`;
    assert.equal(core.lintTextWith(deck('plugins: [gantt-plugin]\n'), zip).some((x) => x.rule === 'unknown-inline-kind'), false);
    assert.equal(core.lintTextWith(deck(''), zip).some((x) => x.rule === 'unknown-inline-kind'), true);
    // A deck that lists a plugin not installed here: no fix to the nearest built-in, only which plugin is missing.
    const absent = core.lintTextWith(`---\nmarp: true\nplugins: [stage-plugin]\n---\n\n## S\n\n- A \`@stage{x}\`\n`, vocab).find((x) => x.rule === 'unknown-inline-kind');
    assert.ok(absent, 'still a warning');
    assert.equal(absent.autofixable, undefined, 'never rewritten to @state');
    assert.match(absent.message, /lists stage-plugin, which is not installed here/);
  });

  test('retiredQuadrantAxis rewrites every shipped retired shape; null for an ordinary eyebrow', () => {
    assert.equal(core.retiredQuadrantAxis('Effort 0–10 → Reach 0–100'), '[{Effort, 0..10}, {Reach, 0..100}]');
    // The detached `targets` blob moves INTO the axis each number constrains.
    assert.equal(core.retiredQuadrantAxis('Effort 0–10 → Reach 0–100 · targets 5, 50'), '[{Effort, 0..10, 5}, {Reach, 0..100, 50}]');
    // The ASCII spelling the old transform never honored still means what it says.
    assert.equal(core.retiredQuadrantAxis('Effort 0-10 -> Reach 0-100'), '[{Effort, 0..10}, {Reach, 0..100}]');
    assert.equal(core.retiredQuadrantAxis('Effort → Reach'), '[Effort, Reach]');
    // A comma in a name is quoted, or it would split into a third axis.
    assert.equal(core.retiredQuadrantAxis('Cost, ex tax 0–5 → Reach'), '[{"Cost, ex tax", 0..5}, Reach]');
    assert.equal(core.retiredQuadrantAxis('Impact vs effort'), null, 'a plain eyebrow stays an eyebrow');
    assert.equal(core.retiredQuadrantAxis('0–10 → 0–100'), null, 'a domain with no name cannot be expressed');
    assert.equal(core.retiredQuadrantAxis('[Effort, Reach]'), null);
  });

  test('quadrant retired axis is an autofixable error; applyFix rewrites it and re-lints clean', () => {
    const src = `${FM}<!-- @meta{layout=quadrant} -->\n\n\`Effort 0–10 → Reach 0–100\`\n\n## H\n\n- Bets\n  - A \`3, 70\`\n`;
    const f = ruleFor(src, 'quadrant-retired-axis');
    assert.equal(f.severity, 'error');
    assert.equal(f.autofixable, true);
    const fixed = core.applyFix(src, f);
    assert.ok(fixed.includes('`[{Effort, 0..10}, {Reach, 0..100}]`'));
    const after = core.lintTextWith(fixed, vocab).map((x) => x.rule);
    assert.equal(after.includes('quadrant-retired-axis'), false);
    // The fix's own output must not trip a sibling rule on the same line.
    assert.equal(after.some((r) => /^label-set-|typed-shape-glyph|quadrant-axis-part/.test(r)), false, after.join(', '));
  });

  test('quadrant axis rules are scoped: radar quadrant, a gantt, and a line BELOW the list are left alone', () => {
    const retired = '`Effort 0–10 → Reach 0–100`';
    assert.equal(core.findQuadrantAxisIssues(`${FM}<!-- @meta{layout=radar, class=quadrant} -->\n\n${retired}\n\n## H\n\n- a\n`).length, 0);
    assert.equal(core.findQuadrantAxisIssues(`${FM}<!-- @meta{layout=gantt} -->\n\n${retired}\n\n## H\n\n- a\n`).length, 0);
    assert.equal(core.findQuadrantAxisIssues(`${FM}<!-- @meta{layout=quadrant} -->\n\n## H\n\n- a\n  - b \`1, 2\`\n\n${retired}\n`).length, 0);
  });

  test('retiredQuadrantAxis keeps what the old parser kept', () => {
    // `.5` was a number to the old `[\d.]+` range reader.
    assert.equal(core.retiredQuadrantAxis('Effort 1.5–2.5 → Reach .5–1'), '[{Effort, 1.5..2.5}, {Reach, .5..1}]');
    // A reversed range was never a domain; it was part of the name.
    assert.equal(core.retiredQuadrantAxis('Effort 10–0 → Reach 100–0'), '[Effort 10–0, Reach 100–0]');
    // The author's own quotes survive; the wrapping quote is the other kind.
    assert.equal(core.retiredQuadrantAxis('Effort "fast", ish 0–10 → Reach'), `[{'Effort "fast", ish', 0..10}, Reach]`);
  });

  test('quadrant axis rules skip a line inside an HTML comment, like the render', () => {
    const src = `${FM}<!-- @meta{layout=quadrant} -->\n\n<!--\n\`Effort 0–10 → Reach 0–100\`\n-->\n\n## H\n\n- a\n  - b \`1, 2\`\n`;
    assert.equal(core.findQuadrantAxisIssues(src).length, 0);
  });

  test('a list with more members than axes is named: it prints as text, not as the axis', () => {
    const src = `${FM}<!-- @meta{layout=quadrant} -->\n\n\`[Effort, Reach, Spend]\`\n\n## H\n\n- a\n  - b \`1, 2\`\n`;
    assert.match(ruleFor(src, 'quadrant-axis-part').message, /3 items, but a quadrant has two axes, so it shows as text/);
  });

  test('quadrant-axis-part names a part the chart ignores', () => {
    const src = `${FM}<!-- @meta{layout=quadrant} -->\n\n\`[{Effort, 10..0}, {Reach, 0..100, soon}]\`\n\n## H\n\n- a\n  - b \`1, 2\`\n`;
    const f = ruleFor(src, 'quadrant-axis-part');
    assert.match(f.message, /`10\.\.0`, `soon`/);
    assert.equal(ruleFor(src.replace('10..0', '0..10').replace(', soon', ', 50'), 'quadrant-axis-part'), undefined);
  });

  test('applyAllFixes clears every autofixable finding across passes', () => {
    // Two inline-bold items on one slide: the rule flags the first per pass, so
    // applyAllFixes must loop (re-lint after each fix) to clear both.
    const src = `${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- **A.** one\n- **B.** two\n`;
    const fixed = core.applyAllFixes(src, vocab);
    assert.ok(fixed.includes('- A\n  - one'));
    assert.ok(fixed.includes('- B\n  - two'));
    assert.equal(core.lintTextWith(fixed, vocab).some((x) => x.autofixable), false);
  });

  test('replaceToken swaps a whole token, never a substring, and reports a miss', () => {
    assert.equal(core.replaceToken('<!-- @meta{class=kpu dark} -->', 'kpu', 'kpi'), '<!-- @meta{class=kpi dark} -->');
    assert.equal(core.replaceToken('finish: atrum', 'atrum', 'atrium'), 'finish: atrium');
    // The token is a WORD. A substring replace would rewrite the `text` inside
    // `pretext` and leave the author's prose quietly edited.
    assert.equal(core.replaceToken('pretext and text', 'text', 'X'), 'pretext and X');
    assert.equal(core.replaceToken('nothing here', 'kpu', 'kpi'), null, 'a miss is null, not the unchanged line');
    // A regex-special character in the value is matched literally, not compiled.
    assert.equal(core.replaceToken('mode: a.b', 'a.b', 'ab'), 'mode: ab');
    assert.equal(core.replaceToken('mode: axb', 'a.b', 'ab'), null);
  });

  test('withTokenSuggestion attaches a machine fix only when one candidate is close', () => {
    const near = core.withTokenSuggestion({ classToken: 'atrum', message: 'm' }, ['atrium', 'halo', 'loom']);
    assert.equal(near.autofixable, true);
    assert.equal(near.didYouMean, 'atrium');
    assert.deepEqual(near.replace, { from: 'atrum', to: 'atrium' });
    // Nothing close → the finding is returned untouched, keeping its prose guidance.
    const far = core.withTokenSuggestion({ classToken: 'zzzzzzzz', message: 'm' }, ['atrium', 'halo']);
    assert.equal(far.autofixable, undefined);
    assert.equal(far.replace, undefined);
    // The message is NOT rewritten — every existing surface prints and asserts it;
    // the suggestion rides on `didYouMean`, which is what names the button.
    assert.equal(near.message, 'm');
  });

  test('a typo\'d `_class` token is one-click fixable, and applyAllFixes lands it', () => {
    const src = `${FM}<!-- @meta{class=kpu} -->\n\n# 42%\n`;
    const f = ruleFor(src, 'unknown-class');
    assert.equal(f.autofixable, true, 'a near-miss component name offers a machine fix');
    assert.equal(f.didYouMean, 'kpi');
    const fixed = core.applyFix(src, f);
    assert.ok(fixed.includes('<!-- @meta{class=kpi} -->'));
    assert.equal(core.lintTextWith(fixed, vocab).some((x) => x.rule === 'unknown-class'), false);
    assert.ok(core.applyAllFixes(src, vocab).includes('<!-- @meta{class=kpi} -->'));
    // On the old comment, which sets nothing, Fix all migrates it (`legacy-directive-comment`) and then fixes the typo.
    assert.ok(core.applyAllFixes(`${FM}<!-- _class: kpu -->\n\n# 42%\n`, vocab).includes('<!-- @meta{class=kpi} -->'));
  });

  test('a typo\'d front-matter REGISTER value is one-click fixable too', () => {
    // The register validators all report the same shape (a value + the list it should
    // have come from) and could only ever offer prose. This is the shared arm.
    const src = '---\nmarp: true\ntheme: indaco\nfinish: atrum\n---\n\n# T\n';
    const v = { ...vocab, finishNames: ['none', 'atrium', 'halo', 'loom'] };
    const f = core.lintTextWith(src, v).find((x) => x.rule === 'unknown-finish');
    assert.equal(f.autofixable, true);
    assert.equal(f.didYouMean, 'atrium');
    const fixed = core.applyFix(src, f);
    assert.ok(fixed.includes('finish: atrium'));
    assert.equal(core.lintTextWith(fixed, v).some((x) => x.rule === 'unknown-finish'), false);
  });

  test('a misspelled plugins: name is fixed IN its own line, and every fix after it still runs', () => {
    // `unknown-plugin` once pointed `line` at a made-up `plugins: <name>`; applyFix matches the
    // finding's line against the source, so on a flow list or a block sequence the fix found no
    // line, returned null, and applyAllFixes stopped there — dropping the `drawing:` fix queued after
    // it (HARD RULE #25 checker, E0).
    const v = { ...vocab, drawingNames: ['clean', 'sketch'] };
    for (const [list, fixedList] of [
      ['plugins: [math, mermiad]', 'plugins: [math, mermaid]'],
      ['plugins:\n  - math\n  - mermiad', 'plugins:\n  - math\n  - mermaid'],
      ['plugins: mermiad', 'plugins: mermaid'],
    ]) {
      const src = `---\n${list}\ndrawing: skech\n---\n\n# T\n`;
      const f = core.lintTextWith(src, v).find((x) => x.rule === 'unknown-plugin');
      assert.equal(f.didYouMean, 'mermaid', list);
      assert.equal(core.applyAllFixes(src, v), `---\n${fixedList}\ndrawing: sketch\n---\n\n# T\n`, list);
    }
  });

  test('an unknown value with NO near candidate stays prose-only — no misleading button', () => {
    // `sketch` is a MODE, not a finish (the message says so). A suggestion engine that
    // reached for the nearest thing regardless would offer to rewrite it to an unrelated
    // register; `nearestRegion`'s length-scaled bound is what stops that.
    const src = '---\nmarp: true\ntheme: indaco\nfinish: sketch\n---\n\n# T\n';
    const v = { ...vocab, finishNames: ['none', 'atrium', 'halo', 'loom', 'gallery'] };
    const f = core.lintTextWith(src, v).find((x) => x.rule === 'unknown-finish');
    assert.equal(f.autofixable, undefined);
    assert.ok(f.fix, 'it keeps the prose guidance instead');
  });

  test('applyAllFixes is a no-op on a clean deck', () => {
    const src = `${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- A\n  - one\n`;
    assert.equal(core.applyAllFixes(src, vocab), src);
  });

  test('applyFix scopes fence-aware: a fenced --- before the target does not desync the fix', () => {
    // Slide 1 DEMONSTRATES markdown (a `---` inside a code fence); slide 2 has an
    // autofixable inline-title. The fix must still target slide 2 — a fence-blind chunk
    // walk would mis-scope, return null, and (via applyAllFixes' break) halt the pass.
    const code = '<!-- @meta{layout=code} -->\n\n```md\ntitle: X\n---\nbody\n```\n';
    const bad = '<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- **First.** inline body\n';
    const src = `${FM}${code}---\n${bad}`;
    const f = ruleFor(src, 'card-style-inline-title');
    assert.equal(f.slide, 2, 'the finding is numbered fence-aware (slide 2, not 3)');
    const fixed = core.applyFix(src, f);
    assert.ok(fixed?.includes('- First\n  - inline body'), 'the fix applied to slide 2');
    assert.ok(fixed.includes('title: X\n---\nbody'), 'the fenced code sample is untouched');
    // …and the batch pass clears it rather than halting on it.
    const all = core.applyAllFixes(src, vocab);
    assert.equal(core.lintTextWith(all, vocab).some((x) => x.rule === 'card-style-inline-title'), false);
  });
});

describe('lint-core: focus directive grammar (rule 11)', () => {
  const slide = (dirs) => `${FM}<!-- @meta{layout=cards-grid} -->\n${dirs}\n\n## Head\n\n- A\n  - a\n- B\n  - b\n`;
  test('valid _focus specs pass clean', () => {
    for (const spec of ['row 4', 'item 3', 'col 5', 'cell 4,5', 'line 3-4', 'row 2, row 5', 'item 2-4']) {
      assert.equal(ruleFor(slide(`<!-- _focus: ${spec} -->`), 'focus-spec'), undefined, spec);
    }
  });
  test('unknown axis is flagged', () => {
    assert.match(ruleFor(slide('<!-- @meta{focus=rows 4} -->'), 'focus-spec').message, /not a focus axis/);
  });
  test('malformed cell is flagged', () => {
    assert.match(ruleFor(slide('<!-- @meta{focus=cell 4} -->'), 'focus-spec').message, /R,C/);
  });
  test('non-numeric ordinal is flagged', () => {
    assert.match(ruleFor(slide('<!-- @meta{focus=row abc} -->'), 'focus-spec').message, /ordinal/);
  });
  test('unknown _focusStyle is flagged, valid ones pass', () => {
    const f = ruleFor(slide('<!-- @meta{focus-style=glow} -->'), 'focus-style');
    // The message and the fix are built from FOCUS_STYLES, so neither can fall behind it.
    for (const s of core.FOCUS_STYLES) {
      assert.match(f.message, new RegExp(`\\b${s}\\b`), `message names ${s}`);
      assert.match(f.fix, new RegExp(`\\b${s}\\b`), `fix names ${s}`);
    }
    for (const s of ['spotlight', 'ring', 'list-fill', 'blur', 'highlight']) {
      assert.equal(ruleFor(slide(`<!-- _focusStyle: ${s} -->`), 'focus-style'), undefined, s);
    }
  });
  test('malformed _focusSteps step is flagged', () => {
    assert.match(ruleFor(slide('<!-- @meta{focus-steps="item 1 | rows 2"} -->'), 'focus-steps').message, /not a focus axis/);
    assert.equal(ruleFor(slide('<!-- @meta{focus-steps="item 1 | item 2"} -->'), 'focus-steps'), undefined);
  });
  test('a static _focus on a stepping slide is flagged as ignored', () => {
    assert.ok(ruleFor(slide('<!-- @meta{focus=item 1} -->\n<!-- @meta{focus-steps="item 1 | item 2"} -->'), 'focus-with-steps'));
    assert.equal(ruleFor(slide('<!-- @meta{focus=item 1} -->'), 'focus-with-steps'), undefined);
  });
  test('a slide takes one stepping directive: _build with _focusSteps is an error', () => {
    const both = ruleFor(slide('<!-- @meta{build} -->\n<!-- @meta{focus-steps="item 1 | item 2"} -->'), 'one-stepping-directive');
    assert.ok(both);
    assert.equal(both.severity, 'error');
    assert.equal(ruleFor(slide('<!-- @meta{focus-steps="item 1 | item 2"} -->'), 'one-stepping-directive'), undefined);
    assert.equal(ruleFor(slide('<!-- @meta{build} -->'), 'one-stepping-directive'), undefined);
    assert.equal(ruleFor(slide('<!-- @meta{build=none} -->\n<!-- @meta{focus-steps="item 1 | item 2"} -->'), 'one-stepping-directive'), undefined);
    // The bare spelling sets its own slide too (a slide-only key), and a deck-wide `build:` counts (red team #2).
    assert.ok(ruleFor(slide('<!-- @meta{build} -->\n<!-- @meta{focus-steps="item 1 | item 2"} -->'), 'one-stepping-directive'));
    assert.ok(ruleFor(`---\ntheme: indaco\nbuild: rows\n---\n\n<!-- @meta{layout=cards-grid} -->\n<!-- @meta{focus-steps="item 1 | item 2"} -->\n\n## Head\n\n- A\n  - a\n- B\n  - b\n`, 'one-stepping-directive'));
  });
});

describe('lint-core: countPrimaryCollection', () => {
  test('item axis counts top-level list markers, ignores nested bodies', () => {
    const s = '<!-- @meta{layout=cards-grid} -->\n\n## H\n\n- A\n  - body a\n- B\n  - body b\n- C\n';
    assert.equal(core.countPrimaryCollection(s, 'item'), 3);
  });
  test('item axis counts ordered markers too', () => {
    assert.equal(core.countPrimaryCollection('1. one\n2. two\n3. three\n', 'item'), 3);
  });
  test('item axis ignores list lines inside fenced code', () => {
    const s = '## H\n\n- real\n\n```\n- not a real item\n- nor this\n```\n';
    assert.equal(core.countPrimaryCollection(s, 'item'), 1);
  });
  test('row axis counts table data rows (excludes header + separator)', () => {
    const t = '| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |\n';
    assert.equal(core.countPrimaryCollection(t, 'row'), 3);
  });
  test('row axis: a dash-placeholder data row is not mistaken for the separator', () => {
    const t = '| Metric | A | B |\n|---|---|---|\n| Latency | - | - |\n| Cost | 1 | 2 |\n| Uptime | 9 | 9 |\n';
    assert.equal(core.countPrimaryCollection(t, 'row'), 3);
  });
  test('col axis counts header cells', () => {
    const t = '| A | B | C |\n|---|---|---|\n| 1 | 2 | 3 |\n';
    assert.equal(core.countPrimaryCollection(t, 'col'), 3);
  });
  test('line axis counts the first fenced code block lines', () => {
    assert.equal(core.countPrimaryCollection('```\nx\ny\nz\n```\n', 'line'), 3);
  });
  test('returns 0 when nothing of the axis is present', () => {
    assert.equal(core.countPrimaryCollection('## just a heading\n', 'item'), 0);
    assert.equal(core.countPrimaryCollection('- a\n- b\n', 'row'), 0);
  });
});

describe('lint-core: axisNoun', () => {
  test('col reads as column(s), others pluralize plainly', () => {
    assert.equal(core.axisNoun('col', 1), 'column');
    assert.equal(core.axisNoun('col', 3), 'columns');
    assert.equal(core.axisNoun('item', 1), 'item');
    assert.equal(core.axisNoun('item', 2), 'items');
    assert.equal(core.axisNoun('row', 4), 'rows');
  });
});

describe('lint-core: capacity rule', () => {
  // A vocab carrying a capacity contract for one layout, plus its name so the
  // unknown-class rule stays quiet.
  const capVocab = {
    names: new Set(['cards-grid', 'table']),
    modifiers: new Set(),
    capacity: {
      'cards-grid': { axis: 'item', min: 2, sweet: 3, soft: 4, hard: 5, escalateTo: ['list-tabular', 'split across slides'], note: 'the grid loses scannability past four cards' },
      'table': { axis: 'row', sweet: 4, soft: 6, hard: 8, escalateTo: ['split across slides'] },
    },
  };
  const capRule = (src, rule) => core.lintTextWith(src, capVocab).find((f) => f.rule === rule);
  const itemsSlide = (n) => `${FM}<!-- @meta{layout=cards-grid} -->\n\n## H\n\n` + Array.from({ length: n }, (_, i) => `- Item ${i + 1}\n  - body ${i + 1}\n`).join('');

  test('within soft → no capacity finding', () => {
    const out = core.lintTextWith(itemsSlide(4), capVocab);
    assert.equal(out.filter((f) => f.rule.startsWith('capacity')).length, 0);
  });
  test('past soft (but within hard) → crowd suggestion with escalateTo fix', () => {
    const f = capRule(itemsSlide(5), 'capacity-crowd');
    assert.ok(f, 'expected a capacity-crowd finding at 5 items');
    assert.equal(f.severity, 'suggestion', 'a crowded slide still renders whole — advice, not a defect');
    assert.equal(f.classToken, 'cards-grid');
    assert.match(f.message, /this slide has 5/);
    assert.match(f.fix, /list-tabular/);
  });
  test('past hard at WIDE → the overflow warning; the split move is gated off there', () => {
    const f = capRule(itemsSlide(8), 'capacity-overflow');
    assert.ok(f, 'expected a capacity-overflow finding at 8 items');
    assert.equal(f.severity, 'warning');
    assert.match(f.message, /Landscape slides don't split, so the extra ones may be cut off/);
    assert.match(f.fix, /list-tabular/, 'the escalateTo fix still leads');
    // overflow and crowd stay mutually exclusive per slide
    assert.equal(capRule(itemsSlide(8), 'capacity-crowd'), undefined);
  });
  test('past hard at PORTRAIT → the engine splits it, and nothing is reported', () => {
    const portrait = itemsSlide(8).replace('theme: indaco\n', 'theme: indaco\nsize: portrait\n');
    assert.equal(core.lintTextWith(portrait, capVocab).filter((f) => f.rule.startsWith('capacity')).length, 0);
  });
  test('table layout counts the row axis', () => {
    const rows = (n) => `${FM}<!-- @meta{layout=table} -->\n\n## H\n\n| A | B |\n|---|---|\n` + Array.from({ length: n }, (_, i) => `| ${i} | x |\n`).join('');
    assert.equal(capRule(rows(6), 'capacity-crowd'), undefined); // 6 == soft, not past
    assert.ok(capRule(rows(7), 'capacity-crowd'), 'expected crowd at 7 rows');
    assert.ok(capRule(rows(9), 'capacity-overflow'), 'expected the overflow warning at 9 rows');
  });
  test('no capacity data → rule is inert', () => {
    const out = core.lintTextWith(itemsSlide(20), { names: new Set(['cards-grid']), modifiers: new Set() });
    assert.equal(out.filter((f) => f.rule.startsWith('capacity')).length, 0);
  });
});

describe('lint-core: conflicting-variants (mutually-exclusive per-slide axes)', () => {
  const axVocab = {
    names: new Set(['kpi']),
    modifiers: new Set([
      'dark', 'tone-pass', 'tone-warn', 'tone-fail', 'scale-l', 'scale-xl',
      'with-period', 'no-period', 'compact', 'claim-quiet', 'claim-hero', 'finish', 'finish-atrium',
      'finish-meridian', 'no-finish',
    ]),
    exclusiveAxes: {
      tone: ['tone-pass', 'tone-warn', 'tone-fail', 'tone-skip'],
      scale: ['scale-l', 'scale-xl', 'scale-2xl'],
      period: ['with-period', 'no-period'],
      claim: ['claim-framed', 'claim-quiet', 'claim-hero', 'claim-bleed'],
    },
  };
  const conflict = (cls) => core.lintTextWith(`${FM}<!-- @meta{class=${cls}} -->\n\n## H`, axVocab).find((f) => f.rule === 'conflicting-variants');

  test('two tones conflict', () => {
    const f = conflict('kpi tone-warn tone-fail');
    assert.ok(f, 'expected a conflicting-variants finding');
    assert.equal(f.severity, 'warning');
    assert.match(f.message, /tone/);
  });
  test('two type scales conflict', () => assert.ok(conflict('kpi scale-l scale-xl')));
  test('with-period + no-period conflict', () => assert.ok(conflict('kpi with-period no-period')));
  test('two claim presets conflict', () => assert.ok(conflict('kpi claim-quiet claim-hero')));
  test('a single axis member is clean', () => assert.equal(conflict('kpi tone-warn scale-l compact'), undefined));
  test('two finish presets conflict (dynamic axis)', () => {
    const f = conflict('kpi finish-atrium finish-meridian');
    assert.ok(f);
    assert.match(f.message, /finish/);
  });
  test('a finish preset + no-finish opt-out conflict', () => assert.ok(conflict('kpi finish-atrium no-finish')));
  test('a single finish is clean', () => assert.equal(conflict('kpi finish-atrium'), undefined));
  test('finish-preview is not a real finish (no conflict with a preset)', () => assert.equal(conflict('kpi finish-preview finish-atrium'), undefined));
  test('no exclusiveAxes vocab → rule inert (except finish prefix)', () => {
    const out = core.lintTextWith(`${FM}<!-- @meta{layout=kpi, class=tone-warn tone-fail} -->\n\n## H`, { names: new Set(['kpi']), modifiers: new Set(['tone-warn', 'tone-fail']) });
    assert.equal(out.filter((f) => f.rule === 'conflicting-variants').length, 0);
  });
});

describe('lint-core: claim safety (2026-07-03 claim decision §8)', () => {
  const cvocab = {
    names: new Set(['table', 'big-number']),
    modifiers: new Set(['claim-bleed', 'claim-hero', 'claim-quiet', 'claim-framed']),
    claimExcludes: { 'table': ['claim-bleed'] },
    claimNames: ['framed', 'quiet', 'hero', 'bleed'],
  };
  const table = (cls) => `${FM}<!-- @meta{class=${cls}} -->\n\n## H\n\n| a | b |\n| - | - |\n| 1 | 2 |\n`;
  const has = (src, rule) => core.lintTextWith(src, cvocab).some((f) => f.rule === rule);

  test('per-slide claim-bleed on an excluding component warns', () => {
    assert.ok(has(table('table claim-bleed'), 'claim-bleed-unsafe'));
  });
  test('claim-bleed on a non-excluding component is silent', () => {
    assert.equal(has(`${FM}<!-- @meta{layout=big-number, class=claim-bleed} -->\n\n- 42\n  - x\n`, 'claim-bleed-unsafe'), false);
  });
  test('deck-wide claim: bleed warns on an excluding component (no per-slide token)', () => {
    assert.ok(has('---\nmarp: true\nclaim: bleed\n---\n\n<!-- @meta{layout=table} -->\n\n## H\n\n| a | b |\n| - | - |\n| 1 | 2 |\n', 'claim-bleed-unsafe'));
  });
  test('a per-slide claim-framed opts a slide out of a deck-wide bleed → no warning', () => {
    assert.equal(has('---\nmarp: true\nclaim: bleed\n---\n\n<!-- @meta{layout=table, class=claim-framed} -->\n\n## H\n\n| a | b |\n| - | - |\n| 1 | 2 |\n', 'claim-bleed-unsafe'), false);
  });
  test('an unknown claim: value warns (typo → silent framed baseline)', () => {
    assert.ok(has('---\nmarp: true\nclaim: heo\n---\n\n<!-- @meta{layout=big-number} -->\n\n- 42\n  - x\n', 'unknown-claim'));
  });
  test('a known claim: value is silent', () => {
    assert.equal(has('---\nmarp: true\nclaim: hero\n---\n\n<!-- @meta{layout=big-number} -->\n\n- 42\n  - x\n', 'unknown-claim'), false);
  });
});

describe('lint-core: lexicon-single-letter-key is deprecated (2026-11-16-terms-registry.md)', () => {
  // A letter or digit key now applies only to the whole word (cadenza terms.ts `glyphs`), so the
  // hazard this warned about cannot happen and the deck linter no longer emits it.
  test('a single-letter, digit or non-ASCII letter key no longer warns', () => {
    for (const fm of ['e: EEK', '"2": two', 'é: ay']) {
      const findings = core.lintTextWith(`---\nterms:\n  ${fm}\n---\n\n# Deck\n`, vocab);
      assert.equal(findings.some((f) => f.rule === 'lexicon-single-letter-key'), false, fm);
    }
  });
});

describe('lint-core: big-number-hero-heading', () => {
  // big-number's required `number` slot is `ul > li:first-child`; a `#`/`##`
  // heading leaves it empty and the giant number renders blank.
  const bnVocab = { names: new Set(['big-number']), modifiers: new Set() };
  const hero = (src) => core.lintTextWith(FM + src, bnVocab).find((f) => f.rule === 'big-number-hero-heading');

  test('detector: heading + no top-level list item is the mistake; a list item is clean', () => {
    assert.equal(core.findBigNumberHeroInHeading('## 92%'), true);
    assert.equal(core.findBigNumberHeroInHeading('- 92%\n  - caption'), false);
    assert.equal(core.findBigNumberHeroInHeading('`eyebrow only`'), false); // no heading → not the mistake
    assert.equal(core.findBigNumberHeroInHeading(''), false);
    // A heading AND a list item present → the hero renders; not the mistake.
    assert.equal(core.findBigNumberHeroInHeading('## Aside\n\n- 92%\n  - caption'), false);
    // A `#` INSIDE a code fence (no real heading, no list) is not the mistake.
    assert.equal(core.findBigNumberHeroInHeading('```\n# not a heading\n```'), false);
  });

  test('warns when the hero is authored as a heading', () => {
    const f = hero('<!-- @meta{layout=big-number} -->\n\n## eudaimonia\n');
    assert.ok(f, 'a heading hero should warn');
    assert.equal(f.severity, 'warning');
    assert.equal(f.classToken, 'big-number');
  });

  test('clean when the hero is the first list item', () => {
    assert.equal(hero('<!-- @meta{layout=big-number} -->\n\n- 92%\n  - of the audience\n'), undefined);
  });

  test('clean for an empty stub (no heading) — a different, non-hero problem', () => {
    assert.equal(hero('<!-- @meta{layout=big-number} -->\n\n`just an eyebrow`\n'), undefined);
  });

  test('does not fire on non big-number slides', () => {
    assert.equal(hero('<!-- @meta{layout=content} -->\n\n## A normal heading\n'), undefined);
  });
});

describe('lint-core: a deck finish on a bookend is not a finding', () => {
  // `bookend-finish-contrast` was deleted: the wash-out it guarded is fixed in the
  // engine (#1656), and the "keep a bookend clean" note it was left as contradicted our
  // own presets, which put a finish behind the title slide on purpose.
  test('a title under a deck-wide finish lints clean', () => {
    const vocab = { names: new Set(['title']), modifiers: new Set(['silent']), finishNames: ['none', 'nimbus'] };
    const src = '---\nmarp: true\ntheme: indaco\nfinish: nimbus\n---\n\n<!-- @meta{layout=title, class=silent} -->\n\n# H\n';
    assert.equal(core.lintTextWith(src, vocab).find((f) => /bookend/.test(f.rule)), undefined);
  });
});

// `pagination: skip` / `hold` are Marp values Lattice does NOT implement: `truthy()` reads both as
// `false`, so the deck shows no page numbers at all. Front matter is the only place `paginate:`
// still means anything; a slide comment is `pagination-comment-retired` (below).
describe('pagination: skip / hold in front matter are flagged rather than silently downgraded', () => {
  const find = (src) => ruleFor(src, 'pagination-unsupported-value');

  test('`skip` is flagged against the front matter (slide 0, Diagnostics 1.0 §1), as a suggestion', () => {
    const f = find('---\npagination: skip\n---\n\n# A\n\n---\n\n## B.\n');
    assert.ok(f, 'expected pagination-unsupported-value');
    assert.equal(f.severity, 'suggestion');
    assert.equal(f.slide, 0);
    assert.match(f.message, /pagination: skip/);
    assert.match(f.fix, /pagination: false/);
  });

  test('`hold` names its own value', () => {
    const f = find('---\npagination: hold\n---\n\n# A\n');
    assert.ok(f);
    assert.match(f.message, /pagination: hold/);
  });

  test('`false` and `true` are NOT flagged', () => {
    assert.equal(find('---\npagination: false\n---\n\n# A\n'), undefined);
    assert.equal(find('---\npagination: true\n---\n\n# A\n'), undefined);
  });

  test('a slide comment is not this rule: it is the retired-comment rule', () => {
    const src = '---\npagination: true\n---\n\n# A\n\n---\n\n<!-- _paginate: skip -->\n\n## B.\n';
    assert.equal(find(src), undefined);
    assert.equal(ruleFor(src, 'pagination-comment-retired')?.slide, 2);
  });
});

// The owner's ruling (2026-10-20): page numbers are front matter plus the `no-pagination` /
// `with-pagination` classes plus the component manifest. A comment does nothing, so it is named.
describe('pagination-comment-retired', () => {
  const find = (src) => ruleFor(src, 'pagination-comment-retired');
  const deck = (body) => `---\nmarp: true\n---\n\n# A\n\n---\n\n${body}\n\n## B.\n`;

  test('`_paginate: true` is autofixable: on is the default', () => {
    // The rule's machine fix deletes the old comment's line. A record has no `paginate` field (`meta-record` reports one).
    const f = find(deck('<!-- _paginate: true -->'));
    assert.equal(f.severity, 'warning');
    assert.equal(f.slide, 2);
    assert.equal(f.autofixable, true);
  });

  test('`_paginate: false` on a bookend is autofixable: its manifest already hides the number', () => {
    const f = find(deck('<!-- @meta{layout=closing} -->\n<!-- _paginate: false -->'));
    assert.equal(f.autofixable, true);
    assert.match(f.fix, /already shows no page number/);
  });

  test('`_paginate: false` on a content slide is NOT autofixable: the class must be added', () => {
    const f = find(deck('<!-- @meta{layout=content} -->\n<!-- _paginate: false -->'));
    assert.equal(f.autofixable, undefined);
    assert.match(f.fix, /no-pagination/);
  });

  test('a copy quoted in a code sample on the same slide blocks the autofix, which would delete the copy', () => {
    const f = find(deck('<!-- _paginate: true -->\n\n```md\n<!-- _paginate: true -->\n```'));
    assert.ok(f);
    assert.equal(f.autofixable, undefined);
  });

  test('on a deck numbered off, `_paginate: true` is the author asking for a number: add the class, no autofix', () => {
    const f = find('---\nmarp: true\npagination: false\n---\n\n# A\n\n---\n\n<!-- _paginate: true -->\n\n## B.\n');
    assert.equal(f.autofixable, undefined);
    assert.match(f.fix, /with-pagination/);
  });

  test('`_paginate: true` on a bookend asks for the number its manifest drops: add with-pagination, no autofix', () => {
    const f = find(deck('<!-- @meta{layout=closing} -->\n<!-- _paginate: true -->'));
    assert.equal(f.autofixable, undefined);
    assert.match(f.fix, /with-pagination/);
    assert.match(f.message, /drops its number/);
  });

  // The rename hint was retired on 2026-11-23 to give back lint-core bytes (changelog.d/retire-old-rename-hints.removed.md):
  // the old class is still reported, as an unknown class, rather than accepted as a `no-*` switch.
  test('the retired `no-paginate` class is still reported, as an unknown class', () => {
    const f = core.lintTextWith(deck('<!-- @meta{layout=big-number, class=no-paginate} -->'), vocab).find((x) => x.classToken === 'no-paginate');
    assert.ok(f, 'the old class is reported');
    assert.equal(f.rule, 'unknown-class');
  });

  test('a plain `paginate:` comment is caught too, and a fenced one is not', () => {
    assert.ok(find(deck('<!-- paginate: false -->')));
    assert.equal(find(deck('```\n<!-- paginate: false -->\n```')), undefined);
  });
});

/**
 * Two shapes of `overflow-marker` that a deck should not carry.
 *
 * The level is an EXPORT setting, not a deck key — one deck source is previewed,
 * exported and printed, and those want three different answers
 * (engineering/decisions/2026-07-30-overflow-marker-register.md). The rules exist
 * because the alternative is silence, and silence on an inert setting is what the
 * move was meant to end.
 */
describe('lint-core: stray overflow-marker (an export setting, not a deck key)', () => {
  const fm = (body) => `---\nmarp: true\n${body}---\n\n# A\n`;
  const rules = (src) => core.lintTextWith(src, vocab).map((f) => f.rule);

  test('a front-matter key is flagged — nothing reads it', () => {
    const f = core.lintTextWith(fm('overflow-marker: off\n'), vocab).find((x) => x.rule === 'stray-overflow-marker');
    assert.ok(f, 'the dead key is named');
    assert.equal(f.severity, 'warning', 'a deletion, not a broken render');
    assert.match(f.fix, /when you export/, 'and it says where the setting actually lives');
  });

  // A same-named key nested under a mapping is different config, not this register.
  test('a NESTED key of the same name is not flagged', () => {
    assert.ok(!rules(fm('meta:\n  overflow-marker: off\n')).includes('stray-overflow-marker'));
  });

  test('a deck that says nothing is clean', () => {
    assert.deepEqual(rules(fm('')).filter((r) => r.startsWith('stray-')), []);
  });

  // The shape that used to change behavior, and still does downstream: Lattice
  // strips the block when rendering, but it survives into a Marp bundle built from
  // this source, where marp-cli's browser reads it.
  test('a PLANTED export-settings block is flagged', () => {
    const src = `${fm('')}\n<script type="application/lattice-export-settings">{"overflowMarker":"off"}</script>\n`;
    const f = core.lintTextWith(src, vocab).find((x) => x.rule === 'stray-export-settings');
    assert.ok(f, 'the planted block is named');
    assert.match(f.message, /copied from another export/);
    assert.match(f.fix, /Marp export/, 'and says why it still matters after the strip');
  });

  test('both shapes at once produce both findings', () => {
    const src = `${fm('overflow-marker: off\n')}\n<script type="application/lattice-export-settings">{"overflowMarker":"off"}</script>\n`;
    const found = rules(src).filter((r) => r.startsWith('stray-'));
    assert.deepEqual(found.sort(), ['stray-export-settings', 'stray-overflow-marker']);
  });
});

// An unterminated `<!--` is a PRIVACY trap on export, not only a rendering one: the note
// extractor's comment matcher requires a terminator, so `--strip-notes` finds no body to
// remove and the text ships verbatim in the shared file's embedded source. The author asked
// for the opposite. It is a lint finding rather than a scrub because making the strip match
// to EOF would delete the rest of the deck from the author's own source.
describe('lint-core: unterminated comment', () => {
	const vocab = {};
	const rules = (src) => core.lintTextWith(src, vocab).map((f) => f.rule);

	test('an unclosed comment is flagged as an error', () => {
		const src = '---\nmarp: true\n---\n\n# Q3\n\n<!-- Board only: 4.2M\n\n# Next\n';
		const f = core.lintTextWith(src, vocab).find((x) => x.rule === 'unterminated-comment');
		assert.ok(f, 'the unclosed comment is named');
		assert.equal(f.severity, 'error');
		assert.match(f.message, /ships inside any export that includes the deck's source, even with notes stripped/, 'and says why it matters on export, not just on screen');
		// A plain containment check, not a regex: this asserts the fix TEXT names the
		// terminator, and a `/-->/` literal here reads to a scanner (correctly) as an
		// HTML-comment matcher that forgets `--!>` — the very bug fixed elsewhere on this
		// branch. Nothing here parses HTML, so nothing here should look like it does.
		assert.ok(f.fix.includes('-->'), 'the fix names the terminator to add');
	});

	test('a well-formed comment is not flagged', () => {
		const src = '---\nmarp: true\n---\n\n# Q3\n\n<!-- Board only: 4.2M -->\n\n# Next\n';
		assert.ok(!rules(src).includes('unterminated-comment'));
	});

	test('the `--!>` terminator counts as closed, as it does in the parser', () => {
		const src = '---\nmarp: true\n---\n\n# Q3\n\n<!-- Board only: 4.2M --!>\n';
		assert.ok(!rules(src).includes('unterminated-comment'));
	});

	test('a hanging-indent comment is NOT flagged — its terminator line is indented', () => {
		// The rule originally ran against `withoutCodeBlocks`, which deletes every line
		// indented four spaces or more as an indented code block — taking the terminator of
		// an ordinary hanging-indent note with it. A well-formed comment then reported as
		// unterminated, at ERROR severity, claiming the author's notes would ship when they
		// asked to strip them. A false alarm about a privacy failure teaches authors to
		// distrust the strip, which is worse than the miss it was guarding against.
		const src = [
			'---', 'marp: true', '---', '', '# Q3', '',
			'<!-- Talk track:',
			'     open with the number, then the ask.',
			'     Keep it under two minutes. -->',
			'',
		].join('\n');
		assert.ok(!rules(src).includes('unterminated-comment'));
	});

	test('a fence whose markers OVERLAP cannot reconstitute one — the reason blanking replaced deleting', () => {
		// Deleting a multi-character marker in one pass can rebuild it from the text either
		// side: `<!<!----` loses the inner `<!--` and the halves close up into a fresh one, so
		// the detector sees a marker the masking believed it had removed and reports a
		// well-formed deck as leaking its notes. Blanking to spaces cannot do that. Reverting
		// `blank` to a deletion previously left all 117 tests in this file green.
		const src = ['---', 'marp: true', '---', '', '# Q3', '', '```html', '<!<!---- overlapping sample', '```', ''].join('\n');
		assert.ok(!rules(src).includes('unterminated-comment'));
	});

	test('a `<!--` inside a code fence is sample text, not a comment', () => {
		const src = ['---', 'marp: true', '---', '', '# Q3', '', '```html', '<!-- sample, deliberately unclosed', '```', ''].join('\n');
		assert.ok(!rules(src).includes('unterminated-comment'));
	});
});

// #1651 — a universal editorial modifier that has no host on this layout.
// `insight-*` and `no-note` are accepted everywhere (they are universals, and the
// manifest lists them among every component's effectiveVariants), but they only do
// something where the block they govern renders. On a `quote` neither does.
describe('lint-core: block-unsupported', () => {
  const bVocab = {
    names: new Set(['quote', 'content', 'cards-grid', 'math', 'inventory']),
    modifiers: new Set(['insight-key', 'insight-verdict', 'no-note', 'bare']),
  };
  const bu = (cls, body = '# H\n') =>
    core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=${cls}} -->\n\n${body}`, bVocab).filter((f) => f.rule === 'block-unsupported');

  test('flags insight-* on a quote — the case that opened the issue', () => {
    const f = bu('quote insight-key');
    assert.equal(f.length, 1);
    assert.equal(f[0].classToken, 'insight-key');
    assert.match(f[0].message, /does nothing here: quote doesn't show/);
  });

  test('flags no-note on a math slide too', () => {
    // (Was `quote` until 2026-11-20, when quote gained the note: its attribution is its anatomy and a second
    // paragraph is the note. `math` still claims both beats for its equation grid.)
    const f = bu('math no-note');
    assert.equal(f.length, 1);
    assert.equal(f[0].classToken, 'no-note');
  });

  test('flags BOTH when both are inert on the same slide', () => {
    assert.equal(bu('math insight-key no-note').length, 2);
  });

  test('stays silent where the block really renders', () => {
    assert.deepEqual(bu('content insight-key'), []);
    assert.deepEqual(bu('cards-grid no-note'), []);
    assert.deepEqual(bu('content insight-verdict no-note'), []);
  });

  test('handles a layout that takes one block and not the other', () => {
    // inventory renders a below-note but draws its trailing blockquote as its own insight treatment,
    // so an `insight-*` label has no Key Insight panel to rename there.
    assert.deepEqual(bu('inventory no-note'), []);
    assert.equal(bu('inventory insight-key').length, 1);
  });

  test('flags an authored `>` on an anchor, which takes no coda (owner, 2026-11-20)', () => {
    const v = { ...bVocab, names: new Set([...bVocab.names, 'title']), slotContract: require('../../../lib/authoring/slot-contract.generated.js') };
    const f = core.lintTextWith('---\nmarp: true\n---\n\n<!-- @meta{class=title} -->\n\n# Growth held.\n\n> Services filled the gap.\n', v)
      .filter((x) => x.rule === 'block-unsupported');
    assert.equal(f.length, 1);
    assert.match(f[0].message, /title takes no key insight or note/);
    // A `>` inside a code fence is code, and a quote's own quotation is its anatomy.
    const fenced = core.lintTextWith('---\nmarp: true\n---\n\n<!-- @meta{class=title} -->\n\n# T\n\n```\n> not a beat\n```\n', v)
      .filter((x) => x.rule === 'block-unsupported');
    assert.equal(fenced.length, 0);
    // …and a `>` inside a multi-line speaker note is not on the slide (adversarial checker on #3362).
    const noted = core.lintTextWith('---\nmarp: true\n---\n\n<!-- @meta{class=title} -->\n\n# T\n\n<!--\n> a quoted line in my notes\n-->\n', v)
      .filter((x) => x.rule === 'block-unsupported');
    assert.equal(noted.length, 0);
    // …and a blockquote whose first line is a bare `>` still draws its takeaway on the slide (checker on #3362).
    const bare = core.lintTextWith('---\nmarp: true\n---\n\n<!-- @meta{class=title} -->\n\n# T\n\n>\n> takeaway\n', v)
      .filter((x) => x.rule === 'block-unsupported');
    assert.equal(bare.length, 1);
    const q = core.lintTextWith('---\nmarp: true\n---\n\n<!-- @meta{class=quote} -->\n\n> A quotation.\n\n— Someone\n', { ...v, slotContract: v.slotContract })
      .filter((x) => x.rule === 'block-unsupported');
    assert.equal(q.length, 0);
  });

  test('citation-card: insight-* is inert until a second blockquote, since the first is the cited text', () => {
    // Its `coda.anatomy` keeps the FIRST blockquote as the card's own cited text; only a later one is the Key
    // Insight (2026-11-20-coda-and-marp-parity.md). Before anatomy, the layout withheld the beat outright.
    const v = { ...bVocab, names: new Set([...bVocab.names, 'citation-card']) };
    const run = (body) => core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=citation-card insight-key} -->\n\n${body}`, v)
      .filter((f) => f.rule === 'block-unsupported');
    const one = run('## Smith v. Jones\n\n> The court held the clause void.\n');
    assert.equal(one.length, 1);
    assert.equal(one[0].classToken, 'insight-key');
    assert.deepEqual(run('## Smith v. Jones\n\n> The court held the clause void.\n\n> Renegotiate before renewal.\n'), []);
    // A `>` inside a fence is code, not a second blockquote.
    assert.equal(run('## S\n\n> Held void.\n\n```\n> code\n```\n').length, 1);
    // None of these is a second blockquote (review of #3362, finding 8): a lazy continuation, a `>` in a list item,
    // a `>` inside a multi-line note.
    assert.equal(run('## S\n\n> Held\nvoid.\n> Still the same quote.\n').length, 1);
    assert.equal(run('## S\n\n> Held void.\n\n- Point\n  > nested\n').length, 1);
    assert.equal(run('## S\n\n> Held void.\n\n<!--\n> a note\n-->\n').length, 1);
    // …and these ARE a second blockquote (red team on #3362): one indented a space, and two split by a list item.
    assert.deepEqual(run('## S\n\n> Held void.\n\n > Renegotiate.\n'), []);
    assert.deepEqual(run('## S\n\n> Held void.\n- item\n> Renegotiate.\n'), []);
    // Two HTML blockquotes on consecutive lines are two blocks; the engine docks the second as the Key Insight.
    assert.deepEqual(run('## S\n\n<blockquote>Held void.</blockquote>\n<blockquote>Renegotiate.</blockquote>\n'), []);
  });

  test('split-panel pullquote: insight-* is inert with one blockquote, since the panel takes it (checker on #3362)', () => {
    const v = { ...bVocab, names: new Set([...bVocab.names, 'split-panel']), modifiers: new Set([...bVocab.modifiers, 'pullquote']) };
    const run = (body) => core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=split-panel pullquote insight-key} -->\n\n${body}`, v)
      .filter((f) => f.rule === 'block-unsupported' && f.classToken === 'insight-key');
    assert.equal(run('## H\n\n- A\n  - a\n\n> Quote.\n\n— Jane\n').length, 1);
    assert.deepEqual(run('## H\n\n> Quote.\n\n— Jane\n\n- A\n  - a\n\n> Takeaway.\n'), []);
  });

  test('quote: two paragraphs after the quotation warn that the second is a note (owner, D2 on #3362)', () => {
    const v = { ...bVocab };
    const q = (body) => core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=quote} -->\n\n${body}`, v).filter((f) => f.rule === 'quote-note');
    assert.equal(q('> We bought it for day one.\n\n— Jane Doe\n\nHead of Product, Pilot Team 3\n').length, 1);
    assert.deepEqual(q('> We bought it for day one.\n\n— Jane Doe, Head of Product\n'), []);
    // A sentence after the attribution is the note the rule exists for (the PR's own demo deck).
    assert.deepEqual(q('> We bought it for day one.\n\n— Jane Doe\n\nInterview conducted in March.\n'), []);
    // A lazy second line of the quotation, a note in speaker notes, and code are not paragraphs after it.
    assert.deepEqual(q('> We bought it\nfor day one.\n\n— Jane Doe\n\n<!--\nsay this slowly\n-->\n'), []);
    // Trailing whitespace, a tab included, does not hide a sentence's full stop (checker on cde848e).
    assert.deepEqual(q('> We bought it for day one.\n\n— Jane Doe\n\nInterview conducted in March.\t\n'), []);
    // The engine promotes the second paragraph only when it is the last block, and never under `no-note`.
    assert.deepEqual(q('> We bought it for day one.\n\n— Jane Doe\n\nHead of Product\n\nShe said it in 2019.\n'), []);
    const qn = (body) => core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=quote no-note} -->\n\n${body}`, v).filter((f) => f.rule === 'quote-note');
    assert.deepEqual(qn('> We bought it for day one.\n\n— Jane Doe\n\nHead of Product\n'), []);
    // The message quotes at most 40 characters of the paragraph, trimmed.
    const long = q('> We bought it for day one.\n\n— Jane Doe\n\nHead of Product, Pilot Team 3, North America Region \n');
    assert.equal(long.length, 1);
    assert.match(long[0].message, /^"Head of Product, Pilot Team 3, North Ame" renders/);
  });

  test('says nothing about a correctly-authored quote carrying no modifier', () => {
    assert.deepEqual(bu('quote', '> A quotation.\n\n— Someone\n'), []);
    assert.deepEqual(bu('quote bare', '> A quotation.\n\n— Someone\n'), []);
  });

  test('ignores a slide whose class names no known component', () => {
    assert.deepEqual(bu('insight-key'), []);
  });
});

describe('lint-core: author-script-defers (#1792)', () => {
  // The export captures at the load event and does not wait on author timers, so a slide
  // painted from a `setTimeout` ships empty. The render says so at capture; this rule says
  // it while the deck is still being written, and covers the one shape the render probe
  // structurally cannot see — a `<script type="module">`, where `document.currentScript` is
  // null and there is nobody to attribute the timer to.
  const deckWith = (script) => `${FM}# Deck\n\n---\n\n## Slide\n\n<div id="a">x</div>\n\n${script}\n`;

  test('flags an inline script that defers, and names the call and the slide', () => {
    const f = ruleFor(deckWith('<script>\nsetTimeout(function(){}, 400);\n</script>'), 'author-script-defers');
    assert.ok(f, 'a deferring inline script must be flagged');
    assert.equal(f.slide, 2, 'slide numbering follows the file convention, not a raw chunk index');
    assert.match(f.line, /setTimeout/);
    assert.match(f.message, /output will be missing/);
    assert.equal(f.severity, 'warning');
  });

  test('a synchronous script is NOT flagged — it lands in the export', () => {
    const src = deckWith('<script>\ndocument.getElementById("a").textContent = "now";\n</script>');
    assert.equal(ruleFor(src, 'author-script-defers'), undefined);
  });

  test('a `<script src>` is NOT flagged — all three shipped decks carry one', () => {
    // examples/gallery-jargon.md, diagram.gallery.md and the baseline gallery each embed
    // mermaid + lattice-runtime for the LIVE preview. Flagging src would fire on every one
    // of them, which is how a rule gets ignored.
    const src = deckWith('<script src="../mermaid-v11-min.js"></script>');
    assert.equal(ruleFor(src, 'author-script-defers'), undefined);
  });

  test('a module script that awaits IS flagged — the render probe cannot see this one', () => {
    const src = deckWith('<script type="module">\nawait fetch("./d.json");\n</script>');
    assert.ok(ruleFor(src, 'author-script-defers'), 'the static net exists for exactly this case');
  });

  test('a fenced code sample showing a timer is NOT flagged', () => {
    const src = `${FM}# Deck\n\n---\n\n## Slide\n\n\`\`\`html\n<script>\nsetTimeout(fn, 400);\n</script>\n\`\`\`\n`;
    assert.equal(ruleFor(src, 'author-script-defers'), undefined, 'this rule must not trip on its own documentation');
  });

  test('the inert export-settings block is left to its own rule', () => {
    const src = deckWith('<script type="application/lattice+json">{"then":"(not code)"}</script>');
    assert.equal(ruleFor(src, 'author-script-defers'), undefined, 'a JSON data block never executes');
  });

  // The rule used to match the whole element with one `<script …>…</script>` span, so the
  // end tag had a single spelling and every other spelling the HTML parser accepts walked
  // straight past it — a deck that ships empty and a rule that says nothing. These are the
  // spellings, and each one FAILED to flag before the span was replaced by a search.
  for (const [label, close] of [
    ['a space before the bracket', '</script >'],
    ['a newline before the bracket', '</script\n>'],
    ['a solidus, which the parser ignores', '</script/>'],
    ['a tab and an attribute the parser drops', '</script\tfoo>'],
  ]) {
    test(`an end tag with ${label} still closes the script, and the timer is still flagged`, () => {
      const f = ruleFor(deckWith(`<script>\nsetTimeout(fn, 400);\n${close}`), 'author-script-defers');
      assert.ok(f, `\`${close}\` ends a script element; the rule must read the body before it`);
      assert.match(f.line, /setTimeout/);
    });
  }

  test('`</scriptish>` is not an end tag, so the body runs on and is still read', () => {
    const f = ruleFor(deckWith('<script>\nsetTimeout(fn, 400);\n</scriptish>\n</script>'), 'author-script-defers');
    assert.ok(f, 'the terminator is `</script` followed by HTML whitespace, `/` or `>` — nothing else');
  });

  // HTML whitespace is TAB/LF/FF/SPACE (and CR, folded to LF before the tokenizer sees it).
  // JavaScript's `\s` is a much larger set, so a character class of `[\s/>]` ends the body
  // on runs a browser keeps inside it — truncating before the real code and saying nothing.
  // An NBSP is the one that matters: it is what survives a paste out of a document.
  for (const [label, ch] of [
    ['a non-breaking space', '\u00a0'],
    ['a vertical tab', '\u000b'],
    ['an en space', '\u2002'],
    ['a zero-width no-break space', '\ufeff'],
    ['a line separator', '\u2028'],
  ]) {
    test(`\`</script\` followed by ${label} is NOT an end tag, so the timer after it is still read`, () => {
      const src = deckWith(`<script>\nvar t = "</script${ch}>";\nsetTimeout(fn, 400);\n</script>`);
      const f = ruleFor(src, 'author-script-defers');
      assert.ok(f, 'the body runs past that run to the real end tag');
      assert.match(f.line, /setTimeout/);
    });
  }

  // An end tag may carry attributes, which the parser drops — and an attribute value may
  // contain an opening tag. Resuming the scan at the `<` of `</script` re-read that value
  // as a second element and flagged the prose after it.
  test('an opening tag inside the END tag\'s attributes does not open a phantom element', () => {
    const src = deckWith('<script>\nvar a=1;\n</script x="<script>">\nsetTimeout(fn, 400);');
    assert.equal(ruleFor(src, 'author-script-defers'), undefined,
      'setTimeout here is prose outside every script element');
  });

  // The rule reads MARKDOWN, and DEFERRAL_API_RE matches bare English words. Reading an
  // unclosed script to the end of the chunk — faithful to the parser — made ordinary deck
  // copy after a missing `</script>` report a `Worker` call the deck never made.
  test('an unclosed script does not turn the prose after it into a deferral finding', () => {
    const src = `${FM}# Deck\n\n---\n\n## Q3 headcount\n\n<script>\nconsole.log(1);\n\n- Worker productivity rose 12%\n- We await board sign-off\n`;
    assert.equal(ruleFor(src, 'author-script-defers'), undefined,
      'a rule that fires on legitimate prose is a rule authors learn to ignore');
  });

  // The span form advanced past the whole element for free. The search form has to set
  // lastIndex itself, and getting that wrong re-enters the body it just read, so one
  // element reports twice. (The quoted `<script>` is NOT a second element: in RAWTEXT only
  // `</script` ends the first one, which is why the deck below is one script, one finding.)
  test('an opening tag quoted inside a script body reports once, not twice', () => {
    const src = deckWith('<script>\ndocument.title = "<script>";\nsetTimeout(fn, 400);\n</script>');
    const found = core.lintTextWith(src, vocab).filter((f) => f.rule === 'author-script-defers');
    assert.equal(found.length, 1, 'the scan resumes after the element, not inside it');
  });
});

// A stray `]` right after a quoted part closes a bracketed list early, so the axis or key it
// names silently renders as text (followup 2462-p3; the two inputs are #2462's red-team typos).
describe('lint-core: a bracketed list closed early (bracket-list-closed-early)', () => {
  const qvocab = { ...vocab, names: new Set([...vocab.names, 'quadrant']) };
  const closed = (src) => core.lintTextWith(src, qvocab).filter((f) => f.rule === 'bracket-list-closed-early');
  const deck = (body) => `${FM}<!-- @meta{layout=quadrant} -->\n\n## Heading\n\n${body}\n\n- Top right\n  - a\n`;

  test('the two red-team typos warn, and the fix is the list the author meant', () => {
    const mid = closed(deck('`["Cost, excluding tax"]], Value]`'));
    assert.equal(mid.length, 1);
    assert.equal(mid[0].severity, 'warning');
    assert.match(mid[0].fix, /`\["Cost, excluding tax", Value\]`/);
    const end = closed(deck('`["Cost, excluding tax"]]`'));
    assert.equal(end.length, 1);
    assert.match(end[0].fix, /`\["Cost, excluding tax"\]`/);
  });

  test('a well-formed list, an unquoted `]]`, prose code and a code block stay silent', () => {
    for (const body of [
      '`["Cost, excluding tax", Value]`',
      '`["Cost, excluding tax"]`',
      '`[a]]`',
      'The array `[["a"], ["b"]]` is nested.',
      '```\n`["a"]], b]`\n```',
    ]) {
      assert.equal(closed(deck(body)).length, 0, body);
    }
  });

  test('a plain slide stays silent, and an escaped quote does not end the quoted part', () => {
    assert.equal(closed(`${FM}## Heading\n\n\`["a"]], b]\`\n`).length, 0, 'no component, no list position');
    assert.equal(closed(deck('`["a\\"] z", {b]`')).length, 0, 'the `]` sits inside the quoted part');
    const esc = closed(deck('`["a \\"b\\""]], c]`'));
    assert.equal(esc.length, 1);
    assert.match(esc[0].fix, /`\["a \\"b\\"", c\]`/);
  });

  test('linear on a long run of quotes and brackets', () => {
    // Work, not milliseconds (HARD RULE #32, F1): every regex it runs is linear by the census, and the
    // searches, copies and code-unit reads cover each character about 21 times (measured: 11 scanned, 10 read).
    // On this input the walker returns at the first quote, so the work is segno's `parseBracketList` and the
    // inline-span read; a search from every quote there (the mutation arm) covered 40,000 per character.
    // The walker's own `t[i]` reads are invisible to the count (test/helpers/work-count.js says why).
    const src = `\`[${'"a"]'.repeat(20_000)}]\`\n`;
    const { scanned, reads } = charReads(() => assertLinearRegexes(() => core.findStrayBracketAfterQuote(src)));
    assert.ok(scanned + reads <= 60 * src.length, `${scanned} scanned and ${reads} read for ${src.length}`);
  });
});

describe('lint-core: crowded circle / diamond pills (pill-shape-crowded)', () => {
  const crowded = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'pill-shape-crowded');
  const deck = (body) => `${FM}## Heading\n\n${body}\n`;

  test('the budget is one character, or a number up to two digits', () => {
    for (const ok of ['3', '!', '?', '%', 'W', '12', '99']) {
      assert.equal(core.pillFitsShape(ok), true, `${ok} fits`);
      assert.equal(crowded(deck(`\`{${ok}, circle}\` \`{${ok}, diamond}\``)).length, 0, `${ok} is not flagged`);
    }
    for (const bad of ['OK', 'AB', '1/2', 'WM', '100', 'NEW']) {
      assert.equal(core.pillFitsShape(bad), false, `${bad} does not fit`);
      assert.equal(crowded(deck(`\`{${bad}, circle}\` \`{${bad}, diamond}\``)).length, 2, `${bad} is flagged on both shapes`);
    }
  });

  test('it WARNS, names the span for the editor underline, and points at tag', () => {
    const [f] = crowded(deck('Status is `{WM, circle, c5}` today.'));
    assert.equal(f.severity, 'warning');
    assert.equal(f.span, '`{WM, circle, c5}`');
    assert.match(f.message, /too long for a circle/);
    assert.match(f.fix, /`tag`/);
  });

  test('word order does not hide it, and other shapes are not its business', () => {
    assert.equal(crowded(deck('`{WM, lg, c3, diamond}`')).length, 1);
    assert.equal(crowded(deck('`{WM, tag}` `{WM}` `{WM, chevron-right}`')).length, 0);
  });

  test('spans are found the way CommonMark finds them, which is how the engine decodes them', () => {
    // Double backticks DISPATCH (plugins.js), and a padded span loses one edge space.
    assert.deepEqual(crowded(deck('One ``{WM, circle}`` double')).map((f) => f.span), ['``{WM, circle}``']);
    assert.deepEqual(crowded(deck('x ` {AB, diamond} ` y')).map((f) => f.span), ['` {AB, diamond} `']);
    // An odd run pairs as CommonMark pairs it: the first span is code, the later one a pill.
    const odd = crowded(deck('Adjacent `{3, circle}``{WM, circle}` and a`{WM, circle}`b``'));
    assert.equal(odd.length, 1);
    assert.equal(odd[0].col, 'Adjacent `{3, circle}``{WM, circle}` and a'.length);
  });

  test('two identical crowded pills on a line carry their own columns', () => {
    const both = crowded(deck('x `{WM, circle}` y `{WM, circle}`'));
    assert.deepEqual(both.map((f) => f.col), [2, 19]);
  });

  test('a slide or deck that switches the grammar off by CLASS gets no finding', () => {
    assert.equal(crowded(`${FM}## A\n\n---\n\n<!-- @meta{class=inline-code-literal} -->\n\n## B \`{WM, circle}\`\n`).length, 0);
    assert.equal(crowded('---\nmarp: true\nclass: inline-code-literal\n---\n\n## B `{WM, circle}`\n').length, 0);
  });

  test('a hidden comment draws nothing; a header/footer directive comment does', () => {
    assert.equal(crowded(deck('<!-- note: speaker `{OK, circle}` -->')).length, 0);
    assert.equal(crowded(deck('<!-- @meta{footer="F `{OK, circle}`"} -->')).length, 1);
  });

  test('a front-matter footer pill reports as slide 0, where the editor finds the line', () => {
    const [f] = crowded('---\nmarp: true\nfooter: "F `{WM, circle}`"\n---\n\n## A\n\ntext\n');
    assert.equal(f.slide, 0);
    assert.equal(f.line, 'footer: "F `{WM, circle}`"');
  });

  test('blocks that render no inline markdown get no finding; the engine parser decides', () => {
    // Each case matches the engine's render: an indented code block and a raw HTML block
    // draw no pill, while a list continuation and a lazy paragraph line do.
    assert.equal(crowded(deck('text\n\n    indented `{ST, circle}` code')).length, 0, 'indented code block');
    assert.equal(crowded(deck('<p>raw `{RA, circle}` html</p>')).length, 0, 'raw HTML block');
    assert.equal(crowded(deck('$$\nx = `{B3, circle}`\n$$')).length, 0, 'display math');
    assert.equal(crowded(deck('- item\n\n    more `{LC, circle}` text')).length, 1, 'list continuation renders');
    assert.equal(crowded(deck('para\n    lazy `{LZ, circle}` line')).length, 1, 'lazy paragraph line renders');
    assert.equal(crowded(deck('<div>\n\ninside `{YZ, circle}` para\n\n</div>')).length, 1, 'markdown between HTML lines renders');
  });

  test('one glyph is one character, however many code points it takes', () => {
    for (const one of ['é', '👍🏽', '🇺🇸', '👨‍👩‍👧', '١٢']) assert.equal(core.pillFitsShape(one), true, one);
  });

  test('code, escapes and the literal register draw no pill, so they get no finding', () => {
    assert.equal(crowded(deck('```\n`{WM, circle}`\n```')).length, 0, 'fenced code is quoted material');
    assert.equal(crowded(deck('`\\{WM, circle}`')).length, 0, 'an escaped span is literal');
    assert.equal(crowded('---\nmarp: true\ninline-code: literal\n---\n\n## H\n\n`{WM, circle}`\n').length, 0, 'inline-code: literal draws no pills');
  });
});

describe('lint-core: a spark that renders as code (spark-literal)', () => {
  const literal = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'spark-literal');
  const deck = (body) => `${FM}## Heading\n\n${body}\n`;

  test('it WARNS with the kernel\'s own reason, and names the span for the underline', () => {
    const [f] = literal(deck('Revenue `~{1,200 1,450}` this year.'));
    assert.equal(f.severity, 'warning');
    assert.equal(f.span, '`~{1,200 1,450}`');
    assert.match(f.message, /`1,200` is not a number/);
    assert.match(f.fix, /\\~\{1,200 1,450\}/, 'the fix offers the escape');
  });

  test('a working spark, an escaped attempt and non-spark code are not its business', () => {
    assert.equal(literal(deck('`~{1 2 3, bar}` `\\~{1,2}` `~15` `{LIVE}` `~~x~~`')).length, 0);
  });

  test('a code block and a literal deck render no sparks, so they get no finding', () => {
    assert.equal(literal(deck('```\n`~{1,2}`\n```')).length, 0);
    assert.equal(literal(`---\nmarp: true\ninline-code: literal\n---\n\n## H\n\n\`~{1,2}\`\n`).length, 0);
  });

  test('every refusal the kernel makes has a reason the rule can show', () => {
    for (const bad of ['~{1 2, bar, end}', '~{72%, bar}', '~{1 2, c13}', '~{5}']) {
      assert.equal(literal(deck(`\`${bad}\``)).length, 1, bad);
    }
  });
});

// #2519's follow-up: a pill label holding a reserved character (`|` `=` `[` `]` `{`) stopped
// rendering when pills moved onto Segno (#2513), and lint said nothing.
describe('lint-core: a pill whose label needs quoting renders as code (pill-literal)', () => {
  const literal = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'pill-literal');
  const deck = (body) => `${FM}## Heading\n\n${body}\n`;

  test('it WARNS with the kernel\'s reason and the quoted spelling that renders', () => {
    const [f] = literal(deck('Status `{A|B, tag, c4}` today.'));
    assert.equal(f.severity, 'warning');
    assert.equal(f.span, '`{A|B, tag, c4}`');
    assert.match(f.message, /"\|" is reserved/);
    assert.match(f.message, /`\{"A\|B", tag, c4\}` renders/);
  });

  test('each reserved character a label can hold is caught', () => {
    for (const bad of ['{A|B}', '{a=b}', '{x[1]}', '{x]}', '{a{b}', '{5" screen}']) {
      assert.equal(literal(deck(`\`${bad}\``)).length, 1, bad);
    }
  });

  test('a quote in the label is escaped in the suggestion, which itself renders', () => {
    // `{5" screen}` was a pill before #2513 (the PR's checker); the suggestion must be one too.
    const [f] = literal(deck('`{5" screen, tag}`'));
    assert.match(f.message, /`\{"5\\" screen", tag\}` renders/);
  });

  test('two records that open and close the span are not one pill, and a nested group is no label', () => {
    // From the decision notes (the PR's checker): set notation and template braces, where the
    // first suggestion pasted a quote across two records.
    assert.equal(literal(deck('`{frame.cells} ∩ {slots}` `{A}{B}` `{{}}` `{[a, b]}`')).length, 0);
  });

  test('component records, quoted labels, working pills and escapes are not its business', () => {
    // A chart point and a journey step are brace records the COMPONENT reads; flagging them
    // flagged 556 correct spans in the shipped decks.
    assert.equal(literal(deck('`{3, 70}` `{who=team, mood=2}` `{"A|B"}` `{BETA, tag}` `\\{A|B}` `{x}`')).length, 0);
  });

  test('a code block and a literal deck render no pills, so they get no finding', () => {
    assert.equal(literal(deck('```\n`{A|B}`\n```')).length, 0);
    assert.equal(literal(`---\nmarp: true\ninline-code: literal\n---\n\n## H\n\n\`{A|B}\`\n`).length, 0);
  });
});

describe('lint-core: typed shape glyphs (rule 15, HARD RULE #29)', () => {
  const glyphs = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'typed-shape-glyph');
  const slide = (cls, body) => `${FM}<!-- @meta{class=${cls}} -->\n\n## Heading\n\n${body}\n`;

  test('it WARNS and never errors — coaching is the policy, not a soft touch', () => {
    const found = glyphs(slide('cards-grid', '- Ship it ✓'));
    assert.equal(found.length, 1);
    assert.equal(found[0].severity, 'warning');
  });

  test('one finding per LINE, not per glyph', () => {
    // Four checks in one comparison row is ONE decision. Four warnings on one
    // row is the noise that teaches people to pass --quiet.
    const found = glyphs(slide('cards-grid', '| Speed | ✓ | ✗ | ✓ | ✓ |'));
    assert.equal(found.length, 1);
    assert.match(found[0].message, /✓ ✗/);
  });

  test('a table cell is pointed at `[x]` AND at `state-cells`', () => {
    const [found] = glyphs(slide('cards-grid', '| Speed | ✓ |'));
    assert.match(found.fix, /\[x\]/);
    assert.match(found.fix, /state-cells/);
  });

  test('a slide that already decodes cells is not told to add the modifier', () => {
    const [found] = glyphs(slide('cards-grid state-cells', '| Speed | ✓ |'));
    assert.match(found.fix, /already reads them/);
    assert.doesNotMatch(found.fix, /add `state-cells`/);
  });

  test('a retired quadrant arrow eyebrow IS flagged — the carve-out is gone', () => {
    // The arrow was quadrant's axis delimiter and was exempt. The axis is now a
    // bracketed list (`[{Effort, 0..10}, {Reach, 0..100}]`), which has no glyph
    // in it, so the arrow is a typed glyph like any other — and the retired
    // eyebrow gets its own `quadrant-retired-axis` error with the rewrite.
    const [found] = glyphs(`${FM}<!-- @meta{layout=quadrant} -->\n\n\`Effort 0–10 → Reach 0–100\`\n\n## Heading\n`);
    assert.ok(found);
  });

  test('the bracketed quadrant axis carries no glyph to flag', () => {
    assert.deepEqual(glyphs(`${FM}<!-- @meta{layout=quadrant} -->\n\n\`[{Effort, 0..10}, {Reach, 0..100}]\`\n\n## Heading\n`), []);
  });

  test('prose falls back to the table\'s own per-glyph coaching', () => {
    const [found] = glyphs(slide('cards-grid', '- The plan → the outcome'));
    assert.match(found.fix, /write (a|the) word/i);
  });

  test('the arrow coaching does NOT promise ASCII `->`', () => {
    // It was drafted that way and it was false: markdown-it escapes `->` to
    // `-&gt;` inside a code span, so no transform ever saw the ASCII arrow.
    const [found] = glyphs(slide('cards-grid', '- The plan → the outcome'));
    assert.doesNotMatch(found.fix, /accepts ASCII/);
  });

  test('a fenced block is quoted material and is left alone', () => {
    // examples/content-capacity.md quotes the CLI's own overflow warning
    // verbatim, and the CLI really does print `⚠`. "Fixing" it would make the
    // deck lie about what the tool prints.
    const src = `${FM}<!-- @meta{layout=cards-grid} -->\n\n## Heading\n\n\`\`\`text\n⚠ deck.md · slide 4 · capacity-overflow\n\`\`\`\n`;
    assert.deepEqual(glyphs(src), []);
  });

  test('an INLINE code span is still in scope — it is set on the slide', () => {
    assert.equal(glyphs(slide('cards-grid', '- The `A → B` handoff')).length, 1);
  });

  test('punctuation the house actually uses is never flagged', () => {
    const src = slide('cards-grid', '- Q1–Q2 · 2×2 · “quoted” · ±0.4 · 90° — and an ellipsis…');
    assert.deepEqual(glyphs(src), []);
  });

  test('the finding carries the slide number and the offending line', () => {
    const [found] = glyphs(slide('cards-grid', '- Ship it ✓'));
    assert.equal(found.slide, 1);
    assert.equal(found.line, '- Ship it ✓');
  });
});

describe('lint-core: web-image (rule 12d, security spine S1)', () => {
  // A Markdown image from another site: the render shows a placeholder until the reader loads the site, and the
  // CLI export leaves it out. The lint reads the SOURCE with the engine's own Markdown parser and asks the
  // renderer's own `webOrigin`, so the two agree without either reading the other.
  const F = '```';
  const all = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'web-image');

  test('flags an inline image, a bg image and a reference definition, each on its own line and slide', () => {
    const src = `${FM}## One\n\nText first.\n![Team](https://images.example.com/a.png)\n\n---\n\n![bg left](//cdn.example.net/b.jpg)\n\n---\n\n![r][pic]\n\n---\n\n[pic]: https://img.example.org/c.png\n`;
    const got = all(src);
    assert.deepEqual(got.map((f) => [f.slide, f.line, f.severity]), [
      [1, '![Team](https://images.example.com/a.png)', 'warning'],
      [2, '![bg left](//cdn.example.net/b.jpg)', 'warning'],
      [3, '![r][pic]', 'warning'],
    ]);
    assert.match(got[0].message, /https:\/\/images\.example\.com/);
    // A Marp `![bg]` is an ordinary picture since the engine break (2026-11-13), so it is named as one.
    assert.match(got[1].message, /^This image loads from another site \(https:\/\/cdn\.example\.net\)/);
    assert.match(got[0].fix, /relative path/);
    // `chunkLine` places the finding where `applyFix` and the Squadra bridge look for it.
    const lines = src.split('\n');
    const fmEnd = lines.indexOf('---', 1);
    assert.equal(lines[fmEnd + 1 + got[0].chunkLine], got[0].line);
  });

  test('silent on what is not a web image: links, code, comments, local and embedded pictures, other front matter', () => {
    const src = [
      `---\nmarp: true\ntheme: indaco\ndescription: "![x](https://fm.example/a.png)"\n---\n`,
      '[a link](https://example.com/page) and `![code](https://code.example/a.png)`',
      '',
      `${F}md\n![fenced](https://fence.example/a.png)\n${F}`,
      '',
      '<!-- ![note](https://note.example/a.png) -->',
      '',
      '![rel](logo.png) ![data](data:image/png;base64,AAAA) ![sample](sample:logo-acme-mark.svg) ![file](file:///tmp/a.png)',
      '',
      '&#33;[entity](https://entity.example/a.png)',
      '',
    ].join('\n');
    assert.deepEqual(all(src), []);
  });

  test('flags a web image in the chrome: front-matter header or footer, or a slide\'s directive comment', () => {
    const src = `---\nmarp: true\ntheme: indaco\nfooter: "![f](https://foot.example/a.png)"\n---\n\n# A\n\n---\n\n<!-- @meta{header=\"![h](//head.example/b.png)\"} -->\n\n# B\n`;
    assert.deepEqual(all(src).map((f) => [f.slide, f.line]), [
      [0, 'footer: "![f](https://foot.example/a.png)"'],
      [2, '<!-- @meta{header="![h](//head.example/b.png)"} -->'],
    ]);
    assert.match(all(src)[0].message, /^This image in the deck's footer loads/);
  });

  test('lint warns on exactly the images the renderer blocks, each run alone', () => {
    const engine = require('../../../lib/engine/index.js');
    const { blockWebImages } = require('../../../lib/core/remote-ref.js');
    // The chrome cases are the engine's own rules: a reference never resolves in a header (chrome renders with no
    // references), and a directive comment inside a paragraph sets nothing.
    const src = `---\nmarp: true\ntheme: indaco\nheader: "![h](https://g.example/5.png)"\n---\n\n## A\n\n![a](https://a.example/1.png) ![b](//b.example/2.png) [link](https://c.example/)\n\n![rel](x.png) ![d](data:image/gif;base64,R0lGOD)\n\n---\n\n![bg](https://e.example/3.jpg)\n\n![r][ref]\n\n<!-- @meta{footer=\"![x][ref]\"} -->\n\nText <!-- @meta{footer=\"![y](https://i.example/7.png)\"} --> here.\n\n[ref]: HTTP://F.example/4.png\n`;
    const { blocked } = blockWebImages(engine.render(src, 'indaco').html, []);
    // Compared as ADDRESSES, each once: the render draws the front-matter header on each slide, and lint reports its one
    // line once. The address is read back from the finding's own line (or, for a reference, from its definition).
    const rendered = [...new Set(blocked.map((b) => b.url.toLowerCase()))].sort();
    const linted = all(src);
    assert.equal(linted.length, 5);
    assert.deepEqual([...new Set(linted.map((f) => f.message.match(/\((https?:\/\/[^)]+)\)/)[1]))].sort(), ['https://a.example', 'https://b.example', 'https://e.example', 'http://f.example', 'https://g.example'].sort());
    assert.deepEqual(rendered, ['//b.example/2.png', 'http://f.example/4.png', 'https://a.example/1.png', 'https://e.example/3.jpg', 'https://g.example/5.png']);
  });

  test('the review\'s cases: a table cell, CR-only line endings, several `![bg]` pictures, a code span holding `![`', () => {
    // A table cell's inline token has no line map; it takes the row's.
    assert.deepEqual(all(`${FM}| a | b |\n|---|---|\n| ![a](https://t.example/1.png) | x |\n`).map((f) => f.line), ['| ![a](https://t.example/1.png) | x |']);
    // markdown-it folds a bare CR into a line break, so the rule counts lines on the same text and does not throw.
    assert.deepEqual(all('---\rmarp: true\r---\r\r![a](https://cr.example/1.png)\r').map((f) => f.line), ['![a](https://cr.example/1.png)']);
    // Every `![bg]` is an ordinary picture since the engine break (2026-11-13), so each one loads and each is reported.
    assert.deepEqual(all(`${FM}![bg](https://a.example/1.png) ![bg](https://b.example/1.png)\n\n![bg](https://c.example/1.png)\n`).map((f) => f.message.match(/\((https?:\/\/[^)]+)\)/)[1]), ['https://a.example', 'https://b.example', 'https://c.example']);
    // The k-th `![` is not the k-th image when a code span holds one; the line that holds the address wins.
    assert.deepEqual(all(`${FM}a \`![x]\` here\nand ![a](https://m.example/1.png)\n`).map((f) => f.line), ['and ![a](https://m.example/1.png)']);
  });

  test('a warning, never an error: the render already blocks', () => {
    for (const f of all(`${FM}![a](https://a.example/1.png)\n`)) assert.equal(f.severity, 'warning');
  });
});

describe('lint-core: shell-fence-is-script (rule 12b)', () => {
  // The tag that makes highlighting look broken while every renderer behaves.
  // `shell` / `console` / `shellsession` are highlight.js's terminal-SESSION
  // grammar; the same eleven-line script measured 15 highlight spans as ```sh
  // and 2 as ```shell on every render path.
  const F = '```';
  const slide = (tag, ...body) => `${FM}<!-- @meta{layout=code} -->\n\n## A block.\n\n${F}${tag}\n${body.join('\n')}\n${F}\n`;

  test('flags a script tagged with a session grammar', () => {
    const f = ruleFor(slide('shell', '#!/bin/sh', 'set -eu'), 'shell-fence-is-script');
    assert.ok(f, 'expected a finding');
    assert.equal(f.severity, 'info');
    assert.equal(f.classToken, 'shell');
    assert.match(f.fix, /```bash/);
  });

  test('info, not a warning — the tag is legal and the render is correct', () => {
    const findings = core.lintTextWith(slide('shell', 'set -eu'), vocab);
    assert.equal(findings.filter((x) => x.rule === 'shell-fence-is-script' && x.severity !== 'info').length, 0);
  });

  test('silent on a genuine transcript', () => {
    assert.equal(ruleFor(slide('console', '$ ./deploy.sh', 'ok'), 'shell-fence-is-script'), undefined);
  });

  test('silent on a script already tagged bash / sh / zsh', () => {
    for (const tag of ['bash', 'sh', 'zsh']) {
      assert.equal(ruleFor(slide(tag, '#!/bin/sh', 'set -eu'), 'shell-fence-is-script'), undefined, tag);
    }
  });

  test('fires regardless of the slide component — it is a fence rule, not a layout rule', () => {
    const src = `${FM}## No class directive here.\n\n${F}shell\nset -eu\n${F}\n`;
    assert.ok(ruleFor(src, 'shell-fence-is-script'), 'a slide with no _class directive is still linted');
  });
});

describe('lint-core: focus and track rules run on a slide with no class', () => {
  // These four rules read their own directives, not the class, so a class-less slide
  // gets them too. A bare deck-wide `track:` is the case track-directive exists for.
  const bare = (dir) => `${FM}${dir}\n\n## Head\n\nA claim.\n`;
  test('a bare `track:` is flagged', () => {
    assert.ok(ruleFor(bare('<!-- @meta{track="A | [B]", carry} -->'), 'track-directive'));
  });
  test('`_track` off a topic slide is flagged', () => {
    assert.match(ruleFor(bare('<!-- @meta{track="A | [B]"} -->'), 'track-directive').message, /not `topic`/);
  });
  test('a malformed `_focus` is flagged', () => {
    assert.ok(ruleFor(bare('<!-- @meta{focus=rows 4} -->'), 'focus-spec'));
  });
  test('an unknown `_focusStyle` is flagged', () => {
    assert.ok(ruleFor(bare('<!-- @meta{focus-style=glow} -->'), 'focus-style'));
  });
  test('a malformed `_focusSteps` is flagged', () => {
    assert.ok(ruleFor(bare('<!-- @meta{focus-steps="row 1 | rows 2"} -->'), 'focus-steps'));
  });
  test('a well-formed class-less slide stays silent', () => {
    const rules = core.lintTextWith(bare('<!-- @meta{focus=row 2} -->'), vocab).map((f) => f.rule);
    for (const r of ['track-directive', 'focus-spec', 'focus-style', 'focus-steps']) assert.ok(!rules.includes(r), r);
  });
});

describe("lint-core: the topic anchor's `_track` override", () => {
  // The `topic` anchor derives its sibling track from every topic slide's own
  // `<h2>`; `_track` overrides that. Both failures below are SILENT on the
  // rendered slide — a band that never draws, or one with no column lit — which
  // is why they are caught in the linter rather than left to a reviewer's eye.
  const tv = { names: new Set(['topic', 'content']), modifiers: new Set(['dark', 'fact']) };
  const rule = (src, name) => core.lintTextWith(src, tv).find((f) => f.rule === name);
  const topic = (...lines) => `${FM}<!-- @meta{layout=topic} -->\n${lines.join('\n')}\n\n## Payback\n\nA claim.\n`;

  test('silent on a well-formed override', () => {
    const src = topic('<!-- @meta{track="Cost to win | Lifetime value | [Payback]"} -->');
    assert.equal(rule(src, 'track-directive'), undefined);
    assert.equal(rule(src, 'track-list'), undefined);
  });

  test('silent on a slide that derives — no directive is the normal case', () => {
    assert.equal(rule(topic(), 'track-directive'), undefined);
  });

  test('flags an override that marks no current topic', () => {
    const f = rule(topic('<!-- @meta{track="Cost to win | Lifetime value"} -->'), 'track-directive');
    assert.ok(f, 'expected a finding');
    assert.equal(f.severity, 'warning');
    assert.match(f.message, /no current topic/);
    assert.match(f.fix, /square brackets/);
  });

  test('flags a scale of one — it draws no track at all', () => {
    const f = rule(topic('<!-- @meta{track="[Payback]"} -->'), 'track-directive');
    assert.ok(f, 'expected a finding');
    assert.match(f.message, /one label/);
  });

  test('flags `_track` on `topic fact` — it draws nothing AND costs the siblings', () => {
    // `fact` is one flat canvas and its CSS drops the track, so the directive
    // renders nothing — while still opting the slide out of derivation, which
    // removes this topic's name from every sibling's scale. Silent both ways.
    const src = `${FM}<!-- @meta{layout=topic, class=fact} -->\n<!-- @meta{track="A | [B]"} -->\n\n## Alpha\n\nA claim.\n`;
    const f = rule(src, 'track-directive');
    assert.ok(f, 'expected a finding');
    assert.match(f.message, /shows nothing on `topic fact`/);
    assert.match(f.fix, /Remove `_track`/);
  });

  test('flags `_track` on a slide that is not a topic anchor', () => {
    const src = `${FM}<!-- @meta{layout=content} -->\n<!-- @meta{track="A | [B]"} -->\n\n## A heading.\n\nText.\n`;
    const f = rule(src, 'track-directive');
    assert.ok(f, 'expected a finding');
    assert.match(f.message, /not `topic`/);
  });

  test('flags the RETIRED authored-list override, and names the directive', () => {
    // A deck written against the old contract still renders — the list as
    // content, plus a derived track below it. Warn and coach; never refuse.
    const f = rule(topic('', '- Cost to win', '- Lifetime value', '- **Payback**'), 'track-list');
    assert.ok(f, 'expected a finding');
    assert.equal(f.severity, 'warning');
    assert.equal(f.line, '- Cost to win');
    assert.match(f.fix, /_track:/);
  });

  test('a fenced list is not a list — the rule reads past code blocks', () => {
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## Payback\n\n\`\`\`text\n- Cost to win\n\`\`\`\n`;
    assert.equal(rule(src, 'track-list'), undefined);
  });

  /* ── what the two rules must READ ──────────────────────────────────────────
   * Each of these shipped a finding that was FALSE about what the renderer did,
   * which trains an author to ignore the rule. They are pinned by the behavior a
   * reader would see, not by the matcher that produces it.
   */
  test('the LIVE directive is the last one — the engine resolves last-wins', () => {
    // Measured: `render()` stamps data-track="B | [C]" here. Reading the first
    // warned "a scale of one … NO track is drawn" about a slide that drew one.
    const src = topic('<!-- @meta{track=A} -->', '<!-- @meta{track="B | [C]"} -->');
    assert.equal(rule(src, 'track-directive'), undefined);
  });

  test('a directive inside a FENCE is an example, not a directive', () => {
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## B\n\n\`\`\`\n<!-- @meta{track=A} -->\n\`\`\`\n`;
    assert.equal(rule(src, 'track-directive'), undefined);
  });

  test('a label carrying `>` is still read — both silent failures stay catchable', () => {
    // `[^>]*?` could not cross a `>`, so the rule simply did not match, and the
    // two arms it exists to catch went unreported on exactly the labels most
    // likely to be malformed.
    assert.match(rule(topic('<!-- @meta{track="a > b"} -->'), 'track-directive').message, /one label/);
    assert.match(rule(topic('<!-- @meta{track="a > b | c"} -->'), 'track-directive').message,
      /no current topic/);
    assert.equal(rule(topic('<!-- @meta{track="a > b | [C]"} -->'), 'track-directive'), undefined);
  });

  /* ── THE SUBSET TABLE ────────────────────────────────────────────────────────
   * THE CONTRACT IS ONE-SIDED, and that is the point. Six review rounds each
   * found a shape where a rule written to AGREE with the renderer did not —
   * in both directions, every time. The rule is now a deliberate SUBSET of the
   * engine (see `liveTrackDirective`), so the assertion is one-sided too:
   *
   *   · NEVER a false positive — every shape the linter warns about is one the
   *     engine really applies, and really applies degenerately. This is the arm
   *     that bites, and it is checked against `render()` itself rather than
   *     against anyone's model of markdown-it.
   *   · Silence is allowed. The shapes where the engine applies and the rule says
   *     nothing are listed by name below, so the cost is a written-down list
   *     rather than a surprise, and adding to it is a visible diff.
   *
   * A new shape is a new row, not a new round.
   */
  test('the linter never warns about a directive the ENGINE did not apply', () => {
    const { render } = require('../../../lib/engine');
    const { parseTrackSpec, MIN_TRACK_LABELS: MIN } = require('../../../lib/core/track-spec');
    const D = '<!-- @meta{layout=topic} -->\n';
    const H = '\n## T\n\n';
    // Every row measured through the real engine. Four review rounds each found a
    // shape this rule got wrong — in BOTH directions — so the contract is data:
    // the linter must warn exactly when the engine applies a DEGENERATE `_track`.
    const SHAPES = {
      'line start': `${D}<!-- @meta{track=A} -->\n\n## T\n`,
      'three-space indent': `${D}${H}   <!-- @meta{track=A} -->\n`,
      'four-space indent (code)': `${D}${H}    <!-- @meta{track=A} -->\n`,
      // A comment in a blockquote or list item is still its own `html_block`.
      blockquote: `${D}${H}> <!-- @meta{track=A} -->\n`,
      'blockquote, four spaces': `${D}${H}>    <!-- @meta{track=A} -->\n`,
      'blockquote, five spaces (code)': `${D}${H}>     <!-- @meta{track=A} -->\n`,
      'nested blockquote': `${D}${H}> > <!-- @meta{track=A} -->\n`,
      'nested blockquote, wide': `${D}${H}> >    <!-- @meta{track=A} -->\n`,
      bullet: `${D}${H}- <!-- @meta{track=A} -->\n`,
      'bullet, four spaces': `${D}${H}-    <!-- @meta{track=A} -->\n`,
      'bullet, five spaces (code)': `${D}${H}-     <!-- @meta{track=A} -->\n`,
      'star bullet': `${D}${H}* <!-- @meta{track=A} -->\n`,
      'plus bullet': `${D}${H}+ <!-- @meta{track=A} -->\n`,
      'ordered item': `${D}${H}1. <!-- @meta{track=A} -->\n`,
      'blockquote then bullet': `${D}${H}> - <!-- @meta{track=A} -->\n`,
      'bare tab (code)': `${D}${H}\t<!-- @meta{track=A} -->\n`,
      'bullet then tab': `${D}${H}-\t<!-- @meta{track=A} -->\n`,
      // An `html_block` runs to the END OF ITS LINE, so trailing prose makes the
      // token something `readDirectiveComment` rejects.
      'trailing text': `${D}${H}<!-- @meta{track=A} --> tail\n`,
      'trailing text, two labels': `${D}${H}<!-- @meta{track="A | B"} --> tail\n`,
      'an arrow inside a label': `${D}${H}<!-- @meta{track=a} --> b | [C] -->\n`,
      // A type-6 block runs to a blank line; the comment inside is its content.
      'inside a div block': `${D}${H}<div>\n<!-- @meta{track=A} -->\n</div>\n`,
      'after a p block': `${D}${H}<p>x</p>\n<!-- @meta{track=A} -->\n`,
      // An empty value is skipped by the engine, so the DERIVED track still draws.
      'empty value': `${D}${H}<!-- @meta{track=""} -->\n`,
      'in a paragraph': `${D}${H}Some text <!-- @meta{track=A} -->\n`,
      'inline code': `${D}${H}\`<!-- @meta{track=A} -->\`\n`,
      'nested in another comment': `${D}<!-- outer <!-- _track: A --> tail -->\n\n## T\n`,
      'after an unclosed comment': `${D}${H}<!-- oops\n\n<!-- _track: A -->\n`,
      'fenced example': `${D}${H}\`\`\`\n<!-- @meta{track=A} -->\n\`\`\`\n`,
      'fence inside a comment': `${D}${H}<!--\n\`\`\`\nnote\n-->\n\n<!-- @meta{track=A} -->\n`,
      'uppercase _TRACK': `${D}<!-- _TRACK: A -->\n\n## T\n`,
      'no spaces at all': `${D}<!-- @meta{track=A} -->\n\n## T\n`,
      'two directives, last wins': `${D}<!-- @meta{track=A} -->\n<!-- @meta{track="B | [C]"} -->\n\n## T\n`,
      // Consecutive comment lines each open their own token — this must NOT be
      // mistaken for "inside an open HTML block".
      'after another directive': `${D}<!-- @meta{footer=x} -->\n<!-- @meta{track=A} -->\n\n## T\n`,
      'CRLF throughout': `${D.replace(/\n/g, '\r\n')}<!-- @meta{track=A} -->\r\n\r\n## T\r\n`,
      // A MARKER NEEDS ITS SEPARATOR. `-<!--` is not a list item, so the engine
      // reads nothing; an earlier scanner defaulted the character after the
      // marker to a space and warned about 174 prefixes like these.
      'bullet, no separator': `${D}${H}-<!-- @meta{track=A} -->\n`,
      'star, no separator': `${D}${H}*<!-- @meta{track=A} -->\n`,
      'plus, no separator': `${D}${H}+<!-- @meta{track=A} -->\n`,
      'ordered, no separator': `${D}${H}1.<!-- @meta{track=A} -->\n`,
      'indent then bullet, no separator': `${D}${H} -<!-- @meta{track=A} -->\n`,
      'blockquote then bullet, no separator': `${D}${H}> -<!-- @meta{track=A} -->\n`,
      // A type-1 raw-text block runs to its CLOSING TAG, straight through blank
      // lines — which the blank-line back-scan this replaced could not see.
      'inside <pre>': `${D}${H}<pre>\n\n<!-- @meta{track=A} -->\n\n</pre>\n`,
      'inside <script>': `${D}${H}<script>\n<!-- @meta{track=A} -->\n</script>\n`,
      'inside <style>': `${D}${H}<style>\n<!-- @meta{track=A} -->\n</style>\n`,
      'after a closed <pre>': `${D}${H}<pre>x</pre>\n\n<!-- @meta{track=A} -->\n`,
      // A type-2 block ends at its own `-->`, so a MULTI-LINE speaker note — the
      // commonest multi-line comment in a deck — does not swallow what follows.
      'after a multi-line note': `${D}${H}<!--\nnote\n-->\n<!-- @meta{track=A} -->\n`,
      // A whitespace-only line is a blank line, so it closes a type-6 block.
      'after a div, spaces-only line between': `${D}${H}<div>x</div>\n   \n<!-- @meta{track=A} -->\n`,
      // `<3` is not a tag, so the line is a paragraph — and a comment interrupts
      // a paragraph.
      'after `<3 you`': `${D}${H}<3 you\n<!-- @meta{track=A} -->\n`,
      // FOUR COLUMNS, not four characters. A space then a tab is four columns of
      // indent — indented code — but it does not match `withoutCodeBlocks`'s
      // `^(?: {4}|\t)`, so these are the only rows that reach the scanner's own
      // leading bound. Without them, widening that bound to four passes.
      'space then tab (code)': `${D}${H} \t<!-- @meta{track=A} -->\n`,
      'two spaces then tab (code)': `${D}${H}  \t<!-- @meta{track=A} -->\n`,
      'three spaces then tab (code)': `${D}${H}   \t<!-- @meta{track=A} -->\n`,
    };
    // The rule reads the deck model's comment blocks (Segno P3), so it is no longer a subset: every shape the
    // engine applies degenerately warns. The two families this list used to carry (a directive inside a
    // container, one after a block that closed above it) were the price of the line model it replaced.
    const EXPECTED_QUIET = [];
    const misses = [];
    const quiet = [];
    for (const [what, body] of Object.entries(SHAPES)) {
      const out = render(FM + body, {});
      const html = typeof out === 'string' ? out : out.html;
      const attr = (html.match(/data-track="([^"]*)"/) || [])[1];
      let shouldWarn = false;
      if (attr !== undefined) {
        // The attribute is HTML-escaped; the rule reads raw source.
        const raw = attr.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
        const { labels, current } = parseTrackSpec(raw);
        shouldWarn = labels.length < MIN || current === -1;
      }
      const fired = Boolean(rule(FM + body, 'track-directive'));
      if (fired && !shouldWarn) {
        misses.push(`${what}: engine ${attr === undefined ? 'inert' : JSON.stringify(attr)},`
          + ` but the linter WARNED`);
      }
      if (!fired && shouldWarn) quiet.push(what);
    }
    // The arm that bites: not one false warning, on any shape in the table.
    assert.deepEqual(misses, []);
    // And the other direction: not one silence where the engine applies a degenerate track.
    assert.deepEqual(quiet.sort(), [...EXPECTED_QUIET].sort());
  });

  test('a record in list continuation applies nothing, and the rule agrees', () => {
    // A record inside a list item is not read (D1), where the old comment there was; the deck model's comment blocks are
    // the engine's, so the rule is silent exactly where the engine draws no track.
    const { render } = require('../../../lib/engine');
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n- item\n\n    <!-- @meta{track=A} -->\n`;
    const out = render(src, {});
    const html = typeof out === 'string' ? out : out.html;
    assert.doesNotMatch(html, /data-track=/, 'the engine applies nothing');
    assert.equal(rule(src, 'track-directive'), undefined, 'so the rule is silent');
  });

  /* A GENERATED fuzz, not a curated list — the curated table is what six rounds of
   * checkers kept walking around. Every line shape a deck can carry is crossed with
   * every other and rendered through the real engine; the rule must not warn about
   * a single one the engine leaves inert. The full cross (44 x 44 x 3 = 5,808) runs
   * in `.scratch`; this is the one-context slice, which is fast enough to stand in
   * the suite and still covers every shape by itself.
   */
  test('FUZZ: not one false warning across every generated line shape', () => {
    const { render } = require('../../../lib/engine');
    const { parseTrackSpec, MIN_TRACK_LABELS: MIN } = require('../../../lib/core/track-spec');
    const LINES = [
      '', '   ', '\t', 'prose', '## H', '> quote', '- item', '1. item',
      '<div>', '</div>', '<div class="x">', '<p>x</p>', '<b>b</b> text', '<3 you', '<',
      '<pre>', '</pre>', '</pre nope', '<pre></pre nope', '<pre-x>', '</pre-x>',
      '<script>', '</script>', 'var s = "</scriptx";', '<style>', '</style>', '<textarea>',
      '<?php', '?>', '<![CDATA[', ']]>', '<!A', '<!DOCTYPE html>',
      '<!--->', '<!-- n -->', '<!--', '-->', '--> trailing', '<!-- a --> b',
      '`code`', '    indented', '```', '~~~', '<!-- @meta{footer=x} -->',
      // The nine shapes round seven used to refute the previous fence handling.
      // A curated alphabet is still curation; these are here because their
      // absence is what let a fence bug through a 5,808-shape cross.
      '~~~ see `docs`', '~~~ run `npm`', '``` js', '- ```', '* ```', '+ ~~~',
      '1. ```', '\t```', '> ```', '~~~~', '``````',
      // Container-prefixed MARKUP openers. Round eight's regression lived here:
      // `- <figure>` opens an html_block that swallows the indented comment under
      // it, and no alphabet entry could say so.
      '- <div>', '* <figure>', '+ <table>', '1. <pre>', '> <div>', '- <!-- note',
      '  <div>', '- <p>x</p>',
      // Phantom-block openers: a `<!--` that markdown-it never turns into an
      // `html_block`, because it is indented into a list continuation or sits
      // under something that already opened a block.
      '   <!--', '1. x\n   <!--', '- <!--', '\t<!--',
    ];
    const warned = [];
    const silentElsewhere = [];
    let degenerate = 0;
    let deg1 = 0;
    let sil1 = 0;
    let silent = 0;
    // THREE AXES, and the two added last are the ones the previous generator
    // could not express — which is exactly where round eight found its two
    // families. A directive is now also tried at a SPACE INDENT (a list
    // continuation), and a line is generated BELOW it (a table delimiter row
    // turns the directive into a table header before `html_block` ever runs).
    for (const a of LINES) {
      for (const pre of ['', '> ', '- ', ' ', '  ', '   ']) {
        // BELOW IS AN AXIS TOO, and round ten found two families in it. A
        // delimiter row with trailing blanks is a real table the scanner
        // rejected; a markup line plus a COMMENT below a directive was voiding
        // the answer it had already read. Two lines, and one of them a comment.
        for (const below of ['', '| --- | --- |', '| --- | --- | ', '| :-- | --: |',
          '> | --- | --- |', 'prose', '<div>x</div>\n<!-- note -->',
          '<!-- note -->', '<!--\n_track: A | [B] -->']) {
        // THE DIRECTIVE COUNT IS AN AXIS, and it is the one round nine was
        // missing. With ONE directive, declining it IS silence, so "poison can
        // only make it quieter" holds vacuously. With TWO, declining the LATER
        // one promotes the earlier — and if the earlier is degenerate and the
        // later is not, silence becomes a false warning. That is why a skipped
        // comment line now voids the whole slide's answer rather than falling
        // back; this loop is what proves it.
        // MULTI-LINE directives are an axis of their own: the engine reads a
        // comment block, this rule reads lines, and a directive split across two
        // lines missed 91 times out of 91 before round ten.
        for (const first of ['', '<!-- @meta{track="A | B"} -->\n', '<!--\n_track: A | B -->\n',
          '<!-- @meta{track="A | B", carry} -->\n', '<!-- @meta{track="", carry} -->\n']) {
        // And the VALUE axis: the directive under test is degenerate half the time,
        // so the single-directive arm still exercises a real warning. Adding the
        // `first` axis without this silently emptied that arm — `deg1` went to 0.
        for (const value of ['A | B', 'A | [B]', '']) {
        const src = `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n${first}${a}\n${pre}<!-- @meta{track="${value}"} -->\n${below}\n`;
        const out = render(src, {});
        const html = typeof out === 'string' ? out : out.html;
        const attr = (html.match(/data-track="([^"]*)"/) || [])[1];
        let should = false;
        if (attr !== undefined) {
          const raw = attr.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
          const spec = parseTrackSpec(raw);
          should = spec.labels.length < MIN || spec.current === -1;
        }
        // This oracle models a DEGENERATE scale only. A `## H` line opens a second,
        // class-less slide, where the rule rightly says `_track` does nothing off
        // `topic` — a different finding with its own tests, so it is left out here.
        const fired = core.lintTextWith(src, tv).some((f) => f.rule === 'track-directive' && !/not `topic`/.test(f.message));
        if (fired && !should) {
          warned.push(`${JSON.stringify(a)} + ${JSON.stringify(pre)} + ${JSON.stringify(below)}`
            + ` + first=${JSON.stringify(first)} value=${JSON.stringify(value)}: engine applied nothing degenerate, linter WARNED`);
        }
        if (should) { degenerate += 1; if (!fired) { silent += 1; if (a !== '## H') silentElsewhere.push(src); } if (!first) { deg1 += 1; if (!fired) sil1 += 1; } }
        }
        }
        }
      }
    }
    // The arm that bites.
    assert.deepEqual(warned, []);
    // And the other direction. A rule that went quiet everywhere would also pass "no false warnings"; it would not
    // pass this. Every shape the rule passes carries the `## H` line: the engine opens a second slide there, the record
    // lands on it, and that slide is not a `topic`, so the rule rightly passes. The directive under test is a record
    // since the cut (slice E); an old `_track` comment applies nothing, so it could not be degenerate. Counts measured
    // on this change: a record in a list item or quote applies nothing (D1), where the comment it replaced did.
    assert.deepEqual(silentElsewhere, [], 'a degenerate record the rule passes off the class-less second slide');
    assert.equal(degenerate, 20076, 'shapes the engine applies degenerately');
    assert.equal(silent, 198, 'of those, the ones the rule passes: all on the class-less second slide');
    assert.equal(deg1, 816, 'one-directive shapes the engine applies degenerately');
    assert.equal(sil1, 24, 'of those, the ones the rule passes: all on the class-less second slide');
  });

  /* The delimiter scanner's own pins. A checker mutated it to `/-/` and to a form
   * with no leading-indent class and BOTH passed the whole suite — the table said
   * only "matches `| --- | --- |`, does not match `prose`", which is not a
   * contract. Each row below dies under one of those mutants.
   */
  test('the table-delimiter lookahead is pinned in both directions', () => {
    const { render } = require('../../../lib/engine');
    const applied = (src) => {
      const out = render(src, {});
      const html = typeof out === 'string' ? out : out.html;
      return (html.match(/data-track="([^"]*)"/) || [])[1];
    };
    const T = (...lines) => `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n${lines.join('\n')}\n`;

    // A `- item` line is NOT a delimiter row. Reading it as one silences a real
    // warning — the mutant that replaced the whole scanner with `/-/`.
    const bullet = T('<!-- @meta{track="A | B"} -->', '- item');
    assert.match(applied(bullet), /A \| B/, 'the engine applies it');
    assert.ok(rule(bullet, 'track-directive'), 'so the rule must still warn');

    // An INDENTED delimiter row under an indented directive really does make a
    // table, so declining is right — this is the shape the space-indent axis
    // exists for, and the mutant that drops the leading-indent class warns here.
    const indented = T('- item', '  <!-- @meta{track="A | B"} -->', '  | --- | --- |');
    assert.equal(applied(indented), undefined, 'the engine reads no directive');
    assert.equal(rule(indented, 'track-directive'), undefined, 'so the rule is silent');

    // A single-label `_track` has no pipe, so markdown-it refuses it as a header
    // and the engine applies it. Dropping the `|` guard would silence this.
    const single = T('<!-- @meta{track=A} -->', '| --- |');
    assert.match(applied(single), /^A$/, 'the engine applies it');
    assert.ok(rule(single, 'track-directive'), 'so the rule must still warn');

    // END OF SLIDE: no line below at all. A checker showed the `?? ''` fallback is
    // a no-op — `String(undefined)` is `'undefined'`, which the scanner rejects
    // exactly as it rejects `''` — so this row does NOT pin that expression. It
    // pins the outcome: a deck whose last line is the directive still warns.
    const last = `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n<!-- @meta{track="A | B"} -->`;
    assert.match(applied(last), /A \| B/, 'the engine applies it');
    assert.ok(rule(last, 'track-directive'), 'so the rule must still warn');

    // ALIGNMENT COLONS were entirely unpinned — two mutants that dropped them
    // survived the whole file, and each turns a real table into a false warning.
    const aligned = T('<!-- @meta{track="A | B"} -->', '| :--- | ---: |', '| a | b |');
    assert.equal(applied(aligned), undefined, 'the engine reads no directive');
    assert.equal(rule(aligned, 'track-directive'), undefined, 'so the rule is silent');

    // A CLOSING PIPE MAY BE FOLLOWED BY BLANKS. markdown-it splits the row on `|`
    // and skips an empty last cell, so this is a real table; rejecting it was 532
    // false positives over 11,610 generated rows, and invisible in any editor.
    const trailing = T('<!-- @meta{track="A | B"} -->', '| --- | --- | ', '| a | b |');
    assert.equal(applied(trailing), undefined, 'the engine reads no directive');
    assert.equal(rule(trailing, 'track-directive'), undefined, 'so the rule is silent');

    // A BLOCKQUOTED delimiter row is a blockquote, not a table — the engine
    // applies the directive, so accepting `>` here silenced a real warning.
    const quoted = T('<!-- @meta{track="A | B"} -->', '> | --- | --- |');
    assert.match(applied(quoted), /A \| B/, 'the engine applies it');
    assert.ok(rule(quoted, 'track-directive'), 'so the rule must still warn');
  });

  test('a pipe-carrying comment over a long blank line does not hang', () => {
    // THE FOURTH backtracking-or-quadratic defect on this rule, and the first one
    // a test would have caught. The delimiter check runs on ANY comment line
    // carrying a `|`, so a note plus one long whitespace-led line was enough: the
    // regex this replaces took 33 s on a 195 KB deck, on the Studio's main-thread
    // lint source. The scanner is linear; this arm is the standing proof.
    //
    // The defect was BACKTRACKING inside one regex exec, which no work count sees, and the whole lint still runs
    // regexes the census does not call linear (the lint-core drain, followups.d/3045-p2-regex-recheck-gate.md), so
    // this stays a hang guard sized as F4 sizes one (engineering/decisions/2026-11-06-flaky-tests.md). The work
    // count beside it catches a rescan across calls: about 270 characters per input character today, most of
    // it markdown-it's anchored tag test, which work-count.js says it overcounts.
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n<!-- note: revenue | margin -->\n${' '.repeat(200000)}x\n`;
    const started = Date.now();
    const { scanned } = scanWork(() => core.lintTextWith(src, { names: new Set(['topic']), modifiers: new Set() }));
    const ms = Date.now() - started;
    assert.ok(ms < 2000, `195 KB must not take ${ms}ms — the old regex took 33,000`); // flaky-ok: hang guard (F4): 30-80 ms today with the work count's wrap (4 cores), 33 s with the old regex; 2,000 ms is 25x the one and 16x under the other; retires with the lint-core drain
    assert.ok(scanned <= 1500 * src.length, `${scanned} characters scanned for ${src.length}`);
  });

  /* An EMPTY `_track` is a directive, not a non-directive — and the difference is a
   * false warning. It parses with `value: ''`, the engine APPLIES it, it supersedes
   * every `_track` above it, and the slide then draws no authored track — so any
   * warning about an earlier directive is wrong. Three sites tested the value's
   * truthiness instead of "is this a directive" and promoted the earlier one.
   */
  test('an empty `_track` clears the answer rather than being ignored', () => {
    const { render } = require('../../../lib/engine');
    const applied = (src) => {
      const out = render(src, {});
      const html = typeof out === 'string' ? out : out.html;
      return (html.match(/data-track="([^"]*)"/) || [])[1];
    };
    const T = (...lines) => `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n${lines.join('\n')}\n`;
    const shapes = {
      'plain, after a degenerate one': T('<!-- @meta{track="A | B"} -->', '<!-- @meta{track=""} -->'),
      'across a markup line': T('<!-- @meta{track="A | B"} -->', '<b>n</b>', '<!-- @meta{track=""} -->'),
      'clearing a MULTI-LINE one': T('<!-- @meta{track="A | B"', '} -->', '<!-- @meta{track=""} -->'),
      'itself multi-line': T('<!-- @meta{track="A | B"} -->', '<!-- @meta{track=""', '} -->'),
      'quoted empty value': T('<!-- @meta{track="A | B"} -->', '<!-- @meta{track=""} -->'),
    };
    for (const [what, src] of Object.entries(shapes)) {
      assert.equal(applied(src), undefined, `${what}: the engine draws no track`);
      assert.equal(rule(src, 'track-directive'), undefined, `${what}: so the rule is silent`);
    }
  });

  /* BOTH HALVES of the multi-line block's `markup` fork. A checker mutated each
   * direction away and both survived the whole file — the branch was doing real
   * work that nothing asserted.
   */
  test('a multi-line directive is read, or voids, depending on what is above it', () => {
    const { render } = require('../../../lib/engine');
    const applied = (src) => {
      const out = render(src, {});
      const html = typeof out === 'string' ? out : out.html;
      return (html.match(/data-track="([^"]*)"/) || [])[1];
    };
    const T = (...lines) => `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n${lines.join('\n')}\n`;

    // NO markup above: the block is READ, and a well-formed one supersedes the
    // degenerate directive before it. Dropping the read warns about the first.
    const read = T('<!-- @meta{track="A | B"} -->', '<!-- @meta{track="C | [D]"', '} -->');
    assert.match(applied(read), /C \| \[D\]/, 'the engine applies the later block');
    assert.equal(rule(read, 'track-directive'), undefined, 'so there is nothing to warn about');

    // MARKUP above: the block is not this rule's to read, so it VOIDS rather than
    // letting the earlier directive answer. Dropping the void warns about the first.
    const voided = T('<!-- @meta{track="A | B"} -->', '<b>x</b>', '', '<!-- @meta{track="C | [D]"', '} -->');
    assert.match(applied(voided), /C \| \[D\]/, 'the engine still applies the later block');
    assert.equal(rule(voided, 'track-directive'), undefined, 'so the rule must not warn');

    // And the other half of the fork, which needs a shape where the markup above
    // means the engine does NOT read the block: a type-6 or type-1 block swallows
    // it, so nothing is applied. Reading it anyway invents a degenerate directive
    // out of a code sample — collapsing the fork to always-read passes every other
    // row in this file, so these three are the only thing holding it.
    for (const inside of [
      T('<div>', '<!-- @meta{track="A | B"', '} -->', '</div>'),
      T('<pre>', '<!-- @meta{track="A | B"', '} -->', '</pre>'),
      T('- <div>', '  <!-- @meta{track="A | B"', '  } -->'),
    ]) {
      assert.equal(applied(inside), undefined, 'the engine reads no directive');
      assert.equal(rule(inside, 'track-directive'), undefined, 'so the rule is silent');
    }
  });

  /* TWO CHANNELS. `lib/engine/slides.js` merges `{ ...runningGlobal, ...slideLocal }`,
   * so a SPOT `_track` beats a bare deck-wide `track:` on its own slide whatever the
   * line order. Modelling one "last directive" lost a real warning and invented a
   * false one, in opposite directions.
   */
  test('a spot directive beats a deck-wide one, whatever the order', () => {
    const { render } = require('../../../lib/engine');
    const applied = (src) => {
      const out = render(src, {});
      const html = typeof out === 'string' ? out : out.html;
      return (html.match(/data-track="([^"]*)"/) || [])[1];
    };
    const T = (...lines) => `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n${lines.join('\n')}\n`;

    // An empty BARE directive clears only the deck-wide channel, so the spot
    // directive above it still answers — and it is degenerate, so it still warns.
    const bareEmpty = T('<!-- @meta{track=A} -->', '<!-- @meta{track="", carry} -->');
    assert.match(applied(bareEmpty), /^A$/, 'the engine still applies the spot directive');
    assert.ok(rule(bareEmpty, 'track-directive'), 'so the rule must still warn');

    // And the deck-wide finding must NOT fire where a spot directive on the same
    // slide already overrides it — both halves of "it overrides this slide and
    // every one after it" are false there.
    const bothOnOne = T('<!-- @meta{track="A | [B]"} -->', '<!-- @meta{track="C | [D]", carry} -->');
    assert.match(applied(bothOnOne), /A \| \[B\]/, 'the spot directive wins');
    assert.equal(rule(bothOnOne, 'track-directive'), undefined, 'so nothing is wrong here');
  });

  /* A PHANTOM BLOCK IS NOT A BLOCK. A `<!--` at a list-continuation indent, or one
   * under a fence or a tag, opens no `html_block` in markdown-it — so the engine
   * never reads a comment there. Collecting lines into a block anyway swallowed a
   * live directive unread and, worse, fabricated a warning from a slide that has
   * no applied directive at all.
   */
  test('an indented or poisoned `<!--` opens no block', () => {
    const { render } = require('../../../lib/engine');
    const applied = (src) => {
      const out = render(src, {});
      const html = typeof out === 'string' ? out : out.html;
      return (html.match(/data-track="([^"]*)"/) || [])[1];
    };
    // Fabricated from nothing: no directive is applied anywhere on this slide.
    const fabricated = `${FM}<!-- @meta{layout=topic} -->\n\n## Cost to win\n\n1. Pipeline\n   <!--\n_track: Cost to win -->\n\nA claim.\n`;
    assert.equal(applied(fabricated), undefined, 'the engine reads no directive');
    assert.equal(rule(fabricated, 'track-directive'), undefined, 'so the rule must be silent');

    // And the promote direction: a phantom block under a fence or raw text
    // swallowed the well-formed directive after it, leaving the degenerate one.
    const T = (...lines) => `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n${lines.join('\n')}\n`;
    for (const poisoned of [
      T('<!-- @meta{track=A} -->', '```', '<!--', '```', '<!-- @meta{track="X | [Y]"} -->'),
      T('<!-- @meta{track=A} -->', '<pre>', '<!--', '</pre>', '<!-- @meta{track="X | [Y]"} -->'),
      T('<!-- @meta{track=A} -->', '<script>', '<!--', '</script>', '<!-- @meta{track="X | [Y]"} -->'),
    ]) {
      assert.match(applied(poisoned), /X \| \[Y\]/, 'the engine applies the later directive');
      assert.equal(rule(poisoned, 'track-directive'), undefined, 'so the rule must not warn');
    }
  });

  test('a raw-text block closed by a DIFFERENT tag is seen (it was a known residual)', () => {
    // CommonMark ends a type-1 block on `</pre>`, `</script>`, `</style>` OR `</textarea>`, whichever comes first,
    // so the engine reads the directive here. The line model never worked out whether a block closed.
    const { render } = require('../../../lib/engine');
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n<script>\n</style>\n<!-- @meta{track=A} -->\n`;
    const out = render(src, {});
    const html = typeof out === 'string' ? out : out.html;
    assert.match(html, /data-track="A"/, 'the engine really does apply it');
    assert.ok(rule(src, 'track-directive'), 'and the rule warns, as the engine applies it');
  });

  test('a markup line above a directive no longer silences the rest (it was a known residual)', () => {
    // `<b>bold</b> text` is a PARAGRAPH to markdown-it (type 7 wants the tag alone on the line), so the comment under
    // it is its own token and is applied. The line model declined after any markup line; the deck model does not.
    const { render } = require('../../../lib/engine');
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n<b>bold</b> text\n<!-- @meta{track=A} -->\n`;
    const out = render(src, {});
    const html = typeof out === 'string' ? out : out.html;
    assert.match(html, /data-track="A"/, 'the engine really does apply it');
    assert.ok(rule(src, 'track-directive'), 'and the rule warns, as the engine applies it');
  });

  test('a BOM and lone-CR line ends: the lint reads the engine\'s geometry, so rule 12 reads the right slide', () => {
    // The scan the rule reads normalizes; the chunk split did not, so on these sources the two numbered slides apart
    // (and a BOM hid the front matter). Every shape gives the LF answer.
    const s = `${FM}<!-- @meta{layout=topic} -->\n\n## T\n\n<!-- @meta{track="A | B"} -->\n`;
    const of = (src) => core.lintTextWith(src, tv).filter((f) => f.rule === 'track-directive').map((f) => [f.slide, f.message]);
    const lf = of(s);
    assert.equal(lf.length, 1);
    for (const src of [`\uFEFF${s}`, s.replace(/\n/g, '\r'), s.replace(/\n/g, '\r\n')]) assert.deepEqual(of(src), lf, JSON.stringify(src.slice(0, 8)));
  });

  test('a bare `track:` is reported as the DECK-WIDE form it is', () => {
    // One missing underscore overrides every slide after this one; the rule used
    // to say "_track does nothing on a slide that is not `topic`", which is the
    // opposite of what happens.
    const src = `${FM}<!-- @meta{layout=divider} -->\n<!-- @meta{track="Alpha | [Beta]", carry} -->\n\n## S\n`;
    const f = rule(src, 'track-directive');
    assert.ok(f, 'expected a finding');
    assert.match(f.message, /every slide after it/);
    assert.match(f.fix, /`_track:`/);
  });

  test('the rule fires exactly where the ENGINE applies the directive', () => {
    // The whole point of the two rules: agree with the renderer. Each row was
    // measured through `require('lib/engine').render` — only a comment that OPENS
    // A LINE becomes a directive, which is markdown-it's `html_block` rule.
    const inert = [
      ['inline in a paragraph', '## T\n\nSome text <!-- @meta{track=A} -->\n'],
      ['indented four spaces', '## T\n\n    <!-- @meta{track=A} -->\n'],
      ['inline code', '## T\n\n`<!-- @meta{track=A} -->`\n'],
      ['nested in another comment', '<!-- outer <!-- _track: A --> tail -->\n\n## T\n'],
    ];
    for (const [what, body] of inert) {
      const src = `${FM}<!-- @meta{layout=topic} -->\n${body}`;
      assert.equal(rule(src, 'track-directive'), undefined, `${what} is inert to the engine`);
    }
    // …and it is NOT silent where the engine does apply one.
    const live = `${FM}<!-- @meta{layout=topic} -->\n<!-- @meta{track=A} -->\n\n## T\n`;
    assert.match(rule(live, 'track-directive').message, /one label/);
  });

  test('a stray fence inside a comment does not silence a real directive', () => {
    // `stripFencedCode` blanks from an UNCLOSED fence to the end of the slide, so
    // a ``` in a speaker note hid a `_track` the engine really applies — the file
    // linted clean on a slide whose track the renderer then declined to draw.
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## B\n\n<!--\n\`\`\`\nnote\n-->\n\n<!-- @meta{track=A} -->\n`;
    assert.match(rule(src, 'track-directive').message, /one label/);
  });

  test('bullets inside an UNTERMINATED comment are not a list either', () => {
    // A browser swallows the rest of the slide, and the engine emits no `<ul>` at
    // all — so `track-list` told the author to delete prose no reader ever sees,
    // contradicting the `unterminated-comment` finding on the same slide.
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## B\n\n<!-- oops\n\n- bullet one\n- bullet two\n`;
    assert.equal(rule(src, 'track-list'), undefined);
  });

  test('bullets inside a speaker-note comment are not a list', () => {
    // markdown-it emits no list for them, so "it renders as content" was false
    // and the fix told the author to delete prose no reader ever sees.
    const src = `${FM}<!-- @meta{layout=topic} -->\n\n## A\n\nx\n\n<!--\n- speaker point one\n- speaker point two\n-->\n`;
    assert.equal(rule(src, 'track-list'), undefined);
  });
});

describe('label-set-above-body — coaching, never refusal', () => {
  const vocab = { names: new Set(['matrix-grid']), modifiers: new Set() };
  const grid = (spanAbove) => [
    '<!-- @meta{layout=matrix-grid} -->', '',
    '`[Wider reach, Deeper cognition]`', '',
    ...(spanAbove ? ['`[{[-], within reach}]`', ''] : []),
    '## Rubric', '',
    '| Verb | Self |', '| --- | :--: |', '| Notice | [x] |',
    ...(spanAbove ? [] : ['', '`[{[-], within reach}]`']),
  ].join('\n');

  // A key above the body is eaten as an axis, silently and degenerately —
  // `data-col-axis="[-] ▶"` and no key at all. The deck still renders, so we
  // coach rather than refuse (HARD RULE #29's posture).
  test('warns when a label set sits above the body, and says how to fix it', () => {
    const hits = core.lintTextWith(grid(true), vocab)
      .filter((f) => f.rule === 'label-set-above-body');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, 'warning', 'never an error — the deck still renders');
    assert.match(hits[0].message, /above the table/);
    assert.match(hits[0].fix, /below the table/);
    // The axis position names come from the CATALOG, never a literal here.
    assert.match(hits[0].fix, /column, row/);
  });

  test('is silent when the key sits below the body, where it belongs', () => {
    const hits = core.lintTextWith(grid(false), vocab)
      .filter((f) => f.rule === 'label-set-above-body');
    assert.deepEqual(hits, []);
  });

  // `parseInlineSet` accepts the braced AXIS form as a set, so the rule used to
  // fire on the documented axis itself — and on scatter told the author to
  // delete it. Above the body, only a list naming a KEY member is a misplaced key.
  // The rule's body detector has to agree with the render's boundary (the first
  // body TAG markdown-it emits), or it warns on the wrong side of it.
  test('a list line inside an HTML comment is not the body', () => {
    // Without the comment blanking the note's bullet set the boundary, so the
    // key BELOW it read as below the body and the above-body coaching was lost.
    const all = { names: new Set(['scatter']), modifiers: new Set() };
    const src = ['<!-- @meta{layout=scatter} -->', '', '<!--', '- speaker note', '-->', '',
      '`[{[x], Enacted}]`', '', '## H', '', '- A `{1, 2}`'].join('\n');
    assert.deepEqual(core.lintTextWith(src, all).filter((f) => /^label-set-/.test(f.rule)).map((f) => f.rule), ['label-set-above-body']);
  });

  test('a literal `<!--` quoted in inline code is text, not a comment', () => {
    // It used to blank the rest of the slide from the lint rules' view.
    const src = ['<!-- @meta{layout=matrix-grid} -->', '', 'Use `<!--` for notes.', '', '## Rubric', '',
      '| Verb | Self |', '| --- | :--: |', '| Notice | [x] |', '', '`[{[q], met}]`'].join('\n');
    assert.deepEqual(core.lintTextWith(src, vocab).filter((f) => /^label-set-/.test(f.rule)).map((f) => f.rule), ['label-set-unbound']);
  });

  test('an inline `<!--` closes only inside its paragraph, as markdown-it reads it', () => {
    // A speaker note at the end of the slide used to close a `<!--` quoted in prose
    // above the table, blanking everything between — the key below went unlinted.
    const src = ['<!-- @meta{layout=matrix-grid} -->', '', 'Type <!-- to open a note.', '', '## Rubric', '',
      '| Verb | Self |', '| --- | :--: |', '| Notice | [x] |', '', '`[{[q], met}]`', '', '<!-- n -->'].join('\n');
    assert.deepEqual(core.lintTextWith(src, vocab).filter((f) => /^label-set-/.test(f.rule)).map((f) => f.rule), ['label-set-unbound']);
  });

  test('comment blanking stays linear on untrusted input (HARD RULE #22)', () => {
    // It went quadratic once: 280 KB of `a <!--` lines took 12 s, re-searching for `-->` and re-walking
    // the line at every skipped `<!--`. So count the work, not the clock (HARD RULE #32, F1): every regex
    // the rule runs is linear by the census, and the scan covers each character 10 to 11 times (measured).
    // The quadratic shape covers about n / 2 per character, tens of thousands here.
    const tail = '\n## H\n\n- a\n  - b `1, 2`\n';
    const decks = [
      `<!-- @meta{layout=quadrant} -->\n\n${'a <!--\n'.repeat(100000)}${tail}`,
      `<!-- @meta{layout=quadrant} -->\n\n${'<!--'.repeat(100000)}\n${tail}`,
      // Many CLOSED comments on one line — the shape the second quadratic path hid in.
      `<!-- @meta{layout=quadrant} -->\n\n${'<!-- x -->'.repeat(100000)}\n${tail}`,
    ];
    for (const deck of decks) {
      const { scanned } = scanWork(() => assertLinearRegexes(() => core.findQuadrantAxisIssues(deck)));
      assert.ok(scanned <= 40 * deck.length, `${scanned} characters scanned for ${deck.length}`);
    }
  });

  test('the whole lint stays linear on unclosed-comment input (HARD RULE #22)', () => {
    // Three rules went quadratic on a `<!--` with no closer: two blanked comments with
    // `/<!--[\s\S]*?-->/g` (scanning to the end from every unclosed opener) and the
    // unterminated-comment rule re-ran a lookahead from every opener. Before the fix, on
    // one machine: 3.7 s, 2.6 s and ~5.6 s for these three inputs; after, ~0.5 s for all
    // three together. A clock bound 4x over today was flaky by F1, so this counts work
    // (HARD RULE #32): about 440 to 465 characters scanned per input character today, most
    // of it markdown-it's anchored tag test (an overcount, test/helpers/work-count.js). A
    // search from every opener to the end covers about n / 2 per character, 100,000 and up.
    // The comment blanker the two rules share runs only census-linear regexes. What this
    // cannot see is backtracking inside one exec; the census holds lint-core's literals.
    const inputs = [
      'a <!--\n'.repeat(40000),              // 280 KB of `a <!--` lines
      `${'<!-- '.repeat(50000)}\n-->\n`,     // 250 KB of openers, one closer at the end
      `${'<!--'.repeat(62500)}\n`,           // one 250 KB line of openers
    ];
    for (const src of inputs) {
      const { scanned } = scanWork(() => core.lintTextWith(src, vocab));
      assert.ok(scanned <= 1500 * src.length, `${scanned} characters scanned for ${src.length}`);
      assertLinearRegexes(() => core.blankHiddenComments(src));
    }
  });

  test('a key with more members than axes is not called the axis — it prints as text', () => {
    const src = ['<!-- @meta{layout=matrix-grid} -->', '', '`[{[-], within reach}, {[x], met}, {[ ], out}]`', '', '## R', '',
      '| Verb | Self |', '| --- | :--: |', '| N | [x] |'].join('\n');
    const [hit] = core.lintTextWith(src, vocab).filter((f) => f.rule === 'label-set-above-body');
    assert.match(hit.message, /too many items for axes, so it shows as text/);
  });

  test('a blockquoted list is the body, as markdown-it emits its <ul>', () => {
    // The render's boundary is that <ul>, so the span after it is BELOW the body
    // and stays on the slide — lint must not call it an axis above the body.
    const all = { names: new Set(['scatter']), modifiers: new Set() };
    const src = ['<!-- @meta{layout=scatter} -->', '', '> - quoted point', '',
      '`[{[x], Enacted}]`', '', '## H', '', '- A `{1, 2}`'].join('\n');
    assert.deepEqual(core.lintTextWith(src, all).filter((f) => /^label-set-/.test(f.rule)).map((f) => f.rule), ['label-set-unbound']);
  });

  test('a state-marker key above a keyless chart is still a misplaced key', () => {
    // scatter declares no key vocabulary, so the state markers stand in for it.
    const all = { names: new Set(['scatter']), modifiers: new Set() };
    const src = '<!-- @meta{layout=scatter} -->\n\n`[{[x], Enacted}]`\n\n## H\n\n- A `{1, 2}`\n';
    assert.deepEqual(core.lintTextWith(src, all).filter((f) => f.rule === 'label-set-above-body').length, 1);
  });

  test('the braced axis form above the body is an axis, never a misplaced key', () => {
    const all = { names: new Set(['matrix-grid', 'scatter', 'quadrant']), modifiers: new Set() };
    const decks = [
      ['matrix-grid', '`[{Wider reach, 0..4}, {Deeper cognition, 0..6}]`', '| Verb | Self |\n| --- | :--: |\n| Notice | [x] |'],
      ['scatter', '`[{Effort, 0..10}, {Reach, 0..100}]`', '- A `{1, 2}`\n- B `{3, 4}`'],
      ['quadrant', '`[{Effort, 0..10, 5}, {Reach, 0..100, 50}]`', '- Bets\n  - A `3, 70`'],
    ];
    for (const [cls, axis, body] of decks) {
      const src = `<!-- @meta{class=${cls}} -->\n\n${axis}\n\n## H\n\n${body}\n`;
      const hits = core.lintTextWith(src, all).filter((f) => /^label-set-/.test(f.rule));
      assert.deepEqual(hits.map((h) => h.rule), [], cls);
    }
  });
});

describe('lint-core: an empty box is not a finding', () => {
  // `moved-empty-box` was deleted (2026-10-06): `[ ]` is a legitimate answer on every layout,
  // so a slide carrying one rendered correctly and the note gave the author nothing to fix.
  test('a `[ ]` on verdict-grid, pricing and obligation-matrix lints clean, and --fix leaves it', () => {
    for (const [cls, body] of [
      ['verdict-grid', '- Vendor\n  - [x] Speed\n  - [ ] Audit\n  - Why.'],
      ['pricing', '- Starter `$0`\n  - [ ] Audit log\n  - For one team.'],
      ['obligation-matrix', '| Regime | A |\n| --- | :-: |\n| GDPR | [ ] |'],
    ]) {
      const src = `${FM}<!-- @meta{layout=${cls}} -->\n\n## Heading\n\n${body}\n`;
      assert.equal(core.lintTextWith(src, vocab).find((f) => /empty-box/.test(f.rule)), undefined, cls);
      assert.equal(core.applyAllFixes(src, vocab), src, cls);
    }
  });
});

describe('lint-core: the CLI `--fix` writes the file in its own encoding', () => {
  // A retired gantt delimiter is a one-line machine fix that keeps the line count, so the
  // write-back can be checked byte for byte.
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const CLI = path.resolve(__dirname, '../../../tools/lint-deck.js');
  const deck = `${FM}<!-- @meta{layout=gantt} -->\n\n## Plan\n\n- Phase 1\n  - Design \`Q1->Q2\`\n  - Build \`Q2..Q3\`\n`;
  const run = (src) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-fix-'));
    const file = path.join(dir, 'deck.md');
    fs.writeFileSync(file, src);
    const r = spawnSync(process.execPath, [CLI, '--fix', file], { encoding: 'utf8' });
    const out = fs.readFileSync(file, 'utf8');
    fs.rmSync(dir, { recursive: true, force: true });
    return { r, out };
  };

  test('the CLI `--fix` writes the file and reports it', () => {
    const { r, out } = run(deck);
    assert.match(r.stderr, /lint:deck --fix — rewrote/);
    assert.match(r.stderr, /slide 1 · gantt-retired-delimiter/, 'each applied fix is named');
    assert.match(out, / {2}- Design `Q1\.\.Q2`/);
  });

  test('the CLI `--fix` keeps every line\'s own ending — lone CR and a mixed file too', () => {
    const cases = {
      cr: deck.replace(/\n/g, '\r'),
      mixed: deck.split('\n').map((l, i, a) => l + (i === a.length - 1 ? '' : i % 2 ? '\r\n' : '\n')).join(''),
    };
    for (const [name, src] of Object.entries(cases)) {
      const { out } = run(src);
      const changed = [...out].filter((ch, i) => ch !== src[i]).length;
      assert.equal(out.length, src.length, `${name}: no line ending rewritten`);
      assert.equal(changed, 2, `${name}: the fix is the two characters of \`->\``);
    }
  });

  test('the CLI `--fix` keeps the file\'s BOM and CRLF line endings', () => {
    const { out } = run(`﻿${deck.replace(/\n/g, '\r\n')}`);
    assert.ok(out.startsWith('﻿'), 'the BOM survives');
    assert.ok(!/[^\r]\n/.test(out), 'every line still ends in CRLF');
    assert.match(out, / {2}- Design `Q1\.\.Q2`\r\n/);
  });
});

describe('lint-core: typed crosses point at `[!]`, not the open box', () => {
  test('a typed ✗ in a state-cells table is coached toward `[!]` and the six markers', () => {
    const src = `${FM}<!-- @meta{layout=table, class=state-cells} -->\n\n## H\n\n| A | B |\n| --- | --- |\n| x | ✗ |\n`;
    const f = core.lintTextWith(src, vocab).find((x) => x.rule === 'typed-shape-glyph');
    assert.ok(f);
    assert.match(f.fix, /`\[!\]` no/);
    assert.doesNotMatch(f.fix, /`\[ \]` not met/);
  });
});

describe('lint-core: the heading split lint reads agrees with the engine', () => {
  // `bakeHeadingChunks` is what every rule reads. It calls the engine's `headingSplitPoints`
  // one chunk at a time, so this pins the per-chunk answer to lib/core/bake-splits.js (the
  // engine's split over the whole body) on every committed Markdown file, prose included,
  // slide by slide and TEXT by text. Comparing counts over decks alone missed three gaps in
  // the line mirror this replaced; the prose found them.
  test('every committed Markdown file splits into the same slides both ways', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const { execSync } = require('node:child_process');
    const { bakeSplits } = require('../../../lib/core/bake-splits');
    const ROOT = path.resolve(__dirname, '../../..');
    const fmCount = (src) => (/^---\n[\s\S]*?\n---/.test(src) ? 2 : 0);
    const files = execSync(`git ls-files '*.md' ${EXCLUDE_MIRRORS_SHELL}`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
      .split('\n').filter(Boolean);
    const off = [];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      const bake = core.bakeHeadingChunks(src);
      const mineSrc = bake ? bake.baked : src;
      const mine = splitTopLevel(mineSrc).slice(fmCount(mineSrc)).map((s) => s.trim());
      const baked = bakeSplits(src);
      const theirs = splitTopLevel(baked).slice(fmCount(baked)).map((s) => s.trim());
      if (mine.length !== theirs.length) off.push(`${f}: bake ${mine.length}, engine ${theirs.length}`);
      else if (mine.some((m, i) => m !== theirs[i])) off.push(`${f}: bake slide ${mine.findIndex((m, i) => m !== theirs[i]) + 1} differs`);
    }
    assert.ok(files.length > 1000, `expected the committed corpus, found ${files.length} files`);
    assert.deepEqual(off, []);
  });
});

describe('lint-core: rules read the slides the engine cuts, findings keep the author\'s coordinates', () => {
  // `split: headings` is the default, so a second h1/h2 in a `---` chunk opens a new
  // rendered slide and takes its lead-in `_class` with it. Every rule reads that slide;
  // every finding still names the `---` chunk, because `applyFix`, the Studio rail and the
  // per-finding AI edit all index chunks.
  const TWO = (fm = '') => `---\ntheme: indaco\n${fm}---\n\n## A\n\n- **One.** body text\n\n`
    + '## B\n\n<!-- @meta{layout=cards-grid} -->\n\n- **Two.** body text\n\n---\n\n'
    + '## C\n\n<!-- @meta{layout=cards-grid} -->\n\n- **Three.** body text\n';
  const inline = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'card-style-inline-title')
    .map((f) => [f.slide, f.line]);

  test('the class lands on the slide the engine gives it, and the finding names the chunk', () => {
    const { render } = require('../../../lib/engine');
    const html = render(TWO(), {}).html;
    assert.equal((html.match(/<section\b/g) || []).length, 3, 'the engine renders three slides from two chunks');
    // Before, lint read chunk 1 as one `cards-grid` slide: it flagged `One` (a plain slide)
    // and missed `Two` (the cards-grid).
    assert.deepEqual(inline(TWO()), [[1, '- **Two.** body text'], [2, '- **Three.** body text']]);
  });

  test('`--fix` rewrites the line on the split slide and leaves its neighbor alone', () => {
    const out = core.applyAllFixes(TWO(), vocab);
    assert.match(out, /- \*\*One\.\*\* body text/);
    assert.match(out, /- Two\n {2}- body text/);
    assert.match(out, /- Three\n {2}- body text/);
  });

  test('`split: rule` keeps the chunk as one slide, as the engine does', () => {
    // One slide, one `cards-grid`, and the rule reports a slide once, at its first line.
    assert.deepEqual(inline(TWO('split: rule\n')), [[1, '- **One.** body text'], [2, '- **Three.** body text']]);
  });

  test('two slides of one chunk carrying the SAME line: the fix and the finding stay on the right one', () => {
    // The checker's case: a plain slide and a cards-grid slide share a line verbatim. The
    // finding says where its slide starts (`chunkLine`), and `applyFix` looks from there.
    const dup = '---\ntheme: indaco\n---\n\n## A\n\n- **Same.** body\n\n<!-- @meta{layout=cards-grid} -->\n\n## B\n\n- **Same.** body\n';
    const [f] = core.lintTextWith(dup, vocab).filter((x) => x.rule === 'card-style-inline-title');
    assert.equal(f.slide, 1);
    assert.equal(f.chunkLine, 5, 'the lead-in `_class` line, where the engine opens slide B');
    const out = core.applyAllFixes(dup, vocab);
    assert.match(out, /## A\n\n- \*\*Same\.\*\* body/, 'slide A is not a cards-grid and keeps its line');
    assert.match(out, /## B\n\n- Same\n {2}- body/);
  });

  test('the split is the ENGINE\'s: shapes a line mirror misreads', () => {
    const FMI = '---\ntheme: indaco\n---\n\n';
    const lines = (src) => inline(src).map(([, line]) => line);
    // A heading inside an HTML block is not a heading: one slide, and its class governs it.
    assert.deepEqual(lines(`${FMI}<!-- @meta{layout=cards-grid} -->\n\n# A\n\n<div>\n## B\n</div>\n\n- **One.** body\n`), ['- **One.** body']);
    // A setext heading opens a slide as an ATX one does.
    assert.deepEqual(lines(`${FMI}## A\n\n- **One.** body\n\n<!-- @meta{layout=cards-grid} -->\n\nB\n===\n\n- **Two.** body\n`), ['- **Two.** body']);
    // CRLF: the eyebrow and the `_class` still travel with the heading.
    const crlf = `${FMI}## A\n\n- **One.** body\n\n\`eyebrow\`\n<!-- @meta{layout=cards-grid} -->\n## B\n\n- **Two.** body\n`.replace(/\n/g, '\r\n');
    assert.deepEqual(lines(crlf), ['- **Two.** body']);
  });

  test('a deck with nothing to split is linted exactly as written', () => {
    assert.equal(core.bakeHeadingChunks('---\nmarp: true\n---\n\n## A\n\n---\n\n## B\n'), null);
    assert.equal(core.bakeHeadingChunks('---\nsplit: rule\n---\n\n## A\n\n## B\n'), null);
  });
});

// `list`'s two modifier sets do not cross over, and `principles` numbers an ordered list
// only. Each mismatch rendered something plausible and said nothing.
describe('lint-core: list-modifier-inert', () => {
  const lVocab = {
    names: new Set(['list']),
    modifiers: new Set(['takeaway', 'principles', 'numbered', 'lettered', 'roman', 'bullet']),
  };
  const li = (cls, body) =>
    core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=${cls}} -->\n\n## H\n\n${body}\n`, lVocab)
      .filter((f) => f.rule === 'list-modifier-inert');
  const UL = '- One.\n- Two.\n- Three.';
  const OL = '1. One.\n2. Two.\n3. Three.';

  test('`numbered` retired from list (W2): named on any register, and told to write `1.` over `-`', () => {
    for (const cls of ['list numbered', 'list takeaway numbered']) {
      const [f, ...rest] = li(cls, UL);
      assert.equal(rest.length, 0, cls);
      assert.equal(f.classToken, 'numbered');
      assert.equal(f.severity, 'warning');
      assert.match(f.fix, /Write the items as `1\.`/);
    }
    assert.match(li('list takeaway numbered', OL)[0].fix, /^Drop `numbered`/);
  });

  test('a principles counter format without principles moved to variant-inert, so it is reported once', () => {
    // list.manifest.json `variantKinds` declares it; test/unit/authoring/slot-contract.test.js holds the warning.
    assert.deepEqual(li('list takeaway roman', UL), []);
  });

  test('the marker arms retired with their defects: principles over `-`, takeaway over `1.`', () => {
    assert.deepEqual(li('list principles', UL), []);
    assert.deepEqual(li('list takeaway', OL), []);
  });

  test('stays silent on every shape the gallery ships', () => {
    for (const [cls, body] of [
      ['list', UL], ['list', OL], ['list takeaway', UL], ['list takeaway', OL],
      ['list principles', OL], ['list principles', UL], ['list principles lettered', OL], ['list principles bullet', OL],
    ]) assert.deepEqual(li(cls, body), [], cls);
  });
});

describe('lint-core: list-modifier-inert reads the list the renderer reads', () => {
  const lVocab = { names: new Set(['list']), modifiers: new Set(['principles', 'takeaway', 'numbered']) };
  const li = (cls, body) =>
    core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=${cls}} -->\n\n## H\n\n${body}\n`, lVocab)
      .filter((f) => f.rule === 'list-modifier-inert');
  const isUl = (f) => /this one is `-`/.test(f.message);

  test('a list indented up to three spaces is still top-level', () => {
    assert.ok(isUl(li('list takeaway numbered', '  - One.\n  - Two.')[0]));
  });

  test('reads the TOP-level list, not a nested gloss or fenced code', () => {
    assert.ok(!isUl(li('list takeaway numbered', '1. Lead\n   - gloss')[0]));
    assert.ok(!isUl(li('list takeaway numbered', '```\n- not a list\n```\n\n1. One.')[0]));
  });

  test('a longer fence that quotes a shorter one does not swallow the rest of the slide', () => {
    assert.ok(isUl(li('list takeaway numbered', '````\n```\n````\n\n- One.\n- Two.')[0]));
  });
});

// A body that opens with a separator has an empty leading group the engine does not render.
// `splitTopLevel` drops it and its separator line; the line walk `applyFix` uses merges both into
// slide one. A fix there must still land on its line, and a later fix must still apply.
describe('--fix on a deck whose body opens with a separator', () => {
  const FM = '---\ntheme: indaco\n---\n\n';
  const gantt = (t) => `<!-- @meta{layout=gantt} -->\n\n## ${t}\n\n- Phase\n  - ${t}X \`Q1->Q2\`\n`;
  for (const sep of ['---', '***', '___']) {
    for (const [label, head] of [['with front matter', FM], ['without front matter', '']]) {
      test(`\`${sep}\` ${label}: the line is rewritten`, () => {
        const src = `${head}${sep}\n\n${gantt('A')}`;
        const out = core.applyAllFixes(src, vocab);
        assert.match(out, /AX `Q1\.\.Q2`/, `the fix did not apply:\n${out}`);
        assert.equal(out.replace('Q1..Q2', 'Q1->Q2'), src, 'nothing but the delimiter changed');
      });
    }
    test(`\`${sep}\` then two headings, no front matter: both lines are rewritten`, () => {
      const out = core.applyAllFixes(`${sep}\n\n${gantt('A')}\n${gantt('B')}`, vocab);
      assert.match(out, /AX `Q1\.\.Q2`/);
      assert.match(out, /BX `Q1\.\.Q2`/);
    });
  }
  test('a later fix in the same deck still applies', () => {
    const out = core.applyAllFixes(`${FM}***\n\n${gantt('A')}\n---\n\n${gantt('B')}`, vocab);
    assert.match(out, /AX `Q1\.\.Q2`/);
    assert.match(out, /BX `Q1\.\.Q2`/);
  });
});

describe('lint-core: check-label-code', () => {
  const v = { names: new Set(['verdict-grid', 'pricing', 'checklist']), modifiers: new Set() };
  const grid = (cls, item) => `${FM}<!-- @meta{class=${cls}} -->\n\n## Grid\n\n- Acme\n  ${item}\n  - Body.\n`;
  const hit = (src) => core.lintTextWith(src, v).find((f) => f.rule === 'check-label-code');
  test('inline code in a check-led criterion prints its source, so it warns', () => {
    const f = hit(grid('verdict-grid', '- [x] Residency `@check{fail}` text'));
    assert.equal(f?.severity, 'warning');
    assert.equal(f.classToken, 'verdict-grid');
    assert.ok(hit(grid('pricing', '- [/] SSO via `SAML`')), 'pricing composes too');
  });
  test('a criterion with no leading check, no code, or another layout is left alone', () => {
    assert.equal(hit(grid('verdict-grid', '- Residency `@check{fail}` text')), undefined);
    assert.equal(hit(grid('verdict-grid', '- [x] Residency in the EU')), undefined);
    assert.equal(hit(grid('checklist', '- [x] Residency `[!]` text')), undefined);
  });
});

describe('lint-core: list-depth-unsupported', () => {
  // A list shape a designed layout has no look for warns (owner, 2026-11-20): a list nested deeper than
  // the levels its manifest declares, or a second list after a line of prose. Prose layouts take any list.
  const vocab = { names: new Set(['agenda', 'cards-grid', 'list-steps', 'regulatory-update', 'content', 'kanban']), modifiers: new Set() };
  const shapes = (cls, body) =>
    core.lintTextWith(`---\nmarp: true\n---\n\n<!-- @meta{class=${cls}} -->\n\n## H\n\n${body}\n`, vocab)
      .filter((f) => f.rule === 'list-depth-unsupported')
      .map((f) => `${f.severity}:${f.line}`);

  test('a sublist under a one-level layout warns, once per list, naming its first item', () => {
    assert.deepEqual(shapes('agenda', '- One\n  1. a\n  2. b\n- Two\n  - c'), ['warning:1. a', 'warning:- c']);
    assert.deepEqual(shapes('agenda', '- One\n- Two'), []);
  });
  test('a declared body level is the design; one level more warns', () => {
    assert.deepEqual(shapes('cards-grid', '- A\n  - body\n- B\n  - body'), []);
    assert.deepEqual(shapes('cards-grid', '- A\n  - body\n    - deep'), ['warning:- deep']);
    assert.deepEqual(shapes('kanban', '- Lane\n  - Card `S`\n    - team-a'), []);
  });
  test('a list after a line of prose is an aside and warns; one under a heading is a section and does not', () => {
    assert.deepEqual(shapes('list-steps', '1. A\n   - a\n\nOpen risks:\n\n- x'), ['warning:- x']);
    assert.deepEqual(shapes('regulatory-update', '### Added\n\n- A\n  - `x`\n\n### Amended\n\n- B\n  - `y`'), []);
  });
  test('CommonMark decides where a list ends: no false aside or sublist (the #3330 review)', () => {
    // A lazy continuation stays in its item; an ordered marker past 1 cannot interrupt a paragraph;
    // a thematic break and an indented code block are not lists; a setext heading ends the prose.
    assert.deepEqual(shapes('agenda', '- One long item\ncontinued lazily\n- Two'), []);
    assert.deepEqual(shapes('agenda', '- One\n- Two\n\nRevenue grew in\n2026. It was strong.'), []);
    assert.deepEqual(shapes('agenda', '- One\n\nSome prose.\n\n* * *'), []);
    assert.deepEqual(shapes('agenda', '- One\n- Two\n\nExample:\n\n    - not a list'), []);
    assert.deepEqual(shapes('regulatory-update', '- A\n  - `x`\n\nAmended\n-------\n\n- B\n  - `y`'), []);
    // Four columns in is never a new item: a paragraph's next line, or a code block inside an item.
    assert.deepEqual(shapes('agenda', '- One\n- Two\n\nRevenue grew\n    - still the paragraph'), []);
    // Before the first list too: `2. x` stays in the paragraph, so the one list below is no aside.
    assert.deepEqual(shapes('agenda', 'Intro\n    more\n2. x\n\nAlso:\n\n- One'), []);
    assert.deepEqual(shapes('agenda', '- One\n\n      - code in item\n- Two'), []);
    // A real nested list is still read: four in against a content column of two, after a blank line.
    assert.deepEqual(shapes('agenda', '- One\n\n    - real nested'), ['warning:- real nested']);
  });
  test('a raw-HTML block between two lists is prose, as the engine counts it', () => {
    assert.deepEqual(shapes('agenda', '- One\n\n<div class="x">\nnote\n</div>\n\n- Two'), ['warning:- Two']);
  });
  test('a pane answers to its own layout', () => {
    const vocabP = { names: new Set(['columns', 'agenda', 'content']), modifiers: new Set() };
    const found = core.lintTextWith('---\nmarp: true\n---\n\n<!-- @meta{layout=columns} -->\n\n## T\n\n<!-- @meta{pane=agenda} -->\n\n- One\n  - sub\n\n<!-- @meta{pane=content} -->\n\n- a\n  - b\n', vocabP)
      .filter((f) => f.rule === 'list-depth-unsupported').map((f) => `${f.classToken}:${f.line}`);
    assert.deepEqual(found, ['agenda:- sub']);
  });
  test('a quoted list, a raw-HTML list and a prose layout are left alone', () => {
    assert.deepEqual(shapes('agenda', '- One\n\n> - quoted\n>   - deep'), []);
    assert.deepEqual(shapes('agenda', '- One\n\n<div>\n\n- raw\n  - deep\n\n</div>'), []);
    assert.deepEqual(shapes('content', '- One\n  - two\n    - three\n\nAlso:\n\n- four'), []);
  });
});
