// Proves the chat store's gate (src/components/studio/chat-doc.property.test.ts) can fail: each mutant removes one
// safeguard from chat-doc.ts, on a temporary copy under node_modules/.cache (the tracked file is never written), and the gate must go red.
// engineering/decisions/2026-11-12-chat-threads-crdt.md §11; HARD RULE #34 (a test proves it can fail).
//
//   node scripts/chat-doc-mutants.mjs            # from docs/; CHAT_GATE_RUNS=1500 for the full gate
//
// Exit 0 when every mutant is caught; 1 when one survives (the gate cannot see that safeguard).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = new URL('../src/components/studio/chat-doc.ts', import.meta.url);
// The copy lives elsewhere, so its one relative import is pointed back at the real module.
const LIMITS = fileURLToPath(new URL('../src/components/studio/chat-limits.ts', import.meta.url));
const source = readFileSync(SRC, 'utf8').replace("from './chat-limits'", `from '${LIMITS}'`);

const MUTANTS = [
	{
		name: 'an insert ignores base: a stale tab puts back a message deleted elsewhere',
		from: '\tif (base.some((b) => b.id === id)) return false;\n',
		to: '',
	},
	{
		name: 'a save deletes whatever next lacks: another tab’s turn is deleted by a stale view',
		from: "\tfor (const b of base) {\n\t\tif (typeof b.id !== 'string' || nextIds.has(b.id) || !live.has(b.id)) continue;",
		to: "\tfor (const b of [...arr].map((ym) => ym.toJSON() as ChatMessage)) {\n\t\tif (typeof b.id !== 'string' || nextIds.has(b.id) || !live.has(b.id)) continue;",
	},
	{
		name: 'no reply placement: a concurrent turn can split a reply from its question',
		from: '\treturn out.some((m) => m.replyTo) ? placeReplies(out) : out;',
		to: '\treturn out;',
	},
	{
		name: 'the cap forgets what it deleted: a capped message is lost without a record',
		from: "\t\tif (typeof id === 'string' && gone) markGone(gone, id, goneKey(arr.get(i)));\n",
		to: '',
	},
];

// Inside the project (vitest loads nothing outside its root), in a folder git ignores; removed at the end.
const cache = fileURLToPath(new URL('../node_modules/.cache/', import.meta.url));
mkdirSync(cache, { recursive: true });
const dir = mkdtempSync(join(cache, 'chat-doc-mutants-'));
let survived = 0;
const gate = (file) =>
	spawnSync('npx', ['vitest', 'run', 'src/components/studio/chat-doc.property.test.ts'], {
		cwd: new URL('..', import.meta.url),
		env: { ...process.env, CHAT_DOC_UNDER_TEST: file },
		encoding: 'utf8',
	});
try {
	// The control: the unchanged copy, loaded the same way, must pass. Otherwise a mutant "caught" could be a copy that
	// failed to load, which proves nothing.
	const control = join(dir, 'chat-doc-control.ts');
	writeFileSync(control, source);
	if (gate(control).status !== 0) {
		console.error('the control failed: the unchanged copy does not pass the gate, so no mutant result means anything');
		process.exit(1);
	}
	console.log('control   the unchanged copy passes');
	for (const [i, m] of MUTANTS.entries()) {
		if (!source.includes(m.from)) {
			console.error(`mutant ${i + 1} no longer applies (chat-doc.ts changed): ${m.name}`);
			survived++;
			continue;
		}
		const file = join(dir, `chat-doc-mutant-${i + 1}.ts`);
		writeFileSync(file, source.replace(m.from, m.to));
		const run = gate(file);
		const caught = run.status !== 0;
		const why = (run.stdout + run.stderr).match(/(message \S+ was (lost|deleted)[^\n]*|reply \S+ is not under its question|AssertionError: [^\n]*)/)?.[0] ?? '';
		console.log(`${caught ? 'caught  ' : 'SURVIVED'}  ${m.name}${why ? `\n          ${why.slice(0, 160)}` : ''}`);
		if (!caught) survived++;
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}
process.exit(survived ? 1 : 0);
