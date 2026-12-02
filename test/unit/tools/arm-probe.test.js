// Throwaway probe for #3762 (PR #3768, never merged): a JS change so CI needs a build, which the
// missing ci:run label refuses, so the PR stays red and cannot merge while armed.
const test = require('node:test');
const assert = require('node:assert/strict');

test('arm probe placeholder', () => {
  assert.equal(1, 1);
});
