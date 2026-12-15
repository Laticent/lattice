#!/usr/bin/env node
/**
 * `lattice css <deck.md>`: the exact CSS one deck uses, as a download (engineering/decisions/2026-12-12-lente-deck-facts.md
 * §5, slice F5; the owner's answer 7: an exact download, with no live loader).
 *
 *   lattice css <deck.md> [-o out.css] [--fonts] [--lens <id>]
 *
 * EXACT BECAUSE THE RENDER DECIDES. It renders the deck as the plain `.html` export does and keeps what that export's
 * per-file prune keeps (lib/export/player-prune.js, `PLAIN_PAGE_CONNECTOR`): the rules the deck's own elements match in
 * Chromium, gated by a computed-style diff of the full sheet against the pruned one, which ships the full sheet on any
 * difference. No new matcher. The sheet carries the deck's theme: a non-default theme's tokens are in it (§5's open
 * question, answered: test/unit/cli/css-cli.test.js). `--fonts` adds the embedded faces the deck uses.
 *
 * `--lens <id>`: the exact CSS of one approved reader lens, rendered from the lens the export materializes (the state
 * machine note §5): the same `--lens` the export takes, which refuses an unapproved or changed lens.
 *
 * Exit codes: 0 success · 1 the render failed · 2 usage error.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { scanHtml } from '../core/remote-ref.js';
import { runAsScript } from './run-as-script.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FONTS_ID = 'lattice-embedded-fonts';
const USAGE = `usage: lattice css <deck.md> [-o out.css] [--fonts] [--lens <id>]
  -o <file>     write the CSS to a file (default: standard output)
  --fonts       add the embedded font faces the deck uses
  --lens <id>   the CSS of one approved reader lens`;

/**
 * The stylesheets of a rendered page, in document order: `{ id, css }` for every `<style>`, read by the security spine's
 * tag reader (lib/core/remote-ref.js `scanHtml`), never a private pattern (HARD RULE #22).
 * @param {string} html
 */
export function pageStyles(html) {
  /** @type {{ id: string, css: string }[]} */
  const out = [];
  for (const t of scanHtml(html).tags) {
    if (t.name !== 'style' || t.closing || !t.body) continue;
    const a = t.attrs.find((/** @type {{ name: string }} */ x) => x.name === 'id');
    out.push({ id: a ? html.slice(a.vFrom, a.vTo) : '', css: html.slice(t.body[0], t.body[1]) });
  }
  return out;
}

/**
 * The exact CSS of `deck`, rendered through the CLI's plain `.html` export.
 * @param {string} deck a deck file
 * @param {{ fonts?: boolean, lens?: string, env?: NodeJS.ProcessEnv }} [o]
 * @returns {{ css: string, rules: string }}
 */
export function deckCss(deck, o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-css-'));
  try {
    const page = path.join(dir, 'deck.html');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), deck, '-o', page, ...(o.lens ? ['--lens', o.lens] : [])], { encoding: 'utf8', env: o.env ?? process.env, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0 || !fs.existsSync(page)) throw new Error(`the render failed: ${(r.stderr || r.stdout || '').trim().split('\n').pop()}`);
    const styles = pageStyles(fs.readFileSync(page, 'utf8')).filter((s) => o.fonts || s.id !== FONTS_ID);
    const rules = /pruned unused CSS: ([^\n]*)/.exec(r.stdout)?.[1] ?? (/CSS prune skipped/.test(r.stdout) ? 'the full sheet (the prune gate saw a difference)' : 'the full sheet');
    return { css: styles.map((s) => s.css).join('\n'), rules };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main(argv) {
  /** @type {{ file?: string, out?: string, fonts?: boolean, lens?: string, help?: boolean }} */
  let o;
  try {
    const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { out: { type: 'string', short: 'o' }, fonts: { type: 'boolean' }, lens: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
    if (positionals.length > 1) throw new Error(`unknown argument ${JSON.stringify(positionals[1])}`);
    o = { ...values, file: positionals[0] };
  } catch (e) {
    console.error(`lattice css: ${/** @type {Error} */ (e).message}\n${USAGE}`);
    return 2;
  }
  if (o.help) {
    console.log(USAGE);
    return 0;
  }
  if (!o.file) {
    console.error(USAGE);
    return 2;
  }
  let got;
  try {
    got = deckCss(o.file, o);
  } catch (e) {
    console.error(`lattice css: ${/** @type {Error} */ (e).message}`);
    return 1;
  }
  if (o.out) {
    fs.writeFileSync(o.out, got.css);
    console.error(`CSS: ${o.out} (${(Buffer.byteLength(got.css) / 1024).toFixed(0)} KB; ${got.rules})`);
  } else process.stdout.write(got.css);
  return 0;
}

// Run only as a script, never on import (./run-as-script.mjs: a path with a space, or on Windows, still runs).
if (runAsScript(import.meta.url)) process.exitCode = main(process.argv.slice(2));
