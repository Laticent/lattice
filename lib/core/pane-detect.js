/**
 * lib/core/pane-detect.js: could this Markdown hold panes? Its own module, so the preview, which asks before the engine has
 * loaded so it can fetch the right stylesheet (docs/src/playground/single-slide-render.ts), does not carry the pane grammar (./pane-spec.js).
 */
/** Whether a slide's source could hold panes — the cheap reject every other slide takes. */
function mayHavePanes(text) {
  const s = String(text || '');
  // `pane:` covers `_pane:`, the `pane:` alias and `panes:`; `pane=` / `panes=` a record (`<!-- {pane="bar"} -->`);
  // `"pane"` / `"panes"` the door's internal comment (lib/core/meta-door.mjs). A cheap over-match: the carve decides.
  if (s.includes('pane:') || /\bpanes?\s*=|"panes?"/.test(s)) return true;
  // `@meta{` covers a record that names the layout by its bare word (`<!-- @meta{columns} -->`, FFM §2.3).
  return (s.includes('class') || s.includes('layout') || s.includes('@meta{')) && /\b(?:columns|rows)\b/.test(s);
}

module.exports = { mayHavePanes };
