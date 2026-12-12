---
name: review-screen
description: Use for visual QA before calling any screen, slide, PDF, page or component done: capture it at every size and mode, look, score on the 10/10 rubric, fix, and look again.
---

# Review a screen to 10/10

## The loop

1. **Capture it for real.** Image the actual surface, not a mock, at every size and mode you ship
   (§Capture). On the web: 1440, 820 and 390px wide, light and dark, and at 200% zoom. A PDF or a
   deck: every page.
2. **Look at every image.** Open each one at full size and read every word. Do not judge from a
   contact sheet of thumbnails, and do not review from the code.
3. **Score it** on the seven axes of `design-taste`: styling, aesthetics, readability, docs ↔ render,
   design-system compliance, consistency, redundancy. Write ✓, ⚠ or ✗ per axis with the reason.
4. **Fix the worst axis first**, at its cause: a token or a shared rule before a one-off override.
5. **Capture again and re-score** with fresh eyes. Stop at 10, or after three rounds with the
   remaining gaps written down as tasks.

## Capture

<!-- kit:flags --storage --pages --max-edge --engine --widths --modes --zoom --wait --delay --height --full --chrome --out -->

Two scripts ship with this skill, `scripts/capture.mjs` (Node 18+) and `scripts/capture.py`
(Python 3.9+), and do the same job. Use whichever runtime the machine has: they take the same
commands and flags, write the same file names and exit the same way. **Run them by their full path**
(the skill's folder, then `scripts/`) from the project you are reviewing, so `--out` lands there.

```sh
node <skill>/scripts/capture.mjs doctor                    # what this machine can capture, what to install
node <skill>/scripts/capture.mjs pdf deck.pdf --out shots  # every page → shots/deck-p001.png …
node <skill>/scripts/capture.mjs web http://localhost:3000/ --out shots --zoom 1,2
                                                           # 1440/820/390 × light/dark × 100%/200%
python3 <skill>/scripts/capture.py web ./index.html --full # same flags; --full tiles a tall page
```

- **No image is over 1920px on either side** (`--max-edge`). PDF pages render at that size from the
  vector source; a web viewport over it is refused, and `--full` cuts a tall page into tiles under it.
  Most agents shrink or refuse bigger images, and a shrunk image hides the clipped descender you
  are looking for.
- **Read the output lines.** Each written file prints as `wrote <path> <w>x<h>`, then `engine <name>`.
  Open the files they name. Exit 2 means bad usage or a missing dependency: the message says which.
- **PDF engines:** `poppler` (`pdftoppm`, fastest, the most exact), else `pdfjs` (Node) or `mupdf`
  (Python). They differ in anti-aliasing on 1–3% of pixels. **Pin `--engine` when you diff two
  runs**, so the only change you see is your change.
- **Web flags:** `--widths`, `--modes light,dark` (sets `prefers-color-scheme`), `--zoom 2` (the
  page reflows as it would at 200% browser zoom), `--wait <selector>`, `--delay <ms>`, `--height`,
  `--storage key=value` (seeds `localStorage` before the page loads, for a saved theme or a dismissed
  banner). Node and Python produce pixel-identical web captures in the same browser.
- **Install once**, then run `doctor` again:

  | Need | Node | Python |
  |---|---|---|
  | PDF | poppler (`apt install poppler-utils` · `brew install poppler`), or `npm i playwright pdfjs-dist && npx playwright install chromium` | poppler, or `pip install pymupdf` |
  | Web | `npm i playwright && npx playwright install chromium` | `pip install playwright && playwright install chromium` |

  A Chrome or Chromium that is already installed works too: `--chrome <path>` or `CHROME_PATH`.

## When the agent cannot run code

**Capture needs an agent that can run shell commands and install packages.** Check yours first:

| Where the agent runs | Capture | Status |
|---|---|---|
| Claude Code in a Linux cloud sandbox | yes, both scripts, every engine | verified 2026-12-11, with Playwright and poppler already installed |
| Claude Code in a terminal or the desktop app; Codex CLI, Gemini CLI, Cursor; any agent with a shell | should work after the installs above | UNVERIFIED |
| Chat apps with a code sandbox (claude.ai, ChatGPT) | PDF only if poppler or PyMuPDF is already there; web rarely, because the sandbox cannot download a browser | UNVERIFIED |
| Chat-only apps (the Gemini app, a chat with no tools) | no | cannot run code |

**If you cannot capture, say so first, then ask the person for the images.** Never describe a render
you did not see. Ask for exactly what step 1 needs:

- **PDF:** each page exported as a PNG, about 1920px wide (macOS Preview: File → Export, one page at a
  time; Acrobat Pro: Export PDF → Image → PNG), or a full-screen screenshot of each page.
- **Web:** Chrome DevTools device toolbar at 1440, 820 and 390px wide, with its device pixel ratio
  set to 1; light and dark from the Rendering panel (`prefers-color-scheme`); then the command menu
  (Ctrl/Cmd+Shift+P) → "Capture screenshot". Repeat with the browser at 200% zoom (Ctrl/Cmd +).

Score only the images you received. Every size or mode you did not get is UNVERIFIED in the report.

## What to check on every screen

- Hierarchy survives a blur; one reading size; no text below it that a person must read.
- Every color, size, space and layer is a token. No literal color, hand-set size, one-off spacing
  or ad hoc layer number.
- Text clears 4.5:1 on its worst surface, in both modes.
- Nothing touches an edge; padding is even; alignment is consistent.
- Nothing overflows, clips, wraps one word alone, or shifts while loading.
- Every word is needed, and every heading states its claim.

## Evidence

A review names the surface and carries its artifact: "phone, dark, 390px: `shots/app-390-dark.png`".
A surface you could not reach is marked UNVERIFIED, never "checked". Passing tests are not a review.

Sources: `engineering/decisions/2026-06-06-layout-audit/README.md`, `engineering/visual-review.md`,
`engineering/quality-assessment.md`.
