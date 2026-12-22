---
"@laticent/lattice": patch
---

Soft finish glows no longer show rings on a laptop or a projector. Nimbus, Halo, Gallery, Atrium and Loom fade a faint accent glow across only about 30 of a screen's 256 shades, and Firefox and Chrome on a typical Windows laptop draw that fade in visible steps. In the Studio preview and when presenting (Stage), these glows are now drawn once as a small, already-smoothed picture made from the deck's own colors. The look is unchanged. It applies only on screens below 2×: iPads and other high-resolution screens keep today's glow. Lite devices are also skipped. PDFs, PowerPoint files and images are byte for byte the same as before. Exported HTML carries the glow's numbers as one extra CSS line and looks the same.
