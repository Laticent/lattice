/**
 * THROWAWAY, never merged: a deliberate merge-queue failure (owner, 2026-12-01, "Yes, run it", in the
 * command center) to prove #3733's ejection lift live. It fails only in a merge_group run, so the PR's
 * own checks pass and the queue ejects it. The PR is closed and its branch deleted right after.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('ejection probe: fails only in the merge queue, on purpose', () => {
  assert.notEqual(process.env.GITHUB_EVENT_NAME, 'merge_group', 'deliberate queue-only failure for the #3733 ejection probe');
});
