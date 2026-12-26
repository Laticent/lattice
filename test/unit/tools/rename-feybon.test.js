// tools/rename-feybon.mjs: the Feybon rename's codemod (#4223, plan v2 §3), on the shared engine in
// tools/rename-vocabulary.mjs. Each test builds a small git tree in a temp folder and runs the codemod there; nothing
// touches the repo. The old name is built at run time, so this file holds no literal of it either.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { scratchRepo } = require('../../helpers/scratch-git.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const OLD = ['l', 'attice'].join('');
const Old = OLD[0].toUpperCase() + OLD.slice(1);
const UP = OLD.toUpperCase();
const LAT = ['l', 'at'].join(''); // the short form, built at run time for the same reason
const load = async () => {
  const engine = await import('../../../tools/rename-vocabulary.mjs');
  const { MAP_PATH } = await import('../../../tools/rename-feybon.mjs');
  return { ...engine, map: engine.loadMap(MAP_PATH) };
};

/** A scratch git tree holding `files` ({ path: text }), committed on `main` (test/helpers/scratch-git.js). */
function tree(files) {
  const repo = scratchRepo('rename-feybon-');
  write(repo.dir, files);
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', 'base', '--no-verify');
  repos.set(repo.dir, repo);
  return repo.dir;
}
const repos = new Map();
const git = (dir, ...args) => repos.get(dir).git(...args);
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

test('the short prefix renames after a non-letter or a regex escape, in any case, so flat, latitude and translate are untouched', async () => {
  const out = await renamed(
    `.${LAT}-pane, --${LAT}-gap, data-${LAT}-split, "${LAT}-r0", id=${LAT}&#x2d;svgt-1\n` +
      `/\\b${LAT}-split-(?:a)\\b/, '\\\\b${LAT}-state', /^${LAT}-(?:meta|panes?)/i, \`${LAT}-*\`, tagName === '${LAT.toUpperCase()}-PANE'\n` +
      `flat-top, latitude, translate-x, plate-1, collat-x, xlat-y, a flat deck, ${LAT}/long, lateral\n`,
    'x.css',
  );
  assert.equal(
    out,
    '.fey-pane, --fey-gap, data-fey-split, "fey-r0", id=fey&#x2d;svgt-1\n' +
      "/\\bfey-split-(?:a)\\b/, '\\\\bfey-state', /^fey-(?:meta|panes?)/i, `fey-*`, tagName === 'FEY-PANE'\n" +
      `flat-top, latitude, translate-x, plate-1, collat-x, xlat-y, a flat deck, ${LAT}/long, lateral\n`,
  );
});

test('the short command becomes fey where it is named as a command, and a variable of the same name is left', async () => {
  const out = await renamed(
    [
      `Type \`${LAT}\` or \`${LAT} deck.md deck.pdf\`; never \`npx ${LAT}\` outside a project.`,
      `${LAT} deck.md deck.pdf`,
      `complete -F _c ${OLD} ${LAT}`,
      `for (const name of ['${OLD}', '${LAT}']) {}`,
      `const ${LAT} = document.querySelector(x); if (!${LAT}) return;`,
    ].join('\n'),
    'cli.md',
  );
  assert.equal(
    out,
    [
      'Type `fey` or `fey deck.md deck.pdf`; never `npx @laticent/feybon` outside a project.',
      'fey deck.md deck.pdf',
      'complete -F _c feybon fey',
      "for (const name of ['feybon', 'fey']) {}",
      `const ${LAT} = document.querySelector(x); if (!${LAT}) return;`,
    ].join('\n'),
  );
  const pkg = await renamed(`{ "bin": { "${OLD}": "dist/${OLD}.js", "${LAT}": "dist/${OLD}.js" } }\n`, 'packages/p/package.json');
  assert.equal(pkg, '{ "bin": { "feybon": "dist/feybon.js", "fey": "dist/feybon.js" } }\n');
});

test('since the public move, the repository, the domain, the Pages project and the clone path rename too', async () => {
  const out = await renamed(
    [
      `https://github.com/Laticent/${OLD}/pull/1 · laticent/${OLD}.git · LATICENT/${UP}`,
      `https://${OLD}.style/ and ${UP}.STYLE. Then ${OLD}.style.height = 0`,
      `--project-name=${OLD}-docs; https://x.${OLD}-docs-5ji.pages.dev; ${UP}-DOCS.PAGES.DEV`,
      `localStorage['${OLD}-docs-mode']; "name": "${OLD}-docs"`,
      `cd /home/user/${OLD} && npm i @laticent/${OLD}`,
      `at /home/runner/work/${OLD}/${OLD}/lib/core/${OLD}-doc.js:1`,
    ].join('\n'),
  );
  assert.equal(
    out,
    [
      'https://github.com/Laticent/feybon/pull/1 · laticent/feybon.git · LATICENT/FEYBON',
      'https://feybon.com/ and feybon.com. Then feybon.style.height = 0',
      '--project-name=feybon-docs; https://x.feybon-docs.pages.dev; FEYBON-DOCS.PAGES.DEV',
      "localStorage['feybon-docs-mode']; \"name\": \"feybon-docs\"",
      'cd /home/user/feybon && npm i @laticent/feybon',
      'at /home/runner/work/feybon/feybon/lib/core/feybon-doc.js:1',
    ].join('\n'),
  );
});

test('the allow list is empty: no name the public move retired comes back', async () => {
  const { map } = await load();
  assert.deepEqual(map.allow, [], 'nothing stays allowed: the Buttondown list was renamed too (owner, 2026-12-26)');
  for (const e of map.allow) assert.doesNotMatch(e.why, /\bS8\b|until/i, `allow ${e.pattern} gives a lasting reason, not a deadline`);
  const retired = [`Laticent/${OLD}`, `${OLD}.style`, `${OLD}.dev`, `${OLD}-docs`, `/home/user/${OLD}`, `SlideWright/${OLD}`, `laticent.github.io/${OLD}`];
  for (const name of retired)
    assert.ok(!map.allow.some((e) => new RegExp(e.pattern, 'i').test(name)), `${name} is not allowed again`);
});

test('another firm, plain English or a former npm name is left for a hand, and --check names it', async () => {
  const text = `${Old} the HR platform (${OLD}.com) and a crystal ${OLD}. npm returns 404 for @slidewright/${OLD}.\n`;
  const { apply, check, map } = await load();
  const dir = tree({ 'note.md': text });
  apply(dir, map);
  assert.equal(read(dir, 'note.md'), text);
  assert.deepEqual(
    check(dir, map).map((e) => [e.id, e.hits]),
    [['reword', 4]],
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

test('the codemod finds nothing to rename in its own files, so a whole-tree apply cannot defang its fixtures', async () => {
  const { census, map } = await load();
  const own = [
    'tools/rename-feybon.mjs',
    'tools/rename-feybon.map.json',
    'tools/rename-feybon-gate.mjs',
    'test/unit/tools/rename-feybon.test.js',
    'test/unit/tools/brand-names.test.js',
  ];
  const hits = census(ROOT, map, { scope: { paths: own } })
    .filter((row) => row.retired && row.hits > 0)
    .map((row) => `${row.id}: ${row.hits}`);
  assert.deepEqual(hits, []);
});

test('the double-t prefix, the camelCase globals and npx with the bare command take the new forms', async () => {
  const out = await renamed(
    [
      `#${LAT}t-rail, .${LAT}t-cc-line, url(#${LAT}t-a11y-tex-1), /\\b${LAT}t-idle\\b/; window.__${LAT}LinkOpen = __${LAT}CopyTimer;`,
      `run \`npx ${OLD} deck.md\` or \`npx ${LAT} deck.md\`; \`npx @laticent/${OLD}\` is the same; npx ${OLD}`,
      `flatt-x, battle-1, a __later call, __${LAT}e, latte-art`,
      `'npm i\\nnpx ${OLD} a.md'`,
    ].join('\n'),
  );
  assert.equal(
    out,
    [
      '#fey-rail, .fey-cc-line, url(#fey-a11y-tex-1), /\\bfey-idle\\b/; window.__feyLinkOpen = __feyCopyTimer;',
      'run `npx @laticent/feybon deck.md` or `npx @laticent/feybon deck.md`; `npx @laticent/feybon` is the same; npx @laticent/feybon',
      `flatt-x, battle-1, a __later call, __${LAT}e, latte-art`,
      "'npm i\\nnpx @laticent/feybon a.md'",
    ].join('\n'),
  );
});

test('the repository family takes its new homes: Pages URLs, the earlier owner, the clone folder, no .dev host', async () => {
  assert.equal(
    await renamed(
      [
        `https://laticent.github.io/${OLD}/guide/ and https://github.com/SlideWright/${OLD}`,
        `git clone https://github.com/Laticent/${OLD}.git\ncd ${OLD}`,
        `'HTTP-Referer': 'https://${OLD}.dev', and docs.${OLD}.dev`,
      ].join('\n'),
    ),
    [
      'https://laticent.github.io/feybon/guide/ and https://github.com/Laticent/feybon',
      'git clone https://github.com/Laticent/feybon.git\ncd feybon',
      "'HTTP-Referer': 'https://feybon.com', and feybon.com",
    ].join('\n'),
  );
  assert.equal(await renamed(`cd ${OLD}/docs; cd ${OLD}-docs-x`), 'cd feybon/docs; cd feybon-docs-x');
});

test('the domain rules take a whole host only: a property or a longer word holding the name is not the domain', async () => {
  const Up = ['L', 'attice'].join('');
  assert.equal(
    await renamed([`crystal${Up}.style;`, `node.${OLD}.style = 'x'`, `my${OLD}.dev`, `https://www.${OLD}.style/a`, `docs.${OLD}.dev`].join('\n'), 'x.js'),
    ['crystalFeybon.style;', "node.feybon.style = 'x'", 'myfeybon.dev', 'https://www.feybon.com/a', 'feybon.com'].join('\n'),
  );
});

test('a real subdomain of the old domain keeps its subdomain: a known one anywhere, any one in a URL or an address', async () => {
  assert.equal(
    await renamed([`https://docs.${OLD}.style/x`, `auth.${OLD}.style is the broker`, `https://foo-bar.${OLD}.style`, `me@${OLD}.style`].join('\n'), 'x.md'),
    ['https://docs.feybon.com/x', 'auth.feybon.com is the broker', 'https://foo-bar.feybon.com', 'me@feybon.com'].join('\n'),
  );
});

test('the repository name and the domain rename in their regex-escaped and API-field forms too', async () => {
  assert.equal(
    await renamed(
      [
        `assert.match(s, /not Laticent\\/${OLD}/); /\\(https:\\/\\/${OLD}\\.style\\/x\\)/; /laticent\\.github\\.io\\/${OLD}/`,
        `{ owner: 'Laticent', repo: '${OLD}', pullNumber: 1 }; { "repo": "${OLD}" }`,
        `new RegExp(\`\${d} https://${OLD}\\\\.style(?: |;|$)\`)`,
      ].join('\n'),
      'x.js',
    ),
    [
      'assert.match(s, /not Laticent\\/feybon/); /\\(https:\\/\\/feybon\\.com\\/x\\)/; /laticent\\.github\\.io\\/feybon/',
      `{ owner: 'Laticent', repo: 'feybon', pullNumber: 1 }; { "repo": "feybon" }`,
      // `$` and `{d}` apart: the expected text holds a template placeholder, not this test's own.
      'new RegExp(`$' + '{d} https://feybon\\\\.com(?: |;|$)`)',
    ].join('\n'),
  );
  assert.equal(
    await renamed(`{ name: '${OLD}', pkg: '@laticent/${OLD}' }; linksTo(url, '${OLD}')`, 'y.js'),
    "{ name: 'feybon', pkg: '@laticent/feybon' }; linksTo(url, 'feybon')",
  );
});

test('the branch command renames an old branch\'s own changes with the codemod from origin/main, then merges main cleanly', async () => {
  const { BRANCH_COMMAND } = await import('../../../tools/rename-feybon-gate.mjs');
  const { scratchEnv } = require('../../helpers/scratch-git.js');
  const origin = tree({ 'a.md': `${Old} one\n\n\n\nplain\n`, 'c.md': `${Old} untouched\n` });
  git(origin, 'checkout', '-q', '-b', 'topic');
  // The branch edits a line with no old name in a file that has one, and adds a file. A line BOTH sides edited would
  // still conflict (base, branch and main all differ); the command clears every other old-name line.
  write(origin, { 'a.md': `${Old} one\n\n\n\nplain, longer\n`, 'b.md': `${Old} added\n` });
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'topic', '--no-verify');
  git(origin, 'checkout', '-q', 'main');
  for (const f of ['rename-vocabulary.mjs', 'rename-feybon.mjs', 'rename-feybon.map.json']) {
    write(origin, { [`tools/${f}`]: fs.readFileSync(path.join(ROOT, 'tools', f), 'utf8') });
  }
  write(origin, { 'a.md': 'Feybon one\n\n\n\nplain\n', 'c.md': 'Feybon untouched\n' });
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'the rename', '--no-verify');

  const work = tree({ 'x.md': 'x\n' });
  git(work, 'remote', 'add', 'origin', origin);
  git(work, 'fetch', '-q', 'origin', 'topic');
  git(work, 'checkout', '-q', '-b', 'topic', 'FETCH_HEAD');
  const run = require('node:child_process').spawnSync('bash', ['-c', BRANCH_COMMAND], { cwd: work, env: scratchEnv(), encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.equal(read(work, 'a.md'), 'Feybon one\n\n\n\nplain, longer\n');
  assert.equal(read(work, 'b.md'), 'Feybon added\n');
  assert.equal(read(work, 'c.md'), 'Feybon untouched\n');
  assert.equal(git(work, 'status', '--porcelain').trim(), '');
});

// The three spec acronyms took their L from the former name; each is built at run time so this file never matches its rule.
const ACRONYMS = [
  { word: ['L', 'FM'].join(''), to: 'FFM', id: 'acronym-markdown' },
  { word: ['L', 'PM'].join(''), to: 'FPM', id: 'acronym-plugin-model' },
  { word: ['L', 'TT'].join(''), to: 'FTT', id: 'acronym-timing-track' },
];
const cap = (w) => w[0] + w.slice(1).toLowerCase();

/** One line per acronym: every case and every join it appears in, then words that only hold its letters. */
function acronymText({ word }) {
  const low = word.toLowerCase();
  return [
    `${word}-1.0.md, ${word}_MAJOR, ${low}-version, read${cap(word)}Version, ${cap(word)}Hash, application/feybon+${low}, '\\n${low}', ${low}:`,
    `a${low}x, ha${low}oon, ${word}Xy, ${cap(word)}ord, ${low}ish, \\${low}`,
  ].join('\n');
}
function acronymExpected({ word, to }) {
  const low = word.toLowerCase();
  const tl = to.toLowerCase();
  return [
    `${to}-1.0.md, ${to}_MAJOR, ${tl}-version, read${cap(to)}Version, ${cap(to)}Hash, application/feybon+${tl}, '\\n${tl}', ${tl}:`,
    `a${low}x, ha${low}oon, ${to}Xy, ${cap(word)}ord, ${low}ish, \\${tl}`,
  ].join('\n');
}

test('each spec acronym takes its F form in every case and join, and a word that only holds its letters is left', async () => {
  for (const a of ACRONYMS) assert.equal(await renamed(acronymText(a), 'x.js'), acronymExpected(a), a.word);
});

test('each spec acronym rule is the one that renames it: drop the rule and its text and paths stay', async () => {
  const { apply, map } = await load();
  for (const a of ACRONYMS) {
    const low = a.word.toLowerCase();
    const rel = `spec/${a.word}-1.0.md`;
    const moved = `spec/${a.to}-1.0.md`;
    const without = { ...map, rules: map.rules.filter((r) => r.id !== a.id && r.id !== `${a.id}-paths`) };
    const kept = tree({ [rel]: `${a.word} and ${low}\n` });
    apply(kept, without);
    assert.equal(read(kept, rel), `${a.word} and ${low}\n`, `${a.id}: without the rule the text stays`);
    assert.ok(!fs.existsSync(path.join(kept, moved)), `${a.id}: without the path rule the file stays`);

    const done = tree({ [rel]: `${a.word} and ${low}\n` });
    apply(done, map);
    assert.equal(read(done, moved), `${a.to} and ${a.to.toLowerCase()}\n`, `${a.id}: with the rules both move`);
  }
});

test('vendored code keeps its own spec-acronym identifiers', async () => {
  const { apply, map } = await load();
  for (const a of ACRONYMS) {
    const rel = 'lib/vendor/x/index.js';
    const dir = tree({ [rel]: `const ${a.word} = 1;\n` });
    apply(dir, map);
    assert.equal(read(dir, rel), `const ${a.word} = 1;\n`, a.word);
  }
});

test('the routes ledger, its redirects and their changelog line keep the published spec addresses until the domain moves', async () => {
  const { apply, map } = await load();
  for (const a of ACRONYMS) {
    const route = `/spec/${a.word.toLowerCase()}/\n`;
    const files = {
      'docs/src/lib/published-routes.txt': route,
      'docs/src/lib/discovery.mjs': `'${route.trim()}': '/x/',\n`,
      'changelog.d/site-moved-routes.fixed.md': `- \`${route.trim()}\`\n`,
    };
    const dir = tree(files);
    apply(dir, map);
    for (const [rel, text] of Object.entries(files)) assert.equal(read(dir, rel), text, `${a.id}: ${rel}`);
  }
});
