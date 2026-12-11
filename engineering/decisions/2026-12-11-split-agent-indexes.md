---
status: shipped
summary: >
  The three generated agent indexes (capabilities, decisions, gotchas) had grown to 18k–57k
  tokens each, and nothing stopped an agent from opening one whole. Each is now a one-screen
  root page at its old path (0.7k–1.3k tokens) plus pages of at most ~5k tokens under
  dist/engineering/<name>/, and engineering/development.md (42k) is split into eight topic files
  by tools/split-doc.mjs, the tool that split workflow.md.
---

# Split the agent indexes — a lookup costs a page, not the corpus

## Symptom

The command center measured the docs agents are routed to (bytes ÷ 4 ≈ tokens). The generated
indexes are meant to be grepped, but each is a single file, so one `Read` of it costs the whole
corpus, and a session that "skims the index", as some pointers said to, pays all of it:

| File | Before | After: root page | After: largest page |
|---|---:|---:|---:|
| `dist/engineering/decisions.md` | 56,769 | 881 | 4,364 (`decisions/shipped-4.md`) |
| `engineering/development.md` | 41,557 | 669 | 11,510 (`development/docs-site.md`, one `##` section) |
| `dist/engineering/capabilities.md` | 35,083 | 1,279 | 4,645 (`capabilities/scripts-test-verify-1.md`) |
| `dist/engineering/gotchas.md` | 18,000 | 664 | 4,991 (`gotchas/studio-playground.md`) |

Tokens are o200k (`engineering/development/context-cost.md` §Re-measuring), measured 2026-12-11
on `ad129cb`: "before" by running `main`'s generators, "after" on this branch's `npm run build`.

## What changed

**Generated indexes.** Each generator writes a root page at the old path (what the index is, how
to look something up, one row per page with its row count and token cost) and its rows into
`dist/engineering/<name>/<page>.md`. The shared writer is `tools/lib/split-index.js`; it also
deletes pages a generator no longer produces, so grep never finds a stale copy.

- **gotchas**: one page per topic file; a topic over 16 KB of rows (the Studio's) is cut into pages
  in its own order.
- **decisions**: notes have no area field, and a keyword map over slugs came out lopsided (one
  area held 168 notes, about 10k tokens). So pages are each status group cut into A–Z runs of at
  most 16 KB of rows, and the root names each run's first and last slug.
- **capabilities**: one page per purpose group; a group over 16 KB is cut into A–Z runs the same way.

The root page is gated: over 6,000 bytes, `--check` fails (`rootProblems`), and `build:check`
runs `--check` through each step's `validates` tag, so `build:check` stays the gate.

**Pointers.** Every path still resolves: the root sits at the old path. Pointers that said
"grep `dist/engineering/X.md`" now say `grep -rni <term> dist/engineering/X/`, since the root page
alone holds no rows. Historical decision notes keep their wording; their links still land on the
root, which routes.

## development.md

The index left at `engineering/development.md` is 669 tokens. Split by `tools/split-doc.mjs --map tools/split-doc-development.json --write`, which proves every
line lands in exactly one file and rewrites each `development.md §X` reference to the file that
holds §X. `.github/` is excluded so no CI file changes; references there resolve through the index.

## hard-rules.md (not split)

At 41,946 B (~10k) it is the smallest of the five, every rule is already a `### #N` section that
CLAUDE.md tells the reader to fetch by `grep -n '^### #'` plus `sed`, and gates parse it. One rule
costs a few hundred tokens that way. Splitting it into 36 files would churn a gated canonical doc
to save a read the routing already prevents.

## dist-kits (open: the owner's call)

`.github/workflows/publish-kits.yml` copies only `dist/engineering/*.md` to the `dist-kits` branch and
rewrites `](../../` links to `main`. After this split that publishes the root pages without their
page folders, and a page's `../../../` links would not be rewritten either. Fixing it edits a CI
workflow, which is the owner's call (CLAUDE.md, SECOND FILTER), so it is put to the owner with this PR.

## What this does not fix

Nothing stops a whole read of a page; a page is just small. A hook that refuses a whole read of a
large file would be a hook change, which is the owner's call.
