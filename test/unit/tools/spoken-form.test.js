// The Studio's voice reads a line's SPOKEN form; the caption always shows the written one
// (tools/lib/spoken-form.mjs). These pin that the two stay apart, and that no line can use a word
// with two pronunciations without saying which one it means.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '../../..');
const load = (p) => import(pathToFileURL(path.join(ROOT, p)).href);

const RULES = [
  { word: /\bFeybon\b/g, say: 'Xyzzy', sound: 'X' },
  { word: /\bPresent\b/g, sound: 'pre-ZENT' },
];

test('the spoken form replaces a word and leaves the rest of the line alone', async () => {
  const { spokenForm } = await load('tools/lib/spoken-form.mjs');
  assert.equal(spokenForm('You write, Feybon designs. Feybon!', RULES), 'You write, Xyzzy designs. Xyzzy!');
  assert.equal(spokenForm('Click Present.', RULES), 'Click Present.', 'a rule without `say` only names the sound');
  assert.equal(spokenForm('Nothing special.', RULES), 'Nothing special.');
});

test('"Present" is respelled only in the wordings the voice gets wrong', async () => {
  const { spokenForm } = await load('tools/lib/spoken-form.mjs');
  assert.equal(spokenForm('Present and Share are right here, too.'), 'Pre-zent and Share are right here, too.');
  assert.equal(spokenForm('Present plays your deck full screen.'), 'Present plays your deck full screen.');
});

test('a spoken form never adds or drops a word, so the caption track still lines up', async () => {
  const { SPOKEN_RULES } = await load('tools/lib/spoken-form.mjs');
  for (const r of SPOKEN_RULES) if (r.say) assert.match(r.say, /^[^\s]+$/, `${r.word} → "${r.say}" must stay one word`);
});

test('soundsToCheck names every word the listener must confirm, in order', async () => {
  const { soundsToCheck } = await load('tools/lib/spoken-form.mjs');
  assert.deepEqual(soundsToCheck('Feybon: click Present.', RULES), [
    { word: 'Feybon', sound: 'X' },
    { word: 'Present', sound: 'pre-ZENT' },
  ]);
});

test('"live" is classified by what it means, and a use nobody classified is reported', async () => {
  const { soundsToCheck, unclassified } = await load('tools/lib/spoken-form.mjs');
  assert.deepEqual(soundsToCheck('Your decks live under the name.').map((s) => s.sound.split(',')[0]), ['LIV']);
  assert.deepEqual(soundsToCheck('Live lets you edit together.').map((s) => s.sound.split(',')[0]), ['LYVE']);
  assert.deepEqual(unclassified('We open the page.'), [], 'only words on the two-way list count');
  assert.deepEqual(unclassified('They live well.'), ['live']);
});

test('every tour and lesson line says which sound it means', async () => {
  const { unclassified } = await load('tools/lib/spoken-form.mjs');
  const { LESSON_LINES, SHARED_LINES } = await load('docs/src/components/studio/lessons/lines.ts');
  const { TOUR_FOLDERS } = await load('docs/src/components/studio/tours/lines.ts');
  const lines = [...Object.values(SHARED_LINES), ...Object.values(TOUR_FOLDERS).flat(), ...Object.values(LESSON_LINES).flatMap((l) => Object.values(l))];
  assert.ok(lines.length > 100, 'the line tables loaded');
  const bad = lines.flatMap((t) => unclassified(t).map((w) => `"${w}" in: ${t}`));
  assert.deepEqual(bad, [], 'add a rule to SPOKEN_RULES in tools/lib/spoken-form.mjs');
});

test('a changed spoken form is a new clip; a line without one keeps its key', async () => {
  const { lineKey } = await load('tools/lib/lesson-voice-key.mjs');
  const v = { engine: 'gemini', model: 'm', voice: 'v' };
  const plain = lineKey('Feybon designs.', v, []);
  assert.notEqual(lineKey('Feybon designs.', v, RULES), plain);
  assert.equal(lineKey('Nothing special.', v, RULES), lineKey('Nothing special.', v, []));
});

test('a take is kept only when the listener hears every word right, and a missed word is recorded again', async () => {
  const { takeThatSoundsRight } = await load('tools/lib/spoken-form.mjs');
  const checks = [{ word: 'Feybon', sound: 'X' }];
  const verdicts = [[false], [true]];
  let n = 0;
  const got = await takeThatSoundsRight({ checks, speak: async () => `take ${++n}`, listen: async () => verdicts[n - 1], takes: 4 });
  assert.deepEqual(got, { audio: 'take 2', takes: 2 });
});

test('a line that never sounds right stops the run and names the word', async () => {
  const { takeThatSoundsRight } = await load('tools/lib/spoken-form.mjs');
  let n = 0;
  await assert.rejects(
    takeThatSoundsRight({ checks: [{ word: 'Feybon', sound: 'X' }], speak: async () => ++n, listen: async () => [false], takes: 3 }),
    /3 takes.*Feybon/,
  );
  assert.equal(n, 3);
});

test('a line with no word to check is never sent to the listener', async () => {
  const { takeThatSoundsRight } = await load('tools/lib/spoken-form.mjs');
  const got = await takeThatSoundsRight({ checks: [], speak: async () => 'a', listen: async () => assert.fail('listened'), takes: 4 });
  assert.deepEqual(got, { audio: 'a', takes: 1 });
});

test('an answer the listener garbled counts as not heard, never as a pass', async () => {
  const { readVerdicts } = await load('tools/lib/spoken-form.mjs');
  assert.deepEqual(readVerdicts('```json\n["yes","no"]\n```', 2), [true, false]);
  assert.deepEqual(readVerdicts('["yes"]', 2), [false, false], 'an answer short of a word');
  assert.deepEqual(readVerdicts('I think so', 1), [false]);
});

test('"lives" has two pronunciations too, and every use of it here is the verb', async () => {
  const { soundsToCheck, unclassified } = await load('tools/lib/spoken-form.mjs');
  assert.deepEqual(unclassified('It saved nine lives.', []), ['lives'], 'the plural of a two-way word is on the list');
  assert.deepEqual(soundsToCheck('It lives under Share.').map((c) => [c.word, c.sound.split(',')[0]]), [['lives', 'LIVZ']]);
});

test('the whole line must be heard as written; only a plain OK passes', async () => {
  const { heardWhole } = await load('tools/lib/spoken-form.mjs');
  assert.equal(heardWhole('OK'), true);
  assert.equal(heardWhole(' OK. '), true);
  for (const a of ['', 'The narrator said "couch" instead of "Coach".', 'OK, but "a" is missing.', 'Not OK']) assert.equal(heardWhole(a), false, a);
});
