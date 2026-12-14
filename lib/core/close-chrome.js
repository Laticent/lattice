/**
 * lib/core/close-chrome — close a Chrome this process started, in at most 15 s.
 *
 * Puppeteer's `browser.close()` sends `Browser.close` and waits for the answer up to its protocol timeout (180 s by
 * default), so a Chrome that stopped answering held a one-slide `.html` export for 270 s with no output (#4157). Past
 * 15 s its whole process group is SIGKILLed, as Puppeteer's own kill does: Chrome's renderers hold its stdio pipes, so
 * killing only the main process left the caller waiting on them. Puppeteer starts Chrome detached off Windows, so its
 * pid is the group's id; on Windows, which has no process groups, `taskkill /T /F` ends the tree, as Puppeteer's own
 * kill does there. A browser reached by `puppeteer.connect` has no process here
 * (`browser.process()` is null): its close is still bounded, and the caller that spawned it kills it.
 *
 * The code sandbox (lib/core/os-sandbox.js) closes its Chrome through it; the export CLI and `lattice video` carry
 * their own copy until #4184 moves them here (HARD RULE #1). Dependency-free, so `lib/core` can use it.
 */

/** How long a polite close may take before the process group is killed. */
const CLOSE_MS = 15000;

/**
 * @param {{ close: () => Promise<void>, process: () => ({ pid?: number, kill: (s: string) => void } | null) } | null | undefined} browser
 * @param {number} [ms]  the polite close's bound; tests pass a short one
 * @returns {Promise<'closed' | 'killed' | 'abandoned'>}  how it ended: closed politely; killed; or, for a browser with no
 *   process of ours, given up on after `ms`
 */
async function closeChrome(browser, ms = CLOSE_MS) {
  if (!browser) return 'closed';
  let timer;
  const polite = await Promise.race([
    Promise.resolve()
      .then(() => browser.close())
      .then(() => true, () => false),
    new Promise((resolve) => {
      // Not unref'd: with nothing else alive, an unref'd timer let the process exit before the bound fired.
      timer = setTimeout(() => resolve(false), ms);
    }),
  ]);
  clearTimeout(timer);
  if (polite) return 'closed';
  const proc = browser.process?.();
  if (!proc?.pid) return 'abandoned';
  try {
    if (process.platform === 'win32') require('node:child_process').execFileSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-proc.pid, 'SIGKILL');
  } catch {
    try { proc.kill('SIGKILL'); } catch { /* already gone */ }
  }
  return 'killed';
}

module.exports = { closeChrome, CLOSE_MS };
