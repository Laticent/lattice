#!/usr/bin/env node
// The text perf-nightly.yml files when a @perf spec breaches a ceiling: a generic heading and the breach lines themselves,
// quoted from the Playwright log, so the issue names whichever spec broke (owner, 2026-12-18, event dd79399a: "(a) Generic
// heading + quote"). The step used to write one fixed paragraph about the preview budgets for every breach, so a
// chat typing breach (`docs/e2e/chat-typing-perf.spec.ts`) would have been filed as a preview p50 it never measured.
//
// Usage: node tools/perf-breach-md.mjs <perf-e2e.log>   (prints Markdown; exit 0, or 2 when the log has no breach line)
//
// A breach line is one that carries the machine token every @perf ceiling assertion puts in its message. The token is
// built here, not written out, for the reason studio-preview-perf.spec.ts gives: a literal copy in a file a log can
// quote would match the grep that tells a breach from a broken harness.

import { readFileSync } from 'node:fs';

const TOKEN = `::perf-${'ceiling'}-breach::`;
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI colour codes are what Playwright prints around a message.
const ANSI = /\u001b\[[0-9;]*m/g;

/** The breach messages in a Playwright log, each once, in the order they first appear, without the token. */
export function breachLines(log) {
	const seen = new Set();
	for (const raw of log.split('\n')) {
		const line = raw.replace(ANSI, '');
		const at = line.indexOf(TOKEN);
		if (at === -1) continue;
		// With CI set, Playwright's github reporter writes the whole failure on one `::error …::` line, newlines escaped as
		// %0A: the message is what comes before the first one, the same text the list reporter printed.
		const message = line.slice(at + TOKEN.length).split('%0A')[0].trim();
		if (message) seen.add(message);
	}
	return [...seen];
}

/** The Markdown section the nightly appends to its report, which becomes the issue body. */
export function breachMarkdown(log) {
	const lines = breachLines(log);
	if (!lines.length) return null;
	return [
		'',
		'## A @perf ceiling was breached',
		'',
		`${lines.length === 1 ? 'One assertion' : `${lines.length} assertions`} in the nightly @perf suite went past ${lines.length === 1 ? 'its' : 'their'} ceiling. Each line below is the failing assertion's own message, so it names the spec and the number:`,
		'',
		'```',
		...lines,
		'```',
		'',
		'The full run is in the job log and the `perf-e2e.log` artifact. The ceilings sit several times above a healthy reading, so a breach is a real change, not drift.',
		'',
	].join('\n');
}

const file = process.argv[2];
if (file) {
	const md = breachMarkdown(readFileSync(file, 'utf8'));
	if (md === null) {
		console.error('perf-breach-md: the log has no breach line');
		process.exit(2);
	}
	process.stdout.write(md);
}
