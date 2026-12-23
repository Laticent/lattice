/**
 * lib/export/author-css-load.js — how the playground engine reaches lib/export/author-css.js on first use. A deck's
 * front-matter `style:` (`deckStyleCss`) and a host's saved CSS (`widenPaneCss`) never run before a page's first render,
 * so author-css and its flat-sheet unwrap load on the first call rather than with the engine (the bench's boot tier
 * counts every module the engine loads at import). The `require` sits in a CommonJS file of its own, as in
 * lib/core/positional-load.js: the playground is an ES module, where a bare `require` exists only in the bundle.
 */
let mod = null;
module.exports = () => (mod ??= require('./author-css.js'));
