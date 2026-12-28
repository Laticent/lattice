// Points the codec-support mode of a COPY of the iOS driver at this probe; the repo's own files stay as they are.
const fs = require('node:fs');
const [D, probe] = process.argv.slice(2);
const once = (s, a, b) => { if (s.split(a).length !== 2) throw new Error(`changed shape: ${a}`); return s.replace(a, () => b); };
let s = fs.readFileSync(`${D}/run.mjs`, 'utf8');
s = once(s, 'const result = PROBE ===', "const result = PROBE === 'codec-support' ? await runHideWrite(id) : PROBE ===");
s = once(s, "import vm from 'node:vm';", "import vm from 'node:vm';\nimport http from 'node:http';");
fs.writeFileSync(`${D}/run.mjs`, `${s}\n${fs.readFileSync(probe, 'utf8')}`);
fs.writeFileSync(`${D}/run.sh`, fs.readFileSync(`${D}/run.sh`, 'utf8').replaceAll('docs/scripts/ios-safari/', `${D}/`));
