# Lattice — published kits

**This branch is generated. Do not edit it, and do not open a pull request from it.**

`dist-kits` is an orphan branch: it shares no history with `main` and is rebuilt
from scratch and force-pushed as a single commit by
`.github/workflows/publish-kits.yml`. Anything you commit here is erased on the
next publish. Edit the sources on `main` instead.

It exists so you can browse or fetch a file straight from the repo — no clone, no
`npm install`, no build. `main` carries source; generated artifacts publish here.

## What is in here

| Folder | What it is |
|---|---|
| [`marp/`](./marp) | The **copy-and-go Marp kit** — engine CSS, palettes, fonts, a `marp.config.cjs` and a sample deck. Copy the folder and you are working in VS Code or `marp-cli`. |
| [`agent/`](./agent) | **Lattice for AI** — everything needed to teach any model to write Lattice decks. **Start at [`agent/README.md`](./agent/README.md)**, which routes you by WHERE you are putting it: a Claude Project, a Custom GPT, a Gemini Gem, a coding agent, a local model, or one paste into any chat. Each of those pages names the text to paste and the files to upload. Includes three ready-made instruction texts sized to real platform caps, ten pre-bundled knowledge files, drop-ins for coding agents, a Claude Code plugin, five complete example decks, and a runnable deck checker (`agent/review/check.mjs`).|
| [`design/`](./design) | **The Laticent design kit**: Lattice's design system as Claude Code skills. A medium-neutral core (taste, tokens, type, color, space, voice), five review loops (10/10 screen review, break-it, jank, accessibility, learn-taste), and a web adapter (rem and `clamp()` type, rem space, z-index planes) with a starter `tokens.css`. Apache-2.0. **Start at [`design/README.md`](./design/README.md).** |
| [`engineering/`](./engineering) | **The contributor indexes** for people working on Lattice itself: [`capabilities.md`](./engineering/capabilities.md) (every npm script, tool and framework), [`decisions.md`](./engineering/decisions.md) (one row per decision note) and [`gotchas.md`](./engineering/gotchas.md) (one row per known gotcha). They are generated and never committed to `main`, so this is where GitHub shows them; links go to `main`. |

Each folder has its own README with the details.

## Using the Marp kit in VS Code

**Open the `marp/` folder as your workspace root**, not this one.

`marp/.vscode/settings.json` registers the stylesheets by workspace-relative
path, so opening the wrong folder gives you **unstyled slides with no error** —
the failure is silent, which is why it is worth saying twice.

As a safety net, this branch root carries its own `.vscode/settings.json`
pointing at `./marp/…`, so opening the branch root works too. Only these two
levels do; a folder in between will not.

## Freshness

Republished on every push to `main` that changes an input, with a nightly
backstop. It tracks `main`, which may be ahead of the newest release.

## License

Same as Lattice — see [`LICENSE`](./marp/LICENSE) in the Marp kit, or the
repository root on `main`.
