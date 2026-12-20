// Words that belong to someone else: the rename must never touch them.
exports.url = encodeURIComponent('a b');
exports.css = '.x { backdrop-filter: blur(2px); } dialog::backdrop { color: red; }';
exports.vscode = '.vscode/themes/lattice.css';
exports.marp = '---\ntheme: uncover\n---';
exports.token = 'var(--backdrop-clear-fill) var(--fin-backdrop-clear-scrim)';
exports.mermaid = { themeVariables: {} };
// The stale-key lint's own fixture shows the retired key on purpose.
const staleDeck = '---\ntheme: indaco\n---\n# A\n'; // rename-vocabulary: keep
