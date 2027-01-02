/**
 * Integration: under `--allow-remote` a collage of web photos is arranged like the same photos on disk, which is how the
 * Studio arranges them (#4887). Without the flag nothing is asked of the site, and a size that cannot be read is said aloud.
 *
 * The site is a local server in this process, so the exporter runs beside it (`spawn`, never `spawnSync`).
 */
const { spawn } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');

const ROOT = path.join(__dirname, '..', '..', '..');
const PHOTOS = path.join(ROOT, 'examples', 'media', 'steady-photos');
const NAMES = ['canoe.jpg', 'hills.svg', 'mug.jpg'];

let dir;
let server;
let site;
const asked = [];

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-web-collage-'));
  for (const n of NAMES) fs.copyFileSync(path.join(PHOTOS, n), path.join(dir, n));
  server = http.createServer((req, res) => {
    asked.push(req.url);
    const file = path.join(PHOTOS, path.basename(req.url));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': file.endsWith('.svg') ? 'image/svg+xml' : 'image/jpeg' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  site = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Export one collage and return where each tile sits, with what the run said. */
async function arranged(name, photos, args = []) {
  const deck = path.join(dir, `${name}.md`);
  const out = path.join(dir, `${name}.html`);
  fs.writeFileSync(deck, `---\npalette: indaco\n---\n\n<!-- @meta{layout=collage} -->\n\n## Photos.\n\n${photos.map((p) => `- ![Photo](${p})`).join('\n')}\n`);
  const child = spawn(process.execPath, [path.join(ROOT, 'feybon.js'), deck, out, ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  child.stderr.on('data', (t) => { said += t; });
  const code = await new Promise((r) => child.on('exit', r));
  assert.equal(code, 0, said);
  const html = fs.readFileSync(out, 'utf8');
  return { said, mode: /data-collage="([^"]*)"/.exec(html)?.[1], tiles: Array.from(html.matchAll(/<li class="collage-tile[^>]*style="([^"]*)"/g), (m) => m[1]) };
}

test('web photos, once allowed, are arranged like the same files on disk', async () => {
  const disk = await arranged('disk', NAMES);
  const web = await arranged('web', NAMES.map((n) => site + n), ['--allow-remote']);
  assert.equal(disk.tiles.length, 3);
  assert.deepEqual(web.tiles, disk.tiles);
  assert.equal(web.mode, disk.mode);
  assert.doesNotMatch(web.said, /size of a web photo/);
});

test('a web photo whose size cannot be read is named', async () => {
  const gone = await arranged('gone', [`${site}gone.jpg`, `${site}mug.jpg`, `${site}canoe.jpg`], ['--allow-remote']);
  assert.match(gone.said, /the size of a web photo could not be read.*gone\.jpg/);
});

test('without the flag the site hears nothing', async () => {
  asked.length = 0;
  await arranged('off', NAMES.map((n) => site + n));
  assert.deepEqual(asked, []);
});
