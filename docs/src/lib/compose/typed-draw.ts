// DRAWING A TYPED SPAN IN COMPOSE — the plugin's own render, through the host, as Compose's editor preview.
//
// Compose draws an atomic typed span (math's `$…$`, or a `$$…$$` block) as one node and previews it while the author types
// in the panel (spec/LPM.md §3.5: the rule's `editor.preview: "render"`). The drawing is the PLUGIN's: the engine's host
// renders the span with the plugin's own renderer, under the host's wall, bounds and fail-soft, with `ctx.surface`
// `editor` (lib/plugins/host.js `renderTyped`), so the math plugin draws MathML alone, which the browser draws itself and
// which needs none of its stylesheet or fonts. The slide preview beside it draws the real thing. This file names no plugin
// and no library: which rules are atomic, and which plugin needs a browser library first, come from the generated tables.
//
// The result is parsed through DOMPurify (HARD RULE #22's reasoning: the source can come from a shared deck, and the
// plugin's output is markup). The host's bounds are already on the render; the sanitizer is the second wall.
//
// Until the engine and the plugin's library have loaded, `drawTyped` returns null and the caller shows the source;
// `onTypedReady` says when to redraw.

import DOMPurify from 'dompurify';
import { STUDIO_ASSETS } from '../../../../lib/plugins/assets.generated.mjs';
import { STUDIO_TYPED } from '../../../../lib/plugins/studio.generated.mjs';
import { ensurePluginLibrary, pluginLibrariesReady } from '../ensure-plugin-libraries';

export type TypedKind = 'inline' | 'block';
type TypedRule = { token: string; plugin: string; kind: string };

const POLL_MS = 100;
const MAX_POLLS = 300; // ~30 s for the engine to arrive; the source stays drawn meanwhile

/** The atomic rule Compose draws for a node of `kind` (of `plugin`, when the node knows it), or null. */
export function typedRule(kind: TypedKind, plugin?: string): TypedRule | null {
	return (STUDIO_TYPED as unknown as TypedRule[]).find((r) => r.kind === kind && (!plugin || r.plugin === plugin)) ?? null;
}

const libraryOf = (plugin: string): string[] => STUDIO_ASSETS.filter((a) => a.plugin === plugin && a.library).map((a) => a.library as string);
const engine = () => (typeof window === 'undefined' ? undefined : window.LatticePlayground);

/** Can a node of `kind` be drawn now: the engine is here and the plugin's library, if it has one, has loaded? */
export function typedReady(kind: TypedKind, plugin?: string): boolean {
	const rule = typedRule(kind, plugin);
	return Boolean(rule && typeof engine()?.renderTyped === 'function' && pluginLibrariesReady(libraryOf(rule.plugin)));
}

const waiting = new Set<() => void>();
// Keyed by plugin, so a request for one plugin's library never stands in for another's (the inversion review on #3864).
const requested = new Set<string>();

/** Start loading what a draw needs (once) and call `cb` when it is ready. Returns the unsubscribe. A load that fails leaves the source drawn. */
export function onTypedReady(kind: TypedKind, cb: () => void, plugin?: string): () => void {
	if (typedReady(kind, plugin)) {
		cb();
		return () => {};
	}
	waiting.add(cb);
	const rule = typedRule(kind, plugin);
	if (rule && !requested.has(rule.plugin)) {
		requested.add(rule.plugin);
		const libraries = libraryOf(rule.plugin);
		Promise.all(libraries.map((l) => ensurePluginLibrary(l)))
			.then(
				() =>
					new Promise<void>((resolve, reject) => {
						let polls = 0;
						const tick = () => {
							if (typeof engine()?.renderTyped === 'function') resolve();
							else if (++polls >= MAX_POLLS) reject(new Error('the engine did not arrive'));
							else setTimeout(tick, POLL_MS);
						};
						tick();
					}),
			)
			.then(() => {
				for (const f of [...waiting]) f();
				waiting.clear();
			})
			.catch(() => {
				requested.delete(rule.plugin); // a later node tries again
			});
	}
	return () => waiting.delete(cb);
}

/** The span's body drawn by its plugin and sanitized, or null while the plugin cannot draw yet. A bad body draws as the plugin's own error text, never a throw. */
export function drawTyped(kind: TypedKind, body: string, plugin?: string): DocumentFragment | null {
	const rule = typedRule(kind, plugin);
	if (!rule || !typedReady(kind, plugin)) return null;
	let html: string | null;
	try {
		html = engine()?.renderTyped?.(rule.token, body) ?? null;
	} catch {
		return null;
	}
	if (html == null) return null;
	// MathML and the host's wrappers only (its marker `<span>`, a block's `<p>`): nothing that runs or fetches.
	return DOMPurify.sanitize(html, { USE_PROFILES: { mathMl: true }, ADD_TAGS: ['span', 'p'], RETURN_DOM_FRAGMENT: true });
}

/** A test seam: forget the load state. */
export function resetTypedDrawForTests(): void {
	waiting.clear();
	requested.clear();
}
