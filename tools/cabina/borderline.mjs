#!/usr/bin/env node
/**
 * The command center's reader for borderline stop words (#4211's follow-up; owner's go 2026-12-14:
 * "i want AI to enhance determinism in loop ... and put them in the loop only when it is really
 * necessary"). It runs in the command center ONLY, never in the merge gate or arm-batch.
 *
 *   census [--records <file>…]   P1: build or refresh the local golden set (.scratch/cabina/golden.jsonl)
 *                                from session records (default: every record under ~/.claude/projects)
 *                                and print the counts. Prints counts only; never the owner's words.
 * Exit: 0 done · 2 bad arguments.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGolden, GOLDEN_FILE, recordFiles } from './ai/golden.mjs';

function cmdCensus(args, log) {
  const files = args.includes('--records') ? args.slice(args.indexOf('--records') + 1).filter((a) => !a.startsWith('--')) : recordFiles();
  const c = buildGolden(files);
  log(`golden set: ${GOLDEN_FILE} (gitignored; never commit it)`);
  log(`records ${files.length} · owner messages ${c.messages} · borderline ${c.borderline} (${(c.rate * 100).toFixed(2)}%)`);
  log(`stop sentences ${c.sentences} · by rule ${JSON.stringify(c.byRule)} · by label ${JSON.stringify(c.byLabel)}`);
  return 0;
}

export async function main(argv, { log = console.log } = {}) {
  const [cmd, ...args] = argv;
  if (cmd === 'census') return cmdCensus(args, log);
  log('usage: node tools/cabina/borderline.mjs census (see the file header)');
  return 2;
}

// Run as a command: the exit code is the answer's (an uncaught error exits 1 with its stack).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
