---
---

Typing in the Studio on a big deck reaches the preview sooner, because the checks that run before each preview render now re-read only the slide you are typing in.

The checks decide whether a deck needs a whole-deck render (`DECK_DERIVED_FACTS`) and count its dividers (`deckSectionFor`). Each slide's answers are kept by the slide's text, so a keystroke re-tests one slide instead of every slide in the deck.
