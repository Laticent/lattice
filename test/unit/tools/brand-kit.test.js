// The brand kit (design/logo): its files are what the generator writes, and hold what the guide says.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const KIT = path.join(ROOT, 'design', 'logo');
const PUBLIC = path.join(ROOT, 'docs', 'public');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

test('every vector file is what generate.py writes', () => {
  execFileSync('python3', [path.join(KIT, 'generate.py'), '--check'], { stdio: 'pipe' });
});

test('the name is outlined: no Feybon logo file holds live text, whose look depends on the viewer\'s fonts', () => {
  const kit = fs.existsSync(path.join(KIT, 'svg')) ? fs.readdirSync(path.join(KIT, 'svg'), { recursive: true }).map(f => path.join(KIT, 'svg', f)) : [];
  const web = fs.readdirSync(PUBLIC).filter(f => /^feybon-/.test(f)).map(f => path.join(PUBLIC, f));
  const files = [...kit, ...web].filter(f => f.endsWith('.svg'));
  assert.ok(files.length >= 4, 'found the logo files');
  const live = files.filter(f => /<text|font-family/.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(ROOT, f));
  assert.deepEqual(live, []);
});

test('the engine\'s built-in logo is still the kit\'s small adaptive symbol', () => {
  assert.equal(read(ROOT, 'lib', 'base', '_logo', 'feybon-mark-min.svg'), read(KIT, 'svg', 'feybon-mark-min.svg'));
});
