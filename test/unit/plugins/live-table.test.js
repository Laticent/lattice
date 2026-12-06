/**
 * docs/src/lib/plugin-live.generated.ts: each plugin's live host for a preview frame, listed from the manifests' `live`
 * by tools/build-plugin-registry.js (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §8.9).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderLive, checkLiveFields } = require('../../../tools/build-plugin-registry.js');

const ROOT = path.resolve(__dirname, '../../..');
const plugin = (name, live) => ({ manifest: { name, contributes: {}, ...(live ? { live } : {}) } });

describe('the live-host table', () => {
  test('the committed table lists anima, and only through its library entry', () => {
    const text = fs.readFileSync(path.join(ROOT, 'docs/src/lib/plugin-live.generated.ts'), 'utf8');
    assert.match(text, /import \{ createLiveHost as live_anima \} from '@laticent\/anima\/live';/);
    assert.match(text, /plugin: "anima", create: live_anima/);
  });

  test('renders one import and one row per plugin with a live host, and nothing for one without', () => {
    const text = renderLive([plugin('a', { module: '@laticent/x/live' }), plugin('b')]);
    assert.equal((text.match(/^import \{ createLiveHost/gm) || []).length, 1);
    assert.match(text, /plugin: "a", create: live_a/);
    assert.doesNotMatch(text, /plugin: "b"/);
  });

  test('accepts the anima manifest as it stands', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/anima/anima.manifest.json'), 'utf8'));
    assert.deepEqual(checkLiveFields([{ manifest }]), []);
  });

  test('refuses a module that is not a workspace library subpath', () => {
    for (const module of ['./anima/live.js', '@laticent/anima', 'animejs/live', '@other/anima/live']) {
      const [e] = checkLiveFields([plugin('p', { module })]);
      assert.match(e || '', /must be a subpath of a workspace library/, module);
    }
  });

  test('refuses a library that is not installed, one that is published, and an entry it does not export', () => {
    assert.match(checkLiveFields([plugin('p', { module: '@laticent/no-such-library/live' })])[0] || '', /not a workspace library/);
    assert.match(checkLiveFields([plugin('p', { module: '@laticent/cadenza/live' })])[0] || '', /is published/);
    assert.match(checkLiveFields([plugin('p', { module: '@laticent/anima/nope' })])[0] || '', /not in @laticent\/anima's package.json `exports`/);
  });
});
