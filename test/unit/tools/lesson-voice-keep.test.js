// A recording run that fails, or is cut short by --limit, must never cost a clip that works
// (tools/lib/lesson-voice-keep.mjs). The recorder once pruned all 178 clips after three failed requests.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.resolve(__dirname, '../../../tools/lib/lesson-voice-keep.mjs')).href);
const keyOf = (t) => `new-${t}`;
const clip = (key, text) => ({ key, text, file: `${key}.mp3`, bytes: 10, speechMs: 1000, leadMs: 5 });

test('a line that was not recorded keeps the clip it had, and nothing is pruned', async () => {
  const { keepClips } = await load();
  const r = keepClips({ texts: ['a', 'b'], keyOf, old: [clip('old-a', 'a'), clip('old-b', 'b')], recorded: new Map([['new-a', { bytes: 20, speechMs: 2000, leadMs: 6 }]]), files: ['old-a.mp3', 'old-b.mp3', 'new-a.mp3'] });
  assert.deepEqual(r.entries.map((e) => [e.text, e.file, e.bytes]), [['a', 'new-a.mp3', 20], ['b', 'old-b.mp3', 10]]);
  assert.deepEqual(r.prune, [], 'an unfinished folder loses nothing');
});

test('a finished folder prunes every clip no line uses', async () => {
  const { keepClips } = await load();
  const r = keepClips({ texts: ['a'], keyOf, old: [clip('new-a', 'a')], recorded: new Map(), files: ['new-a.mp3', 'old-a.mp3', 'voice.json'] });
  assert.deepEqual(r.entries.map((e) => e.file), ['new-a.mp3']);
  assert.deepEqual(r.prune, ['old-a.mp3']);
});

test('the manifest never names a file that is not there', async () => {
  const { keepClips } = await load();
  const r = keepClips({ texts: ['a', 'b'], keyOf, old: [clip('new-a', 'a'), clip('old-b', 'b')], recorded: new Map(), files: ['other.mp3'] });
  assert.deepEqual(r.entries, []);
  assert.deepEqual(r.prune, []);
});
