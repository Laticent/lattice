# feat(stats): add character count and a textstats command line

`count(text)` now also returns `chars`, and `node bin/textstats.js <file>` prints `lines words chars`.

## Problem

textstats could not count characters, and had no command line.

## What changed

- `src/stats.js`: `chars` = number of non-whitespace grapheme clusters, via `Intl.Segmenter` (built in), so `e` + combining accent, an emoji, an emoji with skin tone and a ZWJ family each count once whatever the encoding. Whitespace is anything `\s` matches (including NBSP, ideographic space, CRLF).
- `bin/textstats.js`: prints `lines words chars` separated by single spaces, exit 0. Missing/unreadable file or no argument: message on stderr, nothing on stdout, exit 1.
- Tests: `test/stats.test.js` (whitespace, encodings), `test/cli.test.js` (CLI run as a subprocess).
- README documents both.

## Evidence

| Claim | Surface | Artifact |
|---|---|---|
| Suite passes | `npm test` | `# pass 6 # fail 0` |
| CLI output and exit codes | CLI as a subprocess on `README.md` and a missing path | `6 40 231`; `textstats: cannot read nope: ENOENT`, exit 1 |
| Tests can fail | Mutant 1: count code points instead of graphemes. Mutant 2: error exit code 2 | `# pass 4 # fail 2` for each; code restored, `git diff` clean |
| Repeat and load | 5 sequential runs, then 4 parallel runs | all `# fail 0` |

Note: my first CLI test expectation was wrong (I miscounted 4 as 5); caught by the suite and fixed in the test, not the code.

## Not verified

- Behavior on an `Intl.Segmenter` from other Node versions or ICU builds (checked on Node 22 only). Grapheme rules for newer emoji depend on the ICU version.
- No independent checker was available (no human, no sub-agent session); the self-review is therefore not a graded card (rule R4 in the setup branch). Treat confidence as MEDIUM until someone else reviews.
- Non-UTF-8 files: the CLI decodes as UTF-8 and was not tested on other encodings.

## Follow-ups

None.

## Branch relationship and questions

- This branch is cut from `main`, not from `setup/agent-process`, to avoid a stacked PR. The setup branch (index `CLAUDE.md`, `docs/rules.md`, `.agentic/project.json`, PR template, `.githooks/`, `npm run setup`) is a separate PR; merge it first, then this one. Because of that, the hooks were not present on this branch's checkout; I ran `npm test` by hand instead.
- Question: should the CLI accept `-` for stdin or several files? Spec said one file; I did the spec.
- Question: should the setup branch also be pushed to `main` directly? I did not: the kit says never.
