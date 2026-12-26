// A build step that never exits: it prints a line, starts a grandchild that sleeps forever, writes the grandchild's
// pid to argv[2], and then waits on nothing. Used by test/unit/cli/build-step-deadline.test.js.
// The grandchild inherits the step's stdout and stderr, so whoever reads them sees them close only once the grandchild
// is dead too: that close is the test's signal that the whole tree was killed.
const { spawn } = require('node:child_process');
const fs = require('node:fs');

process.stdout.write('hang-step: started\n');
const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1 << 30)'], { stdio: ['ignore', 'inherit', 'inherit'] });
fs.writeFileSync(process.argv[2], String(grandchild.pid));
process.stderr.write('hang-step: waiting forever\n');
setInterval(() => {}, 1 << 30);
