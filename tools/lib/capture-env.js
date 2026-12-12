/**
 * How Lattice runs the design kit's capture script (design/kit/src/review-screen/scripts/capture.mjs):
 * its path, and an environment in which it finds Playwright.
 *
 * The repo has ONE Playwright, the docs workspace's pinned copy (engineering/development.md: "no second
 * Playwright"); the root installs puppeteer, not Playwright. capture.mjs resolves packages from its own
 * folder, the working directory, NODE_PATH and the global npm root, so `npm run look` and
 * tools/screenshot.js put docs/node_modules on NODE_PATH. The browser is Playwright's own, else
 * CHROME_PATH (the SessionStart hook exports it; on a laptop, `cd docs && npx playwright install chromium`).
 */

const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const CAPTURE = path.join(ROOT, 'design', 'kit', 'src', 'review-screen', 'scripts', 'capture.mjs');

/** process.env with docs/node_modules first on NODE_PATH. */
function captureEnv(env = process.env) {
  const docs = path.join(ROOT, 'docs', 'node_modules');
  const rest = (env.NODE_PATH || '').split(path.delimiter).filter((p) => p && p !== docs);
  return { ...env, NODE_PATH: [docs, ...rest].join(path.delimiter) };
}

module.exports = { CAPTURE, captureEnv };
