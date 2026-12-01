---
---

lattice.style now serves `/llms-full.txt`: the whole authoring contract as one Markdown file (about 120 KB), for an AI tool that reads a single URL and follows no links. It joins `/agents/start.md`, `/agents/layouts.md`, the authoring guide, the front-matter reference and the LFM spec, each under a `Source:` line with its URL, and `/llms.txt` links it. The 80 per-layout files stay one link each. The docs build fails when a part is missing, out of order or truncated, or when the file passes 200 KB (#3522).
