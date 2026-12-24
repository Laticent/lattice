---
---

In Present, a Play pressed just as the slide moves now reads the slide it lands on. Before, about one press in 20 on a busy machine ended on Play with no caption, if Present had only just opened. That happened when its fuller narration text arrived in the same moment as the press.

`docs/src/components/studio/present-play-claim.ts` holds the decision Present makes after each commit about a Play pressed in the navigation gap. A Play claim is now dropped for autoplay being off only once that claim has seen autoplay on. Before, the effects of a commit made just before the press ran ahead of the press's own commit and read autoplay as off. They dropped the claim, the move's rebuild then stopped the read, and nothing started it again.
