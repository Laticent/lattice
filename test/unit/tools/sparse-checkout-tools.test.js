// A workflow that sparse-checks-out a few tools runs them with only those files on disk. A tool that
// loads a sibling at module load (a require or import the list does not carry) then dies with
// MODULE_NOT_FOUND in CI while every full-tree test stays green (stop-merges.yml, after #4552).
// This copies each sparse list into an empty folder and imports every listed tool that guards its
// main: the import must resolve with the listed files alone.
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..', '..', '..');
const WORKFLOWS = path.join(ROOT, '.github', 'workflows');

/** Every sparse-checkout list in a workflow: arrays of repo paths. PURE. */
function sparseLists(yml) {
  const lists = [];
  const lines = yml.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)sparse-checkout:\s*(\|)?\s*(\S.*)?$/.exec(lines[i]);
    if (!m) continue;
    if (m[3] && !m[2]) {
      lists.push([m[3].trim()]);
      continue;
    }
    const out = [];
    const indent = m[1].length;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (!l.trim()) continue;
      if (l.search(/\S/) <= indent) break;
      out.push(l.trim());
    }
    lists.push(out);
  }
  return lists;
}

const guardsMain = (src) => /import\.meta\.url === `file:\/\/\$\{process\.argv\[1\]\}`|require\.main === module/.test(src);

test('the sparse-list reader reads one-line and block lists', () => {
  assert.deepEqual(sparseLists('      sparse-checkout: tools/a.mjs\n'), [['tools/a.mjs']]);
  assert.deepEqual(sparseLists('      sparse-checkout: |\n        tools/a.mjs\n        tools/b.mjs\n      x: 1\n'), [['tools/a.mjs', 'tools/b.mjs']]);
});

test('every tool a sparse checkout runs loads with only the listed files', async () => {
  const checked = [];
  for (const wf of fs.readdirSync(WORKFLOWS).filter((f) => /\.ya?ml$/.test(f))) {
    for (const list of sparseLists(fs.readFileSync(path.join(WORKFLOWS, wf), 'utf8'))) {
      const files = list.filter((p) => /^tools\/.+\.(m?js|cjs|json)$/.test(p) && fs.existsSync(path.join(ROOT, p)));
      if (!files.length) continue;
      const dir = fs.mkdtempSync(path.join(tmpdir(), 'sparse-'));
      for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
      }
      for (const f of files.filter((p) => /\.m?js$/.test(p) && guardsMain(fs.readFileSync(path.join(ROOT, p), 'utf8')))) {
        await assert.doesNotReject(import(pathToFileURL(path.join(dir, f)).href), `${wf}: ${f} must load with only [${files.join(', ')}]`);
        checked.push(`${wf}:${f}`);
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  assert.ok(checked.includes('stop-merges.yml:tools/stop-merges.mjs'), `stop-merges.yml is covered (checked: ${checked.join(', ')})`);
  assert.ok(checked.includes('ci-stale-sweep.yml:tools/ci-stale-sweep.mjs'), 'ci-stale-sweep.yml is covered');
});
