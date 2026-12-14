/**
 * lib/export/close-chrome — close a Chrome this process started, in at most 15 s.
 *
 * Puppeteer's `browser.close()` sends `Browser.close` and waits for the answer up to its protocol timeout (180 s by
 * default), so a Chrome that stopped answering held a one-slide `.html` export for 270 s with no output: 90 s on the
 * prune page's load watchdog, then 180 s on the close (#4157). Past 15 s its whole process group is SIGKILLed, as
 * Puppeteer's own kill does: Chrome's renderers hold its stdio pipes, so killing only the main process left the export
 * waiting on them. Puppeteer starts Chrome detached off Windows, so its pid is the group's id; on Windows the pid alone.
 *
 * Every Chrome the CLI and `lattice video` start closes through this one function (HARD RULE #1).
 */
const { guard } = require('../engine/render-guard');

/** How long a polite close may take before the process group is killed. */
const CLOSE_MS = 15000;

/**
 * @param {{ close: () => Promise<void>, process: () => ({ pid?: number, kill: (s: string) => void } | null) } | null | undefined} browser
 * @param {string} label  names the browser in the watchdog's message, e.g. 'CSS prune'
 * @returns {Promise<void>}
 */
async function closeChrome(browser, label) {
  if (!browser) return;
  try {
    await guard(null, () => browser.close(), `${label}: close`, CLOSE_MS);
  } catch (_e) {
    const proc = browser.process();
    if (!proc?.pid) return;
    try {
      process.kill(process.platform === 'win32' ? proc.pid : -proc.pid, 'SIGKILL');
    } catch (_e2) {
      try { proc.kill('SIGKILL'); } catch (_e3) { /* already gone */ }
    }
  }
}

module.exports = { closeChrome, CLOSE_MS };
