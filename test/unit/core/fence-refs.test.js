/**
 * The host's scan of a drawn fence's text (HARD RULE #22) and what a plugin's `remoteRefs` may do to it (spec/LPM.md
 * §3.4; engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.3). Three guarantees, each
 * pinned here (2026-11-01-plugin-contract-hollywood.md: walls and sanitizers belong to the host, and they only narrow):
 *   1. CORE OWNS ENFORCEMENT: the floor (lib/core/web-ref-readers.js `BASE_FENCE_FORBIDDEN`) runs for every block a
 *      runtime pass draws from its text, whatever a plugin declares, declares nothing, or is switched off.
 *   2. ONLY NARROWS: a manifest's rows add to the floor and never relax it.
 *   3. CORE VALIDATES THE PATTERNS: a pattern that does not compile, reads back differently, carries a flag but `i`, or has a catastrophic-backtracking shape fails the build by name.
 * And every row a plugin declares refuses its own `refuses` examples through every reader, so weakening one goes red.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../..');
const { mergeFenceRefs, BASE_FENCE_FORBIDDEN } = require('../../../lib/core/web-ref-readers.js');
const rr = require('../../../lib/core/remote-ref.js');
const { galleryRemoteRefs } = require('../../../lib/cli/gallery-gate.js');
const { remoteRefPatternErrors, resolvePlugins } = require('../../../lib/plugins/resolve.js');

/** Each floor row's own example: a construct any drawn text may not hold. */
const FLOOR_EXAMPLES = {
  'an HTML media tag in a label': 'flowchart LR\n  A["<img src=pic.png>"]',
  'a src/href/srcset attribute': 'flowchart LR\n  A["x src=pic.png"]',
  'a markdown image in a label': 'flowchart LR\n  A["![a](pic.png)"]',
  'a url()': 'flowchart LR\n  A-->B\n  style A fill:url(pic.png)',
  'an image-set()': 'flowchart LR\n  style A fill:image-set("pic.png" 1x)',
  'an `@import`': 'flowchart LR\n  A["@import x"]',
  'a protocol-relative or UNC path': 'flowchart LR\n  A["see //host/pic"]',
  'an entity code': 'flowchart LR\n  A["x&#58;y"]',
};

/** Every plugin manifest that declares `remoteRefs`. */
const declaring = fs
  .readdirSync(path.join(ROOT, 'lib/plugins'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
  .map((d) => path.join(ROOT, 'lib/plugins', d.name, `${d.name}.manifest.json`))
  .filter((f) => fs.existsSync(f))
  .map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
  .filter((m) => m.remoteRefs);

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const policyNames = (refs) => refs.filter((r) => r.startsWith('policy:')).map((r) => r.slice('policy:'.length));

describe('the floor and the plugins\' rows refuse their examples through every reader', () => {
  test('every floor row has an example, and the floor alone refuses it', () => {
    assert.deepEqual(Object.keys(FLOOR_EXAMPLES), BASE_FENCE_FORBIDDEN.map(([what]) => what), 'a floor row with no example here goes untested');
    for (const [what, ex] of Object.entries(FLOOR_EXAMPLES)) assert.ok(policyNames(rr.fenceRemoteRefs(ex, mergeFenceRefs([]))).includes(what), what);
  });

  test('a plugin declares remoteRefs (else this file checks no plugin row)', () => {
    assert.ok(declaring.length > 0);
  });

  for (const m of declaring) {
    const fences = rr.DRAWN.filter((d) => d.plugin === m.name);
    for (const row of m.remoteRefs.forbidden) {
      for (const ex of row.refuses) {
        test(`${m.name}: ${row.what} — refused by the fence reader, a drawn block, the page, front matter and the gallery gate`, () => {
          assert.ok(fences.length, `${m.name} draws no fence`);
          assert.ok(policyNames(rr.fenceRemoteRefs(ex, rr.fenceRefsOf(m.name))).includes(row.what), 'fence reader');
          for (const d of fences) {
            assert.ok(policyNames(rr.drawnFenceRemoteRefs(`language-${d.fence}`, ex)).includes(row.what), `a language-${d.fence} block`);
            assert.ok(policyNames(rr.remoteRefsInHtml(`<pre><code class="language-${d.fence}">${escapeHtml(ex)}</code></pre>`)).includes(row.what), 'the rendered page');
            const fenced = `# x\n\n\`\`\`${d.fence}\n${ex}\n\`\`\`\n`;
            assert.ok(policyNames(galleryRemoteRefs(fenced)).includes(row.what), 'the CLI gallery gate');
          }
          assert.ok(policyNames(rr.frontMatterRemoteRefs(ex)).includes(row.what), 'front matter');
        });
      }
    }
  }
});

describe('guarantee 1: core owns enforcement', () => {
  test('a drawn block whose plugin declares nothing, an empty list, or a missing policy still gets the whole floor', () => {
    for (const policies of [[], [undefined], [null], [{}], [{ forbidden: [] }], [{ named: {}, forbidden: [] }]]) {
      const merged = mergeFenceRefs(policies);
      for (const [what, ex] of Object.entries(FLOOR_EXAMPLES)) assert.ok(policyNames(rr.fenceRemoteRefs(ex, merged)).includes(what), `${JSON.stringify(policies)}: ${what}`);
    }
  });

  test('the readers take no off switch: a switched-off plugin\'s block is read the same', () => {
    // No reader of the floor consults plugin admission. The off set lives in lib/core/plugin-services.js and the engine;
    // the scan's three files never read it, so turning a plugin off cannot skip the scan.
    for (const file of ['lib/core/remote-ref.js', 'lib/core/web-ref-readers.js', 'lib/core/door-attr.mjs', 'lib/core/fence-refs.generated.js']) {
      const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      assert.doesNotMatch(src, /plugin-services|pluginsOff|plugin-admission|\boff\.has\(/, `${file} reads plugin admission`);
    }
    for (const d of rr.DRAWN) {
      for (const [what, ex] of Object.entries(FLOOR_EXAMPLES)) assert.ok(policyNames(rr.drawnFenceRemoteRefs(`language-${d.fence}`, ex)).includes(what), `${d.fence}: ${what}`);
    }
  });
});

describe('guarantee 2: a manifest only narrows', () => {
  test('a row named like a floor row with a never-matching pattern does not relax it', () => {
    const relax = BASE_FENCE_FORBIDDEN.map(([what]) => [what, /(?!)/, null]);
    const merged = mergeFenceRefs([{ forbidden: relax }]);
    for (const [what, ex] of Object.entries(FLOOR_EXAMPLES)) assert.ok(policyNames(rr.fenceRemoteRefs(ex, merged)).includes(what), what);
  });

  test('a plugin cannot change what a floor name decodes to, nor reach a prototype name', () => {
    const merged = mergeFenceRefs([{ named: { colon: 'x', sol: 'x', constructor: 'x' }, forbidden: [] }]);
    assert.equal(merged.named.colon, ':');
    assert.equal(merged.named.sol, '/');
    // `#constructor;` is not a name the floor reads, whatever an object's prototype holds.
    assert.ok(!rr.fenceRemoteRefs('A["#toString;"]', mergeFenceRefs([])).some((r) => /native code/.test(r)));
    // `http#colon;#sol;#sol;host` still reads as a remote address.
    assert.ok(rr.fenceRemoteRefs('A["http#colon;#sol;#sol;example.com/x"]', merged).some((r) => r === 'http://example.com/x'));
  });

  test('the schema refuses an allow-shaped field, at the top and on a row', () => {
    // The schema as tools/manifest-schemas.js compiles it (`makeAjv`): strict, every error.
    const Ajv2020 = require('ajv/dist/2020');
    const validate = new Ajv2020({ allErrors: true, strict: true, strictRequired: false }).compile(JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/plugin.schema.json'), 'utf8')));
    const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.manifest.json'), 'utf8'));
    const tries = [
      (m) => { m.remoteRefs.allow = ['an url()']; },
      (m) => { m.remoteRefs.except = ['a url()']; },
      (m) => { m.remoteRefs.forbidden[0].allow = true; },
      (m) => { m.remoteRefs.forbidden[0].replaces = 'a url()'; },
      (m) => { m.remoteRefs.forbidden[0].flags = 'g'; },
    ];
    assert.equal(validate(base), true, JSON.stringify(validate.errors));
    for (const edit of tries) {
      const m = structuredClone(base);
      edit(m);
      assert.equal(validate(m), false, `accepted: ${edit.toString()}`);
    }
  });
});

describe('guarantee 3: the host validates every pattern', () => {
  // The catastrophic sources are test data in a fixture: test/fixtures/fence-refs/hostile-patterns.json.
  const HOSTILE = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/fence-refs/hostile-patterns.json'), 'utf8')).patterns;

  test('a catastrophic pattern fails by name', () => {
    assert.equal(HOSTILE.length, 12);
    for (const pattern of HOSTILE) {
      const errors = remoteRefPatternErrors('p', { what: 'w', pattern, flags: '', refuses: ['x'] });
      assert.ok(errors.some((e) => /backtrack catastrophically/.test(e)), `${pattern}: ${errors.join('; ')}`);
    }
  });

  test('a stateful flag, a pattern that would break its literal, an unknown floor row: each fails by name', () => {
    assert.match(remoteRefPatternErrors('p', { what: 'w', pattern: 'x', flags: 'g' }).join(), /only `i` is allowed/);
    assert.match(remoteRefPatternErrors('p', { what: 'w', pattern: 'a/b', flags: '' }).join(), /does not read back as written/);
    assert.match(remoteRefPatternErrors('p', { what: 'w', pattern: '(', flags: '' }).join(), /does not compile/);
    assert.match(remoteRefPatternErrors('p', { what: 'w', pattern: 'x', flags: '', before: 'nope' }).join(), /not a row of the host's floor/);
  });

  test('the shipped rows and harmless shapes pass', () => {
    for (const m of declaring) for (const row of m.remoteRefs.forbidden) assert.deepEqual(remoteRefPatternErrors(m.name, row), [], `${m.name}: ${row.what}`);
    for (const pattern of ['[+]+', '[)]+', '\\(+', '\\)+', 'a{2}', '(?:a|b)c+']) assert.deepEqual(remoteRefPatternErrors('p', { what: 'w', pattern, flags: '' }), [], pattern);
  });

  test('the resolver runs it: a manifest with a catastrophic row does not resolve', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.manifest.json'), 'utf8'));
    manifest.remoteRefs.forbidden.push({ what: 'w', pattern: HOSTILE[0], flags: '', refuses: ['aaaa!'] });
    const { errors } = resolvePlugins([{ folder: 'mermaid', manifest, exports: { fences: [], hasBake: true, hasPass: true, hasHighlight: true, hasCheck: true, hasFigure: true, hasNarrate: true, editorGrammars: ['mermaid'] } }]);
    assert.ok(errors.some((e) => /backtrack catastrophically/.test(e)), errors.join('\n'));
  });

  test('only a plugin whose runtime pass draws its fences may declare remoteRefs', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.manifest.json'), 'utf8'));
    manifest.render.exec = { bake: 'subprocess' };
    const { errors } = resolvePlugins([{ folder: 'mermaid', manifest, exports: { fences: [], hasBake: true } }]);
    assert.ok(errors.some((e) => /declares remoteRefs but its fences are not drawn from their text/.test(e)), errors.join('\n'));
  });
});

describe('several plugins at once', () => {
  const a = { named: {}, forbidden: [['a construct A', /\bAAA\b/, null], ['a url()', /\bfoo\(/i, null]] };
  const b = { named: { semi: ';' }, forbidden: [['a construct B', /\bBBB\b/, 'a url()']] };
  const merged = mergeFenceRefs([a, b]);

  test('every plugin\'s rows apply, a shared label keeps both patterns, and `before` places a row', () => {
    const names = merged.rows.map(([what]) => what);
    assert.ok(names.includes('a construct A') && names.includes('a construct B'));
    assert.equal(names.indexOf('a construct B'), names.indexOf('a url()') - 1);
    const url = merged.rows.find(([what]) => what === 'a url()')[1];
    assert.equal(url.length, 2, 'the floor\'s url() pattern and plugin a\'s foo(');
    assert.ok(policyNames(rr.fenceRemoteRefs('x url(y)', merged)).includes('a url()'), 'the floor still refuses url(');
    assert.ok(policyNames(rr.fenceRemoteRefs('x foo(y)', merged)).includes('a url()'), 'and the plugin\'s wider pattern too');
  });

  test('a decode name a plugin adds is read, and the floor reads both spellings with no plugin at all', () => {
    assert.equal(merged.named.semi, ';');
    const floor = mergeFenceRefs([]);
    assert.ok(rr.fenceRemoteRefs('see http&colon;//example.com/x', floor).some((r) => r === 'http://example.com/x'), 'HTML spelling');
    assert.ok(rr.fenceRemoteRefs('see http#colon;#sol;#sol;example.com/x', floor).some((r) => r === 'http://example.com/x'), 'a library spelling');
    assert.ok(policyNames(rr.fenceRemoteRefs('A["x#58;y"]', floor)).includes('an entity code'), 'the floor refuses a library entity code');
  });

  test('front matter reads every plugin\'s rows', () => {
    const shipped = mergeFenceRefs(Object.values(rr.FENCE_REFS)).rows.map(([what]) => what);
    for (const m of declaring) for (const row of m.remoteRefs.forbidden) assert.ok(shipped.includes(row.what), row.what);
  });
});
