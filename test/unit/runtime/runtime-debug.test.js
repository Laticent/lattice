// lib/runtime/runtime-debug.js: the runtime's diagnostic lines are quiet unless someone asks, and the
// bootstrap breadcrumb stays on in a VS Code webview, where its absence is the diagnostic.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runtimeDebug, vscodeWebview, RUNTIME_DEBUG_KEY, RUNTIME_DEBUG_ATTR } = require('../../../lib/runtime/runtime-debug.js');

const fakeWin = ({ flag, attr = false, stored = null, storageThrows = false, protocol = 'https:', pathname = '/studio/' } = {}) => ({
  LATTICE_RUNTIME_DEBUG: flag,
  document: { documentElement: { hasAttribute: (n) => attr && n === RUNTIME_DEBUG_ATTR } },
  get localStorage() {
    if (storageThrows) throw new Error('SecurityError');
    return { getItem: (k) => (k === RUNTIME_DEBUG_KEY ? stored : null) };
  },
  location: { protocol, pathname },
});

test('off by default: a normal page asks for nothing', () => {
  assert.equal(runtimeDebug(fakeWin()), false);
  assert.equal(runtimeDebug(undefined), false);
});

test('each of the three switches turns it on', () => {
  assert.equal(runtimeDebug(fakeWin({ flag: true })), true);
  assert.equal(runtimeDebug(fakeWin({ attr: true })), true);
  assert.equal(runtimeDebug(fakeWin({ stored: '1' })), true);
  assert.equal(runtimeDebug(fakeWin({ stored: 'true' })), true);
});

test('only an explicit yes counts', () => {
  assert.equal(runtimeDebug(fakeWin({ flag: 'yes' })), false);
  assert.equal(runtimeDebug(fakeWin({ stored: '0' })), false);
  assert.equal(runtimeDebug(fakeWin({ stored: '' })), false);
});

test('blocked storage reads as off and never throws', () => {
  assert.equal(runtimeDebug(fakeWin({ storageThrows: true })), false);
  assert.equal(runtimeDebug(fakeWin({ storageThrows: true, attr: true })), true);
});

test('the VS Code webview host is recognized, on desktop and in the browser builds', () => {
  assert.equal(vscodeWebview(fakeWin({ protocol: 'vscode-webview:', pathname: '/index.html' })), true);
  assert.equal(vscodeWebview(fakeWin({ pathname: '/stable-abc/static/out/vs/workbench/contrib/webview/browser/pre/index.html' })), true);
  assert.equal(vscodeWebview(fakeWin({ protocol: 'about:', pathname: 'srcdoc' })), false);
  assert.equal(vscodeWebview(fakeWin()), false);
  assert.equal(vscodeWebview(undefined), false);
});
