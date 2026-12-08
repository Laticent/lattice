---
"@laticent/lattice": minor
---

A `.lattice` the command line writes from a `.md` now carries every installed finish the deck uses, named by its `finish:` front matter or a slide's `finish-<name>` class, and so does the copy a `--reopenable` export embeds. Before, the deck opened on another machine without its saved finish. The 1.0 spec says a `.lattice` writer MUST copy each saved package the deck uses (LATTICE-FILE-1.0 §4). A finish the gate refuses is named in a warning and left out. A saved motion scene is no longer in that rule (owner, 2026-12-08): inserting a scene copies its content into the slide, so the slide already carries it.
