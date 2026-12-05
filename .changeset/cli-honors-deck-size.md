---
"@laticent/lattice": minor
---

A `size: 4k` deck now exports its PDF, PowerPoint and LibreOffice files at 4K from the command line, as the deck declares; pass `--size hd` for a smaller file.

Before, a plain `lattice deck.md out.pdf` lowered a 4K deck to HD (960 × 540 pt pages), which drew its lines three times heavier than the deck at its own size. The command line now keeps the deck's `size:` unless `--size` names another canvas (`--size deck` names the deck's own), and for a 4K deck it prints what 4K typically costs in file size. The Studio's export panel still defaults to HD.
