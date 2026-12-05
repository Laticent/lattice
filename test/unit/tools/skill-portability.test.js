/**
 * The portability gate (engineering/decisions/2026-12-05-portable-skills.md): a deck skill works
 * outside this repository. Outside its `<!-- repo-only -->` blocks it names no npm script, repo
 * tool or source path, and every `lattice` command it relies on is a real CLI command that the verb
 * table maps to the Studio and the repo. lib/authoring/skill-surface.js makes each surface's view.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../../..');
const SKILLS = path.join(ROOT, 'design/skills');
const surface = require(path.join(ROOT, 'lib/authoring/skill-surface.js'));
const { verbs } = JSON.parse(fs.readFileSync(path.join(SKILLS, 'verbs.json'), 'utf8'));

const EXTENDING = new Set(surface.EXTENDING); // skills that build things; S7 makes them portable
const all = fs.readdirSync(SKILLS).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
const deck = all.filter((f) => !EXTENDING.has(f));

test('every deck skill names no repo-only step outside a repo-only block', () => {
  assert.ok(deck.length >= 14, `only ${deck.length} deck skills found`);
  const report = [];
  for (const f of deck) {
    for (const x of surface.portabilityFindings(fs.readFileSync(path.join(SKILLS, f), 'utf8'), f)) report.push(`design/skills/${f}:${x.line} ${x.kind}: ${x.text}`);
  }
  assert.deepEqual(report, [], 'Spell the step as a `lattice` command, point at another skill by name, or wrap contributor material in <!-- repo-only --> … <!-- /repo-only -->.');
});

test('every skill has balanced repo-only markers', () => {
  for (const f of all) assert.doesNotThrow(() => surface.checkMarkers(fs.readFileSync(path.join(SKILLS, f), 'utf8'), f));
});

test('every `lattice <command>` a deck skill names is in the verb table or is a render', () => {
  const known = new Set(verbs.map((v) => v.cli.split(' ')[1]));
  // Commands a skill may name that need no Studio or repo mapping row: rendering (`lattice x.md out.pdf`) and
  // the CLI's own housekeeping, which cli.md documents.
  for (const sub of ['fmt', 'migrate', 'video', 'completion', 'packages', 'mcp']) known.add(sub);
  const unknown = [];
  for (const f of deck) {
    const text = surface.stripRepoOnly(fs.readFileSync(path.join(SKILLS, f), 'utf8'), f);
    for (const m of text.matchAll(/(?<![\w-])lattice ([a-z][\w-]*)(?![\w.-])/g)) {
      if (!known.has(m[1])) unknown.push(`design/skills/${f}: lattice ${m[1]}`);
    }
  }
  // A render names a file, never a bare word: `lattice deck.md …` is not matched above.
  assert.deepEqual([...new Set(unknown)], [], 'Add the command to design/skills/verbs.json with its Studio and repo forms, or spell it as an existing one.');
});

test('every verb in the table is a real `lattice` command', () => {
  const help = execFileSync(process.execPath, [path.join(ROOT, 'lattice.js'), '--help', 'all'], { encoding: 'utf8' });
  for (const v of verbs) {
    const sub = v.cli.split(' ')[1];
    if (/\.md$/.test(sub)) continue; // a render: `lattice deck.md deck.pdf`
    assert.match(help, new RegExp(`lattice ${sub}\\b`), `verbs.json maps "${v.cli}", but \`lattice --help all\` has no \`lattice ${sub}\``);
    assert.ok(v.verb && v.studio && v.repo, `verbs.json row "${v.cli}" needs verb, studio and repo`);
  }
});

test('the cli view strips repo-only blocks, and the studio view adds its act table', () => {
  const text = ['# Skill', 'Check it with `lattice lint deck.md`.', '<!-- repo-only -->', 'In a clone: npm run lint:deck.', '<!-- /repo-only -->', 'Done.', ''].join('\n');
  const cli = surface.forSurface(text, verbs, 'cli');
  assert.doesNotMatch(cli, /repo-only|npm run/);
  assert.match(cli, /lattice lint deck\.md/);
  const studio = surface.forSurface(text, verbs, 'studio');
  assert.doesNotMatch(studio, /repo-only|npm run lint:deck\./);
  assert.match(studio, /## How to act here[\s\S]*`check_deck`/);
  assert.throws(() => surface.forSurface(text, verbs, 'repo'), /unknown surface/, 'the repo reads the source as written');
  assert.throws(() => surface.stripRepoOnly('<!-- repo-only -->\nx\n'), /never closed/);
  assert.throws(() => surface.stripRepoOnly('<!-- repo-only -->\n<!-- repo-only -->\n<!-- /repo-only -->\n<!-- /repo-only -->\n'), /nested/);
  assert.deepEqual(surface.portabilityFindings('Run npm run lint:deck.\n').map((x) => x.kind), ['npm-script']);
  assert.deepEqual(surface.portabilityFindings('<!-- repo-only -->\nRun npm run lint:deck.\n<!-- /repo-only -->\n'), []);
  assert.deepEqual(surface.portabilityFindings('Then `lint:deck --fix` it, and `SendUserFile`.\n').map((x) => x.kind), ['npm-script']);
  assert.deepEqual(surface.portabilityFindings('Then look with `SendUserFile`.\n').map((x) => x.kind), ['harness-tool']);
});

test('a verb row is found by its command, whatever the file or flags', () => {
  const rows = (t) => surface.verbsUsed(t, verbs).map((v) => v.cli);
  assert.deepEqual(rows('Run `lattice lint <file>`.'), ['lattice lint deck.md']);
  assert.deepEqual(rows('Run `lattice lint --fix talk.md`.'), ['lattice lint deck.md', 'lattice lint --fix deck.md']);
  assert.deepEqual(rows('`lattice layouts docs plugin/mermaid`'), ['lattice layouts docs plugin/<name>']);
  assert.deepEqual(rows('`lattice layouts docs cards-grid` or `lattice layouts --charts`'), ['lattice layouts', 'lattice layouts docs <layout>']);
  assert.deepEqual(rows('`lattice q3.md out/q3.png`'), ['lattice deck.md deck.png']);
  assert.deepEqual(rows('the lattice of ideas'), []);
  // Every deck skill that tells the reader to lint gets the check row in the Studio.
  for (const f of deck) {
    const studio = surface.forSurface(fs.readFileSync(path.join(SKILLS, f), 'utf8'), verbs, 'studio', f);
    if (/lattice lint\b/.test(surface.stripRepoOnly(fs.readFileSync(path.join(SKILLS, f), 'utf8')))) assert.match(studio, /`check_deck`/, `${f}: the Studio view lacks the check row`);
  }
});

test('a repo-only marker sits alone on its line at column 0', () => {
  assert.throws(() => surface.checkMarkers('- item\n  <!-- repo-only -->\n  x\n  <!-- /repo-only -->\n- next\n'), /alone on its line/);
  assert.throws(() => surface.checkMarkers('Text <!-- repo-only -->\nx\n<!-- /repo-only -->\n'), /alone on its line/);
  assert.doesNotThrow(() => surface.checkMarkers('- item\n\n<!-- repo-only -->\nx\n<!-- /repo-only -->\n\n- next\n'));
});
