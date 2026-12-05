---
origin: 3779
priority: P3
recorded: 2026-12-04
area: engine
severity: low
deferred: off-path — lib/typography/scale.js changes exported bytes on every square deck, which needs the owner's sign-off renders
swimlane: engineering/typography.md
source: https://github.com/Laticent/lattice/pull/3779
---

# The square scale breaks the locked h4 = message alias its own comment claims

```text
  P3 · [no ticket] make square h4 equal message, or say the alias is wide- and narrow-only
       why now   — The #3779 card grader found that lib/typography/scale.js sets square
                   'message' to 3.50 and 'h4' to 3.35 (1.25 and 1.20 times body), while the comment
                   at lines 91-93 says the role aliases are locked (h4 = message) "matching the
                   landscape/square scales". Landscape and portrait hold the alias; square does
                   not. The design kit's design-type skill now names the exception instead of
                   repeating the claim.
       where     — lib/typography/scale.js lines 91-93, 117 and 121; engineering/typography.md
       done when — square h4 equals square message (with dark and light renders of a square demo
                   deck for the owner's sign-off), or the comment and engineering/typography.md
                   say the alias does not hold on square, and why.
```
