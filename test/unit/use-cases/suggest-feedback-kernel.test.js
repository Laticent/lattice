/**
 * suggest_feedback's kernel (lib/use-cases/suggest_feedback/suggest_feedback.kernel.mjs): pure, no deck ops, and it never
 * decides whether the popup opens. That is the chat host's guard on the person's own message.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const kernelPath = path.join(__dirname, '../../../lib/use-cases/suggest_feedback/suggest_feedback.kernel.mjs');

test('the summary becomes the popup prefill, trimmed, with no deck ops', async () => {
	const { default: kernel } = await import(kernelPath);
	assert.deepEqual(kernel(null, { summary: '  The PDF export skips the last slide\n' }), { ok: true, data: { prefill: 'The PDF export skips the last slide' }, ops: [] });
});

test('an empty summary is refused with a code the host turns into words', async () => {
	const { default: kernel } = await import(kernelPath);
	const out = kernel(null, { summary: '   ' });
	assert.equal(out.ok, false);
	assert.equal(out.code, 'EMPTY');
});

test('a summary past the bound is cut to it, so the popup is never handed more', async () => {
	const { default: kernel, MAX_PREFILL } = await import(kernelPath);
	const out = kernel(null, { summary: 'x'.repeat(MAX_PREFILL + 50) });
	assert.equal(out.data.prefill.length, MAX_PREFILL);
});
