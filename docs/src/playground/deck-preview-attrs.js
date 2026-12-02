// deck-preview-attrs.js — the two pure helpers the Studio's boot path needs from deck-preview.js.
//
// StudioShell and single-slide-render need only these two functions, and importing them from
// deck-preview.js pulled its srcdoc builder, remote-ref.js and the generated HTML and CSS reference
// tables into the Studio's startup graph (about 200 KB of source; #3644). deck-preview.js re-exports
// both, so its importers keep their path.

// Cheap, stable string hash (djb2) for render signatures. The Workbench studios
// edit the theme/component CSS live, and that CSS bakes into the document <style>
// (outside the <section>s), so a token/CSS edit must fingerprint into the sig to
// force a full rewrite rather than a section-only patch that leaves a stale style.
export function hashString(s) {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return h >>> 0;
}

/**
 * The attribute a preview document wears to say "a runtime that draws diagram fences is
 * loaded into me from a URL, so something WILL replace a diagram fence". ONE place writes it, because it
 * is a promise about the document rather than a style hook: `mermaid.css` withholds an
 * un-tagged Mermaid fence's ink only under `[data-lattice-diagrams]`, on the reasoning
 * that hiding a diagram's source is right only where something is going to draw it.
 *
 * KEYED ON THE BUILDER'S COMMITMENT, not on the runtime's boot mark, and the distinction
 * is the whole point. The first version of this gate used `data-lattice-runtime` — a name the RUNTIME
 * ITSELF has always written on `document.documentElement` at boot
 * (lib/runtime/index.js), which made "only a builder writes it" false in four documents
 * and, worse, turned the rule on in exactly the hosts it was meant to spare. On a page
 * with the runtime but no Mermaid (marp-vscode's plain markdown preview and its
 * render-blocks-only stub, a 404 on the Mermaid URL, a CSP that blocks it) a fence
 * arriving after boot was hidden permanently: neither guard would tag it, and the CSS hid
 * it anyway. Driven and confirmed by an independent checker before this shipped.
 *
 * The runtime alone was never the right precondition regardless. A fence is replaced by
 * MERMAID; a document with the runtime and no Mermaid renders no diagram, so its author
 * needs the source they can read.
 *
 * The commitment used to be the Mermaid `<script src>` the builder injected. Mermaid is now
 * the plugin's payload, which the runtime's plugin host fetches from beside the runtime, so
 * the builder commits by loading the runtime FROM A URL into a document that holds a drawn
 * fence (`willDraw`). A library that then fails to load is the case the old URL had too (a
 * 404 on it): the runtime gives up and hands every tagged fence back to its source.
 *
 * Returns nothing when the caller does not commit, so a document that will not
 * draw the diagram never claims it will: the fence stays readable, which is the old
 * behavior and the safe direction. The CLI export, the .html player builder and any page
 * we did not assemble fall in that half by simply not calling this.
 *
 * The Studio's offscreen EXPORT capture frame loads the runtime and would otherwise stamp through this same builder — it does not, because `buildSrcdoc`'s
 * `diagrams` knob is `false` there. It is not watched by anyone, so the anti-flash rule
 * buys nothing, and it IS rasterized: `html-to-image` copies the computed style onto its
 * clone, so a `visibility:hidden` this rule applied would be baked into the .pdf / .png /
 * .pptx whenever Mermaid failed inside that frame. Every export path therefore keeps the
 * pre-rule behavior — the .html player because its builder re-assembles the document
 * without stamping, the raster paths because the capture frame does not stamp at all.
 * See engineering/decisions/2026-09-05-diagram-fence-flash.md §4A.
 */
export function previewDiagramsAttr(willDraw) {
	return willDraw ? ' data-lattice-diagrams' : '';
}
