---
"@laticent/lattice": patch
---
Narration reads a value pill as the words the slide shows, so `{1.5}` is spoken as "1.5" instead of with its braces.
The base narration flattener read every inline code span as written, while the engine draws a plain value record as a
pill. It now asks the engine's inline kernel, so captions and read-aloud say what the slide shows, including a record in
a list after a chart and a double-backtick span.
