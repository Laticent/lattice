/**
 * Say why a child process failed, in one clause: its exit code, the signal that killed it, or why it never started.
 *
 * A bare "X failed" hides the cause. PR #4580's CI run 52112508547 printed `tsc declaration emit failed` with no
 * TypeScript error under it: tsc either died by a signal (r.status null, r.signal set) or never started (r.error set),
 * and the message dropped both. A signal death also reports the free memory NOW, after the kill: the kernel has
 * already reclaimed the dead child's pages, so a healthy figure does not rule out an OOM kill; the SIGKILL is the hint.
 * A child spawnSync killed itself (`timeout`, `maxBuffer`) carries both a signal and an error code: it did start.
 *
 * Takes a `spawnSync` result, or `{ status, signal, error }` built from a `spawn` child's 'exit'/'error' events.
 */
const os = require('node:os');

const gb = (bytes) => (bytes / 1024 ** 3).toFixed(1);

/** @param {{ status?: number | null, signal?: NodeJS.Signals | null, error?: (Error & { code?: string }) | null }} r */
function describeExit(r, { freemem = os.freemem, totalmem = os.totalmem } = {}) {
  const memory = `free memory now ${gb(freemem())} of ${gb(totalmem())} GB`;
  if (r.signal) return `killed by ${r.signal} (${r.error?.code ? `${r.error.code}; ` : ''}${memory})`;
  if (r.error) return `did not start: ${r.error.code ? `${r.error.code} ` : ''}(${r.error.message})`;
  return `exit ${r.status}`;
}

module.exports = { describeExit };
