#!/usr/bin/env node
/**
 * `lattice layouts …`: the layout catalog for a deck author, with no clone of this repository.
 *
 *   lattice layouts [list] [--function <f>] [--charts | --no-charts] [--json]
 *   lattice layouts skeleton <name>
 *   lattice layouts docs <name | plugin/<name> | base | registers>
 *
 * `list` prints every layout grouped by function, with its capacity and what it is for.
 * `skeleton` prints the slide to paste into a deck: stdout carries the slide and nothing else.
 * `docs` prints the shipped `<name>.docs.md` unchanged.
 *
 * The logic is lib/components/catalog.js, which `npm run new:slide` shares.
 *
 * Exit codes: 0 success · 1 unknown name · 2 usage error.
 */

const fs = require('node:fs');
const catalog = require('../components/catalog.js');
const { FUNCTIONS } = require('../components/index.js');

const USAGE = `usage: lattice layouts <command> [options]

  list [--function <f>] [--charts | --no-charts] [--json]
                          every layout, grouped by function, with its capacity and
                          what it is for (list is the default command)
  skeleton <name>         the slide to paste into a deck for one layout
  docs <name>             a layout's or chart kind's docs; also plugin/<name>
                          (plugin/mermaid, plugin/math, plugin/chart-family …),
                          base (the modifiers) and registers (the front-matter keys)

  --function <f>   only one function: ${FUNCTIONS.join(', ')}
  --charts         only the chart kinds; --no-charts leaves them out
  --json           one record per layout: name, function, bucket, chart,
                   capacity, escalateTo, purpose, docs
`;

const NEXT = 'Next: lattice layouts skeleton <name> · lattice layouts docs <name>';

function fail(msg, code = 2) {
  process.stderr.write(`lattice layouts: ${msg}\n`);
  if (code === 2) process.stderr.write('see lattice layouts --help\n');
  return code;
}

function unknown(name, names) {
  const near = catalog.similarNames(name, names);
  const hint = near.length ? `did you mean: ${near.join(', ')}?` : 'lattice layouts lists every layout.';
  process.stderr.write(`lattice layouts: unknown name "${name}". ${hint}\n`);
  return 1;
}

function list(args) {
  const filter = {};
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') json = true;
    else if (a === '--charts' || a === '--no-charts') {
      if (filter.charts) return fail('--charts and --no-charts exclude each other; give one');
      filter.charts = a === '--charts' ? 'only' : 'none';
    }
    else if (a === '--function' || a.startsWith('--function=')) {
      const v = a === '--function' ? args[++i] : a.slice('--function='.length);
      if (!FUNCTIONS.includes(v)) return fail(`--function takes one of: ${FUNCTIONS.join(', ')}`);
      filter.fn = v;
    } else if (a.startsWith('-')) return fail(`unknown option ${a}`);
    else if (a === 'skeleton' || a === 'docs') return fail(`put the command first: lattice layouts ${a} <name>`);
    else return fail(`list takes no name (got "${a}")`);
  }
  const layouts = catalog.listLayouts(filter);
  if (json) process.stdout.write(`${JSON.stringify(layouts.map(catalog.layoutRecord), null, 2)}\n`);
  else process.stdout.write(catalog.formatList(layouts, { next: NEXT }));
  return 0;
}

/** The one name a `skeleton` or `docs` command takes. */
function oneName(cmd, args) {
  const opt = args.find((a) => a.startsWith('-'));
  if (opt) return { code: fail(`unknown option ${opt}`) };
  if (args.length !== 1 || !args[0]) return { code: fail(`${cmd} takes one name (got ${args.length === 1 ? 'an empty one' : args.length})`) };
  return { name: args[0] };
}

function skeleton(args) {
  const { name, code } = oneName('skeleton', args);
  if (code !== undefined) return code;
  const text = catalog.skeletonFor(name);
  if (text === undefined) return unknown(name, catalog.listLayouts().map((m) => m.name));
  process.stdout.write(text);
  return 0;
}

function docs(args) {
  const { name, code } = oneName('docs', args);
  if (code !== undefined) return code;
  const hit = catalog.resolveDocs(name);
  if (!hit) return unknown(name, catalog.docsNames());
  let text;
  try { text = fs.readFileSync(hit.file, 'utf8'); } catch {
    // A broken install: the name is known but its file did not ship.
    return fail(`the docs for "${name}" are missing from this install (${hit.file}); reinstall @laticent/lattice`, 1);
  }
  process.stdout.write(text);
  return 0;
}

function main(argv) {
  if (argv.some((a) => a === '--help' || a === '-h')) {
    process.stdout.write(USAGE);
    return 0;
  }
  const [cmd, ...rest] = argv;
  if (cmd === undefined || cmd === 'list') return list(rest);
  if (cmd.startsWith('-')) return list(argv);
  if (cmd === 'skeleton') return skeleton(rest);
  if (cmd === 'docs') return docs(rest);
  return fail(`unknown command "${cmd}"`);
}

if (require.main === module) {
  // A reader that stops early (`lattice layouts docs base | head`) closes the pipe; that is not an error.
  process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); throw e; });
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { main, USAGE };
