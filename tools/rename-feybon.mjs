#!/usr/bin/env node
// The Feybon rename (#4223, plan v2 §3): the shared rename engine (tools/rename-vocabulary.mjs) with this rename's map
// (tools/rename-feybon.map.json). Neither file spells the old name: every pattern writes it as l[a]ttice.
//
//   node tools/rename-feybon.mjs                         dry run: every rule's hits, per top folder
//   node tools/rename-feybon.mjs --json                  the same, as JSON
//   node tools/rename-feybon.mjs --list <rule>           every hit of one rule, file:line (a path rule: from -> to)
//   node tools/rename-feybon.mjs --apply                 rewrite every text file, then git mv every old-name path
//   node tools/rename-feybon.mjs --check                 exit 1 while an old name is left outside the allowlist
//   --paths <glob,glob>                                  only the files these globs match
//   --diff <ref>                                         only the files the branch changed since its merge base with
//                                                        <ref>; moves only the files it added (open PRs, after the merge)
//
// A second --apply changes nothing: no rule's output matches any rule again (test/unit/tools/rename-feybon.test.js).

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from './rename-vocabulary.mjs';

export const MAP_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'rename-feybon.map.json');

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2), { mapPath: MAP_PATH, name: 'rename-feybon' });
}
