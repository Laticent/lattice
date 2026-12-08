---
"@laticent/lattice": patch
---

Mermaid diagram labels are larger and more even across diagram types. Labels now set at the slide's compact body size (18 px on a 1280 px slide, up from 15), so diagrams that shrink to fit, like ER, class and ishikawa, stay readable. Every diagram fills its slide's diagram area, the full height or the full width, so small diagrams print large. Xychart, quadrant, C4, packet, gantt, sequence and gitGraph labels follow the same size instead of Mermaid's smaller defaults; gitGraph commit labels sit one step smaller than branch names, centered in their label boxes. Gantt charts span the slide and label their dates as `Jan 04` unless the diagram sets its own `axisFormat`; a chart labeled by month gets one tick per month instead of repeating the month name. Square and portrait decks lay out gantt, xychart and quadrant diagrams as a landscape slide does, so their labels no longer collide.
