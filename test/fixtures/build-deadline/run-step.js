// Runs fake steps through tools/build.js `runStep`, the way the build does. argv: <mode> <pid file>... [heartbeat].
// <mode> is background, foreground, or both (one of each at once, a pid file each). A step past its deadline makes
// `runStep` report it and exit 1; a step that ends would print `settled` and exit 0. The deadline comes from
// FEYBON_BUILD_STEP_DEADLINE_S.
const path = require('node:path');
const { runStep, heartbeat, HEARTBEAT_S } = require('../../../tools/build.js');

const [mode, ...rest] = process.argv.slice(2);
const withHeartbeat = rest.at(-1) === 'heartbeat';
const pidFiles = withHeartbeat ? rest.slice(0, -1) : rest;
const step = (label, pidFile) => ({ label, script: path.join(__dirname, 'hang-step.js'), args: [pidFile] });
if (withHeartbeat) setInterval(heartbeat, HEARTBEAT_S * 1000).unref();
const runs =
  mode === 'both'
    ? [runStep(step('hung background step', pidFiles[0]), false, { background: true }),
       runStep(step('hung foreground step', pidFiles[1]), false)]
    : [runStep(step('hung step', pidFiles[0]), false, { background: mode === 'background' })];
Promise.all(runs).then(() => process.stdout.write('settled\n'));
