/**
 * `lattice packages list | add | check | export | remove` (lib/cli/packages.js) and the render
 * path's lookup of an installed theme (engineering/decisions/2026-09-23-portable-packages.md §6).
 *
 * Driven in-process through `main()` with `--packages <tmp>`, so no test touches a real home
 * directory. The one render-path arm spawns the emulator, and exits before any browser starts:
 * a missing theme fails at palette resolution.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const JSZip = require('jszip');
const { main } = require('../../../lib/cli/packages.js');

const ROOT = path.resolve(__dirname, '../../..');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `lattice-pkgcli-${p}-`));

async function run(argv) {
  const out = [];
  // No browser here: the consent text's OS-sandbox line is stubbed, and nobody answers the prompt.
  const code = await main(argv, { log: (s) => out.push(s), err: (s) => out.push(s), ask: async () => false, probe: async () => 'probe skipped' });
  return { code, text: out.join('\n') };
}

async function zipOf(folder, files) {
  const zip = new JSZip();
  for (const [f, body] of Object.entries(files)) zip.file(`${folder}/${f}`, body);
  const p = path.join(tmp('zip'), `${folder}.zip`);
  fs.writeFileSync(p, await zip.generateAsync({ type: 'nodebuffer' }));
  return p;
}

const theme = (name, css = `/* @theme ${name} */\n@import 'lattice';\n:root { --accent: #2d4ed8; }\n`) => ({
  [`${name}.manifest.json`]: JSON.stringify({ name, type: 'palette', format: 1, label: 'Probe' }),
  [`${name}.css`]: css,
});

describe('lattice packages', () => {
  test('add a Studio-shaped zip, list it, export it back as the same files', async () => {
    const store = tmp('store');
    const files = theme('probe-brand');
    const added = await run(['add', await zipOf('probe-brand', files), '--packages', store]);
    assert.equal(added.code, 0, added.text);
    assert.ok(fs.existsSync(path.join(store, 'palette/probe-brand/probe-brand.css')));
    const listed = await run(['list', '--type', 'palette', '--packages', store]);
    assert.match(listed.text, /palette\s+probe-brand\s+installed/);
    assert.match(listed.text, /palette\s+indaco\s+shipped/);
    const out = path.join(tmp('out'), 'x.zip');
    assert.equal((await run(['export', 'palette/probe-brand', '-o', out, '--packages', store])).code, 0);
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const back = {};
    for (const p of Object.keys(zip.files)) if (!zip.files[p].dir) back[p.replace(/^probe-brand\//, '')] = await zip.file(p).async('string');
    assert.equal(back['probe-brand.css'], files['probe-brand.css']);
    assert.equal(JSON.parse(back['probe-brand.manifest.json']).name, 'probe-brand');
  });

  test('the shipped motion library lists, and a shipped scene exports and re-checks as itself (phase 5)', async () => {
    const store = tmp('store');
    const listed = await run(['list', '--type', 'motion', '--packages', store]);
    assert.equal(listed.code, 0, listed.text);
    for (const name of fs.readdirSync(path.join(ROOT, 'lib/motion')).filter((n) => !n.includes('.') && !n.startsWith('_'))) {
      assert.match(listed.text, new RegExp(`motion\\s+${name}\\s+shipped`));
    }
    assert.doesNotMatch(listed.text, /^theme|^component/m, 'the --type filter holds');
    const out = path.join(tmp('out'), 'rotor.zip');
    assert.equal((await run(['export', 'motion/rotor', '-o', out, '--packages', store])).code, 0);
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const names = Object.keys(zip.files).filter((p) => !zip.files[p].dir).sort();
    assert.deepEqual(names, ['rotor/rotor.manifest.json', 'rotor/rotor.poster.svg', 'rotor/rotor.scene.json']);
    const checked = await run(['check', out, '--packages', store]);
    assert.equal(checked.code, 0, checked.text);
    assert.match(checked.text, /ok\s+motion\/rotor-custom/);
  });

  test('a shipped name installs as <name>-custom, its @theme rewritten', async () => {
    const store = tmp('store');
    const r = await run(['add', await zipOf('indaco', theme('indaco')), '--packages', store]);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /"indaco" is a name Lattice uses for a palette, so it installs as "indaco-custom"/);
    assert.match(fs.readFileSync(path.join(store, 'palette/indaco-custom/indaco-custom.css'), 'utf8'), /@theme indaco-custom/);
  });

  // A palette may not take a theme name: the Marp bridge and the stale-`theme:` lint tell a look from a palette by its
  // value alone (lib/core/theme-names.js).
  test('a palette under a theme name installs as <name>-custom, and says why', async () => {
    const store = tmp('store');
    const r = await run(['add', await zipOf('brand', theme('brand')), '--packages', store]);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /"brand" is a theme name \(`theme: brand`\), which a palette can't use, so it installs as "brand-custom"/);
    assert.match(fs.readFileSync(path.join(store, 'palette/brand-custom/brand-custom.css'), 'utf8'), /@theme brand-custom/);
    assert.equal(fs.existsSync(path.join(store, 'palette/brand')), false);
  });

  test('a palette placed by hand under a theme name is refused, and the list says why', async () => {
    const store = tmp('store');
    const dir = path.join(store, 'palette/editorial');
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, body] of Object.entries(theme('editorial'))) fs.writeFileSync(path.join(dir, f), body);
    const listed = await run(['list', '--type', 'palette', '--packages', store]);
    assert.match(listed.text, /palette\s+editorial\s+installed {2}\(refused, not used: "editorial" is a theme name \(`theme: editorial`\), so a palette can't use it: rename the palette\)/);
  });

  test('a shipped component name renames the selectors and the gallery too', async () => {
    const store = tmp('store');
    const r = await run(['add', await zipOf('kpi', {
      'kpi.manifest.json': JSON.stringify({ name: 'kpi', type: 'component', format: 1 }),
      'kpi.styles.css': 'section.kpi { display: grid; }\nsection.kpi .kpi-row { gap: 1rem; }',
      'kpi.gallery.md': '<!-- @meta{layout=kpi} -->\n\n## kpi',
    }), '--packages', store]);
    assert.equal(r.code, 0, r.text);
    const dir = path.join(store, 'component/kpi-custom');
    assert.equal(fs.readFileSync(path.join(dir, 'kpi-custom.styles.css'), 'utf8'), 'section.kpi-custom { display: grid; }\nsection.kpi-custom .kpi-row { gap: 1rem; }');
    assert.equal(fs.readFileSync(path.join(dir, 'kpi-custom.gallery.md'), 'utf8'), '<!-- @meta{layout=kpi-custom} -->\n\n## kpi');
  });

  describe('code packages (contract note §9)', () => {
    const transform = 'function t(s){return s.html}export{t as default};';
    const comp = (name, extra = {}, manifest = { facts: 1 }) => ({
      [`${name}.manifest.json`]: JSON.stringify({ name, type: 'component', format: 1, ...manifest }),
      [`${name}.styles.css`]: `section.${name} {}`,
      [`${name}.gallery.md`]: `<!-- @meta{class=${name}} -->`,
      [`${name}.transform.js`]: transform,
      ...extra,
    });
    // Consent lives in $LATTICE_HOME/trust.json; point it at a fresh folder for each case.
    const withHome = async (fn) => {
      const before = process.env.LATTICE_HOME;
      process.env.LATTICE_HOME = tmp('home');
      try {
        return await fn(path.join(process.env.LATTICE_HOME, 'packages'));
      } finally {
        if (before === undefined) delete process.env.LATTICE_HOME;
        else process.env.LATTICE_HOME = before;
      }
    };

    test('installs after the gate, shows its code and digest, and is NOT approved without an answer', () =>
      withHome(async (store) => {
        const r = await run(['add', await zipOf('bars', comp('bars'))]);
        assert.equal(r.code, 0, r.text);
        assert.match(r.text, /bars\.transform\.js \(\d+ bytes, sha256 [0-9a-f]{64}\)/);
        assert.match(r.text, /the OS sandbox on this machine: probe skipped/);
        assert.match(r.text, /not approved: a render that uses component\/bars fails until you run `lattice packages trust component\/bars`/);
        assert.ok(fs.existsSync(path.join(store, 'component/bars/bars.transform.js')));
        assert.match((await run(['list', '--type', 'component'])).text, /bars\s+installed {2}\(code, NOT approved/);
      }));

    test('--trust approves at the digest; trust, untrust and changed code', () =>
      withHome(async (store) => {
        const r = await run(['add', await zipOf('bars', comp('bars')), '--trust']);
        assert.equal(r.code, 0, r.text);
        assert.match(r.text, /approved component\/bars \(sha256 [0-9a-f]{64}\)/);
        assert.match((await run(['list', '--type', 'component'])).text, /bars\s+installed {2}\(code, approved\)/);
        const trust = JSON.parse(fs.readFileSync(path.join(process.env.LATTICE_HOME, 'trust.json'), 'utf8'));
        assert.match(trust.trusted['component/bars'].sha256, /^[0-9a-f]{64}$/);
        fs.appendFileSync(path.join(store, 'component/bars/bars.transform.js'), ' ');
        assert.match((await run(['list', '--type', 'component'])).text, /code, NOT approved/, 'changed code is not the approved code');
        assert.equal((await run(['trust', 'component/bars', '--yes'])).code, 0);
        assert.match((await run(['list', '--type', 'component'])).text, /code, approved/);
        assert.match((await run(['untrust', 'component/bars'])).text, /withdrew the approval of component\/bars/);
        assert.match((await run(['list', '--type', 'component'])).text, /code, NOT approved/);
        const no = await run(['trust', 'component/bars']);
        assert.equal(no.code, 1, 'no answer is no');
      }));

    test('refused shapes: not the export form, a second script, a reserved name; a theme script is left out', () =>
      withHome(async (store) => {
        const cases = [
          ['commonjs', comp('commonjs', { 'commonjs.transform.js': 'module.exports = () => ""' }), /does not end in `export \{ name as default \}`/],
          ['twoscripts', comp('twoscripts', { 'helper.mjs': 'export const x = 1;' }), /a script other than twoscripts\.transform\.js \(helper\.mjs\)/],
          ['kpi', comp('kpi'), /"kpi" is a name Lattice uses, and a code package can't be renamed/],
          ['undeclared', comp('undeclared', {}, {}), /does not say which slide facts it reads: add "facts": 1 to undeclared\.manifest\.json/],
          ['future', comp('future', {}, { facts: 2 }), /reads slide facts version 2, and this Lattice hands packages version 1/],
        ];
        for (const [name, files, why] of cases) {
          const r = await run(['add', await zipOf(name, files)]);
          assert.equal(r.code, 1, `${name}: ${r.text}`);
          assert.match(r.text, why, name);
          assert.equal(fs.existsSync(path.join(store, 'component', name)), false, `${name} must not install`);
          assert.equal(fs.existsSync(path.join(store, 'component', `${name}-custom`)), false, `${name} must not install renamed`);
        }
        // A theme has no code role: the spine leaves the script out, so it never reaches the store.
        const themed = await run(['add', await zipOf('probe-brand', { ...theme('probe-brand'), 'probe-brand.transform.js': transform })]);
        assert.match(themed.text, /left out probe-brand\.transform\.js/);
        assert.equal(fs.existsSync(path.join(store, 'palette/probe-brand/probe-brand.transform.js')), false);
      }));

    test('an installed code package exports as it is, so its digest survives the round trip', () =>
      withHome(async () => {
        await run(['add', await zipOf('bars', comp('bars')), '--trust']);
        const out = path.join(tmp('out'), 'bars.zip');
        const r = await run(['export', 'component/bars', '-o', out]);
        assert.equal(r.code, 0, r.text);
        const zip = await JSZip.loadAsync(fs.readFileSync(out));
        assert.equal(await zip.file('bars/bars.transform.js').async('string'), transform);
      }));
  });

  test('CSS that reaches off the device is refused, by the same rules as the Studio', async () => {
    const store = tmp('store');
    const r = await run(['add', await zipOf('beacon', theme('beacon', "/* @theme beacon */\n:root { --x: url(https://evil.test/b.png); }\n")), '--packages', store]);
    assert.equal(r.code, 1);
    assert.match(r.text, /refused {2}beacon/);
  });

  test('a component whose sample slide loads a remote image is refused; a relative one installs', async () => {
    const comp = (gallery) => ({
      'probe.manifest.json': JSON.stringify({ name: 'probe', type: 'component', format: 1 }),
      'probe.styles.css': 'section.probe { display: grid; }',
      'probe.gallery.md': gallery,
    });
    const store = tmp('store');
    const bad = await run(['add', await zipOf('probe', comp('<!-- @meta{class=probe} -->\n\n<img src="https://evil.test/b.png">')), '--packages', store]);
    assert.equal(bad.code, 1, bad.text);
    assert.match(bad.text, /refused {2}probe: its sample slide loads https:\/\/evil\.test\/b\.png/);
    assert.equal(fs.existsSync(path.join(store, 'component/probe')), false);
    const ok = await run(['add', await zipOf('probe', comp('<!-- @meta{class=probe} -->\n\n![logo](logo.png)\n\n[site](https://ok.test)')), '--packages', store]);
    assert.equal(ok.code, 0, ok.text);
  });

  test('add refuses to overwrite without --replace, and replaces with it', async () => {
    const store = tmp('store');
    const zip = await zipOf('probe-brand', theme('probe-brand'));
    assert.equal((await run(['add', zip, '--packages', store])).code, 0);
    const again = await run(['add', zip, '--packages', store]);
    assert.equal(again.code, 1);
    assert.match(again.text, /already installed — pass --replace/);
    assert.equal((await run(['add', zip, '--replace', '--packages', store])).code, 0);
  });

  // #617 — zip-slip. JSZip resolves `..` out of an entry name when it LOADS a zip, so a zip built
  // with `zip.file('../x')` would only test JSZip. These names are patched into the raw bytes,
  // local header and central directory both, which is what a hostile zip on disk looks like.
  describe('a crafted zip cannot write outside the store (zip-slip)', () => {
    /** Build a zip whose entry names are written byte-for-byte, `..` and all. */
    async function rawZip(entries) {
      const zip = new JSZip();
      const swaps = [];
      entries.forEach(([name, body], i) => {
        const stand = `${String(i).padStart(4, '0')}${'z'.repeat(Math.max(0, Buffer.byteLength(name) - 4))}`.slice(0, Buffer.byteLength(name));
        assert.equal(stand.length, Buffer.byteLength(name), `entry name ${JSON.stringify(name)} is too short to stand in for`);
        zip.file(stand, body);
        swaps.push([Buffer.from(stand), Buffer.from(name)]);
      });
      const buf = await zip.generateAsync({ type: 'nodebuffer' });
      for (const [from, to] of swaps) {
        let hits = 0;
        for (let at = buf.indexOf(from); at !== -1; at = buf.indexOf(from, at + 1)) {
          to.copy(buf, at);
          hits++;
        }
        assert.equal(hits, 2, 'each name sits once in its local header and once in the central directory');
      }
      const p = path.join(tmp('slip'), 'hostile.zip');
      fs.writeFileSync(p, buf);
      return p;
    }
    /** Every file under `dir`, relative to it. */
    const walk = (dir, base = dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))]));

    async function addInSandbox(entries) {
      const sandbox = tmp('sandbox');
      const store = path.join(sandbox, 'home', 'packages');
      fs.mkdirSync(store, { recursive: true });
      const r = await run(['add', await rawZip(typeof entries === 'function' ? entries(sandbox) : entries), '--packages', store]);
      const outside = walk(sandbox).filter((f) => !f.startsWith(`home${path.sep}packages${path.sep}`));
      return { r, outside, store };
    }

    const good = theme('probe-brand');
    const pkg = Object.entries(good).map(([f, b]) => [`probe-brand/${f}`, b]);

    test('`..` entries beside a real package write nothing outside the store', async () => {
      const { r, outside, store } = await addInSandbox([...pkg, ['../../../slip-a.txt', 'pwned'], ['probe-brand/../../../slip-b.txt', 'pwned'], ['probe-brand/../../slip-c.css', 'pwned']]);
      assert.notEqual(r.code, 0, r.text);
      assert.match(r.text, /points outside its own folder/);
      assert.deepEqual(outside, [], r.text);
      assert.deepEqual(walk(store), [], 'the whole archive is refused, the honest package in it too');
    });

    test('an absolute entry name writes nothing at that path', async () => {
      let target;
      const { r, outside } = await addInSandbox((sandbox) => {
        target = path.join(sandbox, 'abs-slip.txt');
        return [...pkg, [target, 'pwned']];
      });
      assert.notEqual(r.code, 0, r.text);
      assert.deepEqual(outside, [], r.text);
      assert.equal(fs.existsSync(target), false);
    });

    test('a backslash or drive-letter entry name is refused too', async () => {
      for (const evil of ['probe-brand\\..\\..\\slip.txt', 'C:/slip/probe.txt']) {
        const { r, outside, store } = await addInSandbox([...pkg, [evil, 'pwned']]);
        assert.notEqual(r.code, 0, `${evil}: ${r.text}`);
        assert.deepEqual(outside, [], r.text);
        assert.deepEqual(walk(store), [], r.text);
      }
    });

    test('a package whose ONLY files sit behind `..` is refused', async () => {
      const { r, outside } = await addInSandbox(Object.entries(good).map(([f, b]) => [`../${f}`, b]));
      assert.deepEqual(outside, [], r.text);
      assert.notEqual(r.code, 0, r.text);
    });

    test('a manifest name that traverses is refused and writes nothing', async () => {
      const evil = '../../slip-d';
      const files = {
        'slip-d.manifest.json': JSON.stringify({ name: evil, type: 'palette', format: 1, label: 'Probe' }),
        'slip-d.css': "/* @theme slip-d */\n@import 'lattice';\n",
      };
      const { r, outside, store } = await addInSandbox(Object.entries(files).map(([f, b]) => [`slip-d/${f}`, b]));
      assert.notEqual(r.code, 0, r.text);
      assert.deepEqual(outside, [], r.text);
      assert.deepEqual(walk(store), [], r.text);
    });

    test('install() itself refuses a traversing type, name or file, whoever calls it', () => {
      const { install } = require('../../../lib/packages/home.js');
      const sandbox = tmp('sandbox');
      const store = path.join(sandbox, 'store');
      for (const [type, name, files] of [
        ['palette', '../../slip', { 'a.css': 'x' }],
        ['palette', 'ok', { '../a.css': 'x' }],
        ['../..', 'slip', { 'a.css': 'x' }],
        ['palette', path.join(sandbox, 'abs'), { 'a.css': 'x' }],
        ['palette', 'ok', { [path.join(sandbox, 'abs.css')]: 'x' }],
      ]) {
        assert.throws(() => install(store, type, name, files), /refusing/, `${type}/${name}`);
      }
      assert.deepEqual(walk(sandbox).filter((f) => !f.startsWith(`store${path.sep}`)), []);
    });

    test('uninstall() refuses a traversing type or name, so its recursive delete stays in the store', () => {
      const { uninstall } = require('../../../lib/packages/home.js');
      const sandbox = tmp('sandbox');
      const store = path.join(sandbox, 'a', 'store');
      fs.mkdirSync(path.join(store, 'palette'), { recursive: true });
      fs.writeFileSync(path.join(sandbox, 'victim.txt'), 'keep');
      for (const [type, name] of [['palette', '../..'], ['palette', '..'], ['..', 'a'], ['palette', path.join(sandbox, 'a')]]) {
        assert.throws(() => uninstall(store, type, name), /refusing/, `${type}/${name}`);
      }
      assert.equal(fs.readFileSync(path.join(sandbox, 'victim.txt'), 'utf8'), 'keep');
    });

    test('unsafeEntryName names every shape an honest archive never holds', () => {
      const { unsafeEntryName } = require('../../../lib/packages/home.js');
      for (const n of ['../x', 'a/../../x', '/etc/x', 'C:/x', 'c:x', 'a\\b', 'a\0b', '', '..']) assert.equal(unsafeEntryName(n), true, JSON.stringify(n));
      // `./` names the same folder; some packers write it, and refusing it refused honest archives.
      for (const n of ['x.css', 'pkg/x.css', 'palette/pkg/x.manifest.json', 'pkg/', 'a..b/c.css', '.hidden/x', './x.css', './pkg/x.css', 'a/./x', '.']) assert.equal(unsafeEntryName(n), false, JSON.stringify(n));
    });
  });

  test('remove: installed packages only', async () => {
    const store = tmp('store');
    await run(['add', await zipOf('probe-brand', theme('probe-brand')), '--packages', store]);
    assert.equal((await run(['remove', 'palette/probe-brand', '--packages', store])).code, 0);
    const shipped = await run(['remove', 'palette/indaco', '--packages', store]);
    assert.equal(shipped.code, 1);
    assert.match(shipped.text, /shipped with Lattice/);
  });

  test('export refuses a shipped code package', async () => {
    const r = await run(['export', 'component/state-chart', '--packages', tmp('store')]);
    assert.equal(r.code, 1);
    assert.match(r.text, /shipped components are not exported as code packages/);
  });

  test('check gates without installing', async () => {
    const store = tmp('store');
    const r = await run(['check', await zipOf('probe-brand', theme('probe-brand')), '--packages', store]);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /ok {7}palette\/probe-brand/);
    assert.equal(fs.existsSync(path.join(store, 'palette')), false);
  });

  test('a bad reference or command prints usage and fails', async () => {
    assert.equal((await run(['export', 'nope'])).code, 1);
    assert.equal((await run(['frobnicate'])).code, 1);
    assert.equal((await run(['--help'])).code, 0);
  });

  test('a theme may import the base and nothing else — the Studio\'s rule, so both doors refuse the same packages', async () => {
    const store = tmp('store');
    await run(['add', await zipOf('probe-brand', theme('probe-brand')), '--packages', store]);
    for (const parent of ['probe-brand', 'indaco']) {
      const r = await run(['add', await zipOf('child-brand', theme('child-brand', `/* @theme child-brand */\n@import '${parent}';\n:root { --accent: #123456; }\n`)), '--packages', store]);
      assert.equal(r.code, 1, `${parent}: ${r.text}`);
      assert.match(r.text, /refused {2}child-brand/);
    }
    // The arm: the base import every Studio theme carries is accepted.
    assert.equal((await run(['add', await zipOf('child-base', theme('child-base')), '--packages', store])).code, 0);
  });

  test('`lattice` is reserved as a theme name, as the Studio reserves it', async () => {
    const store = tmp('store');
    const r = await run(['add', await zipOf('lattice', theme('lattice')), '--packages', store]);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /installs as "lattice-custom"/);
    assert.equal(fs.existsSync(path.join(store, 'palette/lattice')), false);
  });

  test('a zip that DECLARES more than the inflate cap is refused before anything is inflated', async () => {
    const zip = new JSZip();
    const { MAX_INFLATED_BYTES } = require('../../../lib/packages/limits.js');
    zip.file('bomb/bomb.manifest.json', JSON.stringify({ name: 'bomb', type: 'palette', format: 1 }));
    zip.file('bomb/bomb.css', Buffer.alloc(MAX_INFLATED_BYTES + 1, 32));
    const p = path.join(tmp('zip'), 'bomb.zip');
    fs.writeFileSync(p, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    const before = process.memoryUsage().rss;
    const r = await run(['add', p, '--packages', tmp('store')]);
    assert.equal(r.code, 1);
    assert.match(r.text, /inflates past 64 MB/);
    // Refused on the declaration: nothing near the cap was held in memory to decide it.
    assert.ok(process.memoryUsage().rss - before < MAX_INFLATED_BYTES / 2, 'the entry was not inflated');
  });

  test('a zip that UNDERSTATES an entry is stopped at the cap while inflating, not after', async () => {
    const { MAX_INFLATED_BYTES } = require('../../../lib/packages/limits.js');
    const zip = new JSZip();
    zip.file('liar/liar.manifest.json', JSON.stringify({ name: 'liar', type: 'palette', format: 1 }));
    zip.file('liar/liar.css', 'a'.repeat(MAX_INFLATED_BYTES + 1024 * 1024));
    const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    // Rewrite both copies of liar.css's declared size to 10 bytes.
    for (let at = buf.indexOf('PK\x03\x04'); at >= 0; at = buf.indexOf('PK\x03\x04', at + 4)) {
      if (buf.toString('utf8', at + 30, at + 30 + buf.readUInt16LE(at + 26)).endsWith('.css')) buf.writeUInt32LE(10, at + 22);
    }
    for (let at = buf.indexOf('PK\x01\x02'); at >= 0; at = buf.indexOf('PK\x01\x02', at + 4)) {
      if (buf.toString('utf8', at + 46, at + 46 + buf.readUInt16LE(at + 28)).endsWith('.css')) buf.writeUInt32LE(10, at + 24);
    }
    const file = path.join(tmp('zip'), 'liar.zip');
    fs.writeFileSync(file, buf);
    const r = await run(['add', file, '--packages', tmp('store')]);
    assert.equal(r.code, 1, r.text);
    // The cap's own words. Inflating the entry whole first ends in JSZip's "uncompressed data
    // size mismatch" instead, after all 65 MB are in memory.
    assert.match(r.text, /inflates past 64 MB/);
  });

  test('a hand-broken install still needs --replace to be overwritten', async () => {
    const store = tmp('store');
    fs.mkdirSync(path.join(store, 'palette/probe-brand'), { recursive: true });
    fs.writeFileSync(path.join(store, 'palette/probe-brand/probe-brand.manifest.json'), '{ not json');
    const r = await run(['add', await zipOf('probe-brand', theme('probe-brand')), '--packages', store]);
    assert.equal(r.code, 1);
    assert.match(r.text, /already installed/);
  });
});

describe('installed components in a deck (lib/cli/package-render.js)', () => {
  const { embedInstalledComponents } = require('../../../lib/cli/package-render.js');
  const { embedComponentsInMarkdown } = require('../../../lib/layout/bridge.js');
  const deck = '---\npalette: indaco\n---\n\n<!-- @meta{class=zeta} -->\n\n## Z\n\n---\n\n<!-- @meta{class=yota} -->\n\n## Y\n';

  test('embeds the installed component the deck uses', () => {
    const r = embedInstalledComponents(deck, [{ name: 'zeta', css: 'section.zeta { outline: 7px solid lime; }' }], []);
    assert.deepEqual(r.used, ['zeta']);
    assert.match(r.source, /7px solid lime/);
  });

  test('keeps CSS the deck already carries, and the deck\'s copy of a component wins', () => {
    const exported = embedComponentsInMarkdown(deck, [{ name: 'yota', css: 'section.yota { outline: 9px dashed red; }' }]);
    const r = embedInstalledComponents(exported, [
      { name: 'zeta', css: 'section.zeta { outline: 7px solid lime; }' },
      { name: 'yota', css: 'section.yota { outline: 1px solid blue; }' },
    ], []);
    assert.deepEqual(r.used, ['zeta']);
    assert.match(r.source, /9px dashed red/, 'the carried block survives');
    assert.match(r.source, /7px solid lime/);
    assert.doesNotMatch(r.source, /1px solid blue/, 'the store does not override the deck');
  });

  test('a shipped name is never taken from the store', () => {
    const r = embedInstalledComponents('<!-- @meta{layout=kpi} -->\n\n## K\n', [{ name: 'kpi', css: 'section.kpi { outline: 1px solid red; }' }], ['kpi']);
    assert.deepEqual(r.used, []);
    assert.doesNotMatch(r.source, /outline/);
  });
});

describe('usedFinishNames: the saved finishes a deck uses (LATTICE-FILE-1.0 §4)', () => {
  const { usedFinishNames } = require(path.join(ROOT, 'lib', 'cli', 'package-render.js'));
  test('front matter, with or without the prefix, and every slide class; never a shipped finish', () => {
    const shipped = require(path.join(ROOT, 'lib', 'core', 'resolve-finish.js')).FINISH_NAMES[0];
    assert.deepEqual([...usedFinishNames('---\nfinish: finish-mine\n---\n\n<!-- @meta{class=finish-two} -->\n# A\n\n<!-- _class: content finish-three -->\n# B\n')].sort(), ['mine', 'three', 'two']);
    assert.deepEqual([...usedFinishNames('---\nfinish: mine\n---\n# A\n')], ['mine']);
    assert.deepEqual([...usedFinishNames(`---\nfinish: ${shipped}\n---\n# A\n`)], []);
    assert.deepEqual([...usedFinishNames('# A\n')], []);
    // A strength or mask names no finish: neither the deck line's nor a slide's (failing arm: drop the
    // isFinishAxisToken skip and `40`, `clear` and `spot-tr` are listed as saved finishes to carry).
    assert.deepEqual([...usedFinishNames('---\nfinish: finish-mine 40 clear\n---\n\n<!-- @meta{class=finish-60 finish-spot-tr finish-two} -->\n# A\n')].sort(), ['mine', 'two']);
  });
});

describe('the render path', () => {
  test('a deck naming a theme that is neither shipped nor installed renders in cuoio, with a warning that names the install command (PALETTE-1.0 §2)', () => {
    const dir = tmp('deck');
    fs.writeFileSync(path.join(dir, 'deck.md'), '---\npalette: probe-missing\n---\n\n# Hi\n');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), path.join(dir, 'deck.md'), path.join(dir, 'out.html'), '--packages', tmp('store')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /warning: palette not found: probe-missing; rendering with the default palette, cuoio/);
    assert.match(r.stderr, /lattice packages add probe-missing\.lattice-palette\.zip/);
    assert.match(fs.readFileSync(path.join(dir, 'out.html'), 'utf8'), /data-theme="cuoio"/);
  });

  test('a theme named on the command line that is found nowhere still fails with its name and the install command', () => {
    const dir = tmp('deck');
    fs.writeFileSync(path.join(dir, 'deck.md'), '# Hi\n');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), path.join(dir, 'deck.md'), path.join(dir, 'out.html'), '--palette', 'probe-missing', '--packages', tmp('store')], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /palette not found: probe-missing/);
    assert.match(r.stderr, /lattice packages add probe-missing\.lattice-palette\.zip/);
  });

  test('a shipped name that hides an installed package is said out loud, at render and in list', async () => {
    // A release that starts shipping a name hides the package a user installed under it
    // (followups.d/2336 item 1). Placed by hand, as a package installed before the release was.
    const store = tmp('store');
    const dir = path.join(store, 'palette/indaco');
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, body] of Object.entries(theme('indaco'))) fs.writeFileSync(path.join(dir, f), body);
    const listed = await run(['list', '--type', 'palette', '--packages', store]);
    assert.match(listed.text, /palette\s+indaco\s+installed {2}\(hidden by the shipped palette of this name; re-add it to install as indaco-custom\)/);
    const deck = path.join(tmp('deck'), 'deck.md');
    fs.writeFileSync(deck, '---\npalette: indaco\n---\n\n# Hi\n');
    // A browser that isn't there ends the run right after the theme is resolved.
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), deck, deck.replace(/md$/, 'pdf'), '--packages', store], { encoding: 'utf8', env: { ...process.env, CHROME_PATH: '/nonexistent/chrome', PUPPETEER_EXECUTABLE_PATH: '/nonexistent/chrome' } });
    assert.match(r.stderr, /warning: "indaco" is a palette Lattice ships, so the installed package of that name is not used/);
  });

  // A palette package was type `theme` before the vocabulary rename. Saved data in the old word is converted once, as it
  // is read; nothing else accepts it (engineering/decisions/2026-12-16-vocabulary-rename.md §6.3).
  describe('a package saved as type `theme` reads as a palette', () => {
    const OLD = 'theme'; // rename-vocabulary: keep
    const oldTheme = (name) => ({ ...theme(name), [`${name}.manifest.json`]: JSON.stringify({ name, type: OLD, format: 1, label: 'Probe' }) });

    test('the store moves `theme/` to `palette/` on its first read, rewriting each manifest, and does it once', async () => {
      const store = tmp('store');
      const dir = path.join(store, OLD, 'probe-old');
      fs.mkdirSync(dir, { recursive: true });
      for (const [f, body] of Object.entries(oldTheme('probe-old'))) fs.writeFileSync(path.join(dir, f), body);
      const listed = await run(['list', '--type', 'palette', '--packages', store]);
      assert.match(listed.text, /palette\s+probe-old\s+installed/);
      assert.equal(fs.existsSync(path.join(store, OLD)), false);
      const manifest = JSON.parse(fs.readFileSync(path.join(store, 'palette/probe-old/probe-old.manifest.json'), 'utf8'));
      assert.equal(manifest.type, 'palette');
      // Idempotent: a second read finds nothing to move and changes nothing.
      const before = fs.readFileSync(path.join(store, 'palette/probe-old/probe-old.manifest.json'), 'utf8');
      assert.match((await run(['list', '--type', 'palette', '--packages', store])).text, /palette\s+probe-old\s+installed/);
      assert.equal(fs.readFileSync(path.join(store, 'palette/probe-old/probe-old.manifest.json'), 'utf8'), before);
    });

    test('a package in `palette/` whose manifest still says the old type reads as a palette (moved by hand, or a crash)', async () => {
      const store = tmp('store');
      const dir = path.join(store, 'palette', 'probe-hand');
      fs.mkdirSync(dir, { recursive: true });
      for (const [f, body] of Object.entries(oldTheme('probe-hand'))) fs.writeFileSync(path.join(dir, f), body);
      const listed = await run(['list', '--type', 'palette', '--packages', store]);
      assert.match(listed.text, /palette\s+probe-hand\s+installed(?!\s+\(unreadable)/);
      assert.ok(require('../../../lib/packages/home.js').findInstalled(store, 'palette', 'probe-hand'), 'and the render path finds it');
    });

    test('a store that cannot be written is still read: the old folder is read where it is, and the move is reported', async () => {
      const store = tmp('store');
      const dir = path.join(store, OLD, 'probe-ro');
      fs.mkdirSync(dir, { recursive: true });
      for (const [f, body] of Object.entries(oldTheme('probe-ro'))) fs.writeFileSync(path.join(dir, f), body);
      // Root can write a chmod-ed folder, so the read-only store is the error a rename meets on one.
      const rename = fs.renameSync;
      fs.renameSync = () => { throw Object.assign(new Error('read-only file system'), { code: 'EROFS' }); };
      const errors = [];
      const was = console.error;
      console.error = (s) => errors.push(String(s));
      let listed;
      let found;
      try {
        listed = await run(['list', '--type', 'palette', '--packages', store]);
        found = require('../../../lib/packages/home.js').findInstalled(store, 'palette', 'probe-ro');
      } finally {
        fs.renameSync = rename;
        console.error = was;
      }
      assert.match(listed.text, /palette\s+probe-ro\s+installed(?!\s+\(unreadable)/);
      assert.ok(found, 'the render path finds it too');
      assert.ok(fs.existsSync(dir), 'nothing moved');
      assert.match(errors.join('\n'), /could not move .* \(EROFS\), so its packages are read where they are/);
    });

    test('while the old folder cannot be moved, install writes beside its packages and uninstall removes from it', () => {
      const home = require('../../../lib/packages/home.js');
      const store = tmp('store');
      const old = path.join(store, OLD);
      const dir = path.join(old, 'probe-ro');
      fs.mkdirSync(dir, { recursive: true });
      for (const [f, body] of Object.entries(oldTheme('probe-ro'))) fs.writeFileSync(path.join(dir, f), body);
      // Only the store's own move fails: install's staging swap is a rename too, and it must still work.
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (path.resolve(String(from)) === path.resolve(old)) throw Object.assign(new Error('read-only file system'), { code: 'EROFS' });
        return rename(from, to);
      };
      const errors = [];
      const was = console.error;
      console.error = (s) => errors.push(String(s));
      let installedAt;
      let listed;
      let removed;
      try {
        installedAt = home.install(store, 'palette', 'probe-new', theme('probe-new'));
        listed = home.listInstalled(store).map((p) => `${p.type}/${p.name}:${p.ok}`);
        removed = home.uninstall(store, 'palette', 'probe-ro');
      } finally {
        fs.renameSync = rename;
        console.error = was;
      }
      assert.equal(installedAt, path.join(old, 'probe-new'), 'the new package goes into the old folder');
      assert.equal(fs.existsSync(path.join(store, 'palette')), false, 'no `palette/` is made beside it');
      assert.deepEqual(listed, ['palette/probe-new:true', 'palette/probe-ro:true'], 'both read, neither a clash');
      assert.doesNotMatch(errors.join('\n'), /nothing was moved/, 'no clash is reported');
      assert.equal(removed, true, 'uninstall finds the package where it is');
      assert.equal(fs.existsSync(dir), false, 'and removes it');
    });

    test('when both folders exist the store keeps `palette/`, moves nothing, and says so', async () => {
      const store = tmp('store');
      for (const [type, name] of [[OLD, 'probe-old'], ['palette', 'probe-new']]) {
        const dir = path.join(store, type, name);
        fs.mkdirSync(dir, { recursive: true });
        for (const [f, body] of Object.entries(type === OLD ? oldTheme(name) : theme(name))) fs.writeFileSync(path.join(dir, f), body);
      }
      const errors = [];
      const was = console.error;
      console.error = (s) => errors.push(String(s));
      let listed;
      try {
        listed = await run(['list', '--type', 'palette', '--packages', store]);
      } finally {
        console.error = was;
      }
      assert.match(listed.text, /palette\s+probe-new\s+installed/);
      assert.doesNotMatch(listed.text, /probe-old/);
      assert.ok(fs.existsSync(path.join(store, OLD, 'probe-old')), 'the old folder is left for the user to merge');
      assert.match(errors.join('\n'), /old folder for palette packages.*nothing was moved/);
    });

    test('a zip with a `theme` manifest installs as a palette, its manifest rewritten', async () => {
      const store = tmp('store');
      const r = await run(['add', await zipOf('probe-old', oldTheme('probe-old')), '--packages', store]);
      assert.equal(r.code, 0, r.text);
      const manifest = JSON.parse(fs.readFileSync(path.join(store, 'palette/probe-old/probe-old.manifest.json'), 'utf8'));
      assert.equal(manifest.type, 'palette');
      assert.equal(fs.existsSync(path.join(store, OLD)), false);
    });

    test('a zip whose folder is `theme/<name>/` installs as a palette', async () => {
      const store = tmp('store');
      const zip = new JSZip();
      const files = theme('probe-old');
      delete files['probe-old.manifest.json'];
      files['probe-old.manifest.json'] = JSON.stringify({ name: 'probe-old', format: 1, label: 'Probe' });
      for (const [f, body] of Object.entries(files)) zip.file(`${OLD}/probe-old/${f}`, body);
      const p = path.join(tmp('zip'), 'old.zip');
      fs.writeFileSync(p, await zip.generateAsync({ type: 'nodebuffer' }));
      const r = await run(['add', p, '--packages', store]);
      assert.equal(r.code, 0, r.text);
      assert.ok(fs.existsSync(path.join(store, 'palette/probe-old/probe-old.css')));
    });

    test('`--type theme` is refused, and the refusal names palette', async () => {
      const r = await run(['list', '--type', OLD, '--packages', tmp('store')]);
      assert.equal(r.code, 1);
      assert.match(r.text, /--type must be one of palette, .*use --type palette/);
    });

    test('a manifest type that is neither old nor new is refused, and the refusal names palette', async () => {
      const files = { ...theme('probe-odd'), 'probe-odd.manifest.json': JSON.stringify({ name: 'probe-odd', type: 'colors', format: 1 }) };
      const r = await run(['add', await zipOf('probe-odd', files), '--packages', tmp('store')]);
      assert.equal(r.code, 1);
      assert.match(r.text, /"type" must be one of palette, component, .*\(got "colors"\)/);
    });
  });

  test('`lattice packages` is dispatched before the render arguments are parsed', () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), 'packages', 'list', '--type', 'finish', '--packages', tmp('store')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /finish\s+halo\s+shipped/);
  });
});
