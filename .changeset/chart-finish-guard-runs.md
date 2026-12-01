---
---

The engine stylesheet is 16 KB smaller (1,241,023 to 1,224,841 bytes minified): the chart finish rules now share one relative-color `@supports` guard per run of rules, instead of repeating the 185-byte condition 122 times. No rule moved: the cascade is the same rule for rule, so nothing renders differently. Compressed, the saving is small (gzip 574 bytes, brotli 215), so the gain is in the uncompressed sheet a Marp bundle ships and the CSS readers scan.
