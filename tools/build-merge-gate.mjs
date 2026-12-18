#!/usr/bin/env node
/**
 * Write the owner merge gate, .claude/hooks/owner-merge-gate.mjs, as ONE file from its sources: the entry
 * tools/cabina/gates/owner-merge-gate.mjs, the approval core (tools/cabina/core/) and its two adapters
 * (tools/cabina/adapters/). The gate must stay one file that imports only Node built-ins, because
 * .claude/settings.json, arm-batch and revert.mjs run it as it is on origin/main, alone in an empty folder
 * (cabina-core K2, issue #4058; the owner's choice D2: a generated gate with a stale check, the loader and
 * settings unchanged).
 *
 * How it inlines: each source module is read once, its dependencies first. A relative import is dropped
 * (the names it brings are already in the file, since every module shares one scope) and a `node:` import
 * is merged into one import line per built-in. A dependency's `export` keywords are dropped; the entry's
 * stay, so the gate exports what the entry exports. It refuses what it cannot inline faithfully: an
 * import that renames (`as`), a default or namespace import of a source module, a name the dependency
 * does not export, `export {…}` or `export default` in a dependency, a module imported in a cycle, any
 * other way to load code (a side-effect or dynamic import, `export … from`, `require`, `import.meta` in a
 * dependency), a top-level `var`, and output that does not load alone from an empty folder (two modules
 * declaring the same top-level name, say).
 *
 * Usage:
 *   node tools/build-merge-gate.mjs           write the gate
 *   node tools/build-merge-gate.mjs --check   exit 1 when the committed gate is stale (build:check)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENTRY = 'tools/cabina/gates/owner-merge-gate.mjs';
export const OUT = '.claude/hooks/owner-merge-gate.mjs';
const IMPORT = /^import\s+([^;'"]*?)\s+from\s+(['"])([^'"]+)\2;[^\S\n]*\n/gm;
/**
 * Anything that could still load code once the imports above are inlined: a side-effect import, `export … from`,
 * a dynamic `import(`, `import.meta` (it would name the gate, not the module), and a `require(`. Checked on
 * every source, after its static imports are taken out, so a shape the inliner does not know is refused, never
 * copied into the gate (red team, 2026-12-13: a leftover `../x.mjs` import loaded a planted file next to the
 * hook's empty folder).
 */
const LOADS = /^\s*import\s*['"]|^\s*export\s[^;]*\bfrom\s*['"]|\bimport\s*\(|\bimport\.meta\b|\brequire\s*\(/m;

/** One import's bindings: { def, named: [] } from `fs`, `{ a, b }` or `fs, { a }`. Throws on `as` or `* as`. */
function bindings(clause, where) {
  if (/\*|\bas\b/.test(clause)) throw new Error(`${where}: a renaming or namespace import cannot be inlined: ${clause}`);
  const m = /^(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?$/.exec(clause.trim());
  if (!m) throw new Error(`${where}: cannot read the import ${clause}`);
  return { def: m[1] || null, named: (m[2] || '').split(',').map((s) => s.trim()).filter(Boolean) };
}

/** The names a module exports, from `export const|let|function|class NAME` and `export const { a, b } =`. */
function exportedNames(text) {
  const names = new Set();
  for (const m of text.matchAll(/^export\s+(?:async\s+)?(?:const|let|function|class)\s+([\w$]+)/gm)) names.add(m[1]);
  for (const m of text.matchAll(/^export\s+const\s+\{([^}]*)\}\s*=/gm)) for (const n of m[1].split(',')) names.add(n.trim());
  for (const m of text.matchAll(/^export\s+\{([^}]*)\};/gm)) for (const n of m[1].split(',')) names.add(n.trim());
  return names;
}

/** The gate's text, built from the sources under `root`. PURE but for reading those files. */
export function buildGate(root = ROOT) {
  const builtins = new Map(); // 'node:fs' → { def, named: Set }
  const order = [];
  const seen = new Set();
  const visiting = new Set();
  const visit = (rel) => {
    if (seen.has(rel)) return;
    if (visiting.has(rel)) throw new Error(`${rel} is imported in a cycle`);
    visiting.add(rel);
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const m of text.matchAll(IMPORT)) {
      const [, clause, , spec] = m;
      const b = bindings(clause, rel);
      if (spec.startsWith('node:')) {
        const got = builtins.get(spec) || { def: null, named: new Set() };
        if (b.def && got.def && got.def !== b.def) throw new Error(`${spec} is imported as both ${got.def} and ${b.def}`);
        got.def ||= b.def;
        for (const n of b.named) got.named.add(n);
        builtins.set(spec, got);
      } else if (spec.startsWith('.')) {
        if (b.def) throw new Error(`${rel}: a default import of ${spec} cannot be inlined`);
        const dep = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
        visit(dep);
        const exported = exportedNames(fs.readFileSync(path.join(root, dep), 'utf8'));
        for (const n of b.named) if (!exported.has(n)) throw new Error(`${rel} imports ${n}, which ${dep} does not export`);
      } else throw new Error(`${rel}: the gate may import only Node built-ins and its own sources, not ${spec}`);
    }
    visiting.delete(rel);
    seen.add(rel);
    order.push({ rel, text });
  };
  visit(ENTRY);

  for (const { rel, text } of order) {
    const rest = text.replace(IMPORT, '');
    // The entry may read import.meta to know whether it runs as the hook; no dependency may.
    const loads = rel === ENTRY ? rest.replace(/\bimport\.meta\.url\b/g, '') : rest;
    const hit = LOADS.exec(loads);
    if (hit) throw new Error(`${rel}: \`${hit[0].trim()}\` would load code the gate does not inline`);
    if (/^var\s/m.test(rest)) throw new Error(`${rel}: a top-level \`var\` can merge silently with another module's; use const or let`);
  }
  const entry = order.pop();
  const head = /^(#![^\n]*\n)?(\/\*\*[\s\S]*?\*\/\n)/.exec(entry.text);
  if (!head) throw new Error(`${ENTRY} must open with its doc comment`);
  const stripImports = (t) => t.replace(IMPORT, '');
  const parts = order.map(({ rel, text }) => {
    if (/^export\s+(?:\{|default\b|\*)/m.test(text)) throw new Error(`${rel}: only \`export const|let|function|class\` can be inlined`);
    const body = stripImports(text).replace(/^export\s+(?=(?:async\s+)?(?:const|let|function|class)\b)/gm, '');
    return `// ── ${rel} ──\n\n${body.trim()}\n`;
  });
  const imports = [...builtins.keys()].sort().map((spec) => {
    const { def, named } = builtins.get(spec);
    const list = [...named].sort();
    return `import ${[def, list.length && `{ ${list.join(', ')} }`].filter(Boolean).join(', ')} from '${spec}';`;
  });
  const banner = `// GENERATED by tools/build-merge-gate.mjs from ${ENTRY}\n// and the modules it imports: edit those, then \`npm run build\`. \`build:check\` fails when this file is stale.`;
  const body = stripImports(entry.text.slice(head[0].length)).trim();
  const out = `${head[1] || ''}${head[2]}${banner}\n${imports.join('\n')}\n\n${parts.join('\n')}\n// ── ${ENTRY} ──\n\n${body}\n`;
  return out.replace(/\n{3,}/g, '\n\n');
}

/**
 * Why `text` does not load as the hook loads it, or '': alone in an empty folder, imported (not only
 * parsed), so a duplicate top-level name or an import of anything but a Node built-in fails here.
 */
function loadsAlone(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-gate-'));
  try {
    const file = path.join(dir, 'g.mjs');
    fs.writeFileSync(file, text);
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(file).href)})`], { cwd: dir, encoding: 'utf8' });
    return r.status === 0 ? '' : (r.stderr || '').trim();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const check = process.argv.includes('--check');
  const text = buildGate();
  const bad = loadsAlone(text);
  if (bad) {
    console.error(`[build-merge-gate] the inlined gate does not load alone from an empty folder:\n${bad}`);
    process.exit(1);
  }
  const file = path.join(ROOT, OUT);
  const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (check) {
    if (now !== text) {
      console.error(`[build-merge-gate] ${OUT} is stale: run \`npm run build\` (or node tools/build-merge-gate.mjs) and commit it`);
      process.exit(1);
    }
    console.log(`[build-merge-gate] ${OUT} is up to date.`);
    return;
  }
  if (now !== text) fs.writeFileSync(file, text);
  console.log(`[build-merge-gate] ${OUT} ${now === text ? 'unchanged' : 'written'}.`);
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) main();
