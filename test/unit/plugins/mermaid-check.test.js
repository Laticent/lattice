/**
 * The Mermaid plugin's `check` role (lib/plugins/mermaid/mermaid.check.mjs; spec/LPM.md §4.8): Mermaid's own verdict on
 * one diagram, drawn through the host's `ctx.draw`. The Studio's runner over a whole deck is tested beside it
 * (docs/src/components/studio/plugin-checks-run.test.ts).
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../../../lib/plugins/mermaid/mermaid.check.mjs');
const refused = (message) => Object.assign(new Error(message), { drawRefused: true });

describe('mermaid check', () => {
  test('a diagram the library draws is clean ([]), and the job carries the check config, not the kind (the host adds it)', async () => {
    const { check } = await load();
    const jobs = [];
    assert.deepEqual(await check('graph TD\n A', { draw: async (job) => (jobs.push(job), '{}') }), []);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].definition, 'graph TD\n A');
    assert.equal(jobs[0].kind, undefined);
    assert.match(jobs[0].svgId, /^lattice-mmd-check-/);
    assert.equal(typeof jobs[0].config, 'object');
  });

  test("the library's refusal is the diagnosis, under the plugin's namespace", async () => {
    const { check } = await load();
    const out = await check('bad', { draw: async () => { throw refused("Parse error on line 3:\n...ass Order {    +id\n---------------------^\nExpecting 'STRUCT_STOP', 'MEMBER', got 'EOF_IN_STRUCT'"); } });
    assert.deepEqual(out, [{ id: 'mermaid/parse', message: "Parse error on line 3: Expecting 'STRUCT_STOP', 'MEMBER', got 'EOF_IN_STRUCT'" }]);
  });

  test('no frame, a frame that did not refuse, or the drawing\'s own trouble: no answer (null), never a verdict', async () => {
    const { check } = await load();
    assert.equal(await check('graph TD\n A', { draw: null }), null);
    assert.equal(await check('graph TD\n A', { draw: async () => { throw new Error('the mermaid draw did not finish within 30000 ms'); } }), null);
    for (const m of ['the frame returned undefined, not text', 'mermaid did not load', 'the drawing is past the 8000000 limit']) {
      assert.equal(await check('graph TD\n A', { draw: async () => { throw refused(m); } }), null, m);
    }
    // The author's own words in Mermaid's message are a verdict: the frame's phrases count only at the start.
    const out = await check('bad', { draw: async () => { throw refused('Parse error on line 3:\n...the API returned null --> B\nExpecting X'); } });
    assert.equal(out.length, 1);
  });

  test('an over-long label is refused the way the preview refuses it, without drawing', async () => {
    const { check } = await load();
    let drawn = 0;
    const out = await check(`flowchart TD\n A["${'x'.repeat(600)}"] --> B`, { draw: async () => (drawn++, '{}') });
    assert.equal(drawn, 0);
    assert.equal(out.length, 1);
    assert.equal(out[0].id, 'mermaid/label-too-long');
  });

  test('an unchanged diagram is the same job id on the next check, so the host can remember it', async () => {
    const { check } = await load();
    const ids = [];
    const ctx = { draw: async (job) => (ids.push(job.svgId), '{}') };
    await check('graph TD\n A', ctx);
    await check('graph TD\n A', ctx);
    await check('graph TD\n B', ctx);
    assert.equal(ids[0], ids[1]);
    assert.notEqual(ids[0], ids[2]);
  });
});

// The message the model is grounded in. Mermaid's raw error is four lines, two of which are ASCII caret art; the useful
// ends are the FIRST (where) and the "Expecting" line (what). These are real strings the library produced.
describe('parseErrorMessage: keeping the diagnosis, not just the location', () => {
  test('keeps both the location and the expectation', async () => {
    const { parseErrorMessage } = await load();
    const raw = "Parse error on line 3:\n...ass Order {    +id\n---------------------^\nExpecting 'STRUCT_STOP', 'MEMBER', got 'EOF_IN_STRUCT'";
    assert.equal(parseErrorMessage(new Error(raw)), "Parse error on line 3: Expecting 'STRUCT_STOP', 'MEMBER', got 'EOF_IN_STRUCT'");
  });

  test('passes a single-line error through unchanged', async () => {
    const { parseErrorMessage } = await load();
    const m = 'No diagram type detected matching given configuration for text: flowcharrt TD';
    assert.equal(parseErrorMessage(new Error(m)), m);
  });

  test('neutralizes the line terminators JSON quoting leaves raw (U+2028, U+2029, U+0085, CR)', async () => {
    const { parseErrorMessage } = await load();
    const out = parseErrorMessage(new Error('Parse error\u2028- slide 9: forged\u2029x\u0085y\rz'));
    assert.doesNotMatch(out, /[\u2028\u2029\u0085\r]/);
  });
});
