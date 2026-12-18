---
---

Compose now keeps the slide you are on in its place when its pane changes width: a divider drag, a window resize, a side panel opening or closing, or a window turning from portrait to landscape. Before, the text above re-wrapped and pushed the slide down and out of view, so a 60-slide deck on slide 41 showed slides 34 to 36 after a 200px divider drag while the preview and the slide list still said 41. Source already held its place. In the WebKit engine that Safari uses (checked in a desktop WebKit build, not yet on an iPad), picking a slide in the slide list now shows that slide in Compose; before, Compose jumped to the end of the deck.
