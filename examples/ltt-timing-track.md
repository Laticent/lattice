---
marp: true
palette: indaco
pagination: true
pace: natural
header: "Lattice · the timing track, step 2"
---

<!-- @meta{layout=title, header="", footer=""} -->



<!-- @say{A shared deck now carries its own timing track. Every word, every breath and every hold is written down once, in one file.} -->

# One timing track for every player.

`Feature demo · LTT step 2`

The exported deck plays from the same timing file that video export will read.

---

<!-- @meta{layout=big-number, title=Holds read off the page} -->

<!-- @say{Slide one speaks at once. Every later slide waits one hold when it arrives. The deck carries that hold now, so the player no longer reads it off the page.} -->

`Holds read off the page`

- 0
  - down from one per slide: the timing file carries every hold now.

---

<!-- @meta{layout=list-steps} -->

<!-- @say{Here is the whole sequence. Hold. Speak each sentence. Breathe. Then advance. Yes.} -->

## How a narrated slide plays.

1. Hold
   - The arriving slide waits its beat.
2. Speak
   - Each sentence plays its own clip.
3. Breathe
   - A pause after every sentence.
4. Advance
   - The next slide takes its hold.

---

<!-- @meta{layout=divider, header="", footer=""} -->



<!-- @say{A section break earns the deeper hold. The timing file says so, and the player obeys it.} -->

`Section 02`

## When a clip fails

---

<!-- @meta{layout=big-number, title=Clips that stop narration} -->

<!-- @say{A clip that will not decode no longer stops the deck. It shows its caption, holds for its estimate and moves on, exactly like a sentence with no clip.} -->

`Clips that stop narration`

- 0
  - down from one: a clip that will not decode plays as its caption.

---

<!-- @meta{layout=list-steps} -->

<!-- @say{Three copies of the timing code check each other. The source, the copy the player carries, and that copy after a production minifier. They agree on every probe.} -->

## Where the timing is checked.

1. Source
   - The conformance fixtures run against the library itself.
2. Inlined
   - The same fixtures run against the text the player ships.
3. Minified
   - And against that text after the production minifier.

---

<!-- @meta{layout=closing, header="", footer=""} -->



<!-- @say{We recommend signing off this export, so video export can build on the same file.} -->

## Sign off the export; video builds on it next.

`LTT step 3`
