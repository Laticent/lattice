---
"@laticent/lattice": patch
---

Mermaid diagram labels are larger and more even across diagram types. Labels now set at the slide's compact body size (18 px on a 1280 px slide, up from 15), so diagrams that shrink to fit, like ER, class and ishikawa, stay readable. A small diagram stops growing when its labels reach that size, instead of filling the slide with giant type, so diagrams that fit print their labels at one size. Xychart, quadrant, C4, packet, gantt, sequence and gitGraph labels follow the same size instead of Mermaid's smaller defaults; gitGraph commit labels sit one step smaller than branch names. Gantt charts span the slide and label their dates as `Jan 04` unless the diagram sets its own `axisFormat`. Square and portrait decks lay out gantt, xychart and quadrant diagrams as a landscape slide does, so their labels no longer collide.
