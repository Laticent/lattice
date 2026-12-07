/**
 * The plugin conformance harness: runs every in-tree plugin's `<name>.fixtures.md` against the
 * engine, and holds every plugin to the promises the host makes on its behalf
 * (engineering/decisions/2026-09-27-plugin-system.md §4.12).
 *
 * A plugin author writes CASES, never a harness. Each `##` heading in the fixtures file is one
 * case: a ```markdown fence as the input and bullets as assertions — `renders \`x\``,
 * `omits \`x\``, `detect true|false`. On every case the harness also checks, with no bullet
 * needed:
 *
 *   - the render does not throw;
 *   - `detect` is a SUPERSET of the parser: if the plugin's own rules turned the input into
 *     one of its tokens, or wrote one of its fences, `detect(input)` is true (the host's
 *     `usesPlugin`: the plugin's own `detect`, or the probe it derives from the fence names). It may say true more often (math's pre-scan
 *     over-matches on purpose); it may never miss, because a miss ships unrendered content.
 *     "The parser" is BOTH a bare commonmark instance with only this plugin's grammar AND the
 *     engine's own parser (`engineTokens`, lib/engine/test-seams.js), unioned — see `pluginTokens` for why neither alone does;
 *   - with the plugin disabled, none of its rules or renderers are installed, and the render
 *     still does not throw.
 *
 * And across the registry: every rule declines every character it does not declare as a trigger,
 * the fixtures file exists and has cases, every syntax token, fence and
 * fence alias the manifest declares is exercised by at least one case, a disabled plugin's fences
 * fall back to ordinary code blocks, and the host's fail-soft wrapper turns a
 * throwing or non-string renderer into the declared degradation.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const MarkdownIt = require('markdown-it');

const { createEngine } = require('../../../lib/engine');
const { engineTokens } = require('../../../lib/engine/test-seams.js');
const { PLUGINS, failSoft, installPlugins } = require('../../../lib/plugins/host');

const PLUGINS_DIR = path.join(__dirname, '../../../lib/plugins');
// The plugins with an inline-code kind (`contributes.inline`), which an author types into prose like a syntax rule.
const INLINE_PLUGINS = new Set(require('../../../lib/plugins/inline.generated.js').INLINE.map((r) => r.plugin));

/**
 * Parse a fixtures file into cases: `{ title, input, assertions: [{ op, value }] }`.
 *
 * Strict on purpose, because a fixture that silently asserts less than it reads is worse than
 * none: a `## ` line splits cases only OUTSIDE a fence (so an input may hold slide headings), and
 * any line that looks like an assertion — a bullet or a `renders` / `omits` / `detect` word at
 * the start — must parse exactly, or the file fails.
 */
function parseFixtures(text) {
  const cases = [];
  let current = null;
  let fence = null; // the opening fence's backticks while inside one
  let input = null;
  for (const line of text.split('\n')) {
    if (fence) {
      if (line.trim() === fence) {
        fence = null;
        if (input) {
          current.input = input.join('\n');
          input = null;
        }
      } else if (input) input.push(line);
      continue;
    }
    const open = line.match(/^(`{3,})(\S*)\s*$/);
    if (open) {
      fence = open[1];
      if (current && open[2] === 'markdown' && current.input === undefined) input = [];
      continue;
    }
    if (line.startsWith('## ')) {
      current = { title: line.slice(3).trim(), input: undefined, assertions: [] };
      cases.push(current);
      continue;
    }
    if (!current) continue;
    const m = line.match(/^- (renders|omits) `(.+)`\s*$/) || line.match(/^- (detect) (true|false)\s*$/);
    if (m) current.assertions.push({ op: m[1], value: m[2] });
    else if (/^\s*[-*+]\s|^\s*(renders|omits|detect)\b/.test(line)) {
      assert.fail(`fixture case "${current.title}": unreadable assertion ${JSON.stringify(line)} — write "- renders \`…\`", "- omits \`…\`" or "- detect true|false"`);
    }
  }
  assert.equal(fence, null, 'a fixtures file ends inside an unclosed fence');
  for (const c of cases) {
    assert.ok(c.input !== undefined, `fixture case "${c.title}" has no \`\`\`markdown input fence`);
    assert.ok(c.assertions.length, `fixture case "${c.title}" asserts nothing`);
  }
  return cases;
}

/** Every name a plugin's fences answer to — `fence:<name>`, the alias's own name for an alias. */
function fenceClaims(plugin) {
  return Object.entries(plugin.fences || {}).flatMap(([name, decl]) => [name, ...decl.aliases.map((a) => a.name)]);
}

/**
 * Every token type the plugin's own rules emit for `src` (children included), and `fence:<name>`
 * for every fence the plugin's fence table would take — over TWO parses, unioned:
 *
 *   - a bare CommonMark instance with only this plugin's grammar, which sees what the plugin's
 *     rules do on their own; and
 *   - the ENGINE's own parser (`engineTokens(createEngine(), src)`, the memoized markdown-it `render` uses,
 *     with `html: true`, every other plugin and every LATTICE_PLUGINS rule), which sees what a
 *     render sees.
 *
 * Neither alone is enough, and both directions were measured. The engine's parse can HIDE a token
 * a render still typesets: a glossary slide's core rule rebuilds its cells, so `$b$` in a glossary
 * definition renders as math and is absent from the token stream. A bare parse can see a token
 * the engine never makes (a table header row, front matter). `detect` must cover every token
 * EITHER finds — it may over-match, never miss — so the arm checks the union. (Until phase C this
 * read the bare parse alone, a known limit recorded in the plugin-system note §11.)
 * @param {object} plugin
 * @param {string} src
 * @param {(src: string) => object[]} [engineParse]  injectable, so the arm itself can be tested
 */
function pluginTokens(plugin, src, engineParse = (s) => engineTokens(sharedEngine(), s)) {
  const md = new MarkdownIt('commonmark');
  const { installGrammar } = requireGrammarHost();
  installGrammar(md, { grammar: [plugin] });
  const claims = new Set(fenceClaims(plugin));
  const found = new Set();
  const walk = (tokens) => {
    for (const t of tokens) {
      if (plugin.syntax[t.type]) found.add(t.type);
      const name = (t.info || '').trim().split(/\s+/, 1)[0];
      if (t.type === 'fence' && claims.has(name)) found.add(`fence:${name}`);
      if (t.children) walk(t.children);
    }
  };
  walk(md.parse(src, {}));
  walk(engineParse(src));
  return found;
}

let engineInstance;
const sharedEngine = () => (engineInstance ??= createEngine());

let grammarHost;
function requireGrammarHost() {
  grammarHost ??= require('../../../lib/plugins/host-grammar.mjs');
  return grammarHost;
}
const usesPlugin = (plugin, src) => requireGrammarHost().usesPlugin(plugin, src);

/**
 * THE HOSTILE GROUP (spec/LPM.md §3.5): every case whose heading starts `hostile:` is held to the host's inert-output
 * checks, with no bullet needed, on top of its own. The resolver refuses an inline plugin with no such case, so every
 * plugin an author types into prose proves these on its own hostile inputs:
 *   - no `<script` element, in any case;
 *   - no event-handler attribute on any element (` on…=` inside a tag);
 *   - no `javascript:` or `vbscript:` address as an attribute's value;
 *   - the render finishes inside the host's time budget for one paragraph.
 * A render that keeps the hostile text as text, or refuses it back to inline code, passes; markup that acts does not.
 */
const HOSTILE_BUDGET_MS = 3000;
// The render is PARSED as a browser parses it (parse5), never matched with a regex: `<img/onerror=…>`, a `>` inside a
// quoted value and an entity-encoded `javascript:` all slip past a pattern (the red team on #3864). The checks are the
// security table's own (lib/core/content-policy.js), on the attribute values as the parser decoded them.
const policy = require('../../../lib/core/content-policy.js');
const ACTIVE_TAGS = new Set([...policy.FORBID_TAGS.filter((t) => t !== 'style'), 'frame', 'frameset', 'portal', 'applet']);
function hostileInert(html, ms) {
  const parse5 = require('parse5');
  const stack = [parse5.parseFragment(String(html))];
  while (stack.length) {
    const node = stack.pop();
    if (node.tagName) {
      assert.ok(!ACTIVE_TAGS.has(node.tagName), `a hostile case rendered a <${node.tagName}> element`);
      for (const { name, value } of node.attrs || []) {
        assert.ok(!policy.isEventHandlerAttr(name), `a hostile case rendered an event handler: ${name}="${value.slice(0, 60)}"`);
        assert.ok(name !== 'srcdoc', 'a hostile case rendered srcdoc');
        // The URL parser drops tab, LF and CR anywhere and leading controls; an address is tested as it would be read.
        let addr = value.replace(/[\t\n\r]/g, '');
        while (addr && addr.charCodeAt(0) <= 0x20) addr = addr.slice(1);
        assert.ok(!policy.isScriptUrl(addr), `a hostile case rendered a script address: ${name}="${value.slice(0, 60)}"`);
        assert.ok(!/^data:text\/html/i.test(addr), `a hostile case rendered an HTML data address: ${name}`);
        if (name === 'style') {
          assert.ok(!policy.STYLE_SCRIPT_RE.test(value), `a hostile case rendered a scripting style: ${value.slice(0, 60)}`);
          assert.doesNotMatch(value, /position\s*:\s*(?:fixed|sticky)/i, `a hostile case rendered a covering position: ${value.slice(0, 60)}`);
          assert.doesNotMatch(value, /url\s*\(/i, `a hostile case rendered a fetching style: ${value.slice(0, 60)}`);
        }
      }
    }
    for (const c of node.childNodes || []) stack.push(c);
    if (node.content) stack.push(node.content); // a <template>'s fragment
  }
  assert.ok(ms < HOSTILE_BUDGET_MS, `a hostile case took ${Math.round(ms)} ms, past the ${HOSTILE_BUDGET_MS} ms budget`);
}

// The harness's own failing arm (HARD RULE #34): every bypass the red team fed the first, regex-based check is caught.
test('the hostile check catches what acts, however it is spelled', () => {
  for (const bad of [
    '<img/onerror=alert(1) src=x>',
    '<img alt=">" onerror=alert(1) src=x>',
    '<a href="&#106;avascript:alert(1)">x</a>',
    '<a href="java&#x09;script:alert(1)">x</a>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<span style="position:fixed;top:0;background:url(//evil.test/x)">x</span>',
    '<SCRIPT>alert(1)</SCRIPT>',
  ]) assert.throws(() => hostileInert(bad, 0), assert.AssertionError, bad);
  assert.doesNotThrow(() => hostileInert('<span class="katex">&lt;script&gt;</span><code>`{x" onclick="y}`</code>', 0));
});

describe('plugin conformance — every in-tree plugin, from its own fixtures', () => {
  assert.ok(PLUGINS.length > 0, 'the registry lists no plugins');
  const engine = createEngine();

  for (const plugin of PLUGINS) {
    const file = path.join(PLUGINS_DIR, plugin.name, `${plugin.name}.fixtures.md`);

    describe(`${plugin.name}`, () => {
      test('an inline plugin ships a hostile: group', () => {
        const typed = Object.values(plugin.syntax).some((r) => r.kind === 'inline') || INLINE_PLUGINS.has(plugin.name);
        if (!typed || !fs.existsSync(file)) return;
        assert.ok(parseFixtures(fs.readFileSync(file, 'utf8')).some((c) => c.title.startsWith('hostile:')), `${plugin.name} brings inline syntax and has no "hostile:" case`);
      });
      test('ships a fixtures file with cases', () => {
        assert.ok(fs.existsSync(file), `${path.relative(process.cwd(), file)} is missing — every plugin ships fixtures`);
        assert.ok(parseFixtures(fs.readFileSync(file, 'utf8')).length > 0);
      });
      if (!fs.existsSync(file)) return;
      const cases = parseFixtures(fs.readFileSync(file, 'utf8'));
      const disabledEngine = createEngine({ plugins: { disabled: [plugin.name] } });

      test('disabled, none of its rules or renderers are installed', () => {
        const md = new MarkdownIt('commonmark');
        installPlugins(md, { disabled: [plugin.name] });
        const names = [...md.inline.ruler.__rules__, ...md.block.ruler.__rules__].map((r) => r.name);
        for (const token of Object.keys(plugin.syntax)) {
          assert.ok(!names.includes(token), `rule "${token}" installed although ${plugin.name} is disabled`);
          assert.equal(md.renderer.rules[token], undefined, `renderer "${token}" installed although ${plugin.name} is disabled`);
        }
      });

      test('every declared syntax token, fence and fence alias is exercised by a case', () => {
        const exercised = new Set(cases.flatMap((c) => [...pluginTokens(plugin, c.input)]));
        for (const token of Object.keys(plugin.syntax)) {
          assert.ok(exercised.has(token), `no fixture case produces "${token}"`);
        }
        for (const name of fenceClaims(plugin)) {
          assert.ok(exercised.has(`fence:${name}`), `no fixture case writes a \`\`\`${name} fence`);
        }
      });

      test('disabled, its fences render as ordinary code blocks', () => {
        for (const name of fenceClaims(plugin)) {
          const { html } = disabledEngine.render(`\`\`\`${name}\n{}\n\`\`\`\n`);
          assert.match(html, /<pre[^>]*><code/, `a \`\`\`${name} fence did not fall back to a code block with ${plugin.name} disabled`);
          assert.ok(!html.includes(`data-lattice-hydrate="${plugin.name}"`), `${plugin.name}'s placeholder rendered although it is disabled`);
        }
      });

      for (const c of cases) {
        test(c.title, () => {
          const started = performance.now();
          const { html } = engine.render(c.input);
          if (c.title.startsWith('hostile:')) hostileInert(html, performance.now() - started);
          const tokens = pluginTokens(plugin, c.input);
          for (const { op, value } of c.assertions) {
            if (op === 'renders') assert.ok(html.includes(value), `expected the render to contain ${JSON.stringify(value)}`);
            if (op === 'omits') assert.ok(!html.includes(value), `expected the render NOT to contain ${JSON.stringify(value)}`);
            if (op === 'detect') assert.equal(usesPlugin(plugin, c.input), value === 'true', 'detect(source)');
          }
          if (tokens.size) {
            assert.equal(usesPlugin(plugin, c.input), true, `the parser emitted ${[...tokens].join(', ')} but detect() missed it`);
          }
          assert.doesNotThrow(() => disabledEngine.render(c.input), 'the render with the plugin disabled threw');
        });
      }
    });
  }
});

/**
 * THE TRIGGER-HONESTY ARM. The resolver refuses two plugins that DECLARE one trigger character —
 * but nothing proved a rule fires only on the characters it declares, so a rule that also claimed
 * `#` would collide with a heading, or with another plugin's rule, and pass every check
 * (plugin-system note §11, known limit 2). Here every rule of every plugin is fed each printable
 * ASCII character it does NOT declare, at the position it is asked about, in both silent and
 * non-silent mode, and must decline without moving the parser.
 */
describe('plugin rules fire only on their declared triggers', () => {
  const md = new MarkdownIt('commonmark');
  // Every printable ASCII character, plus a few non-ASCII ones a rule could wrongly claim: a
  // block rule runs at EVERY line start, so it sees these too (HARD RULE #25 checker: a block rule
  // opening on `€` passed the ASCII-only first cut).
  const chars = [];
  for (let c = 0x20; c < 0x7f; c++) chars.push(String.fromCharCode(c));
  chars.push('€', '\u00a0', '§', '·', '→', '\u200b');

  // The undeclared character, in shapes a rule that wrongly opened on it would go on to CLOSE:
  // itself as its own closer, doubled and tripled (a `%%` or `###` run), a real `$` closer, and a
  // real `$$` block after it. The first cut used one shape and missed `#`; the second used four and
  // missed `%%`, `##` and a non-zero position — all measured by mutation.
  const shapes = (ch) => [
    `${ch}a${ch} tail`, `${ch}${ch}a${ch}${ch} tail`, `${ch}${ch}${ch}a${ch}${ch}${ch}\n`,
    `${ch}a$ tail`, `${ch}${ch}a$ tail`, `${ch}a b\n`, `${ch}$$x$$ $a$\n$$\nb\n$$\n`,
  ];

  const rules = PLUGINS.flatMap((plugin) => Object.entries(plugin.syntax).map(([token, rule]) => ({ plugin, token, rule })));
  test('there are rules to check (guard against a vacuous pass)', () => {
    assert.ok(rules.length > 0, 'no plugin declares a syntax rule, so this arm checks nothing');
  });

  for (const { plugin, token, rule } of rules) {
    test(`${plugin.name}: ${token} declines every character but ${rule.triggers.join(' ')}`, () => {
      // The rule as the host installs it: run with the state facade, never markdown-it's live state (host-grammar.mjs).
      const guarded = (r) => (r.run.rule ? r.run : requireGrammarHost().guardedRule(r.run, plugin.name, new Set(Object.keys(plugin.syntax))));
      const claimed = [];
      for (const ch of chars) {
        if (rule.triggers.includes(ch)) continue;
        // A BLOCK rule reads a line after its indentation (`bMarks + tShift`), so leading
        // whitespace is not the character at the rule's start — the `$` behind it is, and that one
        // is declared. NBSP is not indentation to markdown-it, so it stays in.
        if (rule.kind === 'block' && ch === ' ') continue;
        for (const shape of shapes(ch)) {
          for (const silent of [true, false]) {
            const where = `${JSON.stringify(ch)} in ${JSON.stringify(shape.slice(0, 12))} (silent=${silent})`;
            if (rule.kind === 'inline') {
              // At the start of the text AND mid-text: an inline rule is asked at every position.
              for (const [src, pos] of [[shape, 0], [`x ${shape}`, 2]]) {
                const state = new md.inline.State(src, md, {}, []);
                state.pos = pos;
                const pending = state.pending;
                if (guarded(rule)(state, silent) || state.pos !== pos || state.tokens.length || state.pending !== pending) claimed.push(`${where} at ${pos}`);
              }
            } else {
              const state = new md.block.State(shape, md, {}, []);
              const before = { parentType: state.parentType, lineMax: state.lineMax, blkIndent: state.blkIndent };
              const moved = guarded(rule)(state, 0, state.lineMax, silent) || state.line !== 0 || state.tokens.length
                || state.parentType !== before.parentType || state.lineMax !== before.lineMax || state.blkIndent !== before.blkIndent;
              if (moved) claimed.push(where);
            }
          }
        }
      }
      assert.deepEqual(claimed, [], `${token} claimed characters it does not declare as triggers, or changed the parser's state while declining`);
    });
  }
});

describe('the detect-superset arm reads the engine\'s parse too', () => {
  // The arm itself, on an injected "engine" that tokenizes something the bare parse does not:
  // the union must carry it, so a `detect` that misses it fails the arm.
  test('a token only the engine parse produces is in the set detect must cover', () => {
    const math = PLUGINS.find((p) => p.name === 'math');
    const src = 'plain words, nothing a bare parse calls math';
    assert.equal(pluginTokens(math, src, () => []).size, 0);
    const fakeEngine = () => [{ type: 'paragraph_open' }, { type: 'inline', children: [{ type: 'math_inline', content: 'x' }] }];
    assert.deepEqual([...pluginTokens(math, src, fakeEngine)], ['math_inline']);
  });
  test('the default engine parse is the real one: a math fixture tokenizes through it', () => {
    const math = PLUGINS.find((p) => p.name === 'math');
    const onlyEngine = pluginTokens(math, 'The area is $\\pi r^2$.', (s) => engineTokens(sharedEngine(), s));
    assert.ok(onlyEngine.has('math_inline'));
  });
});

describe('plugin host — fail-soft at the render step', () => {
  const token = { content: 'a < b & c' };
  const tokens = [token];
  test('a throwing renderer degrades to escaped source', () => {
    const rule = failSoft(() => { throw new Error('boom'); }, {}, 'source', 'inline');
    assert.equal(rule(tokens, 0, {}, {}), 'a &lt; b &amp; c');
  });
  test('a non-string result degrades too; a block keeps its paragraph', () => {
    const rule = failSoft(() => 42, {}, 'source', 'block');
    assert.equal(rule(tokens, 0, {}, {}), '<p>a &lt; b &amp; c</p>\n');
  });
  test('code-block and hidden degradations', () => {
    assert.equal(failSoft(() => null, {}, 'code-block', 'block')(tokens, 0, {}, {}), '<pre><code>a &lt; b &amp; c</code></pre>\n');
    assert.equal(failSoft(() => null, {}, 'hidden', 'inline')(tokens, 0, {}, {}), '');
  });
  test('a string result passes through untouched', () => {
    assert.equal(failSoft(() => '<b>ok</b>', {}, 'source', 'inline')(tokens, 0, {}, {}), '<b>ok</b>');
  });
  test('the renderer receives a frozen view of its token and the frozen ctx, never the token or the env', () => {
    const ctx = Object.freeze({ name: 'x', options: Object.freeze({ a: 1 }), family: 'tall' });
    const env = { page: 3 };
    let seen;
    failSoft((...args) => { seen = args; return ''; }, ctx, 'source', 'inline')(tokens, 0, {}, env);
    assert.equal(seen.length, 2, 'two arguments: the view and the ctx (2026-11-01-plugin-contract-hollywood.md §4)');
    assert.notEqual(seen[0], token, 'a view, not the live token');
    assert.ok(Object.isFrozen(seen[0]));
    assert.equal(seen[0].content, token.content);
    assert.equal(seen[1], ctx);
  });
});
