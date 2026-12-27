#!/usr/bin/env node
/**
 * `faybon`, a mistyped name for Feybon. It says so on stderr, then runs the `feybon` package's bin,
 * which runs @laticent/feybon's CLI: the arguments, stdin, stdout and the exit code pass through.
 * npm counts a package with no genuine function as name squatting (docs.npmjs.com/policies/disputes),
 * so this one does the work it was asked for rather than only printing the hint.
 */
process.stderr.write('faybon: did you mean feybon? Running the Feybon CLI from @laticent/feybon.\n');
require('feybon/bin/feybon.js');
