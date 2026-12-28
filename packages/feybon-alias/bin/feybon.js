#!/usr/bin/env node
/**
 * `feybon`, the unscoped npm name for @laticent/feybon, so `npx feybon deck.md deck.pdf` works.
 *
 * It runs @laticent/feybon's own `feybon` bin in this process: the CLI reads the same
 * `process.argv.slice(2)`, writes to the same stdin, stdout and stderr, and sets the exit code
 * itself. Nothing of the CLI is copied here; the bin path comes from the engine's manifest, so a
 * moved bin needs no change in this file.
 */
const path = require('node:path');

const manifest = require.resolve('@laticent/feybon/package.json');
require(path.join(path.dirname(manifest), require(manifest).bin.feybon));
