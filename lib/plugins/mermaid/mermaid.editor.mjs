// The Mermaid plugin's editor grammar (spec/LPM.md §4.11): how a source editor highlights and completes a ```mermaid
// fence. The host's editor (docs/src/playground/editor.js) turns each grammar in lib/plugins/editor-grammars.generated.mjs
// into a language, and its completion offers the keywords inside the fence. Browser-safe and dependency-free: the parser is
// a plain stream parser (startState, token) the host hands to CodeMirror's StreamLanguage. Moved from the playground
// (editor.js, grammar-vocab.js) with #3666 S8; the tokens are unchanged.
import { ARROW_FAMILIES, ARROW_PREV } from './shared/editor-arrows.mjs';

// The keyword grammar, shared by the highlighter (KW_DECLARE below) and the in-fence completion.
// `declare` = diagram/declaration openers (case-sensitive); `flow` = block/control keywords (case-insensitive).
const KEYWORDS = {
	declare: [
		'action',
		'callback',
		'class',
		'classDef',
		'classDiagram',
		'click',
		'direction',
		'erDiagram',
		'flowchart',
		'gantt',
		'gitGraph',
		'graph',
		'journey',
		'link',
		'linkStyle',
		'pie',
		'requirementDiagram',
		'sequenceDiagram',
		'stateDiagram-v2',
		'stateDiagram',
		'style',
		'subgraph',
	],
	flow: [
		'activate',
		'alt',
		'and',
		'as',
		'autonumber',
		'deactivate',
		'else',
		'end',
		'loop',
		'opt',
		'par',
		'participant',
		'rect',
		'state',
		'note',
	],
};

const KW_DECLARE = new RegExp(`^(?:${KEYWORDS.declare.join('|')})(?![\\w$-])`);
const KW_FLOW =
	/^(?:activate|alt|and|as|autonumber|deactivate|else|end(?:[ \t]+note)?|loop|opt|par|participant|rect|state|note[ \t]+(?:over|(?:left|right)[ \t]+of))(?![\w$-])/i; // regex-ok: a fixed word list anchored at the stream's position on one line; recheck cannot model the look-ahead, which reads one character
const ANNOTATION = /^(?:<<(?:abstract|choice|enumeration|fork|interface|join|service)>>|\[\[(?:choice|fork|join)\]\])/i;

// A StreamLanguage port of PrismJS's prism-mermaid grammar. Prism's regexes are whole-document with one lookbehind each;
// a stream parser tokenizes left to right per line, so each pattern is anchored at the stream's position and the Prism
// prev-char guard is checked against the character before the match. Token names are CodeMirror's legacy-mode names.
const parser = {
	startState: () => ({ lineStart: true }),
	token(stream, state) {
		// Logical line start = beginning of line after any indent. Set it on sol,
		// keep it across the indent-eating call, THEN read it — so a non-indented
		// keyword line isn't misjudged from the previous line's trailing state.
		if (stream.sol()) state.lineStart = true;
		if (stream.eatSpace()) return null;
		const atLineStart = state.lineStart;
		const prev = stream.string.charAt(stream.start - 1);
		const emit = (tok) => {
			state.lineStart = false;
			return tok;
		};

		// comment
		if (stream.match(/^%%.*/)) return emit('comment');

		// "string"
		if (stream.match(/^"[^"\r\n]*"/)) return emit('string');

		// annotation  <<interface>>  [[fork]]
		if (stream.match(ANNOTATION)) return emit('meta');

		// arrows — try each family, honoring Prism's prev-char guard. Run before
		// the node-id matcher so a bare id (e.g. `A`) can't swallow the dashes of
		// `A-->B`; the id matcher below also refuses to eat `--` runs.
		for (let i = 0; i < ARROW_FAMILIES.length; i++) {
			if (prev && ARROW_PREV[i].test(prev)) continue;
			const n = ARROW_FAMILIES[i](stream.string.slice(stream.pos));
			if (n) {
				stream.pos += n;
				return emit('operator');
			}
		}

		// |edge label|
		if (prev !== '|' && prev !== '<' && stream.match(/^\|(?:[^\r\n"|]|"[^"\r\n]*")+\|/)) {
			return emit('labelName');
		}

		// node text:  [text]  (text)  {shape}  >flag
		if (stream.match(/^(?:[([{]+|\b>)(?:[^\r\n"()[\]{}]|"[^"\r\n]*")+(?:[)\]}]+|>)/)) {
			return emit('string');
		}

		// keywords — Prism anchors these to line start (lookbehind on ^[ \t]*), so
		// match only at logical line start. This avoids coloring node ids that
		// happen to be keyword words mid-line (`A --> end`, a node called `state`).
		// KW_DECLARE includes classDef/linkStyle/style, so style lines are covered.
		if (atLineStart && (stream.match(KW_DECLARE) || stream.match(KW_FLOW))) {
			return emit('keyword');
		}

		// entity  #1f2c3d;  #amp;
		if (stream.match(/^#[a-z0-9]+;/i)) return emit('meta');

		// operators  :::  :  &
		if (stream.match(/^(?::::|:|&)/)) return emit('operator');

		// numbers
		if (stream.match(/^\b\d+\b/)) return emit('number');

		// punctuation (`,` included for classDef/style value lists, per Prism)
		if (stream.match(/^[(){};,]/)) return emit('punctuation');

		// style-line property:value — color `prop:` identifiers as properties
		// (Prism's style.inside.property).
		if (stream.match(/^\w[\w-]*(?=[ \t]*:)/)) return emit('propertyName'); // regex-ok: anchored at the stream's position on one line; recheck cannot model the look-ahead, and [\w-]* gives back at most the identifier's own length

		// default: a node id (variableName). Allow internal hyphens (mermaid ids
		// may contain them) but NOT a `--` run, so arrows like `A-->B` tokenize as
		// id + arrow + id rather than the id eating `A--`.
		if (stream.match(/^[\w$]+(?:-[\w$]+)*/)) return emit('variableName');

		stream.next();
		return emit(null);
	},
};

export const editor = Object.freeze({
  grammars: Object.freeze({
    mermaid: Object.freeze({ alias: Object.freeze(['mmd']), keywords: KEYWORDS, parser }),
  }),
});
