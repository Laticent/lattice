/**
 * The design kit (tools/build-design-kit.mjs): its committed skills are current, its starter
 * tokens.css carries the whole role contract the token, color and web skills name, and the web
 * type tokens hit their endpoints. engineering/decisions/2026-12-02-design-kit.md.
 *
 * Which skills the Studio chat offers (core and review, not web) is tested on the Studio side:
 * docs/src/components/studio/mastro-agent.test.ts § the design kit on the reading shelf, and
 * docs/e2e/chat-skill-index.spec.ts on the built Studio.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const load = () => import(path.join(ROOT, 'tools/build-design-kit.mjs'));

test('the committed kit skills and index match what the sources assemble to', async () => {
  const { assembleKit, committedOutputs } = await load();
  const out = committedOutputs(assembleKit());
  for (const [abs, body] of Object.entries(out)) {
    const rel = path.relative(ROOT, abs);
    assert.ok(fs.existsSync(abs), `${rel} is missing: run node tools/build-design-kit.mjs`);
    assert.equal(fs.readFileSync(abs, 'utf8'), body, `${rel} is stale: run node tools/build-design-kit.mjs`);
  }
});

test('every skill carries name, description and the Apache-2.0 license, and the groups are complete', async () => {
  const { assembleKit, parseFrontMatter } = await load();
  const { skills } = assembleKit();
  const names = skills.map((s) => s.name);
  for (const want of ['design-taste', 'design-tokens', 'design-type', 'design-color', 'design-space', 'design-voice', 'design-style', 'review-screen', 'review-break-it', 'review-jank', 'review-a11y', 'review-learn-taste', 'web-type', 'web-tokens', 'web-layout', 'web-motion']) {
    assert.ok(names.includes(want), `missing ${want}`);
  }
  for (const s of skills) {
    const { meta } = parseFrontMatter(s.text);
    assert.equal(meta.name, s.name);
    assert.equal(meta.license, 'Apache-2.0');
    assert.ok(meta.description.length <= 200, `${s.name} description over 200 chars`);
    assert.doesNotMatch(s.text, /<!--\s*kit:/, `${s.name} has an unresolved directive`);
  }
});

test('the starter tokens.css defines every token the design-tokens and design-color skills name', async () => {
  const { assembleKit } = await load();
  const { skills, starter } = assembleKit();
  const defined = new Set([...starter.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]));
  for (const name of ['design-tokens', 'design-color', 'web-type', 'web-tokens', 'web-layout']) {
    const text = skills.find((s) => s.name === name).text;
    const counter = new Set(['--gray-700', '--blue', '--dark-bg', '--blue-500']);
    for (const m of text.matchAll(/`(--[a-z0-9-]+)`/g)) {
      let t = m[1];
      if (counter.has(t)) continue;
      if (t.includes('-N-')) t = t.replace('-N-', '-1-');
      if (t.endsWith('-*')) continue;
      assert.ok(defined.has(t), `${name} names ${m[1]}, which the starter tokens.css does not define`);
    }
  }
});

test('the build fails on a directive it cannot resolve', async () => {
  const { resolveDirectives, sectionOf } = await load();
  assert.throws(() => resolveDirectives('<!-- kit:nope -->', 'x'), /unknown directive/);
  assert.throws(() => resolveDirectives('<!-- kit:include design/type-concepts.md#No Such Heading -->', 'x'), /no heading/);
  assert.equal(sectionOf('# A\none\n## B\ntwo\n# C\nthree', 'A', 't'), 'one\n## B\ntwo');
});

test('the web type tokens: body is a fixed 1rem, every fluid role carries a rem term and stays within 2.5x', async () => {
  const { webType } = await load();
  const rows = webType();
  assert.equal(rows.find((r) => r.role === 'body').css, '1rem');
  for (const r of rows) {
    assert.ok(r.min >= 0.75, `${r.role} below 0.75rem`);
    if (r.css.startsWith('clamp(')) {
      assert.match(r.css, /^clamp\([\d.]+rem, [\d.]+rem \+ [\d.]+vw, [\d.]+rem\)$/, r.role);
      assert.ok(r.max / r.min <= 2.5, `${r.role} max/min over 2.5`);
    }
  }
});

test('the kit carries no Lattice deck skills: those are the slides adapter, in the agent kit', async () => {
  const { assembleKit } = await load();
  for (const s of assembleKit().skills) assert.doesNotMatch(s.name, /^lattice-/);
});

test('each fluid clamp() equals its min at the narrow width and its max at the wide width', async () => {
  const { webType, WEB_NARROW_PX, WEB_WIDE_PX } = await load();
  for (const r of webType()) {
    const m = /^clamp\(([\d.]+)rem, ([\d.]+)rem \+ ([\d.]+)vw, ([\d.]+)rem\)$/.exec(r.css);
    if (!m) continue;
    const at = (px) => (Number(m[2]) * 16 + (Number(m[3]) / 100) * px) / 16; // rem, unclamped
    assert.ok(Math.abs(at(WEB_NARROW_PX) - r.min) < 0.002, `${r.role} at ${WEB_NARROW_PX}px is ${at(WEB_NARROW_PX)}rem, not ${r.min}`);
    assert.ok(Math.abs(at(WEB_WIDE_PX) - r.max) < 0.002, `${r.role} at ${WEB_WIDE_PX}px is ${at(WEB_WIDE_PX)}rem, not ${r.max}`);
  }
});

test('the web radius scale is Lattice\'s at its 1280px reference, and the starter carries it with the card shadow', async () => {
  const { webRadius, assembleKit } = await load();
  const base = fs.readFileSync(path.join(ROOT, 'lib/base/base.tokens.css'), 'utf8');
  const rows = webRadius();
  assert.deepEqual(rows.map((r) => r.name), ['sm', 'md', 'lg']);
  for (const r of rows) {
    const cqi = Number(new RegExp(`--radius-${r.name}:\\s*([\\d.]+)cqi`).exec(base)[1]);
    assert.ok(Math.abs(r.rem * 16 - cqi * 12.8) < 0.01, `--radius-${r.name} is ${r.rem}rem, not ${cqi}cqi at 1280px`);
  }
  const { starter } = assembleKit();
  for (const t of ['--radius-sm', '--radius-md', '--radius-lg', '--radius-full', '--shadow-card']) {
    assert.match(starter, new RegExp(`^\\s*${t}:`, 'm'), `tokens.css lacks ${t}`);
  }
  // design/design-principles.md §1.8: blur 8-16px, opacity 0.03-0.06.
  const shadow = /--shadow-card:\s*0 \d+px (\d+)px rgb\([\d ]+\/ ([\d.]+)\)/.exec(starter);
  assert.ok(shadow, '--shadow-card is not "0 <y>px <blur>px rgb(r g b / a)"');
  assert.ok(Number(shadow[1]) >= 8 && Number(shadow[1]) <= 16, `--shadow-card blur ${shadow[1]}px is outside 8-16px`);
  assert.ok(Number(shadow[2]) >= 0.03 && Number(shadow[2]) <= 0.06, `--shadow-card opacity ${shadow[2]} is outside 0.03-0.06`);
});

test('every web z-index plane implements a depth plane design-space names', async () => {
  const { WEB_Z_PLANES, assembleKit } = await load();
  const space = assembleKit().skills.find((s) => s.name === 'design-space').text;
  const planes = new Set([...space.matchAll(/^\d+\. \*\*([A-Za-z]+)\*\*/gm)].map((m) => m[1]));
  assert.ok(planes.size >= 6, `design-space lists ${planes.size} planes, expected 6`);
  for (const [name, , , plane] of WEB_Z_PLANES) assert.ok(planes.has(plane), `--z-${name} maps to "${plane}", which design-space does not list`);
  const zs = WEB_Z_PLANES.map(([, z]) => z);
  assert.deepEqual(zs, [...zs].sort((a, b) => a - b), 'the web planes are not in ascending z-index order');
});

test('web-motion names only motion tokens the UI kit stylesheet defines, and quotes motion.md', async () => {
  const { assembleKit } = await load();
  const text = assembleKit().skills.find((s) => s.name === 'web-motion').text;
  const kitCss = fs.readFileSync(path.join(ROOT, 'docs/src/components/ui/tokens.css'), 'utf8');
  const motion = [...text.matchAll(/`(--(?:ease|dur)-[a-z0-9-]+)`/g)].map((m) => m[1]);
  assert.ok(motion.length >= 9, 'the token table is in the skill');
  for (const t of motion) assert.match(kitCss, new RegExp(`${t}\\s*:`), `${t} is not defined in ui/tokens.css`);
  // Word for word from the contract, so the kit cannot drift from the rules the code is held to.
  assert.match(text, /Exits run at about 80% of the enter time/);
  assert.match(text, /Reduced motion keeps the fade/);
});

test('a web skill names repo files only on its Sources line, and every built web skill holds to it', async () => {
  const { assembleKit, webPathLeaks } = await load();
  // The failing arm: the rule text web-motion first shipped with sent outside readers to our files.
  const leaked = 'How a sheet does it (`ui/sheet.tsx`, classes in the kit):\nSources: `engineering/motion.md`.';
  assert.deepEqual(webPathLeaks('web-motion', leaked).length, 1);
  assert.equal(webPathLeaks('design-tokens', leaked).length, 0, 'only web skills are held to it');
  assert.equal(webPathLeaks('web-motion', 'Sources: `engineering/motion.md`, `docs/src/components/ui/tokens.css`.').length, 0);
  for (const p of ['see ui/sheet.tsx', '`.github/workflows/ci.yml`', '`Docs/src/X.tsx`', 'run tools/ci/run.sh', '`docs/public/x.html`']) {
    assert.equal(webPathLeaks('web-motion', p).length, 1, p);
  }
  assert.equal(webPathLeaks('web-motion', 'From https://github.com/emilkowalski/skills/blob/main/x.md and `@starting-style`.').length, 0, 'a URL is not a repo path');
  const web = assembleKit().skills.filter((s) => s.name.startsWith('web-'));
  assert.ok(web.length >= 4);
  for (const s of web) assert.deepEqual(webPathLeaks(s.name, s.text), [], s.name);
});

test('web-motion carries the rules the inbox test found missing', async () => {
  const { assembleKit } = await load();
  const text = assembleKit().skills.find((s) => s.name === 'web-motion').text;
  assert.match(text, /A leaving element stays in the page until its exit ends/);
  assert.match(text, /A command palette\s+opened from the keyboard appears and leaves at once/);
  assert.match(text, /the UI kit's `lx-press`/);
  assert.doesNotMatch(text, /Studio/, 'no Lattice product surface in an outside skill');
});
