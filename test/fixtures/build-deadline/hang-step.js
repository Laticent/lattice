// A build step that never exits: it prints a line, starts a grandchild that sleeps forever, and then waits on nothing.
// Used by test/unit/cli/build-step-deadline.test.js. argv[2] is a FIFO the test reads: the step and its grandchild each
// hold its write end and never close it, so the test sees end-of-file exactly when both are dead. That is the test's
// signal that the whole tree was killed; it needs no pid, which a loaded machine can reuse.
const { spawn } = require('node:child_process');
const fs = require('node:fs');

const fifo = fs.openSync(process.argv[2], 'w');
process.stdout.write('hang-step: started\n');
spawn(process.execPath, ['-e', 'setInterval(() => {}, 1 << 30)'], { stdio: ['ignore', 'ignore', 'ignore', fifo] });
// One byte tells the test both now hold the FIFO (the grandchild inherited it when it was spawned, above).
fs.writeSync(fifo, 'x');
process.stderr.write('hang-step: waiting forever\n');
setInterval(() => {}, 1 << 30);
