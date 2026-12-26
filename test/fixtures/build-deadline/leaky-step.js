// A build step that prints, starts a child that keeps the step's stdout and stderr open for 30 s, writes that child's
// pid to argv[2], and exits 0. Used by test/unit/cli/build-step-deadline.test.js: the step passed, so the build must
// take its exit code instead of waiting on the open pipe and calling the step hung.
const { spawn } = require('node:child_process');
const fs = require('node:fs');

process.stdout.write('leaky-step: done\n');
const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: ['ignore', 'inherit', 'inherit'] });
fs.writeFileSync(process.argv[2], String(holder.pid));
holder.unref();
