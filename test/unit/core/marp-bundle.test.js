/**
 * Unit: the shared Export-to-Marp bundle spec (lib/export/marp-bundle.js).
 *
 * This pure module is the SINGLE source of truth for the bundle's generated
 * files + static-asset manifest, shared by the CLI (tools/export-marp.js) and
 * the Drawing Board's in-browser export so they can't drift. The render parity
 * of the baked deck is covered by bake-splits.test.js; here we pin the spec.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Evaluate the generated config the way a recipient's marp-cli does — from a
 * real bundle-shaped directory, since the config readdir's `palettes/` at load.
 */
function requireGeneratedConfig(src) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marp-bundle-test-'));
  fs.mkdirSync(path.join(dir, 'palettes'));
  fs.writeFileSync(path.join(dir, 'palettes', 'indaco.css'), '/* */');
  fs.writeFileSync(path.join(dir, 'lattice.css'), '/* */');
  const file = path.join(dir, 'marp.config.cjs');
  fs.writeFileSync(file, src);
  try {
    return require(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const {
  STATIC_ASSETS, AGENT_ASSETS, RUNTIME_SCRIPTS, RUNTIME_SCRIPT_SRCS, MARP_CONFIG_CJS, withRuntimeScripts,
  safeName, packageJson, vscodeSettings, vscodeExtensions, vscodeTasks, readme, agentsMd, fontAssetsFor, marpScopableCss,
} = require('../../../lib/export/marp-bundle');

describe('marp-bundle spec', () => {
  test('STATIC_ASSETS ships the minified stylesheet/runtime/mermaid; NO engine', () => {
    const byTo = Object.fromEntries(STATIC_ASSETS.map((a) => [a.to, a.from]));
    // lattice.css at the bundle root (minified) — it is the Marp themeSet base.
    assert.equal(byTo['lattice.css'], 'dist/lattice-min.css');
    assert.equal(byTo['lattice-runtime-min.js'], 'dist/lattice-runtime-min.js');
    // The dagre layout engine, split OUT of the runtime bundle. It has to travel with
    // the runtime: an exported deck opens from `file://`, so the only place the browser
    // can find the engine is beside the script that reads it.
    assert.equal(byTo['lattice-dagre-min.js'], 'dist/lattice-dagre-min.js');
    // Mermaid is the mermaid plugin's own copy, shipped under the bundle's name for it.
    assert.equal(byTo['mermaid-v11-min.js'], 'lib/plugins/mermaid/vendor/mermaid.min.js');
    // The third-party license texts travel with every bundle, from both producers (#1354).
    assert.equal(byTo['THIRD-PARTY-LICENSES.txt'], 'dist/THIRD-PARTY-LICENSES.txt');
    assert.equal(byTo.LICENSE, 'LICENSE');
    assert.equal(byTo['LICENSE-EXCEPTIONS'], 'LICENSE-EXCEPTIONS');
    // The bundle is Marp-native: no emulator is shipped.
    assert.ok(!STATIC_ASSETS.some((a) => /emulator/.test(a.from) || /emulator/.test(a.to)));
    assert.equal(byTo['dist/lattice.css'], undefined);
  });

  // The two lists that have to agree, and the only thing that checks they do.
  //
  // RUNTIME_SCRIPT_SRCS names what the baked deck REFERENCES; STATIC_ASSETS names what
  // the producers COPY. Nothing in the module ties them together — the tag block is
  // derived from the first, the bundle is filled from the second — so a fourth engine
  // added to one and not the other ships a deck pointing at a file that never travels
  // with it. The deck still renders: an exported deck is opened from `file://`, the
  // missing src 404s silently, and the layout that engine drives paints as its
  // fallback. That is the same failure the dagre split already caused once.
  //
  // Asserted as SET EQUALITY over the JavaScript assets, so it catches both directions,
  // but the two directions are not the same defect. A src with no asset is the 404
  // above. An asset with no src is a dead file in every bundle — cheap, but it is also
  // exactly what a lazily-fetched engine would look like. The data plugins' scripts ARE that
  // (the runtime fetches `lattice-plugin-icons.js` from beside itself when a deck writes an
  // icon), so they are the named exception: each one must be in the bundle, checked against
  // the plugin registry in the next test, and they are left out of this comparison.
  const LAZY = /^lattice-plugin-[a-z][a-z0-9-]*\.js$/;
  test('every runtime <script src> is an asset the producers actually copy', () => {
    const shipped = STATIC_ASSETS.map((a) => a.to).filter((to) => to.endsWith('.js') && !LAZY.test(to));
    assert.deepEqual(
      [...RUNTIME_SCRIPT_SRCS].sort(),
      [...shipped].sort(),
      'RUNTIME_SCRIPT_SRCS and the .js entries of STATIC_ASSETS must name the same files: '
      + 'a src with no asset 404s under file://, an asset with no src is dead weight');
  });

  test('every data plugin\'s script travels with the runtime that fetches it', async () => {
    const { DATA_PLUGINS } = await import('../../../lib/plugins/data-probe.generated.mjs');
    const lazy = STATIC_ASSETS.map((a) => a.to).filter((to) => LAZY.test(to)).sort();
    assert.deepEqual(lazy, DATA_PLUGINS.map((p) => p.file).sort());
  });

  test('safeName slugs a deck title', () => {
    assert.equal(safeName('Q3 Board Review!'), 'Q3-Board-Review');
    assert.equal(safeName('  '), 'deck');
  });

  // The generated `npm run pdf` / `npm run html` scripts interpolate the deck
  // filename UNQUOTED, so the sanitizer's charset is what keeps them one argument.
  // Pin it: no whitespace, no shell metacharacter, no leading `-` to be read as a
  // flag, for every shape of title a deck can carry.
  test('safeName output is shell-safe, which is what lets the scripts go unquoted', () => {
    for (const title of [
      'Q3 Board Review', 'deck; rm -rf /', '--help', 'a"b\'c', 'a$(id)b', 'a|b&c', 'naïve—dash', '',
      '../../etc/passwd', 'a\nb',
    ]) {
      const slug = safeName(title);
      assert.match(slug, /^[\w.][\w.-]*$/, `unsafe slug for ${JSON.stringify(title)}: ${slug}`);
      assert.ok(!slug.includes('/'), 'no path separator');
    }
  });

  // The VS Code preview registers directive-only stubs and takes its styling from this link (lib/export/marp-vscode-stub.js). A
  // bundle that registers the full themes instead (a Studio library theme) must not link it too: the engine's rules would land a
  // second time, after the theme's own, and win where the theme overrides them.
  test('the VS Code stylesheet link can be left out, and a re-export strips either form', () => {
    const plain = withRuntimeScripts('# A\n', { vscodeLink: false });
    assert.ok(!plain.includes('lattice-vscode.css'), 'no link when the bundle registers the full themes');
    assert.match(plain, /<!-- markdownlint-disable MD033 -->\n<script src="mermaid-v11-min\.js">/);
    // The kit's sample deck ends with the same block under the kit's file name; exported as a bundle, it keeps no link to a file
    // the bundle does not ship.
    const kitTail = '# A\n\n<!-- markdownlint-disable MD033 -->\n<link rel="stylesheet" href="lattice-vscode-min.css">\n'
      + '<script src="mermaid-v11-min.js"></script>\n<script src="lattice-dagre-min.js"></script>\n<script src="lattice-runtime-min.js"></script>\n';
    assert.ok(!withRuntimeScripts(kitTail).includes('lattice-vscode-min.css'), 'the kit\'s link comes off');
    const edited = withRuntimeScripts('# A\n').replace('href="lattice-vscode.css"', 'href="./lattice-vscode.css"');
    for (const first of [plain, withRuntimeScripts('# A\n'), kitTail, edited]) {
      for (const vscodeLink of [true, false]) {
        const again = withRuntimeScripts(first, { vscodeLink });
        assert.equal(again.match(/markdownlint-disable MD033/g).length, 1, 'one trailer after a re-export');
        assert.equal(again.includes('lattice-vscode.css'), vscodeLink);
      }
    }
  });

  test('withRuntimeScripts appends the lint-ignored mermaid + runtime tags', () => {
    const out = withRuntimeScripts('# A\n\n## B\n');
    // The tags open the trailer; the data blocks follow them. (This used to be
    // `$`-anchored — true only while a marker-less export emitted no settings block,
    // which is the block-less state the runtime reads as "authoring surface" and the
    // choke point now refuses to produce.)
    assert.match(out, /<!-- markdownlint-disable MD033 -->\n<link rel="stylesheet" href="lattice-vscode\.css">\n<script src="mermaid-v11-min\.js"><\/script>\n<script src="lattice-dagre-min\.js"><\/script>\n<script src="lattice-runtime-min\.js"><\/script>\n/);
    assert.ok(RUNTIME_SCRIPTS.includes('lattice-runtime-min.js'));
    // ORDER, not just presence: dagre installs `globalThis.__latticeDagre`, and the
    // runtime's state-chart pass reads it synchronously on its first draw. Classic
    // scripts run in document order, so a dagre tag after the runtime tag arrives too
    // late and every branching machine silently paints as the numbered column.
    assert.ok(
      RUNTIME_SCRIPTS.indexOf('lattice-dagre-min.js') < RUNTIME_SCRIPTS.indexOf('lattice-runtime-min.js'),
      'the layout engine must be tagged BEFORE the runtime that reads it');
    // Nothing but generated data blocks may follow — no stray deck content. Asserted as
    // EXACT EQUALITY rather than "strip the script tags and check for leftovers": the
    // strip form needed a `<script[\s\S]*?</script>` regex, which CodeQL reads (fairly, on
    // shape alone) as a hand-rolled HTML sanitizer — it is not one, there is no untrusted
    // input here, and saying so in a comment would not make the pattern stop looking like
    // one. Equality is also the stronger assertion: the strip form passed no matter how the
    // generated blocks were ordered or spelled.
    const trailer = out.slice(out.indexOf('<!-- Lattice: ends any HTML block left open above'));
    assert.equal(
      trailer,
      '<!-- Lattice: ends any HTML block left open above: </pre></script></style></textarea> ?> ]]> -->\n'
      + '<!-- markdownlint-disable MD033 -->\n'
      + '<link rel="stylesheet" href="lattice-vscode.css">\n'
      + '<script src="mermaid-v11-min.js"></script>\n'
      + '<script src="lattice-dagre-min.js"></script>\n'
      + '<script src="lattice-runtime-min.js"></script>\n'
      // No copy of the front matter rides in the trailer any more: the deck's Lattice settings live in ONE
      // place, the settings block under the front matter (lib/core/settings-block.js).
      + `<script type="application/lattice-export-settings">{"overflowMarker":"reader"}</script>\n`,
    );
  });

  test('marp.config.cjs builds a themeSet from root lattice.css + palettes/', () => {
    assert.match(MARP_CONFIG_CJS, /themeSet/);
    assert.match(MARP_CONFIG_CJS, /allowLocalFiles/);
    // lattice.css is registered from the bundle ROOT (not dist/), since the
    // emulator's dist/ folder is no longer shipped.
    assert.match(MARP_CONFIG_CJS, /path\.join\(__dirname, 'lattice\.css'\)/);
    assert.doesNotMatch(MARP_CONFIG_CJS, /'dist'/);
    assert.doesNotMatch(MARP_CONFIG_CJS, /@laticent\/lattice\/config/);
  });

  // marp-core defaults to html:false, which ESCAPES raw HTML, so a deck's own <div class=…> came out
  // as text. `html: true` fixed that and passed the deck's script with it; the config now carries an
  // ALLOWLIST and an engine plugin that lets only the bundle's own trailing blocks through
  // (lib/export/marp-bundle-html.js, test/unit/core/marp-bundle-html.test.js).
  test('marp.config.cjs sets html to an allowlist with no <script>, and installs the engine plugin', () => {
    assert.doesNotMatch(MARP_CONFIG_CJS, /html:\s*true/);
    const cfg = requireGeneratedConfig(MARP_CONFIG_CJS);
    assert.equal(typeof cfg.html, 'object');
    assert.ok(cfg.html.div && cfg.html.span && cfg.html.svg, 'the tags the shipped decks write');
    for (const tag of ['script', 'object', 'embed', 'base', 'meta', 'link', 'form', 'foreignobject', 'animate']) {
      assert.equal(cfg.html[tag], undefined, `${tag} is not allowed`);
    }
    assert.equal(typeof cfg.engine, 'function');
    assert.equal(cfg.allowLocalFiles, true);
  });

  test('vscodeSettings registers the bundled themes for Marp VS Code', () => {
    const s = vscodeSettings(['lattice.css', 'palettes/indaco.css', 'palettes/indaco-dark.css']);
    const parsed = JSON.parse(s);
    assert.deepEqual(parsed['markdown.marp.themes'], ['lattice.css', 'palettes/indaco.css', 'palettes/indaco-dark.css']);
    // Mirrors marp.config.cjs's html:true — the extension also escapes raw HTML
    // by default, which printed the runtime <script> tags across the preview.
    assert.equal(parsed['markdown.marp.html'], 'all');
    // The boolean key is deprecated since marp-vscode 3.0.0 and warns in 3.6.1.
    assert.equal(parsed['markdown.marp.enableHtml'], undefined);
  });

  test('packageJson pins marp-cli only and scripts reference the deck', () => {
    const pkg = packageJson('My Deck');
    assert.ok(pkg.dependencies['@marp-team/marp-cli']);
    // The engine ships pre-bundled (dist/lattice.js), so it is NOT an
    // npm dependency — listing the unpublished @laticent/lattice would 404
    // `npm install` and the recipient would never get marp-cli either.
    assert.strictEqual(pkg.dependencies['@laticent/lattice'], undefined);
    assert.match(pkg.name, /^My-Deck-marp-export$/);
    // The scripts name the SANITIZED file — the same string the producers write
    // the deck under. They used to interpolate the raw title, so this bundle's
    // only documented render command was `marp My Deck.md …`: marp-cli reads that
    // as two input files, neither of which exists.
    assert.match(pkg.scripts.pdf, /^marp My-Deck\.md /);
    assert.match(pkg.scripts.pdf, / -o My-Deck\.pdf$/);
    assert.match(pkg.scripts.html, /^marp My-Deck\.md .* -o My-Deck\.html$/);
    for (const s of Object.values(pkg.scripts)) assert.doesNotMatch(s, /My Deck/);
  });

  // The generated README's paths and commands must name the same file the
  // producers write — prose keeps the deck's own title.
  test('readme paths use the sanitized filename, prose keeps the title', () => {
    const r = readme({ name: 'My Deck', palette: 'indaco', themes: ['lattice.css'], agent: true });
    assert.match(r, /^# My Deck\n/, 'the heading keeps the real title');
    assert.match(r, /npx @marp-team\/marp-cli@\S+ My-Deck\.md /);
    assert.match(r, /\| `My-Deck\.md` \| The deck\. Edit this\. \|/);
    assert.match(r, /Click `My-Deck\.md` in the Explorer/);
    assert.doesNotMatch(r, /My Deck\.md/, 'no path spells the unsanitized name');
    const a = agentsMd({ name: 'My Deck', version: '1.0.0' });
    assert.match(a, /`My-Deck\.md` — the slides/);
    assert.doesNotMatch(a, /`My Deck\.md`/);
  });

  // The README is a walkthrough whose every step was done on a real VS Code 1.142.0 and a
  // fresh marp-cli install (the comment on `readme`). These pin the steps and the facts a
  // newcomer depends on, in the words VS Code itself shows.
  test('readme walks VS Code step by step, in the order that works', () => {
    const r = readme({ name: 'demo', palette: 'indaco', themes: ['lattice.css', 'palettes/indaco.css'] });
    const steps = ['**Open this folder.**', '**Trust the folder.**', '**Install Marp for VS Code.**', '**Open the deck.**', '**Open the preview.**', "**Turn on the deck's scripts (required).**", '**Export.**'];
    let at = -1;
    for (const step of steps) {
      const i = r.indexOf(step);
      assert.ok(i > at, `${step} is present and comes after the step before it (trust before the deck, or the theme reads as unknown)`);
      at = i;
    }
    assert.match(r, /\*"Do you want to install the\s+recommended 'Marp for VS Code' extension/);
    assert.match(r, /\*\*Trust Publisher & Install\*\*/);
    assert.match(r, /Click \*\*Manage\*\* in the banner, then \*\*Trust\*\*/);
    // The preview's script behavior, as measured (engineering/gotchas/vscode.md): blocked at
    // the default Strict level, run at Disable only.
    assert.match(r, /\*"Some content\s+has been disabled in this document"\*/);
    assert.match(r, /choose \*\*Disable\*\* \(\*"Allow all content and script execution"\*\)/);
    assert.match(r, /\*\*Export\s+Slide Deck…\*\*/);
    // Measured: with the name left as demo.pdf and "HTML slide deck" picked in the dialog,
    // marp-vscode saved a PDF. The extension in the name decides the format.
    assert.match(r, /\*\*The name decides the format\*\*/);
    assert.match(r, /\(`\.png` and `\.jpeg` save the first slide only\.\)/);
    assert.match(r, /\*\*Terminal → Run Task…\*\*/);
  });

  test('readme says Marp for VS Code shows hidden slides, and never that every route matches', () => {
    // The bundle drops hidden slides through marp.config.cjs, which Marp for VS Code never reads: its
    // preview and its own Export Slide Deck... show them (engineering/decisions/2026-11-06-hidden-slides.md).
    const r = readme({ name: 'demo', palette: 'indaco', themes: ['lattice.css'] });
    assert.match(r, /Marp for VS\s+Code does not read `marp\.config\.cjs`/);
    assert.match(r, /export with a \*Marp:\* task/);
    for (const line of r.split('\n').filter((l) => /same result/.test(l))) assert.match(line, /except/, line);
  });

  test('readme gives the marp-cli route with the config, never --html', () => {
    const r = readme({ name: 'demo', palette: 'indaco', themes: ['lattice.css'] });
    for (const script of ['npm install', 'npm run pdf', 'npm run pptx', 'npm run html']) assert.match(r, new RegExp(script));
    // One line: a `\` continuation does not paste into PowerShell or cmd.exe.
    assert.match(r, /^npx @marp-team\/marp-cli@\S+ demo\.md --config-file marp\.config\.cjs --allow-local-files -o demo\.pdf$/m);
    assert.match(r, /Do \*\*not\*\* add `--html`/);
    assert.doesNotMatch(r, /--html --allow/);
    assert.doesNotMatch(r, /enableHtml/);
    assert.match(r, /\[Node\.js\]\(https:\/\/nodejs\.org\) 18 or later/);
    // Marp-native: the README must NOT point at a bundled emulator any more.
    assert.doesNotMatch(r, /lattice-emulator|\blattice\.js\b/);
  });

  test('readme states what each export is, including what a lone HTML file loses', () => {
    const r = readme({ name: 'demo', palette: 'indaco', themes: ['lattice.css'] });
    // Measured: a11y.html opened in its folder loaded the runtime; the same file copied out
    // alone loaded nothing (runtime null, no diagrams). The old README called it standalone.
    assert.doesNotMatch(r, /opens standalone/);
    assert.match(r, /Moved on its own, its\s+diagrams and charts disappear/);
    // Measured: marp-cli's .pptx carries one picture per slide and no text runs.
    assert.match(r, /one picture per slide\. It looks the same, but you\s+cannot edit the text in PowerPoint/);
  });

  test('readme troubleshooting quotes the messages a reader will actually see', () => {
    const r = readme({ name: 'demo', palette: 'indaco', themes: ['lattice.css'] });
    assert.match(r, /\*"The specified theme … is not recognized by Marp for VS Code"\*/);
    assert.match(r, /\*"No suitable browser found"\*/);
    assert.match(r, /`CHROME_NO_SANDBOX=1`/);
    // An untrusted folder is the likely cause of printed tags and broken equations, so it leads.
    assert.match(r, /printed on the slides in VS Code \| The folder is not trusted/);
    assert.match(r, /Fractions and superscripts collapsed onto one line[^|]*\| The folder is not trusted/);
    assert.match(r, /`markdown\.marp\.browserPath`/);
    // cmd.exe eats `^`, so the pasted npx line names the major only (`@4`, never `@^4.0.0`).
    assert.match(r, /npx @marp-team\/marp-cli@\d+ /);
    // The fidelity intro names no row the table omits (it once promised a `![bg]` row).
    assert.doesNotMatch(r, /the `!\[bg\]` row/);
    for (const f of ['.vscode/settings.json', '.vscode/extensions.json', '.vscode/tasks.json']) assert.match(r, new RegExp(`\\| \`${f.replaceAll('.', '\\.')}\` \\|`));
  });

  test('the bundle is a VS Code project: it recommends Marp and exports through npm tasks', () => {
    assert.deepEqual(JSON.parse(vscodeExtensions()), { recommendations: ['marp-team.marp-vscode'] });
    const { tasks } = JSON.parse(vscodeTasks());
    const install = tasks.find((t) => t.script === 'install');
    assert.ok(install, 'an install task');
    const scripts = packageJson('demo').scripts;
    for (const t of tasks.filter((x) => x !== install)) {
      // The npm task type, not a shell line: `a && b` fails in Windows PowerShell 5.1.
      assert.equal(t.type, 'npm', `${t.label} runs through VS Code's npm task type`);
      assert.equal(t.dependsOn, install.label, `${t.label} installs marp-cli first`);
      assert.ok(scripts[t.script], `${t.label} names a script package.json defines (${t.script})`);
    }
    assert.deepEqual(tasks.map((t) => t.script).sort(), ['html', 'install', 'pdf', 'pptx']);
  });

  describe('font supply', () => {
    // lattice.css's @font-face srcs are stylesheet-relative `url(fonts/<file>)`.
    // A bundle that shipped the CSS without that directory 404'd every face and
    // fell back to system serif/sans on every slide.
    test('fontAssetsFor derives the supply from the stylesheet itself', () => {
      const css = "@font-face{src:url(fonts/outfit-400.woff2) format('woff2')}"
        + "@font-face{src:url('fonts/playfair-700.woff2')}"
        + ".x{background:url(fonts/KaTeX_Main-Regular.woff2)}";
      assert.deepEqual(fontAssetsFor(css), [
        { from: 'dist/fonts/KaTeX_Main-Regular.woff2', to: 'fonts/KaTeX_Main-Regular.woff2' },
        { from: 'dist/fonts/outfit-400.woff2', to: 'fonts/outfit-400.woff2' },
        { from: 'dist/fonts/playfair-700.woff2', to: 'fonts/playfair-700.woff2' },
      ]);
    });

    test('fontAssetsFor dedupes repeats and ignores non-font urls', () => {
      const css = '@font-face{src:url(fonts/a.woff2)}@font-face{src:url(fonts/a.woff2)}'
        + ".y{background:url('data:image/svg+xml,<svg/>')}.z{background:url(../img/x.png)}";
      assert.deepEqual(fontAssetsFor(css), [{ from: 'dist/fonts/a.woff2', to: 'fonts/a.woff2' }]);
    });

    test('fontAssetsFor tolerates empty / missing input', () => {
      assert.deepEqual(fontAssetsFor(''), []);
      assert.deepEqual(fontAssetsFor(undefined), []);
    });
  });

  describe('marp-scopable CSS', () => {
    // marp-core scopes off the leftmost compound: a literal leading `section` is
    // the slide, anything else becomes a slide DESCENDANT. Lattice's dual-surface
    // `:is(section.x, figure.x)` head therefore scoped to a slide-inside-a-slide
    // and matched nothing — ~835 rules dead across the chart bucket and the
    // shared Form layer. Our own engine distributes the arms before scoping; the
    // export bakes the same distribution in, since marp-core can't be patched.
    test('distributes a leading :is() into per-arm selectors', () => {
      assert.equal(
        marpScopableCss(':is(section.map, figure.chart-frame) .map-region{fill:red}'),
        'section.map .map-region, figure.chart-frame .map-region{fill:red}',
      );
    });

    test('leaves a MID-selector :is() alone — it already scopes correctly', () => {
      const css = 'section.foo :is(ul, ol) > li{color:red}';
      assert.equal(marpScopableCss(css), css);
    });

    test('handles the minified no-space form and multiple rules', () => {
      assert.equal(
        marpScopableCss(':is(section,figure) .cell{a:b}section.x{c:d}:is(section.y,figure.y)::after{e:f}'),
        'section .cell, figure .cell{a:b}section.x{c:d}section.y::after, figure.y::after{e:f}',
      );
    });

    test('is idempotent — a distributed sheet passes through unchanged', () => {
      const once = marpScopableCss(':is(section.a, figure.a) .b{x:y}');
      assert.equal(marpScopableCss(once), once);
    });

    test('leaves declarations, at-rule preludes and data: URIs untouched', () => {
      const css = "@media (min-width:1px){:is(section.a, figure.a) .b{background:url(\"data:image/svg+xml,<svg/>\")}}";
      assert.equal(
        marpScopableCss(css),
        "@media (min-width:1px){section.a .b, figure.a .b{background:url(\"data:image/svg+xml,<svg/>\")}}",
      );
    });

    test('the SHIPPED stylesheet survives it: same rule count, second pass a no-op', () => {
      const fs = require('node:fs');
      const path = require('node:path');
      const css = fs.readFileSync(
        path.join(__dirname, '..', '..', '..', 'dist', 'lattice-min.css'), 'utf8',
      );
      const once = marpScopableCss(css);
      const count = (s, ch) => s.split(ch).length - 1;
      assert.equal(count(once, '{'), count(css, '{'), 'rule blocks preserved');
      assert.equal(count(once, ';'), count(css, ';'), 'declarations preserved');
      // `tools/build-css.js` distributes at BUILD time, so on a current dist this
      // pass has nothing left to do — and it is now a BYTE-for-byte no-op, not
      // merely a semantic one. (It used to re-join comma lists with `, ` and grow
      // the sheet ~262 bytes; the character walk leaves an already-distributed
      // prelude alone.) The belt-and-braces value is for a bundle built against an
      // OLDER dist, which the next assertion covers.
      assert.equal(once, css, 'a current dist is already distributed — nothing to do');
      assert.equal(marpScopableCss(once), once, 'a second pass changes nothing');
      assert.deepEqual(once.match(/(^|[{};])\s*:is\([^)]*section[^)]*\)/g) || [], [],
        'no rule still LEADS with :is(section…)');
      // …and it really does distribute an UNDISTRIBUTED sheet (the older-dist case),
      // so the equality above can't pass by doing nothing at all.
      const stale = ':is(section.map, figure.chart-frame) .r{color:red}';
      assert.equal(marpScopableCss(stale), 'section.map .r, figure.chart-frame .r{color:red}');
    });

    test('does NOT touch :where() heads — unwrapping them would change specificity', () => {
      const css = ':where([data-family="tall"]) .x{a:b}';
      assert.equal(marpScopableCss(css), css);
    });
  });

  describe('agent kit', () => {
    test('AGENT_ASSETS carries the component catalog into agent/', () => {
      const byTo = Object.fromEntries(AGENT_ASSETS.map((a) => [a.to, a.from]));
      assert.equal(byTo['agent/components.json'], 'dist/docs/components.json');
      // The kit is catalog data only — no engine, no heavy runtime.
      assert.ok(!AGENT_ASSETS.some((a) => /emulator|runtime|\.js$/.test(a.from)));
    });

    test('agentsMd is bundle-tailored: names the deck, the catalog path, capacity, and the frozen snapshot', () => {
      const a = agentsMd({ name: 'q3-review', version: '1.2.3' });
      assert.match(a, /AGENTS\.md/);
      assert.match(a, /q3-review\.md/);            // points at THIS bundle's deck
      assert.match(a, /agent\/components\.json/);   // and its own catalog path
      assert.match(a, /capacity/i);                 // teaches pick-by-capacity
      assert.match(a, /count first/i);
      assert.match(a, /frozen snapshot/i);
      assert.match(a, /Lattice 1\.2\.3/);           // provenance stamp
      // Bundle-tailored, NOT the repo's AGENTS.md: no repo-only tooling paths.
      assert.doesNotMatch(a, /npm run lint:deck|dist\/docs\/components\.json/);
    });

    test('agentsMd omits the version stamp gracefully when unknown', () => {
      const a = agentsMd({ name: 'demo' });
      assert.match(a, /frozen snapshot[\s\S]*Lattice\)/);
      assert.doesNotMatch(a, /Lattice undefined/);
    });

    test('readme adds the agent section + rows only when agent:true', () => {
      const base = { name: 'demo', palette: 'indaco', themes: ['lattice.css'] };
      const on = readme({ ...base, agent: true });
      assert.match(on, /Extend it with an AI agent/);
      assert.match(on, /`AGENTS\.md`, `agent\/`/);
      const off = readme({ ...base, agent: false });
      assert.doesNotMatch(off, /Extend it with an AI agent/);
      assert.doesNotMatch(off, /`agent\/`/);
    });
  });
});

/**
 * `resolveExportOverflowMarker` + the export-settings block.
 *
 * The level is an EXPORT setting, not a deck key. It shipped as `overflow-marker:`
 * front matter for one commit and moved, for the reason `autosplit:` moved a day
 * earlier: one deck source is previewed while authoring, exported for a recipient,
 * and printed to PDF, and the same question has three different correct answers
 * decided by which command you ran — a property of the render target.
 *
 * Two things that were DEFECTS while it was a deck key are properties here, and
 * both are pinned below: a re-export cannot inherit the previous export's choice,
 * and nothing in the emitted deck looks like an input the author should write.
 */
describe('marp bundle — the overflow-marker export setting', () => {
  const { resolveExportOverflowMarker } = require('../../../lib/export/marp-bundle');
  const {
    EXPORT_SETTINGS_TYPE, readExportSettings,
  } = require('../../../lib/core/export-settings');
  const { JSDOM } = require('jsdom');
  const settingsIn = (deck) => readExportSettings(new JSDOM(`<body>${deck}</body>`).window.document);

  test('nothing chosen anywhere resolves to reader', () => {
    assert.deepEqual(resolveExportOverflowMarker(), { marker: 'reader', source: 'default', ignored: [] });
    assert.deepEqual(resolveExportOverflowMarker({}), { marker: 'reader', source: 'default', ignored: [] });
  });

  test('this export beats the workspace setting, which beats the default', () => {
    assert.equal(resolveExportOverflowMarker({ chosen: 'off', workspace: 'author' }).marker, 'off');
    assert.equal(resolveExportOverflowMarker({ chosen: 'off', workspace: 'author' }).source, 'this export');
    assert.equal(resolveExportOverflowMarker({ workspace: 'author' }).marker, 'author');
    assert.equal(resolveExportOverflowMarker({ workspace: 'author' }).source, 'workspace setting');
  });

  test('values are normalized, and a null/absent choice falls through', () => {
    assert.equal(resolveExportOverflowMarker({ chosen: ' OFF ' }).marker, 'off');
    assert.equal(resolveExportOverflowMarker({ chosen: null, workspace: ' Author ' }).marker, 'author');
  });

  // The choke point RESOLVES, so a producer that passes nothing cannot emit a
  // block-LESS deck. That mattered: no block reads as "authoring surface", so the
  // Drawing Board — which never passed a marker — shipped delivered bundles with the
  // red QA ring and the "FIX ME" overlays, the exact defect this setting fixes.
  test('a producer that passes NOTHING still gets a real level in the block', () => {
    const deck = withRuntimeScripts('---\nmarp: true\n---\n\n# A\n');
    assert.deepEqual(settingsIn(deck), { overflowMarker: 'reader' },
      'never block-less — "the producer said nothing" must not read as "authoring surface"');
  });

  test('an invalid level from a producer is normalized, never written raw', () => {
    assert.deepEqual(settingsIn(withRuntimeScripts('---\nmarp: true\n---\n\n# A\n', { overflowMarker: 'quiet' })),
      { overflowMarker: 'reader' });
    assert.deepEqual(settingsIn(withRuntimeScripts('---\nmarp: true\n---\n\n# A\n', { overflowMarker: null })),
      { overflowMarker: 'reader' });
  });

  // A stored setting can go stale — a level renamed, a hand-edited localStorage,
  // a typo'd env var. It must not break the export, and it must not be swallowed.
  test('an unrecognized WORKSPACE value falls back AND is reported', () => {
    const r = resolveExportOverflowMarker({ workspace: 'quiet' });
    assert.equal(r.marker, 'reader');
    assert.equal(r.source, 'default');
    assert.deepEqual(r.ignored.map((i) => i.value), ['quiet'], 'the caller can name what it ignored');
  });

  // The first cut only looked at `workspace`, and only when nothing else won — so a
  // stale standing value beside a good flag was swallowed, which is precisely the
  // case its docstring claimed to cover.
  test('a bad value is reported even when another tier wins', () => {
    const r = resolveExportOverflowMarker({ chosen: 'off', workspace: 'quiet' });
    assert.equal(r.marker, 'off');
    assert.deepEqual(r.ignored.map((i) => i.tier), ['standing default']);
    const bothBad = resolveExportOverflowMarker({ chosen: 'nope', workspace: 'quiet' });
    assert.deepEqual(bothBad.ignored.map((i) => i.tier), ['this export', 'standing default']);
    assert.equal(bothBad.marker, 'reader');
  });

  // `off` is a real level but never a STANDING default: a silence that applies to
  // every future export, with nothing to notice it by, is the failure this whole
  // change exists to prevent. Rejected loudly rather than downgraded in silence.
  test('`off` is refused as a standing default, and says why', () => {
    const r = resolveExportOverflowMarker({ workspace: 'off' });
    assert.equal(r.marker, 'reader', 'it does not become the standing answer');
    assert.equal(r.source, 'default');
    assert.match(r.ignored[0].reason, /cannot be a standing default/);
    // …but it is perfectly valid for ONE export.
    assert.equal(resolveExportOverflowMarker({ chosen: 'off' }).marker, 'off');
    assert.deepEqual(resolveExportOverflowMarker({ chosen: 'off' }).ignored, []);
  });

  test('an empty workspace value is absence, not a bad value', () => {
    assert.deepEqual(resolveExportOverflowMarker({ workspace: '' }), { marker: 'reader', source: 'default', ignored: [] });
  });

  test('the level rides in the export-settings block, not the front matter', () => {
    const deck = withRuntimeScripts('---\nmarp: true\n---\n\n# A\n', { overflowMarker: 'off' });
    assert.deepEqual(settingsIn(deck), { overflowMarker: 'off' });
    assert.doesNotMatch(deck, /^overflow-marker:/m, 'nothing in the deck looks like a key to write');
    assert.match(deck, new RegExp(EXPORT_SETTINGS_TYPE));
  });

  // The stickiness bug, pinned. As a front-matter key, `off` chosen once for one
  // board meeting became a permanent property of every deck derived from that
  // bundle — inherited by every re-export, watched by nothing.
  test('a re-export does NOT inherit the previous export\'s level', () => {
    const first = withRuntimeScripts('---\nmarp: true\n---\n\n# A\n', { overflowMarker: 'off' });
    const second = withRuntimeScripts(first);
    assert.deepEqual(settingsIn(second), { overflowMarker: 'reader' },
      'the previous `off` is gone and the default takes over — not carried forward, and not block-less');
    const third = withRuntimeScripts(first, { overflowMarker: 'author' });
    assert.deepEqual(settingsIn(third), { overflowMarker: 'author' }, 'and an explicit choice replaces it');
  });

  // A deck in a recipient's hands was baked by whatever version they had, and
  // re-exporting it is ordinary. The strip is built from the TAG SET rather than from
  // an escape of today's exact block for exactly this reason: when dagre was split out
  // of the runtime bundle the block gained a line, and an exact-text strip would have
  // left the older block in place and appended a new one — two copies of every runtime
  // tag in the re-exported deck, and two Mermaid loads in the recipient's browser.
  test('a deck baked by an OLDER version re-exports with one block, not two', () => {
    const legacy = '---\nmarp: true\n---\n\n# A\n\n<!-- markdownlint-disable MD033 -->\n'
      + '<script src="mermaid-v11-min.js"></script>\n'
      + '<script src="lattice-runtime-min.js"></script>\n';
    const out = withRuntimeScripts(legacy);
    for (const [file, want] of [['mermaid-v11-min.js', 1], ['lattice-dagre-min.js', 1], ['lattice-runtime-min.js', 1]]) {
      const esc = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const n = (out.match(new RegExp(`<script src="${esc}"></script>`, 'g')) || []).length;
      assert.equal(n, want, `${file} appears ${n} times — the older block was not stripped`);
    }
    assert.equal((out.match(/markdownlint-disable MD033/g) || []).length, 1, 'one trailer, not two');
    assert.match(out, /# A/, 'and the deck itself survives');
  });

  // Before 2026-09-29 the bundle's minified files were named `.min.js`. A deck baked then
  // names files the new bundle no longer ships, so its block must go, not survive beside
  // the new one as three dead tags.
  test('a deck baked with the old `.min.js` names re-exports with one `-min` block', () => {
    const legacy = '---\nmarp: true\n---\n\n# A\n\n<!-- markdownlint-disable MD033 -->\n'
      + '<script src="mermaid-v11.min.js"></script>\n'
      + '<script src="lattice-dagre.min.js"></script>\n'
      + '<script src="lattice-runtime.min.js"></script>\n';
    const out = withRuntimeScripts(legacy);
    assert.doesNotMatch(out, /\.min\.js/, 'the old-name tags were not stripped');
    assert.equal((out.match(/<script src="[^"]+-min\.js"><\/script>/g) || []).length, 3, 'exactly one new block');
    assert.equal((out.match(/markdownlint-disable MD033/g) || []).length, 1, 'one trailer, not two');
  });

  // The runtime-block strip must recognize OUR tags, not any tag: a deck may carry its own
  // script-shaped DATA, and eating it would silently delete their content. (An author's
  // EXECUTABLE script is stripped on purpose, by the live-HTML boundary — tested below.)
  test('an author\'s own data script survives a re-export', () => {
    const deck = '---\nmarp: true\n---\n\n# A\n\n<script type="application/json" id="my-data">{}</script>\n';
    assert.match(withRuntimeScripts(deck), /<script type="application\/json" id="my-data">\{\}<\/script>/);
  });

  // THE EXPORT BOUNDARY for the deck's own executable HTML (theme-css-is-a-preview-sink.md § 11):
  // `html: true` in the bundle's config passed it to the recipient's marp-cli, which ran it.
  test('the deck\'s own script, handlers, srcdoc and javascript: URLs do not reach the bundle', () => {
    const deck = ['---', 'marp: true', '---', '', '# A', '',
      '<script src="my-own-widget.js"></script>', '',
      '<img src="x.png" onerror="beacon()" alt="kept">', '',
      '<a href="javascript:go()">a</a> <iframe srcdoc="<b>x</b>"></iframe>', ''].join('\n');
    const out = withRuntimeScripts(deck);
    assert.doesNotMatch(out, /my-own-widget|onerror|javascript:|srcdoc/);
    assert.match(out, /<img src="x\.png"\s+alt="kept">/, 'the element stays; only what runs goes');
    assert.equal((out.match(/<script src="[^"]+-min\.js"><\/script>/g) || []).length, 3, 'Lattice\'s runtime tags stay');
    assert.equal(withRuntimeScripts(out), out, 'and re-exporting is still idempotent');
  });

  // A DECK MAY QUOTE OUR OWN TAG BLOCK, and the kit's "how to wire the runtime"
  // slide does — inside a fenced code block. Matching a tag SET rather than an exact
  // string is what lets the strip survive the set changing, and it is also what
  // widened the pattern enough to gut that fence: an unanchored match ate the tags
  // and left an empty ```html``` in a delivered deck. The strip is anchored to the
  // END for that reason — the block it removes is one this function appended, and by
  // then it is the last thing in the document.
  test('a deck that QUOTES the tag block in a code fence keeps it', () => {
    const deck = ['---', 'marp: true', '---', '', '# Wiring', '',
      'Add these to the end of your deck:', '', '```html',
      '<!-- markdownlint-disable MD033 -->',
      '<script src="lattice-dagre-min.js"></script>',
      '<script src="lattice-runtime-min.js"></script>',
      '```', '', 'Then open it in a browser.', ''].join('\n');
    const out = withRuntimeScripts(deck);
    assert.match(out, /```html\n<!-- markdownlint-disable MD033 -->\n<script src="lattice-dagre-min\.js"><\/script>/,
      'the quoted block was eaten — an author\'s own code fence is not ours to strip');
    assert.match(out, /Then open it in a browser\./, 'and the prose after it survives');
    // …and the real block is still appended exactly once, so the fix did not trade
    // one silent defect for another.
    assert.equal((out.match(/markdownlint-disable MD033/g) || []).length, 2,
      'expected the quoted block plus exactly one appended block');
    assert.equal(withRuntimeScripts(out), out, 'and re-exporting is still idempotent');
  });

  test('re-exporting at the same level is byte-identical, with one block', () => {
    const once = withRuntimeScripts('---\nmarp: true\n---\n\n# A\n', { overflowMarker: 'reader' });
    const twice = withRuntimeScripts(once, { overflowMarker: 'reader' });
    assert.equal(twice, once);
    assert.equal((twice.match(new RegExp(EXPORT_SETTINGS_TYPE, 'g')) || []).length, 1);
  });
});

describe('marp-bundle — asset references (mapImageRefs, withSampleAssets)', () => {
  const { mapImageRefs, mapFrontMatterLogo, sampleAssetNames, withSampleAssets } = require('../../../lib/export/marp-bundle');
  const DECK = '---\ntheme: indaco\nlogo: "sample:logo-acme-mark.svg"\n---\n\n'
    + '![bg right](sample:photo-wide.svg)\n![Ada](sample:portrait-ada.svg "Ada")\n'
    + '![x](https://x.test/a.png)\n![y](sample:../etc/passwd)\n![z](sample:photo-wide.svg)\n';

  test('mapImageRefs rewrites a target and keeps the alt and title', () => {
    assert.equal(mapImageRefs('![A b](x.svg "t")', () => 'assets/x.svg'), '![A b](assets/x.svg "t")');
    assert.equal(mapImageRefs('![A](x.svg)', () => null), '![A](x.svg)');
  });

  test('mapFrontMatterLogo rewrites only the logo value, quotes kept', () => {
    assert.equal(mapFrontMatterLogo('---\nlogo: "a.svg"\n---\n', () => 'assets/a.svg'), '---\nlogo: "assets/a.svg"\n---\n');
  });

  test('sampleAssetNames lists each well-formed sample once, logo included', () => {
    assert.deepEqual(sampleAssetNames(DECK), ['logo-acme-mark.svg', 'photo-wide.svg', 'portrait-ada.svg']);
  });

  test('reads the front matter with the fences readFrontMatterBlock accepts', () => {
    // A trailing-space fence, and a deck that is nothing but front matter.
    assert.deepEqual(sampleAssetNames('--- \nlogo: sample:logo-acme-mark.svg\n---  \n# A\n'), ['logo-acme-mark.svg']);
    assert.deepEqual(sampleAssetNames('---\nlogo: "sample:logo-acme-mark.svg"\n---'), ['logo-acme-mark.svg']);
  });

  test('withSampleAssets rewrites only the names it was given', () => {
    const out = withSampleAssets(DECK, new Map([['logo-acme-mark.svg', 'assets/logo-acme-mark.svg'], ['photo-wide.svg', 'assets/photo-wide.svg']]));
    assert.match(out, /^logo: "assets\/logo-acme-mark\.svg"$/m);
    assert.match(out, /!\[bg right\]\(assets\/photo-wide\.svg\)/);
    assert.match(out, /!\[z\]\(assets\/photo-wide\.svg\)/);
    assert.match(out, /!\[Ada\]\(sample:portrait-ada\.svg "Ada"\)/, 'not fetched, so left as written');
    assert.match(out, /!\[y\]\(sample:\.\.\/etc\/passwd\)/, 'malformed, so never a sample');
    assert.match(out, /!\[x\]\(https:\/\/x\.test\/a\.png\)/);
  });
});

// The guard line before the trailer ends any raw-HTML block the deck left open, so an unclosed <pre>,
// <textarea> or <style> on the last slide cannot swallow the runtime lines (an unclosed <style> was
// lifted into the theme as CSS, measured: the runtime did not load). Driven through markdown-it with a
// stand-in sanitizer; the integration test renders the real thing.
describe('marp-bundle trailer guard', () => {
  const { configSource } = require('../../../lib/export/marp-bundle-html');
  const vm = require('node:vm');
  const ctx = {};
  vm.runInNewContext(`${configSource(RUNTIME_SCRIPT_SRCS)}\nthis.engine = engine;`, ctx);
  const md = require('markdown-it')({ html: true });
  md.renderer.rules.html_block = () => '[sanitized]\n';
  ctx.engine({ marp: { use(p) { p(md); return this; } } });

  test('a deck ending inside an open raw-HTML block keeps every runtime line', () => {
    for (const tail of ['<pre>\nunclosed\n', '<textarea>\nx\n', '<style>\na{}\n', '<!--\nopen\n', '<?php\n', '<![CDATA[\nx\n']) {
      const deck = withRuntimeScripts(`---\nmarp: true\n---\n\n# A\n\n${tail}`);
      const out = md.render(deck);
      for (const src of RUNTIME_SCRIPT_SRCS) assert.ok(out.includes(`<script src="${src}"></script>`), `${JSON.stringify(tail)}: ${src}`);
      assert.equal(withRuntimeScripts(deck), deck, 'and re-export stays idempotent');
    }
  });

  test('re-export matches the guard by its opening, and keeps an author comment that only resembles it', () => {
    const reworded = withRuntimeScripts('# A\n').replace(/<!-- Lattice: ends[^\n]*-->/, '<!-- Lattice: ends any HTML block (older wording) -->');
    assert.equal((withRuntimeScripts(reworded).match(/<!-- Lattice: ends/g) || []).length, 1);
    const preGuard = '# A\n\n<!-- Lattice: ends the story here -->\n<!-- markdownlint-disable MD033 -->\n'
      + RUNTIME_SCRIPT_SRCS.map((src) => `<script src="${src}"></script>`).join('\n') + '\n';
    assert.match(withRuntimeScripts(preGuard), /<!-- Lattice: ends the story here -->/);
  });
});

test('an exported Marp bundle carries no emoji font: marp-core draws emoji as twemoji images', () => {
  const { withoutEmojiFont, fontAssetsFor } = require('../../../lib/export/marp-bundle.js');
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', '..', 'dist', 'lattice-min.css'), 'utf8');
  assert.ok(fontAssetsFor(css).some((a) => /noto-color-emoji/.test(a.from)), 'the sheet itself declares the emoji slices');
  assert.deepEqual(fontAssetsFor(withoutEmojiFont(css)).filter((a) => /noto-color-emoji/.test(a.from)), []);
});
