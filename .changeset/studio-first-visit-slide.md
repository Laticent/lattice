---
"@laticent/feybon": minor
---

The first time you open Feybon Studio, the opening slide now appears almost at once, before the app has finished loading.

The build saves a copy of the first slide in light and in dark. A first visit paints it through the saved-slide code a
returning author already uses, and hands over to the live slide in the same box. The instant shell's model of the phone's
action bar is also corrected from 49px to 49.4px, which put the slide one device pixel too high on a 3x screen.

If you press Next while that opening copy is still up, it now leaves at once instead of standing for up to 8 seconds.

On a very slow device the opening or last-seen slide stays up until the live one is ready. It used to give way to the
placeholder after 8 seconds. If the live slide takes over 30 seconds, or its engine cannot load, a bar along the slide's
foot says so and offers a retry.

If the Studio has not started after 20 seconds, a note under the slide now says so and offers a reload.
