// Each plugin's own check over a deck's fences (spec/LPM.md §4.8): the half of plugin-checks.ts that runs the checks,
// split out so the Studio loads it on demand (StudioShell's check effect imports it lazily). Why it exists, and why the
// return type is the contract: plugin-checks.ts and the docblock on `pluginChecks` below. It names no plugin: the
// registry's PLUGIN_CHECKS table says which plugins check, and each check module comes in lazily from there.

import { PLUGIN_CHECKS } from '../../../../lib/plugins/checks.generated.mjs';
import { engineBase } from '../../lib/engine-base';
import { installPreviewDrawHost } from '../../lib/preview-draw-host';
// Types only: a value import of plugin-checks.ts from this lazy chunk would make that module a shared chunk of its own,
// and the re-chunking costs the Studio's startup more than this saves.
import type { CheckDiagnostic, CheckedBlock, PluginCheck } from './plugin-checks';

type DrawHost = { draw: (job: Record<string, unknown>) => Promise<string>; kinds?: readonly string[] };
type Diagnostic = { id: string; message: string };
type Check = (body: string, ctx: { draw: ((job: Record<string, unknown>) => Promise<string>) | null }) => Promise<Diagnostic[] | null>;

/**
 * The page's draw host, sending a job under one plugin's kind, or null where no frame can answer for it. THE LIBRARY IS
 * NOT IN THIS PAGE: the job goes to the preview's sandboxed draw frame, which already holds it for the previews.
 */
function drawFor(kind: string): ((job: Record<string, unknown>) => Promise<string>) | null {
	if (typeof window === 'undefined') return null;
	installPreviewDrawHost(window);
	const h = (window as { __latticeDrawHost?: DrawHost }).__latticeDrawHost;
	// Before a page has recorded the engine's address the frame cannot open, and that failure would switch the kind off for the whole session.
	if (!engineBase()) return null;
	if (!h || !Array.isArray(h.kinds) || !h.kinds.includes(kind)) return null;
	return (job) => h.draw({ ...job, kind });
}

/**
 * A check's answer, or null when it is not one: anything but an array of `{ id: "<plugin>/…", message }`. Each message
 * is UNTRUSTED (a library quotes the author's text back) and lands in the model's SYSTEM turn, JSON-quoted. JSON quoting
 * leaves U+2028, U+2029 and U+0085 raw, and they would break a bullet onto a forged line (red team), so the host
 * neutralizes them, and CR, here, and caps the length, whatever the plugin did (spec/LPM.md §4.8).
 */
function wellFormed(plugin: string, out: unknown): Diagnostic[] | null {
	if (!Array.isArray(out)) return null;
	const ok = out.every((d) => d && typeof d.message === 'string' && typeof d.id === 'string' && d.id.startsWith(`${plugin}/`));
	return ok ? out.map((d) => ({ id: d.id, message: String(d.message).replace(/[\u2028\u2029\u0085\r]/g, ' ').slice(0, MAX_MESSAGE_CHARS) })) : null;
}

/**
 * Run every checking plugin's `check` over its fences in a deck, one fence at a time.
 *
 * THE RETURN TYPE IS THE WHOLE CONTRACT. A plugin's entry with `diagnostics: []` means "checked, and every fence is
 * clean": a positive claim the prompt repeats to the model as measured fact. A plugin with NO entry gave no answer:
 * its check could not load, its frame stopped, timed out or could not open, the deck moved on, or a fence was past the
 * bounds below. Collapsing "no answer" into `[]` (which this module's Mermaid-only ancestor did on its first pass) made
 * the app assert a verification it never performed, the exact fabrication this change exists to remove, only now coming
 * from us and impossible for the author to challenge.
 *
 * @param blocks  the deck's checked fences (`checkedBlocks(source)` in plugin-checks.ts)
 * @param stale   true once the deck has moved on: stop taking turns in the frame the preview shares
 */
export async function pluginChecks(blocks: CheckedBlock[], stale: () => boolean = () => false): Promise<PluginCheck[]> {
	const out: PluginCheck[] = [];
	for (const row of PLUGIN_CHECKS) {
		const mine = blocks.filter((b) => b.plugin === row.plugin);
		if (!mine.length) continue;
		// Bounded on purpose: each fence is a full draw in the frame, one at a time. Past a bound there is no answer for the
		// plugin rather than an answer about part of the deck.
		if (mine.length > MAX_BLOCKS || mine.some((b) => b.code.length > MAX_BLOCK_CHARS)) continue;
		let check: Check;
		try {
			check = ((await row.load()) as { check: Check }).check;
		} catch {
			continue;
		}
		const draw = row.draws ? drawFor(row.plugin) : null;
		const diagnostics: CheckDiagnostic[] = [];
		let answered = true;
		for (const b of mine) {
			if (stale()) return out;
			let found: Diagnostic[] | null;
			try {
				found = wellFormed(row.plugin, await check(b.code, { draw }));
			} catch {
				found = null;
			}
			if (!found) {
				answered = false;
				break;
			}
			for (const d of found) diagnostics.push({ slide: b.slide, id: d.id, message: d.message });
		}
		if (answered) out.push({ plugin: row.plugin, title: row.title, diagnostics });
	}
	return out;
}

/** Bounds on the check loop, per plugin. */
const MAX_BLOCKS = 40;
const MAX_BLOCK_CHARS = 20_000;
const MAX_MESSAGE_CHARS = 240;
