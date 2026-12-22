#!/usr/bin/env node
// Times the CLI's vector PDF export by phase: before the compose, the compose's own read, fonts and images, capture
// (the slide camera) and writing, then closing the browser. Each run is a fresh `lattice.js` process, as a user runs it,
// with tools/lib/pdf-profile-hook.cjs loaded by `node -r`. The hook changes no product code; it wraps what the CLI calls.
//
// Why a tool and not a `bench` row: `npm run bench -- --cli` times whole renders, and a whole render says a deck got
// slower, not where. This says where. Fit grace's trial renders (lib/cli/fit-grace.js) are counted apart, because on a
// deck that splits they cost more than the export itself (engineering/decisions/2026-12-22-pdf-export-profile.md).
//
// Cold runs drop the OS page cache first (`/proc/sys/vm/drop_caches`, root only); the CLI keeps no cache of its own,
// so that is the only cold there is. Without root, cold runs are skipped with a note.
//
// Usage
//   node tools/pdf-profile.mjs examples/read-along-captions.md                 # 5 warm runs, median per phase
//   node tools/pdf-profile.mjs lib/components/legal/legal.gallery.md --cold 3 --runs 5 -- --size square
//   node tools/pdf-profile.mjs <deck> --runs 1 --cpu .scratch/compose.cpuprofile --names   # a CPU profile of the page
//   node tools/pdf-profile.mjs <deck> --json .scratch/pdf-profile.json          # the raw per-run records too
// Arguments after `--` go to lattice.js. `LATTICE_FIT_GRACE=off` in the environment turns grace off, as for the CLI.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { median } from './lib/median.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(ROOT, 'tools/lib/pdf-profile-hook.cjs');
const COLS = ['total', 'grace', 'beforeCompose', 'composeSetup', 'read', 'fontsImages', 'capture', 'write', 'close', 'after'];

function parseArgs(argv) {
	const dash = argv.indexOf('--');
	const own = dash < 0 ? argv : argv.slice(0, dash);
	const opt = (name, dflt) => {
		const i = own.indexOf(name);
		return i < 0 ? dflt : own[i + 1];
	};
	const deck = own.find((a, i) => !a.startsWith('--') && !own[i - 1]?.match(/^--(runs|cold|cpu|json)$/));
	if (!deck) throw new Error('usage: node tools/pdf-profile.mjs <deck> [--runs N] [--cold N] [--cpu FILE] [--names] [--json FILE] [-- lattice args]');
	return {
		deck,
		runs: Number(opt('--runs', 5)),
		cold: Number(opt('--cold', 0)),
		cpu: opt('--cpu', null),
		names: own.includes('--names'),
		json: opt('--json', null),
		cli: dash < 0 ? [] : argv.slice(dash + 1),
	};
}

/** One export; returns the hook's record. */
function runOnce(args, tmp, i, env) {
	const out = path.join(tmp, `run-${i}.json`);
	const r = spawnSync(process.execPath, ['-r', HOOK, path.join(ROOT, 'lattice.js'), args.deck, path.join(tmp, 'out.pdf'), '-q', ...args.cli], {
		cwd: ROOT,
		env: { ...process.env, ...env, PDF_PROFILE_OUT: out },
		stdio: ['ignore', 'ignore', 'pipe'],
		encoding: 'utf8',
	});
	if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`lattice.js exited ${r.status}: ${(r.stderr || '').split('\n').slice(-5).join(' ')}`);
	const rec = JSON.parse(fs.readFileSync(out, 'utf8'));
	if (!rec.page) throw new Error('no compose was timed: is this export the vector PDF path (not --chrome-pdf, --raster or another format)?');
	return rec;
}

/** Seconds per phase from one record. */
export function phases(rec) {
	const p = rec.page;
	const at = (ph) => p.marks.find((m) => m.ph === ph)?.at ?? Number.NaN;
	const trials = rec.spawns.filter((s) => s.trial);
	const ms = {
		total: rec.node.exit,
		grace: trials.reduce((sum, s) => sum + s.ms, 0),
		beforeCompose: rec.node.composeStart,
		composeSetup: rec.node.composeEnd - rec.node.composeStart - p.end,
		read: at('fonts'),
		fontsImages: at('photo') - at('fonts'),
		capture: at('write') - at('photo'),
		write: p.end - at('write'),
		close: rec.node.close,
		after: rec.node.exit - rec.node.composeEnd - rec.node.close,
	};
	return { s: Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, v / 1000])), slides: p.slides, shots: p.shots, trials: trials.length };
}

function canDropCaches() {
	try {
		fs.accessSync('/proc/sys/vm/drop_caches', fs.constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

function dropCaches() {
	execFileSync('sync');
	fs.writeFileSync('/proc/sys/vm/drop_caches', '3');
}

function printTable(groups) {
	console.log(`\n${['group', 'n', 'slides', 'trials', ...COLS].join('\t')}`);
	for (const [name, rows] of Object.entries(groups)) {
		if (!rows.length) continue;
		const cells = COLS.map((c) => median(rows.map((r) => r.s[c])).toFixed(2));
		console.log([name, rows.length, rows[0].slides, rows[0].trials, ...cells].join('\t'));
	}
	for (const [name, rows] of Object.entries(groups)) {
		if (!rows.length) continue;
		const t = rows.map((r) => r.s.total);
		console.log(`${name}: total min ${Math.min(...t).toFixed(2)} s, max ${Math.max(...t).toFixed(2)} s; capture ${((median(rows.map((r) => r.s.capture)) * 1000) / rows[0].shots).toFixed(0)} ms a slide`);
	}
	console.log('Seconds, median. grace is inside beforeCompose; capture is inside the compose (read + fontsImages + capture + write).');
}

function writeNamedBundle(tmp) {
	const { bundle } = createRequire(import.meta.url)('./build-pdf-compose.js');
	const file = path.join(tmp, 'compose-named.js');
	fs.writeFileSync(file, `${bundle({ minify: false })}\n//# sourceURL=compose-named.js\n`);
	return file;
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-profile-'));
	const env = {};
	if (args.names) env.PDF_PROFILE_BUNDLE = writeNamedBundle(tmp);
	if (args.cpu) env.PDF_PROFILE_CPU = path.resolve(args.cpu);
	const groups = { cold: [], warm: [] };
	const raw = [];
	try {
		if (args.cold && !canDropCaches()) console.log(`cold runs skipped: /proc/sys/vm/drop_caches is not writable (needs root)`);
		for (let i = 0; i < args.cold && canDropCaches(); i++) {
			dropCaches();
			raw.push({ kind: 'cold', rec: runOnce(args, tmp, raw.length, env) });
			groups.cold.push(phases(raw.at(-1).rec));
		}
		// One unrecorded run first, so the first warm run is not paying for the last cold one.
		if (args.cold) runOnce(args, tmp, 'prime', env);
		for (let i = 0; i < args.runs; i++) {
			raw.push({ kind: 'warm', rec: runOnce(args, tmp, raw.length, env) });
			groups.warm.push(phases(raw.at(-1).rec));
			process.stdout.write('.');
		}
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
	printTable(groups);
	if (args.cpu) console.log(`CPU profile of the page across the compose: ${args.cpu}${args.names ? ' (unminified bundle)' : ''}`);
	if (args.json) fs.writeFileSync(args.json, JSON.stringify(raw, null, 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
