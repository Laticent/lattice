// tools/rename-feybon.mjs: the Feybon rename's codemod (#4223, plan v2 §3), on the shared engine in
// tools/rename-vocabulary.mjs. Each test builds a small git tree in a temp folder and runs the codemod there; nothing
// touches the repo. The old name is built at run time, so this file holds no literal of it either.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const OLD = ['l', 'attice'].join('');
const Old = OLD[0].toUpperCase() + OLD.slice(1);
const UP = OLD.toUpperCase();
const load = async () => {
  const engine = await import('../../../tools/rename-vocabulary.mjs');
  const { MAP_PATH } = await import('../../../tools/rename-feybon.mjs');
  return { ...engine, map: engine.loadMap(MAP_PATH) };
};

const made = [];
test.after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** A git tree holding `files` ({ path: text }), committed on `main`. */
function tree(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-feybon-'));
  made.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  write(dir, files);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base', '--no-verify');
  return dir;
}
function write(dir, files) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

/** One file through the map: the text after --apply. */
async function renamed(text, rel = 'notes.md') {
  const { apply, map } = await load();
  const dir = tree({ [rel]: text });
  apply(dir, map);
  return read(dir, rel);
}

test('every case of every compound takes the new name in the same case', async () => {
  const out = await renamed(
    [
      `${Old} renders ${OLD}.css; ${UP}_ACTOR; data-${OLD}-swap; ${OLD}Plot; ${Old}Icons; x-${OLD}-y; --${OLD}-gap`,
      `${Old} Studio Desktop and ${Old} Studio; a ${Old} Style deck; @laticent/${OLD}/engine`,
      `deck.${OLD} is application/vnd.${OLD}+zip, spec ${UP}-FILE-1.0.md; ${OLD}:changed`,
    ].join('\n'),
  );
  assert.equal(
    out,
    [
      'Feybon renders feybon.css; FEYBON_ACTOR; data-feybon-swap; feybonPlot; FeybonIcons; x-feybon-y; --feybon-gap',
      'Feybon Studio Desktop and Feybon Studio; a Feybon deck; @laticent/feybon/engine',
      'deck.feybon is application/vnd.feybon+zip, spec FEYBON-FILE-1.0.md; feybon:changed',
    ].join('\n'),
  );
});

test('the lat- prefix renames only after a non-letter, so flat, latitude and translate are untouched', async () => {
  const out = await renamed(
    '.lat-pane, --lat-gap, data-lat-split, "lat-r0", id=lat&#x2d;svgt-1\nflat-top, latitude, translate-x, plate-1, collat-x, a flat deck, lat/long, lateral\n',
    'x.css',
  );
  assert.equal(out, '.fey-pane, --fey-gap, data-fey-split, "fey-r0", id=fey&#x2d;svgt-1\nflat-top, latitude, translate-x, plate-1, collat-x, a flat deck, lat/long, lateral\n');
});

test('the short command becomes fey where it is named as a command, and a variable called lat is left', async () => {
  const out = await renamed(
    [
      'Type `lat` or `lat deck.md deck.pdf`; never `npx lat` outside a project.',
      'lat deck.md deck.pdf',
      `complete -F _c ${OLD} lat`,
      `for (const name of ['${OLD}', 'lat']) {}`,
      'const lat = document.querySelector(x); if (!lat) return;',
    ].join('\n'),
    'cli.md',
  );
  assert.equal(
    out,
    [
      'Type `fey` or `fey deck.md deck.pdf`; never `npx fey` outside a project.',
      'fey deck.md deck.pdf',
      'complete -F _c feybon fey',
      "for (const name of ['feybon', 'fey']) {}",
      'const lat = document.querySelector(x); if (!lat) return;',
    ].join('\n'),
  );
  const pkg = await renamed(`{ "bin": { "${OLD}": "dist/${OLD}.js", "lat": "dist/${OLD}.js" } }\n`, 'packages/p/package.json');
  assert.equal(pkg, '{ "bin": { "feybon": "dist/feybon.js", "fey": "dist/feybon.js" } }\n');
});

test('the four allowlisted names stay, in any case, and nothing near them is spared', async () => {
  const out = await renamed(
    [
      `https://github.com/Laticent/${OLD}/pull/1 · laticent/${OLD}.git · LATICENT/${UP}`,
      `https://${OLD}.style/ and ${UP}.STYLE. Then ${OLD}.style.height = 0`,
      `--project-name=${OLD}-docs; https://x.${OLD}-docs-5ji.pages.dev; ${UP}-DOCS.PAGES.DEV`,
      `localStorage['${OLD}-docs-mode']; "name": "${OLD}-docs"`,
      `cd /home/user/${OLD} && npm i @laticent/${OLD}`,
    ].join('\n'),
  );
  assert.equal(
    out,
    [
      `https://github.com/Laticent/${OLD}/pull/1 · laticent/${OLD}.git · LATICENT/${UP}`,
      `https://${OLD}.style/ and ${UP}.STYLE. Then feybon.style.height = 0`,
      `--project-name=${OLD}-docs; https://x.${OLD}-docs-5ji.pages.dev; ${UP}-DOCS.PAGES.DEV`,
      `localStorage['feybon-docs-mode']; "name": "feybon-docs"`,
      `cd /home/user/${OLD} && npm i @laticent/feybon`,
    ].join('\n'),
  );
});

test('another firm or plain English is left for a hand, and --check names it', async () => {
  const text = `${Old} the HR platform (${OLD}.com) and a crystal ${OLD}.\n`;
  const { apply, check, map } = await load();
  const dir = tree({ 'note.md': text });
  apply(dir, map);
  assert.equal(read(dir, 'note.md'), text);
  assert.deepEqual(
    check(dir, map).map((e) => [e.id, e.hits]),
    [['reword', 3]],
  );
});

test('paths move with git mv, files and folders, and a second run changes nothing', async () => {
  const { apply, census, map } = await load();
  const dir = tree({
    [`assets/fonts/${OLD}-icons-400.woff2`]: 'bin\0ary',
    [`.claude/skills/${OLD}-deck/SKILL.md`]: `# ${Old} deck\n`,
    [`${OLD}.js`]: `module.exports = '${OLD}';\n`,
    'docs/plain.md': 'nothing here\n',
  });
  assert.ok(apply(dir, map) > 0);
  assert.ok(fs.existsSync(path.join(dir, 'assets/fonts/feybon-icons-400.woff2')));
  assert.equal(read(dir, '.claude/skills/feybon-deck/SKILL.md'), '# Feybon deck\n');
  assert.equal(read(dir, 'feybon.js'), "module.exports = 'feybon';\n");
  assert.equal(read(dir, 'assets/fonts/feybon-icons-400.woff2'), 'bin\0ary', 'a binary file moves, its bytes untouched');
  const staged = git(dir, 'status', '--porcelain');
  assert.match(staged, new RegExp(`^R. ${OLD}\\.js -> feybon\\.js$`, 'm'), 'git mv: the move is staged as a rename');

  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'renamed', '--no-verify');
  assert.equal(apply(dir, map), 0, 'a second run changes no byte and moves no path');
  assert.equal(git(dir, 'status', '--porcelain'), '');
  assert.ok(census(dir, map).every((e) => e.kind === 'census' || e.hits === 0));
});

test('--diff renames only inside files the branch changed, and moves only files it added', async () => {
  const { apply, diffFiles, map } = await load();
  const dir = tree({ 'old.md': `${Old} stays here\n`, 'edited.md': 'v1\n', [`kept/${OLD}-a.md`]: 'a\n' });
  git(dir, 'switch', '-q', '-c', 'work');
  write(dir, { 'edited.md': `v2 names ${Old}\n`, [`added/${OLD}-b.md`]: `${OLD}\n` });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'work', '--no-verify');

  const { changed, added } = diffFiles(dir, 'main');
  apply(dir, map, { scope: { only: changed, added } });
  assert.equal(read(dir, 'old.md'), `${Old} stays here\n`, 'a file the branch did not touch is left');
  assert.equal(read(dir, 'edited.md'), 'v2 names Feybon\n');
  assert.equal(read(dir, 'added/feybon-b.md'), 'feybon\n', 'an added file is renamed and moved');
  assert.ok(fs.existsSync(path.join(dir, `kept/${OLD}-a.md`)), 'a file the branch did not add keeps its path');
});

test('--paths narrows the files, and --check exits 1 while an old name is left', async () => {
  const { main, census, map } = await load();
  const { MAP_PATH } = await import('../../../tools/rename-feybon.mjs');
  const dir = tree({ 'a/x.md': `${Old}\n`, 'b/y.md': `${Old}\n` });
  const log = console.log;
  console.log = () => {};
  try {
    main(['--root', dir, '--apply', '--paths', 'a/**'], { mapPath: MAP_PATH, name: 'rename-feybon' });
    assert.equal(read(dir, 'a/x.md'), 'Feybon\n');
    assert.equal(read(dir, 'b/y.md'), `${Old}\n`);
    assert.equal(main(['--root', dir, '--check', '--paths', 'a/**'], { mapPath: MAP_PATH, name: 'rename-feybon' }), 0);
    assert.equal(main(['--root', dir, '--check'], { mapPath: MAP_PATH, name: 'rename-feybon' }), 1);
  } finally {
    console.log = log;
  }
  assert.equal(census(dir, map, { only: 'old-name' })[0].hits, 1);
});

test('the codemod, its map and this test hold no literal of the old name', () => {
  for (const rel of ['tools/rename-feybon.mjs', 'tools/rename-feybon.map.json', 'test/unit/tools/rename-feybon.test.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, rel), 'utf8'), new RegExp(OLD, 'i'), rel);
  }
});
