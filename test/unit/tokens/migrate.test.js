/**
 * Unit: lib/tokens/migrate.js, the one rewrite behind `lattice lint --fix` (`retired-token`, `on-mark-split`) and
 * `flipTheme` / `splitTheme` (token system T6, engineering/decisions/2026-11-27-token-system-1-0.md §9.12).
 *
 * The owner's bar for it: "our fix cannot break" a theme or a deck. Each of the five ways a rewrite could break one has
 * a pass arm and a failing arm (HARD RULE #34): the failing arm shows the check would catch the defect it names.
 *   1. a declaration that spans lines comes out whole;
 *   2. prose, backticks, comments and fenced code are never reported or rewritten;
 *   3. only THEME 1.0's renames are read, so an author's own `--dark-bg` stays theirs;
 *   4. an author's `--on-cat` is never overwritten, and lint and flipTheme write the same bytes;
 *   5. the work is linear in the input.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { migrate, deckCssRegions } = require('../../../lib/tokens/migrate');
const { PAIRS, PAIRS_1_0, SPLITS, flipTheme, splitTheme } = require('../../../lib/tokens/crosswalk');
const { cssTokens, tokenWork } = require('../../../lib/core/css-tokens');
const { fixAllDetailed, lintTextWith } = require('../../../lib/authoring/lint-core');
const { buildVocab } = require('../../../lib/authoring/lint');

const VOCAB = buildVocab();
const CSS_VOCAB = { ...VOCAB, sourceKind: 'css' };
const RULES = ['retired-token', 'on-mark-split'];
const fixCss = (css) => fixAllDetailed(css, CSS_VOCAB, undefined, RULES).text;
const fixDeck = (md) => fixAllDetailed(md, VOCAB, undefined, RULES).text;
const findings = (text, vocab = VOCAB) => lintTextWith(text, vocab).filter((f) => RULES.includes(f.rule));

/** Every declaration of a stylesheet, as the tokenizer reads it: `name → value` (the last one wins), or null when a
 *  value runs unbalanced into the next declaration (what a line-wise rewrite of a multi-line value did). */
function declarations(css) {
  const out = {};
  const toks = cssTokens(css).filter((t) => t.type !== 'ws' && t.type !== 'comment');
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type !== 'ident' || toks[i + 1]?.type !== ':' || !['{', ';'].includes(toks[i - 1]?.type)) continue;
    let depth = 0;
    let j = i + 2;
    for (; j < toks.length; j++) {
      const k = toks[j].type;
      if (k === '(' || k === 'function') depth++;
      else if (k === ')') depth--;
      else if ((k === ';' || k === '}') && depth === 0) break;
    }
    if (depth !== 0) return null;
    out[css.slice(t.from, t.to)] = css.slice(toks[i + 1].to, toks[j]?.from ?? css.length).trim().replace(/\s+/g, ' ');
    i = j;
  }
  return out;
}

describe('1. a declaration that spans lines comes out whole', () => {
  const MULTI = ':root {\n  --on-mark: light-dark(\n    #FFFFFF,\n    #111111\n  );\n  --bg: #fff;\n}\n';

  test('the split copies the whole value, and every declaration still parses', () => {
    for (const out of [fixCss(MULTI), splitTheme(MULTI)]) {
      const d = declarations(out);
      assert.ok(d, out);
      assert.equal(d['--on-cat'], 'light-dark( #FFFFFF, #111111 )');
      assert.equal(d['--on-mark'], d['--on-cat']);
      assert.equal(d['--bg'], '#fff');
    }
  });

  test('a rename inside a multi-line value is renamed in place', () => {
    const css = ':root {\n  --x: color-mix(\n    in srgb,\n    var(--chart-cat2) 40%,\n    white\n  );\n}';
    assert.equal(fixCss(css), css.replace('--chart-cat2', '--cat-2'));
  });

  test('failing arm: the check catches what a line-wise rewrite wrote (round 1, /tmp m.css)', () => {
    const broken = ':root {\n  --on-mark: light-dark(; --on-cat: light-dark(;\n    #FFFFFF,\n    #111111\n  );\n  --bg: #fff;\n}';
    const d = declarations(broken);
    assert.ok(d === null || d['--on-cat'] !== 'light-dark( #FFFFFF, #111111 )', 'the corrupt split reads as corrupt');
  });
});

describe('2. prose, backticks, comments and fenced code are never read', () => {
  const PROSE = [
    '---', 'marp: true', '---', '', '# Token history', '',
    'The old ink was `var(--cat-on-fill)` and the solid was --chart-cat1, now renamed.', '',
    '- Old names (--cat-1-fill, --cat-2-fill: red) are gone; `--on-mark: #000` is a mention.', '',
    '```css', 'section { --cat-1-fill: red; --on-mark: #000; }', '```', '',
    'A `<style>section{--cat-1-fill:red}</style>` in backticks and a `style="--on-mark:#000"` too.', '',
    '<style>', '/* was --cat-1-fill: red; var(--chart-cat1) */', 'section { content: "--cat-1-fill"; }', '</style>', '',
  ].join('\n');

  test('none is reported, and --fix leaves the deck byte-identical', () => {
    assert.deepEqual(findings(PROSE), []);
    assert.equal(fixDeck(PROSE), PROSE);
    assert.equal(migrate(PROSE, { kind: 'deck', pairs: PAIRS, splits: SPLITS }).text, PROSE);
  });

  test('a theme file\'s comments and strings keep their old names (the engine base, as written before T6)', () => {
    const css = '/* --cat-N-fill is the pale tier; var(--chart-cat1) */\n:root { --cat-1-fill: #eee; content: "--chart-cat1"; }';
    assert.equal(fixCss(css), '/* --cat-N-fill is the pale tier; var(--chart-cat1) */\n:root { --cat-1-pale: #eee; content: "--chart-cat1"; }');
  });

  test('failing arm: the same names in live CSS are reported and rewritten', () => {
    const live = `${PROSE}\n<style>\nsection { --cat-1-fill: red; --on-mark: #000; }\n</style>\n\n<p style="color: var(--chart-cat1)">x</p>\n`;
    const rules = findings(live).map((f) => f.rule).sort();
    assert.deepEqual([...new Set(rules)], ['on-mark-split', 'retired-token']);
    const out = fixDeck(live);
    assert.match(out, /section \{ --cat-1-pale: red; --on-mark: #000; --on-cat: #000; \}/);
    assert.match(out, /style="color: var\(--cat-1\)"/);
    assert.equal(out.slice(0, PROSE.length), PROSE, 'the prose above is untouched');
  });

  test('the regions are the front matter\'s style:, <style> blocks and style= attributes, and nothing else', () => {
    const md = '---\nstyle: |\n  section { --x: 1; }\n---\n\n<style>a{--y:2}</style>\n\n<b style="--z: 3">b</b>\n';
    assert.deepEqual(deckCssRegions(md).map((r) => md.slice(r.from, r.to).trim()), ['section { --x: 1; }', 'a{--y:2}', '--z: 3']);
  });
});

describe('3. only THEME 1.0\'s renames are read', () => {
  const PRIVATE = '<style>\nsection { --dark-bg: #000; --c-line: red; --scale-500: 1; --hljs-keyword: blue; --c1-light: #eee; color: var(--dark-bg); }\n</style>\n\n# x\n';

  test('an author\'s own --dark-bg, --c-line, --scale-500, --hljs-* and --c1-light are neither reported nor renamed', () => {
    assert.deepEqual(findings(PRIVATE), []);
    assert.equal(fixDeck(PRIVATE), PRIVATE);
    assert.ok(PAIRS_1_0.every((p) => !/^(c\d*-|c-|dark-|scale-|hljs-|bg-dark$)/.test(p.old)), 'PAIRS_1_0 holds no older pair');
  });

  test('the 1.0 set covers the print band', () => {
    const md = '<style>section{--print-cat-1-fill:#eee; --print-cat-on-mark:#000;}</style>\n\n# x\n';
    assert.equal(fixDeck(md), '<style>section{--print-cat-1-pale:#eee; --print-on-cat-edge:#000;}</style>\n\n# x\n');
  });

  test('failing arm: the historical map WOULD rename them onto live engine tokens, which is why lint does not use it', () => {
    const flipped = migrate(PRIVATE, { kind: 'deck', pairs: PAIRS, splits: [] }).text;
    assert.match(flipped, /--scheme-dark-bg: #000/);
    assert.match(flipped, /--mermaid-line: red/);
  });
});

describe('4. an author\'s --on-cat is never overwritten, and lint and flipTheme agree', () => {
  test('a theme that declares --on-cat anywhere is left alone, and is not warned', () => {
    const css = ':root { --on-mark: #fff; --on-cat: #111; }\n.dark { --on-mark: #000; }\n';
    assert.deepEqual(findings(css, CSS_VOCAB), []);
    assert.equal(fixCss(css), css);
    assert.equal(splitTheme(css), css);
  });

  test('a deck whose front matter declares --on-cat keeps it on every slide', () => {
    const md = '---\nmarp: true\nstyle: |\n  section { --on-cat: #222; }\n---\n\n# One\n\n---\n\n<style>\nsection.status { --on-mark: #000; }\n</style>\n\n# Two\n';
    assert.deepEqual(findings(md), []);
    assert.equal(fixDeck(md), md);
  });

  test('an --on-cat in a comment, a string or a fence does not count as declared', () => {
    const css = '/* --on-cat: #f00; */\n.a { content: "--on-cat: x"; --on-mark: #000; }';
    assert.equal(fixCss(css), '/* --on-cat: #f00; */\n.a { content: "--on-cat: x"; --on-mark: #000; --on-cat: #000; }');
    const md = '```css\nsection { --on-cat: #f00; }\n```\n\n<style>section{--on-mark:#000}</style>\n';
    assert.equal(fixDeck(md), '```css\nsection { --on-cat: #f00; }\n```\n\n<style>section{--on-mark:#000; --on-cat: #000;}</style>\n');
  });

  test('a nested rule gets the split inside its own block', () => {
    assert.equal(fixCss(':root { .x { --on-mark: #000 } }'), ':root { .x { --on-mark: #000; --on-cat: #000; } }');
  });

  test('lint --fix and flipTheme write the same bytes on a theme', () => {
    const css = ':root {\n  --chart-cat1: #c00; /* --cat-1-fill */\n  --on-mark: var(--cat-on-mark);\n}\n.d { --on-mark: #000 }\n';
    assert.equal(fixCss(css), flipTheme(css));
    assert.match(fixCss(css), /--on-mark: var\(--on-cat-edge\); --on-cat: var\(--on-cat-edge\);/);
  });

  test('failing arm: with no --on-cat in scope, the same theme is warned and split', () => {
    const css = ':root { --on-mark: #fff; }\n.dark { --on-mark: #000; }\n';
    assert.deepEqual(findings(css, CSS_VOCAB).map((f) => f.severity), ['warning', 'warning']);
    assert.equal(fixCss(css), ':root { --on-mark: #fff; --on-cat: #fff; }\n.dark { --on-mark: #000; --on-cat: #000; }\n');
  });
});

describe('one line can need both fixes', () => {
  test('a retired name and an --on-mark on the same line are both reported, and --fix does both', () => {
    const md = '<style>section { --on-mark:#111; --chart-cat1:#123456 }</style>\n\n# x\n';
    assert.deepEqual(findings(md).map((f) => f.rule).sort(), ['on-mark-split', 'retired-token']);
    assert.equal(fixDeck(md), '<style>section { --on-mark:#111; --on-cat: #111; --cat-1:#123456 }</style>\n\n# x\n');
  });
  test('failing arm: with --on-cat on the line, only the rename is left to report', () => {
    const md = '<style>section { --on-mark:#111; --on-cat:#111; --chart-cat1:#123456 }</style>\n\n# x\n';
    assert.deepEqual(findings(md).map((f) => f.rule), ['retired-token']);
  });
});

describe('a token 1.0 dropped is warned, never rewritten', () => {
  test('a read or a declaration of --bg-warm-mid is a dropped-token warning with no fix', () => {
    const css = ':root { --bg-warm-mid: #111; --accent-soft: var(--bg-warm-mid); }';
    const f = lintTextWith(css, CSS_VOCAB).filter((x) => x.rule === 'dropped-token');
    assert.equal(f.length, 1, 'one finding for the line');
    assert.equal(f[0].severity, 'warning');
    assert.ok(!f[0].autofixable);
    assert.equal(fixAllDetailed(css, CSS_VOCAB, undefined, ['dropped-token']).text, css);
  });
  test('failing arm: the same text in a comment is not reported', () => {
    assert.deepEqual(lintTextWith('/* --bg-warm-mid was the divider */ :root { --x: 1 }', CSS_VOCAB).filter((x) => x.rule === 'dropped-token'), []);
  });
});

describe('5. the work is linear in the input', () => {
  const N = 416 * 1024;
  const cases = {
    css: (n) => `:root{${'--cat-1-fill:x;'.repeat(Math.floor(n / 14))}}`,
    onMark: (n) => `:root{${'--on-mark: x '.repeat(Math.floor(n / 12))}}`,
    parens: (n) => `:root{--on-mark:${'('.repeat(n)}}`,
    blank: (n) => `:root{--on-mark: a${' '.repeat(n)}}`,
  };
  /** Tokens the CSS tokenizer produced for one run, per input byte. */
  const perByte = (fn, text) => {
    const before = tokenWork.tokens;
    fn(text);
    return (tokenWork.tokens - before) / text.length;
  };

  for (const [name, make] of Object.entries(cases)) {
    test(`${name}: at most one tokenizer pass, at 416 KB`, () => {
      assert.ok(perByte((t) => migrate(t, { kind: 'css', pairs: PAIRS_1_0, splits: SPLITS }), make(N)) <= 1, name);
    });
  }

  test('a deck at 416 KB: one pass over each CSS region, none over the prose', () => {
    const deck = '<style>a{--on-mark:#000}</style> style="--cat-1-fill:x" `x` '.repeat(Math.floor(N / 60))
      + '`'.repeat(N) + ' style="a"' + '<style'.repeat(N / 6);
    // Work, not time (HARD RULE #32): the regions are read by the shared markup reader in one pass, and each region by
    // one tokenizer pass, so the tokens produced never exceed the bytes read.
    assert.ok(perByte((t) => migrate(t, { kind: 'deck', pairs: PAIRS_1_0, splits: SPLITS }), deck) <= 1);
  });

  test('failing arm: a scan that re-reads the text per declaration is caught by the same budget', () => {
    const quadratic = (text) => {
      for (let at = text.indexOf('--'); at >= 0; at = text.indexOf('--', at + 2)) cssTokens(text, at);
    };
    assert.ok(perByte(quadratic, cases.css(16 * 1024)) > 1);
  });
});
