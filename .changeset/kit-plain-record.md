---
---

Every agent-kit file that teaches the slide record now names it in plain words: "Each slide opens with its record, `@meta{layout=NAME}`, written inside an HTML comment." Markdown previews, chat uploads and RAG loaders delete HTML comments, fenced ones included, and 142 of the 164 kit files that teach the record kept no mention of it once cleaned. The line goes after each file's title, after a skill's front matter, or, in an example deck, into the front matter as a YAML comment that no slide shows. This covers `/agents/*`, `/llms-full.txt` (built from it), `design/skills/*` and `AGENTS.md`, and a unit test fails any of them that loses the record (#3736).
