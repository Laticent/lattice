/**
 * @laticent/segno-languages/css: the grammar. CSS as one Segno grammar with two entries: the tokens a web-reference scan
 * needs (`top`), and every token of a sheet or an island (`sheet`, Segno P5).
 *
 * tools/build-segno-grammar.js compiles `cssSpec` with Segno's code generator into ./parser.generated.ts, which the
 * tokenizer (./tokens.ts) drives, and writes lib/core a CommonJS copy of both (owner, 2026-11-30, #3596 D3 C):
 * lib/core/css-ref.generated.js and lib/core/css-tokens.js. `cssRefSpans` (lib/core/remote-ref.js, through
 * css-ref-reader.js) walks the flat tree `top` writes; the tokenizer walks the tree `sheet` writes. ONE parser serves
 * both, so the two share every rule they can and a page that loads both pays for one. Change the grammar here, then
 * run `npm run segno-lib:build`; build:check fails while a generated file or a copy is stale.
 *
 * What it keeps (a node per kept token; everything else is read and dropped):
 *   str     a string token, quotes included
 *   at      `@` and the name after it (`@font-face`)
 *   open    one of `(` `[` `{`, including the `(` of a function other than `url`
 *   close   one of `)` `]` `}`
 *   url     a function named `url`, from the first character of the name to the `(`. A STOP kind:
 *           the parse ends there, because what follows is a token the grammar cannot tell from
 *           ordinary CSS without knowing the name was `url` (the next rule, `urlBody`, reads it).
 * Comments are read and dropped.
 *
 * WHY `url(` IS A STOP. After a name that decodes to `url` and a `(`, CSS reads everything up to
 * `)` as one token: quotes, `/*` and `{` lose their meaning. The name can be spelled with escapes
 * (`u\72l(`, `\55 RL(`, `\000075rl(`, `\u\r\l(`), so a grammar can only take that branch by
 * factoring every spelling of `u`, `r` and `l`, character by character, including the whitespace a
 * hex escape eats. `urlName` does that inside one bounded attempt (the longest spelling is 28
 * characters), and the node it keeps stops the parse. The caller reads the body with `urlBody`,
 * parsed from the end of the stop, and resumes `top` after it. Number of parses: two per `url(`
 * plus one, each reading only its own stretch of the input.
 *
 * The block stack (`@font-face` only where a rule can start, `[…]` never fetching, a closer that
 * does not match the innermost block being an ordinary token) is state, not syntax, and lives in
 * the reader. engineering/decisions/2026-10-27-segno-reports-facts-callers-decide.md §R2.
 *
 * Pass the Segno API in (`makeCssGrammar(S)`): the build bundles Segno's TypeScript source, and
 * tests load whichever copy they measure. The package depends on nothing, so the API is typed here only as far as this
 * file calls it. Pure data, no fs, no DOM.
 */

/** A grammar expression, opaque here: Segno's combinators build it and its code generator reads it. */
type Expr = unknown;
type Combinator = (...args: unknown[]) => Expr;
/** The part of Segno's grammar API this grammar calls. */
export interface SegnoGrammarApi {
	alt: Combinator;
	attempt: Combinator;
	chars: Combinator;
	greedy: Combinator;
	many: Combinator;
	many1: Combinator;
	node: Combinator;
	noneOf: Combinator;
	opt: Combinator;
	ref: Combinator;
	seq: Combinator;
	set: Combinator;
	until: Combinator;
	charset: { ANY: Expr; union: Combinator; ofChars: Combinator };
}
/** The grammar as Segno's code generator takes it. */
export interface CssGrammarSpec {
	start: string;
	stops: string[];
	rules: Record<string, Expr>;
}

// CSS Syntax 3 §3.3: a carriage return, a form feed and CRLF are newlines, and the first two are
// whitespace with a space and a tab.
export const NL = '\n\r\f';
export const WS = ` \t${NL}`;
const HEX = '0123456789abcdefABCDEF';
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
// What a name is read from: ASCII letters, digits, `_`, `-`, an escape, and (in `top` and `sheet`) any non-ASCII
// character, as in CSS. Ending a name at a non-ASCII character was once called the safe side, since the scanner then saw
// a `url(` the browser does not; it is not: that phantom `url(#")` leaves a quote that swallows a real one (Segno P5c).
const NAME_START = `${LETTERS}_-`;
const NAME_CHAR = `${NAME_START}0123456789`;
// The longest spelling of `url(`: three letters of at most nine characters (`\` + six digits + CRLF)
// and the `(`.
export const URL_NAME_MAX = 32;

export function makeCssGrammar(S: SegnoGrammarApi): { cssSpec: CssGrammarSpec } {
  const { alt, attempt, charset, chars, greedy, many, many1, node, noneOf, opt, ref, seq, set, until } = S;
  const g = (x: Expr): Expr => greedy(x);

  // Shared pieces are RULES, not values: Segno's generator inlines a value everywhere it is used, and
  // inlining the escape and the two strings into six places tripled the parser's size.
  const wsUnit = ref('wsUnit');
  const hex = chars(HEX, 'a hex digit');
  /** One to six hex digits, then the one whitespace that belongs to the escape. */
  const hexTail = (k: number): Expr => (k === 1 ? g(opt(hex)) : g(opt(seq(hex, hexTail(k - 1)))));
  const esc = ref('escape');
  const string = (q: string): Expr => ref(q === '"' ? 'stringDq' : 'stringSq');
  /** A string token for quote `q`: an escape, a line continuation, or a character that is neither the
   *  quote nor a newline. A newline ends a BAD string and is read again. */
  const stringRule = (q: string): Expr => {
    const continuation = alt(seq('\r', g(opt('\n'))), chars('\n\f', 'a newline'));
    const escaped = seq('\\', g(opt(alt(continuation, ref('hexEscape'), noneOf(HEX + NL, 'an escaped character')))));
    return node('str', seq(q, g(many(alt(escaped, noneOf(`${q}\\${NL}`, 'a string character')))), g(opt(q))));
  };

  /** One spelling of a letter of `url`: itself, `\` + itself, or `\` + zero-padded hex + the
   *  whitespace the escape eats. `pair` is the hex digits of the two cases, as two sets. */
  const zeros = (k: number): Expr => (k === 0 ? seq() : g(opt(seq('0', zeros(k - 1)))));
  const urlLetter = (letters: string, first: string, second: string): Expr =>
    alt(chars(letters), seq('\\', alt(chars(letters), seq(zeros(4), chars(first), chars(second), g(opt(wsUnit))))));
  // u = 75, U = 55; r = 72, R = 52; l = 6c, L = 4c.
  const urlName = seq(urlLetter('uU', '75', '5'), urlLetter('rR', '75', '2'), urlLetter('lL', '64', 'cC'), '(');

  // A name holds a non-ASCII character, as in CSS (§4.3.9): `éurl(` is one name and a `(`, never a `url(`.
  const nameCharWide = set(charset.union(charset.ofChars(NAME_CHAR), [0x80, 0xffff]), 'a name character');
  const nameStartWide = set(charset.union(charset.ofChars(NAME_START), [0x80, 0xffff]), 'a name start');
  const wideName = ref('wideName');
  const identStart = alt(esc, nameStartWide);
  // A digit run and the name right after it are ONE run of text: CSS reads `1url(` as the dimension `1url` and a `(`,
  // never a `url(`. Reading the digits apart once made `1url(#")` a url token whose leftover quote opened a string that
  // swallowed a later, real remote `url()`, past the gates and the diagram sanitizer (Segno P5c, the red team).
  const DIGITS = '0123456789';
  // The run is digits only: a `.` belongs to a number only with a digit after it, so `1.url(` is the number `1`, a `.` and a
  // real `url(` (taking the `.` once hid the url's `/*` text as a comment, the red team's last pass). CSS reads `1.5url(`
  // and `1e3url(` as one dimension each; here they are `1`, `.` and `5url`, and `1` and `e3url`: other runs, never a
  // `url(`, which is the decision that matters.
  const dimension = seq(chars(DIGITS, 'a digit'), g(many(chars(DIGITS, 'a digit'))), g(opt(seq(identStart, wideName))));
  // `<!--` is one token (CDO, §4.3.1), so `<!--url(` is a CDO and a real `url(`, never a `<!` and a function named
  // `--url`, whose `(` turned the url's `/*` text into a comment that hid a later remote url() (the #3729 grader).
  // `<` ends a run of other characters so the CDO is tried wherever one can start, mid-value included; a `<` that starts
  // no CDO is a character of its own.
  const cdo = alt(attempt(seq('<!--'), { max: 4, next: S.charset.ANY }), '<');
  // A `#` takes the name after it (a hash, §4.3.1), so `#url(` is the hash `#url` and a `(`, never a `url(`: as text,
  // the `#` left `url(#")` a phantom url whose quote hid a later remote one (the #3729 grader).
  const hashToken = seq('#', wideName);
  const specials = `/"'@#<(){}[]\\${NAME_START}${DIGITS}`;
  const cssSpec: CssGrammarSpec = {
    start: 'top',
    stops: ['url', 'body'],
    rules: {
      wsUnit: alt(seq('\r', g(opt('\n'))), chars(' \t\n\f', 'a space')),
      hexEscape: seq(hex, hexTail(5), g(opt(wsUnit))),
      wideName: g(many(alt(esc, nameCharWide))),
      // A backslash and what it escapes. At the end of the input the backslash stands alone, and so it does before a
      // newline: outside a string a backslash and a newline are NOT an escape (CSS Syntax §4.3.8), so the newline is
      // read again as whitespace. Reading the pair as an escape joined `\<newline>url(` into one function token, and the
      // `/*` after its `(` opened a comment that hid a real remote url() from the gates (Segno P5c, the red team).
      escape: seq('\\', g(opt(alt(ref('hexEscape'), noneOf(HEX + NL, 'an escaped character'))))),
      stringDq: stringRule('"'),
      stringSq: stringRule("'"),
      top: g(many(ref('token'))),
      token: alt(
        attempt(node('url', urlName), { max: URL_NAME_MAX, next: S.charset.ANY }),
        seq('/', g(opt(seq('*', until('*/', { orEnd: true }))))),
        string('"'),
        string("'"),
        node('at', seq('@', wideName)),
        seq(identStart, wideName, g(opt(node('open', '(')))),
        hashToken,
        dimension,
        cdo,
        node('open', chars('[{(', 'an opener')),
        node('close', chars(')]}', 'a closer')),
        g(many1(noneOf(specials, 'a character', [0x80, 0xffff]))),
      ),
      // The token after `url(`: a string and what closes it, or an unquoted token to the `)`.
      urlBody: node(
        'body',
        seq(
          g(many(chars(WS, 'a space'))),
          alt(
            seq(alt(string('"'), string("'")), g(many(chars(WS, 'a space'))), g(opt(node('rparen', ')')))),
            node(
              'unq',
              alt(
                seq(alt(esc, noneOf(`)\\"'`, 'a character')), g(many(alt(esc, noneOf(')\\', 'a character')))), g(opt(node('rparen', ')')))),
                node('rparen', ')'),
              ),
            ),
            seq(),
          ),
        ),
      ),
    },
  };

  // ── THE SHEET TOKENIZER (Segno P5) ──────────────────────────────────────────────────────────────────────────────
  // The `sheet` entry reads the same text as `top`, with the same escape, string and `url(` rules, but KEEPS every token,
  // so a reader can walk a whole stylesheet or one value (an island) as spans: ./tokens.ts is its driver and
  // says what each kind means. It differs from `top` in two places, each toward CSS Syntax 3 §4.3:
  //   - `@` and `#` take a name only when one starts after them (`@1x` is `@` and then text);
  //   - whitespace, `;`, `:` and `,` are tokens, not part of the run of other characters.
  // A number is text, but a digit run and the name right after it are one run (a dimension), as in `top`.
  // A rule may start only one way on each character but the `url(` attempt's, so it stays LL(1) but for that one bounded
  // attempt, which `top` already has.
  const sheetSpecials = `/"'@#<(){}[];:,\\${NAME_START}${WS}${DIGITS}`;
  // The `sheet` rules are added after `top`'s own, so `top` generates the same code it did when it was a parser of its own
  // (the parser `cssRefSpans` read before P5).
  Object.assign(cssSpec.rules, {
    sheet: g(many(ref('sheetToken'))),
    sheetToken: alt(
      attempt(node('url', urlName), { max: URL_NAME_MAX, next: S.charset.ANY }),
      node('cmt', seq('/', g(opt(seq('*', until('*/', { orEnd: true })))))),
      string('"'),
      string("'"),
      node('ws', g(many1(chars(WS, 'a space')))),
      node('at', seq('@', g(opt(seq(identStart, wideName))))),
      node('hash', seq('#', wideName)),
      seq(node('ident', seq(identStart, wideName)), g(opt(node('open', '(')))),
      node('open', chars('[{(', 'an opener')),
      node('close', chars(')]}', 'a closer')),
      node('semi', ';'),
      node('colon', ':'),
      node('comma', ','),
      dimension,
      cdo,
      g(many1(noneOf(sheetSpecials, 'a character', [0x80, 0xffff]))),
    ),
  });
  return { cssSpec };
}

