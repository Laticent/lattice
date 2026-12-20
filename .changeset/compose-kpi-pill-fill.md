---
"@laticent/lattice": patch
---

Compose now gives a kpi slide's status pills their fill, border and text color from the slide: "At risk" in the warn color, "On plan" in the pass color, in light and dark. A kpi row picks its pill's color from its position, and Compose drew pills without that context, so every status pill showed as an outline. Compose reads the colors from the preview when it shows the slide, keeps them while you type, and reads them again after a theme or mode change. Until the preview has shown a kpi slide, its pills show as a neutral filled chip, then take their color once you go to the slide. A pill you colored yourself (`{SHIPPED, c2}`) keeps its own color. The kpi pill's leading check or dash mark and its capitals still show only on the slide.
