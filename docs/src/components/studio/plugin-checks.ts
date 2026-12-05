// Real diagnostics on a deck's plugin fences, from each plugin's own library (spec/LPM.md §4.8, `contributes.check`).
//
// WHY THIS EXISTS. Mastro was asked "are these diagrams correct?" and had no way to find out: no shell, no renderer,
// no parser. So it guessed, then described the guess as a test result ("I've tested all 14 diagrams with mmdc and
// confirmed they render cleanly"). The prompt now forbids that claim, but forbidding a fabrication only converts it into
// "I don't know". A plugin's `check` supplies the answer instead.
//
// The runtime ALREADY knows when a figure fails: it attaches an error box beside it. That knowledge is unreachable from
// the chat, because it lives inside the preview iframe and the live preview renders only the CURRENT slide. Rather than
// scrape a frame that knows one slide, ask each plugin directly, over every fence of its in the deck.
//
// COST. No plugin library loads into this page. A check that needs its library sends a job to the preview's sandboxed
// draw frame (docs/src/lib/preview-draw-host.ts), which already holds it; a refusal from the library is the diagnosis.
// A deck with no checked fence never pays, and a check that cannot answer gives no verdict, never a guess.
//
// This is a RENDER diagnostic, not an authoring lint rule: it needs the plugin's library, which
// `lib/authoring/lint-core.js` cannot take (pure, fs-free, shared with the CLI). So it does NOT become a lint finding;
// it rides its own grounding channel, under the plugin's `title`. See engineering/decisions/2026-08-04-chat-edit-protocol.md
// and 2026-11-29-studio-reaches-plugins-through-the-contract.md §3.3.

import { splitTopLevel } from '@/components/studio/ai/mastro-edits.js';
import { PLUGIN_CHECKS } from '../../../../lib/plugins/checks.generated.mjs';

// THE CHECK HALF LIVES IN `plugin-checks-run.ts`, loaded on demand. This file (the fence extraction the Studio's
// signature memo reads on every render) is in the Studio's startup JavaScript; the check loop runs only 3 s after a
// deck with a checked fence settles, so it stays out of it (docs/route-budget.json).

/** One problem a plugin's check found, addressed by the same 1-based slide number the preview, the findings and the
 *  edit protocol all use. `id` is `<plugin>/<id>`. */
export type CheckDiagnostic = { slide: number; id: string; message: string };

/** One plugin's answer over a deck: present only when its check ran over every fence it was handed. An EMPTY
 *  `diagnostics` is the positive claim "checked, and clean"; a plugin with no entry gave no answer. */
export type PluginCheck = { plugin: string; title: string; diagnostics: CheckDiagnostic[] };

/** A fence a plugin checks, with the slide it sits on. */
export type CheckedBlock = { plugin: string; slide: number; code: string };

/** The fence names each checking plugin answers to (registry data: no plugin is named here). */
const PLUGIN_OF = new Map<string, string>(PLUGIN_CHECKS.flatMap((c) => c.fences.map((f) => [f, c.plugin] as [string, string])));

/** The titles of the plugins that check, by plugin: the channel the model reads a plugin's diagnostics under. */
const CHECK_TITLES: ReadonlyMap<string, string> = new Map(PLUGIN_CHECKS.map((c) => [c.plugin, c.title]));

/**
 * The titles of the plugins with fences in `blocks` and no answer in `checks`: their fences were NOT checked, which is
 * not "they pass". The agent's `check_deck` says so (mastro-agent.ts), or the model reports figures it never had checked
 * as fine.
 */
export function uncheckedTitles(blocks: readonly CheckedBlock[], checks: readonly PluginCheck[]): string[] {
	const answered = new Set(checks.map((c) => c.plugin));
	return [...new Set(blocks.map((b) => b.plugin))].filter((p) => !answered.has(p)).map((p) => CHECK_TITLES.get(p) ?? p);
}

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;

const FENCE_LINE = /^[ \t]{0,3}(`+|~+)[ \t]*$/;

/**
 * Whether `line` closes a fence opened by `opener` (a run of backticks or tildes): a bare run of the same character, at
 * least as long, indented at most three spaces (CommonMark). A fixed pattern and two comparisons, not a RegExp built from
 * the opener.
 */
function closesFence(line: string, opener: string): boolean {
	const m = FENCE_LINE.exec(line);
	return !!m && m[1][0] === opener[0] && m[1].length >= opener.length;
}

/**
 * Every fence in the deck whose info string names a checking plugin's fence (```` ```mermaid ````, `~~~mermaid`), with
 * its plugin and its 1-based REAL slide number (front matter excluded), matching how every other Studio surface
 * addresses a slide. Pure (no DOM, no network), so the extraction half is testable headless.
 */
export function checkedBlocks(source: string): CheckedBlock[] {
	const src = String(source || '');
	const chunks = splitTopLevel(src);
	const real = FRONT_MATTER.test(src) ? chunks.slice(2) : chunks;
	const out: CheckedBlock[] = [];
	real.forEach((chunk, i) => {
		const lines = String(chunk).split('\n');
		// Outer-fence state. A slide that DOCUMENTS a diagram (a ```mermaid block nested
		// inside a ````markdown block) has no diagram the renderer will ever draw, but the
		// first pass extracted the sample anyway and told the model, authoritatively, to fix
		// a deliberately-broken teaching example (red team). This is the same fence-blindness
		// `splitTopLevel` exists to avoid, so track the enclosing fence the same way.
		let outer = null;
		for (let k = 0; k < lines.length; k++) {
			if (outer) {
				if (closesFence(lines[k], outer)) outer = null;
				continue;
			}
			// An OPENER whose info string is a checked fence's name, alone. The closer must be the same marker,
			// at least as long, and bare: CommonMark, the same rule the edit parser follows.
			const open = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([\w-]+)[ \t]*$/.exec(lines[k]);
			const plugin = open ? PLUGIN_OF.get(open[2]) : undefined;
			if (!open || !plugin) {
				// Any OTHER fence opener encloses whatever follows.
				const other = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*\S/.exec(lines[k]);
				if (other) outer = other[1];
				continue;
			}
			const fence = open[1];
			let end = k + 1;
			while (end < lines.length && !closesFence(lines[end], fence)) end++;
			const code = lines.slice(k + 1, end).join('\n').trim();
			if (code) out.push({ plugin, slide: i + 1, code });
			k = end;
		}
	});
	return out;
}
