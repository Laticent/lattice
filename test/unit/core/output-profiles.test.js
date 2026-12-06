/**
 * The inline contract's security, as data (#3666 S6; spec/LPM.md §3.6;
 * engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §4.1 and §8.9).
 *
 * A plugin DECLARES what its renderers emit (`render.output`) and may ask for TIGHTER bounds (`limits`). The HOST owns
 * one profile per output kind (lib/core/output-profiles.js OUTPUT_PROFILES, every entry with its justification), and
 * three readers enforce it: the KaTeX wall, the Export-to-Marp bake and the slide sanitizer. Three guarantees, each
 * with a failing arm, the same shape as #3845's `remoteRefs` (test/unit/core/fence-refs.test.js):
 *
 *   1. CORE ENFORCES. Whatever a manifest declares, the host's checks run: the wall refuses output off the profile, a
 *      plugin that declares the slide floor (`html`) still goes through the full sanitizer, never raw, and the host
 *      passes the bounds to the library LAST, so no option a renderer writes can widen one.
 *   2. A PLUGIN ONLY NARROWS. A manifest can lower a bound and choose a kind the host already reviewed; it can never
 *      raise a bound, and no manifest field adds a tag, an attribute or a style.
 *   3. CORE VALIDATES. The build refuses an unknown kind, a bound above its ceiling or of the wrong type, and the
 *      profile table itself is censused: no entry without a `why`, no fetching, scripting or raw-text vocabulary.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const policy = require('../../../lib/core/output-profiles.js');
const { PROFILE_SLIDE_TAGS } = require('../../../lib/core/content-policy.js');
const { OUTPUT_PROFILES, OUTPUT_KINDS, effectiveLimits, libraryLimits, limitsErrors, outputProfileErrors } = policy;
const wall = require('../../../lib/plugins/host-katex-wall.js');
const { resolvePlugins } = require('../../../lib/plugins/resolve.js');

const ROOT = path.join(__dirname, '../../..');
const clone = (v) => JSON.parse(JSON.stringify(v));

/** A minimal in-tree plugin with one inline rule, the resolver test's shape, plus the manifest fields under test. */
function plugin(manifest = {}, exportsExtra = {}) {
  const syntax = { t_inline: { kind: 'inline', anchor: { after: 'escape' }, triggers: ['@'], ...(manifest.rule || {}) } };
  const { rule, services, ...rest } = manifest;
  return {
    folder: 'p',
    manifest: { type: 'plugin', format: 1, name: 'p', api: 1, title: 'p', description: 'p', contributes: { syntax, ...(services ? { services } : {}) }, ...rest },
    exports: { rules: ['t_inline'], renderers: ['t_inline'], detect: true, hostileCases: 2, ...(services ? { services } : {}), ...exportsExtra },
  };
}
const errorsOf = (p) => resolvePlugins([p]).errors;

describe('guarantee 1: the host enforces, whatever a manifest says', () => {
  test('the wall refuses typeset output that steps off the profile', () => {
    for (const bad of [
      '<span class="katex"><img src="x" onerror="alert(1)"></span>',
      '<span style="position:fixed;top:0">x</span>',
      '<span style="background:url(https://x.test/a.png)">x</span>',
      '<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><annotation-xml encoding="text/html"><b>x</b></annotation-xml></semantics></math>',
      '<span><a href="javascript:alert(1)">x</a></span>',
      // An attribute the profile allows on ONE element, put on another: the check is per element, not one flat list.
      '<span d="M0 0">x</span>',
    ]) {
      assert.equal(wall.checkTypeset(bad, 'mathml'), false, bad);
      let out = null;
      try {
        out = wall.finish(bad, 'mathml');
      } catch {
        out = null; // fail closed: math.render.js shows the source
      }
      if (out !== null) assert.doesNotMatch(out, /onerror|position:\s*fixed|url\(|annotation-xml|javascript:|<a\b/i, `finish let it through: ${out}`);
    }
  });

  test('a plugin that declares the slide floor (`html`) still gets the full sanitizer, never its raw output', () => {
    assert.equal(wall.checkTypeset('<span>x</span>', 'html'), false, 'the floor has no strict profile to pass');
    const out = wall.finish('<span class="x">ok</span><img src="x" onerror="alert(1)"><script>alert(2)</script>', 'html');
    assert.match(out, /ok/);
    assert.doesNotMatch(out, /onerror|<script/i);
  });

  test('the host passes the bounds to the library LAST: a renderer cannot widen them', () => {
    // The ctx a renderer receives (lib/plugins/host.js renderCtx), and the options a hostile renderer would pass.
    const katex = require('../../../lib/plugins/host.js').renderCtx('math').wall('katex');
    const wide = { trust: true, maxSize: 1e9, maxExpand: 1e9, throwOnError: false };
    const link = katex.renderToString('\\href{https://example.com}{x}', wide);
    assert.doesNotMatch(link, /<a\b|href=/, 'trust reached the library');
    const rule = katex.renderToString('\\rule{100000em}{1em}', wide);
    const em = Math.max(...[...rule.matchAll(/width:\s*([\d.]+)em/g)].map((m) => Number(m[1])), 0);
    assert.ok(em <= OUTPUT_PROFILES.mathml.limits.maxSize.max, `a rule drew ${em}em, past the ceiling`);
    const bomb = katex.renderToString(`\\def\\a{x}${'\\a'.repeat(2000)}`, wide);
    assert.match(bomb, /Too many expansions/);
  });

  test('the wall checks style FUNCTIONS and an element\'s own namespace, not only words', () => {
    // Both values pass the style-value grammar (letters and parentheses), so only the function allowlist refuses `attr()`.
    assert.equal(wall.checkTypeset('<span style="color:attr(data-x)">x</span>', 'mathml'), false);
    assert.equal(wall.checkTypeset('<span style="color:rgb(1,2,3)">x</span>', 'mathml'), true);
    // `xmlns` may only name the element's own namespace.
    assert.equal(wall.checkTypeset('<math xmlns="http://www.w3.org/2000/svg"><mi>x</mi></math>', 'mathml'), false);
    assert.equal(wall.checkTypeset('<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>', 'mathml'), true);
  });

  test('the host binds the wall to the plugin\'s declared kind, its lowered time and the library bounds, last', () => {
    // A fake library records what the host hands it (lib/plugins/host.js `bindWall`). The manifest asks for MORE than
    // the ceilings, and the renderer passes wide options: the host still hands the ceilings, last, and the kind.
    const seen = [];
    const fake = { renderToString: (...args) => {
      seen.push(args);
      return 'ok';
    } };
    const { _bindWall } = require('../../../lib/plugins/host.js');
    _bindWall({ name: 'p', output: 'mathml', limits: { maxExpand: 1e9, timeMs: 100, trust: true } }, fake)
      .renderToString('x', { maxExpand: 1e9, maxSize: 1e9, trust: true, displayMode: true });
    const [src, options, bound] = seen[0];
    assert.equal(src, 'x');
    assert.equal(options.displayMode, true, 'the renderer\'s own options still reach the library');
    assert.equal(options.maxExpand, OUTPUT_PROFILES.mathml.limits.maxExpand.max);
    assert.equal(options.maxSize, OUTPUT_PROFILES.mathml.limits.maxSize.max);
    assert.equal(options.trust, false);
    assert.deepEqual(bound, { kind: 'mathml', timeMs: 100 }, 'the wall is told the kind the plugin declared and its lowered time');
    // A plugin that declares the floor is bound to it: the wall then runs the full sanitizer.
    _bindWall({ name: 'q' }, fake).renderToString('y', {});
    assert.equal(seen[1][2].kind, 'html');
  });

  test('the slide sanitizer adds only the profiles\' accessible tags, and the pane', async () => {
    const { ADD_TAGS } = await import('../../../lib/core/sanitize-slide-html.mjs');
    assert.deepEqual([...ADD_TAGS].sort(), [...PROFILE_SLIDE_TAGS, 'lat-pane'].sort());
    assert.ok(!ADD_TAGS.includes('annotation-xml'));
  });

  test('the export bake reads the same profile: the wall and the bake admit the same tags', () => {
    const { KATEX_ALLOWLIST } = require('../../../lib/export/marp-bundle-math.js');
    const tags = new Set(Object.keys(policy.profileTags('mathml')).map((t) => t.split(':')[1]));
    assert.deepEqual(Object.keys(KATEX_ALLOWLIST).sort(), [...tags].sort());
  });
});

describe('guarantee 2: a plugin only narrows', () => {
  test('a bound asked above its ceiling stays at the ceiling; a lower one is honored', () => {
    const c = OUTPUT_PROFILES.mathml.limits;
    for (const asked of [1e12, Infinity, -1, Number.NaN, '5', null, true]) {
      const got = effectiveLimits('mathml', { maxExpand: asked, maxSize: asked, timeMs: asked });
      assert.equal(got.maxExpand, c.maxExpand.max, `maxExpand ${asked}`);
      assert.equal(got.maxSize, c.maxSize.max, `maxSize ${asked}`);
      assert.equal(got.timeMs, c.timeMs.max, `timeMs ${asked}`);
    }
    assert.equal(effectiveLimits('mathml', { maxExpand: 7 }).maxExpand, 7);
  });

  test('a fixed bound ignores the request, and a key the kind does not bound is dropped', () => {
    const got = effectiveLimits('mathml', { trust: true, unbounded: 1, securityLevel: 'loose' });
    assert.equal(got.trust, false);
    assert.ok(!('unbounded' in got) && !('securityLevel' in got));
    assert.deepEqual(Object.keys(libraryLimits('mathml', {})).sort(), ['maxExpand', 'maxSize', 'trust']);
  });

  test('no manifest field can add a tag, an attribute or a style', () => {
    const Ajv2020 = require('ajv/dist/2020');
    const validate = new Ajv2020({ allErrors: true, strict: true, strictRequired: false }).compile(JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/plugin.schema.json'), 'utf8')));
    const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/math/math.manifest.json'), 'utf8'));
    delete base.$schema;
    assert.equal(validate(base), true, JSON.stringify(validate.errors));
    const allow = { tags: ['img'], attrs: ['onclick'], why: 'a plugin asking to widen the sanitizer' };
    for (const edit of [
      (m) => { m.sanitize = allow; },
      (m) => { m.render.sanitize = allow; },
      (m) => { m.contributes.syntax.math_inline.sanitize = allow; },
      (m) => { m.render.output = 'html-unsafe'; },
      (m) => { m.limits.allowTags = 'img'; },
      (m) => { m.limits.trust = 'yes'; },
    ]) {
      const m = clone(base);
      edit(m);
      assert.equal(validate(m), false, `accepted: ${edit.toString()}`);
    }
  });
});

describe('guarantee 3: the host validates every declaration and its own table', () => {
  test('the resolver refuses an output kind the host has no profile for', () => {
    assert.ok(errorsOf(plugin({ render: { parity: 'equivalent', degradesTo: 'source', output: 'svg-raw' } })).some((e) => /not an output kind the host has a profile for/.test(e)));
  });

  test('the resolver refuses a bound above its ceiling, a fixed bound asked otherwise, and an unknown bound', () => {
    const r = { parity: 'equivalent', degradesTo: 'source', output: 'mathml' };
    assert.ok(errorsOf(plugin({ render: r, limits: { maxExpand: 1e6 } })).some((e) => /above the host's ceiling/.test(e)));
    assert.ok(errorsOf(plugin({ render: r, limits: { trust: true } })).some((e) => /limits\.trust must be false/.test(e)));
    assert.ok(errorsOf(plugin({ render: r, limits: { allowHtml: 1 } })).some((e) => /has no such bound/.test(e)));
    assert.ok(errorsOf(plugin({ render: r, limits: { maxSize: -1 } })).some((e) => /a number of zero or more/.test(e)));
    assert.ok(errorsOf(plugin({ limits: { maxExpand: 1 } })).some((e) => /no bounds the host applies/.test(e)));
    assert.deepEqual(errorsOf(plugin({ render: r, limits: { maxExpand: 5, trust: false } })), []);
  });

  test('the resolver refuses a marker with no plainText, an editor with no atomic, and an inline plugin with no hostile group', () => {
    assert.ok(errorsOf(plugin({ rule: { marker: true } })).some((e) => /offers no plainText service/.test(e)));
    assert.deepEqual(errorsOf(plugin({ rule: { marker: true }, services: ['plainText'] })), []);
    assert.ok(errorsOf(plugin({ rule: { editor: { node: 'atom' } } })).some((e) => /does not mark it atomic/.test(e)));
    const block = plugin({});
    block.manifest.contributes.syntax.t_inline = { kind: 'block', anchor: { before: 'fence' }, triggers: ['@'], scansAhead: false, atomic: true, editor: { node: 'atom' } };
    assert.ok(errorsOf(block).some((e) => /only an inline rule has one/.test(e)));
    assert.ok(errorsOf(plugin({}, { hostileCases: 0 })).some((e) => /no "hostile:" cases/.test(e)));
  });

  test('the shipped table passes its census, and every kind a manifest may name is the floor or a profile', () => {
    assert.deepEqual(outputProfileErrors(), []);
    assert.deepEqual(OUTPUT_KINDS, ['html', ...Object.keys(OUTPUT_PROFILES)]);
    const schema = fs.readFileSync(path.join(ROOT, 'lib/plugins/plugin.schema.json'), 'utf8');
    assert.match(schema, new RegExp(`"output": \\{\\s*"enum": ${JSON.stringify(OUTPUT_KINDS).replace(/[[\]]/g, '\\$&').replace(/,/g, ', ')}`), 'the schema\'s render.output enum is the host\'s OUTPUT_KINDS');
  });

  test('the census refuses an entry with no why, a fetching or scripting attribute, a raw-text tag, a covering position and a fetching function', () => {
    const cases = [
      [(p) => { p.mathml.groups[0].why = ''; }, /no justification/],
      [(p) => { p.mathml.groups[0].attrs.push('onclick'); }, /event handler/],
      [(p) => { p.mathml.groups[0].attrs.push('href'); }, /can name an address/],
      [(p) => { p.mathml.groups[0].attrs.push('xlink:href'); }, /can name an address/],
      [(p) => { p.mathml.groups[0].tags.push('mathml:annotation-xml'); }, /no profile admits/],
      [(p) => { p.mathml.groups[0].tags.push('html:textarea'); }, /no profile admits/],
      [(p) => { p.mathml.groups[0].tags.push('span'); }, /is not <html\|svg\|mathml>:<tag>/],
      [(p) => { p.mathml.groups[0].tags.push('xhtml:span'); }, /is not <html\|svg\|mathml>:<tag>/],
      [(p) => { p.mathml.groups[0].attrs.push('my:attr'); }, /can name an address/],
      [(p) => { p.mathml.limits.maxSize.max = Number.POSITIVE_INFINITY; }, /`max` must be a finite number/],
      [(p) => { p.mathml.slideTags['annotation-xml'] = 'a long enough reason'; }, /never admits/],
      [(p) => { p.mathml.styles.positions.push('fixed'); }, /cover the slide/],
      [(p) => { p.mathml.styles.functions.push('url'); }, /can fetch or script/],
      [(p) => { p.mathml.styles.props.push('background-image'); }, /can fetch or script/],
      [(p) => { p.mathml.limits.maxSize.why = undefined; }, /no justification/],
      [(p) => { p.mathml.limits.maxSize.to = 'nobody'; }, /`to` must be/],
      [(p) => { p.html = clone(p.mathml); }, /slide floor, never a profile/],
    ];
    for (const [edit, want] of cases) {
      const p = clone(OUTPUT_PROFILES);
      edit(p);
      const errs = outputProfileErrors(p);
      assert.ok(errs.some((e) => want.test(e)), `the census missed ${edit.toString()}: ${errs.join('; ') || '(none)'}`);
    }
  });

  test('limitsErrors is the one check: the resolver and the table agree', () => {
    assert.deepEqual(limitsErrors('mathml', { maxSize: 20, maxExpand: 500, trust: false }), []);
    assert.equal(limitsErrors('mathml', { maxSize: 21 }).length, 1);
  });
});
